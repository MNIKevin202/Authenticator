# Mac Authenticator

A compact desktop two-factor authenticator for macOS and Windows.

## Features

- TOTP codes with live countdowns
- Manual setup-key entry
- Screen QR scanning
- Google Authenticator migration QR import
- Search and saved account ordering
- Backup export/import for moving accounts between computers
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
```

## Releases and Updates

The app checks GitHub Releases for updates when running as a packaged app.
Push a version tag such as `v0.1.1` to run the release workflow and publish macOS and Windows installer assets with updater metadata.
