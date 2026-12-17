const root = document.getElementById("list");
const mode = document.body.dataset.mode;   // "all" = toolbar list, "due" = alert window
let editingId = null;
let snoozingId = null;

function btn(text, onClick, cls) {
  const b = document.createElement("button");
  b.type = "button";
  b.textContent = text;
  if (cls) b.className = cls;
  b.addEventListener("click", onClick);
  return b;
}

async function mutate(fn) {
  const list = await Reminders.all();
  await Reminders.save(fn(list) || list);
  render();
}

function snooze(id, due) {
  snoozingId = null;
  return mutate(list => {
    const r = list.find(x => x.id === id);
    r.due = due; r.notified = false;
  });
}

function unitSelect(value) {
  const sel = document.createElement("select");
  for (const u of ["minutes", "hours", "days"]) sel.add(new Option(u, u));
  sel.value = value;
  sel.style.width = "auto";
  return sel;
}

function snoozePanel(r, s) {
  const el = document.createElement("div");
  el.className = "snooze";

  const chips = document.createElement("div");
  chips.className = "row";
  chips.append(
    btn("10 min", () => snooze(r.id, Reminders.addDuration(10, "minutes"))),
    btn("1 hour", () => snooze(r.id, Reminders.addDuration(1, "hours"))),
    btn("3 hours", () => snooze(r.id, Reminders.addDuration(3, "hours"))),
    btn("Tomorrow " + s.defaultTime, () => snooze(r.id, Reminders.atTime(1, s.defaultTime)))
  );

  const custom = document.createElement("div");
  custom.className = "row";
  custom.style.alignItems = "center";
  const lbl = document.createElement("span");
  lbl.textContent = "Snooze for";
  const amt = document.createElement("input");
  amt.type = "number"; amt.min = "1"; amt.step = "1";
  amt.value = s.snoozeAmount; amt.style.width = "64px";
  const unit = unitSelect(s.snoozeUnit);
  custom.append(
    lbl, amt, unit,
    btn("Snooze", () => {
      const n = parseInt(amt.value, 10);
      if (!n || n < 1) { amt.focus(); return; }
      snooze(r.id, Reminders.addDuration(n, unit.value));
    }, "primary"),
    btn("Cancel", () => { snoozingId = null; render(); })
  );

  el.append(chips, custom);
  return el;
}

function editForm(r) {
  const el = document.createElement("div");
  el.className = "item";

  const s = document.createElement("div");
  s.className = "subj";
  s.textContent = r.subject || "(no subject)";

  const presets = document.createElement("div");
  presets.className = "row";
  const input = document.createElement("input");
  input.type = "datetime-local";
  input.value = Reminders.toInput(r.due);
  Reminders.addPresets(presets, input);

  const ta = document.createElement("textarea");
  ta.value = r.note || "";
  ta.placeholder = "What do I need to remember?";

  const row = document.createElement("div");
  row.className = "row";
  row.append(
    btn("Save", () => {
      const due = new Date(input.value).getTime();
      if (!due) return;
      editingId = null;
      mutate(list => {
        const x = list.find(y => y.id === r.id);
        if (x.due !== due) { x.due = due; x.notified = false; }  // new time -> notify again
        x.note = ta.value.trim();
      });
    }, "primary"),
    btn("Cancel", () => { editingId = null; render(); })
  );
  el.append(s, presets, input, ta, row);
  input.style.marginTop = "8px";
  return el;
}

async function render() {
  const settings = await Reminders.settings();
  let list = (await Reminders.all()).sort((a, b) => a.due - b.due);
  const now = Date.now();
  if (mode === "due") {
    list = list.filter(r => r.due <= now);
    if (!list.length) { window.close(); return; }
  }
  root.replaceChildren();
  if (!list.length) {
    const e = document.createElement("div");
    e.className = "empty";
    e.textContent = "No reminders. Open an email and click the clock button.";
    root.append(e);
    return;
  }
  for (const r of list) {
    if (r.id === editingId) { root.append(editForm(r)); continue; }

    const el = document.createElement("div");
    el.className = "item" + (r.due <= now ? " due" : "");

    const s = document.createElement("div"); s.className = "subj"; s.textContent = r.subject || "(no subject)";
    const w = document.createElement("div"); w.className = "when";
    w.textContent = (r.due <= now ? "Due: " : "") + Reminders.fmt(r.due) + (r.author ? " · " + r.author : "");
    const n = document.createElement("div"); n.className = "note"; n.textContent = r.note || "";

    const status = document.createElement("div"); status.className = "when";
    const row = document.createElement("div"); row.className = "row";
    row.append(
      btn("Open", async () => {
        if (!r.headerMessageId) { status.textContent = "This is a test reminder — there is no email attached."; return; }
        status.textContent = "Searching for the email…";
        try {
          const ok = await Reminders.open(r);
          status.textContent = ok ? "" : "Couldn't find this email (moved or deleted?).";
        } catch (e) {
          status.textContent = "Couldn't open it: " + ((e && e.message) || e);
        }
      }),
      btn("Edit", () => { editingId = r.id; snoozingId = null; render(); }),
      btn("Snooze…", () => { snoozingId = snoozingId === r.id ? null : r.id; render(); }),
      btn("Done", async () => {
        await Reminders.removeTag(r);
        mutate(l => l.filter(x => x.id !== r.id));
      }, "primary")
    );
    el.append(s, w);
    if (r.note) el.append(n);
    el.append(row, status);
    if (r.id === snoozingId) el.append(snoozePanel(r, settings));
    root.append(el);
  }
}

const settingsBtn = document.getElementById("settings");
if (settingsBtn) settingsBtn.addEventListener("click", () => { messenger.runtime.openOptionsPage(); window.close(); });
const closeBtn = document.getElementById("close");
if (closeBtn) closeBtn.addEventListener("click", () => window.close());

if (mode === "due") {
  messenger.storage.onChanged.addListener((changes) => {
    if (changes.reminders && !editingId && !snoozingId) render();
  });
}
render();
