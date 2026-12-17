const TICK = "reminder-tick";
const NEXT = "reminder-next";
let alertWinId = null;

// ---------- delivery channels ----------
async function desktopNotify(r) {
  await messenger.notifications.create("reminder:" + r.id, {
    type: "basic",
    iconUrl: messenger.runtime.getURL("icons/icon-96.png"),
    title: "⏰ " + (r.subject || "(no subject)"),
    message: (r.note ? r.note : "Reminder for this email") + (r.author ? "\nFrom: " + r.author : "")
  });
}

async function showAlertWindow() {
  if (alertWinId !== null) {
    try {
      await messenger.windows.update(alertWinId, { focused: true, drawAttention: true });
      return;
    } catch (e) { alertWinId = null; }
  }
  const w = await messenger.windows.create({
    url: messenger.runtime.getURL("popup/alert.html"),
    type: "popup", width: 440, height: 520
  });
  alertWinId = w.id;
}
messenger.windows.onRemoved.addListener(id => { if (id === alertWinId) alertWinId = null; });

// Tag / mark unread / open in tab. `progress.stage` says where we are, in case it gets stuck.
async function messageActions(r, s, progress) {
  const out = { extra: {}, found: 0, queryMs: 0, updateMs: 0 };
  if (!r.headerMessageId) { out.skipped = "test reminder (no email attached)"; return out; }

  progress.stage = "searching for the email (messages.query)";
  let t0 = Date.now();
  const info = { log: [] };
  out.log = info.log;
  const msgs = await Reminders.find(r.headerMessageId, r.folder, info);
  out.found = msgs.length;
  out.queryMs = Date.now() - t0;

  t0 = Date.now();
  for (const m of msgs) {
    const props = {};
    if (s.markUnread) props.read = false;
    if (s.tag && s.tagKey) {
      const tags = new Set(m.tags || []);
      tags.add(s.tagKey);
      props.tags = [...tags];
      out.extra.tagApplied = s.tagKey;
    }
    if (Object.keys(props).length) {
      progress.stage = "changing tag / unread status (messages.update)";
      await messenger.messages.update(m.id, props);
    }
  }
  out.updateMs = Date.now() - t0;

  if (s.openTab && msgs.length) {
    progress.stage = "opening the email in a tab (messageDisplay.open)";
    await messenger.messageDisplay.open({ messageId: msgs[0].id, location: "tab" });
  }
  return out;
}

function withTimeout(p, ms, progress) {
  return Promise.race([
    p,
    new Promise((_, rej) => setTimeout(() => rej(new Error(
      "timed out after " + ms / 1000 + "s" + (progress && progress.stage ? " while: " + progress.stage : "")
    )), ms))
  ]);
}

// Run one delivery step; never throws, never hangs.
async function attempt(label, fn, timeoutMs = 15000, progress = null) {
  try {
    return { ok: true, value: await withTimeout(Promise.resolve().then(fn), timeoutMs, progress) };
  } catch (e) {
    console.error("Mail Reminders:", label, "failed:", e);
    return { ok: false, error: String((e && e.message) || e) };
  }
}

const saveReport = report => attempt("save report", () => messenger.storage.local.set({ lastDelivery: report }));

// Tag / unread / open-in-tab run AFTER the visible notifications, in the background,
// so a slow mail search can never delay or block them.
async function emailPhase(jobs, s, report) {
  for (const r of jobs) {
    const item = report.items.find(i => i.id === r.id);
    const wants = s.markUnread || (s.tag && s.tagKey) || s.openTab;
    if (!wants) {
      item.results.email = s.tag && !s.tagKey ? "tag is ON but NO TAG CHOSEN; nothing else requested" : "nothing requested (tag / unread / open all off)";
      await saveReport(report);
      continue;
    }
    const progress = { stage: "starting" };
    item.results.email = "running… (search can be slow; gives up after 2.5 minutes)";
    await saveReport(report);
    const m = await attempt("email actions", () => messageActions(r, s, progress), 150000, progress);
    if (!m.ok) { item.results.email = "ERROR: " + m.error; }
    else if (m.value.skipped) { item.results.email = "skipped: " + m.value.skipped; }
    else {
      const v = m.value;
      let txt = "found " + v.found + " matching email(s) in " + v.queryMs + " ms [" + (v.log || []).join(" | ") + "]" +
        (r.folder ? " (folder remembered)" : " (no folder remembered: slower whole-profile search)");
      if (v.found === 0) txt += "  <-- email could not be found by its Message-ID";
      else {
        txt += "; " + (s.tag ? (s.tagKey ? "tag '" + s.tagKey + "' set" : "tag ON but NO TAG CHOSEN") : "tagging off");
        txt += "; " + (s.markUnread ? "marked unread" : "mark-unread off");
        txt += "; update took " + v.updateMs + " ms";
      }
      item.results.email = txt;
      if (v.extra.tagApplied) {
        const fresh = await Reminders.all();
        const x = fresh.find(y => y.id === r.id);
        if (x) { x.tagApplied = v.extra.tagApplied; await Reminders.save(fresh); }
      }
    }
    await saveReport(report);
  }
}

// ---------- scheduling ----------
async function updateBadge(list) {
  const now = Date.now();
  const due = list.filter(r => r.due <= now).length;
  await messenger.browserAction.setBadgeText({ text: due ? String(due) : "" });
  await messenger.browserAction.setBadgeBackgroundColor({ color: "#d9534f" });
}

async function schedule(list) {
  const now = Date.now();
  const upcoming = list.filter(r => !r.notified && r.due > now).map(r => r.due);
  await messenger.alarms.clear(NEXT);
  if (upcoming.length) messenger.alarms.create(NEXT, { when: Math.min(...upcoming) });
}

async function doCheck() {
  const now = Date.now();
  const list = await Reminders.all();
  const dueNow = list.filter(r => !r.notified && r.due <= now);
  let pending = null;

  if (dueNow.length) {
    const s = await Reminders.settings();
    const report = {
      time: now,
      settings: { desktop: s.desktop, popup: s.popup, openTab: s.openTab, tag: s.tag, tagKey: s.tagKey, markUnread: s.markUnread },
      items: [], popup: "off"
    };
    for (const r of dueNow) {
      const res = { desktop: "off", email: "waiting…" };
      if (s.desktop) {
        const a = await attempt("desktop notification", () => desktopNotify(r));
        res.desktop = a.ok ? "ok" : "ERROR: " + a.error;
      }
      report.items.push({ id: r.id, subject: r.subject || "(no subject)", results: res });
    }
    if (s.popup) {
      const a = await attempt("alert window", showAlertWindow);
      report.popup = a.ok ? "ok" : "ERROR: " + a.error;
    }
    await saveReport(report);

    // mark as notified right away (re-read so we don't overwrite edits made meanwhile)
    const ids = new Set(dueNow.map(r => r.id));
    const fresh = await Reminders.all();
    for (const r of fresh) if (ids.has(r.id)) r.notified = true;
    await Reminders.save(fresh);

    pending = { jobs: dueNow, s, report };
  }

  const latest = await Reminders.all();
  await updateBadge(latest);
  await schedule(latest);

  // deliberately not awaited
  if (pending) emailPhase(pending.jobs, pending.s, pending.report).catch(e => console.error("Mail Reminders emailPhase", e));
}

// Serialise checks so two triggers can't notify twice
let running = Promise.resolve();
function check() {
  running = running.then(doCheck).catch(e => console.error("Mail Reminders check failed", e));
  return running;
}

messenger.alarms.create(TICK, { periodInMinutes: 1 });
messenger.alarms.onAlarm.addListener(check);
messenger.runtime.onStartup.addListener(check);
messenger.runtime.onInstalled.addListener(check);
messenger.storage.onChanged.addListener((changes) => { if (changes.reminders) check(); });

messenger.notifications.onClicked.addListener(async (id) => {
  if (!id.startsWith("reminder:")) return;
  const list = await Reminders.all();
  const r = list.find(x => "reminder:" + x.id === id);
  if (r) await Reminders.open(r);
  messenger.notifications.clear(id);
});

check();

// ---------- right-click menu on emails in the message list ----------
try {
  messenger.menus.create({
    id: "remind-me",
    title: "Remind me about this email…",
    contexts: ["message_list"]
  });
  messenger.menus.onClicked.addListener(async (info) => {
    if (info.menuItemId !== "remind-me") return;
    const sel = info.selectedMessages && info.selectedMessages.messages;
    if (!sel || !sel.length) return;
    await messenger.windows.create({
      url: messenger.runtime.getURL("popup/set.html?messageId=" + sel[0].id),
      type: "popup", width: 400, height: 520
    });
  });
} catch (e) {
  console.error("Mail Reminders: could not add the right-click menu entry", e);
}

// ---------- banner on the displayed email ----------
const bannerStatus = { registered: "not tried", lastHello: null };
async function saveBannerStatus() {
  try { await messenger.storage.local.set({ bannerStatus }); } catch (e) { /* diagnostics only */ }
}

async function reminderFor(headerMessageId) {
  if (!headerMessageId) return null;
  const list = await Reminders.all();
  const r = list.find(x => x.headerMessageId === headerMessageId);
  return r ? { id: r.id, due: r.due, note: r.note || "" } : null;
}

async function pushBanner(tabId, message) {
  try {
    const msg = message || await messenger.messageDisplay.getDisplayedMessage(tabId);
    const reminder = msg ? await reminderFor(msg.headerMessageId) : null;
    await messenger.tabs.sendMessage(tabId, { type: "mr-banner", reminder });
  } catch (e) { /* this tab has no banner script (e.g. a web page tab) – normal */ }
}

async function refreshBanners() {
  const tabs = await messenger.tabs.query({});
  for (const t of tabs) {
    if (!t.type || t.type === "mail" || t.type === "messageDisplay") await pushBanner(t.id);
  }
}

async function bannerAction(msg, sender) {
  const list = await Reminders.all();
  const r = list.find(x => x.id === msg.id);
  if (!r) return;
  if (msg.action === "done") {
    await Reminders.removeTag(r);
    const fresh = (await Reminders.all()).filter(x => x.id !== r.id);
    await Reminders.save(fresh);
  } else if (msg.action === "edit") {
    let id = null;
    try {
      if (sender && sender.tab) {
        const m = await messenger.messageDisplay.getDisplayedMessage(sender.tab.id);
        if (m && m.headerMessageId === r.headerMessageId) id = m.id;
      }
    } catch (e) { /* fall back to a lookup */ }
    if (id === null) {
      const msgs = await Reminders.find(r.headerMessageId, r.folder);
      if (msgs.length) id = msgs[0].id;
    }
    if (id === null) return;
    await messenger.windows.create({
      url: messenger.runtime.getURL("popup/set.html?messageId=" + id),
      type: "popup", width: 400, height: 520
    });
  }
}

try {
  messenger.messageDisplayScripts.register({ js: [{ file: "banner.js" }] })
    .then(() => { bannerStatus.registered = "ok"; return saveBannerStatus(); })
    .catch(e => {
      bannerStatus.registered = "ERROR: " + ((e && e.message) || e);
      console.error("Mail Reminders: banner script registration failed", e);
      return saveBannerStatus();
    });

  messenger.runtime.onMessage.addListener((msg, sender) => {
    if (!msg || typeof msg.type !== "string" || msg.type.indexOf("mr-") !== 0) return;
    return (async () => {
      if (msg.type === "mr-hello") {
        bannerStatus.lastHello = Date.now();
        saveBannerStatus();
        if (sender && sender.tab) await pushBanner(sender.tab.id); else await refreshBanners();
      } else if (msg.type === "mr-action") {
        await bannerAction(msg, sender);
      }
    })().catch(e => console.error("Mail Reminders banner message failed", e));
  });

  messenger.messageDisplay.onMessageDisplayed.addListener((tab, message) => pushBanner(tab.id, message));
  // live updates: any change to the reminders (edit, done, snooze, new) refreshes banners that are open
  messenger.storage.onChanged.addListener(changes => {
    if (changes.reminders) refreshBanners().catch(e => console.error("Mail Reminders refreshBanners", e));
  });
} catch (e) {
  console.error("Mail Reminders: banner setup failed", e);
}
