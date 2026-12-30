# kokoplay

A small video player that runs in the browser, on a phone, and as an installed app. Open local files, a whole folder, or a direct link.

- No account, no analytics, no network calls unless you paste a link.
- No build step and no dependencies: three files of plain HTML, CSS and JavaScript.
- Plays anything the browser can decode. mp4/h264 plays everywhere; mkv depends on the browser.
- Keyboard first: space, arrows, J/K/L, F, C, S, 0–9. Full list in the app.
- Subtitles: drop a `.srt` or `.vtt` next to the video with the same name and it loads itself.
- Remembers where you stopped, keeps a recent list, and can reopen files from disk on Chromium browsers.

## Run it

Open `index.html` in a browser. That is the whole install for desktop.

For the installable version, service worker and file-type handling, serve the folder over http:

```sh
python3 -m http.server 8080
# then open http://localhost:8080
```

## What is here

```
index.html              markup and the icon set
assets/app.css          one stylesheet, three themes
assets/app.js           player, playlist, subtitles, settings
manifest.webmanifest    installable app metadata, file handlers
sw.js                   offline shell
docs/DESIGN.md          layout and interaction rules
docs/STATE.md           what is done, what is not tested
screenshots/            renders of every screen
```

## Limits, honestly

- Browsers decode a fixed set of codecs. HEVC, AC-3 audio and most `.mkv` files will not play in Chrome or Firefox.
- Frame capture is blocked on cross-origin links by the browser.
- Reopening a file from the recent list needs a Chromium browser with the File System Access API, and the first time it asks for permission again.
- Direct `.m3u8` streams play only where the browser supports HLS (Safari). Bundling an HLS library is not done yet.

MIT licensed.
