# StackEdit Desktop (offline)

[StackEdit](https://github.com/benweet/stackedit) as a self-contained macOS app. The editor is built from source and bundled in the app: nothing is loaded from stackedit.io, and the app can not reach the network.

Forked from [SanjaySunil/stackedit-desktop](https://github.com/SanjaySunil/stackedit-desktop), which opens the stackedit.io website in a window.

## What changed

| | Original wrapper | This fork |
|---|---|---|
| Editor | Loaded from stackedit.io at every launch | Vendored in `vendor/stackedit`, bundled at build time |
| Cloud sync, publishing, accounts, sponsoring | StackEdit's | Removed from the source |
| PDF export | Document uploaded to stackedit.io | Rendered on this Mac |
| HTML export | Links to a stackedit.io stylesheet | Self-contained file, web pictures and frames become links |
| Comments | Need a Google account | Local |
| Web pictures | Loaded | Never loaded, embed them instead |

Pandoc export (server side upstream), revision history (stored by the sync providers) and additional workspaces (all of them remote) are not available.

## Build

Needs Node.js 22.12 or later, on an Apple Silicon Mac.

```sh
npm ci
npm run dist
```

The app is created in `dist/app/mac-arm64`, move it to `/Applications`. It has an ad-hoc signature, which is fine on the Mac that built it. Distributing it to other Macs requires a Developer ID certificate and notarization.

`npm start` runs it without packaging.

### Tests

```sh
npm run test:unit
npm run test:e2e
```

End-to-end tests run in a Linux container on a virtual display, so that no window opens on your desktop. They need Apple's [`container`](https://github.com/apple/container), or Docker with `CONTAINER_TOOL=docker`.

## Privacy and HIPAA

**No software is HIPAA compliant by itself.** Compliance covers your organization's risk analysis, policies, access control, training and so on. This app is designed to be easy to fit in: it keeps documents on the workstation and gives them no way out besides the ones you use deliberately.

What the app does:

- **No network access.** Every request is refused by the session, host names and IP addresses do not resolve, and a content security policy blocks connections from the page. Tests attempt to get through each path.
- **No telemetry, crash upload, or automatic update.** Updating is up to you, see below.
- **Links ask first**, showing the full address, before opening in your browser. Links too long to be shown are refused.
- **Isolation.** Sandboxed page without Node.js access. Template helpers run in a worker without access to the page. The debugging switches of Electron, Node.js and Chromium are disabled in the packaged app. This does not protect from malicious software running under your account: the app is not signed with the hardened runtime.
- **Warns when FileVault is off.** *StackEdit Desktop › Privacy Status…* shows the current state.

What remains your responsibility:

- **Encryption at rest is FileVault's.** Documents are stored unencrypted by the app in `~/Library/Application Support/StackEdit Desktop`, readable by your macOS account only. Other software running under your account can read them. There is no app password and no audit log.
- **Backups.** Time Machine includes that folder: encrypt the backup disk.
- **Custom templates** can add anything to an export, including links to remote scripts.
- **Exports and workspace backups** are regular files. Backups contain documents, folders, comments and templates, but not the settings. Mind folders synchronized by iCloud Drive, Dropbox and so on, including *Documents* if iCloud syncs it.
- **The clipboard** is shared with your other Apple devices when Handoff is on.
- **Updates.** Electron embeds Chromium, which gets security fixes frequently. Update `electron` in `package.json` and rebuild regularly.
- **Deleting** a document does not securely erase it from the disk.

## How it works

- `vendor/stackedit`: StackEdit v5.15.4, imported with `git subtree`, then patched in separate commits. `git log -- vendor/stackedit` lists the changes.
- `src/main`: Electron main process. `network.js` holds the network rules, `assets.js` serves the editor on `stackedit://app/`, `pdf.js` renders PDFs.
- `src/preload`: the bridge exposed to the page.
- `src/renderer`: entry point of the page, connects the native menus to StackEdit.

To merge a later version of StackEdit:

```sh
git subtree pull --prefix=vendor/stackedit https://github.com/benweet/stackedit.git <tag> --squash
```

## License

The desktop wrapper is distributed under the MIT License, © 2021 Sanjay Sunil. StackEdit is distributed under the [Apache License 2.0](../vendor/stackedit/LICENSE), © Dock5 Software Ltd. Files under `vendor/stackedit` were modified, see the history.
