# Releasing the extension

The Chrome extension ships as a zip attached to a GitHub Release, so judges can install it without
building anything. Pushing and publishing are done by hand.

## 1. Build and check the zip

```powershell
pnpm install
pnpm extension:release
```

`extension:release` runs `pnpm extension:zip` (a production `wxt zip`), then
`scripts/release-extension.ts`, which refuses to continue unless the zipped manifest is a clean
release build, and copies the zip to:

```text
release/between-the-lines-extension-1.0.0.zip   (gitignored)
```

The check: name "Between the Lines", version equal to `apps/extension/package.json` (`1.0.0`),
icons present, permissions only `sidePanel`, `storage`, `tts`, `activeTab`, and host permissions
only YouTube and the deployed API. Release builds use the deployed API by default and have the
debug overlays and console logging compiled out (they need `wxt` dev mode or `WXT_BTL_DEBUG=true`).
Don't set `WXT_BTL_DEBUG` or `WXT_BTL_API_URL` when building a release.

Manifest of `1.0.0` (checked by unzipping it on Dec 1, 2026):

| Field                       | Value                                                                                      |
| --------------------------- | ------------------------------------------------------------------------------------------ |
| `name` / `version`          | Between the Lines / 1.0.0                                                                  |
| `permissions`               | `sidePanel`, `storage`, `tts`, `activeTab`                                                 |
| `host_permissions`          | `*://www.youtube.com/*`, `https://between-the-lines-api.nhnihal100200.workers.dev/*`       |
| `optional_host_permissions` | `<all_urls>`: asked for only if frame capture fails, never at install                      |
| Content scripts             | `www.youtube.com` and `m.youtube.com`                                                      |
| Commands                    | Alt+Shift+D toggle descriptions, Alt+Shift+L repeat the last one                           |
| Icons                       | 16, 32, 48, 96, 128 px                                                                     |
| Size                        | about 240 KB (background, side panel, two content scripts, CSS, icons; no source maps)     |

To check it yourself: unzip it anywhere, read `manifest.json`, then load the folder with
`chrome://extensions` → Developer mode → Load unpacked.

## 2. Publish the GitHub Release

After committing and pushing `main`:

```powershell
gh release create v1.0.0 release/between-the-lines-extension-1.0.0.zip `
  --repo Israk-Arafat/Between-the-Lines `
  --target main `
  --title "Between the Lines 1.0.0" `
  --notes-file docs/release-notes-v1.0.0.md
```

This creates the `v1.0.0` tag on `main`, uploads the zip and uses
[release-notes-v1.0.0.md](release-notes-v1.0.0.md) as the description. Then check that
https://github.com/Israk-Arafat/Between-the-Lines/releases/latest shows the zip, download it and
load it unpacked once.

To replace the zip on an existing release: `gh release upload v1.0.0 <zip> --clobber`.

## Next versions

Bump `version` in `apps/extension/package.json`, run `pnpm extension:release` again, and create
`v<version>` the same way with a new notes file.
