# Installing Markdown Viewer

Downloads for every release are on the
[Releases page](https://github.com/Ploppy3/markdown-pwa/releases).

## Linux — APT repository (recommended, auto-updates)

Installing from the APT repo means `.md` file associations work automatically
**and** you get updates through your normal `apt upgrade`. One-time setup:

```bash
sudo install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://ploppy3.github.io/markdown-pwa/markdown-viewer-archive-keyring.gpg \
  | sudo tee /etc/apt/keyrings/markdown-viewer.gpg > /dev/null

echo "deb [signed-by=/etc/apt/keyrings/markdown-viewer.gpg] https://ploppy3.github.io/markdown-pwa stable main" \
  | sudo tee /etc/apt/sources.list.d/markdown-viewer.list

sudo apt update
sudo apt install markdown-viewer
```

Updating later (or via unattended-upgrades):

```bash
sudo apt update && sudo apt upgrade
```

## Linux — one-off .deb / .rpm

Grab the `.deb` or `.rpm` from a release and install it directly. File
associations work, but these **do not auto-update** — use the APT repo above for
that.

```bash
sudo apt install ./markdown-viewer_*.deb      # Debian/Ubuntu
sudo dnf install ./markdown-viewer-*.rpm       # Fedora/RHEL
```

## Linux — AppImage (portable, self-contained)

Download the `.AppImage`, make it executable, and run it:

```bash
chmod +x 'Markdown Viewer_*.AppImage'
./'Markdown Viewer_'*.AppImage
```

Note: an AppImage does **not** register file associations or a menu entry on its
own — use [AppImageLauncher](https://github.com/TheAssassin/AppImageLauncher) for
that, or prefer the APT repo above.

## Windows

Download and run the `.exe` (NSIS) or `.msi` installer from a release. It
registers `.md`/`.markdown` associations on install. (Builds are unsigned, so
SmartScreen shows a warning on first run — choose *More info → Run anyway*.)
