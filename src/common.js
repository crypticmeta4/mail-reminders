// Shared helpers (loaded by the background script, popups and options page)
const DEFAULT_SETTINGS = {
  desktop: true,     // OS desktop notification
  popup: true,       // popup window inside Thunderbird
  openTab: false,    // open the email in a tab
  tag: false,        // add a tag to the email
  tagKey: "",
  markUnread: false, // mark the email as unread
  // default time for NEW reminders
  defaultMode: "tomorrow",   // "tomorrow" = tomorrow at defaultTime, "offset" = N units from now
  defaultTime: "09:00",      // also used by the Tomorrow / Next Monday / In 1 week buttons
  defaultAmount: 1,
  defaultUnit: "hours",
  // default snooze length
  snoozeAmount: 15,
  snoozeUnit: "minutes"
};

function raceTimeout(p, ms) {
  return Promise.race([
    p,
    new Promise((_, rej) => setTimeout(() => rej(new Error("timed out after " + ms / 1000 + "s")), ms))
  ]);
}

const Reminders = {
  async all() {
    const { reminders = [] } = await messenger.storage.local.get("reminders");
    return reminders;
  },
  async save(list) {
    await messenger.storage.local.set({ reminders: list });
  },
  async settings() {
    const { settings } = await messenger.storage.local.get("settings");
    return { ...DEFAULT_SETTINGS, ...(settings || {}) };
  },
  async saveSettings(s) {
    await messenger.storage.local.set({ settings: s });
  },

  // Message IDs change between sessions, so we look the mail up by its Message-ID header.
  // Searching inside the email's own folder is fast; searching the whole profile can be very slow
  // (or never finish), so that is only the fallback. `info.log` collects what happened, for diagnostics.
  async find(headerMessageId, folder, info) {
    if (!headerMessageId) return [];
    const tries = [];
    if (folder) {
      tries.push(["same-folder search",
        folder.id ? { headerMessageId, folderId: folder.id }
                  : { headerMessageId, folder: { accountId: folder.accountId, path: folder.path } },
        30000]);
    }
    tries.push(["whole-profile search", { headerMessageId }, 60000]);
    for (const [label, qi, ms] of tries) {
      const t0 = Date.now();
      try {
        const res = await raceTimeout(messenger.messages.query(qi), ms);
        if (info) info.log.push(label + ": " + res.messages.length + " result(s) in " + (Date.now() - t0) + " ms");
        if (res.messages.length) return res.messages;
      } catch (e) {
        if (info) info.log.push(label + ": " + ((e && e.message) || e) + " after " + (Date.now() - t0) + " ms");
      }
    }
    return [];
  },
  async open(r) {
    const msgs = await Reminders.find(r.headerMessageId, r.folder);
    if (!msgs.length) return false;
    await raceTimeout(messenger.messageDisplay.open({ messageId: msgs[0].id, location: "tab" }), 15000);
    return true;
  },

  // Tags use the messages.tags API (Thunderbird 121+). On older versions tagging is simply unavailable.
  async listTags() {
    if (!messenger.messages.tags) throw new Error("tags need Thunderbird 121 or newer");
    return messenger.messages.tags.list();
  },
  async createTag(key, name, color) {
    if (!messenger.messages.tags) throw new Error("tags need Thunderbird 121 or newer");
    return messenger.messages.tags.create(key, name, color);
  },
  // Remove the tag we added (called when a reminder is marked Done / removed)
  async removeTag(r) {
    if (!r.tagApplied || !r.headerMessageId) return;
    try {
      for (const m of await Reminders.find(r.headerMessageId, r.folder)) {
        const tags = (m.tags || []).filter(t => t !== r.tagApplied);
        await messenger.messages.update(m.id, { tags });
      }
    } catch (e) { console.error("removeTag failed", e); }
  },

  // Time helpers
  fmt(ms) {
    return new Date(ms).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
  },
  // N minutes/hours/days from now (days are calendar days, so DST-safe)
  addDuration(amount, unit, from = Date.now()) {
    amount = Number(amount) || 1;
    if (unit === "days") {
      const d = new Date(from);
      d.setDate(d.getDate() + Math.round(amount));
      return d.getTime();
    }
    return from + amount * (unit === "minutes" ? 60000 : 3600000);
  },
  // a given clock time ("HH:MM") N days ahead
  atTime(daysAhead, hhmm) {
    const [h, m] = (hhmm || "09:00").split(":").map(Number);
    const d = new Date();
    d.setDate(d.getDate() + daysAhead);
    d.setHours(h || 0, m || 0, 0, 0);
    return d.getTime();
  },
  nextMonday(hhmm) {
    const add = ((8 - new Date().getDay()) % 7) || 7;
    return Reminders.atTime(add, hhmm);
  },
  // the pre-filled time for a new reminder, per the user's settings
  defaultDue(s) {
    return s.defaultMode === "offset"
      ? Reminders.addDuration(s.defaultAmount, s.defaultUnit)
      : Reminders.atTime(1, s.defaultTime);
  },
  toInput(ms) {
    const d = new Date(ms - new Date(ms).getTimezoneOffset() * 60000);
    return d.toISOString().slice(0, 16);
  },
  // Quick-pick buttons that fill a datetime-local input
  async addPresets(container, input) {
    const s = await Reminders.settings();
    const presets = [
      ["In 1 hour", () => Reminders.addDuration(1, "hours")],
      ["In 3 hours", () => Reminders.addDuration(3, "hours")],
      ["Tomorrow " + s.defaultTime, () => Reminders.atTime(1, s.defaultTime)],
      ["Next Monday", () => Reminders.nextMonday(s.defaultTime)],
      ["In 1 week", () => Reminders.atTime(7, s.defaultTime)]
    ];
    for (const [label, fn] of presets) {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = label;
      b.addEventListener("click", () => { input.value = Reminders.toInput(fn()); });
      container.append(b);
    }
  }
};
