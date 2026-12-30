/* kokoplay — a small video player. No dependencies, no build step. */
(function () {
  'use strict';

  var VERSION = '0.1.0';
  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };

  // ---------------------------------------------------------------- settings
  var SKEY = 'kokoplay.settings.v1';
  var DEFAULTS = {
    theme: 'dark',
    volume: 0.8,
    muted: false,
    rate: 1,
    loop: 'off',
    resume: true,
    autoNext: true,
    seekStep: 5,
    hideDelay: 2600,
    subSize: 100,
    subDelay: 0,
    subBg: true,
    subsOn: true
  };
  var S = readSettings();

  function readSettings() {
    var out = Object.assign({}, DEFAULTS);
    try {
      var raw = localStorage.getItem(SKEY);
      if (raw) Object.assign(out, JSON.parse(raw));
    } catch (e) { /* private mode */ }
    return out;
  }
  function saveSettings() {
    try { localStorage.setItem(SKEY, JSON.stringify(S)); } catch (e) {}
  }

  // ---------------------------------------------------------------- helpers
  function fmtTime(sec) {
    if (!isFinite(sec) || sec < 0) sec = 0;
    sec = Math.floor(sec);
    var h = Math.floor(sec / 3600);
    var m = Math.floor((sec % 3600) / 60);
    var s = sec % 60;
    var mm = h ? String(m).padStart(2, '0') : String(m);
    return (h ? h + ':' : '') + mm + ':' + String(s).padStart(2, '0');
  }
  function fmtBytes(n) {
    if (!n && n !== 0) return '';
    if (n < 1024) return n + ' B';
    if (n < 1048576) return (n / 1024).toFixed(0) + ' KB';
    if (n < 1073741824) return (n / 1048576).toFixed(1) + ' MB';
    return (n / 1073741824).toFixed(2) + ' GB';
  }
  function baseName(name) { return name.replace(/\.[^.]+$/, ''); }
  function ext(name) { var m = /\.([^.]+)$/.exec(name); return m ? m[1].toLowerCase() : ''; }
  function uid() { return Math.random().toString(36).slice(2, 9); }

  var MEDIA_EXT = ['mp4','m4v','webm','ogv','ogg','mov','mkv','avi','wmv','flv','ts','m3u8','mp3','m4a','aac','flac','wav','opus','weba','oga'];
  var SUB_EXT = ['srt','vtt'];
  function kindOf(name, mime) {
    var e = ext(name);
    if (SUB_EXT.indexOf(e) > -1) return 'sub';
    if (mime && mime.indexOf('audio/') === 0) return 'audio';
    if (mime && mime.indexOf('video/') === 0) return 'video';
    if (MEDIA_EXT.indexOf(e) > -1) {
      return ['mp3','m4a','aac','flac','wav','opus','weba','oga','ogg'].indexOf(e) > -1 ? 'audio' : 'video';
    }
    return 'other';
  }

  // ---------------------------------------------------------------- idb
  var DB = null;
  function db() {
    if (DB) return Promise.resolve(DB);
    return new Promise(function (res, rej) {
      var req = indexedDB.open('kokoplay', 1);
      req.onupgradeneeded = function () {
        var d = req.result;
        if (!d.objectStoreNames.contains('files')) d.createObjectStore('files', { keyPath: 'id' });
      };
      req.onsuccess = function () { DB = req.result; res(DB); };
      req.onerror = function () { rej(req.error); };
    });
  }
  function idbPut(store, value) {
    return db().then(function (d) {
      return new Promise(function (res, rej) {
        var tx = d.transaction(store, 'readwrite');
        tx.objectStore(store).put(value);
        tx.oncomplete = res;
        tx.onerror = function () { rej(tx.error); };
      });
    }).catch(function () {});
  }
  function idbGet(store, key) {
    return db().then(function (d) {
      return new Promise(function (res, rej) {
        var tx = d.transaction(store, 'readonly');
        var r = tx.objectStore(store).get(key);
        r.onsuccess = function () { res(r.result); };
        r.onerror = function () { rej(r.error); };
      });
    }).catch(function () { return null; });
  }
  function idbAll(store) {
    return db().then(function (d) {
      return new Promise(function (res, rej) {
        var tx = d.transaction(store, 'readonly');
        var r = tx.objectStore(store).getAll();
        r.onsuccess = function () { res(r.result || []); };
        r.onerror = function () { rej(r.error); };
      });
    }).catch(function () { return []; });
  }
  function idbDel(store, key) {
    return db().then(function (d) {
      return new Promise(function (res, rej) {
        var tx = d.transaction(store, 'readwrite');
        tx.objectStore(store).delete(key);
        tx.oncomplete = res;
        tx.onerror = function () { rej(tx.error); };
      });
    }).catch(function () {});
  }

  // ---------------------------------------------------------------- state
  var state = {
    items: [],
    index: -1,
    subs: [],          // {id, label, cues, lang}
    subIndex: -1,
    idleTimer: 0,
    resumeAt: 0,
    dragging: false,
    lastSaved: 0,
    installEvent: null,
    objectUrls: []
  };

  var el = {
    home: $('#home'), player: $('#player'), stage: $('#stage'),
    video: $('#video'), audioFace: $('#audio-face'), audioName: $('#audio-name'),
    captions: $('#captions'), chrome: $('#chrome'), toast: $('#toast'),
    center: $('#center-state'), centerIcon: $('#center-icon'),
    title: $('#now-title'), counter: $('#now-counter'),
    scrub: $('#scrub'), played: $('#scrub-played'), buffer: $('#scrub-buffer'), tip: $('#scrub-tip'),
    play: $('#btn-play'), prev: $('#btn-prev'), next: $('#btn-next'),
    mute: $('#btn-mute'), volIcon: $('#vol-icon'), vol: $('#vol'),
    tCur: $('#t-cur'), tDur: $('#t-dur'), ratePill: $('#rate-pill'),
    loop: $('#btn-loop'), rate: $('#btn-rate'), cc: $('#btn-cc'), pip: $('#btn-pip'), full: $('#btn-full'),
    panel: $('#panel'), settings: $('#settings'), sheet: $('#sheet'),
    queue: $('#queue'), subs: $('#subs'),
    recent: $('#recent-list'), recentEmpty: $('#recent-empty'),
    menuRate: $('#menu-rate'), menuCc: $('#menu-cc'),
    fileInput: $('#file-input'), subInput: $('#sub-input'), folderInput: $('#folder-input'),
    drop: $('#drop')
  };

  // ---------------------------------------------------------------- theme
  function applyTheme(t) {
    document.documentElement.setAttribute('data-theme', t);
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', t === 'light' ? '#fbfbfa' : t === 'amoled' ? '#000000' : '#0b0b0c');
    $$('#seg-theme button').forEach(function (b) { b.setAttribute('aria-checked', String(b.dataset.v === t)); });
    var icon = $('#btn-theme use');
    if (icon) icon.setAttribute('href', t === 'light' ? '#i-sun' : '#i-sun');
  }
  function cycleTheme() {
    var order = ['dark', 'light', 'amoled'];
    S.theme = order[(order.indexOf(S.theme) + 1) % order.length];
    saveSettings(); applyTheme(S.theme);
    toast('Theme: ' + (S.theme === 'amoled' ? 'black' : S.theme));
  }

  // ---------------------------------------------------------------- toast
  var toastTimer = 0;
  function toast(msg, actionLabel, action) {
    el.toast.innerHTML = '';
    var span = document.createElement('span');
    span.textContent = msg;
    el.toast.appendChild(span);
    if (actionLabel) {
      var b = document.createElement('button');
      b.type = 'button';
      b.textContent = actionLabel;
      b.addEventListener('click', function () { el.toast.classList.remove('show'); action(); });
      el.toast.appendChild(b);
    }
    el.toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.toast.classList.remove('show'); }, actionLabel ? 6000 : 2400);
  }

  // ---------------------------------------------------------------- home / recents
  function renderRecents() {
    idbAll('files').then(function (rows) {
      rows = rows.filter(function (r) { return r.openedAt; }).sort(function (a, b) { return b.openedAt - a.openedAt; }).slice(0, 8);
      el.recent.innerHTML = '';
      el.recentEmpty.hidden = rows.length > 0;
      $('#btn-clear-recent').hidden = rows.length === 0;
      rows.forEach(function (row) {
        var li = document.createElement('li');
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'entry';
        var thumb = document.createElement(row.thumb ? 'img' : 'span');
        thumb.className = 'thumb';
        if (row.thumb) { thumb.src = row.thumb; thumb.alt = ''; }
        var meta = document.createElement('span');
        meta.className = 'meta';
        var name = document.createElement('span');
        name.className = 'name'; name.textContent = row.name;
        var sub = document.createElement('span');
        sub.className = 'sub';
        sub.textContent = [row.duration ? fmtTime(row.duration) : '', row.position > 5 ? 'at ' + fmtTime(row.position) : '']
          .filter(Boolean).join(' · ') || fmtBytes(row.size || 0);
        meta.appendChild(name); meta.appendChild(sub);
        btn.appendChild(thumb); btn.appendChild(meta);
        btn.addEventListener('click', function () { reopen(row); });
        var del = document.createElement('button');
        del.type = 'button';
        del.className = 'del';
        del.setAttribute('aria-label', 'Remove ' + row.name + ' from recent');
        del.innerHTML = '<svg class="ic" style="width:14px;height:14px"><use href="#i-close"/></svg>';
        del.addEventListener('click', function (ev) {
          ev.stopPropagation();
          idbDel('files', row.id).then(renderRecents);
        });
        li.appendChild(btn); li.appendChild(del);
        el.recent.appendChild(li);
      });
    });
  }

  function reopen(row) {
    if (row.handle && row.handle.getFile) {
      var opts = { mode: 'read' };
      var ask = row.handle.queryPermission ? row.handle.queryPermission(opts) : Promise.resolve('granted');
      ask.then(function (p) {
        if (p === 'granted') return row.handle;
        return row.handle.requestPermission ? row.handle.requestPermission(opts) : Promise.reject(new Error('denied'));
      }).then(function (h) { return h.getFile(); })
        .then(function (file) { openFileList([file]); })
        .catch(function () { toast('Permission for that file was not given. Open it again.'); });
    } else {
      toast('Pick that file again — browsers cannot reopen a file on their own.');
      el.fileInput.click();
    }
  }

  // ---------------------------------------------------------------- opening files
  var SUPPORTED_PICKER = typeof window.showOpenFilePicker === 'function';

  function openPicker() {
    if (SUPPORTED_PICKER) {
      window.showOpenFilePicker({
        multiple: true,
        types: [{
          description: 'Video, audio and subtitles',
          accept: {
            'video/*': ['.mp4', '.m4v', '.webm', '.mkv', '.mov', '.ogv', '.ts'],
            'audio/*': ['.mp3', '.m4a', '.flac', '.wav', '.ogg', '.opus', '.aac'],
            'text/vtt': ['.vtt', '.srt']
          }
        }]
      }).then(function (handles) {
        return Promise.all(handles.map(function (h) {
          return h.getFile().then(function (f) { f.__handle = h; return f; });
        }));
      }).then(openFileList).catch(function (err) {
        if (err && err.name !== 'AbortError') el.fileInput.click();
      });
    } else {
      el.fileInput.click();
    }
  }

  function openFolder() {
    if (typeof window.showDirectoryPicker === 'function') {
      window.showDirectoryPicker({ mode: 'read' }).then(function (dir) {
        var files = [];
        function walk(handle, path) {
          return handle.values().then(function (iter) {
            var chain = Promise.resolve();
            var step = function () {
              return iter.next().then(function (r) {
                if (r.done) return;
                var h = r.value;
                if (h.kind === 'file') {
                  if (kindOf(h.name) !== 'other') {
                    chain = chain.then(function () {
                      return h.getFile().then(function (f) { f.__handle = h; files.push(f); });
                    });
                  }
                } else if (h.kind === 'directory') {
                  chain = chain.then(function () { return walk(h, path + h.name + '/'); });
                }
                return step();
              });
            };
            return chain.then(step);
          });
        }
        return walk(dir, '').then(function () { return files; });
      }).then(function (files) {
        if (!files.length) { toast('No playable files in that folder.'); return; }
        openFileList(files);
      }).catch(function (err) {
        if (err && err.name !== 'AbortError') el.folderInput.click();
      });
    } else {
      el.folderInput.click();
    }
  }

  function openFileList(fileList) {
    var files = Array.prototype.slice.call(fileList);
    if (!files.length) return;
    var media = [];
    var subs = [];
    files.forEach(function (f) {
      var k = kindOf(f.name, f.type);
      if (k === 'sub') subs.push(f);
      else if (k === 'video' || k === 'audio') media.push(f);
    });
    if (!media.length) {
      toast('Nothing playable in that drop — ' + (subs.length ? 'only subtitles.' : 'unsupported files.'));
      return;
    }
    media.sort(function (a, b) {
      return (a.webkitRelativePath || a.name).localeCompare(b.webkitRelativePath || b.name, undefined, { numeric: true });
    });

    var newItems = media.map(function (f) {
      return {
        id: (f.name + '|' + f.size + '|' + f.lastModified).replace(/\s+/g, ' '),
        name: f.name,
        size: f.size,
        lastModified: f.lastModified,
        file: f,
        handle: f.__handle || null,
        kind: kindOf(f.name, f.type),
        thumb: null,
        duration: 0,
        sidecar: null
      };
    });

    // attach subtitles that share a base name
    subs.forEach(function (sf) {
      var b = baseName(sf.name).toLowerCase();
      var target = newItems.filter(function (it) { return baseName(it.name).toLowerCase() === b; })[0] ||
                   (newItems.length === 1 ? newItems[0] : null);
      if (target && !target.sidecar) target.sidecar = sf;
    });

    state.items = state.items.concat(newItems);
    renderQueue();
    loadIndex(state.items.length - newItems.length);
    if (subs.length && newItems.some(function (i) { return i.sidecar; })) {
      setTimeout(function () { toast('Subtitles matched to the video.'); }, 400);
    }
  }

  // ---------------------------------------------------------------- playlist
  function renderQueue() {
    el.queue.innerHTML = '';
    state.items.forEach(function (item, i) {
      var li = document.createElement('li');
      li.draggable = true;
      li.dataset.i = String(i);
      if (i === state.index) li.classList.add('is-on');

      var row = document.createElement('button');
      row.type = 'button';
      row.className = 'row' + (i === state.index ? ' is-on' : '');
      row.setAttribute('aria-current', i === state.index ? 'true' : 'false');

      var th = document.createElement(item.thumb ? 'img' : 'span');
      th.className = 'thumb';
      if (item.thumb) { th.src = item.thumb; th.alt = ''; }
      var box = document.createElement('span');
      var nm = document.createElement('span');
      nm.className = 'q-name'; nm.textContent = item.name;
      var sb = document.createElement('span');
      sb.className = 'q-sub';
      sb.textContent = [item.duration ? fmtTime(item.duration) : '', item.size ? fmtBytes(item.size) : 'link']
        .filter(Boolean).join(' · ');
      box.appendChild(nm); box.appendChild(sb);
      row.appendChild(th); row.appendChild(box);
      row.addEventListener('click', function () { loadIndex(i); });

      var del = document.createElement('button');
      del.type = 'button';
      del.className = 'q-del';
      del.setAttribute('aria-label', 'Remove ' + item.name);
      del.innerHTML = '<svg class="ic" style="width:14px;height:14px"><use href="#i-close"/></svg>';
      del.addEventListener('click', function (ev) { ev.stopPropagation(); removeItem(i); });

      li.appendChild(row); li.appendChild(del);
      el.queue.appendChild(li);
    });

    el.counter.textContent = state.items.length > 1 ? (state.index + 1) + ' of ' + state.items.length : '';
    el.prev.disabled = state.index <= 0 && S.loop !== 'all';
    el.next.disabled = state.index >= state.items.length - 1 && S.loop !== 'all';
  }

  function removeItem(i) {
    var item = state.items[i];
    if (!item) return;
    if (item.url) URL.revokeObjectURL(item.url);
    state.items.splice(i, 1);
    if (i === state.index) {
      if (state.items.length) loadIndex(Math.min(i, state.items.length - 1));
      else { stopAll(); showHome(); }
    } else if (i < state.index) {
      state.index--;
    }
    renderQueue();
  }

  // ---------------------------------------------------------------- loading
  var currentUrl = null;

  function loadIndex(i) {
    var item = state.items[i];
    if (!item) return;
    state.index = i;
    if (currentUrl) { URL.revokeObjectURL(currentUrl); currentUrl = null; }
    state.subs = [];
    state.subIndex = -1;

    var src = item.url;
    if (!src && item.file) {
      src = URL.createObjectURL(item.file);
      currentUrl = src;
    }
    if (!src) { toast('That file is no longer available.'); return; }

    el.video.src = src;
    el.video.playbackRate = S.rate;
    el.video.volume = S.volume;
    el.video.muted = S.muted;
    el.video.loop = S.loop === 'one';

    el.title.textContent = item.name;
    el.audioFace.hidden = item.kind !== 'audio';
    el.audioName.textContent = item.name;
    el.player.classList.remove('chrome-hidden');
    el.chrome.classList.remove('is-hidden');
    showPlayer();
    renderQueue();
    updateRatePill();
    updateCcButton();

    // subtitles
    if (item.sidecar) {
      readSubFile(item.sidecar).then(function (track) {
        if (state.items[state.index] === item) {
          state.subs = [track];
          state.subIndex = S.subsOn ? 0 : -1;
          renderSubs();
          updateCcButton();
        }
      });
    } else {
      renderSubs();
      updateCcButton();
    }

    el.video.play().catch(function () { /* autoplay may need a gesture */ });

    markOpened(item);
    if (!item.thumb && item.kind === 'video') grabThumb(item);
  }

  function markOpened(item) {
    var rec = {
      id: item.id, name: item.name, size: item.size, lastModified: item.lastModified,
      handle: item.handle || null, thumb: item.thumb || null, duration: item.duration || 0,
      position: 0, openedAt: Date.now()
    };
    idbGet('files', item.id).then(function (old) {
      if (old) { rec.thumb = old.thumb || rec.thumb; rec.duration = old.duration || rec.duration; rec.position = old.position || 0; }
      idbPut('files', rec);
    });
  }

  function grabThumb(item) {
    var src = item.file ? URL.createObjectURL(item.file) : item.url;
    var v = document.createElement('video');
    v.muted = true; v.preload = 'auto'; v.crossOrigin = 'anonymous';
    var done = false;
    var finish = function (thumb) {
      if (done) return;
      done = true;
      if (item.file) URL.revokeObjectURL(src);
      if (thumb) {
        item.thumb = thumb;
        idbGet('files', item.id).then(function (old) {
          if (old) { old.thumb = thumb; idbPut('files', old); }
        });
        renderQueue();
      }
    };
    v.addEventListener('loadedmetadata', function () {
      try { v.currentTime = Math.min(Math.max(v.duration * 0.12, 1), 30); } catch (e) { finish(null); }
    });
    v.addEventListener('seeked', function () {
      try {
        var c = document.createElement('canvas');
        var w = 240;
        c.width = w;
        c.height = Math.round(w * (v.videoHeight / v.videoWidth || 0.5625));
        c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
        finish(c.toDataURL('image/jpeg', 0.6));
      } catch (e) { finish(null); }
    });
    v.addEventListener('error', function () { finish(null); });
    setTimeout(function () { finish(null); }, 8000);
    v.src = src;
  }

  // ---------------------------------------------------------------- subtitles
  function parseTime(str) {
    var m = /(?:(\d+):)?(\d{1,2}):(\d{1,2})[.,](\d{1,3})/.exec(str.trim());
    if (!m) {
      m = /(?:(\d+):)?(\d{1,2}):(\d{1,2})/.exec(str.trim());
      if (!m) return 0;
      return (+(m[1] || 0)) * 3600 + (+m[2]) * 60 + (+m[3]);
    }
    return (+(m[1] || 0)) * 3600 + (+m[2]) * 60 + (+m[3]) + (+(m[4] + '00').slice(0, 3)) / 1000;
  }

  function parseSubs(text) {
    text = text.replace(/\r/g, '');
    var blocks = text.split(/\n{2,}/);
    var cues = [];
    blocks.forEach(function (block) {
      var lines = block.split('\n').filter(function (l) { return l.trim() !== ''; });
      if (!lines.length) return;
      var idx = 0;
      if (/^\d+$/.test(lines[0].trim())) idx = 1;
      var tl = lines[idx] || '';
      if (tl.indexOf('-->') === -1) return;
      var parts = tl.split('-->');
      var start = parseTime(parts[0]);
      var end = parseTime(parts[1]);
      var body = lines.slice(idx + 1).join('\n')
        .replace(/<\/?[^>]+>/g, '')
        .replace(/\{[^}]*\}/g, '')
        .trim();
      if (body) cues.push({ start: start, end: end, text: body });
    });
    cues.sort(function (a, b) { return a.start - b.start; });
    return cues;
  }

  function readSubFile(file) {
    return file.text().then(function (text) {
      return { id: uid(), label: file.name, cues: parseSubs(text) };
    });
  }

  function renderSubs() {
    el.subs.innerHTML = '';
    var rows = [{ label: 'Off', i: -1 }].concat(state.subs.map(function (s, i) { return { label: s.label, i: i }; }));
    rows.forEach(function (r) {
      var li = document.createElement('li');
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'row' + (r.i === state.subIndex ? ' is-on' : '');
      b.innerHTML = '<svg class="ic"><use href="#i-cc"/></svg>';
      var sp = document.createElement('span');
      sp.textContent = r.label;
      b.appendChild(sp);
      if (r.i === state.subIndex && r.i > -1) {
        var c = document.createElement('svg');
        c.setAttribute('class', 'ic');
        c.innerHTML = '<use href="#i-check"/>';
        b.appendChild(c);
      }
      b.addEventListener('click', function () {
        state.subIndex = r.i;
        S.subsOn = r.i > -1;
        saveSettings();
        renderSubs(); updateCcButton(); paintCue();
      });
      li.appendChild(b);
      el.subs.appendChild(li);
    });
    $('#subs-hint').textContent = state.subs.length
      ? state.subs[state.subIndex] ? state.subs[state.subIndex].cues.length + ' cues loaded.' : 'Pick a track.'
      : 'Drop .srt or .vtt next to the video and it loads itself.';
  }

  var lastCueText = '';
  function paintCue() {
    var track = state.subs[state.subIndex];
    if (!track) {
      if (lastCueText) { el.captions.innerHTML = ''; lastCueText = ''; }
      return;
    }
    var t = el.video.currentTime - (S.subDelay || 0);
    var active = [];
    var cues = track.cues;
    // cues are sorted; walk back from an estimate
    for (var i = 0; i < cues.length; i++) {
      if (cues[i].start > t) break;
      if (cues[i].end >= t) active.push(cues[i]);
    }
    var text = active.map(function (c) { return c.text; }).join('\n');
    if (text === lastCueText) return;
    lastCueText = text;
    el.captions.innerHTML = '';
    active.forEach(function (c) {
      var div = document.createElement('span');
      div.className = 'cue';
      div.textContent = c.text;
      el.captions.appendChild(div);
    });
  }

  function updateCcButton() {
    var on = state.subIndex > -1;
    el.cc.setAttribute('aria-pressed', String(on));
    el.cc.classList.toggle('off', !on);
    el.captions.classList.toggle('no-bg', !S.subBg);
  }

  function toggleSubs() {
    if (!state.subs.length) {
      toast('No subtitle file loaded for this video.', 'Add one', function () { el.subInput.click(); });
      return;
    }
    state.subIndex = state.subIndex > -1 ? -1 : (state.subs.length ? 0 : -1);
    S.subsOn = state.subIndex > -1;
    saveSettings();
    renderSubs(); updateCcButton(); paintCue();
    toast(state.subIndex > -1 ? 'Subtitles on' : 'Subtitles off');
  }

  // ---------------------------------------------------------------- views
  function showPlayer() {
    el.home.hidden = true;
    el.player.hidden = false;
    document.title = (state.items[state.index] ? state.items[state.index].name + ' — ' : '') + 'kokoplay';
  }
  function showHome() {
    el.player.hidden = true;
    el.home.hidden = false;
    document.title = 'kokoplay';
    closePanel(); closeSettings(); closeMenus();
    renderRecents();
  }
  function stopAll() {
    el.video.pause();
    el.video.removeAttribute('src');
    el.video.load();
    state.index = -1;
    if (currentUrl) { URL.revokeObjectURL(currentUrl); currentUrl = null; }
  }

  // ---------------------------------------------------------------- transport
  function togglePlay() {
    if (!el.video.src) return;
    if (el.video.paused) el.video.play().catch(function () { toast('The browser blocked playback. Press play again.'); });
    else el.video.pause();
  }
  function seekBy(delta) {
    if (!isFinite(el.video.duration)) return;
    el.video.currentTime = Math.min(Math.max(el.video.currentTime + delta, 0), el.video.duration);
    showSeekFlash(delta);
  }
  function showSeekFlash(delta) {
    toast((delta > 0 ? '+' : '−') + Math.abs(Math.round(delta)) + 's  ·  ' + fmtTime(el.video.currentTime));
  }
  function stepFrame(dir) {
    el.video.pause();
    el.video.currentTime = Math.min(Math.max(el.video.currentTime + dir / 30, 0), el.video.duration || 0);
  }
  function setVolume(v) {
    S.volume = Math.min(Math.max(v, 0), 1);
    el.video.volume = S.volume;
    if (S.volume > 0 && el.video.muted) { el.video.muted = false; S.muted = false; }
    el.vol.value = String(S.volume);
    updateVolumeIcon();
    saveSettings();
  }
  function updateVolumeIcon() {
    var href = '#i-vol-high';
    if (el.video.muted || S.volume === 0) href = '#i-vol-mute';
    else if (S.volume < 0.5) href = '#i-vol-low';
    el.volIcon.querySelector('use').setAttribute('href', href);
    el.mute.setAttribute('aria-label', el.video.muted ? 'Unmute' : 'Mute');
  }
  function setRate(r) {
    S.rate = r;
    el.video.playbackRate = r;
    saveSettings(); updateRatePill(); closeMenus();
    toast('Speed ' + r + '×');
  }
  function updateRatePill() {
    el.rate.textContent = S.rate + '×';
    el.ratePill.hidden = S.rate === 1;
    el.ratePill.textContent = S.rate + '×';
  }
  function cycleLoop() {
    var order = ['off', 'all', 'one'];
    S.loop = order[(order.indexOf(S.loop) + 1) % order.length];
    el.video.loop = S.loop === 'one';
    saveSettings();
    var use = el.loop.querySelector('use');
    use.setAttribute('href', S.loop === 'one' ? '#i-loop-one' : '#i-loop');
    el.loop.setAttribute('aria-label', 'Loop ' + S.loop);
    el.loop.classList.toggle('off', S.loop === 'off');
    toast('Loop ' + S.loop);
    renderQueue();
  }
  function next() {
    if (state.index < state.items.length - 1) loadIndex(state.index + 1);
    else if (S.loop === 'all' && state.items.length) loadIndex(0);
  }
  function prev() {
    if (el.video.currentTime > 3) { el.video.currentTime = 0; return; }
    if (state.index > 0) loadIndex(state.index - 1);
    else if (S.loop === 'all' && state.items.length) loadIndex(state.items.length - 1);
  }
  function toggleFullscreen() {
    if (document.fullscreenElement) document.exitFullscreen();
    else if (el.player.requestFullscreen) {
      el.player.requestFullscreen().catch(function () {
        if (el.video.webkitEnterFullscreen) el.video.webkitEnterFullscreen();
      });
    } else if (el.video.webkitEnterFullscreen) el.video.webkitEnterFullscreen();
  }
  function togglePip() {
    if (!document.pictureInPictureEnabled) { toast('Picture in picture is not available here.'); return; }
    if (document.pictureInPictureElement) document.exitPictureInPicture();
    else el.video.requestPictureInPicture().catch(function () { toast('Could not open picture in picture.'); });
  }
  function screenshot() {
    var v = el.video;
    if (!v.videoWidth) { toast('No frame to save yet.'); return; }
    try {
      var c = document.createElement('canvas');
      c.width = v.videoWidth; c.height = v.videoHeight;
      c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
      c.toBlob(function (blob) {
        if (!blob) { toast('Could not save that frame.'); return; }
        var a = document.createElement('a');
        var item = state.items[state.index];
        a.href = URL.createObjectURL(blob);
        a.download = baseName(item ? item.name : 'frame') + ' ' + fmtTime(v.currentTime).replace(/:/g, '-') + '.png';
        a.click();
        setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
        toast('Frame saved');
      }, 'image/png');
    } catch (e) {
      toast('This video is served from another site, so the browser blocks frame capture.');
    }
  }

  // ---------------------------------------------------------------- progress UI
  function updateProgress() {
    var v = el.video;
    var d = v.duration;
    if (!isFinite(d) || d === 0) d = 0;
    var pct = d ? (v.currentTime / d) * 100 : 0;
    el.played.style.width = pct.toFixed(3) + '%';
    if (v.buffered.length) {
      var end = v.buffered.end(v.buffered.length - 1);
      el.buffer.style.width = (d ? (end / d) * 100 : 0).toFixed(3) + '%';
    }
    el.tCur.textContent = fmtTime(v.currentTime);
    el.tDur.textContent = fmtTime(d);
    el.scrub.setAttribute('aria-valuemax', String(Math.round(d)));
    el.scrub.setAttribute('aria-valuenow', String(Math.round(v.currentTime)));
    el.scrub.setAttribute('aria-valuetext', fmtTime(v.currentTime) + ' of ' + fmtTime(d));
    paintCue();
    savePosition();
  }

  function savePosition() {
    var item = state.items[state.index];
    if (!item || !S.resume) return;
    var now = Date.now();
    if (now - state.lastSaved < 5000) return;
    state.lastSaved = now;
    idbGet('files', item.id).then(function (row) {
      if (!row) return;
      row.position = el.video.currentTime || 0;
      row.duration = isFinite(el.video.duration) ? el.video.duration : row.duration;
      idbPut('files', row);
    });
  }

  function setProgressFromEvent(ev) {
    var rect = el.scrub.getBoundingClientRect();
    var x = (ev.clientX - rect.left) / rect.width;
    x = Math.min(Math.max(x, 0), 1);
    if (isFinite(el.video.duration)) {
      el.video.currentTime = x * el.video.duration;
      el.played.style.width = (x * 100).toFixed(3) + '%';
      el.tCur.textContent = fmtTime(el.video.currentTime);
    }
  }

  // ---------------------------------------------------------------- panels
  function syncPanelClass() {
    el.player.classList.toggle('panel-open', !el.panel.hidden || !el.settings.hidden);
  }

  function openPanel() {
    el.panel.hidden = false;
    el.settings.hidden = true;
    $('#btn-panel').setAttribute('aria-expanded', 'true');
    $('#btn-settings').setAttribute('aria-expanded', 'false');
    syncPanelClass();
  }
  function closePanel() {
    el.panel.hidden = true;
    syncPanelClass();
    var b = $('#btn-panel'); if (b) b.setAttribute('aria-expanded', 'false');
  }
  function openSettings() {
    el.settings.hidden = false;
    el.panel.hidden = true;
    $('#btn-settings').setAttribute('aria-expanded', 'true');
    $('#btn-panel').setAttribute('aria-expanded', 'false');
    syncPanelClass();
  }
  function closeSettings() {
    el.settings.hidden = true;
    syncPanelClass();
    var b = $('#btn-settings'); if (b) b.setAttribute('aria-expanded', 'false');
  }
  function closeMenus() {
    el.menuRate.hidden = true;
    el.menuCc.hidden = true;
  }

  function positionMenu(menu, anchor) {
    var r = anchor.getBoundingClientRect();
    menu.hidden = false;
    var mw = menu.offsetWidth, mh = menu.offsetHeight;
    var left = Math.min(Math.max(8, r.left), window.innerWidth - mw - 8);
    var top = r.top - mh - 6;
    if (top < 8) top = r.bottom + 6;
    menu.style.left = left + 'px';
    menu.style.top = top + 'px';
  }

  function buildRateMenu() {
    var rates = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3];
    el.menuRate.innerHTML = '';
    rates.forEach(function (r) {
      var b = document.createElement('button');
      b.type = 'button';
      b.setAttribute('role', 'menuitemradio');
      b.setAttribute('aria-checked', String(r === S.rate));
      var s = document.createElement('span'); s.textContent = r === 1 ? 'Normal' : r + '×';
      b.appendChild(s);
      if (r === S.rate) { var i = document.createElement('svg'); i.setAttribute('class', 'ic'); i.innerHTML = '<use href="#i-check"/>'; b.appendChild(i); }
      b.addEventListener('click', function () { setRate(r); });
      el.menuRate.appendChild(b);
    });
  }

  function buildCcMenu() {
    el.menuCc.innerHTML = '';
    var rows = [{ label: 'Off', i: -1 }].concat(state.subs.map(function (s, i) { return { label: s.label, i: i }; }));
    rows.forEach(function (r) {
      var b = document.createElement('button');
      b.type = 'button';
      b.setAttribute('role', 'menuitemradio');
      b.setAttribute('aria-checked', String(r.i === state.subIndex));
      var s = document.createElement('span'); s.textContent = r.label;
      b.appendChild(s);
      if (r.i === state.subIndex) { var i = document.createElement('svg'); i.setAttribute('class', 'ic'); i.innerHTML = '<use href="#i-check"/>'; b.appendChild(i); }
      b.addEventListener('click', function () {
        state.subIndex = r.i; S.subsOn = r.i > -1; saveSettings();
        renderSubs(); updateCcButton(); paintCue(); closeMenus();
      });
      el.menuCc.appendChild(b);
    });
    if (!state.subs.length) {
      var n = document.createElement('div');
      n.className = 'menu-note';
      n.textContent = 'No tracks loaded.';
      el.menuCc.appendChild(n);
      var add = document.createElement('button');
      add.type = 'button';
      add.textContent = 'Load subtitle file…';
      add.addEventListener('click', function () { closeMenus(); el.subInput.click(); });
      el.menuCc.appendChild(add);
    }
  }

  // ---------------------------------------------------------------- chrome idle
  function poke() {
    el.chrome.classList.remove('is-hidden');
    el.player.classList.remove('is-idle');
    clearTimeout(state.idleTimer);
    if (!S.hideDelay) return;
    if (el.video.paused || !el.panel.hidden || !el.settings.hidden || state.dragging || !el.menuRate.hidden || !el.menuCc.hidden) return;
    state.idleTimer = setTimeout(function () {
      if (el.video.paused) return;
      el.chrome.classList.add('is-hidden');
      el.player.classList.add('is-idle');
      el.captions.style.opacity = '';
    }, S.hideDelay);
  }

  // ---------------------------------------------------------------- settings wiring
  function syncSettingsUI() {
    $$('#seg-theme button').forEach(function (b) { b.setAttribute('aria-checked', String(b.dataset.v === S.theme)); });
    $('#set-subsize').value = String(S.subSize);
    $('#set-subdelay').value = String(S.subDelay);
    $('#set-subbg').checked = !!S.subBg;
    $('#set-resume').checked = !!S.resume;
    $('#set-autonext').checked = !!S.autoNext;
    $('#set-seek').value = String(S.seekStep);
    $('#set-hide').value = String(S.hideDelay);
    document.documentElement.style.setProperty('--sub-scale', String(S.subSize / 100));
    var vs = $('#val-subsize'); if (vs) vs.textContent = S.subSize + '%';
    var vd = $('#val-subdelay'); if (vd) vd.textContent = (S.subDelay > 0 ? '+' : '') + S.subDelay.toFixed(1) + 's';
    el.captions.classList.toggle('no-bg', !S.subBg);
    $('#about-version').textContent = 'v' + VERSION;
  }

  // ---------------------------------------------------------------- keyboard
  var KEYS = [
    ['Space  K', 'Play or pause'],
    ['← →', 'Back or forward'],
    ['J  L', 'Back or forward 10 s'],
    ['↑ ↓', 'Volume'],
    ['M', 'Mute'],
    ['F', 'Fullscreen'],
    ['P', 'Picture in picture'],
    ['C', 'Subtitles'],
    ['S', 'Save frame'],
    ['N  Shift+N', 'Next or previous'],
    ['L', 'Loop off, all, one'],
    ['0–9', 'Jump to that part'],
    [', .', 'Frame step'],
    ['G', 'Playlist'],
    ['T', 'Theme'],
    ['Esc', 'Close']
  ];

  function renderKeys() {
    ['#key-list', '#key-list-2', '#key-list-3'].forEach(function (sel) {
      var dl = $(sel);
      if (!dl) return;
      dl.innerHTML = '';
      KEYS.forEach(function (k) {
        var dt = document.createElement('dt'); dt.textContent = k[0];
        var dd = document.createElement('dd'); dd.textContent = k[1];
        dl.appendChild(dt); dl.appendChild(dd);
      });
    });
  }

  function onKey(ev) {
    var tag = (ev.target.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'select' || tag === 'textarea') return;
    if (ev.metaKey || ev.ctrlKey || ev.altKey) return;
    var k = ev.key;

    if (!el.sheet.hidden) {
      if (k === 'Escape') { el.sheet.hidden = true; }
      return;
    }
    if (!el.menuRate.hidden || !el.menuCc.hidden) {
      if (k === 'Escape') { closeMenus(); ev.preventDefault(); }
      return;
    }
    if (k === '?' || (k === '/' && ev.shiftKey)) { el.sheet.hidden = false; ev.preventDefault(); return; }

    if (el.player.hidden) {
      if (k === 't' || k === 'T') { cycleTheme(); }
      if (k === 'o' || k === 'O') { openPicker(); ev.preventDefault(); }
      return;
    }

    switch (k) {
      case ' ': case 'k': case 'K': togglePlay(); ev.preventDefault(); break;
      case 'ArrowRight': seekBy(ev.shiftKey ? 10 : S.seekStep); ev.preventDefault(); break;
      case 'ArrowLeft': seekBy(-(ev.shiftKey ? 10 : S.seekStep)); ev.preventDefault(); break;
      case 'l': case 'L': cycleLoop(); break;
      case 'j': case 'J': seekBy(-10); break;
      case 'ArrowUp': setVolume(S.volume + 0.05); toast('Volume ' + Math.round(S.volume * 100) + '%'); ev.preventDefault(); break;
      case 'ArrowDown': setVolume(S.volume - 0.05); toast('Volume ' + Math.round(S.volume * 100) + '%'); ev.preventDefault(); break;
      case 'm': case 'M':
        el.video.muted = !el.video.muted; S.muted = el.video.muted; saveSettings();
        updateVolumeIcon(); toast(el.video.muted ? 'Muted' : 'Sound on'); break;
      case 'f': case 'F': toggleFullscreen(); break;
      case 'p': case 'P': togglePip(); break;
      case 'c': case 'C': toggleSubs(); break;
      case 's': case 'S': screenshot(); break;
      case 'n': next(); break;
      case 'N': prev(); break;
      case 'g': case 'G': el.panel.hidden ? openPanel() : closePanel(); break;
      case 't': case 'T': cycleTheme(); break;
      case ',': stepFrame(-1); break;
      case '.': stepFrame(1); break;
      case 'Escape':
        if (document.fullscreenElement) return;
        if (!el.settings.hidden) { closeSettings(); return; }
        if (!el.panel.hidden) { closePanel(); return; }
        if (!el.sheet.hidden) { el.sheet.hidden = true; return; }
        showHome(); break;
      default:
        if (/^[0-9]$/.test(k) && isFinite(el.video.duration)) {
          el.video.currentTime = (Number(k) / 10) * el.video.duration;
        }
    }
    poke();
  }

  // ---------------------------------------------------------------- wiring
  function wire() {
    $('#btn-open').addEventListener('click', openPicker);
    $('#btn-folder').addEventListener('click', openFolder);
    $('#btn-theme').addEventListener('click', cycleTheme);
    $('#btn-shortcuts').addEventListener('click', function () { el.sheet.hidden = false; });
    $('#sheet-close').addEventListener('click', function () { el.sheet.hidden = true; });
    el.sheet.addEventListener('click', function (e) { if (e.target === el.sheet) el.sheet.hidden = true; });

    $('#btn-url').addEventListener('click', function () {
      var f = $('#url-form');
      f.hidden = !f.hidden;
      if (!f.hidden) $('#url-input').focus();
    });
    $('#url-cancel').addEventListener('click', function () { $('#url-form').hidden = true; });
    $('#url-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var url = $('#url-input').value.trim();
      if (!url) return;
      var name = decodeURIComponent(url.split('/').pop().split('?')[0]) || 'stream';
      state.items.push({ id: 'url-' + uid(), name: name, size: 0, url: url, kind: kindOf(name, ''), thumb: null, duration: 0 });
      $('#url-form').hidden = true;
      $('#url-input').value = '';
      renderQueue();
      loadIndex(state.items.length - 1);
    });

    el.fileInput.addEventListener('change', function () { openFileList(el.fileInput.files); el.fileInput.value = ''; });
    el.folderInput.addEventListener('change', function () { openFileList(el.folderInput.files); el.folderInput.value = ''; });
    el.subInput.addEventListener('change', function () {
      var files = Array.prototype.slice.call(el.subInput.files);
      el.subInput.value = '';
      Promise.all(files.map(readSubFile)).then(function (tracks) {
        state.subs = state.subs.concat(tracks);
        state.subIndex = state.subs.length - tracks.length;
        S.subsOn = true; saveSettings();
        renderSubs(); updateCcButton(); paintCue();
        toast(tracks.length + ' subtitle file' + (tracks.length > 1 ? 's' : '') + ' loaded');
      });
    });

    // drag and drop
    ['dragenter', 'dragover'].forEach(function (type) {
      window.addEventListener(type, function (e) {
        if (!e.dataTransfer) return;
        e.preventDefault();
        state.dragging = true;
        el.drop.classList.add('is-hot');
        if (!el.player.hidden) { el.chrome.classList.remove('is-hidden'); }
      });
    });
    ['dragleave', 'drop'].forEach(function (type) {
      window.addEventListener(type, function (e) {
        if (type === 'dragleave' && e.relatedTarget) return;
        state.dragging = false;
        el.drop.classList.remove('is-hot');
      });
    });
    window.addEventListener('drop', function (e) {
      if (!e.dataTransfer) return;
      e.preventDefault();
      var files = e.dataTransfer.files;
      if (files && files.length) openFileList(files);
    });

    // transport buttons
    el.play.addEventListener('click', togglePlay);
    el.prev.addEventListener('click', prev);
    el.next.addEventListener('click', next);
    el.mute.addEventListener('click', function () {
      el.video.muted = !el.video.muted; S.muted = el.video.muted; saveSettings(); updateVolumeIcon();
    });
    el.vol.addEventListener('input', function () { setVolume(Number(el.vol.value)); });
    el.loop.addEventListener('click', cycleLoop);
    el.rate.addEventListener('click', function () { buildRateMenu(); positionMenu(el.menuRate, el.rate); });
    el.cc.addEventListener('click', function () { buildCcMenu(); positionMenu(el.menuCc, el.cc); });
    el.pip.addEventListener('click', togglePip);
    el.full.addEventListener('click', toggleFullscreen);
    $('#btn-shot').addEventListener('click', screenshot);
    $('#btn-settings').addEventListener('click', function () { el.settings.hidden ? openSettings() : closeSettings(); });
    $('#btn-panel').addEventListener('click', function () { el.panel.hidden ? openPanel() : closePanel(); });
    $('#panel-close').addEventListener('click', closePanel);
    $('#settings-close').addEventListener('click', closeSettings);
    $('#btn-close').addEventListener('click', function () { showHome(); });
    $('#btn-add').addEventListener('click', openPicker);
    $('#btn-clear').addEventListener('click', function () {
      if (!state.items.length) return;
      stopAll(); state.items = []; renderQueue(); showHome();
    });
    $('#btn-sub-add').addEventListener('click', function () { el.subInput.click(); });
    $('#tab-list').addEventListener('click', function () { switchTab('list'); });
    $('#tab-subs').addEventListener('click', function () { switchTab('subs'); });
    $('#btn-clear-recent').addEventListener('click', function () {
      idbAll('files').then(function (rows) {
        return Promise.all(rows.map(function (r) { return idbDel('files', r.id); }));
      }).then(renderRecents);
    });

    function switchTab(which) {
      $('#pane-list').hidden = which !== 'list';
      $('#pane-subs').hidden = which !== 'subs';
      $('#tab-list').classList.toggle('is-on', which === 'list');
      $('#tab-subs').classList.toggle('is-on', which === 'subs');
      $('#tab-list').setAttribute('aria-selected', String(which === 'list'));
      $('#tab-subs').setAttribute('aria-selected', String(which === 'subs'));
    }

    // settings inputs
    $$('#seg-theme button').forEach(function (b) {
      b.addEventListener('click', function () { S.theme = b.dataset.v; saveSettings(); applyTheme(S.theme); });
    });
    $('#set-subsize').addEventListener('input', function () {
      S.subSize = Number(this.value); saveSettings(); syncSettingsUI();
    });
    $('#set-subdelay').addEventListener('input', function () {
      S.subDelay = Number(this.value); saveSettings(); syncSettingsUI();
      toast('Subtitle delay ' + (S.subDelay > 0 ? '+' : '') + S.subDelay.toFixed(1) + 's');
    });
    $('#set-subbg').addEventListener('change', function () { S.subBg = this.checked; saveSettings(); updateCcButton(); });
    $('#set-resume').addEventListener('change', function () { S.resume = this.checked; saveSettings(); });
    $('#set-autonext').addEventListener('change', function () { S.autoNext = this.checked; saveSettings(); });
    $('#set-seek').addEventListener('change', function () { S.seekStep = Number(this.value); saveSettings(); });
    $('#set-hide').addEventListener('change', function () { S.hideDelay = Number(this.value); saveSettings(); poke(); });
    $('#btn-install').addEventListener('click', function () {
      if (!state.installEvent) return;
      state.installEvent.prompt();
      state.installEvent = null;
      this.hidden = true;
    });

    // video events
    var v = el.video;
    v.addEventListener('loadedmetadata', function () {
      var item = state.items[state.index];
      if (item) item.duration = v.duration;
      updateProgress();
      var bar = el.scrub;
      bar.setAttribute('aria-valuemax', String(Math.round(v.duration || 0)));
      if (item && S.resume) {
        idbGet('files', item.id).then(function (row) {
          if (row && row.position > 5 && row.position < (v.duration || 0) - 10) {
            state.resumeAt = row.position;
            v.currentTime = row.position;
            toast('Resumed at ' + fmtTime(row.position), 'Start over', function () {
              v.currentTime = 0; state.resumeAt = 0;
            });
          }
        });
      }
      renderQueue();
    });
    v.addEventListener('timeupdate', updateProgress);
    v.addEventListener('progress', updateProgress);
    v.addEventListener('play', function () {
      el.play.querySelector('use').setAttribute('href', '#i-pause');
      el.play.setAttribute('aria-label', 'Pause');
      flashCenter('#i-pause');
      poke();
    });
    v.addEventListener('pause', function () {
      el.play.querySelector('use').setAttribute('href', '#i-play');
      el.play.setAttribute('aria-label', 'Play');
      el.chrome.classList.remove('is-hidden');
      el.player.classList.remove('is-idle');
      savePosition();
      updateMediaSession();
    });
    v.addEventListener('ended', function () {
      if (S.loop === 'one') return;
      if (state.index < state.items.length - 1 && S.autoNext) { next(); return; }
      if (S.loop === 'all') { next(); return; }
      el.chrome.classList.remove('is-hidden');
      el.player.classList.remove('is-idle');
    });
    v.addEventListener('ratechange', updateRatePill);
    v.addEventListener('volumechange', updateVolumeIcon);
    v.addEventListener('error', function () {
      var item = state.items[state.index];
      var code = v.error ? v.error.code : 0;
      var msg = code === 4
        ? 'This file’s format is not supported by this browser.'
        : 'Could not open that file.';
      toast(msg);
      if (item && item.kind === 'video' && code === 4) {
        setTimeout(function () { toast('Tip: mp4 with h264 plays everywhere. mkv often does not.', 'Next', next); }, 1200);
      }
    });
    v.addEventListener('waiting', function () { el.player.classList.add('is-buffering'); });
    v.addEventListener('playing', function () { el.player.classList.remove('is-buffering'); });

    // scrubber
    var dragging = false;
    el.scrub.addEventListener('pointerdown', function (e) {
      dragging = true;
      el.scrub.classList.add('is-drag');
      el.scrub.setPointerCapture(e.pointerId);
      setProgressFromEvent(e);
    });
    el.scrub.addEventListener('pointermove', function (e) {
      var rect = el.scrub.getBoundingClientRect();
      var x = Math.min(Math.max((e.clientX - rect.left) / rect.width, 0), 1);
      if (isFinite(el.video.duration)) {
        el.tip.hidden = false;
        el.tip.textContent = fmtTime(x * el.video.duration);
        el.tip.style.left = Math.min(Math.max(x * rect.width, 26), rect.width - 26) + 'px';
      }
      if (dragging) setProgressFromEvent(e);
    });
    el.scrub.addEventListener('pointerup', function (e) {
      dragging = false;
      el.scrub.classList.remove('is-drag');
      try { el.scrub.releasePointerCapture(e.pointerId); } catch (err) {}
    });
    el.scrub.addEventListener('pointerleave', function () { el.tip.hidden = true; });
    el.scrub.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowRight') { seekBy(S.seekStep); e.preventDefault(); }
      if (e.key === 'ArrowLeft') { seekBy(-S.seekStep); e.preventDefault(); }
      if (e.key === 'Home') { el.video.currentTime = 0; e.preventDefault(); }
      if (e.key === 'End') { el.video.currentTime = el.video.duration; e.preventDefault(); }
    });

    // stage tap and gestures
    el.stage.addEventListener('pointerdown', function (e) {
      if (e.target.closest('.chrome') || e.target.closest('.panel') || e.target.closest('.settings')) return;
      state.tapStart = { x: e.clientX, y: e.clientY, t: Date.now(), time: el.video.currentTime };
    });
    el.stage.addEventListener('pointerup', function (e) {
      if (e.target.closest('.chrome') || e.target.closest('.panel') || e.target.closest('.settings')) return;
      var start = state.tapStart;
      if (!start) return;
      var dx = e.clientX - start.x;
      var dy = e.clientY - start.y;
      var dt = Date.now() - start.t;
      var rect = el.stage.getBoundingClientRect();
      if (Math.abs(dx) > 60 && dt < 400) {
        // horizontal swipe: seek
        seekBy(dx > 0 ? Math.min(60, dx / 4) : -Math.min(60, -dx / 4));
        return;
      }
      if (Math.abs(dy) > 60 && dt < 400 && e.clientX > rect.width * 0.5) {
        setVolume(S.volume + (dy < 0 ? 0.08 : -0.08));
        toast('Volume ' + Math.round(S.volume * 100) + '%');
        return;
      }
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8 && dt < 350) {
        if (e.clientX < rect.width * 0.25) { seekBy(-10); return; }
        if (e.clientX > rect.width * 0.75) { seekBy(10); return; }
        togglePlay();
        poke();
      }
    });
    el.stage.addEventListener('dblclick', function (e) {
      if (e.target.closest('.chrome') || e.target.closest('.panel')) return;
      toggleFullscreen();
    });
    window.addEventListener('pointermove', poke);

    // close menus on outside click
    document.addEventListener('pointerdown', function (e) {
      if (!el.menuRate.hidden && !el.menuRate.contains(e.target) && e.target !== el.rate) el.menuRate.hidden = true;
      if (!el.menuCc.hidden && !el.menuCc.contains(e.target) && e.target !== el.cc) el.menuCc.hidden = true;
    });

    document.addEventListener('fullscreenchange', function () {
      var on = !!document.fullscreenElement;
      el.full.querySelector('use').setAttribute('href', on ? '#i-full-exit' : '#i-full');
    });

    document.addEventListener('keydown', onKey);

    window.addEventListener('pagehide', function () { savePosition(); });
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) savePosition();
    });

    // install prompt
    window.addEventListener('beforeinstallprompt', function (e) {
      e.preventDefault();
      state.installEvent = e;
      $('#btn-install').hidden = false;
    });

    // file handler launch queue
    if ('launchQueue' in window) {
      window.launchQueue.setConsumer(function (params) {
        if (!params.files || !params.files.length) return;
        Promise.all(params.files.map(function (h) {
          return h.getFile().then(function (f) { f.__handle = h; return f; });
        })).then(openFileList);
      });
    }
  }

  function flashCenter(icon) {
    el.centerIcon.querySelector('use').setAttribute('href', icon);
    el.center.classList.add('show');
    setTimeout(function () { el.center.classList.remove('show'); }, 480);
  }

  function updateMediaSession() {
    if (!('mediaSession' in navigator)) return;
    var item = state.items[state.index];
    if (!item) return;
    try {
      navigator.mediaSession.metadata = new window.MediaMetadata({
        title: item.name,
        artist: 'kokoplay',
        album: state.items.length > 1 ? 'Playlist' : 'Local file'
      });
      navigator.mediaSession.setActionHandler('play', togglePlay);
      navigator.mediaSession.setActionHandler('pause', togglePlay);
      navigator.mediaSession.setActionHandler('previoustrack', prev);
      navigator.mediaSession.setActionHandler('nexttrack', next);
      navigator.mediaSession.setActionHandler('seekbackward', function () { seekBy(-10); });
      navigator.mediaSession.setActionHandler('seekforward', function () { seekBy(10); });
    } catch (e) {}
  }

  // ---------------------------------------------------------------- boot
  function boot() {
    applyTheme(S.theme);
    syncSettingsUI();
    renderKeys();
    renderRecents();
    renderQueue();
    wire();
    el.video.volume = S.volume;
    el.video.muted = S.muted;
    el.vol.value = String(S.volume);
    el.loop.classList.toggle('off', S.loop === 'off');
    el.loop.querySelector('use').setAttribute('href', S.loop === 'one' ? '#i-loop-one' : '#i-loop');
    updateVolumeIcon();
    updateRatePill();
    updateCcButton();
    if ('serviceWorker' in navigator && location.protocol.indexOf('http') === 0) {
      navigator.serviceWorker.register('sw.js').catch(function () {});
    }
    // deep link: ?u=<url> or ?demo
    var params = new URLSearchParams(location.search);
    if (params.get('u')) {
      var url = params.get('u');
      var nm = decodeURIComponent(url.split('/').pop().split('?')[0]) || 'stream';
      state.items.push({ id: 'url-' + uid(), name: nm, size: 0, url: url, kind: kindOf(nm, ''), thumb: null, duration: 0 });
      renderQueue();
      loadIndex(0);
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
