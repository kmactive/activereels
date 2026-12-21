# /// script
# requires-python = ">=3.10"
# dependencies = [
#   "yt-dlp[default]",
#   "imageio-ffmpeg",
#   "deno",
# ]
# ///
"""Reel Downloader: save the original upload of a reel/short from
YouTube, Instagram, Facebook or TikTok to this computer.

Free replacement for the paid Apify download actors. Built on yt-dlp.

    uv run reels.py                      # opens the simple page in your browser
    uv run reels.py URL [URL ...]        # download from the command line
    uv run reels.py --file links.txt     # one link per line
    uv run reels.py --browser chrome URL # use your Chrome login (Instagram/Facebook)
    uv run reels.py --reposts SHEET_URL --browser chrome   # repost batch

Only use it for your clients' own content or content you have rights to.
It downloads the file the platform serves; it does not remove watermarks
that are burned into a video, and it does not get around DRM.
"""

from __future__ import annotations

import argparse
import csv
import json
import shutil
import subprocess
import sys
import threading
import webbrowser
from datetime import datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import yt_dlp

DEFAULT_OUT = Path.home() / "Downloads" / "Reels"
BROWSERS = ("chrome", "safari", "firefox", "edge", "brave", "arc")

# Best MP4 (H.264 + AAC) that opens everywhere (CapCut, Premiere, Drive
# previews), falling back to the best of anything. Every step skips
# formats yt-dlp labels "watermarked" (TikTok's download_addr copy), so
# TikTok gives the clean play_addr stream.
NO_WM = "[format_note!*=?watermark]"
FORMAT = "/".join([
    f"bv*[vcodec^=avc1]{NO_WM}+ba[acodec^=mp4a]",
    f"b[ext=mp4][vcodec^=avc1]{NO_WM}",
    f"bv*{NO_WM}+ba",
    f"b{NO_WM}",
])

PLATFORMS = {
    "Youtube": "YouTube", "YoutubeTab": "YouTube",
    "Instagram": "Instagram", "InstagramStory": "Instagram",
    "Facebook": "Facebook", "FacebookReel": "Facebook",
    "TikTok": "TikTok", "TikTokVM": "TikTok",
}

LOG_FIELDS = ["downloaded_at", "platform", "url", "title", "creator",
              "upload_date", "duration_sec", "views", "likes", "comments",
              "caption", "file"]


def _js_runtime() -> dict:
    """yt-dlp needs a JavaScript runtime for YouTube. The deno pip package
    puts one next to this Python; fall back to whatever is on PATH."""
    here = Path(sys.executable).parent
    for name in ("deno", "node", "bun"):
        exe = here / name
        if exe.exists():
            return {name: {"path": str(exe)}}
        if shutil.which(name):
            return {name: {}}
    return {"deno": {}}


def _ffmpeg() -> str | None:
    try:
        import imageio_ffmpeg
        return imageio_ffmpeg.get_ffmpeg_exe()
    except Exception:
        return shutil.which("ffmpeg")


def options(out_dir: Path, browser: str | None, log) -> dict:
    opts = {
        "format": FORMAT,
        "merge_output_format": "mp4",
        "outtmpl": str(out_dir / "%(extractor_key)s"
                       / "%(uploader,channel,creator|unknown).60B - "
                         "%(title,description|untitled).70B [%(id)s].%(ext)s"),
        "restrictfilenames": False,
        "windowsfilenames": True,
        "noplaylist": True,
        "js_runtimes": _js_runtime(),
        "retries": 3,
        "fragment_retries": 3,
        "logger": _Logger(log),
        "noprogress": True,
        "overwrites": False,
    }
    ff = _ffmpeg()
    if ff:
        opts["ffmpeg_location"] = ff
    if browser:
        opts["cookiesfrombrowser"] = (browser,)
    return opts


class _Logger:
    def __init__(self, log):
        self.log = log

    def debug(self, msg):
        if msg.startswith("[download] Destination") or msg.startswith("[Merger]"):
            self.log(msg)

    def info(self, msg):
        pass

    def warning(self, msg):
        self.log("warning: " + msg)

    def error(self, msg):
        self.log(msg)


def _write_log_row(out_dir: Path, url: str, info: dict, path: str) -> None:
    """Append one row per download to Reels/downloads.csv so the caption and
    stats travel with the file (what the Apify actors used to return)."""
    log_path = out_dir / "downloads.csv"
    new = not log_path.exists()
    with log_path.open("a", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=LOG_FIELDS)
        if new:
            w.writeheader()
        w.writerow({
            "downloaded_at": datetime.now().isoformat(timespec="seconds"),
            "platform": PLATFORMS.get(info.get("extractor_key", ""),
                                      info.get("extractor_key", "")),
            "url": url,
            "title": info.get("title") or "",
            "creator": info.get("uploader") or info.get("channel") or "",
            "upload_date": info.get("upload_date") or "",
            "duration_sec": info.get("duration") or "",
            "views": info.get("view_count") or "",
            "likes": info.get("like_count") or "",
            "comments": info.get("comment_count") or "",
            "caption": (info.get("description") or "").replace("\r", " "),
            "file": path,
        })


def download(urls: list[str], out_dir: Path = DEFAULT_OUT,
             browser: str | None = None, log=print) -> list[dict]:
    """Download each URL. Returns one result dict per URL; never raises for
    a single bad link so a batch keeps going."""
    out_dir = Path(out_dir).expanduser()
    out_dir.mkdir(parents=True, exist_ok=True)
    results = []
    for url in [u.strip() for u in urls if u.strip()]:
        log(f"→ {url}")
        try:
            with yt_dlp.YoutubeDL(options(out_dir, browser, log)) as ydl:
                info = ydl.extract_info(url, download=True)
                if info.get("_type") == "playlist":
                    info = (info.get("entries") or [None])[0] or info
                path = (info.get("requested_downloads") or [{}])[0].get("filepath") \
                    or ydl.prepare_filename(info)
            _write_log_row(out_dir, url, info, path)
            log(f"✓ saved {path}")
            results.append({"url": url, "ok": True, "file": path})
        except Exception as e:  # noqa: BLE001 - report and keep going
            msg = str(e).replace("ERROR: ", "")
            hint = _hint(url, msg, browser)
            log(f"✗ {msg}" + (f"\n  tip: {hint}" if hint else ""))
            results.append({"url": url, "ok": False, "error": msg, "tip": hint})
    return results


def _hint(url: str, msg: str, browser: str | None) -> str:
    low = msg.lower()
    social = any(s in url for s in ("instagram.com", "facebook.com", "fb.watch"))
    if social and not browser and any(k in low for k in (
            "login", "log in", "cookies", "rate-limit", "not available", "empty media")):
        return ("Instagram/Facebook often need you to be logged in. Pick your "
                "browser in 'Use my login from' and try again.")
    if "cookie" in low and browser:
        return (f"Couldn't read {browser} logins. Quit {browser} fully and retry, "
                "or pick another browser you're logged in on.")
    if "sign in to confirm" in low:
        return "YouTube wants a login for this one. Pick your browser and retry."
    return ""


# ------------------------------------------------------------- repost batch

REPOSTS_FOLDER = "WarriorBabe Reposts (original reel files)"


def reposts_dir() -> Path:
    """Save straight into the shared Drive folder when Google Drive for
    desktop is installed (it uploads on its own); else a local folder that
    gets dragged into Drive."""
    cloud = Path.home() / "Library" / "CloudStorage"
    for root in sorted(cloud.glob("GoogleDrive-*")):
        for top in ("My Drive", "Mon Drive", "Shared drives"):
            hit = root / top / REPOSTS_FOLDER
            if hit.is_dir():
                return hit
    return Path.home() / "Downloads" / "Reels" / "Reposts"


def _sheet_csv_url(src: str) -> str:
    """Turn a Google Sheet link into its CSV export link."""
    if "docs.google.com/spreadsheets/d/" in src and "export" not in src:
        sheet_id = src.split("/spreadsheets/d/")[1].split("/")[0]
        return f"https://docs.google.com/spreadsheets/d/{sheet_id}/export?format=csv"
    return src


def read_queue(src: str) -> list[dict]:
    """Rows from the Repost queue sheet (or a local CSV) with at least
    source_url and file_name."""
    if src.startswith("http"):
        import urllib.request
        with urllib.request.urlopen(_sheet_csv_url(src), timeout=30) as r:
            text = r.read().decode("utf-8-sig")
    else:
        text = Path(src).expanduser().read_text(encoding="utf-8-sig")
    rows = list(csv.DictReader(text.splitlines()))
    return [r for r in rows if (r.get("source_url") or "").startswith("http")
            and (r.get("file_name") or "").strip()]


def download_reposts(src: str, out_dir: Path | None = None,
                     browser: str | None = None, log=print) -> list[dict]:
    """Download every repost in the queue under its planned file name, so
    each file can be matched back to its ClickUp task / calendar row.
    Files that already exist are skipped, so it is safe to rerun."""
    out_dir = Path(out_dir or reposts_dir()).expanduser()
    out_dir.mkdir(parents=True, exist_ok=True)
    log(f"Saving reposts to: {out_dir}")
    results = []
    for row in read_queue(src):
        url = row["source_url"].strip()
        name = row["file_name"].strip()
        stem = name[:-4] if name.lower().endswith(".mp4") else name
        target = out_dir / f"{stem}.mp4"
        if (row.get("status") or "").strip().lower() in ("done", "skip") or target.exists():
            log(f"• already have {target.name}")
            results.append({"url": url, "ok": True, "file": str(target), "skipped": True})
            continue
        log(f"→ {name}")
        opts = options(out_dir, browser, log)
        opts["outtmpl"] = str(out_dir / f"{stem}.%(ext)s")
        try:
            with yt_dlp.YoutubeDL(opts) as ydl:
                info = ydl.extract_info(url, download=True)
                if info.get("_type") == "playlist":
                    info = (info.get("entries") or [None])[0] or info
                path = (info.get("requested_downloads") or [{}])[0].get("filepath") \
                    or ydl.prepare_filename(info)
            _write_log_row(out_dir, url, info, path)
            log(f"✓ saved {Path(path).name}")
            results.append({"url": url, "ok": True, "file": path})
        except Exception as e:  # noqa: BLE001 - report and keep going
            msg = str(e).replace("ERROR: ", "")
            hint = _hint(url, msg, browser)
            log(f"✗ {name}: {msg}" + (f"\n  tip: {hint}" if hint else ""))
            results.append({"url": url, "ok": False, "error": msg, "tip": hint})
    ok = sum(r["ok"] for r in results)
    log(f"Done: {ok} of {len(results)} ready in {out_dir}")
    return results


# ---------------------------------------------------------------- local page

PAGE = """<!doctype html><html><head><meta charset="utf-8">
<title>Reel Downloader</title><meta name="viewport" content="width=device-width">
<style>
 body{font:15px/1.45 -apple-system,system-ui,sans-serif;max-width:760px;margin:40px auto;padding:0 20px;color:#1d1d1f}
 h1{font-size:22px;margin:0 0 4px} p.sub{color:#6e6e73;margin:0 0 20px}
 textarea{width:100%;height:150px;font:13px ui-monospace,monospace;padding:10px;border:1px solid #c7c7cc;border-radius:8px;box-sizing:border-box}
 .row{display:flex;gap:12px;align-items:center;margin:12px 0;flex-wrap:wrap}
 select,button{font:inherit;padding:8px 12px;border-radius:8px;border:1px solid #c7c7cc;background:#fff}
 button{background:#0071e3;color:#fff;border:0;cursor:pointer} button:disabled{opacity:.5}
 button.ghost{background:#fff;color:#0071e3;border:1px solid #0071e3}
 pre{background:#f5f5f7;border-radius:8px;padding:12px;white-space:pre-wrap;font-size:12.5px;min-height:60px}
 small{color:#6e6e73}
</style></head><body>
<h1>Reel Downloader</h1>
<p class="sub">Paste YouTube, Instagram, Facebook or TikTok links, one per line.
Files save to <b>__OUT__</b>.</p>
<textarea id="urls" placeholder="https://www.tiktok.com/@brand/video/...\nhttps://www.instagram.com/reel/...\nhttps://www.youtube.com/shorts/..."></textarea>
<div class="row">
 <label>Use my login from
  <select id="browser"><option value="">(none)</option>__OPTS__</select></label>
 <button id="go">Download</button>
 <button id="open" class="ghost">Open folder</button>
</div>
<small>Instagram and Facebook usually need "Use my login from" set to a browser where you're logged in.
Only download your clients' own content or content you have rights to.</small>
<h3>Progress</h3><pre id="log">Waiting for links…</pre>
<script>
const $=id=>document.getElementById(id);
$('browser').value=localStorage.browser||'';
$('browser').onchange=e=>localStorage.browser=e.target.value;
$('go').onclick=async()=>{
  const urls=$('urls').value.split(/\\s+/).filter(Boolean);
  if(!urls.length)return;
  $('go').disabled=true;
  await fetch('/download',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({urls,browser:$('browser').value})});
  poll();
};
$('open').onclick=()=>fetch('/open',{method:'POST'});
async function poll(){
  const s=await (await fetch('/status')).json();
  $('log').textContent=s.log.join('\\n')||'Starting…';
  if(s.running)setTimeout(poll,800);else $('go').disabled=false;
}
</script></body></html>"""


class _Job:
    def __init__(self):
        self.lock = threading.Lock()
        self.log: list[str] = []
        self.running = False

    def add(self, line: str):
        with self.lock:
            self.log.append(line)


def serve(out_dir: Path, port: int, open_browser: bool = True) -> None:
    job = _Job()
    opts = "".join(f'<option value="{b}">{b.title()}</option>' for b in BROWSERS)
    page = PAGE.replace("__OUT__", str(out_dir)).replace("__OPTS__", opts).encode()

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *a):
            pass

        def _send(self, code, body: bytes, ctype="application/json"):
            self.send_response(code)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def _same_origin(self) -> bool:
            # Only this page may start downloads (blocks other sites from
            # posting to localhost).
            origin = self.headers.get("Origin")
            return origin is None or origin == f"http://127.0.0.1:{port}"

        def do_GET(self):
            if self.path == "/":
                self._send(200, page, "text/html; charset=utf-8")
            elif self.path == "/status":
                with job.lock:
                    body = json.dumps({"running": job.running, "log": job.log})
                self._send(200, body.encode())
            else:
                self._send(404, b"{}")

        def do_POST(self):
            if not self._same_origin():
                return self._send(403, b"{}")
            if self.path == "/open":
                out_dir.mkdir(parents=True, exist_ok=True)
                opener = "open" if sys.platform == "darwin" else "xdg-open"
                subprocess.Popen([opener, str(out_dir)])
                return self._send(200, b"{}")
            if self.path != "/download":
                return self._send(404, b"{}")
            n = int(self.headers.get("Content-Length") or 0)
            data = json.loads(self.rfile.read(n) or b"{}")
            urls = [u for u in data.get("urls", []) if u.startswith("http")]
            browser = data.get("browser") or None
            if browser not in (None, *BROWSERS):
                return self._send(400, b'{"error":"unknown browser"}')
            with job.lock:
                if job.running:
                    return self._send(409, b'{"error":"busy"}')
                job.running, job.log = True, []

            def work():
                try:
                    res = download(urls, out_dir, browser, job.add)
                    ok = sum(r["ok"] for r in res)
                    job.add(f"\nDone: {ok} of {len(res)} saved.")
                finally:
                    with job.lock:
                        job.running = False

            threading.Thread(target=work, daemon=True).start()
            self._send(202, b"{}")

    httpd = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    url = f"http://127.0.0.1:{port}/"
    print(f"Reel Downloader is running at {url}\nLeave this window open. Close it to stop.")
    if open_browser:
        threading.Timer(0.5, lambda: webbrowser.open(url)).start()
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description="Download reels/shorts (original upload).")
    ap.add_argument("urls", nargs="*", help="links to download")
    ap.add_argument("--file", help="text file with one link per line")
    ap.add_argument("--out", default=str(DEFAULT_OUT), help="folder to save into")
    ap.add_argument("--browser", choices=BROWSERS,
                    help="use this browser's logins (needed for most Instagram/Facebook)")
    ap.add_argument("--port", type=int, default=8765)
    ap.add_argument("--no-open", action="store_true", help="don't open the browser page")
    ap.add_argument("--reposts", metavar="SHEET_OR_CSV",
                    help="download every row of the Repost queue sheet (or a CSV) "
                         "under its planned file name")
    a = ap.parse_args(argv)

    if a.reposts:
        out = Path(a.out).expanduser() if a.out != str(DEFAULT_OUT) else None
        res = download_reposts(a.reposts, out, a.browser)
        return 0 if all(r["ok"] for r in res) else 1

    out = Path(a.out).expanduser()
    urls = list(a.urls)
    if a.file:
        urls += Path(a.file).expanduser().read_text().split()
    if not urls:
        serve(out, a.port, not a.no_open)
        return 0
    res = download(urls, out, a.browser)
    return 0 if all(r["ok"] for r in res) else 1


if __name__ == "__main__":
    sys.exit(main())
