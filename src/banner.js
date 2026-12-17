// Runs inside every displayed email (3-pane reading pane, message tab, message window).
// Shows a banner at the top when the email has a reminder. Display only: it never alters the stored email.
(() => {
  const api = typeof messenger !== "undefined" ? messenger : browser;
  const HOST_ID = "mail-reminders-banner";
  let current = null;
  let timer = null;

  // All styling is applied through the CSS object model (not <style> / style="" markup),
  // so the email's strict content-security-policy cannot block it.
  const css = (el, obj) => {
    for (const k of Object.keys(obj)) el.style.setProperty(k, obj[k], "important");
    return el;
  };
  const h = (tag, style, text) => {
    const e = document.createElement(tag);
    if (style) css(e, style);
    if (text !== undefined && text !== null) e.textContent = text;   // text only: notes can never run as code
    return e;
  };

  const fmt = ms => new Date(ms).toLocaleString([], {
    weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit"
  });

  function remove() {
    const old = document.getElementById(HOST_ID);
    if (old) old.remove();
  }

  function button(label, onClick, overdue) {
    const b = h("button", {
      all: "initial", display: "inline-block", "box-sizing": "border-box", cursor: "pointer",
      font: "600 13px/1.2 system-ui, sans-serif", padding: "5px 12px", "border-radius": "5px",
      border: "1px solid " + (overdue ? "#a02622" : "#8a6d00"),
      background: label === "Done" ? (overdue ? "#a02622" : "#8a6d00") : "#ffffff",
      color: label === "Done" ? "#ffffff" : "#222222"
    }, label);
    b.type = "button";
    b.addEventListener("click", onClick);
    return b;
  }

  function act(action) {
    return () => { api.runtime.sendMessage({ type: "mr-action", action, id: current && current.id }).catch(() => {}); };
  }

  function render(rem) {
    current = rem;
    if (timer) { clearTimeout(timer); timer = null; }
    remove();
    if (!rem) return;
    if (!document.body) { document.addEventListener("DOMContentLoaded", () => render(current), { once: true }); return; }

    const overdue = rem.due <= Date.now();

    const host = document.createElement("div");
    host.id = HOST_ID;
    css(host, { display: "block", position: "sticky", top: "0", "z-index": "2147483647", margin: "0", padding: "0" });
    const root = host.attachShadow({ mode: "open" });

    const bar = h("div", {
      all: "initial", display: "flex", "align-items": "flex-start", gap: "14px", "box-sizing": "border-box", width: "100%",
      padding: "10px 14px", "font-family": "system-ui, sans-serif", "font-size": "14px", "line-height": "1.4",
      "border-bottom": "2px solid " + (overdue ? "#d9534f" : "#e0a800"),
      background: overdue ? "#fde3e1" : "#fff4d6", color: overdue ? "#4a0d0a" : "#3b2e00"
    });

    const main = h("div", { display: "block", flex: "1 1 auto", "min-width": "0" });
    main.append(h("div", { display: "block", "font-weight": "700" },
      "⏰ " + (overdue ? "Reminder due " + fmt(rem.due) + " (overdue)" : "Reminder for " + fmt(rem.due))));
    if (rem.note) {
      main.append(h("div", { display: "block", "margin-top": "2px", "white-space": "pre-wrap", "word-break": "break-word" }, rem.note));
    }

    const buttons = h("div", { display: "flex", gap: "6px", "flex-shrink": "0" });
    buttons.append(button("Edit", act("edit"), overdue), button("Done", act("done"), overdue));

    bar.append(main, buttons);
    root.append(bar);
    document.body.insertBefore(host, document.body.firstChild);

    // turn red at the moment it becomes due
    const wait = rem.due - Date.now();
    if (wait > 0 && wait < 2147483000) timer = setTimeout(() => render(current), wait + 500);
  }

  api.runtime.onMessage.addListener(m => {
    if (m && m.type === "mr-banner") render(m.reminder);
  });
  api.runtime.sendMessage({ type: "mr-hello" }).catch(() => {});
})();
