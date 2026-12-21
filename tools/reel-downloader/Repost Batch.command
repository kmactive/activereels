#!/bin/bash
# Double-click to download every repost in the "Repost queue" sheet.
# Each reel is saved under its planned name (it ends in the ClickUp task id)
# into the shared Drive folder "WarriorBabe Reposts (original reel files)"
# if Google Drive for desktop is installed, otherwise into
# Downloads/Reels/Reposts (drag that folder's files into the Drive folder).
# Safe to run again: files you already have are skipped.
cd "$(dirname "$0")" || exit 1

SHEET="$(head -n 1 reposts-sheet.txt 2>/dev/null)"
if [ -z "$SHEET" ]; then
  echo "Missing reposts-sheet.txt (it holds the Repost queue sheet link)."; read -r; exit 1
fi

export PATH="$HOME/.local/bin:$PATH"
if ! command -v uv >/dev/null 2>&1; then
  echo "First-time setup: installing uv (a small Python helper)..."
  curl -LsSf https://astral.sh/uv/install.sh | sh || {
    echo "Setup failed. Check your internet connection and try again."; read -r; exit 1; }
  export PATH="$HOME/.local/bin:$PATH"
fi

# Chrome login is what Instagram needs. Quit Chrome (Cmd+Q) first if it
# says it can't read the login.
uv run --quiet --python 3.12 --upgrade-package yt-dlp --script reels.py \
  --reposts "$SHEET" --browser chrome "$@"
echo
echo "Finished. Press Return to close."
read -r
