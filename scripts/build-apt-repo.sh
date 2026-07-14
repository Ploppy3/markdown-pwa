#!/usr/bin/env bash
#
# Build (or update) a signed APT repository under <repo_root>.
#
# Usage:  build-apt-repo.sh <input_deb_dir> <repo_root>
#
# - Copies every *.deb from <input_deb_dir> into <repo_root>/pool/main, renamed
#   canonically to "<package>_<version>_<arch>.deb" (Tauri's default name has a
#   space, which apt cannot index).
# - Regenerates Packages / Packages.gz and a signed Release/InRelease/Release.gpg
#   over the WHOLE pool, so existing versions already in <repo_root> are kept.
#
# Requires: dpkg-deb, dpkg-scanpackages, apt-ftparchive, gzip, gpg
# Env:      GPG_KEY_ID   fingerprint (or uid) of the signing key in the keyring
#
set -euo pipefail

INPUT_DIR="${1:?usage: build-apt-repo.sh <input_deb_dir> <repo_root>}"
REPO="${2:?usage: build-apt-repo.sh <input_deb_dir> <repo_root>}"
: "${GPG_KEY_ID:?GPG_KEY_ID env var is required}"

SUITE="stable"
COMPONENT="main"
ARCH="amd64"
ORIGIN="Markdown Viewer"

mkdir -p "$REPO/pool/$COMPONENT" "$REPO/dists/$SUITE/$COMPONENT/binary-$ARCH"

# Ingest .deb files under canonical, space-free names.
shopt -s nullglob
for deb in "$INPUT_DIR"/*.deb; do
  pkg=$(dpkg-deb -f "$deb" Package)
  ver=$(dpkg-deb -f "$deb" Version)
  arch=$(dpkg-deb -f "$deb" Architecture)
  dest="$REPO/pool/$COMPONENT/${pkg}_${ver}_${arch}.deb"
  cp -f "$deb" "$dest"
  echo "ingested: $(basename "$deb") -> ${pkg}_${ver}_${arch}.deb"
done
shopt -u nullglob

cd "$REPO"

# Package index (Filename is relative to repo root, e.g. pool/main/...).
dpkg-scanpackages --arch "$ARCH" "pool/$COMPONENT" > "dists/$SUITE/$COMPONENT/binary-$ARCH/Packages"
gzip -9 -kf "dists/$SUITE/$COMPONENT/binary-$ARCH/Packages"

# Release file with checksums of the indices.
apt-ftparchive \
  -o "APT::FTPArchive::Release::Origin=$ORIGIN" \
  -o "APT::FTPArchive::Release::Label=$ORIGIN" \
  -o "APT::FTPArchive::Release::Suite=$SUITE" \
  -o "APT::FTPArchive::Release::Codename=$SUITE" \
  -o "APT::FTPArchive::Release::Architectures=$ARCH" \
  -o "APT::FTPArchive::Release::Components=$COMPONENT" \
  release "dists/$SUITE" > "dists/$SUITE/Release"

# Sign the Release (detached + inline).
cd "dists/$SUITE"
rm -f Release.gpg InRelease
gpg --batch --yes --pinentry-mode loopback --default-key "$GPG_KEY_ID" -abs -o Release.gpg Release
gpg --batch --yes --pinentry-mode loopback --default-key "$GPG_KEY_ID" --clearsign -o InRelease Release

echo "apt repo built at: $REPO"
