# Mac Authenticator

A compact desktop two-factor authenticator for macOS and Windows.

## Features

- TOTP codes with live countdowns
- Manual setup-key entry
- Screen QR scanning
- Google Authenticator migration QR import
- Search and saved account ordering
- Backup export/import for moving accounts between computers
- Chrome and Edge extension for filling 2FA fields
- GitHub Releases based auto-updates

Backup files contain account setup secrets. Store them privately.

## Development

```bash
npm install
npm start
```

## Build

```bash
npm run dist:mac
npm run dist:win
npm run dist:extension
```

## Browser Extension

The Chrome/Edge extension lives in `extension/`.

1. In the desktop app, use Backup -> Export logins.
2. In Chrome or Edge, open `chrome://extensions` or `edge://extensions`.
3. Enable Developer mode.
4. Load unpacked and select the `extension/` folder.
5. Open the extension options page and import the backup file.

When a likely 2FA field is focused, the extension shows a searchable code picker. Click a code to fill it into the focused field.

## Releases and Updates

The app checks GitHub Releases for updates when running as a packaged app.
Push a version tag such as `v0.1.1` to run the release workflow and publish macOS and Windows installer assets with updater metadata.
