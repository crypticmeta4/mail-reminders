(async () => {
  const $ = id => document.getElementById(id);
  const params = new URLSearchParams(location.search);
  let msg;
  if (params.has("messageId")) {
    // opened from the right-click menu in a small window
    document.body.classList.add("wide");
    msg = await messenger.messages.get(parseInt(params.get("messageId"), 10));
  } else {
    const [tab] = await messenger.tabs.query({ active: true, currentWindow: true });
    msg = await messenger.messageDisplay.getDisplayedMessage(tab.id);
  }
  if (!msg) { document.body.textContent = "Open an email first."; return; }

  $("meta").textContent = msg.subject + " — " + msg.author;
  Reminders.addPresets($("presets"), $("when"));

  const settings = await Reminders.settings();
  const list = await Reminders.all();
  const existing = list.find(r => r.headerMessageId === msg.headerMessageId);
  $("when").value = Reminders.toInput(existing ? existing.due : Reminders.defaultDue(settings));
  if (existing) { $("note").value = existing.note || ""; $("remove").hidden = false; }

  $("save").addEventListener("click", async () => {
    const due = new Date($("when").value).getTime();
    if (!due) return;
    const fresh = await Reminders.all();
    const entry = {
      ...(existing || {}),
      id: existing ? existing.id : crypto.randomUUID(),
      headerMessageId: msg.headerMessageId,
      subject: msg.subject, author: msg.author,
      folder: msg.folder
        ? { id: msg.folder.id, accountId: msg.folder.accountId, path: msg.folder.path, name: msg.folder.name }
        : (existing && existing.folder) || null,
      due, note: $("note").value.trim(),
      notified: existing && existing.due === due ? existing.notified : false
    };
    const idx = fresh.findIndex(r => r.headerMessageId === msg.headerMessageId);
    if (idx >= 0) fresh[idx] = entry; else fresh.push(entry);
    await Reminders.save(fresh);
    window.close();
  });

  $("remove").addEventListener("click", async () => {
    await Reminders.removeTag(existing);
    const fresh = (await Reminders.all()).filter(r => r.headerMessageId !== msg.headerMessageId);
    await Reminders.save(fresh);
    window.close();
  });
})();
