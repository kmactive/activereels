# Reel Downloader

Free replacement for the paid Apify download actors. Saves the original
upload of a reel/short from **YouTube, Instagram, Facebook and TikTok** to
your Mac, plus a spreadsheet log of each post's caption and stats.

Only use it for your clients' own content or content you have rights to.

## Why it runs on your Mac (not on Vercel)

- Vercel functions time out, have no video tools, and their server
  addresses get blocked by Instagram/TikTok fast.
- On your Mac it's free, uses your normal home internet (rarely blocked),
  and can borrow your browser login for Instagram/Facebook.
- If we later want the app to pull reels automatically, the same script can
  run on a small always-on worker. Not needed to start.

## Use it

1. Double-click **Reel Downloader.command**.
   - First time only: macOS may say it's from an unidentified developer.
     Right-click the file → **Open** → **Open**.
   - First run takes 1–2 minutes to set up. After that, a few seconds.
2. A page opens in your browser. Paste links, one per line.
3. For **Instagram/Facebook**, set "Use my login from" to the browser you're
   logged in on (Chrome is the easiest). Mac may ask for your password once
   so it can read that browser's login. Safari needs Full Disk Access for
   Terminal, so prefer Chrome.
4. Click **Download**. Files land in `Downloads/Reels/<Platform>/`.
5. `Downloads/Reels/downloads.csv` gets one row per video: platform, link,
   creator, date, length, views, likes, comments, caption, file.

Keep the Terminal window open while you use it; close it to stop.

## About watermarks

- **TikTok:** it skips TikTok's watermarked copy and saves the clean
  original stream.
- **YouTube, Instagram, Facebook:** these don't add a watermark to the
  file, so you get the clean original.
- It does **not** remove logos or text burned into the video itself, and it
  does not get around DRM.

## Repost batch (WarriorBabe reposts)

Downloads every repost in one go, so the team gets the original file
instead of a "download from snaptik" note.

1. Claude keeps the **Repost queue** sheet up to date. It lives in the
   shared Drive folder **WarriorBabe Reposts (original reel files)**
   (anyone with the link can view and edit). One row per repost: ClickUp
   task, original post link, and the file name to save it under.
2. Double-click **Repost Batch.command**. It uses your Chrome login for
   Instagram. It reads the sheet link from `reposts-sheet.txt`.
3. Each reel is saved as `WB Repost NN - <title> [<ClickUp task id>].mp4`:
   - If Google Drive for desktop is installed and that folder is in your
     My Drive, files go straight into it and upload on their own.
   - Otherwise they go to `Downloads/Reels/Reposts/`. Drag them into the
     Drive folder.
4. Tell Claude when they're in Drive. Claude matches each file to its
   ClickUp task by the id in the name and adds the Drive link to the task.

Rerunning is safe: files you already have are skipped.

## Command line (optional)

```
./"Reel Downloader.command" https://www.tiktok.com/@user/video/123
./"Reel Downloader.command" --file links.txt --browser chrome
./"Reel Downloader.command" --out ~/Desktop/clips URL
```

## If something fails

- **Instagram/Facebook "login required" / "empty media":** pick your browser
  under "Use my login from" and make sure you're logged in there.
- **"Couldn't read chrome logins":** quit Chrome fully (Cmd+Q) and retry.
- **A platform suddenly stops working:** close and reopen the app. It
  updates yt-dlp (the engine) on every start, and fixes usually ship within
  days.
- Heavy use (hundreds a day from one account login) can get the account
  rate-limited. Space out big batches.

## How it works

- `reels.py` wraps [yt-dlp](https://github.com/yt-dlp/yt-dlp) (open source,
  free) with a tiny local page at `http://127.0.0.1:8765`.
- `uv` installs Python, yt-dlp, ffmpeg (to join video+audio) and deno
  (YouTube needs it) in its own folder. Nothing system-wide, no Homebrew.
- Prefers MP4 (H.264/AAC) so files open in CapCut, Premiere and Drive.
