#!/usr/bin/env bash
# SessionStart hook: installs the RTK binary (https://github.com/rtk-ai/rtk) in
# Claude Code cloud sessions, so .claude/hooks/rtk-rewrite.sh can compress
# command output. On your own computer it does nothing: install RTK yourself
# (see its README) if you want it there; the rewrite hook skips when rtk is absent.
# The version and checksum are pinned: to upgrade, change both together.
set -u
RTK_VERSION="v0.49.0"
RTK_SHA256="7278231dfd7e6a730a4ab7f847b195bcf02289c2d57622b0dab75a6411100c8f"
ASSET="rtk-x86_64-unknown-linux-musl.tar.gz"

[ "${CLAUDE_CODE_REMOTE:-}" = "true" ] || exit 0
[ "$(uname -s)-$(uname -m)" = "Linux-x86_64" ] || exit 0
BIN_DIR="$HOME/.local/bin"
if [ -x "$BIN_DIR/rtk" ] && "$BIN_DIR/rtk" --version 2>/dev/null | grep -q "${RTK_VERSION#v}"; then
  exit 0
fi

TMP=$(mktemp -d) || exit 0
trap 'rm -rf "$TMP"' EXIT
if ! curl -fsSL --retry 3 -o "$TMP/rtk.tgz" \
  "https://github.com/rtk-ai/rtk/releases/download/${RTK_VERSION}/${ASSET}"; then
  echo "[rtk] download failed; continuing without RTK" >&2
  exit 0
fi
if [ "$(sha256sum "$TMP/rtk.tgz" | awk '{print $1}')" != "$RTK_SHA256" ]; then
  echo "[rtk] checksum mismatch; not installing" >&2
  exit 0
fi
tar -xzf "$TMP/rtk.tgz" -C "$TMP" rtk && mkdir -p "$BIN_DIR" && install -m 755 "$TMP/rtk" "$BIN_DIR/rtk"
echo "[rtk] installed $("$BIN_DIR/rtk" --version 2>/dev/null)" >&2
exit 0
