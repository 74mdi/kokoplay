# State

Version 0.1.0.

## Works, tested in a browser

- Opening files through the picker, drag and drop, a folder, and a direct link.
- Playlist: add, remove, reorder by drag, click to switch, autoplay next, loop off/all/one.
- Transport: play/pause, seek by click or drag, ±5 s arrows, ±10 s J/L, frame step, speed 0.25×–3×, volume, mute, fullscreen, picture in picture.
- Subtitles: `.srt` and `.vtt`, automatic sidecar matching, custom renderer, size, delay, background toggle.
- Resume position, recent list with thumbnails, media session metadata, frame capture.
- Three themes, settings persisted in `localStorage`.
- Rendered and checked at 1440×900 and 390×844 in Chrome.

## Not tested yet

- Real phones (Android Chrome, iOS Safari) — layout is built for them but only the emulated viewport was checked.
- Firefox and Safari on a real machine.
- Installing as an app, the file handler, and the offline shell — the code paths exist, none were exercised.
- Reopening a file from the recent list (needs a Chromium browser and a real permission prompt).
- A very large playlist (hundreds of files) and very large files (multi-GB seeking).
