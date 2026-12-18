(async () => {
  const $ = id => document.getElementById(id);
  const checks = ["desktop", "popup", "openTab", "markUnread", "tag"];
  let s = await Reminders.settings();
  const say = t => { $("status").textContent = t; };

  checks.forEach(k => { $(k).checked = !!s[k]; });
  $("defaultMode").value = s.defaultMode;
  $("defaultAmount").value = s.defaultAmount;
  $("defaultUnit").value = s.defaultUnit;
  $("defaultTime").value = s.defaultTime;
  $("snoozeAmount").value = s.snoozeAmount;
  $("snoozeUnit").value = s.snoozeUnit;

  async function fillTags(selected) {
    const sel = $("tagKey");
    sel.replaceChildren(new Option("— choose a tag —", ""));
    try {
      for (const t of await Reminders.listTags()) sel.add(new Option(t.tag, t.key));
    } catch (e) { say("Couldn't read your tags (needs Thunderbird 121+)."); }
    sel.add(new Option("➕ Create new tag “Reminder”", "__new__"));
    sel.value = selected || "";
    if (sel.value !== (selected || "")) sel.value = "";
  }
  await fillTags(s.tagKey);

  const syncUi = () => {
    $("tagKey").disabled = !$("tag").checked;
    $("offsetRow").hidden = $("defaultMode").value !== "offset";
  };
  syncUi();

  async function persist() {
    checks.forEach(k => { s[k] = $(k).checked; });
    const v = $("tagKey").value;
    if (v !== "__new__") s.tagKey = v;

    s.defaultMode = $("defaultMode").value;
    s.defaultUnit = $("defaultUnit").value;
    s.snoozeUnit = $("snoozeUnit").value;
    if ($("defaultTime").value) s.defaultTime = $("defaultTime").value;
    const da = parseInt($("defaultAmount").value, 10);
    if (da >= 1) s.defaultAmount = da;
    const sa = parseInt($("snoozeAmount").value, 10);
    if (sa >= 1) s.snoozeAmount = sa;

    await Reminders.saveSettings(s);
    say(s.tag && !s.tagKey ? "Saved ✓ — now choose which tag to use." : "Saved ✓");
  }

  [...checks, "defaultMode", "defaultUnit", "defaultTime", "defaultAmount", "snoozeAmount", "snoozeUnit"]
    .forEach(id => $(id).addEventListener("change", () => { syncUi(); persist(); }));

  $("tagKey").addEventListener("change", async () => {
    if ($("tagKey").value === "__new__") {
      try { await Reminders.createTag("reminder", "Reminder", "#D9534F"); }
      catch (e) { /* probably exists already – fine */ }
      await fillTags("reminder");
      if ($("tagKey").value !== "reminder") { say("Couldn't create the tag. Create one in Thunderbird settings and pick it here."); return; }
    }
    persist();
  });

  async function showDiag() {
    const { lastDelivery: d, bannerStatus: b } = await messenger.storage.local.get(["lastDelivery", "bannerStatus"]);
    const bannerLine = "Reminder banner: " + (!b ? "no information yet" :
      "script " + b.registered + "; " + (b.lastHello ? "last loaded in an email at " + new Date(b.lastHello).toLocaleTimeString() : "has not loaded in any email yet"));
    if (!d) { $("diag").textContent = bannerLine + "\n\nNothing has fired yet. Use “Send a test reminder”, or wait for a reminder to come due."; return; }
    const on = v => v ? "on" : "off";
    const lines = [
      bannerLine,
      "Last run: " + new Date(d.time).toLocaleString(),
      "Settings used: desktop=" + on(d.settings.desktop) + ", popup=" + on(d.settings.popup) +
        ", open tab=" + on(d.settings.openTab) + ", tag=" + on(d.settings.tag) +
        (d.settings.tag ? " (" + (d.settings.tagKey || "none chosen") + ")" : "") +
        ", mark unread=" + on(d.settings.markUnread),
      "Popup window: " + d.popup
    ];
    for (const it of d.items) {
      lines.push("", "Reminder: " + it.subject);
      lines.push("  desktop notification: " + it.results.desktop);
      lines.push("  email actions: " + it.results.email);
    }
    $("diag").textContent = lines.join("\n");
  }

  // ----- About section (everything comes from manifest.json, so there is a single place to edit) -----
  {
    const mf = messenger.runtime.getManifest();
    const base = (mf.homepage_url || "").replace(/\/+$/, "");
    $("aboutVersion").textContent = "version " + mf.version;
    $("aboutAuthor").textContent = mf.author || "";
    const wire = (id, url, label) => {
      const a = $(id);
      if (!url) { a.hidden = true; return; }
      a.href = url;
      if (label) a.textContent = label;
      a.addEventListener("click", ev => {
        ev.preventDefault();
        // external pages must open in the real browser, not inside Thunderbird
        Promise.resolve().then(() => messenger.windows.openDefaultBrowser(url))
          .catch(() => window.open(url, "_blank", "noopener"));
      });
    };
    wire("projectLink", base, base);
    wire("issuesLink", base ? base + "/issues" : "");
    wire("supportLink", "https://ko-fi.com/peterinio23");
    wire("sponsorLink", "https://github.com/sponsors/crypticmeta4");
  }

  // ----- Backup: export / import (reminders + settings) -----
  {
    const bs = t => { $("backupStatus").textContent = t; };
    $("exportBtn").addEventListener("click", async () => {
      try {
        const data = {
          app: "mail-reminders",
          format: 1,
          exportedAt: new Date().toISOString(),
          version: messenger.runtime.getManifest().version,
          reminders: await Reminders.all(),
          settings: await Reminders.settings()
        };
        const text = JSON.stringify(data, null, 2);
        const name = "mail-reminders-backup-" + new Date().toISOString().slice(0, 10) + ".json";
        const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
        const a = document.createElement("a");
        a.href = url; a.download = name;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 10000);
        // fallback if the download doesn't start: the text can be copied by hand
        $("exportText").value = text; $("exportText").hidden = false;
        bs("Exported " + data.reminders.length + " reminder(s) to " + name + ". If no file was saved, copy the text below into a .json file.");
      } catch (e) { bs("Export failed: " + e.message); }
    });

    $("importBtn").addEventListener("click", () => $("importFile").click());
    $("importFile").addEventListener("change", async () => {
      const f = $("importFile").files[0];
      $("importFile").value = "";
      if (!f) return;
      try {
        const data = JSON.parse(await f.text());
        if (!data || data.app !== "mail-reminders" || !Array.isArray(data.reminders)) throw new Error("this is not a Mail Reminders backup file");
        const current = await Reminders.all();
        const have = new Set(current.map(r => r.id));
        let added = 0, skipped = 0, invalid = 0;
        for (const r of data.reminders) {
          if (!r || typeof r.id !== "string" || typeof r.due !== "number") { invalid++; continue; }
          if (have.has(r.id)) { skipped++; continue; }
          current.push(r); have.add(r.id); added++;
        }
        await Reminders.save(current);
        let settingsMsg = "";
        if (data.settings && typeof data.settings === "object" && confirm("Also restore the settings from the backup (this replaces your current settings)?")) {
          await Reminders.saveSettings(Object.assign({}, await Reminders.settings(), data.settings));
          settingsMsg = " Settings restored — reopen this page to see them.";
        }
        bs("Imported " + added + " reminder(s); " + skipped + " already present" + (invalid ? "; " + invalid + " invalid entry(ies) ignored" : "") + "." + settingsMsg);
      } catch (e) { bs("Import failed: " + e.message); }
    });
  }
  $("refreshDiag").addEventListener("click", showDiag);
  showDiag();

  $("test").addEventListener("click", async () => {
    const list = await Reminders.all();
    list.push({
      id: crypto.randomUUID(), headerMessageId: "",
      subject: "Test reminder", author: "Mail Reminders",
      due: Date.now() - 1000, note: "If you can see this, your notification settings work. Click Done to remove it.",
      notified: false
    });
    await Reminders.save(list);
    say("Test reminder created — it should show up within a few seconds.");
    setTimeout(showDiag, 4000);
  });
})();
