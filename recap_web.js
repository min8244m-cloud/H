/* Zippy Cut Pro — browser video-recap flow (recap.html)
 *
 * Self-contained, no external dependencies. Works in modern Android Chrome.
 *
 * Pipeline:
 *   <video> frame -> <canvas> (native resolution, long edge capped at 1280)
 *   canvas.captureStream(30)  +  WebAudio mix (original / narration / music
 *   via MediaElementSource + GainNodes -> MediaStreamDestination)
 *   -> MediaRecorder (mp4/avc1 preferred, then webm vp9/opus, vp8, default)
 *
 * Export runs in real time: the video plays from trim start to trim end
 * while frames + subtitles are drawn. Keep the tab visible during export.
 */
(function () {
  'use strict';

  /* ---------------------------------------------------------- helpers */

  function $(id) { return document.getElementById(id); }

  function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }

  function pad2(n) { return String(n).padStart(2, '0'); }

  /* seconds -> "m:ss" (minutes may exceed 59) */
  function fmtClock(sec) {
    if (!isFinite(sec) || sec < 0) sec = 0;
    var total = Math.round(sec);
    return Math.floor(total / 60) + ':' + pad2(total % 60);
  }

  /* seconds -> "mm:ss" for writing back into the script */
  function fmtStamp(sec) {
    if (!isFinite(sec) || sec < 0) sec = 0;
    var total = Math.round(sec);
    return pad2(Math.floor(total / 60)) + ':' + pad2(total % 60);
  }

  /* seconds -> SRT "HH:MM:SS,mmm" */
  function fmtSrt(sec) {
    if (!isFinite(sec) || sec < 0) sec = 0;
    var ms = Math.round((sec - Math.floor(sec)) * 1000);
    var total = Math.floor(sec);
    if (ms === 1000) { ms = 0; total += 1; }
    var h = Math.floor(total / 3600);
    var m = Math.floor((total % 3600) / 60);
    var s = total % 60;
    return pad2(h) + ':' + pad2(m) + ':' + pad2(s) + ',' + String(ms).padStart(3, '0');
  }

  function fmtBytes(bytes) {
    if (!isFinite(bytes) || bytes < 0) return '';
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
  }

  /* Parse "mm:ss", "m:ss", "h:mm:ss" or plain seconds ("12.5") -> seconds, or null. */
  function parseTimeToken(tok) {
    tok = String(tok).trim();
    if (!tok) return null;
    if (/^\d+(\.\d+)?$/.test(tok)) return parseFloat(tok);
    var parts = tok.split(':');
    if (parts.length < 2 || parts.length > 3) return null;
    var nums = [];
    for (var i = 0; i < parts.length; i++) {
      if (!/^\d+(\.\d+)?$/.test(parts[i].trim())) return null;
      nums.push(parseFloat(parts[i]));
    }
    if (nums.length === 2) return nums[0] * 60 + nums[1];
    return nums[0] * 3600 + nums[1] * 60 + nums[2];
  }

  function escapeHtml(s) {
    return String(s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  /* ---------------------------------------------------------- elements */

  var els = {
    status: $('statusMsg'),
    dropZone: $('dropZone'),
    videoFile: $('videoFile'),
    previewWrap: $('previewWrap'),
    preview: $('preview'),
    overlay: $('subtitleOverlay'),
    overlayText: $('subtitleOverlayText'),
    videoMeta: $('videoMeta'),
    trimStart: $('trimStart'),
    trimEnd: $('trimEnd'),
    script: $('scriptInput'),
    lineCount: $('lineCount'),
    linesList: $('linesList'),
    srtBtn: $('srtBtn'),
    fontSize: $('fontSize'),
    fontSizeVal: $('fontSizeVal'),
    subPosition: $('subPosition'),
    subColor: $('subColor'),
    subBgToggle: $('subBgToggle'),
    subBgOpacity: $('subBgOpacity'),
    subBgOpacityVal: $('subBgOpacityVal'),
    narrationFile: $('narrationFile'),
    narrationMeta: $('narrationMeta'),
    narrationVolume: $('narrationVolume'),
    narrationVolumeVal: $('narrationVolumeVal'),
    muteOriginal: $('muteOriginal'),
    musicFile: $('musicFile'),
    musicMeta: $('musicMeta'),
    musicVolume: $('musicVolume'),
    musicVolumeVal: $('musicVolumeVal'),
    narrationAudio: $('narrationAudio'),
    musicAudio: $('musicAudio'),
    exportBtn: $('exportBtn'),
    cancelBtn: $('cancelBtn'),
    progressWrap: $('progressWrap'),
    progressBar: $('progressBar'),
    progressText: $('progressText'),
    resultSection: $('resultSection'),
    resultVideo: $('resultVideo'),
    resultMeta: $('resultMeta'),
    downloadLink: $('downloadLink')
  };

  /* ---------------------------------------------------------- state */

  var videoObjectUrl = null;
  var narrationObjectUrl = null;
  var musicObjectUrl = null;
  var resultObjectUrl = null;
  var videoDuration = 0;      // seconds, 0 until metadata loads
  var lines = [];             // [{row, text, start, end, explicitStart, explicitEnd}]
  var exporting = false;

  var LS_SCRIPT = 'zippyRecap.script';
  var LS_STYLE = 'zippyRecap.style';

  function showStatus(kind, msg) {
    els.status.className = kind; // 'error' | 'ok' | 'info'
    els.status.textContent = msg;
  }
  function clearStatus() {
    els.status.className = '';
    els.status.textContent = '';
    els.status.style.display = 'none';
  }
  // The CSS shows #statusMsg only when it has a kind class; make sure the
  // inline display from clearStatus() does not fight that.
  var _showStatus = showStatus;
  showStatus = function (kind, msg) {
    els.status.style.display = '';
    _showStatus(kind, msg);
  };

  /* ---------------------------------------------------------- settings / persistence */

  function currentStyle() {
    return {
      fontSize: parseInt(els.fontSize.value, 10) || 32,
      position: els.subPosition.value === 'top' ? 'top' : 'bottom',
      color: els.subColor.value || '#ffffff',
      bgEnabled: !!els.subBgToggle.checked,
      bgOpacity: (parseInt(els.subBgOpacity.value, 10) || 0) / 100,
      muteOriginal: !!els.muteOriginal.checked,
      narrationVolume: (parseInt(els.narrationVolume.value, 10) || 0) / 100,
      musicVolume: (parseInt(els.musicVolume.value, 10) || 0) / 100
    };
  }

  function saveSettings() {
    try {
      localStorage.setItem(LS_SCRIPT, els.script.value);
      localStorage.setItem(LS_STYLE, JSON.stringify(currentStyle()));
    } catch (e) { /* storage unavailable (private mode etc.) — non-fatal */ }
  }

  function loadSettings() {
    try {
      var script = localStorage.getItem(LS_SCRIPT);
      if (script) els.script.value = script;
      var raw = localStorage.getItem(LS_STYLE);
      if (raw) {
        var s = JSON.parse(raw);
        if (s.fontSize) els.fontSize.value = clamp(s.fontSize, 16, 64);
        if (s.position) els.subPosition.value = s.position;
        if (s.color) els.subColor.value = s.color;
        if (typeof s.bgEnabled === 'boolean') els.subBgToggle.checked = s.bgEnabled;
        if (typeof s.bgOpacity === 'number') els.subBgOpacity.value = clamp(Math.round(s.bgOpacity * 100), 0, 95);
        if (typeof s.muteOriginal === 'boolean') els.muteOriginal.checked = s.muteOriginal;
        if (typeof s.narrationVolume === 'number') els.narrationVolume.value = clamp(Math.round(s.narrationVolume * 100), 0, 150);
        if (typeof s.musicVolume === 'number') els.musicVolume.value = clamp(Math.round(s.musicVolume * 100), 0, 100);
      }
    } catch (e) { /* ignore corrupt/unavailable storage */ }
    refreshStyleLabels();
  }

  function refreshStyleLabels() {
    els.fontSizeVal.textContent = els.fontSize.value;
    els.subBgOpacityVal.textContent = els.subBgOpacity.value + '%';
    els.narrationVolumeVal.textContent = els.narrationVolume.value + '%';
    els.musicVolumeVal.textContent = els.musicVolume.value + '%';
  }

  /* ---------------------------------------------------------- trim range */

  function trimRange() {
    var start = parseFloat(els.trimStart.value);
    if (!isFinite(start) || start < 0) start = 0;
    var end = parseFloat(els.trimEnd.value);
    if (!isFinite(end) || end <= 0) end = videoDuration || 0;
    if (videoDuration > 0) {
      start = clamp(start, 0, videoDuration);
      end = clamp(end, 0, videoDuration);
    }
    if (end > 0 && end <= start) end = start; // caller validates end > start
    return { start: start, end: end };
  }

  /* ---------------------------------------------------------- script parsing */

  /*
   * Each non-empty row is one subtitle line. Optional timing prefix:
   *   [mm:ss-mm:ss] text    explicit start and end
   *   [mm:ss] text          explicit start; ends when the next line begins
   *   text                  untimed — distributed evenly over the free gaps
   *                         (or the whole trim range if nothing is timed)
   */
  function parseScript() {
    var rows = els.script.value.split(/\r?\n/);
    var parsed = [];
    for (var i = 0; i < rows.length; i++) {
      var rowText = rows[i].trim();
      if (!rowText) continue;
      var explicitStart = null;
      var explicitEnd = null;
      var text = rowText;
      var m = rowText.match(/^\[([^\]]+)\]\s*(.*)$/);
      if (m) {
        var inside = m[1].trim();
        var dash = inside.indexOf('-');
        if (dash > 0) {
          var a = parseTimeToken(inside.slice(0, dash));
          var b = parseTimeToken(inside.slice(dash + 1));
          if (a !== null && b !== null && b > a) {
            explicitStart = a; explicitEnd = b; text = m[2].trim();
          }
        } else {
          var t = parseTimeToken(inside);
          if (t !== null) { explicitStart = t; text = m[2].trim(); }
        }
      }
      if (!text) continue;
      parsed.push({
        row: i,
        text: text,
        explicitStart: explicitStart,
        explicitEnd: explicitEnd,
        start: explicitStart,
        end: explicitEnd
      });
    }
    assignTimes(parsed);
    lines = parsed;
    renderLineList();
    updateOverlay();
    return lines;
  }

  function assignTimes(list) {
    if (!list.length) return;
    var range = trimRange();
    var r0 = range.start;
    var r1 = range.end;
    // No video yet (or no usable range): assume 3s per line from trim start.
    if (!(r1 > r0)) r1 = r0 + list.length * 3;
    var defaultDur = Math.max(1.5, (r1 - r0) / list.length);

    var anyTimed = list.some(function (l) { return l.explicitStart !== null; });

    if (!anyTimed) {
      var slice = (r1 - r0) / list.length;
      list.forEach(function (l, idx) {
        l.start = r0 + idx * slice;
        l.end = r0 + (idx + 1) * slice;
      });
      return;
    }

    // Lines with an explicit start keep it. Untimed runs between timed
    // anchors are spread evenly across the gap they sit in.
    var i = 0;
    while (i < list.length) {
      if (list[i].explicitStart !== null) { i++; continue; }
      var j = i;
      while (j + 1 < list.length && list[j + 1].explicitStart === null) j++;
      // untimed segment list[i..j]
      var segEnd = (j + 1 < list.length) ? list[j + 1].explicitStart : r1;
      var segStart;
      if (i === 0) {
        segStart = r0;
      } else if (list[i - 1].explicitEnd !== null) {
        segStart = list[i - 1].explicitEnd;
      } else {
        // Previous line has a start but no end: give it a default slot,
        // leaving room for the untimed lines that follow.
        var prev = list[i - 1];
        var prevEnd = Math.min(prev.explicitStart + defaultDur, segEnd - (j - i + 1) * 0.5);
        if (prevEnd <= prev.explicitStart) prevEnd = prev.explicitStart + 0.5;
        prev.end = prevEnd;
        segStart = prevEnd;
      }
      var count = j - i + 1;
      if (segEnd > segStart) {
        var step = (segEnd - segStart) / count;
        for (var k = i; k <= j; k++) {
          list[k].start = segStart + (k - i) * step;
          list[k].end = segStart + (k - i + 1) * step;
        }
      } else {
        // No room before the next anchor: stack them after segStart.
        for (var k2 = i; k2 <= j; k2++) {
          list[k2].start = segStart + (k2 - i) * 2;
          list[k2].end = list[k2].start + 2;
        }
      }
      i = j + 1;
    }

    // Explicit-start lines still missing an end.
    for (var n = 0; n < list.length; n++) {
      var l = list[n];
      if (l.start === null) l.start = r0;
      if (l.end === null || l.end <= l.start) {
        if (n + 1 < list.length && list[n + 1].start !== null && list[n + 1].start > l.start) {
          l.end = list[n + 1].start;
        } else if (r1 > l.start) {
          l.end = r1;
        } else {
          l.end = l.start + defaultDur;
        }
      }
    }
  }

  function renderLineList() {
    els.lineCount.textContent = lines.length
      ? 'စာတန်း ' + lines.length + ' ကြောင်း (' + lines.length + ' lines) — အချိန်များကို ပြင်နိုင်ပါတယ် (စက္ကန့်)'
      : 'စာတန်း မရှိသေးပါ။ အပေါ်မှာ စာရေးပါ။ (No lines yet)';
    els.linesList.innerHTML = '';
    lines.forEach(function (line, idx) {
      var row = document.createElement('div');
      row.className = 'line-row';
      row.innerHTML =
        '<div class="txt">' + escapeHtml(line.text) + '</div>' +
        '<div class="times">' +
          '<input type="number" min="0" step="0.1" inputmode="decimal" ' +
            'aria-label="စတင်ချိန် စက္ကန့်" data-idx="' + idx + '" data-kind="start" ' +
            'value="' + line.start.toFixed(1) + '">' +
          '<span class="dash">–</span>' +
          '<input type="number" min="0" step="0.1" inputmode="decimal" ' +
            'aria-label="ပြီးဆုံးချိန် စက္ကန့်" data-idx="' + idx + '" data-kind="end" ' +
            'value="' + line.end.toFixed(1) + '">' +
        '</div>';
      els.linesList.appendChild(row);
    });
  }

  /* Editing a line's times writes an explicit [mm:ss-mm:ss] prefix back
   * into the script, so the edit persists and re-parsing stays consistent. */
  function onLineTimeEdit(ev) {
    var input = ev.target;
    if (!input || input.tagName !== 'INPUT') return;
    var idx = parseInt(input.getAttribute('data-idx'), 10);
    var line = lines[idx];
    if (!line) return;
    var row = els.linesList.children[idx];
    if (!row) return;
    var startInput = row.querySelector('[data-kind="start"]');
    var endInput = row.querySelector('[data-kind="end"]');
    var start = parseFloat(startInput.value);
    var end = parseFloat(endInput.value);
    if (!isFinite(start) || start < 0) start = line.start;
    if (!isFinite(end) || end <= start) end = start + 1;

    var rows = els.script.value.split(/\r?\n/);
    rows[line.row] = '[' + fmtStamp(start) + '-' + fmtStamp(end) + '] ' + line.text;
    els.script.value = rows.join('\n');
    saveSettings();
    parseScript();
  }

  function activeLineAt(time) {
    for (var i = 0; i < lines.length; i++) {
      if (time >= lines[i].start && time < lines[i].end) return lines[i];
    }
    return null;
  }

  /* ---------------------------------------------------------- subtitle preview overlay */

  function updateOverlay() {
    var style = currentStyle();
    var line = els.previewWrap.hidden ? null : activeLineAt(els.preview.currentTime || 0);
    if (!line) {
      els.overlay.style.display = 'none';
      return;
    }
    els.overlay.style.display = 'block';
    els.overlay.style.fontSize = style.fontSize + 'px';
    els.overlay.style.color = style.color;
    if (style.position === 'top') {
      els.overlay.style.top = '7%';
      els.overlay.style.bottom = 'auto';
    } else {
      els.overlay.style.bottom = '7%';
      els.overlay.style.top = 'auto';
    }
    els.overlayText.textContent = line.text;
    els.overlayText.style.background = style.bgEnabled
      ? 'rgba(0,0,0,' + style.bgOpacity.toFixed(2) + ')'
      : 'transparent';
  }

  /* ---------------------------------------------------------- file picking */

  function setVideoFile(file) {
    if (!file) return;
    if (file.type && file.type.indexOf('video/') !== 0) {
      showStatus('error', 'ဗီဒီယို ဖိုင် မဟုတ်ပါ။ ဗီဒီယို ဖိုင်ကိုသာ ရွေးပါ။ (Please choose a video file.)');
      return;
    }
    clearStatus();
    if (videoObjectUrl) URL.revokeObjectURL(videoObjectUrl);
    videoObjectUrl = URL.createObjectURL(file);
    videoDuration = 0;
    els.preview.src = videoObjectUrl;
    els.previewWrap.hidden = false;
    els.videoMeta.textContent = 'ဖတ်နေပါတယ်… (Loading…) ' + file.name;
  }

  function setAudioFile(kind, file) {
    if (!file) return;
    var audio = kind === 'narration' ? els.narrationAudio : els.musicAudio;
    var meta = kind === 'narration' ? els.narrationMeta : els.musicMeta;
    if (kind === 'narration') {
      if (narrationObjectUrl) URL.revokeObjectURL(narrationObjectUrl);
      narrationObjectUrl = URL.createObjectURL(file);
      audio.src = narrationObjectUrl;
    } else {
      if (musicObjectUrl) URL.revokeObjectURL(musicObjectUrl);
      musicObjectUrl = URL.createObjectURL(file);
      audio.src = musicObjectUrl;
    }
    meta.textContent = file.name;
    audio.onloadedmetadata = function () {
      if (isFinite(audio.duration)) {
        meta.textContent = file.name + ' — ' + fmtClock(audio.duration);
      }
    };
  }

  /* ---------------------------------------------------------- SRT export */

  function downloadSrt() {
    parseScript();
    if (!lines.length) {
      showStatus('error', 'စာတန်း မရှိသေးပါ။ အရင် စာရေးပါ။ (Write some script lines first.)');
      return;
    }
    var sorted = lines.slice().sort(function (a, b) { return a.start - b.start; });
    var out = '';
    sorted.forEach(function (line, idx) {
      out += (idx + 1) + '\n' +
        fmtSrt(line.start) + ' --> ' + fmtSrt(Math.max(line.end, line.start + 0.1)) + '\n' +
        line.text + '\n\n';
    });
    var blob = new Blob(['\ufeff' + out], { type: 'application/x-subrip;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = 'recap.srt';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
    showStatus('ok', '.srt ဖိုင် ဒေါင်းလုဒ် လုပ်ပြီးပါပြီ။ (SRT downloaded.)');
  }

  /* ---------------------------------------------------------- WebAudio graph
   *
   * MediaElementSource may be created only ONCE per media element, so the
   * AudioContext, sources, gains and the stream destination are created
   * lazily on first export and reused for every later export.
   *
   *   source -> gain -> streamDest          (what MediaRecorder hears)
   *                  -> monitorGain -> ctx.destination  (speakers)
   *
   * monitorGain is muted during export so playback is not audible, and
   * restored afterwards so normal preview keeps working (creating a
   * MediaElementSource reroutes the element's audio through the graph).
   */

  var audioCtx = null;
  var streamDest = null;
  var monitorGain = null;
  var sourceByElement = new WeakMap(); // element -> MediaElementAudioSourceNode
  var gainByElement = new WeakMap();   // element -> GainNode

  function ensureAudioGraph(elements) {
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) throw new Error('WebAudio not supported');
    if (!audioCtx) {
      audioCtx = new AC();
      streamDest = audioCtx.createMediaStreamDestination();
      monitorGain = audioCtx.createGain();
      monitorGain.gain.value = 1;
      monitorGain.connect(audioCtx.destination);
    }
    elements.forEach(function (el) {
      if (sourceByElement.has(el)) return;
      var source = audioCtx.createMediaElementSource(el);
      var gain = audioCtx.createGain();
      source.connect(gain);
      gain.connect(streamDest);
      gain.connect(monitorGain);
      sourceByElement.set(el, source);
      gainByElement.set(el, gain);
    });
    return { ctx: audioCtx, stream: streamDest.stream };
  }

  function setElementGain(el, value) {
    var gain = gainByElement.get(el);
    if (gain && audioCtx) {
      gain.gain.setValueAtTime(value, audioCtx.currentTime);
    }
  }

  /* ---------------------------------------------------------- canvas subtitle drawing */

  function wrapText(ctx, text, maxWidth) {
    var words = String(text).split(/\s+/).filter(Boolean);
    var outLines = [];
    var current = '';
    function fits(s) { return ctx.measureText(s).width <= maxWidth; }
    words.forEach(function (word) {
      // A single very long word (common in Burmese without spaces) is
      // broken character by character.
      while (word.length > 1 && !fits(word)) {
        var cut = word.length - 1;
        while (cut > 1 && !fits(word.slice(0, cut))) cut--;
        var head = word.slice(0, cut);
        if (current) { outLines.push(current); current = ''; }
        outLines.push(head);
        word = word.slice(cut);
      }
      var candidate = current ? current + ' ' + word : word;
      if (fits(candidate) || !current) {
        current = candidate;
      } else {
        outLines.push(current);
        current = word;
      }
    });
    if (current) outLines.push(current);
    return outLines.length ? outLines : [''];
  }

  function drawFrame(canvas, ctx, style) {
    var video = els.preview;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    if (video.readyState >= 2 && video.videoWidth > 0) {
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    }

    var line = activeLineAt(video.currentTime || 0);
    if (!line) return;

    // Scale the preview font size (CSS px over the on-screen video) to
    // canvas pixels so the export looks like the preview.
    var previewWidth = els.preview.clientWidth || canvas.width;
    var fontPx = Math.max(12, Math.round(style.fontSize * (canvas.width / previewWidth)));
    var lineHeight = Math.round(fontPx * 1.4);
    var maxTextWidth = canvas.width * 0.88;

    ctx.font = '700 ' + fontPx + 'px "Noto Sans Myanmar","Pyidaungsu",system-ui,sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    var wrapped = wrapText(ctx, line.text, maxTextWidth);
    var widest = 0;
    wrapped.forEach(function (l) {
      widest = Math.max(widest, ctx.measureText(l).width);
    });
    var padX = Math.round(fontPx * 0.45);
    var padY = Math.round(fontPx * 0.28);
    var boxW = Math.min(canvas.width * 0.96, widest + padX * 2);
    var boxH = wrapped.length * lineHeight + padY * 2;
    var boxX = (canvas.width - boxW) / 2;
    var margin = Math.round(canvas.height * 0.06);
    var boxY = style.position === 'top'
      ? margin
      : canvas.height - margin - boxH;

    if (style.bgEnabled && style.bgOpacity > 0) {
      ctx.fillStyle = 'rgba(0,0,0,' + style.bgOpacity.toFixed(2) + ')';
      var r = Math.min(16, Math.round(fontPx * 0.35));
      ctx.beginPath();
      if (typeof ctx.roundRect === 'function') {
        ctx.roundRect(boxX, boxY, boxW, boxH, r);
      } else {
        ctx.rect(boxX, boxY, boxW, boxH);
      }
      ctx.fill();
    }

    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(0,0,0,0.9)';
    ctx.lineWidth = Math.max(2, Math.round(fontPx / 7));
    ctx.fillStyle = style.color;
    wrapped.forEach(function (l, idx) {
      var y = boxY + padY + lineHeight * (idx + 0.5);
      ctx.strokeText(l, canvas.width / 2, y);
      ctx.fillText(l, canvas.width / 2, y);
    });
  }

  /* ---------------------------------------------------------- export */

  function pickMimeType() {
    if (typeof MediaRecorder === 'undefined') return null;
    var candidates = [
      'video/mp4;codecs=avc1',
      'video/mp4',
      'video/webm;codecs=vp9,opus',
      'video/webm;codecs=vp8,opus',
      'video/webm'
    ];
    for (var i = 0; i < candidates.length; i++) {
      try {
        if (MediaRecorder.isTypeSupported(candidates[i])) return candidates[i];
      } catch (e) { /* keep trying */ }
    }
    return ''; // let the browser choose its default
  }

  function seekTo(video, time) {
    return new Promise(function (resolve) {
      if (Math.abs((video.currentTime || 0) - time) < 0.05 && video.readyState >= 2) {
        resolve();
        return;
      }
      var done = false;
      function finish() {
        if (done) return;
        done = true;
        video.removeEventListener('seeked', finish);
        resolve();
      }
      video.addEventListener('seeked', finish);
      try { video.currentTime = time; } catch (e) { finish(); }
      setTimeout(finish, 3000); // never hang export on a missed seeked event
    });
  }

  function setExportUi(active) {
    els.exportBtn.disabled = active;
    els.cancelBtn.hidden = !active;
    els.progressWrap.style.display = active ? 'block' : 'none';
    if (active) {
      els.progressBar.style.width = '0%';
      els.progressText.textContent = 'ထုတ်နေပါတယ်… 0% (Exporting…)';
    }
  }

  function updateProgress(fraction, current, end) {
    var pct = Math.round(clamp(fraction, 0, 1) * 100);
    els.progressBar.style.width = pct + '%';
    els.progressText.textContent =
      'ထုတ်နေပါတယ်… ' + pct + '% (' + fmtClock(current) + ' / ' + fmtClock(end) +
      ') — ဒီ tab ကို ဖွင့်ထားပါ (keep this tab open)';
  }

  async function exportVideo() {
    if (exporting) return;
    clearStatus();
    parseScript();

    var video = els.preview;
    if (!videoObjectUrl || !video.videoWidth || !videoDuration) {
      showStatus('error', 'ဗီဒီယို အရင် ရွေးပါ။ (Please choose a video first.)');
      return;
    }
    if (typeof MediaRecorder === 'undefined' || typeof HTMLCanvasElement.prototype.captureStream !== 'function') {
      showStatus('error', 'ဒီ browser မှာ ဗီဒီယို ထုတ်လို့ မရပါ။ Chrome နောက်ဆုံးဗားရှင်း သုံးကြည့်ပါ။ (This browser cannot record video — try the latest Chrome.)');
      return;
    }
    var range = trimRange();
    if (!(range.end > range.start)) {
      showStatus('error', 'ဖြတ်တောက်ချိန် မှားနေပါတယ်။ ပြီးဆုံးချိန်သည် စတင်ချိန်ထက် ကြီးရပါမည်။ (Trim end must be after trim start.)');
      return;
    }
    var style = currentStyle();
    var hasNarration = !!narrationObjectUrl;
    var hasMusic = !!musicObjectUrl;

    exporting = true;
    setExportUi(true);
    els.resultSection.style.display = 'none';

    var cancelled = false;
    var finished = false;
    var recorder = null;
    var chunks = [];
    var rafId = null;
    var rvfcId = null;
    var watchdog = null;
    var usedWebAudio = false;

    function onCancel() { cancelled = true; finish(); }
    els.cancelBtn.addEventListener('click', onCancel);

    function cleanup() {
      els.cancelBtn.removeEventListener('click', onCancel);
      if (rafId !== null) cancelAnimationFrame(rafId);
      if (rvfcId !== null && typeof video.cancelVideoFrameCallback === 'function') {
        try { video.cancelVideoFrameCallback(rvfcId); } catch (e) { /* ignore */ }
      }
      if (watchdog !== null) clearInterval(watchdog);
      try { video.pause(); } catch (e) { /* ignore */ }
      try { els.narrationAudio.pause(); } catch (e) { /* ignore */ }
      try { els.musicAudio.pause(); } catch (e) { /* ignore */ }
      if (monitorGain && audioCtx) {
        monitorGain.gain.setValueAtTime(1, audioCtx.currentTime);
      }
      exporting = false;
      setExportUi(false);
    }

    function finish() {
      if (finished) return;
      finished = true;
      if (recorder && recorder.state !== 'inactive') {
        try { recorder.stop(); } catch (e) { cleanup(); }
        // onstop handles cleanup + result (or discard when cancelled)
      } else {
        cleanup();
        if (cancelled) showStatus('info', 'ထုတ်လုပ်မှုကို ရပ်လိုက်ပါပြီ။ (Export cancelled.)');
      }
    }

    try {
      /* Canvas at native resolution, long edge capped at 1280, even size. */
      var scale = Math.min(1, 1280 / Math.max(video.videoWidth, video.videoHeight));
      var canvas = document.createElement('canvas');
      canvas.width = Math.max(2, Math.floor(video.videoWidth * scale / 2) * 2);
      canvas.height = Math.max(2, Math.floor(video.videoHeight * scale / 2) * 2);
      var ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas 2D unavailable');

      var canvasStream = canvas.captureStream(30);
      var tracks = canvasStream.getVideoTracks().slice();

      /* Audio: WebAudio mix for everything (reliable with canvas video).
       * Fall back to the video element's own captureStream audio tracks
       * only if WebAudio setup fails. */
      try {
        var elements = [video];
        if (hasNarration) elements.push(els.narrationAudio);
        if (hasMusic) elements.push(els.musicAudio);
        var graph = ensureAudioGraph(elements);
        if (graph.ctx.state === 'suspended') await graph.ctx.resume();
        if (finished) return; // cancelled while starting audio
        setElementGain(video, style.muteOriginal ? 0 : 1);
        if (hasNarration) setElementGain(els.narrationAudio, style.narrationVolume);
        if (hasMusic) setElementGain(els.musicAudio, style.musicVolume);
        monitorGain.gain.setValueAtTime(0, graph.ctx.currentTime);
        tracks = tracks.concat(graph.stream.getAudioTracks());
        usedWebAudio = true;
      } catch (audioErr) {
        var capture = video.captureStream || video.mozCaptureStream;
        if (typeof capture === 'function') {
          var elStream = capture.call(video);
          tracks = tracks.concat(elStream.getAudioTracks());
        }
        // No audio track at all is still a valid (silent) export.
      }

      var mimeType = pickMimeType();
      var recorderOptions = {
        videoBitsPerSecond: canvas.width * canvas.height >= 1280 * 720 ? 8000000 : 5000000,
        audioBitsPerSecond: 128000
      };
      if (mimeType) recorderOptions.mimeType = mimeType;
      recorder = new MediaRecorder(new MediaStream(tracks), recorderOptions);

      recorder.ondataavailable = function (ev) {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };
      recorder.onerror = function (ev) {
        cancelled = true;
        showStatus('error', 'ဗီဒီယို ထုတ်ရာတွင် အမှား ဖြစ်သွားပါတယ်။ ထပ်ကြိုးစားကြည့်ပါ။ (Recording error' +
          (ev && ev.error && ev.error.message ? ': ' + ev.error.message : '') + ')');
        finish();
      };
      recorder.onstop = function () {
        var wasCancelled = cancelled;
        cleanup();
        if (wasCancelled) {
          if (!els.status.className) {
            showStatus('info', 'ထုတ်လုပ်မှုကို ရပ်လိုက်ပါပြီ။ (Export cancelled.)');
          }
          return;
        }
        var type = recorder.mimeType || mimeType || 'video/webm';
        var blob = new Blob(chunks, { type: type });
        if (!blob.size) {
          showStatus('error', 'ထုတ်ထားသော ဖိုင် ဗလာဖြစ်နေပါတယ်။ ထပ်ကြိုးစားကြည့်ပါ။ (The exported file was empty — please try again.)');
          return;
        }
        var ext = type.indexOf('mp4') !== -1 ? 'mp4' : 'webm';
        if (resultObjectUrl) URL.revokeObjectURL(resultObjectUrl);
        resultObjectUrl = URL.createObjectURL(blob);
        els.resultVideo.src = resultObjectUrl;
        els.downloadLink.href = resultObjectUrl;
        els.downloadLink.download = 'zippy-recap.' + ext;
        els.resultMeta.textContent =
          canvas.width + '×' + canvas.height + ' • ' + ext.toUpperCase() + ' • ' + fmtBytes(blob.size);
        els.resultSection.style.display = 'block';
        els.resultSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
        showStatus('ok', 'ပြီးပါပြီ။ အောက်မှာ ဒေါင်းလုဒ် လုပ်နိုင်ပါတယ်။ (Done — download your recap below.)');
      };

      /* Position everything, then play through in real time. */
      video.pause();
      els.narrationAudio.pause();
      els.musicAudio.pause();
      await seekTo(video, range.start);
      if (finished) return; // cancelled while seeking
      if (hasNarration) {
        // Align narration with the trim start of the original recording.
        try { els.narrationAudio.currentTime = range.start; } catch (e) { /* ignore */ }
      }
      if (hasMusic) {
        try { els.musicAudio.currentTime = 0; } catch (e) { /* ignore */ }
      }
      video.muted = false;
      video.volume = 1;
      drawFrame(canvas, ctx, style);

      recorder.start(1000); // 1s timeslices keep memory bounded on long clips

      var total = range.end - range.start;
      function frameLoop() {
        if (finished) return;
        drawFrame(canvas, ctx, style);
        var now = video.currentTime || range.start;
        updateProgress((now - range.start) / total, now, range.end);
        if (video.ended || now >= range.end - 0.03) {
          finish();
          return;
        }
        scheduleFrame();
      }
      function scheduleFrame() {
        if (typeof video.requestVideoFrameCallback === 'function') {
          rvfcId = video.requestVideoFrameCallback(function () { frameLoop(); });
        } else {
          rafId = requestAnimationFrame(frameLoop);
        }
      }
      // Watchdog: requestVideoFrameCallback stops firing once playback
      // ends/pauses, so also poll for the end condition.
      watchdog = setInterval(function () {
        if (finished) return;
        var now = video.currentTime || range.start;
        updateProgress((now - range.start) / total, now, range.end);
        if (video.ended || now >= range.end - 0.03) finish();
      }, 250);

      await video.play();
      if (finished) { // cancelled while starting playback
        try { video.pause(); } catch (e) { /* ignore */ }
        return;
      }
      if (hasNarration) {
        els.narrationAudio.play().catch(function () { /* narration is optional */ });
      }
      if (hasMusic) {
        els.musicAudio.play().catch(function () { /* music is optional */ });
      }
      if (!usedWebAudio) {
        showStatus('info', 'အသံကို ဗီဒီယိုမှ တိုက်ရိုက် ယူနေပါတယ် — ထုတ်နေစဉ် အသံ ကြားရနိုင်ပါတယ်။ (Using the video audio directly; you may hear it during export.)');
      }
      scheduleFrame();
    } catch (err) {
      finished = true;
      cleanup();
      showStatus('error', 'ဗီဒီယို ထုတ်လို့ မရပါ။ ထပ်ကြိုးစားကြည့်ပါ။ (Export failed' +
        (err && err.message ? ': ' + err.message : '') + ')');
    }
  }

  /* ---------------------------------------------------------- wiring */

  function init() {
    loadSettings();
    parseScript();
    clearStatus();

    /* Video picking: tap + drag/drop */
    els.dropZone.addEventListener('click', function () { els.videoFile.click(); });
    els.dropZone.addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter' || ev.key === ' ') {
        ev.preventDefault();
        els.videoFile.click();
      }
    });
    els.videoFile.addEventListener('change', function () {
      setVideoFile(els.videoFile.files && els.videoFile.files[0]);
      els.videoFile.value = ''; // allow re-picking the same file
    });
    ['dragenter', 'dragover'].forEach(function (name) {
      els.dropZone.addEventListener(name, function (ev) {
        ev.preventDefault();
        els.dropZone.classList.add('drag');
      });
    });
    ['dragleave', 'drop'].forEach(function (name) {
      els.dropZone.addEventListener(name, function (ev) {
        ev.preventDefault();
        els.dropZone.classList.remove('drag');
      });
    });
    els.dropZone.addEventListener('drop', function (ev) {
      var file = ev.dataTransfer && ev.dataTransfer.files && ev.dataTransfer.files[0];
      setVideoFile(file);
    });

    els.preview.addEventListener('loadedmetadata', function () {
      videoDuration = isFinite(els.preview.duration) ? els.preview.duration : 0;
      els.videoMeta.textContent =
        els.preview.videoWidth + '×' + els.preview.videoHeight +
        ' • ' + fmtClock(videoDuration) + ' (' + videoDuration.toFixed(1) + 's)';
      els.trimStart.value = '0';
      els.trimEnd.value = videoDuration ? videoDuration.toFixed(1) : '';
      parseScript(); // untimed lines now spread over the real duration
      updateOverlay();
    });
    els.preview.addEventListener('timeupdate', updateOverlay);
    els.preview.addEventListener('seeked', updateOverlay);
    els.preview.addEventListener('play', function () {
      // After an export the element's audio runs through the AudioContext;
      // make sure it is running so preview has sound.
      if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
      updateOverlay();
    });
    els.preview.addEventListener('pause', updateOverlay);
    els.preview.addEventListener('error', function () {
      if (videoObjectUrl) {
        showStatus('error', 'ဒီဗီဒီယိုကို browser မှာ ဖွင့်လို့ မရပါ။ MP4 (H.264) ဖိုင် သုံးကြည့်ပါ။ (This video cannot be played in the browser — try an MP4/H.264 file.)');
      }
    });

    /* Trim changes re-spread untimed lines */
    var trimTimer = null;
    [els.trimStart, els.trimEnd].forEach(function (input) {
      input.addEventListener('input', function () {
        clearTimeout(trimTimer);
        trimTimer = setTimeout(parseScript, 300);
      });
    });

    /* Script */
    var scriptTimer = null;
    els.script.addEventListener('input', function () {
      saveSettings();
      clearTimeout(scriptTimer);
      scriptTimer = setTimeout(parseScript, 250);
    });
    els.linesList.addEventListener('change', onLineTimeEdit);
    els.srtBtn.addEventListener('click', downloadSrt);

    /* Style + audio settings */
    [els.fontSize, els.subPosition, els.subColor, els.subBgToggle,
     els.subBgOpacity, els.muteOriginal, els.narrationVolume, els.musicVolume
    ].forEach(function (input) {
      input.addEventListener('input', function () {
        refreshStyleLabels();
        saveSettings();
        updateOverlay();
      });
      input.addEventListener('change', function () {
        refreshStyleLabels();
        saveSettings();
        updateOverlay();
      });
    });

    els.narrationFile.addEventListener('change', function () {
      setAudioFile('narration', els.narrationFile.files && els.narrationFile.files[0]);
    });
    els.musicFile.addEventListener('change', function () {
      setAudioFile('music', els.musicFile.files && els.musicFile.files[0]);
    });

    els.exportBtn.addEventListener('click', exportVideo);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
