# Mail Reminders for Thunderbird

![Mail Reminders for Thunderbird](docs/social-preview.png)

Attach a reminder, with a free-text note, to any email, and get notified when it's due.

## Features

- **Set a reminder in seconds** from the clock button on an open email, or from the right-click menu in the message list
- **Free-text note** saying exactly what you want to be reminded of
- **Quick times** (1 hour, 3 hours, tomorrow, next Monday, 1 week) or any date and time
- **Notify your way**, in any combination: popup window inside Thunderbird, desktop notification, open the email in a tab, mark it unread, add a tag (removed again on Done)
- **Banner on the email** showing the date and your note, red when overdue, with Edit and Done buttons and live updates
- **Reminders list** on the toolbar with an overdue badge; Open, Edit, Snooze (minutes, hours or days) and Done
- **Your defaults** for reminder time and snooze length
- Reminders missed while Thunderbird was closed are delivered at the next start
- Export and import your reminders and settings from the Settings page (backup before reinstalling)

## Install

Download the latest `.xpi` from the [Releases page](../../releases/latest), then in Thunderbird open *Add-ons and Themes → gear icon → Install Add-on From File…* and select it.

The store listing on addons.thunderbird.net is under review; once approved you can also install it by searching for "Mail Reminders".

Requires Thunderbird 115 or newer (tagging needs 121 or newer).

## Support the project

Mail Reminders is free. If you find it useful, you can support it on [Ko-fi](https://ko-fi.com/peterinio23) or through [GitHub Sponsors](https://github.com/sponsors/crypticmeta4). Entirely optional.

## Privacy

Everything is stored locally in your Thunderbird profile. The add-on makes no network connections and sends no data anywhere. See [PRIVACY.md](PRIVACY.md).

## Support

Please open an [issue](../../issues) for bug reports and feature requests. If a reminder doesn't behave as expected, open the add-on's Settings page and include the text from the **Diagnostics** box.

## Development

There is no build step. The source is in [`src/`](src). To try changes: *Tools → Developer Tools → Debug Add-ons → Load Temporary Add-on* and select `src/manifest.json`.

## License

[MIT](LICENSE) © 2026 Petros Printezis
