/* Zippy Cut Pro — browser bridge (recap_bridge.js)
 *
 * Implements window.RecapNative for the web/PWA build so the studio UI in
 * index.html works in a browser, not only inside the Android APK.
 * Loaded after the *_core.js modules and before the main inline script.
 * If a real native bridge already exists (Android wrapper), this file
 * does nothing.
 *
 * Media files picked/rendered in the browser live in IndexedDB
 * (db "zippy-web", store "files", key = path). A small synchronous index
 * in localStorage ("zippy_web_files") lets sync bridge calls
 * (useVideo/useOutput/galleryList/...) answer immediately.
 * Playable URLs are formed by the page as <mediaBase>/file?p=<path> and
 * <mediaBase>/movie?k=<key>; sw.js serves those from IndexedDB with
 * Range support. Blob URLs are used as a fallback where possible.
 *
 * Honest limits (see docs/FEATURE_MATRIX.md): rendering is real-time
 * canvas + MediaRecorder; speechSynthesis voices can be previewed and
 * spoken during a render but cannot be captured into the output file,
 * so generated line voices are timed silent tracks unless the user
 * records (Voice Studio) or imports a voice file. YouTube downloading
 * and the old license backend are not available on the web.
 */
(function () {
  'use strict';
  if (window.RecapNative) return; // real native bridge (Android wrapper)

  var WEB_TOAST = 'Web version မှာ မရသေးပါ';
  var LS_INDEX = 'zippy_web_files';
  var LS_STATE = 'recap_state';

  /* ---------- tiny utilities ---------- */
  function $(id) { return document.getElementById(id); }
  function now() { return Date.now(); }
  function uid(p) { return (p || 'id') + '_' + now().toString(36) + Math.random().toString(36).slice(2, 8); }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function parseJson(s, dflt) { try { var v = JSON.parse(s); return v == null ? dflt : v; } catch (e) { return dflt; } }
  function extOf(name) { var m = /\.([a-z0-9]+)$/i.exec(name || ''); return m ? m[1].toLowerCase() : ''; }
  function baseName(p) { return String(p || '').split('/').pop(); }
  function cb(obj, name) {
    return function () {
      var o = window[obj];
      if (o && typeof o[name] === 'function') {
        try { return o[name].apply(o, arguments); } catch (e) { console.error(obj + '.' + name, e); }
      }
    };
  }
  var recap = function (name) { return cb('Recap', name); };

  var toastEl = null, toastT = 0;
  function toast(msg) {
    if (!toastEl) {
      toastEl = document.createElement('div');
      toastEl.style.cssText = 'position:fixed;left:50%;bottom:96px;transform:translateX(-50%);' +
        'background:#1c1c22ee;color:#ffe9a8;border:1px solid #b8862b;border-radius:999px;' +
        'padding:10px 18px;font:600 14px/1.4 "Noto Sans Myanmar",system-ui,sans-serif;' +
        'z-index:100000;max-width:92vw;text-align:center;box-shadow:0 6px 24px #000a;pointer-events:none;' +
        'opacity:0;transition:opacity .25s';
      document.body.appendChild(toastEl);
    }
    toastEl.textContent = msg;
    toastEl.style.opacity = '1';
    clearTimeout(toastT);
    toastT = setTimeout(function () { toastEl.style.opacity = '0'; }, 3200);
  }
  function webOnly(what) { toast('⚠ ' + (what ? what + ' — ' : '') + WEB_TOAST); }

  /* ---------- file index (sync) + IndexedDB blobs ---------- */
  var index = {};
  try { index = JSON.parse(localStorage.getItem(LS_INDEX) || '{}') || {}; } catch (e) { index = {}; }
  function saveIndex() { try { localStorage.setItem(LS_INDEX, JSON.stringify(index)); } catch (e) {} }

  var dbPromise = null;
  function db() {
    if (!dbPromise) {
      dbPromise = new Promise(function (resolve, reject) {
        var req = indexedDB.open('zippy-web', 1);
        req.onupgradeneeded = function () { req.result.createObjectStore('files'); };
        req.onsuccess = function () { resolve(req.result); };
        req.onerror = function () { reject(req.error); };
      });
    }
    return dbPromise;
  }
  function idbPut(path, blob) {
    return db().then(function (d) {
      return new Promise(function (resolve, reject) {
        var tx = d.transaction('files', 'readwrite');
        tx.objectStore('files').put(blob, path);
        tx.oncomplete = resolve; tx.onerror = function () { reject(tx.error); };
      });
    });
  }
  function idbGet(path) {
    return db().then(function (d) {
      return new Promise(function (resolve, reject) {
        var rq = d.transaction('files').objectStore('files').get(path);
        rq.onsuccess = function () { resolve(rq.result || null); };
        rq.onerror = function () { reject(rq.error); };
      });
    }).catch(function () { return null; });
  }
  function idbDel(path) {
    return db().then(function (d) {
      return new Promise(function (resolve) {
        var tx = d.transaction('files', 'readwrite');
        tx.objectStore('files').delete(path);
        tx.oncomplete = resolve; tx.onerror = resolve;
      });
    }).catch(function () {});
  }

  var blobUrls = {};   // path -> object URL (session cache)
  function blobUrl(path) {
    if (blobUrls[path]) return Promise.resolve(blobUrls[path]);
    return idbGet(path).then(function (blob) {
      if (!blob) return '';
      blobUrls[path] = URL.createObjectURL(blob);
      return blobUrls[path];
    });
  }
  function storeFile(path, blob, meta) {
    meta = meta || {};
    index[path] = {
      name: meta.name || baseName(path), size: blob.size, type: blob.type || meta.type || '',
      t: now(), kind: meta.kind || 'file', key: meta.key || '',
      sec: meta.sec || 0, w: meta.w || 0, h: meta.h || 0
    };
    saveIndex();
    if (blobUrls[path]) { URL.revokeObjectURL(blobUrls[path]); delete blobUrls[path]; }
    return idbPut(path, blob).then(function () { return path; });
  }
  function deleteFile(path) {
    delete index[path]; saveIndex();
    if (blobUrls[path]) { URL.revokeObjectURL(blobUrls[path]); delete blobUrls[path]; }
    return idbDel(path);
  }
  function findByName(name) {
    if (index[name]) return name;
    for (var p in index) if (index[p].name === name || baseName(p) === name) return p;
    return '';
  }
  function downloadBlob(blob, name) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
  }
  function downloadPath(path, name) {
    return idbGet(path).then(function (blob) {
      if (!blob) { toast('⚠ ဖိုင် မရှိတော့ဘူး'); return false; }
      downloadBlob(blob, name || (index[path] && index[path].name) || baseName(path));
      return true;
    });
  }

  /* ---------- service worker: media URLs + offline ----------
     The page forms <mediaBase>/file?p=... and /movie?k=... URLs.
     mediaBase() returns '.' so those resolve inside the app scope and
     sw.js serves them from IndexedDB. First visit: register the SW and
     reload once so it controls the page before media URLs are used. */
  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    navigator.serviceWorker.register('sw.js').catch(function () {});
    if (!navigator.serviceWorker.controller && !sessionStorage.getItem('zippy_sw_reloaded')) {
      navigator.serviceWorker.ready.then(function () {
        if (!navigator.serviceWorker.controller) {
          sessionStorage.setItem('zippy_sw_reloaded', '1');
          location.reload();
        }
      }).catch(function () {});
    }
  }
  window.__voiceUrl = function (path) {
    return blobUrls[path] || ('./file?p=' + encodeURIComponent(path));
  };

  /* ---------- current movie / output pointers ---------- */
  var currentMovie = null;   // {path, key, info}
  var currentOutput = '';    // output file name
  function setCurrentMovie(path, info) {
    currentMovie = { path: path, key: (info && info.key) || path, info: info || null };
    blobUrl(path).then(function (u) { if (u) window.__movieUrl = u; });
  }

  /* ---------- picking + probing ---------- */
  var picker = null;
  function pickFiles(accept, multiple) {
    return new Promise(function (resolve) {
      if (!picker) {
        picker = document.createElement('input');
        picker.type = 'file';
        picker.style.display = 'none';
        document.body.appendChild(picker);
      }
      picker.accept = accept || '';
      picker.multiple = !!multiple;
      picker.value = '';
      var done = false;
      function finish(files) { if (!done) { done = true; resolve(files); } }
      picker.onchange = function () { finish(Array.prototype.slice.call(picker.files || [])); };
      // cancel detection: focus returns without change
      var onFocus = function () {
        setTimeout(function () { if (!picker.files || !picker.files.length) finish([]); }, 600);
        window.removeEventListener('focus', onFocus);
      };
      window.addEventListener('focus', onFocus);
      picker.click();
    });
  }
  function probeMedia(blob, kind) {
    return new Promise(function (resolve) {
      var el = document.createElement(kind === 'audio' ? 'audio' : 'video');
      el.preload = 'metadata'; el.muted = true;
      var url = URL.createObjectURL(blob);
      var done = false;
      function finish(v) { if (!done) { done = true; URL.revokeObjectURL(url); resolve(v); } }
      el.onloadedmetadata = function () {
        finish({
          dur: isFinite(el.duration) ? el.duration : 0,
          w: el.videoWidth || 0, h: el.videoHeight || 0,
          audio: kind === 'audio' ? true : (el.mozHasAudio || !!(el.webkitAudioDecodedByteCount) || true)
        });
      };
      el.onerror = function () { finish({ dur: 0, w: 0, h: 0, audio: false }); };
      setTimeout(function () { finish({ dur: 0, w: 0, h: 0, audio: false }); }, 8000);
      el.src = url;
    });
  }
  function probeImage(blob) {
    return new Promise(function (resolve) {
      var img = new Image();
      var url = URL.createObjectURL(blob);
      img.onload = function () { URL.revokeObjectURL(url); resolve({ w: img.naturalWidth, h: img.naturalHeight }); };
      img.onerror = function () { URL.revokeObjectURL(url); resolve({ w: 0, h: 0 }); };
      img.src = url;
    });
  }
  function fileKey(file) {
    return 'web_' + file.name + '_' + file.size + '_' + (file.lastModified || 0);
  }
  function storePicked(file, kind) {
    var path = 'web/' + kind + '/' + uid(kind) + '_' + file.name.replace(/[^\w.\-]+/g, '_');
    var probe = kind === 'image' ? probeImage(file) : probeMedia(file, kind === 'audio' ? 'audio' : 'video');
    return probe.then(function (info) {
      return storeFile(path, file, {
        name: file.name, kind: kind, key: fileKey(file),
        sec: info.dur || 0, w: info.w || 0, h: info.h || 0
      }).then(function () {
        return { path: path, name: file.name, dur: info.dur || 0, sec: info.dur || 0,
                 w: info.w || 0, h: info.h || 0, size: file.size, audio: info.audio !== false,
                 key: fileKey(file), mb: file.size / 1048576 };
      });
    });
  }

  /* ---------- audio helpers ---------- */
  var AC = window.AudioContext || window.webkitAudioContext;
  function decodeAudio(blob) {
    return blob.arrayBuffer().then(function (buf) {
      var ctx = new AC();
      return ctx.decodeAudioData(buf).then(function (ab) { ctx.close(); return ab; });
    });
  }
  function silencePauses(audioBuffer) {
    var ch = audioBuffer.getChannelData(0), sr = audioBuffer.sampleRate;
    var win = Math.floor(sr * 0.05), pauses = [], start = -1;
    for (var i = 0; i + win <= ch.length; i += win) {
      var sum = 0;
      for (var j = i; j < i + win; j += 8) sum += ch[j] * ch[j];
      var rms = Math.sqrt(sum / (win / 8));
      var t = i / sr;
      if (rms < 0.012) { if (start < 0) start = t; }
      else if (start >= 0) { if (t - start >= 0.25) pauses.push([+start.toFixed(2), +t.toFixed(2)]); start = -1; }
    }
    if (start >= 0 && audioBuffer.duration - start >= 0.25) {
      pauses.push([+start.toFixed(2), +audioBuffer.duration.toFixed(2)]);
    }
    return pauses;
  }
  function bufferToWav(buffer) {
    var nCh = Math.min(2, buffer.numberOfChannels), sr = buffer.sampleRate;
    var len = buffer.length * nCh * 2 + 44;
    var out = new ArrayBuffer(len), v = new DataView(out);
    function wstr(off, s) { for (var i = 0; i < s.length; i++) v.setUint8(off + i, s.charCodeAt(i)); }
    wstr(0, 'RIFF'); v.setUint32(4, len - 8, true); wstr(8, 'WAVEfmt ');
    v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, nCh, true);
    v.setUint32(24, sr, true); v.setUint32(28, sr * nCh * 2, true);
    v.setUint16(32, nCh * 2, true); v.setUint16(34, 16, true);
    wstr(36, 'data'); v.setUint32(40, len - 44, true);
    var chans = [];
    for (var c = 0; c < nCh; c++) chans.push(buffer.getChannelData(c));
    var off = 44;
    for (var i = 0; i < buffer.length; i++) {
      for (var c2 = 0; c2 < nCh; c2++) {
        var s = clamp(chans[c2][i], -1, 1);
        v.setInt16(off, s * 32767, true); off += 2;
      }
    }
    return new Blob([out], { type: 'audio/wav' });
  }
  function silentWav(seconds) {
    var sr = 8000, n = Math.max(1, Math.round(seconds * sr));
    var ctx = new OfflineAudioContext(1, n, sr);
    return ctx.startRendering().then(bufferToWav);
  }
  function sliceAudio(blob, a, b, tempo) {
    return decodeAudio(blob).then(function (ab) {
      tempo = tempo || 1;
      var dur = Math.max(0.05, (b - a) / tempo);
      var ctx = new OfflineAudioContext(Math.min(2, ab.numberOfChannels),
        Math.ceil(dur * ab.sampleRate), ab.sampleRate);
      var src = ctx.createBufferSource();
      src.buffer = ab; src.playbackRate.value = tempo;
      src.connect(ctx.destination);
      src.start(0, a, b - a);
      return ctx.startRendering();
    });
  }

  /* ---------- render engine (canvas + MediaRecorder, real-time) ---------- */
  var job = null; // {kind:'build'|'dhamma'|'ve'|'ai', cancelled:bool}
  function pickMime() {
    if (typeof MediaRecorder === 'undefined') return '';
    var cands = ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4',
      'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
    for (var i = 0; i < cands.length; i++) {
      try { if (MediaRecorder.isTypeSupported(cands[i])) return cands[i]; } catch (e) {}
    }
    return '';
  }
  function outName(prefix, mime) {
    var d = new Date(), p = function (n) { return (n < 10 ? '0' : '') + n; };
    return prefix + '_' + d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '_' +
      p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds()) +
      (mime && mime.indexOf('mp4') >= 0 ? '.mp4' : '.webm');
  }
  function loadImage(src) {
    return new Promise(function (resolve) {
      if (!src) return resolve(null);
      var img = new Image();
      img.onload = function () { resolve(img); };
      img.onerror = function () { resolve(null); };
      if (overlayData[src]) img.src = overlayData[src];
      else if (/^data:|^blob:|^https?:/.test(src)) img.src = src;
      else blobUrl(src).then(function (u) { img.src = u || ('./file?p=' + encodeURIComponent(src)); });
    });
  }
  function makeVideoEl() {
    var v = document.createElement('video');
    v.playsInline = true; v.preload = 'auto'; v.crossOrigin = 'anonymous';
    return v;
  }
  function seekVideo(v, t) {
    return new Promise(function (resolve) {
      if (Math.abs(v.currentTime - t) < 0.04 && v.readyState >= 2) return resolve();
      var done = false;
      function fin() { if (!done) { done = true; v.removeEventListener('seeked', fin); resolve(); } }
      v.addEventListener('seeked', fin);
      setTimeout(fin, 2500);
      try { v.currentTime = t; } catch (e) { fin(); }
    });
  }
  function drawCover(ctx, media, mw, mh, W, H, zoom, cx, cy) {
    if (!mw || !mh) { ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H); return; }
    zoom = Math.max(1, zoom || 1);
    var scale = Math.max(W / mw, H / mh) * zoom;
    var dw = mw * scale, dh = mh * scale;
    var x = (W - dw) * (cx == null ? 0.5 : cx);
    var y = (H - dh) * (cy == null ? 0.5 : cy);
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
    try { ctx.drawImage(media, x, y, dw, dh); } catch (e) {}
  }
  function drawCaption(ctx, text, W, H) {
    if (!text) return;
    var fs = Math.max(20, Math.round(H * 0.042));
    ctx.font = '700 ' + fs + 'px "Noto Sans Myanmar", system-ui, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
    var maxW = W * 0.92, words = String(text).split(/\s+/), lines = [], line = '';
    words.forEach(function (w) {
      var t = line ? line + ' ' + w : w;
      if (ctx.measureText(t).width > maxW && line) { lines.push(line); line = w; } else line = t;
    });
    if (line) lines.push(line);
    lines = lines.slice(-3);
    var lh = fs * 1.35, boxH = lh * lines.length + fs * 0.5;
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(0, H - boxH - H * 0.04, W, boxH);
    ctx.fillStyle = '#fff';
    ctx.shadowColor = '#000'; ctx.shadowBlur = 4;
    lines.forEach(function (l, i) {
      ctx.fillText(l, W / 2, H - H * 0.04 - fs * 0.25 - (lines.length - 1 - i) * lh);
    });
    ctx.shadowBlur = 0;
  }
  /* segments: [{dur, setup():Promise, draw(ctx,W,H,t01), start(), end()}]
     audio: function(ctx, dest) -> {cleanup()} optional, called before record.
     Returns {blob, sec, mime}. Throws {cancelled:true} on cancel. */
  function recordTimeline(opts) {
    var W = opts.w, H = opts.h, fps = opts.fps || 30;
    var canvas = document.createElement('canvas');
    canvas.width = W; canvas.height = H;
    var ctx = canvas.getContext('2d');
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
    var total = opts.segments.reduce(function (s, x) { return s + x.dur; }, 0);
    var audioCtx = null, audioNodes = null, tracks = [];
    var vStream = canvas.captureStream(fps);
    tracks = tracks.concat(vStream.getVideoTracks());
    if (AC) {
      audioCtx = new AC();
      var dest = audioCtx.createMediaStreamDestination();
      if (opts.audio) audioNodes = opts.audio(audioCtx, dest) || {};
      tracks = tracks.concat(dest.stream.getAudioTracks());
    }
    var mime = pickMime();
    var recOpts = { videoBitsPerSecond: opts.bitrate || 6000000, audioBitsPerSecond: 160000 };
    if (mime) recOpts.mimeType = mime;
    var rec = new MediaRecorder(new MediaStream(tracks), recOpts);
    var chunks = [];
    rec.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
    var stopped = new Promise(function (resolve) { rec.onstop = resolve; });
    var startedAt = performance.now(), elapsedBase = 0;
    rec.start(500);
    var raf = 0;
    function runSegment(i) {
      if (opts.isCancelled && opts.isCancelled()) throw { cancelled: true };
      if (i >= opts.segments.length) return Promise.resolve();
      var seg = opts.segments[i];
      return Promise.resolve(seg.setup ? seg.setup() : null).then(function () {
        if (seg.start) seg.start(audioCtx);
        var t0 = performance.now();
        return new Promise(function (resolve, reject) {
          function frame() {
            if (opts.isCancelled && opts.isCancelled()) { cancelAnimationFrame(raf); return reject({ cancelled: true }); }
            var el = (performance.now() - t0) / 1000;
            try { seg.draw(ctx, W, H, clamp(el / seg.dur, 0, 1), el); } catch (e) {}
            if (opts.onProgress) {
              opts.onProgress(clamp((elapsedBase + Math.min(el, seg.dur)) / Math.max(0.01, total), 0, 1));
            }
            if (el >= seg.dur) { cancelAnimationFrame(raf); resolve(); }
            else raf = requestAnimationFrame(frame);
          }
          frame();
        }).then(function () {
          elapsedBase += seg.dur;
          if (seg.end) seg.end();
          return runSegment(i + 1);
        });
      });
    }
    return runSegment(0).then(function () {
      rec.stop();
      return stopped.then(function () {
        var sec = (performance.now() - startedAt) / 1000;
        if (audioNodes && audioNodes.cleanup) audioNodes.cleanup();
        if (audioCtx) audioCtx.close().catch(function () {});
        return { blob: new Blob(chunks, { type: rec.mimeType || mime || 'video/webm' }),
                 sec: Math.round(total * 10) / 10, wallSec: sec, mime: rec.mimeType || mime };
      });
    }).catch(function (err) {
      try { rec.stop(); } catch (e) {}
      if (audioNodes && audioNodes.cleanup) audioNodes.cleanup();
      if (audioCtx) audioCtx.close().catch(function () {});
      throw err;
    });
  }
  function storeOutput(blob, prefix) {
    var name = outName(prefix || 'Zippy_Recap', blob.type);
    var path = 'web/output/' + name;
    return storeFile(path, blob, { name: name, kind: 'output' }).then(function () {
      currentOutput = name;
      return { name: name, path: path, mb: blob.size / 1048576 };
    });
  }
  function outputDims(short, srcW, srcH) {
    var s = short && short > 0 ? short : 720;
    if (!srcW || !srcH) return { w: 1280, h: 720 };
    var scale = s / Math.min(srcW, srcH);
    if (scale > 1) scale = 1;
    var w = Math.round(srcW * scale / 2) * 2, h = Math.round(srcH * scale / 2) * 2;
    return { w: Math.max(160, w), h: Math.max(160, h) };
  }
  function segVideoSegment(video, seg, extra) {
    var speed = seg.speed || 0;
    return {
      dur: Math.max(0.1, seg.out || 1),
      setup: function () {
        video.playbackRate = speed > 0 ? clamp(speed, 0.0625, 16) : 1;
        return seekVideo(video, seg.src || 0);
      },
      start: function () { if (speed > 0 && !seg.freeze) video.play().catch(function () {}); else video.pause(); },
      end: function () { video.pause(); },
      draw: function (ctx, W, H, t01) {
        var z = (seg.z0 || 1) + ((seg.z1 || seg.z0 || 1) - (seg.z0 || 1)) * t01;
        drawCover(ctx, video, video.videoWidth, video.videoHeight, W, H, z,
          seg.cx == null ? 0.5 : seg.cx, seg.cy == null ? 0.42 : seg.cy);
        if (extra) extra(ctx, W, H, t01);
      }
    };
  }
  function audioGraph(video, videoGainVal, extras) {
    return function (ctx, dest) {
      var nodes = [];
      function add(el, gainVal) {
        if (!el) return null;
        try {
          var src = ctx.createMediaElementSource(el);
          var g = ctx.createGain(); g.gain.value = gainVal;
          src.connect(g); g.connect(dest);
          nodes.push({ el: el, gain: g });
          return g;
        } catch (e) { return null; }
      }
      var vg = add(video, videoGainVal);
      (extras || []).forEach(function (x) { x.gainNode = add(x.el, x.gain); });
      return {
        videoGain: vg,
        cleanup: function () { nodes.forEach(function (n) { try { n.el.pause(); } catch (e) {} }); }
      };
    };
  }

  /* ---------- recap render: buildPlan / build / joinParts ---------- */
  function currentMovieBlob() {
    if (!currentMovie) return Promise.resolve(null);
    return idbGet(currentMovie.path);
  }
  function failBuild(err) {
    job = null;
    recap('onBuildDone')({ ok: false, error: err && err.cancelled ? 'cancelled' : String((err && err.message) || err || 'error') });
  }
  function renderBuildPlan(plan) {
    job = { kind: 'build', cancelled: false };
    var myJob = job;
    currentMovieBlob().then(function (movieBlob) {
      if (!movieBlob) throw new Error('video');
      var video = makeVideoEl();
      video.src = URL.createObjectURL(movieBlob);
      var beats = plan.beats || [];
      var finish = plan.finish || null;
      var overlayImg = null, captionImgs = {};
      var loads = [probeMedia(movieBlob, 'video')];
      if (finish && finish.overlay && finish.overlay.file) loads.push(loadImage(finish.overlay.file).then(function (i) { overlayImg = i; }));
      if (finish && finish.captions && finish.captions.items) {
        finish.captions.items.forEach(function (it) {
          loads.push(loadImage(it.file).then(function (i) { captionImgs[it.k] = i; }));
        });
      }
      var musicEl = null, voiceEls = [];
      if (plan.music && plan.music.path) {
        loads.push(blobUrl(plan.music.path).then(function (u) {
          if (u) { musicEl = document.createElement('audio'); musicEl.src = u; musicEl.loop = true; }
        }));
      }
      beats.forEach(function (b, bi) {
        voiceEls[bi] = null;
        if (b.voice) loads.push(blobUrl(b.voice).then(function (u) {
          if (u) { var a = document.createElement('audio'); a.src = u; voiceEls[bi] = a; }
        }));
      });
      return Promise.all(loads).then(function (res) {
        var info = res[0];
        var dims = outputDims(plan.short, info.w, info.h);
        if (finish && finish.canvas && finish.canvas.w && finish.canvas.h) {
          dims = { w: finish.canvas.w, h: finish.canvas.h };
        }
        var extras = [];
        if (musicEl) extras.push({ el: musicEl, gain: (plan.music.vol == null ? 0.15 : plan.music.vol) });
        voiceEls.forEach(function (a) { if (a) extras.push({ el: a, gain: plan.voiceVol == null ? 1 : plan.voiceVol }); });
        var segments = [];
        beats.forEach(function (b, bi) {
          var first = true;
          (b.segs && b.segs.length ? b.segs : [{ src: 0, out: b.out || 2, speed: 1 }]).forEach(function (seg) {
            var s = segVideoSegment(video, seg, function (ctx, W, H) {
              if (captionImgs[bi]) ctx.drawImage(captionImgs[bi], 0, 0, W, H);
              else if (!finish) drawCaption(ctx, b.text, W, H);
              if (overlayImg) ctx.drawImage(overlayImg, 0, 0, W, H);
            });
            var origStart = s.start;
            s.start = function (actx) {
              origStart(actx);
              if (first) {
                first = false;
                if (voiceEls[bi]) { voiceEls[bi].currentTime = 0; voiceEls[bi].play().catch(function () {}); }
                if (b.voice && b.voice.indexOf('/tts-') >= 0 && b.text) speakText(b.text, plan.voice, plan.rate, plan.pitch, true);
              }
            };
            segments.push(s);
          });
        });
        if (!segments.length) throw new Error('no lines');
        return recordTimeline({
          w: dims.w, h: dims.h, fps: plan.fps || 30, segments: segments,
          audio: function (ctx, dest) {
            var g = audioGraph(video, 0, extras)(ctx, dest);
            if (musicEl) musicEl.play().catch(function () {});
            return g;
          },
          isCancelled: function () { return myJob.cancelled; },
          onProgress: function (f) { recap('onBuild')({ pct: Math.round(f * 100), text: 'Web render…' }); }
        });
      });
    }).then(function (r) {
      return storeOutput(r.blob, 'Zippy_Recap').then(function (o) {
        job = null;
        recap('onBuildDone')({ ok: true, sec: r.sec, mb: Math.round(o.mb * 10) / 10, name: o.name, codec: 'sw' });
      });
    }).catch(failBuild);
  }
  function renderLegacyBuild(plan) {
    job = { kind: 'build', cancelled: false };
    var myJob = job;
    toast('🎙 Web render: အသံကို speaker က ကြားရမယ်၊ file ထဲမှာတော့ စာတန်းပဲ ပါမယ်');
    currentMovieBlob().then(function (movieBlob) {
      if (!movieBlob) throw new Error('video');
      var video = makeVideoEl();
      video.src = URL.createObjectURL(movieBlob);
      return probeMedia(movieBlob, 'video').then(function (info) {
        var dims = outputDims(plan.short, info.w, info.h);
        var lines = plan.lines || [];
        var segments = lines.map(function (ln) {
          var seg = { src: ln.from || 0, out: Math.max(0.5, (ln.to || 0) - (ln.from || 0)), speed: 1 };
          var s = segVideoSegment(video, seg, function (ctx, W, H) { drawCaption(ctx, ln.text, W, H); });
          var origStart = s.start;
          s.start = function (actx) { origStart(actx); speakText(ln.text, plan.voice, plan.rate, plan.pitch, true); };
          return s;
        });
        if (!segments.length) throw new Error('no lines');
        return recordTimeline({
          w: dims.w, h: dims.h, fps: plan.fps || 30, segments: segments,
          audio: audioGraph(video, plan.bg == null ? 0.12 : plan.bg, []),
          isCancelled: function () { return myJob.cancelled; },
          onProgress: function (f) { recap('onBuild')({ pct: Math.round(f * 100), text: 'Web render…' }); }
        }).then(function (r) {
          return storeOutput(r.blob, 'Zippy_Recap').then(function (o) {
            job = null;
            recap('onBuildDone')({ ok: true, sec: r.sec, mb: Math.round(o.mb * 10) / 10, name: o.name,
              codec: 'sw', pieces: lines.map(function () { return { src: 0, slow: 1, over: false, out: 0 }; }) });
          });
        });
      });
    }).catch(failBuild);
  }
  function renderJoin(names) {
    job = { kind: 'build', cancelled: false };
    var myJob = job;
    var paths = names.map(findByName).filter(Boolean);
    if (paths.length < 2) { failBuild(new Error('video')); return; }
    Promise.all(paths.map(idbGet)).then(function (blobs) {
      if (blobs.some(function (b) { return !b; })) throw new Error('video');
      var video = makeVideoEl();
      var segments = [], dims = { w: 1280, h: 720 };
      var chain = Promise.resolve();
      blobs.forEach(function (blob, i) {
        chain = chain.then(function () { return probeMedia(blob, 'video'); }).then(function (info) {
          if (i === 0) dims = outputDims(720, info.w, info.h);
          var url = URL.createObjectURL(blob);
          segments.push({
            dur: Math.max(0.1, info.dur || 1),
            setup: function () {
              video.src = url;
              return new Promise(function (res) {
                video.onloadedmetadata = function () { res(); };
                setTimeout(res, 2000);
              }).then(function () { return seekVideo(video, 0); });
            },
            start: function () { video.play().catch(function () {}); },
            end: function () { video.pause(); },
            draw: function (ctx, W, H) { drawCover(ctx, video, video.videoWidth, video.videoHeight, W, H, 1, 0.5, 0.5); }
          });
        });
      });
      return chain.then(function () {
        return recordTimeline({
          w: dims.w, h: dims.h, fps: 30, segments: segments,
          audio: audioGraph(video, 1, []),
          isCancelled: function () { return myJob.cancelled; },
          onProgress: function (f) { recap('onBuild')({ pct: Math.round(f * 100), text: 'ပေါင်းနေတယ်…' }); }
        });
      });
    }).then(function (r) {
      return storeOutput(r.blob, 'Zippy_Recap_Joined').then(function (o) {
        job = null;
        recap('onBuildDone')({ ok: true, sec: r.sec, mb: Math.round(o.mb * 10) / 10, name: o.name, codec: 'sw' });
      });
    }).catch(failBuild);
  }

  /* ---------- preview player overlay (previewLine / playPlan / openOutput) ---------- */
  var playerEl = null;
  function showPlayer(url, from, to, onDone) {
    closePlayer();
    var wrap = document.createElement('div');
    wrap.style.cssText = 'position:fixed;inset:0;background:#000e;z-index:99999;display:flex;' +
      'flex-direction:column;align-items:center;justify-content:center;gap:12px';
    var v = makeVideoEl();
    v.src = url; v.controls = true; v.autoplay = true;
    v.style.cssText = 'max-width:96vw;max-height:82vh;background:#000';
    var btn = document.createElement('button');
    btn.textContent = '✕ ပိတ်';
    btn.style.cssText = 'background:#e9b949;color:#1f1600;border:0;border-radius:999px;' +
      'padding:10px 26px;font:700 15px "Noto Sans Myanmar",system-ui,sans-serif';
    btn.onclick = function () { closePlayer(); if (onDone) onDone('close'); };
    wrap.appendChild(v); wrap.appendChild(btn);
    document.body.appendChild(wrap);
    playerEl = { wrap: wrap, video: v };
    v.addEventListener('loadedmetadata', function () {
      if (from) { try { v.currentTime = from; } catch (e) {} }
      v.play().catch(function () {});
    });
    if (to) {
      v.addEventListener('timeupdate', function () {
        if (v.currentTime >= to) { v.pause(); if (onDone) onDone('end'); }
      });
    }
    v.addEventListener('ended', function () { if (onDone) onDone('end'); });
    return v;
  }
  function closePlayer() {
    if (playerEl) { try { playerEl.video.pause(); } catch (e) {} playerEl.wrap.remove(); playerEl = null; }
  }
  function playPlanWeb(plan) {
    currentMovieBlob().then(function (blob) {
      if (!blob) { recap('onPlan')('error', 'video မရှိဘူး'); return; }
      var lines = plan.lines || [], i = 0, stopped = false;
      var v = showPlayer(URL.createObjectURL(blob), 0, 0, function () { stopped = true; recap('onPlan')('close', -1); });
      var voice = document.createElement('audio');
      function next() {
        if (stopped) return;
        if (i >= lines.length) { recap('onPlan')('end', -1); recap('onPlan')('close', -1); closePlayer(); return; }
        var ln = lines[i++];
        recap('onPlan')('line', ln.i);
        var segs = ln.segs && ln.segs.length ? ln.segs : [{ src: 0, out: ln.out || 2, speed: 1 }];
        if (ln.voice) blobUrl(ln.voice).then(function (u) { if (u) { voice.src = u; voice.play().catch(function () {}); } });
        var si = 0;
        (function segNext() {
          if (stopped) return;
          if (si >= segs.length) return next();
          var seg = segs[si++];
          v.playbackRate = seg.speed > 0 ? clamp(seg.speed, 0.0625, 16) : 1;
          seekVideo(v, seg.src || 0).then(function () {
            if (seg.speed > 0 && !seg.freeze) v.play().catch(function () {}); else v.pause();
            setTimeout(segNext, Math.max(100, (seg.out || 1) * 1000));
          });
        })();
      }
      v.addEventListener('loadedmetadata', function () { next(); }, { once: true });
    });
  }

  /* ---------- AI part / faces / motion (frame-diff approximations) ---------- */
  var aiJobState = { busy: false, i: 0, pct: 0, t0: 0 };
  function makeAiPartWeb(i, start, dur, speed) {
    aiJobState = { busy: true, i: i, pct: 0, t0: now() };
    var myJob = job = { kind: 'ai', cancelled: false };
    currentMovieBlob().then(function (blob) {
      if (!blob) throw new Error('video');
      var video = makeVideoEl();
      video.src = URL.createObjectURL(blob);
      return probeMedia(blob, 'video').then(function (info) {
        var dims = outputDims(360, info.w, info.h);
        var shots = [], still = [], lastFrame = null, lastShotAt = -10;
        var sample = document.createElement('canvas');
        sample.width = 64; sample.height = 36;
        var sctx = sample.getContext('2d', { willReadFrequently: true });
        var outDur = Math.max(0.5, dur / Math.max(0.25, speed || 2));
        var seg = {
          dur: outDur,
          setup: function () { video.playbackRate = clamp(speed || 2, 0.25, 16); return seekVideo(video, start); },
          start: function () { video.play().catch(function () {}); },
          end: function () { video.pause(); },
          draw: function (ctx, W, H, t01, el) {
            drawCover(ctx, video, video.videoWidth, video.videoHeight, W, H, 1, 0.5, 0.5);
            var t = start + el * (speed || 2);
            var tc = new Date(t * 1000).toISOString().substr(11, 8);
            ctx.font = '700 ' + Math.round(H * 0.07) + 'px monospace';
            ctx.fillStyle = '#ffeb00'; ctx.strokeStyle = '#000'; ctx.lineWidth = 4;
            ctx.textAlign = 'left'; ctx.textBaseline = 'top';
            ctx.strokeText(tc, 12, 10); ctx.fillText(tc, 12, 10);
            try {
              sctx.drawImage(video, 0, 0, 64, 36);
              var d = sctx.getImageData(0, 0, 64, 36).data;
              if (lastFrame) {
                var diff = 0;
                for (var k = 0; k < d.length; k += 16) diff += Math.abs(d[k] - lastFrame[k]);
                diff /= (d.length / 16);
                if (diff > 28 && t - lastShotAt > 1.2) { shots.push(+t.toFixed(1)); lastShotAt = t; }
                else if (diff < 2 && still.length < 40 && Math.random() < 0.02) still.push(+t.toFixed(1));
              }
              lastFrame = new Uint8ClampedArray(d);
            } catch (e) {}
          }
        };
        return recordTimeline({
          w: dims.w, h: dims.h, fps: 15, segments: [seg],
          audio: audioGraph(video, 0, []),
          isCancelled: function () { return myJob.cancelled; },
          onProgress: function (f) {
            aiJobState.pct = Math.round(f * 100);
            recap('onAiProgress')(i, aiJobState.pct);
          }
        }).then(function (r) {
          var path = 'web/ai/part_' + i + '_' + uid('ai') + (r.mime && r.mime.indexOf('mp4') >= 0 ? '.mp4' : '.webm');
          return storeFile(path, r.blob, { name: baseName(path), kind: 'ai', sec: r.sec }).then(function () {
            aiJobState.busy = false; job = null;
            aiParts[i] = path;
            recap('onAiDone')(i, true, { mb: Math.round(r.blob.size / 10485.76) / 100, timecode: true, shots: shots, still: still });
          });
        });
      });
    }).catch(function (err) {
      aiJobState.busy = false; job = null;
      recap('onAiDone')(i, false, { error: err && err.message === 'video' ? 'video' : 'error' });
    });
  }
  var aiParts = {};
  function findMotionWeb(i, start, dur) {
    currentMovieBlob().then(function (blob) {
      if (!blob) { recap('onMotion')(i, false, []); return; }
      var video = makeVideoEl();
      video.src = URL.createObjectURL(blob);
      var sample = document.createElement('canvas');
      sample.width = 48; sample.height = 27;
      var sctx = sample.getContext('2d', { willReadFrequently: true });
      var rows = [], prev = null, steps = Math.min(60, Math.max(6, Math.floor(dur)));
      var chain = Promise.resolve();
      for (var s = 0; s <= steps; s++) {
        (function (s) {
          chain = chain.then(function () {
            var t = start + (dur * s / steps);
            return seekVideo(video, t).then(function () {
              try {
                sctx.drawImage(video, 0, 0, 48, 27);
                var d = sctx.getImageData(0, 0, 48, 27).data;
                if (prev) {
                  var minX = 48, minY = 27, maxX = -1, maxY = -1;
                  for (var y = 0; y < 27; y++) for (var x = 0; x < 48; x++) {
                    var k = (y * 48 + x) * 4;
                    if (Math.abs(d[k] - prev[k]) + Math.abs(d[k + 1] - prev[k + 1]) > 60) {
                      if (x < minX) minX = x; if (x > maxX) maxX = x;
                      if (y < minY) minY = y; if (y > maxY) maxY = y;
                    }
                  }
                  if (maxX >= 0) rows.push([+t.toFixed(1), +(minX / 48).toFixed(2), +(minY / 27).toFixed(2), +(maxX / 48).toFixed(2), +(maxY / 27).toFixed(2)]);
                  else rows.push([+t.toFixed(1), -1, -1, -1, -1]);
                }
                prev = new Uint8ClampedArray(d);
              } catch (e) {}
            });
          });
        })(s);
      }
      return chain.then(function () { recap('onMotion')(i, true, rows); });
    }).catch(function () { recap('onMotion')(i, false, []); });
  }
  function findFacesWeb(reqJson) {
    var req = parseJson(reqJson, []);
    if (!Array.isArray(req) || !req.length) return false;
    currentMovieBlob().then(function (blob) {
      var out = [];
      if (!blob || typeof window.FaceDetector === 'undefined') {
        req.forEach(function (r) { out.push({ k: String(r.k), none: true }); });
        recap('onFaces')(out);
        return;
      }
      var video = makeVideoEl();
      video.src = URL.createObjectURL(blob);
      var detector = new window.FaceDetector({ fastMode: true });
      var chain = Promise.resolve();
      req.forEach(function (r, idx) {
        chain = chain.then(function () {
          return seekVideo(video, +r.t || 0).then(function () {
            return detector.detect(video).then(function (faces) {
              if (faces && faces.length && video.videoWidth) {
                var b = faces[0].boundingBox;
                out.push({ k: String(r.k),
                  x: clamp((b.x + b.width / 2) / video.videoWidth, 0, 1),
                  y: clamp((b.y + b.height / 2) / video.videoHeight, 0, 1) });
              } else out.push({ k: String(r.k), none: true });
              recap('onFaceProgress')(idx + 1, req.length);
            }).catch(function () { out.push({ k: String(r.k), none: true }); });
          });
        });
      });
      return chain.then(function () { recap('onFaces')(out); });
    });
    return true;
  }

  /* ---------- TTS (speechSynthesis preview; timed tracks for lines) ---------- */
  function synthVoices() {
    try { return window.speechSynthesis ? speechSynthesis.getVoices() : []; } catch (e) { return []; }
  }
  function pickSynthVoice(id) {
    var vs = synthVoices();
    if (!vs.length) return null;
    var lang = /^my/i.test(id || '') ? 'my' : (/^([a-z]{2})-/i.exec(id || '') || [])[1];
    if (/thiha/i.test(id || '')) {
      var male = vs.filter(function (v) { return v.lang && v.lang.indexOf(lang || 'my') === 0; });
      if (male.length > 1) return male[1];
    }
    return vs.filter(function (v) { return lang && v.lang && v.lang.toLowerCase().indexOf(lang) === 0; })[0] ||
      vs.filter(function (v) { return /^en/i.test(v.lang || ''); })[0] || vs[0];
  }
  function speakText(text, voiceId, rate, pitch, quiet) {
    if (!window.speechSynthesis || !text) return false;
    try {
      if (!quiet) speechSynthesis.cancel();
      var u = new SpeechSynthesisUtterance(String(text));
      var v = pickSynthVoice(voiceId);
      if (v) { u.voice = v; u.lang = v.lang; }
      else if (/^my/i.test(voiceId || '')) u.lang = 'my-MM';
      u.rate = clamp(1 + (+rate || 0) / 100, 0.5, 2);
      u.pitch = clamp(1 + (+pitch || 0) / 50, 0, 2);
      speechSynthesis.speak(u);
      return true;
    } catch (e) { return false; }
  }
  function estSeconds(text, rate) {
    if (window.RecapCore && RecapCore.narrSeconds) {
      try { return Math.max(0.6, RecapCore.narrSeconds(text, rate || 0)); } catch (e) {}
    }
    return Math.max(0.6, String(text || '').length / 14);
  }
  var voicesJob = null;
  function prepVoicesWeb(json) {
    var req = parseJson(json, {});
    var items = req.items || [];
    voicesJob = { stopped: false };
    var myJob = voicesJob;
    toast('🎙 Web TTS: အသံကို render လုပ်ချိန် ကြားရမယ် · file ထဲ ပါချင်ရင် Studio မှာ ကိုယ်တိုင် သွင်းပါ');
    var chain = Promise.resolve();
    items.forEach(function (it, idx) {
      chain = chain.then(function () {
        if (myJob.stopped) return;
        recap('onVoiceStep')(it.id, idx + 1, items.length, 1, 0, 'run', 0);
        var sec = estSeconds(it.text, req.rate);
        return silentWav(sec + 0.35).then(function (blob) {
          var path = 'web/voice/tts-' + uid('v') + '.wav';
          return storeFile(path, blob, { name: baseName(path), kind: 'voice', sec: sec }).then(function () {
            recap('onVoiceStep')(it.id, idx + 1, items.length, 1, Math.round(sec * 6000), 'run', 0);
            recap('onVoice')(it.id, true, Math.round(sec * 100) / 100, path);
          });
        }).catch(function (e) {
          recap('onVoice')(it.id, false, 0, 'io:' + String((e && e.message) || e));
        });
      });
    });
    chain.then(function () {
      var stopped = myJob.stopped;
      voicesJob = null;
      recap('onVoicesDone')(stopped);
    });
  }

  /* ---------- Voice-over studio (mic recording) ---------- */
  var vos = { stream: null, rec: null, chunks: [], path: '', startedAt: 0, pausedAt: 0, pauseTotal: 0, paused: false, blobReady: null };
  function vosPosition() {
    if (!vos.rec) return 0;
    var end = vos.paused ? vos.pausedAt : performance.now();
    return Math.max(0, (end - vos.startedAt - vos.pauseTotal) / 1000);
  }
  function vosStartWeb() {
    if (vos.rec && vos.rec.state !== 'inactive') return vos.path;
    if (!vos.stream) {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setTimeout(function () { recap('onVoPerm')(false); }, 0);
        return '';
      }
      navigator.mediaDevices.getUserMedia({ audio: true }).then(function (stream) {
        vos.stream = stream;
        recap('onVoPerm')(true);
      }).catch(function () { recap('onVoPerm')(false); });
      return '';
    }
    vos.chunks = [];
    vos.path = 'web/voice/take-' + uid('take') + '.webm';
    vos.rec = new MediaRecorder(vos.stream);
    vos.rec.ondataavailable = function (e) { if (e.data && e.data.size) vos.chunks.push(e.data); };
    vos.blobReady = new Promise(function (resolve) {
      vos.rec.onstop = function () {
        var blob = new Blob(vos.chunks, { type: vos.rec.mimeType || 'audio/webm' });
        storeFile(vos.path, blob, { name: baseName(vos.path), kind: 'voice' }).then(function () { resolve(blob); });
      };
    });
    vos.startedAt = performance.now(); vos.pauseTotal = 0; vos.paused = false;
    vos.rec.start(500);
    return vos.path;
  }
  function vosStopWeb() {
    var pos = vosPosition();
    if (vos.rec && vos.rec.state !== 'inactive') vos.rec.stop();
    vos.rec = null;
    return Math.round(pos * 100) / 100;
  }
  function vosBlob(path) {
    if (path === vos.path && vos.blobReady) return vos.blobReady;
    return idbGet(path);
  }
  function vosBuildWeb(json) {
    var req = parseJson(json, {});
    var items = req.items || [], results = [];
    var chain = Promise.resolve();
    items.forEach(function (it, idx) {
      chain = chain.then(function () {
        recap('onVosProgress')(idx + 1, items.length);
        return vosBlob(it.file).then(function (blob) {
          if (!blob) throw new Error('nofile');
          var len = Math.max(0.05, (+it.b || 0) - (+it.a || 0));
          var tempo = 1;
          if (it.fit && len > it.fit) tempo = clamp(len / it.fit, 1, it.max || 1.1);
          return sliceAudio(blob, +it.a || 0, +it.b || len, tempo).then(function (buf) {
            var wav = bufferToWav(buf);
            var path = 'web/voice/line-' + uid('ln') + '.wav';
            return storeFile(path, wav, { name: baseName(path), kind: 'voice', sec: buf.duration }).then(function () {
              results.push({ id: it.id, ok: true, path: path,
                sec: Math.round(buf.duration * 100) / 100, tempo: tempo,
                pauses: silencePauses(buf) });
            });
          });
        }).catch(function () {
          results.push({ id: it.id, ok: false, path: '', sec: 0, tempo: 1, pauses: [] });
        });
      });
    });
    chain.then(function () { recap('onVosBuilt')(results); });
  }

  /* ---------- video editor export ---------- */
  function veExportWeb(spec) {
    if (job) return 'busy';
    job = { kind: 've', cancelled: false };
    var myJob = job;
    var clips = spec.clips || [], overlays = spec.overlays || [], audios = spec.audios || [];
    var clipMedia = [], overlayMedia = [], audioEls = [];
    var loads = [];
    function loadMedia(src, kind) {
      return blobUrl(src).then(function (u) {
        var url = u || (/^data:|^blob:|^https?:/.test(src) ? src : './file?p=' + encodeURIComponent(src));
        if (kind === 'image') return loadImage(url).then(function (img) { return { img: img }; });
        var v = makeVideoEl(); v.src = url;
        return new Promise(function (res) {
          v.onloadedmetadata = function () { res({ video: v }); };
          setTimeout(function () { res({ video: v }); }, 2500);
        });
      });
    }
    clips.forEach(function (c, i) { loads.push(loadMedia(c.src, c.kind).then(function (m) { clipMedia[i] = m; })); });
    overlays.forEach(function (o, i) {
      if (o.kind === 'text') loads.push(loadImage(o.png).then(function (img) { overlayMedia[i] = { img: img }; }));
      else loads.push(loadMedia(o.src, o.kind).then(function (m) { overlayMedia[i] = m; }));
    });
    audios.forEach(function (a, i) {
      loads.push(blobUrl(a.src).then(function (u) {
        if (u) { var el = document.createElement('audio'); el.src = u; el.loop = !!a.loop; audioEls[i] = el; }
      }));
    });
    var captionImgs = {};
    clips.forEach(function (c, i) {
      if (c.text) loads.push(loadImage(c.text).then(function (img) { captionImgs[i] = img; }));
    });
    Promise.all(loads).then(function () {
      var W = spec.w || 720, H = spec.h || 1280;
      var extras = [];
      clips.forEach(function (c, i) {
        if (clipMedia[i] && clipMedia[i].video) extras.push({ el: clipMedia[i].video, gain: c.vol == null ? 1 : c.vol });
      });
      overlays.forEach(function (o, i) {
        if (overlayMedia[i] && overlayMedia[i].video) extras.push({ el: overlayMedia[i].video, gain: o.vol || 0 });
      });
      audios.forEach(function (a, i) { if (audioEls[i]) extras.push({ el: audioEls[i], gain: a.vol == null ? 1 : a.vol }); });
      var tCursor = 0, clipStart = [];
      clips.forEach(function (c) { clipStart.push(tCursor); tCursor += c.len || 0; });
      var segments = clips.map(function (c, i) {
        var m = clipMedia[i] || {};
        var segStart = clipStart[i];
        return {
          dur: Math.max(0.1, c.len || 1),
          setup: function () {
            var ps = [];
            if (m.video) { m.video.playbackRate = clamp(c.speed || 1, 0.0625, 16); ps.push(seekVideo(m.video, c.ss || 0)); }
            overlays.forEach(function (o, oi) {
              var om = overlayMedia[oi];
              if (om && om.video && Math.abs((o.start || 0) - segStart) < (c.len || 0)) {
                om.video.playbackRate = clamp(o.speed || 1, 0.0625, 16);
                ps.push(seekVideo(om.video, o.ss || 0));
              }
            });
            audios.forEach(function (a, ai) {
              if (audioEls[ai] && Math.abs((a.start || 0) - segStart) < (c.len || 0)) {
                try { audioEls[ai].currentTime = a.ss || 0; } catch (e) {}
              }
            });
            return Promise.all(ps);
          },
          start: function () {
            if (m.video) m.video.play().catch(function () {});
            overlays.forEach(function (o, oi) {
              var om = overlayMedia[oi];
              if (om && om.video && (o.start || 0) >= segStart && (o.start || 0) < segStart + (c.len || 0)) {
                om.video.play().catch(function () {});
              }
            });
            audios.forEach(function (a, ai) {
              if (audioEls[ai] && (a.start || 0) >= segStart && (a.start || 0) < segStart + (c.len || 0)) {
                audioEls[ai].play().catch(function () {});
              }
            });
          },
          end: function () {
            if (m.video) m.video.pause();
            overlays.forEach(function (o, oi) { var om = overlayMedia[oi]; if (om && om.video) om.video.pause(); });
          },
          draw: function (ctx, w, h, t01, el) {
            ctx.filter = filterCss(c);
            if (m.video) drawCover(ctx, m.video, m.video.videoWidth, m.video.videoHeight, w, h, 1, 0.5, 0.5);
            else if (m.img) drawCover(ctx, m.img, m.img.naturalWidth, m.img.naturalHeight, w, h, 1, 0.5, 0.5);
            else { ctx.fillStyle = '#000'; ctx.fillRect(0, 0, w, h); }
            ctx.filter = 'none';
            var nowT = segStart + el;
            overlays.forEach(function (o, oi) {
              if (nowT < (o.start || 0) || nowT > (o.start || 0) + (o.len || 0)) return;
              var om = overlayMedia[oi]; if (!om) return;
              ctx.globalAlpha = o.op == null ? 1 : o.op;
              if (o.kind === 'text') { if (om.img) ctx.drawImage(om.img, 0, 0, w, h); }
              else {
                var media = om.video || om.img;
                var mw = om.video ? om.video.videoWidth : (om.img && om.img.naturalWidth);
                var mh = om.video ? om.video.videoHeight : (om.img && om.img.naturalHeight);
                if (media && mw && mh) {
                  var ow = w * (o.s || 0.5), oh = ow * mh / mw;
                  ctx.drawImage(media, w * (o.x == null ? 0.5 : o.x) - ow / 2,
                    h * (o.y == null ? 0.5 : o.y) - oh / 2, ow, oh);
                }
              }
              ctx.globalAlpha = 1;
            });
            if (captionImgs[i]) ctx.drawImage(captionImgs[i], 0, 0, w, h);
          }
        };
      });
      if (!segments.length) throw new Error('no clips');
      return recordTimeline({
        w: W, h: H, fps: spec.fps || 30, segments: segments,
        audio: audioGraph(null, 0, extras),
        isCancelled: function () { return myJob.cancelled; },
        onProgress: function (f) { cb('ZippyVE', 'onProgress')({ pct: Math.round(f * 100), text: 'Web export…' }); }
      });
    }).then(function (r) {
      return storeOutput(r.blob, 'Zippy_Edit').then(function (o) {
        job = null;
        cb('ZippyVE', 'onDone')({ ok: true, sec: r.sec, mb: Math.round(o.mb * 10) / 10, name: o.name });
      });
    }).catch(function (err) {
      job = null;
      cb('ZippyVE', 'onDone')({ ok: false, error: err && err.cancelled ? 'cancelled' : String((err && err.message) || err) });
    });
    return 'ok';
  }
  function filterCss(c) {
    var adj = c.adj || {};
    var b = 1 + (adj.b || 0), con = adj.c == null ? 1 : adj.c, s = adj.s == null ? 1 : adj.s;
    var base = 'brightness(' + b + ') contrast(' + con + ') saturate(' + s + ')';
    switch (c.filter) {
      case 'vivid': return base + ' saturate(1.5) contrast(1.1)';
      case 'warm': return base + ' sepia(0.35) saturate(1.2)';
      case 'cool': return base + ' hue-rotate(15deg) saturate(1.1)';
      case 'bw': return base + ' grayscale(1)';
      case 'vintage': return base + ' sepia(0.55) contrast(0.9)';
      case 'matte': return base + ' contrast(0.85) brightness(1.05)';
      case 'drama': return base + ' contrast(1.35) saturate(0.8)';
      default: return base;
    }
  }

  /* ---------- dhamma render (audio + looping clips + spectrum) ---------- */
  function dhammaRenderWeb(plan) {
    job = { kind: 'dhamma', cancelled: false };
    var myJob = job;
    var W = plan.w || 1280, H = plan.h || 720;
    var a = plan.a || 0, b = plan.b || 0;
    var loads = [blobUrl(plan.audio), loadImage(plan.title || '')];
    var clipMedia = [];
    (plan.clips || []).forEach(function (c, i) {
      if (c.img) loads.push(loadImage(c.path).then(function (img) { clipMedia[i] = { img: img, sec: c.sec || 8 }; }));
      else loads.push(blobUrl(c.path).then(function (u) {
        var v = makeVideoEl(); v.src = u || ''; v.loop = true; v.muted = true;
        clipMedia[i] = { video: v, sec: c.sec || 8 };
      }));
    });
    var overlayImgs = (plan.overlayKeys || []).map(function () { return null; });
    (plan.overlayKeys || []).forEach(function (k, i) {
      loads.push(loadImage(k + '.webp').then(function (img) { overlayImgs[i] = img; }));
    });
    var stickerImgs = (plan.stickers || []).map(function () { return null; });
    (plan.stickers || []).forEach(function (s, i) {
      loads.push(loadImage('st_' + s.key + '.webp').then(function (img) { stickerImgs[i] = img; }));
    });
    var musicEl = null;
    if (plan.music && plan.music.path) {
      loads.push(blobUrl(plan.music.path).then(function (u) {
        if (u) { musicEl = document.createElement('audio'); musicEl.src = u; musicEl.loop = true; }
      }));
    }
    Promise.all(loads).then(function (res) {
      var audioUrl = res[0], titleImg = res[1];
      if (!audioUrl) throw new Error('audio မရှိဘူး');
      var talk = document.createElement('audio');
      talk.src = audioUrl;
      return probeMedia(index[plan.audio] ? new Blob([]) : new Blob([]), 'audio').then(function () { return null; }).then(function () {
        return new Promise(function (resolve) {
          talk.onloadedmetadata = function () { resolve(talk.duration || 0); };
          setTimeout(function () { resolve(talk.duration || 0); }, 3000);
        });
      }).then(function (talkDur) {
        var total = b > a ? b - a : Math.max(1, (talkDur || 60) - a);
        var analyser = null, freq = null;
        var extras = [{ el: talk, gain: 1 }];
        if (musicEl) extras.push({ el: musicEl, gain: plan.music.vol == null ? 0.15 : plan.music.vol });
        var color = plan.color || [1, 0.83, 0.42];
        var rgb = 'rgb(' + Math.round(color[0] * 255) + ',' + Math.round(color[1] * 255) + ',' + Math.round(color[2] * 255) + ')';
        var seg = {
          dur: total,
          setup: function () {
            try { talk.currentTime = a; } catch (e) {}
            clipMedia.forEach(function (m) { if (m && m.video) { m.video.currentTime = 0; } });
            return Promise.resolve();
          },
          start: function (actx) {
            talk.play().catch(function () {});
            if (musicEl) musicEl.play().catch(function () {});
            clipMedia.forEach(function (m) { if (m && m.video) m.video.play().catch(function () {}); });
          },
          end: function () {
            talk.pause(); if (musicEl) musicEl.pause();
            clipMedia.forEach(function (m) { if (m && m.video) m.video.pause(); });
          },
          draw: function (ctx, w, h, t01, el) {
            var m = clipMedia.length ? clipMedia[Math.floor(el / 8) % clipMedia.length] : null;
            if (m && m.video && m.video.videoWidth) drawCover(ctx, m.video, m.video.videoWidth, m.video.videoHeight, w, h, 1, 0.5, 0.5);
            else if (m && m.img) drawCover(ctx, m.img, m.img.naturalWidth, m.img.naturalHeight, w, h, 1, 0.5, 0.5);
            else { ctx.fillStyle = '#14100a'; ctx.fillRect(0, 0, w, h); }
            overlayImgs.forEach(function (img, i) {
              if (!img) return;
              ctx.globalAlpha = clamp(((plan.levels || [])[i] || 1) * 0.6, 0, 1);
              ctx.drawImage(img, 0, 0, w, h);
              ctx.globalAlpha = 1;
            });
            if (plan.spectrum && plan.spectrum !== 'none' && analyser) {
              analyser.getByteFrequencyData(freq);
              var bars = 48, bw = w / bars;
              ctx.fillStyle = rgb;
              for (var i = 0; i < bars; i++) {
                var v = freq[Math.floor(i * freq.length / bars / 2)] / 255;
                var bh = Math.max(2, v * h * 0.28);
                ctx.fillRect(i * bw + 1, h - bh - h * 0.06, bw - 2, bh);
              }
            }
            (plan.stickers || []).forEach(function (s, i) {
              var img = stickerImgs[i]; if (!img) return;
              var sw = w * (s.s || 0.25), sh = sw * img.naturalHeight / Math.max(1, img.naturalWidth);
              ctx.globalAlpha = clamp(s.lv == null ? 1 : s.lv, 0, 1);
              ctx.drawImage(img, w * (s.cx == null ? 0.5 : s.cx) - sw / 2, h * (s.cy == null ? 0.5 : s.cy) - sh / 2, sw, sh);
              ctx.globalAlpha = 1;
            });
            if (titleImg) ctx.drawImage(titleImg, 0, 0, w, h);
          }
        };
        return recordTimeline({
          w: W, h: H, fps: plan.fps || 24, segments: [seg],
          audio: function (ctx, dest) {
            var g = audioGraph(null, 0, extras)(ctx, dest);
            try {
              analyser = ctx.createAnalyser();
              analyser.fftSize = 256;
              freq = new Uint8Array(analyser.frequencyBinCount);
              // tap the talk element through a second source is not allowed;
              // connect analyser to destination input via gain node chain:
              if (extras[0].gainNode) extras[0].gainNode.connect(analyser);
            } catch (e) { analyser = null; }
            return g;
          },
          isCancelled: function () { return myJob.cancelled; },
          onProgress: function (f) { recap('onDhamma')({ pct: Math.round(f * 100), text: 'Web render…' }); }
        });
      });
    }).then(function (r) {
      return storeOutput(r.blob, 'Zippy_Dhamma').then(function (o) {
        job = null;
        recap('onDhammaDone')({ ok: true, pid: plan.pid || '', path: o.path, sec: r.sec, mb: Math.round(o.mb * 10) / 10 });
      });
    }).catch(function (err) {
      job = null;
      recap('onDhammaDone')({ ok: false, pid: plan.pid || '',
        error: err && err.cancelled ? 'cancelled' : String((err && err.message) || err) });
    });
  }

  /* ---------- overlay images (sync path return, async store) ---------- */
  var overlayData = {};
  function saveOverlayImageWeb(name, dataUrl) {
    var path = 'web/overlay/' + String(name || uid('ov')).replace(/[^\w.\-]+/g, '_') + '.png';
    overlayData[path] = dataUrl;
    fetch(dataUrl).then(function (r) { return r.blob(); }).then(function (blob) {
      return storeFile(path, blob, { name: baseName(path), kind: 'overlay' });
    }).catch(function () {});
    return path;
  }

  /* ---------- downloads / gallery helpers ---------- */
  function downloadsList() {
    return Object.keys(index)
      .filter(function (p) { return index[p].kind === 'download' || index[p].kind === 'output'; })
      .sort(function (x, y) { return index[y].t - index[x].t; })
      .map(function (p) {
        var m = index[p];
        return { id: p, kind: 'file', state: 'done', name: m.name, pct: 100,
          got: m.size, total: m.size, speed: 0, stage: '', err: '', t: m.t,
          url: '', mime: m.type || '', uri: p, path: p, pid: '', used: false, sec: m.sec || 0 };
      });
  }
  function pushDownloads() { recap('onDownloads')(downloadsList()); }

  var clipboardCache = '';
  function refreshClipboard() {
    if (navigator.clipboard && navigator.clipboard.readText) {
      navigator.clipboard.readText().then(function (t) { clipboardCache = t || ''; }).catch(function () {});
    }
  }
  document.addEventListener('pointerdown', refreshClipboard, { passive: true });

  /* ---------- the bridge ---------- */
  var N = {
    /* state */
    loadState: function () {
      try { return localStorage.getItem(LS_STATE) || undefined; } catch (e) { return undefined; }
    },
    saveState: function (json) { try { localStorage.setItem(LS_STATE, json); } catch (e) {} },
    mediaBase: function () { return '.'; },
    appVersion: function () { return 'web-1.0'; },
    reportError: function (kind, msg) { console.warn('[Zippy]', kind, msg); },
    takeOpen: function () { return ''; },
    isBuilding: function () { return !!(job && job.kind === 'build'); },
    aiState: function () { return JSON.stringify(aiJobState); },
    dhammaState: function () {
      return JSON.stringify(job && job.kind === 'dhamma' ? { busy: true, pid: '', pct: 0, text: '' } : {});
    },
    batteryFree: function () { return true; },
    askBattery: function () { toast('🔋 Web version မှာ battery setting မလိုပါ'); },
    deviceInfo: function () {
      var cores = navigator.hardwareConcurrency || 4;
      return JSON.stringify({
        tier: cores >= 8 ? 'high' : cores >= 4 ? 'medium' : 'low',
        model: 'Web browser', soc: '', ramGb: navigator.deviceMemory || 0,
        cores: cores, ghz: 0, hw: true, hw1080: true, sdk: 0,
        score: clamp(Math.round(cores / 1.5), 1, 8)
      });
    },
    deviceBench: function () {
      setTimeout(function () {
        recap('onBench')({ ok: true, fps: 60, x: 1, codec: 'sw', sec: 1 });
      }, 300);
    },
    cacheInfo: function () {
      var sums = { pieces: 0, ai: 0, voice: 0, out: 0 };
      Object.keys(index).forEach(function (p) {
        var m = index[p];
        if (m.kind === 'output') sums.out += m.size;
        else if (m.kind === 'ai') sums.ai += m.size;
        else if (m.kind === 'voice') sums.voice += m.size;
        else sums.pieces += m.size;
      });
      return JSON.stringify(sums);
    },
    clearCache: function () {
      Object.keys(index).forEach(function (p) {
        if (index[p].kind !== 'output') deleteFile(p);
      });
      toast('🧹 Cache ရှင်းပြီး');
    },
    clearAi: function () {
      Object.keys(index).forEach(function (p) { if (index[p].kind === 'ai') deleteFile(p); });
    },

    /* clipboard / external */
    copyText: function (t) {
      clipboardCache = String(t || '');
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(clipboardCache).catch(function () {});
      }
      toast('📋 ကူးပြီး');
    },
    pasteText: function () {
      refreshClipboard();
      if (!clipboardCache) toast('📋 Clipboard ဖတ်ဖို့ ခွင့်ပြုပြီး နောက်တစ်ခါ နှိပ်ပါ');
      return clipboardCache;
    },
    openUrl: function (url) { if (url) window.open(url, '_blank'); return true; },
    openWeb: function (url) { if (url) window.open(url, '_blank'); return true; },
    openGemini: function () { window.open('https://gemini.google.com/', '_blank'); return true; },
    openDhammaSite: function (url) { if (url) window.open(url, '_blank'); return true; },

    /* license: no backend on web — report unconfigured so login is skipped */
    licenseState: function () { return JSON.stringify({ configured: false }); },
    licenseCheck: function () {
      setTimeout(function () {
        recap('onLicense')({ ok: false, code: 'NET', msg: 'Web version မှာ key မလိုပါ' });
      }, 50);
    },
    licenseApi: function (action) {
      setTimeout(function () {
        recap('onLicenseApi')(action, action === 'status'
          ? { ok: true, orders: [] }
          : { ok: false, msg: 'Web version မှာ Plan ဝယ်လို့ မရသေးပါ' });
      }, 50);
    },
    licenseLogout: function () {},

    /* source video */
    pickVideo: function () {
      pickFiles('video/*', false).then(function (files) {
        if (!files.length) return;
        storePicked(files[0], 'video').then(function (info) {
          var v = { uri: info.path, key: info.key, name: info.name, dur: info.dur,
                    w: info.w, h: info.h, size: info.size, audio: info.audio };
          setCurrentMovie(info.path, v);
          recap('onVideo')(v);
        });
      });
    },
    useVideo: function (uri, json) {
      var v = parseJson(json, {});
      var path = index[uri] ? uri : findByName(baseName(uri || ''));
      if (!path && v && v.key) {
        for (var p in index) if (index[p].key === v.key) { path = p; break; }
      }
      if (!path) return false;
      setCurrentMovie(path, v);
      return true;
    },
    videoInfo: function () {
      return currentMovie && currentMovie.info ? JSON.stringify(currentMovie.info) : 'null';
    },
    previewLine: function (from, to) {
      currentMovieBlob().then(function (blob) {
        if (!blob) { toast('⚠ Video အရင် ရွေးပါ'); return; }
        showPlayer(URL.createObjectURL(blob), +from || 0, +to || 0, null);
      });
    },

    /* render */
    build: function (json) { renderLegacyBuild(parseJson(json, {})); },
    buildPlan: function (json) { renderBuildPlan(parseJson(json, {})); },
    playPlan: function (json) { playPlanWeb(parseJson(json, {})); },
    joinParts: function (json) {
      var req = parseJson(json, {});
      renderJoin(req.names || []);
    },
    cancelBuild: function () {
      if (job && job.kind === 'build') job.cancelled = true;
      else setTimeout(function () { recap('onBuildDone')({ ok: false, error: 'cancelled' }); }, 50);
    },
    makeAiPart: function (i, start, dur, speed) { makeAiPartWeb(i, +start || 0, +dur || 0, +speed || 2); },
    saveAiPart: function (i, start, dur, speed, prompt) {
      if (prompt) N.copyText(prompt);
      var path = aiParts[i];
      if (!path || !index[path]) {
        setTimeout(function () { recap('onAiSaved')(i, false, 'nofile'); }, 50);
        return;
      }
      downloadPath(path).then(function (ok) {
        recap('onAiSaved')(i, ok, ok ? 'Downloads/' + baseName(path) : 'error');
      });
    },
    findFaces: function (json) { return findFacesWeb(json); },
    findMotion: function (i, start, dur) { findMotionWeb(i, +start || 0, +dur || 0); },

    /* outputs */
    useOutput: function (name) {
      var path = findByName(name || '');
      if (!path) return false;
      currentOutput = index[path].name;
      return true;
    },
    openOutput: function () {
      var path = findByName(currentOutput);
      if (!path) { toast('⚠ Output မရှိသေးဘူး'); return; }
      blobUrl(path).then(function (u) { if (u) showPlayer(u, 0, 0, null); });
    },
    saveOutput: function () {
      var path = findByName(currentOutput);
      if (!path) { recap('onSaved')(false, 'nofile'); return; }
      downloadPath(path).then(function (ok) {
        recap('onSaved')(ok, ok ? 'Downloads' : 'error');
      });
    },
    shareOutput: function () {
      var path = findByName(currentOutput);
      if (!path) { toast('⚠ Output မရှိသေးဘူး'); return; }
      idbGet(path).then(function (blob) {
        if (!blob) return;
        var file = new File([blob], index[path].name, { type: blob.type });
        if (navigator.canShare && navigator.canShare({ files: [file] })) {
          navigator.share({ files: [file], title: index[path].name }).catch(function () {});
        } else {
          downloadBlob(blob, index[path].name);
          toast('📤 Share မရလို့ Download လုပ်ပေးထားတယ်');
        }
      });
    },
    deleteOutput: function (name) {
      var path = findByName(name || '');
      if (path) deleteFile(path);
    },
    outInfo: function (name) {
      var path = findByName(name || '');
      return path ? JSON.stringify({ path: path }) : 'null';
    },

    /* voices / TTS */
    voices: function () {
      var list = [
        { id: 'my-MM-NilarNeural', mm: 'နီလာ', en: 'Nilar', female: true, myanmar: true, lang: 'my' },
        { id: 'my-MM-ThihaNeural', mm: 'သီဟ', en: 'Thiha', female: false, myanmar: true, lang: 'my' }
      ];
      synthVoices().forEach(function (v) {
        var lang = (v.lang || '').slice(0, 2).toLowerCase();
        if (lang === 'my') return;
        list.push({ id: v.name, mm: v.name, en: v.name, female: /female|zira|samantha/i.test(v.name),
          myanmar: false, lang: lang || 'multi' });
      });
      return JSON.stringify(list);
    },
    previewVoice: function (id, rate, sample) { N.previewVoiceTone(id, rate, 0, sample); },
    previewVoiceTone: function (id, rate, pitch, sample) {
      if (!window.speechSynthesis) { recap('onPreview')(false, 'error'); return; }
      speechSynthesis.cancel();
      var ok = speakText(sample, id, rate, pitch, false);
      if (!ok) { recap('onPreview')(false, 'error'); return; }
      recap('onPreview')(true, 'play');
      var check = setInterval(function () {
        if (!speechSynthesis.speaking && !speechSynthesis.pending) {
          clearInterval(check);
          recap('onPreview')(true, 'end');
        }
      }, 300);
      setTimeout(function () { clearInterval(check); }, 60000);
    },
    stopPreview: function () { if (window.speechSynthesis) speechSynthesis.cancel(); },
    prepVoices: function (json) { prepVoicesWeb(json); },
    stopVoices: function () {
      if (voicesJob) voicesJob.stopped = true;
      if (window.speechSynthesis) speechSynthesis.cancel();
    },
    analyzeVoices: function (json) {
      var paths = parseJson(json, []);
      (Array.isArray(paths) ? paths : []).forEach(function (path) {
        idbGet(path).then(function (blob) {
          if (!blob) { recap('onPauses')(path, []); return; }
          decodeAudio(blob).then(function (ab) {
            recap('onPauses')(path, silencePauses(ab));
          }).catch(function () { recap('onPauses')(path, []); });
        });
      });
    },
    voExport: function (json) {
      var req = parseJson(json, {});
      var files = req.files || [], gap = req.gap == null ? 0.35 : req.gap;
      Promise.all(files.map(idbGet)).then(function (blobs) {
        var present = blobs.filter(Boolean);
        if (!present.length) throw new Error('nofile');
        return Promise.all(present.map(decodeAudio)).then(function (buffers) {
          var sr = buffers[0].sampleRate;
          var total = buffers.reduce(function (s, b) { return s + b.duration; }, 0) +
            gap * Math.max(0, buffers.length - 1);
          var ctx = new OfflineAudioContext(1, Math.ceil(total * sr), sr);
          var t = 0;
          buffers.forEach(function (b) {
            var src = ctx.createBufferSource();
            src.buffer = b; src.connect(ctx.destination);
            src.start(t); t += b.duration + gap;
          });
          return ctx.startRendering();
        });
      }).then(function (buf) {
        downloadBlob(bufferToWav(buf), (req.name || 'voice') + '.wav');
        recap('onVoSaved')(true, 'Downloads/' + (req.name || 'voice') + '.wav');
      }).catch(function () { recap('onVoSaved')(false, 'error'); });
    },

    /* pickers */
    pickMusic: function () {
      pickFiles('audio/*', false).then(function (files) {
        if (!files.length) { recap('onMusic')(null); return; }
        storePicked(files[0], 'audio').then(function (info) {
          recap('onMusic')({ path: info.path, name: info.name, dur: info.dur });
        });
      });
    },
    pickVoiceFile: function () {
      pickFiles('audio/*', false).then(function (files) {
        if (!files.length) { recap('onVoiceFile')(null); return; }
        storePicked(files[0], 'audio').then(function (info) {
          idbGet(info.path).then(function (blob) {
            return decodeAudio(blob).then(function (ab) {
              recap('onVoiceFile')({ path: info.path, name: info.name,
                sec: Math.round(ab.duration * 100) / 100, pauses: silencePauses(ab) });
            });
          }).catch(function () {
            recap('onVoiceFile')({ path: info.path, name: info.name, sec: info.dur, pauses: [] });
          });
        });
      });
    },
    pickDhammaAudio: function () {
      pickFiles('audio/*', false).then(function (files) {
        if (!files.length) return;
        storePicked(files[0], 'audio').then(function (info) {
          recap('onDhammaAudio')({ path: info.path, name: info.name, sec: info.dur, mb: info.mb, url: '' });
        });
      });
    },
    pickDhammaClips: function () {
      pickFiles('video/*,image/*', true).then(function (files) {
        if (!files.length) { recap('onDhammaClips')([]); return; }
        Promise.all(files.slice(0, 8).map(function (f) {
          var kind = /^image\//.test(f.type) ? 'image' : 'video';
          return storePicked(f, kind).then(function (info) {
            return { path: info.path, name: info.name, sec: info.dur || 8,
                     w: info.w, h: info.h, img: kind === 'image' };
          });
        })).then(function (arr) { recap('onDhammaClips')(arr); });
      });
    },
    pickFont: function () {
      pickFiles('.ttf,.otf,font/*', false).then(function (files) {
        if (!files.length) return;
        storePicked(files[0], 'file').then(function (info) {
          recap('onDhammaFont')({ path: info.path, name: info.name });
        });
      });
    },

    /* voice studio */
    vosStart: function () { return vosStartWeb(); },
    vosStop: function () { return vosStopWeb(); },
    vosPause: function (paused) {
      if (!vos.rec) return;
      if (paused && vos.rec.state === 'recording') {
        vos.rec.pause(); vos.paused = true; vos.pausedAt = performance.now();
      } else if (!paused && vos.rec.state === 'paused') {
        vos.pauseTotal += performance.now() - vos.pausedAt;
        vos.paused = false; vos.rec.resume();
      }
    },
    vosPos: function () { return Math.round(vosPosition() * 100) / 100; },
    vosPreview: function (json) {
      var req = parseJson(json, {});
      vosBlob(req.file).then(function (blob) {
        if (!blob) throw new Error('nofile');
        return sliceAudio(blob, +req.a || 0, +req.b || 0, 1).then(function (buf) {
          var path = 'web/voice/preview-' + uid('pv') + '.wav';
          return storeFile(path, bufferToWav(buf), { name: baseName(path), kind: 'voice', sec: buf.duration })
            .then(function () { recap('onVosPreview')(true, path); });
        });
      }).catch(function () { recap('onVosPreview')(false, ''); });
    },
    vosBuild: function (json) { vosBuildWeb(json); },

    /* video editor */
    vePick: function (kind) {
      pickFiles(kind === 'image' ? 'image/*' : 'video/*', true).then(function (files) {
        if (!files.length) { cb('ZippyVE', 'onPicked')([]); return; }
        Promise.all(files.map(function (f) {
          var k = /^image\//.test(f.type) ? 'image' : 'video';
          return storePicked(f, k).then(function (info) {
            return { kind: k, src: info.path, name: info.name, w: info.w, h: info.h,
                     dur: info.dur, audio: info.audio };
          });
        })).then(function (arr) { cb('ZippyVE', 'onPicked')(arr); });
      });
    },
    veMusic: function () {
      pickFiles('audio/*', false).then(function (files) {
        if (!files.length) return;
        storePicked(files[0], 'audio').then(function (info) {
          cb('ZippyVE', 'onMusic')({ path: info.path, name: info.name, dur: info.dur });
        });
      });
    },
    veExport: function (json) { return veExportWeb(parseJson(json, {})); },
    veCancel: function () { if (job && job.kind === 've') job.cancelled = true; },

    /* gallery */
    galleryList: function () {
      var list = Object.keys(index)
        .filter(function (p) { return index[p].kind === 'output'; })
        .sort(function (x, y) { return index[y].t - index[x].t; })
        .map(function (p) {
          return { id: p, name: index[p].name, mb: Math.round(index[p].size / 10485.76) / 100, t: index[p].t };
        });
      return JSON.stringify(list);
    },
    galleryThumb: function (id) {
      var path = index[id] ? id : findByName(baseName(id || ''));
      if (!path) { recap('onGalleryThumb')(id, ''); return; }
      idbGet(path).then(function (blob) {
        if (!blob) { recap('onGalleryThumb')(id, ''); return; }
        var v = makeVideoEl();
        v.muted = true; v.src = URL.createObjectURL(blob);
        v.addEventListener('loadeddata', function () {
          try { v.currentTime = Math.min(1, (v.duration || 2) / 2); } catch (e) {}
        });
        v.addEventListener('seeked', function () {
          try {
            var c = document.createElement('canvas');
            c.width = 320; c.height = Math.max(1, Math.round(320 * v.videoHeight / Math.max(1, v.videoWidth)));
            c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
            recap('onGalleryThumb')(id, c.toDataURL('image/jpeg', 0.7));
          } catch (e) { recap('onGalleryThumb')(id, ''); }
        });
        v.addEventListener('error', function () { recap('onGalleryThumb')(id, ''); });
        setTimeout(function () { recap('onGalleryThumb')(id, ''); }, 6000);
      });
    },
    galleryOpen: function (id) {
      var path = index[id] ? id : findByName(baseName(id || ''));
      if (path) blobUrl(path).then(function (u) { if (u) showPlayer(u, 0, 0, null); });
    },
    galleryDelete: function (json) {
      var ids = parseJson(json, []);
      var ok = 0, bad = 0;
      (Array.isArray(ids) ? ids : []).forEach(function (id) {
        var path = index[id] ? id : findByName(baseName(id || ''));
        if (path) { deleteFile(path); ok++; } else bad++;
      });
      setTimeout(function () { recap('onGalleryDeleted')(ok, bad); }, 50);
    },

    /* downloads */
    downloads: function () { return JSON.stringify(downloadsList()); },
    dlCancel: function () {},
    dlRetry: function () { webOnly('Download ပြန်စတာ'); },
    dlOpen: function (id) { N.galleryOpen(id); },
    dlShare: function (id) {
      var path = index[id] ? id : findByName(baseName(id || ''));
      if (path) { currentOutput = index[path].name; N.shareOutput(); }
    },
    dlUse: function (id) {
      var path = index[id] ? id : findByName(baseName(id || ''));
      if (!path) return;
      var m = index[path];
      recap('onDhammaDl')({ id: id, pid: '', info: { path: path, name: m.name, sec: m.sec || 0, mb: m.size / 1048576, url: '' } });
    },
    dlUsed: function () {},
    dlRemove: function (id, deleteFileToo) {
      if (deleteFileToo) {
        var path = index[id] ? id : findByName(baseName(id || ''));
        if (path) deleteFile(path);
      }
      setTimeout(pushDownloads, 100);
    },

    /* movie box / youtube: no web backend */
    videosCache: function () {
      try { return localStorage.getItem('zippy_vb_cache') || ''; } catch (e) { return ''; }
    },
    fetchVideos: function () {
      setTimeout(function () { cb('ZippyVideos', 'onError')(); }, 100);
      webOnly('Movie Box');
    },
    ytEngine: function () {
      setTimeout(function () {
        recap('onYtEngine')({ ok: false, status: 'offline', version: '', error: WEB_TOAST });
      }, 100);
    },
    ytDownload: function () {
      webOnly('YouTube download');
      setTimeout(function () {
        recap('onYtDone')({ ok: false, error: 'Web version မှာ YouTube download မရပါ — video ဖိုင်ကို ကိုယ်တိုင် ရွေးပါ' });
      }, 100);
      return true;
    },
    ytCancel: function () {},

    /* pdf: no renderer bundled */
    pdfOpen: function () {
      webOnly('PDF ဖတ်တာ');
      return JSON.stringify({ ok: false, err: 'bad' });
    },
    pdfPage: function (src, i) {
      setTimeout(function () { recap('onPdfPage')({ src: src, i: i, err: 'bad' }); }, 50);
    },

    /* dhamma */
    dhammaRender: function (json) { dhammaRenderWeb(parseJson(json, {})); },
    dhammaCancel: function () { if (job && job.kind === 'dhamma') job.cancelled = true; },
    dhammaAck: function () {},
    dhammaThumb: function (json) {
      var req = parseJson(json, {});
      var finish = function (bgImg) {
        loadImage(req.title || '').then(function (titleImg) {
          var c = document.createElement('canvas');
          c.width = 1280; c.height = 720;
          var ctx = c.getContext('2d');
          if (bgImg) drawCover(ctx, bgImg, bgImg.naturalWidth || bgImg.videoWidth,
            bgImg.naturalHeight || bgImg.videoHeight, 1280, 720, 1, 0.5, 0.5);
          else { ctx.fillStyle = '#14100a'; ctx.fillRect(0, 0, 1280, 720); }
          if (titleImg) ctx.drawImage(titleImg, 0, 0, 1280, 720);
          c.toBlob(function (blob) {
            if (blob) downloadBlob(blob, 'dhamma_thumbnail.jpg');
          }, 'image/jpeg', 0.9);
        });
      };
      if (req.img) loadImage(req.path).then(finish);
      else {
        blobUrl(req.path).then(function (u) {
          if (!u) { finish(null); return; }
          var v = makeVideoEl(); v.muted = true; v.src = u;
          v.addEventListener('loadeddata', function () {
            try { v.currentTime = +req.sec || 0; } catch (e) { finish(v); }
          });
          v.addEventListener('seeked', function () { finish(v); });
          v.addEventListener('error', function () { finish(null); });
          setTimeout(function () { finish(v); }, 4000);
        });
      }
      return true;
    },

    /* overlay / poster */
    saveOverlayImage: function (name, dataUrl) { return saveOverlayImageWeb(name, dataUrl); },
    clearOverlayImages: function () { overlayData = {}; },
    savePosterFrames: function (json) {
      var times = parseJson(json, []);
      currentMovieBlob().then(function (blob) {
        if (!blob || !Array.isArray(times) || !times.length) {
          cb('ZippyPoster', 'onSaved')(0, ''); return;
        }
        var v = makeVideoEl();
        v.muted = true; v.src = URL.createObjectURL(blob);
        var chain = Promise.resolve(), saved = 0;
        times.slice(0, 5).forEach(function (t, i) {
          chain = chain.then(function () { return seekVideo(v, +t || 0); }).then(function () {
            var c = document.createElement('canvas');
            c.width = v.videoWidth || 1280; c.height = v.videoHeight || 720;
            c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
            return new Promise(function (res) {
              c.toBlob(function (b) {
                if (b) { downloadBlob(b, 'poster_frame_' + (i + 1) + '.jpg'); saved++; }
                res();
              }, 'image/jpeg', 0.92);
            });
          });
        });
        chain.then(function () { cb('ZippyPoster', 'onSaved')(saved, 'Downloads'); });
      });
    },
    sharePoster: function (json, prompt) {
      if (prompt) N.copyText(prompt);
      N.savePosterFrames(json);
      setTimeout(function () { cb('ZippyPoster', 'onShared')(true); }, 100);
    }
  };

  window.RecapNative = N;
  window.__zippyWebBridge = true;
})();
