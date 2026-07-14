# Releasing

Releases are **tag-driven**. Pushing a Git tag that matches `v*` triggers
[`.github/workflows/release.yml`](.github/workflows/release.yml), which builds
the app on Ubuntu and Windows and publishes a GitHub Release with the installers
attached. Merging to `master` does **not** release anything on its own.

## Cutting a release

1. **Bump the version** (keep both in sync — `tauri.conf.json` is the source of
   truth for the installer version):
   - `src-tauri/tauri.conf.json` → `version`
   - `src-tauri/Cargo.toml` → `package.version`

   Use the same number for the tag below (without leading `v` in the files,
   e.g. files say `0.2.0`, tag is `v0.2.0`).

2. **Merge to `master`** (via PR) and pull it locally:

   ```bash
   git checkout master && git pull
   ```

3. **Tag and push** — this is what fires the release:

   ```bash
   git tag v0.2.0
   git push origin v0.2.0
   ```

4. CI builds both platforms and creates a GitHub Release named
   `Markdown Viewer v0.2.0` with the artifacts below. Watch it:

   ```bash
   gh run watch --exit-status
   ```

## What gets published

| Platform | Artifacts |
|----------|-----------|
| Ubuntu   | `.deb`, `.rpm`, `.AppImage` |
| Windows  | `.msi` (WiX), `.exe` (NSIS) |

## CI triggers at a glance

| Event | What runs |
|-------|-----------|
| Push tag `v*` | Build **and** create a GitHub Release with installers |
| Pull request  | Build only (verification); artifacts uploaded to the run |
| Manual (`workflow_dispatch`) | Build only |

A `concurrency` guard cancels an in-progress run when a newer one starts for the
same ref, so rapid pushes don't pile up.

## Testing a build without releasing

- Open/update a PR, or trigger the workflow manually:

  ```bash
  gh workflow run release.yml --ref <branch>
  ```

  (`workflow_dispatch` only works once the workflow exists on the default
  branch.) The installers are attached to the workflow run as artifacts.

## Notes

- **Unsigned builds.** Windows `.exe`/`.msi` are unsigned, so SmartScreen shows a
  warning on first run; Linux AppImages are unsigned too. Code signing is
  optional and not required to build or run.
- **Linux rendering.** The Linux build uses the system WebKitGTK webview (not
  Chromium). Sanity-check Mermaid diagrams in the AppImage after a release.
- **GitHub Actions cost.** Free — public repo on standard runners.
