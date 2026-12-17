#!/bin/bash
# Double-click to open Reel Downloader. First run installs what it needs
# (about 1-2 minutes); after that it opens in a few seconds.
cd "$(dirname "$0")" || exit 1

export PATH="$HOME/.local/bin:$PATH"
if ! command -v uv >/dev/null 2>&1; then
  echo "First-time setup: installing uv (a small Python helper)..."
  curl -LsSf https://astral.sh/uv/install.sh | sh || {
    echo "Setup failed. Check your internet connection and try again."; read -r; exit 1; }
  export PATH="$HOME/.local/bin:$PATH"
fi

# --upgrade-package keeps yt-dlp current: platforms change often and
# updates are what keep downloads working.
exec uv run --quiet --python 3.12 --upgrade-package yt-dlp --script reels.py "$@"
