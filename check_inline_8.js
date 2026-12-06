
(function () {
'use strict';
const C = window.RecapCore;
const PL = window.RecapPlan;     // v0.0.1: recap length · ZIPPY plan tags · clips fitted to the voice
const N = window.RecapNative || null;
const $ = id => document.getElementById(id);
const esc = v => String(v == null ? '' : v).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const call = (fn, ...a) => { try { if (N && typeof N[fn] === 'function') return N[fn](...a); } catch (e) { console.error(fn, e); } return undefined; };
window.onNaraTtsReady = () => { voiceList = []; try { updateLive(); } catch (e) {} };
const naraFileWaiters = Object.create(null);
window.onNaraTtsFileReady = (id, base64) => {
  const done = naraFileWaiters[id]; if (!done) return; delete naraFileWaiters[id];
  try { const raw = atob(base64), bytes = new Uint8Array(raw.length); for (let i=0;i<raw.length;i++) bytes[i] = raw.charCodeAt(i); done.resolve(new Blob([bytes], {type:'audio/wav'})); }
  catch (e) { done.reject(e); }
};
window.onNaraTtsFileError = (id, message) => { const done = naraFileWaiters[id]; if (done) { delete naraFileWaiters[id]; done.reject(new Error(message || 'Nara TTS failed')); } };
function naraSynthesize(text, voiceId, rate, pitch) {
  if (!window.ZippyTTS || typeof ZippyTTS.synthesizeToFile !== 'function') return Promise.reject(new Error('Android Nara TTS မရနိုင်ပါ'));
  const id = 'nara_' + Date.now() + '_' + Math.random().toString(36).slice(2,8);
  return new Promise((resolve,reject) => {
    const timer = setTimeout(() => { if (naraFileWaiters[id]) { delete naraFileWaiters[id]; reject(new Error('Nara TTS အချိန်ကျော်သွားပါတယ်')); } }, 120000);
    naraFileWaiters[id] = {resolve: blob => { clearTimeout(timer); resolve(blob); }, reject: err => { clearTimeout(timer); reject(err); }};
    try {
      const ok = ZippyTTS.synthesizeToFile(text,id,voiceId || '',Number(rate)||0,Number(pitch)||0);
      if (!ok) { clearTimeout(timer); delete naraFileWaiters[id]; reject(new Error('Nara TTS ကို စတင်မရပါ')); }
    } catch(e) { clearTimeout(timer); delete naraFileWaiters[id]; reject(e); }
  });
}
function naraSplitText(text, maxChars) {
  const paras = String(text || '').replace(/\r/g,'').split(/\n+/).map(x=>x.trim()).filter(Boolean), out=[];
  let cur='';
  const push = s => { if (s) out.push(s); };
  for (const para of paras) {
    const sentences = para.match(/[^။.!?]+[။.!?]?/g) || [para];
    for (let s of sentences) {
      s=s.trim(); if (!s) continue;
      if (s.length > maxChars) {
        if (cur) { push(cur); cur=''; }
        for (let i=0;i<s.length;i+=maxChars) push(s.slice(i,i+maxChars));
      } else if (!cur) cur=s;
      else if ((cur+' '+s).length <= maxChars) cur += ' '+s;
      else { push(cur); cur=s; }
    }
    if (cur) { push(cur); cur=''; }
  }
  return out;
}
async function naraSynthesizeLong(text, voiceId, rate, pitch, onProgress) {
  const chunks=naraSplitText(text,1800);
  if (!chunks.length) throw new Error('ဖတ်ရန် စာသား မရှိပါ');
  const wavs=[];
  for (let i=0;i<chunks.length;i++) {
    const b=await naraSynthesize(chunks[i],voiceId,rate,pitch);
    wavs.push(await b.arrayBuffer());
    if (onProgress) onProgress(i+1,chunks.length);
  }
  return new Blob([naraJoinWavs(wavs)],{type:'audio/wav'});
}
function naraJoinWavs(buffers) {
  const parsed=buffers.map(buf=>{
    const v=new DataView(buf), u8=new Uint8Array(buf);
    if (v.byteLength<44 || String.fromCharCode(...u8.slice(0,4))!=='RIFF' || String.fromCharCode(...u8.slice(8,12))!=='WAVE') throw new Error('Nara က WAV format မမှန်ပါ');
    let pos=12, fmt=null, data=null;
    while(pos+8<=v.byteLength) {
      const id=String.fromCharCode(...u8.slice(pos,pos+4)), size=v.getUint32(pos+4,true), start=pos+8;
      if (start+size>v.byteLength) throw new Error('WAV data ပျက်နေပါတယ်');
      if(id==='fmt ') fmt=u8.slice(start,start+size);
      if(id==='data') data=u8.slice(start,start+size);
      pos=start+size+(size&1);
    }
    if(!fmt||!data) throw new Error('WAV ထဲမှာ audio data မတွေ့ပါ');
    return {fmt,data};
  });
  const f0=parsed[0].fmt;
  if(parsed.some(x=>x.fmt.length!==f0.length || x.fmt.some((b,i)=>b!==f0[i]))) throw new Error('Nara WAV sample format မတူညီပါ');
  const total=parsed.reduce((n,x)=>n+x.data.length,0), out=new Uint8Array(12+8+f0.length+(f0.length&1)+8+total), v=new DataView(out.buffer);
  const write=(at,s)=>{for(let i=0;i<s.length;i++)out[at+i]=s.charCodeAt(i);};
  write(0,'RIFF'); v.setUint32(4,out.length-8,true); write(8,'WAVE');
  let p=12; write(p,'fmt '); v.setUint32(p+4,f0.length,true); out.set(f0,p+8); p+=8+f0.length+(f0.length&1);
  write(p,'data'); v.setUint32(p+4,total,true); p+=8;
  for(const x of parsed){out.set(x.data,p);p+=x.data.length;}
  return out;
}
window.naraSynthesize = naraSynthesize;
window.naraSynthesizeLong = naraSynthesizeLong;
/* 🐞 0.5.0 a page error → the app (one kind of error is sent once per phone · Zippy Admin › Reports) */
/* 🐞 0.16.3 where the app was when it happened — Android's WebView hides errors from plan_core.js · zippy_fx.js … as "Script error." (no file · no line) */
let lastAct = '';
function errCtx() { try { const P = typeof cur === 'function' ? cur() : null, on = id => { const e = document.getElementById(id); return !!(e && !e.hidden && e.offsetParent !== null); };
  return { act: lastAct, flow: P && P.flow || '', stage: P && P.stage || '', part: P ? P.pcur : -1, screens: ['editor', 'vos', 'trim', 'po', 'vb', 'ov'].filter(on).join(','), fair: P && P.fair || 0, len10: P && P.len10 || 0 }; } catch (x) { return {}; } }
window.addEventListener('error', e => { try { call('reportError', 'js', String(e.message || 'error'), JSON.stringify(Object.assign({ src: String(e.filename || '').split('/').pop(), line: e.lineno, col: e.colno, stack: String(e.error && e.error.stack || '').slice(0, 2000) }, errCtx()))); } catch (x) {} });
window.addEventListener('unhandledrejection', e => { try { const r = e.reason; call('reportError', 'js', 'promise: ' + String(r && r.message || r).slice(0, 300), JSON.stringify(Object.assign({ stack: String(r && r.stack || '').slice(0, 2000) }, errCtx()))); } catch (x) {} });
Object.assign(window.RecapFx.host, {
  srcWH: () => { const P = typeof cur === 'function' ? cur() : null; return P && P.video && P.video.w ? [P.video.w, P.video.h] : [1280, 720]; },
  changed: () => { try { save(); } catch (e) {} }, L: my => my, toast: m => { try { toast(m); } catch (e) {} }
});
window.addEventListener('resize', () => { try { if (!$('editor').hidden) RecapFx.layout(); } catch (e) {} });
const sgn = r => (r > 0 ? '+' : '') + r + '%';
const clone = o => JSON.parse(JSON.stringify(o));
const mbs = b => b >= 1073741824 ? (b / 1073741824).toFixed(1) + ' GB' : Math.max(0, Math.round(b / 1048576)) + ' MB';

/* ───────── state: {v:3, cur, projects:[…]} in state.json (browser: localStorage) ───────── */
const CUT_MIN = 10, CUT_SPEED = 2;     // 0.4.0: the app decides how the movie goes to the AI (Gemini Free and Pro both fine)
const PDEF = { target: 12, partMin: CUT_MIN, speed: CUT_SPEED, parts: [], pcur: 0, voice: 'my-MM-NilarNeural', rate: 0, pitch: 0, bg: 0, short: 720,
  codec: 'auto', out: null, stage: 'idle', ask: '', msgs: [], slow: 0.5 };
function makeProject(seed) {
  const id = 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
  const n = (S && S.projects ? S.projects.length : 0) + 1;
  return Object.assign(clone(PDEF), { id, name: 'Recap ' + n, made: Date.now(), upd: Date.now(), video: null,
    voice: (S && S.lastVoice) || PDEF.voice, codec: (S && S.lastCodec) || 'auto', lang: (S && S.lastLang) || 'my',
    pitch: (S && S.lastPitch) || 0, bg: S && S.lastBg != null ? S.lastBg : 0, voiceOk: false, fair: (S && S.lastFair) || 90 }, seed || {});
}
let S = null;
function load() {
  let raw = call('loadState');
  if (raw === undefined) try { raw = localStorage.getItem('recap_state'); } catch (e) {}
  let s = null; try { s = JSON.parse(raw || 'null'); } catch (e) {}
  if (s && s.v === 3 && Array.isArray(s.projects) && s.projects.length) return s;
  S = { v: 3, cur: '', projects: [], seq: 1 };
  if (s && s.v === 2 && s.video) {                                     // 0.2.0 → one project
    const all = (s.parts || []).length && s.parts.every(p => p.blocks && p.blocks.length);
    const P = makeProject({ name: String(s.video.name || 'Recap 1').replace(/\.[^.]+$/, '').slice(0, 40), video: s.video,
      target: s.target || 12, partMin: s.partMin || 20, speed: s.speed || 2, parts: s.parts || [], pcur: s.cur || 0,
      voice: s.voice || PDEF.voice, rate: s.rate || 0, bg: s.bg == null ? 0.12 : s.bg, short: s.short || 720, codec: s.codec || 'auto',
      out: s.out || null, stage: s.out ? 'done' : all ? 'ready' : 'part' });
    P.msgs.push({ id: S.seq++, t: Date.now(), who: 'bot', text: '📦 0.2.0 မှာ လုပ်ထားတာတွေ ဒီ project ထဲ ရောက်ပြီ 👍', card: { type: 'video' } });
    S.projects.push(P); S.cur = P.id;
  }
  return S;
}
S = load();
let saveT = 0;
function write() { const j = JSON.stringify(S); if (N) call('saveState', j); else try { localStorage.setItem('recap_state', j); } catch (e) {} }
function save() { clearTimeout(saveT); saveT = setTimeout(write, 300); }
function saveNow() { clearTimeout(saveT); write(); }
document.addEventListener('visibilitychange', () => { if (document.hidden) saveNow(); });
const cur = () => S.projects.find(p => p.id === S.cur) || S.projects[0];
const proj = id => S.projects.find(p => p.id === id);

let toastT = 0;
function toast(m) { const t = $('toast'); t.textContent = m; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 2600); }

/* ───────── parts ───────── */
/** 0.0.9 ✂ the movie without the ads / intro at the start and the credits at the end ([a, b] · whole movie when not trimmed) */
const trimOf = P => { const d = P.video ? +P.video.dur || 0 : 0, t = P.trim; return t && t.b > t.a && t.b - t.a >= 60 ? { a: Math.max(0, t.a), b: Math.min(d, t.b) } : { a: 0, b: d }; };
const movieLen = P => { const t = trimOf(P); return Math.max(0, t.b - t.a); };
const parts = P => { if (P && P.flow === 'book') return (P.parts || []).map((_, i) => ({ i, start: 0, end: 0 })); if (!P.video) return []; const t = trimOf(P); return C.planParts(t.b - t.a, P.partMin).map(x => ({ i: x.i, start: +(x.start + t.a).toFixed(3), end: +(x.end + t.a).toFixed(3) })); };
function syncParts(P) {
  const ps = parts(P);
  while (P.parts.length < ps.length) P.parts.push({ reply: '', blocks: [], names: '', ai: null, saved: false, warnings: [] });
  if (P.parts.length > ps.length) P.parts.length = ps.length;
  P.pcur = Math.max(0, Math.min(P.pcur || 0, Math.max(0, ps.length - 1)));
}
const hasBlocks = p => !!(p && p.blocks && p.blocks.length);
/** 0.22.0 the parts still without their story (edit plan / lines) — while there are some, a finished video means "go on", not "the next movie" */
const partsLeft = P => (P.parts || []).map((q, k) => (q.plan && q.plan.length) || hasBlocks(q) ? -1 : k).filter(k => k >= 0);
const doneCount = P => P.parts.filter(hasBlocks).length;
const allDone = P => P.parts.length > 0 && P.parts.every(hasBlocks);
const tot = P => C.totals(P.parts.map(p => p.blocks), P.rate);
function partSec(P, p) {
  if (p && p.plan && p.plan.length) return planKeys(p).filter(x => x.text).reduce((a, x) => { const v = lineVoice(P, p, x.key); return a + (v ? v.sec : C.narrSeconds(x.text, P.rate)) + PL.LEAD + PL.TAIL; }, 0);
  return (p.blocks || []).reduce((a, b) => a + C.narrSeconds(b.text, P.rate) + C.TAIL, 0);
}
/** v0.0.2 every voice of a part: narration "k" and its TALKs "k.j" */
function planKeys(p) {
  const out = [];
  (p.plan || []).forEach((ln, k) => { out.push({ key: String(k), text: ln.text }); (ln.talks || []).forEach((t, j) => out.push({ key: k + '.' + j, text: t.text })); });
  return out;
}
function keyText(p, key) { const [k, j] = String(key).split('.'), ln = p.plan && p.plan[+k]; return !ln ? '' : j == null ? ln.text : ((ln.talks || [])[+j] || {}).text || ''; }
/** 🎙 a voice, only while its text · voice · speed · tone are still the same */
/** 🎙 0.2.8 your own lines run on as one take: the gap between two of them is ~0.15 s (TTS lines keep 0.35 s) —
    the line's time is 0.2 s shorter than its voice, and the voice still ends 0.05 s before the line does */
const VO_JOIN = 0.2;
/** 🎙 0.1.9 a take from the Voice Over Studio, only while the line's text is still the same */
function voRecOf(P, p, key) { const r = p && p.rec && p.rec[key]; return r && r.path && r.text === keyText(p, key) ? r : null; }
/** 🎙 a recorded line → its phrases' real lengths (PL.pauseShares) · null = estimate as before */
function recShares(P, p, key, ph, sec) {
  const r = voRecOf(P, p, key); if (!r || !Array.isArray(r.pauses) || !r.pauses.length || !ph || ph.length < 2) return null;
  const f = P.voFx && r.fx && r.fx[P.voFx], scale = f && f.sec > 0 && r.sec > 0 ? f.sec / r.sec : 1;   // an effect may stretch it a little
  return PL.pauseShares(ph, sec, r.pauses, scale);
}
function lineVoice(P, p, key) {
  const r = voRecOf(P, p, key);                                   // your own voice first (with the chosen effect)
  if (r) { const f = P.voFx && r.fx && r.fx[P.voFx], j = s => Math.max(0.3, +(s - VO_JOIN).toFixed(3)); return f && f.path ? { path: f.path, sec: j(f.sec), rec: true } : { path: r.path, sec: j(r.sec), rec: true }; }
  const v = p.pv && p.pv[key];
  return v && v.text === keyText(p, key) && v.voice === P.voice && v.rate === P.rate && v.pitch === (P.pitch || 0) ? v : null;
}
/* ⏱ 0.13.0 how long the recap is — 10 minutes of video → 7 · 6 · 5 · 4 · 3 minutes (🅰 🅱 🅳 🅵 · 🅲 Dub always translates every line)
   P.len10 = the choice (0 = the flow's own: 🅰 🤖 Auto from the movie length · 🅱 ~7′ · 🅳 ~5′ · 🅵 ~3.5′) · each flow remembers its last choice */
const LEN10 = [7, 6, 5, 4, 3];
const lenKey = P => isStory(P) ? (P.style === 'dub' ? 'dub' : 'story') : isCartoon(P) ? 'cartoon' : isWork(P) ? 'work' : 'real';
const lenCan = P => !!P && !isBook(P) && lenKey(P) !== 'dub';
const lenPick = P => lenCan(P) && LEN10.includes(+P.len10) ? +P.len10 : 0;
/** the share of the movie that is told (0 = 🅰 Auto: PL.recapMinutes) */
function flowRatio(P) {
  const v = lenPick(P); if (v) return v / 10;
  return isStory(P) ? storyRatio(P) : isCartoon(P) ? PL.CARTOON_RATIO : isWork(P) ? PL.WORK_RATIO : 0;
}
function lenMins(P, sec) { const r = flowRatio(P); return r ? Math.max(1, Math.round(sec * r / 60)) : PL.recapMinutes(sec); }
const lenNow = P => lenPick(P) || (flowRatio(P) ? Math.round(flowRatio(P) * 10) : 0);     // the chip that is lit (0 = 🤖 Auto)
function lenChipsHtml(P, attr) {
  const now = lenPick(P), auto = lenKey(P) === 'real';
  return (auto ? [[0, '🤖 Auto']] : []).concat(LEN10.map(v => [v, v + '′'])).map(([v, t]) => `<button type="button" ${attr}="${v}" class="${(v === now) || (!now && !auto && v === lenNow(P)) ? 'on' : ''}">${t}</button>`).join('');
}
function lenLabel(P) { const v = lenPick(P); return v ? `10′ → ${v}′` : lenKey(P) === 'real' ? '🤖 Auto' : `10′ → ~${(flowRatio(P) * 10).toFixed(flowRatio(P) * 10 % 1 ? 1 : 0)}′`; }
const lenChips = P => lenCan(P) ? (lenKey(P) === 'real' ? [ch(lenPick(P) ? '🤖 Auto' : '✓ 🤖 Auto', 'len:0')] : []).concat(LEN10.map(v => ch(`${v === lenPick(P) ? '✓ ' : ''}${v}′`, 'len:' + v))) : [];
function setLen(P, v, quiet) {
  if (!lenCan(P)) return; v = LEN10.includes(+v) ? +v : 0;
  P.len10 = v; S.lastLen = Object.assign({}, S.lastLen, { [lenKey(P)]: v });
  if (P.video) P.target = lenMins(P, movieLen(P));
  save(); updateLive();
  if (quiet) return;
  const made = (P.parts || []).some(p => p.reply || hasBlocks(p));
  bot(`⏱ ${lenLabel(P)} · Recap ≈ **${P.target} မိနစ်**` + (made ? '\nℹ ရပြီးသား AI အဖြေတွေ မပြောင်း — 📋 Prompt ပြန်ကူးပြီး Gemini chat အသစ်မှာ ထည့်ပါ' : ''), null, null, P);
}
/** v0.0.1 ④ this part's narration target, nudged by what the parts before really came to */
function partTargetP(P, i) {
  const ps = parts(P); let done = 0;
  for (let k = 0; k < i; k++) { if (!hasBlocks(P.parts[k])) { done = null; break; } done += partSec(P, P.parts[k]); }
  const r = flowRatio(P);
  if (r) return (ps[i].end - ps[i].start) * r;
  return PL.partTarget(ps, i, movieLen(P), i ? done : null);
}
/** v0.0.1: plan lines → blocks (the 🎬 render and the cards still use blocks) */
function planSync(P, i) {
  const p = P.parts[i], pt = parts(P)[i]; if (!p || !p.plan || !pt) return;
  // the 🎬 export (0.4 RecapJob) still cuts one piece per line: the range, with the TALK words read after the narration
  p.blocks = p.plan.filter(ln => ln.text || (ln.talks || []).some(t => t.text)).map(ln => ({ from: ln.times[0], to: +Math.min(pt.end, Math.max(ln.times[0] + 2, ln.times[1])).toFixed(2),
    text: [ln.text].concat((ln.talks || []).map(t => t.text)).filter(Boolean).join(' ') }));
}
function partState(P, i) {
  const p = P.parts[i]; if (!p) return '';
  if (hasBlocks(p)) { const want = partTargetP(P, i); return Math.abs(partSec(P, p) - want) / Math.max(1, want) > 0.35 ? 'warn' : 'done'; }
  return p.ai ? 'file' : '';
}
function prevContext(P, i) {
  let names = '', tail = '';
  for (let k = i - 1; k >= 0; k--) {
    const p = P.parts[k];
    if (!names && p.names) names = p.names;
    if (!tail && hasBlocks(p)) tail = p.blocks.slice(-2).map(b => b.text).join(' ');
    if (names && tail) break;
  }
  if (tail.length > 260) tail = '…' + tail.slice(-260);
  return { names, tail };
}
/** 0.3.2 🅰 part 2 … goes on in the same Gemini chat → the short prompt (the rules are already in that chat) */
const sameChat = (P, i) => i > 0 && !isCartoon(P) && !isStory(P) && !isWork(P) && P.sameChat !== false;
function promptFor(P, i, full) {
  const ps = parts(P), ctx = prevContext(P, i);
  const lang = P.lang || 'my';
  if (!full && sameChat(P, i)) { const sec = partTargetP(P, i); return PL.buildNextPrompt({ part: ps[i], parts: ps, movieSec: movieLen(P), lines: PL.linesFor(sec), seconds: sec, speed: P.speed, prevTail: ctx.tail, names: ctx.names, lang, ratio: lenPick(P) / 10 }); }
  if (isCartoon(P)) { const sec = partTargetP(P, i); return PL.buildCartoonPrompt({ part: ps[i], parts: ps, movieSec: movieLen(P), lines: PL.linesFor(sec), seconds: sec, speed: P.speed, prevTail: ctx.tail, names: ctx.names, lang, ratio: lenPick(P) / 10 }); }
  if (isWork(P)) { const sec = partTargetP(P, i); return PL.buildWorkPrompt({ part: ps[i], parts: ps, movieSec: movieLen(P), lines: PL.linesFor(sec), seconds: sec, speed: P.speed, prevTail: ctx.tail, names: ctx.names, lang, style: 'doc', ratio: lenPick(P) / 10 }); }
  if (isStory(P)) { const pt = ps[i]; return SC.build(P.style || 'dialogue', lang, pt.end - pt.start, P.speed, lenPick(P) / 10) + (ctx.names ? `\n\nNames already used in the parts before (spell them exactly the same): ${ctx.names}` : ''); }
  const sec = partTargetP(P, i);
  return PL.buildPrompt({ part: ps[i], parts: ps, movieSec: movieLen(P), lines: PL.linesFor(sec), seconds: sec, speed: P.speed, prevTail: ctx.tail, names: ctx.names, lang, ratio: lenPick(P) / 10 });
}

/* ───────── jobs that outlive a project switch ───────── */
let aiJob = null;          // {pid, i, pct}
let saveJob = null;        // {pid, i}
let buildPid = null, buildPct = 0, buildText = '', stopSure = 0;
const building = () => !!buildPid;

function step(P) { if (buildPid === P.id) return 'render'; return P.stage || 'idle'; }
function nextOf(P, i) { const p = P.parts[i]; return !p ? '' : hasBlocks(p) ? 'done' : !p.ai ? 'make' : !p.saved ? 'save' : 'paste'; }
function stepText(P) {
  const st = step(P), ps = parts(P);
  if (st === 'idle') return P.flow || P.video ? (isStory(P) ? (P.style === 'dub' ? '🅲 ' : '🅱 ') : isCartoon(P) ? '🅳 ' : isWork(P) ? '🅵 ' : '🅰 ') + (isCartoon(P) ? 'ကာတွန်း video ရွေးပါ' : isWork(P) ? 'လုပ်ပုံ video ရွေးပါ' : 'ဇာတ်ကား video ရွေးပါ') : '🔀 Flow ရွေးပါ';
  if (st === 'video') return '✂ ရှေ့က intro / နောက်က စာတန်း ဖြတ်ပါ';
  if (st === 'part') {
    const i = P.pcur, nx = nextOf(P, i);
    return `Part ${i + 1}/${ps.length} — ` + ({ make: '✂ AI ဖိုင်လုပ်ပါ', save: '💾 Save + 📋 Prompt နှိပ်ပါ', paste: 'AI အဖြေကို ကော်ပီပြီး ဒီမှာ ပို့ပါ', done: 'ပြီးပြီ · နောက်အပိုင်း ဆက်ပါ' }[nx] || '');
  }
  if (st === 'voice') return '🎙 အသံ ရွေးပါ';
  if (st === 'ready') return '🎬 ထုတ်ဖို့ အဆင်သင့် · ' + C.mmss(tot(P).est);
  if (st === 'render') return `🎬 ထုတ်နေတယ် ${Math.floor(buildPct)}%`;
  return '✓ Recap ရပြီ — 💾 Gallery သိမ်းပါ';
}

/* ───────── chat brain (zippy_recap_chat.json · same matcher as Zippy_Chat) ───────── */
let ZI = Array.isArray(window.ZR_INTENTS) ? window.ZR_INTENTS : [];
if (!ZI.length) try { const x = new XMLHttpRequest(); x.open('GET', 'zippy_recap_chat.json', true); x.onload = () => { try { const d = JSON.parse(x.responseText); ZI = d.intents || []; } catch (e) {} }; x.send(); } catch (e) {}
const zcLight = s => String(s || '').normalize('NFC').replace(/[​-‍﻿]/g, '').replace(/[၀-၉]/g, d => String(d.charCodeAt(0) - 0x1040)).trim();
const zcNorm = s => zcLight(s).toLowerCase().replace(/[!?.,၊။"'“”‘’()\[\]{}…*#@:;\/\\|]+/g, ' ').replace(/\s+/g, ' ').trim();
const zcCompact = s => s.replace(/\s+/g, ''), zcLatin = s => /^[a-z0-9 ]+$/.test(s);
function zcLev(a, b) { if (a === b) return 0; const m = a.length, n = b.length; if (!m || !n) return m || n; let p = Array.from({ length: n + 1 }, (_, i) => i); for (let i = 1; i <= m; i++) { const c = [i]; for (let j = 1; j <= n; j++) c[j] = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); p = c; } return p[n]; }
function zcPhrase(msgN, msgC, ph) {
  const pn = zcNorm(ph), pc = zcCompact(pn); if (!pc) return 0; if (msgC === pc) return 1;
  const toks = msgN.split(' ');
  if (zcLatin(pn) && pc.length <= 3) return toks.includes(pn) ? (toks.length === 1 ? 1 : 0.7 + 0.2 / toks.length) : 0;
  let s = 0; if (msgC.includes(pc)) s = Math.max(s, 0.72 + 0.26 * (pc.length / msgC.length));
  if (pc.includes(msgC) && msgC.length >= 3) s = Math.max(s, 0.35 + 0.4 * (msgC.length / pc.length));
  const mx = Math.max(pc.length, msgC.length); if (mx <= 40) { const sim = 1 - zcLev(msgC, pc) / mx; if (sim > 0.6) s = Math.max(s, sim * 0.92); }
  if (zcLatin(pn) && pn.includes(' ')) { const pt = pn.split(' '), hit = pt.filter(t => toks.includes(t)).length; s = Math.max(s, 0.8 * hit / new Set([...pt, ...toks]).size); }
  return s;
}
function zcMatch(text, st) {
  const n = zcNorm(text), c = zcCompact(n), cands = [];
  for (const it of ZI) {
    if (!it || !it.id) continue; const w = it.when; if (w && w.length && !w.includes('*') && !w.includes(st)) continue;
    let best = 0, ph = ''; for (const p of it.say || []) { const s = zcPhrase(n, c, p); if (s > best) { best = s; ph = p; } }
    if (best > 0) { if (w && w.length && !w.includes('*')) best += 0.04; cands.push({ it, score: best, ph }); }
  }
  cands.sort((a, b) => b.score - a.score);
  const win = cands[0] && cands[0].score >= 0.62 ? cands[0] : null;
  return { cands, win, sug: win ? [] : cands.filter(x => x.score >= 0.38 && (x.it.say || []).length).slice(0, 3) };
}
window.ZippyRecapMatch = (t, st) => { const r = zcMatch(t, st || step(cur())); return { win: r.win && r.win.it.id, score: r.win && +r.win.score.toFixed(3) }; };
function unknown(text) { try { const k = 'zippy_recap_unknown', a = JSON.parse(localStorage.getItem(k) || '[]'); a.unshift({ t: Date.now(), x: String(text).slice(0, 120), s: step(cur()) }); localStorage.setItem(k, JSON.stringify(a.slice(0, 150))); } catch (e) {} }
function fill(s, P) {
  const v = voiceOf(P.voice);
  const map = { name: P.name, step: step(P), stepText: stepText(P), target: P.target, voice: v ? v.mm : '', parts: parts(P).length, done: doneCount(P) };
  return String(s).replace(/\{(\w+)\}/g, (x, k) => map[k] != null ? map[k] : x);
}

/* ───────── messages ───────── */
function post(P, m) {
  m.id = S.seq = (S.seq || 1) + 1; m.t = Date.now();
  P.msgs.push(m); if (P.msgs.length > 160) P.msgs.splice(0, P.msgs.length - 160);
  P.upd = Date.now(); save();
  if (P === cur()) appendMsg(m);
}
const bot = (text, chips, card, P) => post(P || cur(), { who: 'bot', text: text || '', chips: chips || null, card: card || null });
const me = (text, P) => post(P || cur(), { who: 'me', text });
const ch = (l, d, pri) => ({ l, do: d, pri: !!pri });
const chSay = (l, say) => ({ l, say });
function fmt(t) { return esc(t).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>'); }

function msgHtml(m, last) {
  let h = '';
  if (m.text) h += `<div class="bub">${fmt(m.text)}</div>`;
  if (m.card) h += `<div class="live" data-card="${esc(m.card.type)}" data-i="${m.card.i == null ? '' : m.card.i}">${cardInner(cur(), m.card)}</div>`;
  if (m.chips && m.chips.length) h += `<div class="chips">${m.chips.map((c, k) => `<button class="chip${c.pri ? ' pri' : ''}" data-m="${m.id}" data-k="${k}">${esc(c.l)}</button>`).join('')}</div>`;
  return `<div class="msg ${m.who}${last ? '' : ' old'}" data-id="${m.id}">${h}</div>`;
}
function renderChat() {
  const P = cur(), box = $('chat');
  let lastBot = -1; P.msgs.forEach((m, k) => { if (m.who === 'bot' && m.chips) lastBot = k; });
  let day = '', h = '';
  P.msgs.forEach((m, k) => {
    const d = new Date(m.t).toLocaleDateString(); if (d !== day) { day = d; h += `<div class="day">${esc(d)}</div>`; }
    h += msgHtml(m, k >= lastBot);
  });
  box.innerHTML = h;
  box.scrollTop = box.scrollHeight;
  if (hasDh(P)) { dhOneCard(); setTimeout(() => { dhPreview(P); dhSpAnim(); if (edOpen() && ED.pid === P.id) edRefresh(); }, 0); }
  glowNext();
}
/* ✨ 0.14.0 the ONE thing to tap now — a slow gold glow (newest first: the ★ chip of the newest question,
   else the gold step button of a live card) · goes away when tapped (the chat re-draws) · still border when the phone asks for less motion */
function glowNext() {
  const box = $('chat'); if (!box) return;
  box.querySelectorAll('.nx').forEach(e => e.classList.remove('nx'));
  const msgs = [...box.querySelectorAll('.msg.bot')].reverse();
  for (const m of msgs) {
    const c = !m.classList.contains('old') && m.querySelector('.chips .chip.pri');
    const b = m.querySelector('.live .do.now .btn.gold:not([disabled])') || m.querySelector('.live .btn.gold:not([disabled])');
    const el = c || b; if (el) { el.classList.add('nx'); return; }
  }
}
function appendMsg(m) {
  const box = $('chat');
  if (m.who === 'bot' && m.chips) box.querySelectorAll('.msg').forEach(e => e.classList.add('old'));
  box.insertAdjacentHTML('beforeend', msgHtml(m, true));
  if (m.card && m.card.type === 'dhamma') { dhOneCard(); setTimeout(() => { dhPreview(cur()); dhSpAnim(); }, 0); }
  box.scrollTop = box.scrollHeight; glowNext();
  requestAnimationFrame(() => { box.scrollTop = box.scrollHeight; });     // again once the card has its real height
  renderHead();
}
function updateLive() {
  const P = cur();
  document.querySelectorAll('#chat .live').forEach(el => {
    const i = el.dataset.i === '' ? undefined : +el.dataset.i;
    el.innerHTML = cardInner(P, { type: el.dataset.card, i });
  });
  if (hasDh(P)) { dhOneCard(); setTimeout(() => { dhPreview(P); dhSpAnim(); if (edOpen() && ED.pid === P.id) edRefresh(); }, 0); }
  glowNext();
  renderHead();
}

/* ───────── live cards ───────── */
const ARC = 251.3;
function cardInner(P, c) {
  const v = P.video;
  if (c.type === 'book') return bookCardHtml(P);
  if (c.type === 'dhamma') return dhCardHtml(P);
  if (c.type === 'vimp') return vimpCardHtml(P, c.i);
  if (c.type === 'yt') return ytCard(c.i);
  if (c.type === 'yteng') return ytEngCard(c.i);
  if (c.type === 'flow') {
    const on = f => (f === 'real' || f === 'cartoon' || f === 'work' ? P.flow === f : P.flow === 'story' && ((P.style === 'dub') === (f === 'dub'))) ? ' on' : '';
    return `<div class="card flowc"><div class="flows">
      <button class="fl${on('real')}" data-do="flow:real"><img src="flow_real.webp" alt="Real Recap Flow" loading="lazy"><span class="ft"><b>🅰 Real Recap</b></span></button>
      <button class="fl${on('story')}" data-do="flow:story"><img src="flow_story.webp" alt="ဇာတ်လမ်းတစ်ခုလုံးပြော recap" loading="lazy"><span class="ft"><b>🅱 ဇာတ်လမ်းတစ်ခုလုံးပြော</b></span></button>
      <button class="fl${on('dub')}" data-do="flow:dub"><img src="flow_dub.webp" alt="စကားပြော dub style recap" loading="lazy"><span class="ft"><b>🅲 စကားပြော Dub</b></span></button>
      <button class="fl${on('cartoon')}" data-do="flow:cartoon"><img src="flow_cartoon.webp" alt="Hindi cartoon မြန်မာ style flow" loading="lazy"><span class="ft"><b>🅳 Hindi cartoon</b></span></button>
      <button class="fl${P.flow === 'book' ? ' on' : ''}" data-do="flow:book"><img src="flow_book.webp" alt="Audio Book flow" loading="lazy"><span class="ft"><b>🅴 Audio Book</b></span></button>
      <button class="fl${on('work')}" data-do="flow:work"><img src="flow_work.webp" alt="Workflow Process flow" loading="lazy"><span class="ft"><b>🅵 Workflow Process</b></span></button>
      <button class="fl${P.flow === 'dhamma' ? ' on' : ''}" data-do="flow:dhamma"><img src="flow_dhamma.webp" alt="တရားတော် content one click" loading="lazy"><span class="ft"><b>🅶 တရားတော်</b></span></button>
    </div><button class="btn sm lgPill" data-do="lang_pick">🌐 ပြောမယ့်ဘာသာ · <b>${esc(langOf(P).label)}</b></button></div>`;
  }
  if (c.type === 'aidone') {
    const p = P.parts[c.i]; if (!p || !p.ai) return '';
    const pr = promptFor(P, c.i);
    return `<div class="card aid"><div class="ch"><b>✓ Part ${c.i + 1}</b><span class="small dim">${p.ai.mb} MB${p.ai.timecode === false ? ' · ⚠ ⏱' : ''}</span></div>
      <button class="pbox" data-do="copy_prompt:${c.i}" aria-label="Copy prompt"><span>${esc(pr.slice(0, 160))}</span><i>📋</i></button>
      ${sameChat(P, c.i) ? `<div class="small dim samechat">💬 Gemini chat အဟောင်းထဲမှာ ဆက်ရေးမယ့် prompt · <button class="lnk" data-do="copy_full:${c.i}">📝 chat အသစ်အတွက် အပြည့်</button></div>` : ''}
      <button class="btn gold" data-do="save_ai:${c.i}">💾 Video Save${p.saved ? ' ✓' : ''}</button></div>`;
  }
  if (c.type === 'video') {
    if (!v) return '';
    return `<div class="card"><div class="ch"><b>🎞 ${esc(v.name)}</b></div><div class="facts"><span>⏱ ${C.mmss(v.dur)}</span><span>${v.w}×${v.h}</span>${v.size ? `<span>${mbs(v.size)}</span>` : ''}${v.audio ? '' : '<span>🔇</span>'}<span>🎯 ${P.target}'</span><span>✂ ${P.partMin}' · ${P.speed}×</span></div></div>`;
  }
  if (c.type === 'part') {
    const ps = parts(P), i = c.i, pt = ps[i], p = P.parts[i];
    if (!pt || !p) return '';
    const busy = aiJob && aiJob.pid === P.id && aiJob.i === i, made = !!p.ai, done = hasBlocks(p);
    const keys = p.plan ? planKeys(p) : [], vmade = keys.filter(x => lineVoice(P, p, x.key)).length, vdone = keys.length > 0 && vmade === keys.length;
    const st = p.video ? 6 : vdone ? 5 : done ? 4 : !made ? 1 : !p.saved ? 2 : 3, k = n => st > n ? ' ok' : st === n ? ' now' : '';
    const nrep = (p.replies || []).length;
    const want = C.partBudget(pt, movieLen(P), P.target);
    return `<div class="card${st < 4 ? ' gold' : ''}">
      <div class="ch"><b>Part ${i + 1} <span class="dim">/ ${ps.length}</span></b><span class="small dim">${C.tc(pt.start)} – ${C.tc(pt.end)} · ≈ ${C.mmss(want)}</span></div>
      <div class="do${k(1)}"><span class="n">1</span><div class="t"><b>✂ AI ဖိုင်</b><small id="aip-${P.id}-${i}">${busy ? `လုပ်နေတယ် ${aiJob.pct || 0}%` : made ? `✓ ${p.ai.mb} MB · 360p · ${P.speed}×${p.ai.timecode === false ? ' · ⚠ အချိန်မပါ' : ' · ⏱'}` : `360p · 2 fps · ${P.speed}×`}</small>${busy ? `<div class="bar1"><i id="aib-${P.id}-${i}" style="width:${aiJob.pct || 0}%"></i></div>` : ''}</div>
        <div class="a">${busy ? '' : `<button class="btn sm${st === 1 ? ' gold' : ''}" data-do="make_ai" data-i="${i}">${made ? '↻' : '✂'}</button>`}</div></div>
      <div class="do${k(2)}"><span class="n">2</span><div class="t"><b>💾 Save + 📋 Prompt</b><small>${p.saved ? '✓ Download/Zippy_Recap_AI' : ''}</small></div>
        <div class="a"><button class="btn sm${st === 2 ? ' gold' : ''}" data-do="save_ai" data-i="${i}"${made ? '' : ' disabled'}>💾</button></div></div>
      <div class="do${k(3)}"><span class="n">3</span><div class="t"><b>📥 AI အဖြေ</b><small>${done ? `✓ ${p.blocks.length} ကြောင်း · ${C.mmss(partSec(P, p))}` : ''}</small></div>
        <div class="a"><button class="btn sm${st === 3 ? ' gold' : ''}" data-do="paste_reply" data-i="${i}">📋</button>${nrep > 1 ? `<button class="btn sm" data-do="replies:${i}" title="ယခင် AI အဖြေ">↩ ${nrep}</button>` : ''}</div></div>
      ${p.plan ? `<div class="do${k(4)}"><span class="n">4</span><div class="t"><b>🎙 အသံ</b><small>${vdone ? `✓ ${keys.length} ခု · ⏱ ${C.mmss(partSec(P, p))}` : `${vmade}/${keys.length} ခု`}</small></div>
        <div class="a"><button class="btn sm" data-do="vimp:${i}" title="AI အသံဖိုင်">📁</button><button class="btn sm${st === 4 ? ' gold' : ''}" data-do="plan_voice:${i}">🎙</button>${vmade ? `<button class="btn sm" data-do="voice_redo:${i}" title="အကုန် ပြန်ထုတ်">↻</button>` : ''}</div></div>
      <div class="do${k(5)}"><span class="n">5</span><div class="t"><b>🎬 Video</b><small>${p.video ? `✓ ${C.mmss(p.video.sec)} · ${p.video.mb} MB` : ''}</small></div>
        <div class="a">${p.video ? `<button class="btn sm" data-do="part_play:${i}">▶</button>` : ''}<button class="btn sm${st === 5 ? ' gold' : ''}" data-do="plan_render:${i}">🎬</button></div></div>
      <div class="row"><button class="btn sm" data-do="edit_part:${i}">✏️ ပြင်</button><button class="btn sm" data-do="plan_play:${i}">▶ ကြည့်</button></div>` : ''}
    </div>`;
  }
  if (c.type === 'cut') {
    const i = c.i, p = P.parts[i], pt = parts(P)[i]; if (!p || !pt) return '';
    const busy = aiJob && aiJob.pid === P.id && aiJob.i === i;
    if (busy) {
      const pct = aiJob.pct || 0;
      return `<div class="card gold cut" data-cut="${P.id}-${i}"><div class="ch"><b>✂ Part ${i + 1} AI ဖိုင် လုပ်နေတယ်</b></div>
        <div class="big"><b class="cpct">${pct ? pct + '%' : '⏳'}</b><span class="small mute">${C.tc(pt.start)} – ${C.tc(pt.end)} · 360p · 2 fps · ${P.speed}×</span></div>
        <div class="bar2${pct ? '' : ' wait'}"><i class="cbar" style="width:${pct}%"></i></div>
        <div class="meta"><span class="cel">${cutTimes(aiJob).el}</span><span class="ceta">${cutTimes(aiJob).eta}</span></div>
        </div>`;
    }
    if (p.ai) return `<div class="card cut"><div class="ch"><b>✓ Part ${i + 1} AI ဖိုင် ရပြီ</b><span class="small ok">${p.ai.mb} MB</span></div><div class="bar2"><i style="width:100%"></i></div></div>`;
    return `<div class="card cut dim small">✂ Part ${i + 1} — ရပ်သွားတယ် / မထွက်ဘူး</div>`;
  }
  if (c.type === 'lines') {
    const i = c.i, p = P.parts[i], pt = parts(P)[i];
    if (!p || !pt || !hasBlocks(p)) return '<div class="card dim small">(ဒီအပိုင်းရဲ့ ဇာတ်ကြောင်း မရှိတော့ပါ)</div>';
    const want = partTargetP(P, i), w = (p.warnings || []).filter(x => x.startsWith('⚠'));
    const good = partState(P, i) === 'done';
    const nt = p.plan ? p.plan.reduce((a, l) => a + (l.talks || []).length, 0) : 0;
    const lets = p.plan ? `<div class="zl">${p.plan.map(l => `<span class="${l.ok ? 'ok' : 'bad'}">${esc(l.letter)}</span>`).join('')}<small>${nt ? `💬 TALK ${nt}` : ''}</small></div>` : '';
    return `<div class="card"><div class="ch"><b>${good ? '✓' : '⚠'} Part ${i + 1} · ${p.blocks.length} ကြောင်း</b><span class="small ${good ? 'ok' : 'warn'}">${C.mmss(partSec(P, p))} / ${C.mmss(want)}</span></div>${lets}
      <div class="small mute">${esc(p.blocks[0].text.slice(0, 90))}${p.blocks[0].text.length > 90 ? '…' : ''}</div>
      ${w.length ? `<div class="warnl">${esc(w[0])}</div>` : !good ? '<div class="warnl">⚠ ပစ်မှတ်ထက် အများကြီး ကွာ — AI ကို ပြန်ရေးခိုင်းနိုင်</div>' : ''}
      <div class="row"><button class="btn sm" data-do="edit_part" data-i="${i}">✏️ ကြည့်/ပြင်</button>${p.plan ? `<button class="btn sm" data-do="plan_play:${i}">▶ ကြည့်</button>` : ''}</div></div>`;
  }
  if (c.type === 'voice') {
    const vf = voicesFor(P), my = vf.mine, other = vf.other, t = tot(P);
    const more = voiceMore || other.some(v => v.id === P.voice);
    const vb = v => `<span class="vb${v.id === P.voice ? ' on' : ''}"><button data-do="v_pick:${esc(v.id)}">${v.female ? '👩' : '👨'} ${esc(v.mm)}</button><button class="h" data-do="v_hear:${esc(v.id)}" aria-label="Listen">${hearing === v.id ? '⏹' : '🔊'}</button></span>`;
    const pend = P.pending;
    let naraInfo = {installed:false,ready:false}; try { if (window.ZippyTTS) naraInfo = JSON.parse(ZippyTTS.naraStatus()); } catch(e) {}
    const naraLine = window.ZippyTTS ? `<div class="small ${naraInfo.ready ? 'ok' : 'warn'}">${naraInfo.ready ? (naraInfo.myanmarVoices > 0 ? `✓ Nara TTS ချိတ်ဆက်ပြီး · မြန်မာအသံ ${naraInfo.myanmarVoices} မျိုး` : '✓ Nara TTS ချိတ်ဆက်ပြီး · မြန်မာ Voice မတွေ့သေးပါ') : (naraInfo.installed ? '⏳ Nara TTS စတင်နေသည်' : 'Nara TTS မတွေ့ပါ — Nara TTS ကို Install လုပ်ပါ')} <button class="btn sm" data-do="nara_settings">⚙️ TTS Settings</button>${naraInfo.ready ? ' <button class="btn sm" data-do="nara_export">⬇️ Nara WAV ထုတ်ရန်</button>' : ''}</div>` : '';
    return `<div class="card gold vc"><div class="ch"><b>🎙 ဘယ်သူ့အသံနဲ့ ထုတ်မလဲ?</b></div>${naraLine}
      <div class="vrow">${my.map(vb).join('')}${other.length ? `<button class="btn sm" data-do="v_more">${more ? '▴ ပိတ်' : `🌐 အခြား ${other.length} မျိုး ▾`}</button>` : ''}</div>
      ${more ? `<div class="vrow">${other.map(vb).join('')}</div>` : ''}
      <div class="step"><span>🎚 Tone</span><span class="pm"><button data-do="v_tone:-5" aria-label="Lower">−</button><b>${P.pitch > 0 ? '+' : ''}${P.pitch || 0} Hz</b><button data-do="v_tone:5" aria-label="Higher">+</button></span></div>
      <div class="step"><span>⏩ အမြန်</span><span class="pm"><button data-do="v_rate:-5" aria-label="Slower">−</button><b>${sgn(P.rate)}</b><button data-do="v_rate:5" aria-label="Faster">+</button></span></div>
      ${t.lines ? `<div class="step"><span class="small mute">Recap ≈ <b>${C.mmss(t.est)}</b> / ${P.target}:00</span><button class="btn sm" data-do="v_fit">🎯 ကိုက်အောင်</button></div>` : ''}
      ${P.parts.some(q => q.plan && q.plan.length) ? '' : `<div class="lbl">🔉 ဇာတ်ကား မူရင်းသံ နောက်ခံ</div>
      <div class="seg">${[[0, 'မထည့်'], [0.08, 'တိုးတိုး'], [0.12, 'အလယ်'], [0.2, 'ကျယ်']].map(([v, l]) => `<button class="sg${P.bg === v ? ' on' : ''}" data-do="v_bg:${v}">${l}</button>`).join('')}</div>`}
      <button class="btn gold wide" data-do="v_go"${building() ? ' disabled' : ''}>✓ ${pend ? (pend.voices != null ? `ဒီအသံနဲ့ 🎙 Part ${pend.voices + 1} အသံထုတ်မယ်` : pend.test ? `ဒီအသံနဲ့ 🧪 Part ${pend.part + 1} စမ်းထုတ်မယ်` : 'ဒီအသံနဲ့ 🎬 ထုတ်မယ်') : 'ဒီအသံ ယူမယ်'}</button></div>`;
  }
  if (c.type === 'sync') {
    const sy = P.sync; if (!sy || !sy.lines.length) return '';
    const L = sy.lines, over = L.filter(x => x.over), slow = L.filter(x => !x.over && x.slow > 1.001), fine = L.length - over.length - slow.length, snapped = L.filter(x => x.snap).length;
    const bad = over.concat(slow).slice(0, 4);
    return `<div class="card gold"><div class="ch"><b>🎯 ပုံ ↔ အသံ${sy.test ? ` · 🧪 Part ${sy.part + 1}` : ''}</b><span class="small dim">${L.length} ကြောင်း</span></div>
      <div class="sum3"><div class="good"><b>${fine}</b><span>✓ ကွက်တိ</span></div><div class="${slow.length ? 'warn' : ''}"><b>${slow.length}</b><span>🐢 နှေးထား</span></div><div class="${over.length ? 'warn' : 'good'}"><b>${over.length}</b><span>⚠ ကျော်ဝင်</span></div></div>
      ${bad.map(x => `<div class="do"><span class="n">${x.over ? '⚠' : '🐢'}</span><div class="t"><b>Part ${x.pi + 1} · ${x.j + 1}</b><small>${esc(x.t || '')}… ${x.over ? '· range တိုလို့ နောက်အခန်းထဲ ကျော်' : '· ×' + x.slow.toFixed(2)}</small></div><div class="a"><button class="btn sm" data-do="preview_line:${x.pi}.${x.j}">▶</button><button class="btn sm" data-do="edit_part:${x.pi}">✏️</button></div></div>`).join('')}
      </div>`;
  }
  if (c.type === 'summary') {
    const t = tot(P), cls = !t.lines ? '' : (t.est >= 600 && t.est <= 900 ? 'good' : 'warn'), vv = voiceOf(P.voice);
    return `<div class="card gold"><div class="sum3"><div><b>${t.lines}</b><span>စာကြောင်း</span></div><div class="${cls}"><b>${C.mmss(t.est)}</b><span>Recap</span></div><div><b>${P.target}:00</b><span>ပစ်မှတ်</span></div></div>
      <div class="facts"><span>📦 ${doneCount(P)}/${P.parts.length}</span><span>🗣 ${esc(vv ? vv.mm : 'အသံ')} ${sgn(P.rate)}${P.pitch ? ` · ${P.pitch > 0 ? '+' : ''}${P.pitch}Hz` : ''}</span><span>🔉 ${P.bg ? Math.round(P.bg * 100) + '%' : 'မထည့်'}</span><span>📐 ${P.short ? P.short + 'p' : 'မူရင်း'}</span><span>${P.codec === 'hw' ? '⚡ ဖုန်း' : P.codec === 'sw' ? '🐢 Soft' : '🤖 Auto'}</span></div>
      <div class="row"><button class="btn gold" data-do="render"${t.lines && !building() ? '' : ' disabled'}>🎬 Recap ထုတ်မယ်</button><button class="btn" data-do="test_part"${t.lines && !building() ? '' : ' disabled'}>🧪 Part ${P.pcur + 1}</button><button class="btn" data-do="open_editor">✏️</button></div></div>`;
  }
  if (c.type === 'vprog') {
    const p = P.parts[c.i]; if (!p || !p.plan) return '';
    const keys = planKeys(p), made = keys.filter(x => lineVoice(P, p, x.key)).length, all = made >= keys.length;
    const vs = voicing && voicing.pid === P.id && voicing.i === c.i ? voicing : null, st = vs && vs.step;
    if (!vs || all) return `<div class="card vp${all ? '' : ' gold'}"><div class="ch"><b>🎙 Part ${c.i + 1} · အသံ ${made}/${keys.length}</b><span class="small ${all ? 'ok' : 'mute'}">${all ? '✓ ' + C.mmss(partSec(P, p)) : 'ရပ်နေတယ်'}</span></div><div class="bar2"><i style="width:${Math.round(made / Math.max(1, keys.length) * 100)}%"></i></div></div>`;
    // v0.0.4 🎙 live: which line · how far · time · retries
    const f = vsFrac(vs), pct = Math.round(f * 100), el = (Date.now() - vs.t0) / 1000, eta = f > 0.04 ? el / f - el : null;
    const key = st ? String(st.id).split(':')[2] : '', lab = key ? keyLabel(p, key) : '', txt = key ? keyText(p, key) : '';
    return `<div class="card gold vp"><div class="ch"><b>🎙 Part ${c.i + 1} · အသံ ${vs.done}/${vs.total}</b><span class="small"><b class="vpct">${pct}%</b></span></div>
      <div class="bar2"><i class="vbar" style="width:${pct}%"></i></div>
      ${st ? `<div class="small mute vnow">▶ ${esc(lab)} · ${esc(txt.slice(0, 46))}${txt.length > 46 ? '…' : ''} · ${Math.round(Math.min(1, st.frac || 0) * 100)}%</div>` : ''}
      <div class="small dim vtime">⏱ ${C.mmss(el)}${eta != null && !(st && st.state !== 'run') ? ` · ≈ ${C.mmss(eta)} ကျန်` : ''}${st && st.attempt > 1 && st.state === 'run' ? ` · ↻ ${st.attempt} ခါမြောက်` : ''}</div>
      ${st && st.state === 'offline' ? `<div class="small warn">📡 internet မရ / ပြတ်သွား — ${Math.max(0, Math.ceil(st.wait - (Date.now() - st.at) / 1000))} s နေမှ ပြန်ကြိုးစားမယ် (${st.attempt} ခါမြောက်) · ရတဲ့အထိ ဆက်ကြိုးစားမယ်</div>` : ''}
      ${st && st.state === 'healing' ? `<div class="small warn">🔧 Edge TTS တန်ဖိုးအသစ် ယူနေတယ် (Zippy_Cut လို)…</div>` : ''}
      <div class="row"><button class="btn sm" data-do="voice_stop">${vs.stopping ? 'ရပ်နေတယ်…' : '✕ ရပ်မယ်'}</button></div></div>`;
  }
  if (c.type === 'render') {
    const mine = buildPid === P.id, o = P.out;
    if (mine) {
      return `<div class="card gold"><div class="ringw"><div class="ring">${ringSvg(buildPct / 100)}<div class="c"><b class="rbig">${Math.floor(buildPct)}%</b></div></div>
        <div class="rtxt"><b>${(buildMeta || S.buildMeta || {}).test ? '🧪 စမ်းထုတ်နေတယ်' : '🎬 Recap ထုတ်နေတယ်'}</b><span class="rsmall">${esc(buildText || 'ပြင်ဆင်နေတယ်…')}</span><span class="dim">📱 screen ပိတ်လည်း ဆက်ထုတ်နေမယ်</span></div></div>
        <button class="btn wide" data-do="stop">${stopSure > 0 ? '⚠ ရပ်မလား? ထပ်နှိပ်' : stopSure < 0 ? 'ရပ်နေတယ်…' : '✕ ရပ်မယ်'}</button></div>`;
    }
    if (o) {
      return `<div class="card gold"><div class="ringw"><div class="ring">${ringSvg(1)}<div class="c"><b>${C.mmss(o.sec)}</b></div></div>
        <div class="rtxt"><b>${o.test ? `🧪 Part ${(o.part || 0) + 1} စမ်းထုတ်` : '🎉 Recap ရပြီ'}</b><span>${o.mb} MB · ${o.codec === 'copy' ? '🔗 ပေါင်း (မြန်)' : o.codec === 'hw' ? '⚡ ဖုန်း' : '🐢 Software'}</span><span class="dim">${esc(o.name || '')}</span></div></div>
        <div class="row"><button class="btn" data-do="play">▶ ကြည့်</button><button class="btn gold" data-do="save_out">💾 Gallery</button><button class="btn" data-do="share_out">📤</button></div></div>`;
    }
    return '<div class="card dim small">(ထုတ်တာ ရပ်လိုက်တယ် · 🎬 ပြန်ထုတ်ရင် ကျန်တာပဲ ဆက်လုပ်မယ်)</div>';
  }
  return '';
}
function cutTimes(j) {
  const el = Math.max(0, (Date.now() - (j.t0 || Date.now())) / 1000), pct = j.pct || 0;
  const eta = pct >= 3 && pct < 100 ? el / pct * (100 - pct) : NaN;
  return { el: '⏱ ' + C.mmss(el), eta: isNaN(eta) ? 'ကျန်ချိန် တွက်နေတယ်…' : '≈ ' + C.mmss(eta) + ' ကျန်' };
}
let cutTick = 0;     // elapsed time keeps moving even between progress callbacks
function cutClock() {
  clearInterval(cutTick);
  cutTick = setInterval(() => {
    if (!aiJob) { clearInterval(cutTick); return; }
    const t = cutTimes(aiJob);
    document.querySelectorAll(`#chat [data-cut="${aiJob.pid}-${aiJob.i}"]`).forEach(el => { el.querySelector('.cel').textContent = t.el; el.querySelector('.ceta').textContent = t.eta; });
    if (S.cur === aiJob.pid) $('pSub').textContent = headSub(cur());
  }, 1000);
}
function ringSvg(frac) {
  return `<svg viewBox="0 0 92 92"><defs><linearGradient id="gg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fbe6a2"/><stop offset=".5" stop-color="#e9b949"/><stop offset="1" stop-color="#b8862b"/></linearGradient></defs>
    <circle cx="46" cy="46" r="40" fill="none" stroke="#1f3d2d" stroke-width="8"/><circle class="rarc" cx="46" cy="46" r="40" fill="none" stroke="url(#gg)" stroke-width="8" stroke-linecap="round" stroke-dasharray="${ARC}" stroke-dashoffset="${(ARC * (1 - Math.max(0, Math.min(1, frac)))).toFixed(1)}"/></svg>`;
}

/* ───────── header ───────── */
function headSub(P) {
  if (isDhamma(P)) { const d = dhState(P); return DHJ.pid === P.id ? `🅶 ထုတ်နေတယ် ${Math.floor(DHJ.pct)}%` : `🅶 တရားတော်${d.audio ? ' · ⏱ ' + hms(dhLen(d)) : ''}${d.clips.length ? ' · 🎬 ' + d.clips.length : ''}${d.out ? ' · ✓' : ''}`; }
  if (isBook(P)) { const b = bookStats(P); return b.all ? `🅴 Audio Book · 🎙 ✓ ${b.rd}/${b.all}${b.ch > 1 ? ` · ${b.ch} ခန်း` : ''}` : '🅴 Audio Book · 📝 script ထည့်ပါ'; }
  if (YT.job && YT.job.state === 'run' && YT.job.pid === P.id) return `▶ YouTube ${Math.floor(YT.job.pct)}% · ${YT_STAGE[YT.job.stage] || ''}`;
  if (aiJob && aiJob.pid === P.id) return `✂ Part ${aiJob.i + 1} AI ဖိုင် ${aiJob.pct || 0}% · ${cutTimes(aiJob).eta}`;
  const ps = parts(P);
  return (P.video ? `⏱ ${C.mmss(movieLen(P))}${P.trim ? ' ✂' : ''} · ` : '') + (ps.length ? `📦 ${doneCount(P)}/${ps.length} · ` : '') + stepText(P);
}
function renderHead() {
  { const pl = $('plusLang'), P0 = cur(); if (pl && P0) pl.textContent = 'ပြောမယ့်ဘာသာ · ' + langOf(P0).label; }
  const P = cur();
  $('pName').textContent = P.name;
  const ps = parts(P);
  $('pSub').textContent = headSub(P);
  $('editBtn').classList.toggle('on', !$('editor').hidden);
  ppTab();
}

/* ───────── project open / switch ───────── */
function openProject(id, quiet) {
  const P = proj(id); if (!P) return;
  S.cur = P.id; save();
  syncParts(P);
  closeEditor(true);
  let lost = false;
  if (P.video && N) {
    let ok = false;
    if (P.video.uri) ok = !!call('useVideo', P.video.uri, JSON.stringify(P.video));
    else { let ni = null; try { ni = JSON.parse(call('videoInfo') || 'null'); } catch (e) {} ok = !!(ni && ni.key === P.video.key); }
    lost = !ok;
  }
  if (P.out && N) { const o = call('useOutput', P.out.name || ''); if (!o) P.out = null; }
  if (!P.msgs.length) greet(P);
  renderChat(); renderHead();
  if (lost && !quiet) bot('⚠ ဒီ project ရဲ့ video ဖိုင်ကို ဖွင့်လို့ မရတော့ဘူး (ဖျက်/ရွှေ့ထားလား?) · အတူတူ video ကို ပြန်ရွေးပေးပါ — ဇာတ်ကြောင်းတွေ မပျက်ဘူး။', [ch('🎬 Video ပြန်ရွေး', 'pick_video', true)]);
}
/* Zippy_Cut_Pro: every new chat starts with the two flows side by side */
function greet(P) {
  if (P.flow === 'real') return greetReal(P);
  if (P.flow === 'story') return greetStory(P);
  if (P.flow === 'cartoon') return greetCartoon(P);
  if (P.flow === 'work') return greetWork(P);
  bot('မင်္ဂလာပါ 👋 Zippy_Cut_Pro ပါ။\nဘယ် flow နဲ့ လုပ်မလဲ? ပုံကို နှိပ်ပြီး ရွေးပါ 👇', null, { type: 'flow' }, P);
}
function greetReal(P) {
  bot('🅰 Real Recap 🎬', [ch('🎬 Video ရွေး', 'pick_video', true)], null, P);
}
/* ───────── 🅶 0.17.0 / 0.18.0 တရားတော် — a Dhamma talk + Google Flow clips → a calm 16:9 YouTube video ─────────
   one card (only the newest one is live — the older ones point to it) · ▾ drop-down steps (one open at a time):
   ① 🎧 the talk (DhammaDownload inside the app · a file) + ✂   ② 🎨 100 scenes → 📋 prompt → ↗ Google Flow
   ③ 🎬 Flow clips (1–5) looped   ④ ✨ spectrum · 40 overlays · 📝 title (drag it · size · colour · font · ➕ your own font)
   ⛶ full-screen preview with the talk's sound (exactly what the video will look like) · ⑤ 🎬 render (real % · ETA) · ⑥ 🖼 thumbnail */
const DH = window.DhammaCore, DS = window.DhammaSpec;
const OV_MAX = 3;
const isDhamma = P => !!(P && P.flow === 'dhamma');
/** 📖 0.23.0 the same video card / editor / render also make an Audio Book's YouTube video */
const hasDh = P => !!(P && (P.flow === 'dhamma' || (P.flow === 'book' && P.dh && P.dh.vid)));
const BKC = window.BookCore;
const DHJ = { pid: '', pct: 0, text: '', t0: 0 };
function dhState(P) {
  const def = { a: 0, b: 0, tpl: 1, look: 'divine', motion: 'loop', index: '', title: '', sub: '', ref: false, clips: [], spectrum: 'wave', color: 'gold', overlay: 'dust', level: 1, smooth: true,
    tx: 0.5, ty: 0.12, ts: 1, tc: 'gold', tf: 'sans', fonts: [], open: 0, texts: [], sp: null, ovLv: {}, ovCol: {},
    sts: [], music: null, bt: '', ba: '', br: '', bscene: 'library', blook: 'real', bmotion: 'calm', btext: true, bidx: '' };
  P.dh = P.dh || {}; for (const k in def) if (P.dh[k] === undefined) P.dh[k] = def[k];     // the same object every time (sheets keep a hold of it)
  if (!Array.isArray(P.dh.clips)) P.dh.clips = []; if (!Array.isArray(P.dh.fonts)) P.dh.fonts = []; if (!Array.isArray(P.dh.texts)) P.dh.texts = [];
  if (!P.dh.ovLv || typeof P.dh.ovLv !== 'object') P.dh.ovLv = {}; if (!P.dh.ovCol || typeof P.dh.ovCol !== 'object') P.dh.ovCol = {}; if (!Array.isArray(P.dh.sts)) P.dh.sts = [];
  // ✨ 0.19.0 several overlays (up to 3) — the old single one moves in
  if (!Array.isArray(P.dh.ovs)) P.dh.ovs = P.dh.overlay && P.dh.overlay !== 'none' ? [P.dh.overlay] : [];
  if (!DS.LIST.some(x => x[0] === P.dh.spectrum)) P.dh.spectrum = 'wave';
  return P.dh;
}
const dhLen = d => d.audio ? Math.max(1, (d.b || d.audio.sec) - (d.a || 0)) : 0;
const hms = s => { s = Math.max(0, Math.round(+s || 0)); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = s % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(x).padStart(2, '0'); };
function parseHms(t) { const p = String(t || '').trim().split(':').map(x => +x); if (!p.length || p.some(x => !isFinite(x) || x < 0)) return NaN; return p.reduce((a, x) => a * 60 + x, 0); }
function dhStep(d) { return !d.audio ? 1 : !d.clips.length ? 2 : 4; }
function dhSize(P, m) { const s = (m ? speedSize(P, m).short : effShort(P)) || 720, sh = Math.min(1080, Math.max(480, s)); return { w: Math.round(sh * 16 / 9 / 2) * 2, h: sh }; }
const dhOvName = k => (DH.OVERLAYS.find(o => o[0] === k) || DH.OVERLAYS[0])[1];
const dhOvNames = d => d.ovs.length ? d.ovs.map(dhOvName).join(' + ') : '✕ Overlay မပါ';
const dhSpName = k => (DS.LIST.find(x => x[0] === k) || DS.LIST[0])[1];
/* 🎨 0.21.0 any colour (RGB): a ready one's key · or '#RRGGBB' */
const PALETTE = ['#FFFFFF', '#FFF2B0', '#FFD36B', '#F2B23A', '#FF9A3D', '#FF6B3D', '#E8461E', '#FF4D6D', '#F27BB5', '#C77DFF', '#8C6BFF', '#5C7CFF',
  '#5CC8F2', '#8FE3FF', '#3FD1C4', '#3FD18A', '#9BE15D', '#E6F25C', '#C0C0C0', '#B08A5A', '#8A4B1E', '#5A1A1A', '#1B2A6B', '#000000'];
const hexOk = h => /^#?[0-9a-f]{6}$/i.test(String(h || '').trim());
const hexN = h => '#' + String(h).trim().replace('#', '').toUpperCase();
const hexRgb = h => { const v = parseInt(hexN(h).slice(1), 16); return [v >> 16 & 255, v >> 8 & 255, v & 255]; };
const rgbHex = (r, g, b) => '#' + [r, g, b].map(x => Math.max(0, Math.min(255, Math.round(x))).toString(16).padStart(2, '0')).join('').toUpperCase();
const mixHex = (h, w, t) => { const a = hexRgb(h), b = hexRgb(w); return rgbHex(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t); };
const dhCol = d => hexOk(d.color) ? ['rgb', hexN(d.color), hexRgb(d.color).map(v => Math.round(v / 255 * 1000) / 1000)] : (DH.COLORS.find(c => c[0] === d.color) || DH.COLORS[0]);
/** a text colour: a ready one · or any '#RRGGBB' (light at the top → the colour · a dark edge) */
const tcOf = c => hexOk(c) ? ['rgb', [mixHex(c, '#FFFFFF', 0.55), hexN(c)], mixHex(c, '#000000', 0.82)] : (DH.TCOLORS.find(x => x[0] === c) || DH.TCOLORS[0]);
const swHex = c => hexOk(c) ? hexN(c) : '';
/** 🎨 the colour picker: R G B sliders · #hex · 24 ready ones — applied at once (you see it on the picture) */
function colorSheet(title, cur, onPick) {
  let c = hexOk(cur) ? hexN(cur) : '#FFD36B';
  const body = () => { const v = hexRgb(c); return `<div class="cpTop"><span class="cpPrev" style="background:${c}"></span><input class="dhIn cpHex" value="${c}" maxlength="7" aria-label="Hex" spellcheck="false"></div>
    ${['R', 'G', 'B'].map((n, i) => `<label class="cpR"><b style="color:${['#ff7b7b', '#5ee08a', '#6bb0ff'][i]}">${n}</b><input type="range" min="0" max="255" data-cp="${i}" value="${v[i]}" style="--cp:${['#ff4040', '#40d070', '#4080ff'][i]}"><span>${v[i]}</span></label>`).join('')}
    <div class="cpPal">${PALETTE.map(h => `<button type="button" class="dhSw${h === c ? ' on' : ''}" data-cph="${h}" style="background:${h}" aria-label="${h}"></button>`).join('')}</div>`; };
  sheet('🎨 ' + title, body(), [{ label: '✓ ပြီးပြီ', gold: true }], () => $('ov').classList.remove('cpOpen'));
  $('ov').classList.add('cpOpen');                     // see-through: the picture above shows the colour as you move
  const B = $('shBody');
  const sync = full => { if (full) { B.innerHTML = body(); } else { B.querySelector('.cpPrev').style.background = c; const hx = B.querySelector('.cpHex'); if (document.activeElement !== hx) hx.value = c;
    const v = hexRgb(c); B.querySelectorAll('[data-cp]').forEach(r => { r.value = v[+r.dataset.cp]; r.nextElementSibling.textContent = v[+r.dataset.cp]; }); } onPick(c); };
  B.oninput = e => { const t = e.target; if (t.dataset.cp != null) { const v = hexRgb(c); v[+t.dataset.cp] = +t.value; c = rgbHex(v[0], v[1], v[2]); sync(); } else if (t.classList.contains('cpHex') && hexOk(t.value)) { c = hexN(t.value); sync(); } };
  B.onclick = e => { const b = e.target.closest('[data-cph]'); if (b) { c = b.dataset.cph; sync(true); } };
}
function dhEta() { if (!DHJ.t0 || DHJ.pct < 9) return ''; const el = (Date.now() - DHJ.t0) / 1000, f = (DHJ.pct - 8) / 92; if (f <= 0.01) return ''; return ` · ⏳ ကျန် ~${hms(el / f - el)}`; }

/* ── 📝 fonts: 3 in the app (OFL) + your own (.ttf / .otf) ── */
const DHF = {};      // key → 'loading' | true | false
function dhFontFam(k) { return 'zf_' + String(k).replace(/[^a-z0-9]/gi, ''); }
function dhFontLoad(P, k) {
  if (DHF[k] === true || DHF[k] === 'loading') return Promise.resolve(DHF[k] === true);
  const d = dhState(P), inApp = DH.FONTS.find(f => f[0] === k), mine = d.fonts.find(f => f.key === k);
  const url = inApp ? inApp[2] : mine ? stVoiceUrl(mine.path) : ''; if (!url || typeof FontFace === 'undefined') return Promise.resolve(false);
  DHF[k] = 'loading';
  const src = inApp ? `url(${url})` : null;
  const p = src ? new FontFace(dhFontFam(k), src).load() : fetch(url).then(r => r.arrayBuffer()).then(b => new FontFace(dhFontFam(k), b).load());
  return p.then(f => { document.fonts.add(f); DHF[k] = true; return true; }).catch(() => { DHF[k] = false; return false; });
}
function dhFontCss(d) { const fb = '"Noto Sans Myanmar","Pyidaungsu","Myanmar Text",sans-serif'; return DHF[d.tf] === true ? `"${dhFontFam(d.tf)}",${fb}` : fb; }

/* ── 📝 the texts as a picture (Myanmar letters always right) — the editor, the card and the render use this same drawing ──
   the title (+ a second line) is text 0 · ➕ more texts (d.texts) each with its own place · size · colour · font */
function dhFontCssK(k) { const fb = '"Noto Sans Myanmar","Pyidaungsu","Myanmar Text",sans-serif'; return DHF[k] === true ? `"${dhFontFam(k)}",${fb}` : fb; }
function dhTexts(d) {
  return [{ k: 'main', t: d.title, sub: d.sub, x: d.tx, y: d.ty, s: d.ts, c: d.tc, f: d.tf }]
    .concat(d.texts.map((o, i) => ({ k: i, t: o.t, sub: '', x: o.x, y: o.y, s: o.s, c: o.c, f: o.f })));
}
const dhHasText = d => dhTexts(d).some(L => String(L.t || '').trim() || String(L.sub || '').trim());
/** draws every text on x (W×H) → [{k, x, y, w, h}] (where each one is, for ✋) */
function dhTextPut(x, d, W, H) {
  const boxes = [];
  x.textAlign = 'center'; x.textBaseline = 'middle'; x.lineJoin = 'round';
  dhTexts(d).forEach(L => {
    const t = String(L.t || '').trim(), s = String(L.sub || '').trim(); if (!t && !s) return;
    const tc = tcOf(L.c), ff = dhFontCssK(L.f), k = Math.max(0.3, Math.min(3, +L.s || 1));
    const fs = Math.round(H * 0.085 * k), fs2 = Math.round(fs * 0.6), gap = (t && s) ? fs * 0.95 : 0;
    const cx = W * Math.max(0.02, Math.min(0.98, L.x == null ? 0.5 : +L.x)), cy = H * Math.max(0.02, Math.min(0.98, L.y == null ? 0.12 : +L.y));
    const fit = (txt, size) => { let sz = size; x.font = `900 ${sz}px ${ff}`; while (x.measureText(txt).width > W * 0.94 && sz > 10) { sz -= 2; x.font = `900 ${sz}px ${ff}`; } return sz; };
    const line = (txt, y, size, fill) => {
      const sz = fit(txt, size);
      x.shadowColor = 'rgba(0,0,0,.55)'; x.shadowBlur = sz * 0.35; x.lineWidth = sz * 0.16; x.strokeStyle = tc[2]; x.strokeText(txt, cx, y);
      x.shadowBlur = sz * 0.5; x.shadowColor = 'rgba(255,200,80,.45)';
      const g = x.createLinearGradient(0, y - sz / 2, 0, y + sz / 2); g.addColorStop(0, fill[0]); g.addColorStop(1, fill[1]); x.fillStyle = g; x.fillText(txt, cx, y); x.shadowBlur = 0;
      return x.measureText(txt).width;
    };
    let w = 0;
    if (t) w = Math.max(w, line(t, cy - gap / 2, fs, tc[1]));
    if (s) w = Math.max(w, line(s, t ? cy + gap / 2 : cy, fs2, ['#FFFFFF', '#FFE6A6']));
    boxes.push({ k: L.k, x: cx - w / 2 - 6, y: cy - (gap / 2 + fs * 0.6) - 4, w: w + 12, h: gap + fs * 1.2 + 8 });
  });
  x.shadowBlur = 0;
  return boxes;
}
/** the texts alone on a clear canvas (the render's PNG) → the title's box (or null) */
function dhTitleDraw(cv, d) { const x = cv.getContext('2d'); x.clearRect(0, 0, cv.width, cv.height); const b = dhTextPut(x, d, cv.width, cv.height); return b.find(o => o.k === 'main') || b[0] || null; }
/** every font the texts use, loaded */
function dhFontsFor(P, d) { return Promise.all([...new Set(dhTexts(d).map(L => L.f || 'sans'))].map(k => dhFontLoad(P, k))); }

/* ── the card ── */
function dhCardHtml(P) {
  const d = dhState(P), st = dhStep(d), busy = DHJ.pid === P.id, t = DH.TEMPLATES.find(x => x.id === +d.tpl) || DH.TEMPLATES[0];
  const open = busy ? 5 : (+d.open || st);
  const chip = (on, attr, txt) => `<button type="button" class="dhc${on ? ' on' : ''}" ${attr}>${txt}</button>`;
  const au = d.audio, sz = dhSize(P), L = dhLen(d);
  const dl = DLS.list.find(o => o.kind === 'dhamma' && o.pid === P.id && (o.state === 'run' || o.state === 'wait'));
  const dlHtml = dl ? `<div class="dhDl"><div class="small">⬇ ${esc(String(dl.name).slice(0, 60))}</div><div class="dhBar"><i class="dlBarI" data-dl="${dl.id}" style="width:${(+dl.pct || 0).toFixed(1)}%"></i></div>
      <div class="dhDlR"><span class="small mute dlTx" data-dl="${dl.id}">${esc(dlText(dl))}</span><button type="button" class="btn sm" data-do="dl_cancel:${dl.id}">✕ ရပ်</button></div>
      <div class="small dim">📴 app ပိတ်လည်း ဆက်ဒေါင်းမယ် · ပြီးတာနဲ့ ဒီကို အလိုလို ရောက်မယ်</div></div>` : '';
  const sec = (n, title, sum, body) => `<div class="dhSec${open === n ? ' open' : ''}${st === n ? ' now' : st > n || (n === 5 && d.out) ? ' ok' : ''}">
    <button type="button" class="dhH" data-dh-open="${n}"><span class="n">${n}</span><b>${title}</b><small>${sum}</small><i>${open === n ? '▴' : '▾'}</i></button>
    ${open === n ? `<div class="dhB">${body}</div>` : ''}</div>`;
  const s1 = dlHtml + (au ? `<div class="dhAu"><audio id="dhAudio" controls preload="metadata"${/^https?:/.test(stVoiceUrl(au.path)) ? ' crossorigin="anonymous"' : ''} src="${esc(stVoiceUrl(au.path))}"></audio>
      <div class="small mute">🎧 ${esc(String(au.name).slice(0, 60))} · ${hms(au.sec)}${au.mb ? ' · ' + au.mb + ' MB' : ''}</div>
      <div class="dhCut">✂ <input class="dhT" data-dh="a" inputmode="numeric" value="${hms(d.a || 0)}" aria-label="Start"> → <input class="dhT" data-dh="b" inputmode="numeric" value="${hms(d.b || au.sec)}" aria-label="End">
        <span class="small mute">= <b id="dhLen">${hms(L)}</b></span></div>
      <div class="row"><button type="button" class="btn sm" data-do="dh_here:a">▶| ဒီကစ</button><button type="button" class="btn sm" data-do="dh_here:b">ဒီမှာဆုံး |◀</button></div></div>
      <div class="row"><button class="btn sm" data-do="dh_site">🌐 ပြောင်း</button><button class="btn sm" data-do="dh_file">📁 ပြောင်း</button><button class="btn sm${st === 2 ? ' gold' : ''}" data-dh-open="2">ရှေ့ဆက် ›</button></div>`
    : `<div class="small mute">dhammadownload.com ကို app ထဲမှာ ဖွင့် → တရားတော် mp3 နှိပ် → % နဲ့ ဒေါင်းပြီး ဒီကို တန်းရောက်</div>
      <div class="row"><button class="btn${dl ? '' : ' gold'}" data-do="dh_site">🌐 DhammaDownload</button><button class="btn" data-do="dh_file">📁 ဖုန်းထဲက mp3</button><button class="btn" data-do="dl_page">⬇ Downloads</button></div>`);
  const s2 = `<button type="button" class="dhTpl" data-do="dh_tpl"><span class="tn">#${t.id}</span><b>${esc(t.mm)}</b><small>${esc(DH.GROUPS[t.g][0])} · ${esc(t.en.slice(0, 70))}…</small><i>ရွေး ›</i></button>
    <label class="lbl" for="dhIdx">✍ ကိုယ်တိုင်ရေး (မထည့်လည်းရ)</label><textarea id="dhIdx" class="dhIn" data-dh="index" rows="2" maxlength="400" placeholder="ဥပမာ — မြတ်စွာဘုရားသည် ညောင်ပင်အောက်၌ ထိုင်နေသည်။ ဘေးတွင် တောရိုင်းတိရစ္ဆာန်လေးများ ရှိသည်။">${esc(d.index)}</textarea>
    <div class="dhRow">${Object.keys(DH.LOOKS).map(k => chip(d.look === k, `data-dh-set="look:${k}"`, DH.LOOKS[k][0])).join('')}</div>
    <div class="dhRow">${Object.keys(DH.MOTIONS).map(k => chip(d.motion === k, `data-dh-set="motion:${k}"`, DH.MOTIONS[k][0])).join('')}${chip(d.ref, 'data-dh-set="ref:toggle"', (d.ref ? '✓ ' : '') + '🙏 ဆရာတော်ပုံ ပါမယ်')}</div>
    ${d.ref ? '<div class="small mute">📷 Flow မှာ prompt နဲ့အတူ ဆရာတော်ပုံကို "ingredient / reference" အဖြစ် ထည့်ပါ</div>' : ''}
    <div class="row"><button class="btn${st === 2 ? ' gold' : ''}" data-do="dh_copy">📋 Prompt ကူး</button><button class="btn" data-do="dh_flow">↗ Google Flow</button></div>`;
  const clips = d.clips.map((c, k) => `<div class="dhClip">${c.img ? `<img src="${esc(stVoiceUrl(c.path))}" alt="">` : `<video muted playsinline preload="metadata" src="${esc(stVoiceUrl(c.path))}#t=0.5"></video>`}<small>${k + 1} · ${c.img ? '🖼 ပုံ' : C.mmss(c.sec)}</small><button type="button" data-do="dh_clipdel:${k}" aria-label="Remove">✕</button></div>`).join('');
  const s3 = `${clips ? `<div class="dhClips">${clips}</div>` : '<div class="small mute">Flow video (8 စက္ကန့်) သို့မဟုတ် 🖼 ပုံ ကို ထည့်ပါ — ၁–၈ ခု · တရားတော် ဆုံးတဲ့အထိ ပြန်ပြန် ပြမယ် · ပုံက ဖြည်းဖြည်း zoom ဝင် / ထွက် (၁၂ စက္ကန့်)</div>'}
    <div class="row"><button class="btn${!d.clips.length && au ? ' gold' : ''}" data-do="dh_clips">📁 Video / 🖼 ပုံ ထည့်</button>${d.clips.some(c => !c.img) ? chip(d.smooth, 'data-dh-set="smooth:toggle"', (d.smooth ? '✓ ' : '') + '🔁 ချောချော ဆက်') : ''}</div>`;
  const nT = dhTexts(d).filter(L => String(L.t || '').trim() || String(L.sub || '').trim()).length;
  const s4 = `${dhPvHtml(d)}
    <div class="dhSum"><span>✨ ${esc(dhOvNames(d))}</span><span>🎧 ${esc(dhSpName(d.spectrum))}</span><span>📝 စာ ${nT} ခု</span>${d.sts.length ? `<span>🏷 ${d.sts.length}</span>` : ''}<span>🎵 ${d.music ? esc(String(d.music.name).slice(0, 18)) : 'တီးလုံး မပါ'}</span></div>
    <div class="row"><button class="btn${st === 4 && !d.out ? ' gold' : ''}" data-do="dh_edit"${d.clips.length ? '' : ' disabled'}>🎬 Edit canvas</button><button type="button" class="btn" data-dh-open="5"${d.clips.length && d.audio ? '' : ' disabled'}>🎬 ထုတ်မယ် ›</button></div>
    <div class="small dim">Overlay · အသံလှိုင်း · စာ ကို ပုံပေါ်မှာ တန်းထည့် · ✋ ဆွဲ · ⤡ ချဲ့</div>`;
  const s5 = busy ? `<div class="dhRun"><div class="dhBig"><b class="dhPct">${Math.floor(DHJ.pct)}%</b><span class="dhEta">${esc(dhEta())}</span></div><div class="dhBar"><i class="dhBarI" style="width:${DHJ.pct.toFixed(1)}%"></i></div>
      <div class="small dhTxt">${esc(DHJ.text || '…')}</div><button class="btn sm" data-do="dh_cancel">✕ ရပ်မယ်</button></div>`
    : `<div class="small mute">📐 ${sz.w}×${sz.h} · 24 fps · ⏱ ${hms(L)}${L > 1200 ? ' · ⚠ ရှည်တော့ ဖုန်းပေါ် မူတည်ပြီး အချိန်ကြာနိုင် (screen ပိတ်လည်း ဆက်ထုတ်)' : ''}</div>
      <div class="row"><button class="btn${st === 4 && !d.out ? ' gold' : ''}" data-do="dh_render"${d.audio && d.clips.length ? '' : ' disabled'}>🎬 Video ထုတ်မယ်</button></div>
      ${d.out ? `<div class="small">✓ ${hms(d.out.sec)} · ${d.out.mb} MB</div><div class="row"><button class="btn sm" data-do="dh_open">▶ ကြည့်</button><button class="btn sm" data-do="dh_save">💾 Gallery</button><button class="btn sm" data-do="dh_share">📤 Share</button></div>` : ''}`;
  const s6 = `<div class="small mute">⛶ Preview ထဲက ကြိုက်တဲ့နေရာမှာ ရပ်ပြီး 🖼 နှိပ် → Pictures/Zippy_Cut_Pro · prompt ကူးပြီး Gemini / ChatGPT မှာ ပုံနဲ့အတူ ထည့်</div>
    <div class="row"><button class="btn sm" data-do="dh_thumb"${d.clips.length ? '' : ' disabled'}>🖼 ပုံ သိမ်း + prompt</button><button class="btn sm" data-do="open_gemini">↗ Gemini</button><button class="btn sm" data-do="dh_gpt">↗ ChatGPT</button></div>`;
  const BK = isBook(P), sc = BK ? (BKC.SCENES.find(x => x[0] === d.bscene) || BKC.SCENES[0]) : null;
  return `<div class="card dhc0${BK ? ' bk' : ''}"><div class="ch"><b>${BK ? '📖 Audio Book · Video' : '🅶 တရားတော် · Video'}</b><span class="small dim">16:9 · YouTube</span></div>
    ${sec(1, BK ? '🎧 စာအုပ် အသံ' : '🎧 တရားတော် အသံ', dl ? '⬇ ' + Math.floor(+dl.pct || 0) + '%' : au ? hms(L) : 'မထည့်ရသေး', BK ? bkS1(P, d, st) : s1)}
    ${sec(2, BK ? '🎨 ပုံ · Flow prompt' : '🎨 Flow prompt', BK ? esc(sc[1]) : '#' + t.id + ' ' + esc(t.mm), BK ? bkS2(P, d, st) : s2)}
    ${sec(3, '🎬 Video / ပုံ', d.clips.length ? d.clips.length + ' ခု' : 'မထည့်ရသေး', s3)}
    ${sec(4, '🎬 Edit · Overlay · လှိုင်း · စာ', esc(dhSpName(d.spectrum).replace(/^\S+ /, '') + ' · ' + dhOvNames(d)), s4)}
    ${sec(5, '🎬 ထုတ်မယ်', busy ? Math.floor(DHJ.pct) + '%' : d.out ? '✓ ' + hms(d.out.sec) : '', s5)}
    ${sec(6, '🖼 Thumbnail', '', s6)}</div>`;
}
/* 📖 ① the book's voice: the lines read in the 🎙 Studio made into one file (or any mp3) */
function bkS1(P, d, st) {
  const au = d.audio, L = dhLen(d), rd = bookStats(P).rd;
  const player = au ? `<div class="dhAu"><audio id="dhAudio" controls preload="metadata" src="${esc(stVoiceUrl(au.path))}"></audio>
      <div class="small mute">🎧 ${esc(String(au.name).slice(0, 60))} · ${hms(au.sec)}${au.mb ? ' · ' + au.mb + ' MB' : ''}</div>
      <div class="dhCut">✂ <input class="dhT" data-dh="a" inputmode="numeric" value="${hms(d.a || 0)}" aria-label="Start"> → <input class="dhT" data-dh="b" inputmode="numeric" value="${hms(d.b || au.sec)}" aria-label="End">
        <span class="small mute">= <b id="dhLen">${hms(L)}</b></span></div></div>`
    : `<div class="small mute">📖 ဖတ်သွင်းထားတဲ့ ${rd} ကြောင်းကို ဖိုင်တစ်ခုတည်း လုပ်ပြီး ဒီ video အတွက် သုံးမယ် · ဒါမှမဟုတ် ဖုန်းထဲက mp3</div>`;
  return player + `<div class="row"><button class="btn${au ? ' sm' : ' gold'}" data-do="bk_audio"${rd ? '' : ' disabled'}>🎙 စာအုပ်အသံ ယူမယ်${rd ? ` (${rd})` : ''}</button><button class="btn${au ? ' sm' : ''}" data-do="dh_file">📁 ဖုန်းထဲက mp3</button>${au ? `<button class="btn sm${st === 2 ? ' gold' : ''}" data-dh-open="2">ရှေ့ဆက် ›</button>` : ''}</div>`;
}
/* 📖 ② the picture: the book · the writer · the reader written on it (an AI image app) → its quiet loop (Google Flow) */
function bkS2(P, d, st) {
  const chip = (on, attr, txt) => `<button type="button" class="dhc${on ? ' on' : ''}" ${attr}>${txt}</button>`;
  return `<div class="lbl">📖 ပုံပေါ်မှာ ရေးမယ့် စာ</div>
    <input class="dhIn" data-dh="bt" maxlength="80" value="${esc(d.bt)}" placeholder="📕 စာအုပ်နာမည်">
    <input class="dhIn" data-dh="ba" maxlength="60" value="${esc(d.ba)}" placeholder="✍ စာရေးသူ">
    <input class="dhIn" data-dh="br" maxlength="60" value="${esc(d.br)}" placeholder="🎙 ဖတ်သူ (သင့်နာမည် / channel)">
    <div class="lbl">🎨 နောက်ခံ</div><div class="dhRow bkSc">${BKC.SCENES.map(([k, l]) => chip(d.bscene === k, `data-dh-set="bscene:${k}"`, l)).join('')}</div>
    <div class="dhRow">${Object.keys(BKC.LOOKS).map(k => chip(d.blook === k, `data-dh-set="blook:${k}"`, BKC.LOOKS[k][0])).join('')}${chip(d.btext !== false, 'data-dh-set="btext:toggle"', (d.btext !== false ? '✓ ' : '') + '📝 စာပါ ပုံ')}</div>
    <label class="lbl" for="bkIdx">✍ ပုံ ဖော်ပြချက် (မထည့်လည်းရ)</label><textarea id="bkIdx" class="dhIn" data-dh="bidx" rows="2" maxlength="400" placeholder="ဥပမာ — မိုးရွာနေတဲ့ ညနေ၊ ပြတင်းပေါက်ဘေးမှာ စာအုပ်ဖွင့်ထားပြီး လက်ဖက်ရည်ခွက် ရှိတယ်">${esc(d.bidx)}</textarea>
    <div class="row"><button class="btn${st === 2 ? ' gold' : ''}" data-do="bk_img">📋 ပုံ prompt ကူး</button><button class="btn sm" data-do="open_gemini">↗ Gemini</button><button class="btn sm" data-do="dh_gpt">↗ ChatGPT</button></div>
    <div class="small mute">ပုံ ထွက်ရင် ဒေါင်းပြီး ③ မှာ 🖼 ပုံ အဖြစ် တန်းထည့်လို့ရ · ဒါမှမဟုတ် Flow မှာ အဲ့ပုံကို loop video လုပ် 👇${d.btext !== false ? '<br>⚠ AI က မြန်မာစာ မှားရေးရင် "📝 စာပါ ပုံ" ဖြုတ်ပြီး ④ 🎬 Edit မှာ စာ ထည့်ပါ' : ''}</div>
    <div class="dhRow">${Object.keys(BKC.MOTIONS).map(k => chip(d.bmotion === k, `data-dh-set="bmotion:${k}"`, BKC.MOTIONS[k][0])).join('')}</div>
    <div class="row"><button class="btn" data-do="bk_flow">📋 Flow loop prompt ကူး</button><button class="btn sm" data-do="dh_flow_open">↗ Google Flow</button></div>`;
}
/* the card's still poster: the first clip (a frame) + every layer on one canvas · tap = 🎬 Edit */
function dhPvHtml(d) {
  const c0 = d.clips[0];
  return `<div class="dhPv" id="dhPv" data-do="dh_edit">${c0 && !c0.img ? `<video class="pvV" muted playsinline preload="auto" src="${esc(stVoiceUrl(c0.path))}"></video>` : ''}${c0 && c0.img ? `<img class="pvI" alt="" src="${esc(stVoiceUrl(c0.path))}">` : ''}
    <canvas class="pvC" width="640" height="360"></canvas>${c0 ? '<span class="pvEd">🎬 Edit</span>' : '<div class="dhNo">🎬 Video / 🖼 ပုံ ထည့်ရင် ဒီမှာ ကြည့်ရမယ်</div>'}</div>`;
}
function dhCard(P) { bot('🅶 တရားတော် — အဆင့်တွေကို ▾ နှိပ်ပြီး ဖွင့်ပါ 👇', null, { type: 'dhamma' }, P); }
function dhammaSetup(P) { P.flow = 'dhamma'; dhState(P); }
/* 🎧 a talk → this project (a file · the in-app site through the Download Center) */
function dhSetAudio(P, o) {
    const d = dhState(P); d.audio = { path: o.path, name: o.name, sec: +o.sec || 0, mb: o.mb || 0, url: o.url || '' }; d.a = 0; d.b = +o.sec || 0; d.out = null; d.open = d.clips.length ? 4 : 2;
    if (!d.title && !isBook(P)) d.title = String(o.name || '').replace(/\.[a-z0-9]+$/i, '').replace(/^.*?\d{4}-\d{2}-\d{2}-(Am-|Pm-)?/, '').replace(/[-_]+/g, ' ').trim().slice(0, 60);
    save(); bot(`🎧 ${o.name} · ${hms(o.sec)} ရပြီ 🙏`, null, { type: 'dhamma' }, P);
}

/* only the newest 🅶 card is live (the same ids twice made the % and the preview go to an old card) */
function dhOneCard() {
  const all = [...document.querySelectorAll('#chat .live[data-card="dhamma"]')];
  all.slice(0, -1).forEach(el => { if (!el.querySelector('.dhStub')) el.innerHTML = '<div class="card dhStub small mute">🅶 တရားတော် card ↓ အောက်ဆုံးမှာ</div>'; });
}

/* ───────── 🎬 0.20.0 Edit canvas — like a video editor: the picture with every layer on it, standing still (light) ─────────
   layers, bottom → top (the video's order): 🎬 clip / picture · ✨ overlays (≤3, each its own strength) · 📝 texts · 🎧 the spectrum
   tap a layer on the picture (or in the list) → ✋ drag it · ⤡ its corner = bigger / smaller · its own tools below
   ▶ နားထောင် plays it all with the talk — only when asked, so the app stays light */

/* where a spectrum style sits by itself (fractions of the frame: centre · width · height) — what dhamma_spec.js's graph makes */
function spBox(k) {
  const band = (cy, fh) => ({ cx: 0.5, cy, fw: 1, fh });
  switch (k) {
    case 'big': return band(0.5, 0.42); case 'ecg': return band(0.5, 0.25); case 'sym4': return band(0.5, 0.15);
    case 'edges': return band(0.5, 1); case 'hang': return band(0.075, 0.15); case 'top': return band(0.125, 0.15);
    case 'bigbars': return band(0.775, 0.45); case 'side': return band(0.5, 0.7);
    case 'ring': case 'ringwave': case 'orb': return { cx: 0.5, cy: 0.5, fw: 0.56 * 9 / 16, fh: 0.56 };
    case 'podcast': return { cx: 0.5, cy: 0.86, fw: 0.36, fh: 0.10 }; case 'capsule': return { cx: 0.5, cy: 0.86, fw: 0.42, fh: 0.12 };
    case 'eq': return { cx: 0.5, cy: 0.82, fw: 0.5, fh: 0.2 }; case 'beads': return { cx: 0.5, cy: 0.86, fw: 0.4, fh: 0.12 };
    default: return band(0.875, 0.15);
  }
}
function dhSpPlace(d) { const b = spBox(d.spectrum), p = d.sp || {}; return { cx: p.cx != null ? +p.cx : b.cx, cy: p.cy != null ? +p.cy : b.cy, s: +p.s || 1, b }; }
/* one still picture of a style (drawn once, kept) */
const DSPC = {};
function dhSpSrc(key, col, W, H) {
  const id = key + '|' + col + '|' + W + 'x' + H; if (DSPC[id]) return DSPC[id];
  if (Object.keys(DSPC).length > 30) for (const k in DSPC) delete DSPC[k];
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const wave = new Float32Array(256), freq = new Float32Array(64), hist = [];
  for (let i = 0; i < 240; i++) { DS.fake(900 + i * 42, wave, freq); hist.push(Array.from(freq)); }
  DS.fake(1650, wave, freq); DS.draw(c.getContext('2d'), key, { W, H, wave, freq, hist, col });
  return (DSPC[id] = c);
}
/** the spectrum where the user put it → its box on x */
function dhSpPut(x, d, src, W, H) {
  if (!d.spectrum || d.spectrum === 'none') return null;
  const p = dhSpPlace(d), b = p.b, sw = b.fw * W * p.s, sh = b.fh * H * p.s, X = p.cx * W - sw / 2, Y = p.cy * H - sh / 2;
  x.drawImage(src, (b.cx - b.fw / 2) * src.width, (b.cy - b.fh / 2) * src.height, b.fw * src.width, b.fh * src.height, X, Y, sw, sh);
  return { x: X, y: Y, w: sw, h: sh };
}
/* ✨ one still frame of each overlay (its WebM, read once) */
const DOVF = {};
const dhOvLv = (d, k) => { const v = d.ovLv && d.ovLv[k]; return v != null ? +v : (+d.level || 1); };
function dhOvFrame(k, then) {
  const o = DOVF[k]; if (o && o.c) return o.c; if (o) { if (then) o.wait.push(then); return null; }
  const e = DOVF[k] = { c: null, wait: then ? [then] : [] }, v = document.createElement('video');
  const done = c => { e.c = c; try { v.removeAttribute('src'); v.load(); } catch (er) {} e.wait.splice(0).forEach(f => { try { f(); } catch (er) {} }); };
  v.muted = true; v.preload = 'auto'; v.playsInline = true;
  v.addEventListener('loadeddata', () => { try { v.currentTime = Math.min(2.5, (v.duration || 3) / 2); } catch (er) { done(document.createElement('canvas')); } }, { once: true });
  v.addEventListener('seeked', () => { const c = document.createElement('canvas'); c.width = 960; c.height = 540; try { c.getContext('2d').drawImage(v, 0, 0, 960, 540); } catch (er) {} done(c); }, { once: true });
  v.addEventListener('error', () => done(document.createElement('canvas')), { once: true });
  v.src = `dhamma/ov_${k}.webm`;
  return null;
}
/* 🏷 0.23.0 a sticker's still frame (its own size kept) */
const DSTF = {};
function dhStFrame(k, then) {
  const o = DSTF[k]; if (o && o.c) return o.c; if (o) { if (then) o.wait.push(then); return null; }
  const e = DSTF[k] = { c: null, wait: then ? [then] : [] }, v = document.createElement('video');
  const done = c => { e.c = c; try { v.removeAttribute('src'); v.load(); } catch (er) {} e.wait.splice(0).forEach(f => { try { f(); } catch (er) {} }); };
  v.muted = true; v.preload = 'auto'; v.playsInline = true;
  v.addEventListener('loadeddata', () => { try { v.currentTime = 1.8; } catch (er) { done(document.createElement('canvas')); } }, { once: true });
  v.addEventListener('seeked', () => { const c = document.createElement('canvas'); c.width = v.videoWidth || 300; c.height = v.videoHeight || 300; try { c.getContext('2d').drawImage(v, 0, 0); } catch (er) {} done(c); }, { once: true });
  v.addEventListener('error', () => done(document.createElement('canvas')), { once: true });
  v.src = `dhamma/st_${k}.webm`;
  return null;
}
const dhStName = k => (DH.STICKERS.find(x => x[0] === k) || [k, k])[1];
/** every sticker where the user put it → their boxes */
function dhStPut(x, d, W, H, live, redraw) {
  return d.sts.map((o, i) => {
    const lv = live && live[i] && live[i].readyState >= 2 ? live[i] : null, f = lv || dhStFrame(o.k, redraw);
    const fw = f ? (f.videoWidth || f.width) : 0, fh = f ? (f.videoHeight || f.height) : 0;
    const w = (+o.s || 0.25) * W, h = fw ? w * fh / fw : w, X = o.cx * W - w / 2, Y = o.cy * H - h / 2;
    if (f && fw) { x.globalAlpha = Math.min(1, o.lv == null ? 1 : +o.lv); try { x.drawImage(f, X, Y, w, h); } catch (e) {} x.globalAlpha = 1; }
    return { x: X, y: Y, w, h };
  });
}
function dhOvReady(d) { return Promise.race([Promise.all(d.ovs.map(k => new Promise(r => { if (dhOvFrame(k, r)) r(); })).concat(d.sts.map(o => new Promise(r => { if (dhStFrame(o.k, r)) r(); })))), new Promise(r => setTimeout(r, 3000))]); }
/* ✨ an overlay in its own colour: its light (grey) × the colour, its own shape kept (the video does the same) */
function dhTint(src, hex, W, H, keep) {
  const c = keep || document.createElement('canvas'); if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
  const x = c.getContext('2d'); x.globalCompositeOperation = 'source-over'; x.clearRect(0, 0, W, H);
  x.filter = 'grayscale(1) brightness(1.3)'; try { x.drawImage(src, 0, 0, W, H); } catch (e) {} x.filter = 'none';
  x.globalCompositeOperation = 'multiply'; x.fillStyle = hex; x.fillRect(0, 0, W, H);
  x.globalCompositeOperation = 'destination-in'; try { x.drawImage(src, 0, 0, W, H); } catch (e) {} x.globalCompositeOperation = 'source-over';
  return c;
}
const dhOvC = (d, k) => d.ovCol && hexOk(d.ovCol[k]) ? hexN(d.ovCol[k]) : '';
function dhOvPut(x, d, W, H, live, redraw) {
  d.ovs.forEach(k => {
    let f = live && live[k] ? live[k] : dhOvFrame(k, redraw); if (!f) return;
    const col = dhOvC(d, k);
    if (col) { if (live && live[k]) { f.__tc = dhTint(f, col, W, H, f.__tc); f = f.__tc; } else { f.__t = f.__t || {}; const id = col + W; if (!f.__t[id]) f.__t[id] = dhTint(f, col, W, H); f = f.__t[id]; } }
    const lv = dhOvLv(d, k); x.globalAlpha = Math.min(1, lv); try { x.drawImage(f, 0, 0, W, H); if (lv > 1) { x.globalAlpha = Math.min(1, lv - 1); x.drawImage(f, 0, 0, W, H); } } catch (er) {}
    x.globalAlpha = 1;
  });
}
/** every layer (not the clip) on a clear canvas → {boxes: texts, sp: the spectrum's box} */
function dhCompose(c, d, o) {
  o = o || {}; const x = c.getContext('2d'), W = c.width, H = c.height; x.clearRect(0, 0, W, H);
  dhOvPut(x, d, W, H, o.live, o.redraw);
  const stb = dhStPut(x, d, W, H, o.liveSt, o.redraw);
  const boxes = dhTextPut(x, d, W, H);
  const sp = d.spectrum !== 'none' ? dhSpPut(x, d, o.spSrc || dhSpSrc(d.spectrum, dhCol(d)[1], W, H), W, H) : null;
  return { boxes, sp, stb };
}
/* the card's still poster: the first clip's frame + all the layers */
function dhPreview(P) {
  const d = dhState(P), box = $('dhPv'); if (!box) return; const c = box.querySelector('.pvC'); if (!c) return;
  const redraw = () => { if (document.body.contains(c)) dhCompose(c, d, { redraw }); };
  redraw(); dhFontsFor(P, d).then(redraw);
  const v = box.querySelector('.pvV'); if (v && !v.__seek) { v.__seek = 1; v.addEventListener('loadeddata', () => { try { v.currentTime = Math.min(1, (v.duration || 2) / 2); } catch (e) {} }, { once: true }); }
}
function dhRedrawTitle(P) { dhPreview(P); if (edOpen()) edDraw(); }
/* the 🎧 style pictures (the picker's tiles): drawn once, they stand still */
function dhSpAnim() {
  const col = dhCol(dhState(cur()))[1];
  document.querySelectorAll('canvas[data-sp]').forEach(c => { if (c.__drawn === c.dataset.sp + col) return; c.__drawn = c.dataset.sp + col;
    const x = c.getContext('2d'); x.clearRect(0, 0, c.width, c.height); x.drawImage(dhSpSrc(c.dataset.sp, col, c.width, c.height), 0, 0); });
}
/* the talk playing: 256 samples (−1…1) · 64 bars 0…1 (log, up to 4 kHz) like the video's */
let dhAn = null;
function dhAudioAn(au) {
  if (!au) return null;
  try { if (!au.__an) { const AC = window.AudioContext || window.webkitAudioContext; dhAn = dhAn || { ctx: new AC() }; au.__src = dhAn.ctx.createMediaElementSource(au); au.__an = dhAn.ctx.createAnalyser(); au.__an.fftSize = 1024; au.__src.connect(au.__an); au.__an.connect(dhAn.ctx.destination); au.addEventListener('play', () => { try { dhAn.ctx.resume(); } catch (e) {} }); } return au.__an; } catch (e) { return null; }
}
function dhLive(an, wb, fb, wave, freq) {
  an.getByteTimeDomainData(wb); for (let i = 0; i < 256; i++) wave[i] = Math.max(-1, Math.min(1, (wb[Math.floor(i * wb.length / 256)] - 128) / 128 * 2.2));
  an.getByteFrequencyData(fb); const sr = (an.context && an.context.sampleRate) || 44100, top = Math.max(8, Math.min(fb.length - 1, Math.floor(4000 / (sr / 2) * fb.length)));
  for (let i = 0; i < 64; i++) { const a0 = Math.max(1, Math.floor(Math.pow(top, i / 64))), a1 = Math.max(a0 + 1, Math.floor(Math.pow(top, (i + 1) / 64))); let m = 0; for (let j = a0; j < a1; j++) m = Math.max(m, fb[j]); freq[i] = Math.pow(m / 255, 1.5); }
}

/* ── the editor ── */
const ED = { pid: '', sel: null, play: false, raf: 0, drag: null, bg: 0, boxes: [], sp: null };
const edOpen = () => { const el = $('dhEd'); return !!(el && !el.hidden); };
window.__ed = () => ({ boxes: ED.boxes, sp: ED.sp, stb: ED.stb, sel: ED.sel, play: ED.play });
window.__dhResume = () => dhResume();     // tests: where the layers are
const edP = () => proj(ED.pid) || cur();
function dhEdit(P, sel) {
  const d = dhState(P); if (!d.clips.length) { toast('🎬 Video / ပုံ အရင်ထည့်ပါ'); return; }
  ED.pid = P.id; ED.sel = sel || ED.sel || null; ED.play = false; ED.bg = Math.min(ED.bg || 0, d.clips.length - 1);
  let el = $('dhEd'); if (!el) { el = document.createElement('div'); el.id = 'dhEd'; $('app').appendChild(el); el.addEventListener('click', edClick); el.addEventListener('input', edInput); }
  el.hidden = false;
  el.innerHTML = `<div class="edTop"><button type="button" class="edIb" data-ed="close" aria-label="Back">←</button><b>🎬 Edit</b><span class="small mute edHint">နှိပ် · ✋ ဆွဲ · ⤡ ချဲ့</span>
      <button type="button" class="btn sm" data-ed="play">▶ နားထောင်</button><button type="button" class="btn sm gold" data-ed="close">✓ ပြီး</button></div>
    <div class="edStage" id="edStage"><video class="edV" muted playsinline preload="auto"></video><img class="edI" alt="" hidden><canvas class="edC" width="960" height="540"></canvas><canvas class="edS" width="960" height="540"></canvas></div>
    <div class="edPlay" id="edPlay" hidden><input type="range" id="edSeek" min="0" max="1000" value="0" aria-label="Seek"><span class="small" id="edT">0:00</span></div>
    <div class="edScroll"><div class="edLayers" id="edLayers"></div><div class="edPanel" id="edPanel"></div></div>
    <div class="edTools"><button type="button" data-ed="add_ov"><i>✨</i><b>Overlay</b></button><button type="button" data-ed="add_sp"><i>🎧</i><b>အသံလှိုင်း</b></button><button type="button" data-ed="add_tx"><i>📝</i><b>စာ</b></button><button type="button" data-ed="add_st"><i>🏷</i><b>Sticker</b></button><button type="button" data-ed="sel:bg"><i>🎬</i><b>Video/ပုံ</b></button><button type="button" data-ed="thumb"><i>🖼</i><b>ပုံသိမ်း</b></button></div>`;
  edBg(); edRefresh(); edPointer();
  dhFontsFor(P, d).then(() => { if (edOpen()) edDraw(); });
}
function edClose() { edStop(); const el = $('dhEd'); if (el) { el.hidden = true; el.innerHTML = ''; } updateLive(); }
function edRefresh() { if (!edOpen()) return; edDraw(); edLayers(); edPanel(); }
/* the clip under everything (a still frame · a picture) */
function edBg() {
  const d = dhState(edP()), c = d.clips[ED.bg] || d.clips[0], st = $('edStage'); if (!st || !c) return;
  const v = st.querySelector('.edV'), im = st.querySelector('.edI');
  if (c.img) { v.hidden = true; try { v.pause(); } catch (e) {} im.hidden = false; im.src = stVoiceUrl(c.path); }
  else { im.hidden = true; v.hidden = false; v.src = stVoiceUrl(c.path); v.addEventListener('loadeddata', () => { try { v.currentTime = Math.min(1, (v.duration || 2) / 2); } catch (e) {} }, { once: true }); }
}
function edDraw() {
  const el = $('dhEd'); if (!el || el.hidden || ED.play) return; const c = el.querySelector('.edC'); if (!c) return;
  const r = dhCompose(c, dhState(edP()), { redraw: edDraw }); ED.boxes = r.boxes; ED.sp = r.sp; ED.stb = r.stb || []; edSelDraw();
}
/* the selected layer: a dashed box + ⤡ the corner to make it bigger / smaller */
function edRect() {
  const s = ED.sel; if (!s) return null;
  if (s.t === 'tx') return ED.boxes.find(b => b.k === s.k) || null;
  if (s.t === 'sp') return ED.sp;
  if (s.t === 'st') return (ED.stb || [])[s.i] || null;
  return null;
}
function edSelDraw() {
  const c = document.querySelector('#dhEd .edS'); if (!c) return; const x = c.getContext('2d'); x.clearRect(0, 0, c.width, c.height);
  const s = ED.sel; if (!s) return;
  x.save(); x.strokeStyle = '#FFD36B'; x.lineWidth = 3;
  if (s.t === 'ov' || s.t === 'bg' || s.t === 'mu') { x.setLineDash([12, 8]); x.strokeRect(4, 4, c.width - 8, c.height - 8); x.restore(); return; }
  const r = edRect(); if (!r) { x.restore(); return; }
  x.setLineDash([12, 8]); x.strokeRect(r.x, r.y, r.w, r.h); x.setLineDash([]);
  const hx = r.x + r.w, hy = r.y + r.h; x.fillStyle = '#FFD36B'; x.beginPath(); x.arc(hx, hy, 18, 0, 7); x.fill();
  x.fillStyle = '#1f1600'; x.font = '900 22px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('⤡', hx, hy + 1);
  x.restore();
}
/* ✋ on the picture: tap = pick · drag = move · ⤡ = size */
function edPointer() {
  const c = document.querySelector('#dhEd .edS'); if (!c) return;
  const pt = e => { const r = c.getBoundingClientRect(); return [(e.clientX - r.left) * c.width / r.width, (e.clientY - r.top) * c.height / r.height]; };
  const inR = (r, x, y, pad) => r && x >= r.x - pad && x <= r.x + r.w + pad && y >= r.y - pad && y <= r.y + r.h + pad;
  c.addEventListener('pointerdown', e => {
    if (ED.play) return; const d = dhState(edP()), [x, y] = pt(e); const cur0 = edRect();
    if (cur0 && Math.hypot(x - (cur0.x + cur0.w), y - (cur0.y + cur0.h)) < 40) {           // ⤡ the corner
      const cx = cur0.x + cur0.w / 2, cy = cur0.y + cur0.h / 2;
      ED.drag = { mode: 'size', cx, cy, d0: Math.max(10, Math.hypot(x - cx, y - cy)), s0: edSize(d) };
    } else {
      let hit = null;
      if (cur0 && inR(cur0, x, y, 4)) hit = ED.sel;                    // the selected one first (layers can overlap)
      else if (inR(ED.sp, x, y, 8)) hit = { t: 'sp' };
      else for (let i = ED.boxes.length - 1; i >= 0; i--) if (inR(ED.boxes[i], x, y, 10)) { hit = { t: 'tx', k: ED.boxes[i].k }; break; }
      if (!hit) for (let i = (ED.stb || []).length - 1; i >= 0; i--) if (inR(ED.stb[i], x, y, 6)) { hit = { t: 'st', i }; break; }
      ED.sel = hit; if (!hit) { ED.drag = null; edSelDraw(); edLayers(); edPanel(); return; }
      const p = edPos(d); ED.drag = { mode: 'move', dx: p[0] - x / c.width, dy: p[1] - y / c.height };
      edLayers(); edPanel();
    }
    try { c.setPointerCapture(e.pointerId); } catch (er) {} e.preventDefault(); edSelDraw();
  });
  c.addEventListener('pointermove', e => {
    if (!ED.drag) return; const d = dhState(edP()), [x, y] = pt(e);
    if (ED.drag.mode === 'move') edSetPos(d, Math.max(0.02, Math.min(0.98, x / c.width + ED.drag.dx)), Math.max(0.02, Math.min(0.98, y / c.height + ED.drag.dy)));
    else edSetSize(d, ED.drag.s0 * Math.hypot(x - ED.drag.cx, y - ED.drag.cy) / ED.drag.d0);
    edDraw();
  });
  const end = () => { if (!ED.drag) return; ED.drag = null; save(); edPanel(); dhPreview(edP()); };
  c.addEventListener('pointerup', end); c.addEventListener('pointercancel', end);
}
const r3 = v => Math.round(v * 1000) / 1000;
function edTxt(d, k) { return k === 'main' ? null : d.texts[k]; }
function edPos(d) { const s = ED.sel; if (s.t === 'st') { const o = d.sts[s.i]; return [o.cx, o.cy]; } if (s.t === 'sp') { const p = dhSpPlace(d); return [p.cx, p.cy]; } const o = edTxt(d, s.k); return o ? [o.x, o.y] : [d.tx, d.ty]; }
function edSetPos(d, x, y) { const s = ED.sel; if (!s) return; if (s.t === 'st') { const o = d.sts[s.i]; o.cx = r3(x); o.cy = r3(y); return; } if (s.t === 'sp') { d.sp = Object.assign({}, d.sp, { cx: r3(x), cy: r3(y) }); return; } const o = edTxt(d, s.k); if (o) { o.x = r3(x); o.y = r3(y); } else { d.tx = r3(x); d.ty = r3(y); } }
function edSize(d) { const s = ED.sel; if (s.t === 'st') return +d.sts[s.i].s || 0.25; if (s.t === 'sp') return dhSpPlace(d).s; const o = edTxt(d, s.k); return o ? +o.s || 1 : +d.ts || 1; }
function edSetSize(d, v) { const s = ED.sel; if (!s) return; if (s.t === 'st') { d.sts[s.i].s = r3(Math.max(0.05, Math.min(1, v))); return; } if (s.t === 'sp') { d.sp = Object.assign({}, d.sp, { s: r3(Math.max(0.3, Math.min(2.5, v))) }); return; } v = r3(Math.max(0.3, Math.min(3, v))); const o = edTxt(d, s.k); if (o) o.s = v; else d.ts = v; }

/* the layers, top first (like an editor's list) */
function edLayers() {
  const box = $('edLayers'); if (!box) return; const d = dhState(edP()), s = ED.sel || {};
  const row = (sel, ic, name, sub, del) => `<div class="edL${JSON.stringify(s) === JSON.stringify(sel) ? ' on' : ''}" data-ed="sel:${esc(JSON.stringify(sel))}"><span class="edLi">${ic}</span><span class="edLn"><b>${name}</b><small>${sub}</small></span>${del ? `<button type="button" class="edX" data-ed="del:${esc(JSON.stringify(sel))}" aria-label="Delete">🗑</button>` : ''}</div>`;
  const rows = [];
  if (d.spectrum !== 'none') rows.push(row({ t: 'sp' }, '🎧', esc(dhSpName(d.spectrum)), 'အသံလှိုင်း · ✋ ဆွဲ · ⤡ ချဲ့', true));
  dhTexts(d).slice().reverse().forEach(L => { const txt = String(L.t || '').trim() || String(L.sub || '').trim(); if (L.k !== 'main' || txt) rows.push(row({ t: 'tx', k: L.k }, '📝', esc((txt || 'စာ').slice(0, 30)), L.k === 'main' ? 'ခေါင်းစဉ်' : 'စာ', true)); });
  d.sts.map((o, i) => [o, i]).reverse().forEach(([o, i]) => rows.push(row({ t: 'st', i }, `<img src="dhamma/th/st_${esc(o.k)}.webp" alt="">`, esc(dhStName(o.k)), 'Sticker · ✋ ဆွဲ · ⤡ ချဲ့', true)));
  d.ovs.slice().reverse().forEach(k => rows.push(row({ t: 'ov', k }, `<img src="dhamma/th/${esc(k)}.webp" alt="">`, esc(dhOvName(k)), `Overlay · ${Math.round(dhOvLv(d, k) * 100)}%${dhOvC(d, k) ? ` · <i class="cpDot" style="background:${dhOvC(d, k)}"></i>` : ''}`, true)));
  rows.push(d.music ? row({ t: 'mu' }, '🎵', esc(String(d.music.name).slice(0, 30)), `နောက်ခံတီးလုံး · ${Math.round((d.music.vol || 0) * 100)}%`, true)
    : `<div class="edL edAdd" data-ed="music"><span class="edLi">🎵</span><span class="edLn"><b>နောက်ခံတီးလုံး ထည့်မယ်</b><small>ဖုန်းထဲက သီချင်း / တီးလုံး · အသံ နိမ့်နိမ့်</small></span><i>➕</i></div>`);
  rows.push(row({ t: 'bg' }, '🎬', `Video / ပုံ ${d.clips.length} ခု`, 'နောက်ခံ · ' + (d.clips.some(c => c.img) ? '🖼 ပုံပါ' : 'Flow video'), false));
  box.innerHTML = `<div class="lbl">🧱 Layers <small class="dim">· အပေါ်ဆုံး = ရှေ့ဆုံး</small></div>${rows.join('')}`;
}
/* the tools of the selected layer */
function edPanel() {
  const box = $('edPanel'); if (!box) return; const P = edP(), d = dhState(P), s = ED.sel;
  const chip = (on, attr, txt) => `<button type="button" class="dhc${on ? ' on' : ''}" ${attr}>${txt}</button>`;
  const range = (key, v, min, max, lab) => `<label class="edR"><span>${lab}</span><input type="range" data-ed-r="${key}" min="${min}" max="${max}" step="1" value="${Math.round(v)}"><b>${Math.round(v)}%</b></label>`;
  if (!s) { box.innerHTML = '<div class="small mute edEmpty">👆 ပုံပေါ်က စာ / အသံလှိုင်း ကို နှိပ်ပြီး ✋ ဆွဲ · ⤡ ချဲ့ — ဒါမှမဟုတ် အောက်က ✨ 🎧 📝 နဲ့ ထည့်ပါ</div>'; return; }
  if (s.t === 'tx') {
    const o = edTxt(d, s.k), L = o ? { t: o.t, c: o.c, f: o.f, s: o.s } : { t: d.title, c: d.tc, f: d.tf, s: d.ts };
    box.innerHTML = `<div class="lbl">📝 ${o ? 'စာ' : 'ခေါင်းစဉ်'}</div>
      ${o ? `<input class="dhIn" data-ed-t="${s.k}" maxlength="80" value="${esc(o.t)}" placeholder="စာသား">` : `<input id="dhTitle" class="dhIn" data-dh="title" maxlength="60" value="${esc(d.title)}" placeholder="ဥပမာ — မေတ္တာ တရားတော်">
      <input class="dhIn" data-dh="sub" maxlength="60" value="${esc(d.sub)}" placeholder="ဒုတိယစာကြောင်း (ဆရာတော် ဘွဲ့တော် · မထည့်လည်းရ)">`}
      ${range('size', (+L.s || 1) * 100, 30, 300, '⤡ အရွယ်')}
      <div class="dhRow">${chip(false, 'data-ed="pos:0.12"', '⬆ အပေါ်')}${chip(false, 'data-ed="pos:0.5"', '⏺ အလယ်')}${chip(false, 'data-ed="pos:0.8"', '⬇ အောက်')}</div>
      <div class="dhRow">${DH.TCOLORS.map(([k, g]) => `<button type="button" class="dhSw${L.c === k ? ' on' : ''}" data-ed="tc:${k}" style="background:linear-gradient(${g[0]},${g[1]})" aria-label="${k}"></button>`).join('')}${swHex(L.c) ? `<button type="button" class="dhSw on" data-ed="pick:tc" style="background:${swHex(L.c)}" aria-label="mine"></button>` : ''}<button type="button" class="dhc cpBtn" data-ed="pick:tc">🎨 RGB</button></div>
      <div class="dhRow">${DH.FONTS.map(([k, n]) => chip(L.f === k, `data-ed="tf:${k}"`, n)).join('')}${d.fonts.map(f => chip(L.f === f.key, `data-ed="tf:${f.key}"`, '🔤 ' + esc(f.name.slice(0, 16)))).join('')}${chip(false, 'data-do="dh_font"', '➕ Font ထည့်')}</div>`;
    return;
  }
  if (s.t === 'sp') {
    const p = dhSpPlace(d);
    box.innerHTML = `<div class="lbl">🎧 အသံလှိုင်း <small class="dim">· ${DS.LIST.length - 1} မျိုး</small></div>
      <div class="edSpS">${(isBook(P) ? DS.BOOK.map(k => DS.LIST.find(x => x[0] === k)).concat(DS.LIST.filter(x => !DS.BOOK.includes(x[0]))) : DS.LIST).filter(x => x && x[0] !== 'none').map(([k, l]) => `<button type="button" class="dhSpI${d.spectrum === k ? ' on' : ''}" data-ed="sp:${k}"><canvas data-sp="${k}" width="160" height="90"></canvas><b>${esc(l)}</b></button>`).join('')}</div>
      <div class="dhRow">${DH.COLORS.map(([k, hex]) => `<button type="button" class="dhSw${d.color === k ? ' on' : ''}" data-ed="color:${k}" style="background:${hex}" aria-label="${k}"></button>`).join('')}${swHex(d.color) ? `<button type="button" class="dhSw on" data-ed="pick:color" style="background:${swHex(d.color)}" aria-label="mine"></button>` : ''}<button type="button" class="dhc cpBtn" data-ed="pick:color">🎨 RGB</button></div>
      ${range('size', p.s * 100, 30, 250, '⤡ အရွယ်')}
      <div class="row"><button type="button" class="btn sm" data-ed="spreset">↺ နေရာ မူလ</button></div>`;
    dhSpAnim(); const on = box.querySelector('.dhSpI.on'); if (on) on.scrollIntoView({ block: 'nearest', inline: 'center' });
    return;
  }
  if (s.t === 'st') {
    const o = d.sts[s.i]; if (!o) { box.innerHTML = ''; return; }
    box.innerHTML = `<div class="lbl">🏷 ${esc(dhStName(o.k))}</div>${range('size', (+o.s || 0.25) * 100, 5, 100, '⤡ အရွယ်')}${range('stlv', (o.lv == null ? 1 : +o.lv) * 100, 10, 100, '💡 မြင်သာ')}
      <div class="row"><button type="button" class="btn sm" data-ed="add_st">🔄 ပြောင်း / ထပ်ထည့်</button><button type="button" class="btn sm" data-ed="del:${esc(JSON.stringify(s))}">🗑 ဖြုတ်</button></div>`;
    return;
  }
  if (s.t === 'mu') {
    const m = d.music; if (!m) { box.innerHTML = ''; return; }
    box.innerHTML = `<div class="lbl">🎵 ${esc(m.name)}</div>${range('mu', (m.vol || 0) * 100, 0, 60, '🔊 အသံ')}
      <div class="small mute">စကားသံ ကြားရအောင် 10–20% လောက် ထားပါ · တရား / စာအုပ် တစ်လျှောက် ပြန်ပြန် ဖွင့်မယ်</div>
      <div class="row"><button type="button" class="btn sm" data-ed="music">🎵 ပြောင်း</button><button type="button" class="btn sm" data-ed="del:${esc(JSON.stringify(s))}">🗑 ဖြုတ်</button></div>`;
    return;
  }
  if (s.t === 'ov') {
    const oc = dhOvC(d, s.k);
    box.innerHTML = `<div class="lbl">✨ ${esc(dhOvName(s.k))}</div>${range('ov', dhOvLv(d, s.k) * 100, 20, 140, '💡 အလင်း')}
      <div class="dhRow"><button type="button" class="dhc${oc ? '' : ' on'}" data-ed="ovc:">မူလ</button>${['#FFFFFF', '#FFD36B', '#FF9A3D', '#F27BB5', '#8FE3FF', '#3FD18A', '#C77DFF'].map(h => `<button type="button" class="dhSw${oc === h ? ' on' : ''}" data-ed="ovc:${h}" style="background:${h}" aria-label="${h}"></button>`).join('')}${oc && !['#FFFFFF', '#FFD36B', '#FF9A3D', '#F27BB5', '#8FE3FF', '#3FD18A', '#C77DFF'].includes(oc) ? `<button type="button" class="dhSw on" data-ed="pick:ov" style="background:${oc}" aria-label="mine"></button>` : ''}<button type="button" class="dhc cpBtn" data-ed="pick:ov">🎨 RGB</button></div>
      <div class="row"><button type="button" class="btn sm" data-ed="add_ov">🔄 ပြောင်း / ထပ်ထည့်</button><button type="button" class="btn sm" data-ed="del:${esc(JSON.stringify(s))}">🗑 ဖြုတ်</button></div>`;
    return;
  }
  box.innerHTML = `<div class="lbl">🎬 Video / ပုံ <small class="dim">· နှိပ်ရင် ဒီပုံနဲ့ ကြည့်</small></div>
    <div class="dhClips">${d.clips.map((c, k) => `<div class="dhClip${k === ED.bg ? ' on' : ''}" data-ed="bg:${k}">${c.img ? `<img src="${esc(stVoiceUrl(c.path))}" alt="">` : `<video muted playsinline preload="metadata" src="${esc(stVoiceUrl(c.path))}#t=0.5"></video>`}<small>${k + 1} · ${c.img ? '🖼' : C.mmss(c.sec)}</small></div>`).join('')}</div>
    <div class="row"><button type="button" class="btn sm" data-do="dh_clips">📁 Video / 🖼 ပုံ ထည့်</button>${d.clips.some(c => !c.img) ? chip(d.smooth, 'data-dh-set="smooth:toggle"', (d.smooth ? '✓ ' : '') + '🔁 ချောချော ဆက်') : ''}</div>`;
}
function edClick(e) {
  const dd = e.target.closest('[data-do]'); if (dd && !e.target.closest('[data-ed]')) { if (!dd.disabled) act(dd.dataset.do); return; }   // ➕ Font · 📁 add (the chat's own actions)
  const b = e.target.closest('[data-ed]'); if (!b) return; e.stopPropagation();
  const P = edP(), d = dhState(P), [k, ...r] = b.dataset.ed.split(':'), a = r.join(':');
  const done = () => { save(); edRefresh(); dhPreview(P); };
  switch (k) {
    case 'close': edClose(); return;
    case 'play': edPlay(!ED.play); return;
    case 'sel': ED.sel = a === 'bg' ? { t: 'bg' } : JSON.parse(a); edSelDraw(); edLayers(); edPanel(); return;
    case 'del': { const s = JSON.parse(a);
      if (s.t === 'sp') d.spectrum = 'none';
      else if (s.t === 'ov') { d.ovs = d.ovs.filter(x => x !== s.k); d.overlay = d.ovs[0] || 'none'; }
      else if (s.t === 'tx') { if (s.k === 'main') { d.title = ''; d.sub = ''; } else d.texts.splice(s.k, 1); }
      else if (s.t === 'st') d.sts.splice(s.i, 1);
      else if (s.t === 'mu') d.music = null;
      ED.sel = null; done(); updateLive(); return; }
    case 'add_ov': dhOvSheet(P); return;
    case 'add_st': dhStSheet(P); return;
    case 'music': act('dh_music'); return;
    case 'add_sp': if (d.spectrum === 'none') { d.spectrum = 'wave'; d.sp = null; } ED.sel = { t: 'sp' }; done(); return;
    case 'add_tx': d.texts.push({ t: 'စာသား', x: 0.5, y: 0.5, s: 0.8, c: 'white', f: d.tf || 'sans' }); ED.sel = { t: 'tx', k: d.texts.length - 1 }; done();
      setTimeout(() => { const i = document.querySelector('#edPanel [data-ed-t]'); if (i) { i.focus(); i.select(); } }, 50); return;
    case 'bg': ED.bg = +a; edBg(); edPanel(); return;
    case 'thumb': dhThumb(P); return;
    case 'sp': d.spectrum = a; d.sp = null; done(); toast('🎧 ' + dhSpName(a)); return;
    case 'spreset': d.sp = null; done(); return;
    case 'color': d.color = a; done(); return;
    case 'ovc': if (ED.sel && ED.sel.t === 'ov') { d.ovCol = Object.assign({}, d.ovCol, { [ED.sel.k]: a || null }); done(); } return;
    case 'pick': {          // 🎨 any colour · applied at once (the picture shows it)
      const s0 = ED.sel || {}, o = s0.t === 'tx' ? edTxt(d, s0.k) : null;
      const cur0 = a === 'tc' ? (o ? o.c : d.tc) : a === 'color' ? d.color : dhOvC(d, s0.k);
      const cur1 = hexOk(cur0) ? cur0 : a === 'tc' ? tcOf(cur0)[1][1] : a === 'color' ? dhCol(d)[1] : '#FFFFFF';
      colorSheet(a === 'tc' ? 'စာ အရောင်' : a === 'color' ? 'အသံလှိုင်း အရောင်' : 'Overlay အရောင်', cur1, hex => {
        if (a === 'tc') { if (o) o.c = hex; else d.tc = hex; } else if (a === 'color') d.color = hex; else if (s0.t === 'ov') d.ovCol = Object.assign({}, d.ovCol, { [s0.k]: hex });
        save(); edDraw(); edPanel(); edLayers(); dhPreview(P); });
      return; }
    case 'pos': { const o = ED.sel && ED.sel.t === 'tx' ? edTxt(d, ED.sel.k) : null; if (o) { o.y = +a; o.x = 0.5; } else { d.ty = +a; d.tx = 0.5; } done(); return; }
    case 'tc': case 'tf': { const o = ED.sel && ED.sel.t === 'tx' ? edTxt(d, ED.sel.k) : null; if (o) o[k === 'tc' ? 'c' : 'f'] = a; else d[k] = a;
      if (k === 'tf') dhFontLoad(P, a).then(() => { if (edOpen()) edDraw(); dhPreview(P); }); done(); return; }
  }
}
function edInput(e) {
  const el = e.target, P = edP(), d = dhState(P);
  if (el.dataset.edT != null) { const o = d.texts[+el.dataset.edT]; if (o) { o.t = el.value; save(); edDraw(); edLayers(); } return; }
  if (el.dataset.edR) { const v = +el.value / 100, lab = el.parentNode.querySelector('b'); if (lab) lab.textContent = el.value + '%';
    if (el.dataset.edR === 'size') edSetSize(d, v);
    else if (el.dataset.edR === 'stlv' && ED.sel && d.sts[ED.sel.i]) d.sts[ED.sel.i].lv = Math.round(v * 100) / 100;
    else if (el.dataset.edR === 'mu' && d.music) { d.music.vol = Math.round(v * 100) / 100; edLayers(); }
    else if (el.dataset.edR === 'ov' && ED.sel) { d.ovLv = Object.assign({}, d.ovLv, { [ED.sel.k]: Math.round(v * 100) / 100 }); }
    save(); edDraw(); if (el.dataset.edR === 'ov') edLayers(); return; }
  if (el.dataset.dh === 'title' || el.dataset.dh === 'sub') { edDraw(); edLayers(); }
}
/* ▶ နားထောင်: the clips play · overlays move · the spectrum follows the talk (from ✂ start) — stops on ⏸ / ✓ */
function edPlay(on) {
  const el = $('dhEd'); if (!el) return; const P = edP(), d = dhState(P), st = $('edStage'), c = st.querySelector('.edC'), btn = el.querySelector('[data-ed="play"]');
  if (!on) { edStop(); edDraw(); return; }
  if (!d.audio) { toast('🎧 တရားတော် အသံ အရင်ထည့်ပါ'); return; }
  ED.play = true; btn.textContent = '⏸ ရပ်'; $('edPlay').hidden = false; ED.sel = null; edSelDraw();
  const a0 = +d.a || 0, L = dhLen(d);
  const au = document.createElement('audio'); au.id = 'edA'; au.preload = 'auto'; if (/^https?:/.test(stVoiceUrl(d.audio.path))) au.crossOrigin = 'anonymous'; au.src = stVoiceUrl(d.audio.path); st.appendChild(au);
  au.addEventListener('loadedmetadata', () => { try { au.currentTime = a0; } catch (e) {} au.play().catch(() => {}); }, { once: true });
  au.addEventListener('timeupdate', () => { const t = au.currentTime - a0; if (t >= L) { edPlay(false); return; } const s = $('edSeek'); if (s) s.value = Math.round(Math.max(0, t) / L * 1000); const T = $('edT'); if (T) T.textContent = `${hms(Math.max(0, t))} / ${hms(L)}`; });
  $('edSeek').oninput = e2 => { au.currentTime = a0 + (+e2.target.value / 1000) * L; };
  const v = st.querySelector('.edV'), im = st.querySelector('.edI');
  const show = k => { const cl = d.clips[k]; ED.bg = k; clearTimeout(ED.it); if (!cl) return;
    if (cl.img) { v.hidden = true; try { v.pause(); } catch (e) {} im.hidden = false; im.src = stVoiceUrl(cl.path); if (d.clips.length > 1) ED.it = setTimeout(() => { if (ED.play) show((ED.bg + 1) % d.clips.length); }, 12000); }
    else { im.hidden = true; v.hidden = false; v.src = stVoiceUrl(cl.path); v.loop = d.clips.length === 1; v.play().catch(() => {}); } };
  v.onended = () => { if (ED.play && d.clips.length > 1) show((ED.bg + 1) % d.clips.length); };
  show(ED.bg || 0);
  const live = {}; d.ovs.forEach(k => { const o = document.createElement('video'); o.muted = true; o.loop = true; o.playsInline = true; o.src = `dhamma/ov_${k}.webm`; o.play().catch(() => {}); live[k] = o; });
  ED.live = live;
  const liveSt = d.sts.map(o => { const v2 = document.createElement('video'); v2.muted = true; v2.loop = true; v2.playsInline = true; v2.src = `dhamma/st_${o.k}.webm`; v2.play().catch(() => {}); return v2; }); ED.liveSt = liveSt;
  if (d.music) { const mu = document.createElement('audio'); mu.id = 'edM'; mu.loop = true; mu.volume = Math.min(1, d.music.vol || 0.15); mu.src = stVoiceUrl(d.music.path); st.appendChild(mu); mu.play().catch(() => {}); }
  const an = dhAudioAn(au), wb = an ? new Uint8Array(an.fftSize) : null, fb = an ? new Uint8Array(an.frequencyBinCount) : null;
  const wave = new Float32Array(256), freq = new Float32Array(64), hist = [], W = c.width, H = c.height;
  const off = document.createElement('canvas'); off.width = W; off.height = H; const ox = off.getContext('2d');
  const tx = document.createElement('canvas'); tx.width = W; tx.height = H; dhTextPut(tx.getContext('2d'), d, W, H);
  const x = c.getContext('2d');
  const tick = t => {
    if (!ED.play || !document.body.contains(c)) return;
    x.clearRect(0, 0, W, H);
    const ready = {}; for (const k in live) if (live[k].readyState >= 2) ready[k] = live[k];
    dhOvPut(x, d, W, H, ready, null); dhStPut(x, d, W, H, liveSt, null); x.drawImage(tx, 0, 0);
    if (d.spectrum !== 'none') {
      if (an && !au.paused) dhLive(an, wb, fb, wave, freq); else DS.fake(t, wave, freq);
      if (d.spectrum === 'heat') { hist.push(Array.from(freq)); if (hist.length > 240) hist.shift(); }
      ox.clearRect(0, 0, W, H); DS.draw(ox, d.spectrum, { W, H, wave, freq, hist, col: dhCol(d)[1] }); dhSpPut(x, d, off, W, H);
    }
    ED.raf = requestAnimationFrame(tick);
  };
  ED.raf = requestAnimationFrame(tick);
}
function edStop() {
  ED.play = false; cancelAnimationFrame(ED.raf || 0); clearTimeout(ED.it);
  const el = $('dhEd'); if (!el) return;
  const au = $('edA'); if (au) { try { au.pause(); } catch (e) {} au.remove(); }
  const mu = $('edM'); if (mu) { try { mu.pause(); } catch (e) {} mu.remove(); }
  (ED.liveSt || []).forEach(v => { try { v.pause(); v.removeAttribute('src'); v.load(); } catch (e) {} }); ED.liveSt = null;
  for (const k in (ED.live || {})) { try { ED.live[k].pause(); ED.live[k].removeAttribute('src'); ED.live[k].load(); } catch (e) {} } ED.live = null;
  const v = el.querySelector('.edV'); if (v) { try { v.pause(); } catch (e) {} }
  const btn = el.querySelector('[data-ed="play"]'); if (btn) btn.textContent = '▶ နားထောင်'; const pl = $('edPlay'); if (pl) pl.hidden = true;
}

function dhTpl(P) {
  const d = dhState(P); let g = DH.TEMPLATES.find(x => x.id === +d.tpl)?.g || 0;
  const body = () => `<div class="dhG">${DH.GROUPS.map(([l], k) => `<button type="button" class="dhc${k === g ? ' on' : ''}" data-g="${k}">${esc(l)}</button>`).join('')}</div>
    <div class="dhTl">${DH.TEMPLATES.filter(x => x.g === g).map(x => `<button type="button" class="dhTi${+d.tpl === x.id ? ' on' : ''}" data-t="${x.id}"><span class="tn">#${x.id}</span><b>${esc(x.mm)}</b><small>${esc(x.en)}</small></button>`).join('')}</div>`;
  sheet('🎨 Scene ၁၀၀ — ရွေးပါ', body(), [{ label: 'ပိတ်' }]);
  const B = $('shBody');
  B.onclick = e => {
    const gb = e.target.closest('[data-g]'); if (gb) { g = +gb.dataset.g; B.innerHTML = body(); return; }
    const tb = e.target.closest('[data-t]'); if (tb) { d.tpl = +tb.dataset.t; save(); closeSheet(); updateLive(); toast('🎨 #' + d.tpl + ' ' + (DH.TEMPLATES[d.tpl - 1] || {}).mm); }
  };
}
const dhOvOrder = P => { const all = DH.OVERLAYS.filter(o => o[0] !== 'none'); if (!isBook(P)) return all; const f = DH.BOOK_OVERLAYS.map(k => all.find(o => o[0] === k)).filter(Boolean); return f.concat(all.filter(o => !DH.BOOK_OVERLAYS.includes(o[0]))); };
/* ✨ 40 overlays as a picture grid · tap = ✓ (up to 3, in order) · tap again = off */
function dhOvSheet(P) {
  const d = dhState(P); let sel = d.ovs.slice();
  const body = () => `<div class="small mute dhOvHint">✓ ${sel.length}/${OV_MAX} · ${sel.length ? esc(sel.map(dhOvName).join(' + ')) : 'နှိပ်ပြီး ရွေးပါ (၃ မျိုးထိ)'}</div>
    <div class="dhOvG">${dhOvOrder(P).map(([k, l]) => { const n = sel.indexOf(k); return `<button type="button" class="dhOvI${n >= 0 ? ' on' : ''}" data-ov="${k}">${n >= 0 ? `<em>${n + 1}</em>` : ''}<img src="dhamma/th/${k}.webp" alt="" loading="lazy"><b>${esc(l)}</b></button>`; }).join('')}</div>`;
  const done = () => { d.ovs = sel.slice(0, OV_MAX); d.overlay = d.ovs[0] || 'none'; save(); updateLive(); toast('✨ ' + dhOvNames(d)); };
  sheet(`✨ Overlay — ${DH.OVERLAYS.length - 1} မျိုး`, body(), [{ label: '✕ မပါ', fn: () => { sel = []; done(); } }, { label: '✓ ပြီးပြီ', gold: true, fn: done }]);
  const B = $('shBody'), keep = B.scrollTop;
  B.onclick = e => { const b = e.target.closest('[data-ov]'); if (!b) return; const k = b.dataset.ov, i = sel.indexOf(k);
    if (i >= 0) sel.splice(i, 1); else { if (sel.length >= OV_MAX) { toast(`✨ ${OV_MAX} မျိုးထိပဲ — တစ်ခု ဖြုတ်ပြီးမှ ထပ်ရွေး`); return; } sel.push(k); }
    const g = B.querySelector('.dhOvG'), st = g ? g.scrollTop : 0; B.innerHTML = body(); const g2 = B.querySelector('.dhOvG'); if (g2) g2.scrollTop = st; void keep; };
}
/* 🏷 0.23.0 stickers: 💿 📖 📚 🔴 👍 🔔 ➕ — tap = on the picture (then ✋ move · ⤡ size) */
function dhStSheet(P) {
  const d = dhState(P);
  sheet('🏷 Sticker — ✋ ဆွဲ · ⤡ ချဲ့ လို့ရ', `<div class="dhOvG dhStG">${DH.STICKERS.map(([k, l]) => `<button type="button" class="dhOvI" data-stk="${k}"><img src="dhamma/th/st_${k}.webp" alt="" loading="lazy"><b>${esc(l)}</b></button>`).join('')}</div>`, [{ label: 'ပိတ်' }]);
  $('shBody').onclick = e => { const b = e.target.closest('[data-stk]'); if (!b) return; const S0 = DH.STICKERS.find(x => x[0] === b.dataset.stk);
    if (d.sts.length >= 6) { toast('🏷 ၆ ခုထိပဲ'); return; }
    d.sts.push({ k: S0[0], cx: S0[2], cy: S0[3], s: S0[4], lv: 1 }); save(); closeSheet(); ED.sel = { t: 'st', i: d.sts.length - 1 }; if (edOpen()) edRefresh(); dhPreview(P); toast('🏷 ' + S0[1]); };
}
/* 🎧 23 spectrum styles · each tile moves (the same drawing as the preview and the video) */
function dhSpSheet(P) {
  const d = dhState(P);
  sheet(`🎧 အသံလှိုင်း — ${DS.LIST.length - 1} မျိုး`, `<div class="dhSpG">${DS.LIST.map(([k, l]) => `<button type="button" class="dhSpI${d.spectrum === k ? ' on' : ''}" data-spk="${k}">${k === 'none' ? '<span>✕</span>' : `<canvas data-sp="${k}" width="192" height="108"></canvas>`}<b>${esc(l)}</b></button>`).join('')}</div>`, [{ label: 'ပိတ်' }]);
  $('shBody').onclick = e => { const b = e.target.closest('[data-spk]'); if (!b) return; d.spectrum = b.dataset.spk; save(); closeSheet(); updateLive(); toast('🎧 ' + dhSpName(d.spectrum)); };
  dhSpAnim();
}
function dhCopy(t, msg) { if (N) call('copyText', t); else { try { navigator.clipboard.writeText(t).catch(() => {}); } catch (e) {} toast(msg || '📋 ကူးပြီး'); } window.__clip = t; }
async function dhRender(P, m) {
  const d = dhState(P); if (!d.audio || !d.clips.length) return;
  if (DHJ.pid) { toast('⏳ ထုတ်နေတုန်းပါ'); return; }
  if (!m) return speedPick(P, x => dhRender(P, x), 'တရားတော် video');
  const sz = dhSize(P, m), a = Math.max(0, +d.a || 0), b = Math.min(d.audio.sec || 1e9, +d.b || d.audio.sec);
  if (!(b - a >= 5)) { toast('✂ အစ / အဆုံး ပြန်ကြည့်ပါ (၅ စက္ကန့်ထက် ရှည်ရမယ်)'); return; }
  let title = '';
  if (dhHasText(d)) { await dhFontsFor(P, d); const cv = document.createElement('canvas'); cv.width = sz.w; cv.height = sz.h; dhTitleDraw(cv, d); title = call('saveOverlayImage', 'dhamma_title', cv.toDataURL('image/png')) || ''; }
  const rgb = dhCol(d)[2];
  const plan = { audio: d.audio.path, a, b, clips: d.clips.map(c => ({ path: c.path, sec: c.sec, img: !!c.img })), w: sz.w, h: sz.h, fps: 24, spectrum: d.spectrum,
    spec: dhSpecPlan(d, sz.w, sz.h, rgb), color: rgb, overlayKeys: d.ovs.slice(0, OV_MAX), levels: d.ovs.slice(0, OV_MAX).map(k => dhOvLv(d, k)), ovColors: d.ovs.slice(0, OV_MAX).map(k => dhOvC(d, k)), pid: P.id,
    title, smooth: !!d.smooth, codec: P.codec || 'auto', speed: m, kind: isBook(P) ? 'book' : 'dhamma',
    stickers: d.sts.map(o => ({ key: o.k, cx: o.cx, cy: o.cy, s: o.s, lv: o.lv == null ? 1 : o.lv })), music: d.music ? { path: d.music.path, vol: d.music.vol } : null };
  window.__dhPlan = plan;
  DHJ.pid = P.id; DHJ.pct = 0; DHJ.text = '🎬 စနေပြီ…'; DHJ.t0 = Date.now(); d.out = null; d.open = 5; save(); updateLive();
  call('dhammaRender', JSON.stringify(plan));
  // 🔋 the phone's battery saver can still stop it → ask once to leave the app alone
  if (N && !S.batAsked && call('batteryFree') === false) { S.batAsked = 1; save(); bot('🎬 app ပိတ်ထားလည်း ဆက်ထုတ်နေမယ် (notification မှာ % · ✕)\n🔋 Xiaomi · Oppo · Vivo ဖုန်းတွေက battery saver နဲ့ ရပ်ပစ်တတ်လို့ — တစ်ခါပဲ ခွင့်ပြုပေးပါ', [ch('🔋 Battery ခွင့်ပြု', 'battery', true)], null, P); }
}
/* 🅶 0.21.0 the page (re)opens: a render going on in the background → its % here · one that ended meanwhile → its result */
function dhResume() {
  if (!N) return; let st; try { st = JSON.parse(call('dhammaState') || '{}'); } catch (e) { return; }
  if (st.busy && st.pid && proj(st.pid)) { DHJ.pid = st.pid; DHJ.pct = +st.pct || 0; DHJ.text = st.text || ''; DHJ.t0 = DHJ.t0 || Date.now(); if (S.cur === st.pid) updateLive(); }
  else if (st.result) Recap.onDhammaDone(st.result);
}
/* 🖼 the moment on the editor (or the first clip) → the phone reads that frame itself + every layer the page draws → Pictures */
async function dhThumb(P) {
  const d = dhState(P), k = edOpen() ? (ED.bg || 0) : 0, c = d.clips[k] || d.clips[0]; if (!c) { toast('🎬 Video / ပုံ အရင်ထည့်ပါ'); return; }
  const v = edOpen() ? document.querySelector('#dhEd .edV') : null, sec = c.img ? 0 : (v && !v.hidden && v.currentTime > 0 ? v.currentTime : 1);
  await dhFontsFor(P, d); await dhOvReady(d);
  const cv = document.createElement('canvas'); cv.width = 1280; cv.height = 720; dhCompose(cv, d);
  let title = ''; try { title = cv.toDataURL('image/png'); } catch (e) {        // overlays read from files can lock the canvas → texts + spectrum only
    const c2 = document.createElement('canvas'); c2.width = 1280; c2.height = 720; const x = c2.getContext('2d');      // a fresh canvas (a locked one stays locked)
    dhTextPut(x, d, 1280, 720); if (d.spectrum !== 'none') dhSpPut(x, d, dhSpSrc(d.spectrum, dhCol(d)[1], 1280, 720), 1280, 720); try { title = c2.toDataURL('image/png'); } catch (e2) {} }
  const job = { path: c.path, sec: Math.round(sec * 1000) / 1000, img: !!c.img, title };
  window.__thumb = { path: job.path, sec: job.sec, img: job.img, title: title.length };
  const ok = N ? !!call('dhammaThumb', JSON.stringify(job)) : true;
  dhCopy(DH.thumbPrompt({ title: d.title, sub: d.sub }), '📋 Thumbnail prompt ကူးပြီး');
  if (ok) bot('🖼 ပုံ သိမ်းပြီ (Pictures/Zippy_Cut_Pro) · 📋 Thumbnail prompt ကူးပြီး\nGemini / ChatGPT မှာ ➕ ပုံထည့် → prompt paste → ပို့', [ch('↗ Gemini', 'open_gemini', true), ch('↗ ChatGPT', 'dh_gpt')], null, P);
}
/* 🎧 the spectrum for the render: dhamma_spec.js's graph, moved / sized where the user put it on 🎬 Edit */
function dhSpecPlan(d, w, h, rgb) {
  const g = DS.graph(d.spectrum, { w, h, fps: 24, rgb }); if (!g) return null;
  const p = dhSpPlace(d), b = p.b, moved = Math.abs(p.cx - b.cx) > 0.002 || Math.abs(p.cy - b.cy) > 0.002, sized = Math.abs(p.s - 1) > 0.005;
  if (sized) g.g = g.g.replace(/\[sp\]$/, '[sp0]') + `;[sp0]scale=trunc(iw*${p.s.toFixed(3)}/2)*2:-2[sp]`;
  if (moved || sized) { g.x = `W*${p.cx.toFixed(4)}-w/2`; g.y = `H*${p.cy.toFixed(4)}-h/2`; }
  return g;
}
/* card input · chips · ▾ steps · title tools */
document.addEventListener('input', e => {
  const el = e.target; if (!el.dataset || !el.dataset.dh) return; const P = cur(); if (!hasDh(P)) return; const d = dhState(P), k = el.dataset.dh;
  if (k === 'a' || k === 'b') { const v = parseHms(el.value); if (isFinite(v)) { d[k] = Math.max(0, Math.min(d.audio ? d.audio.sec : v, v)); const L = $('dhLen'); if (L) L.textContent = hms(dhLen(d)); save(); } return; }
  d[k] = el.value; save();
  if (k === 'title' || k === 'sub') dhRedrawTitle(P);
});
document.addEventListener('click', e => {
  const P = cur(); if (!hasDh(P)) return; const d = dhState(P);
  const o = e.target.closest('[data-dh-open]'); if (o) { const n = +o.dataset.dhOpen; d.open = (+d.open || dhStep(d)) === n && o.classList.contains('dhH') ? -1 : n; save(); updateLive(); return; }
  const ps = e.target.closest('[data-dh-pos]'); if (ps) { d.ty = +ps.dataset.dhPos; d.tx = 0.5; save(); dhRedrawTitle(P); return; }
  const sz = e.target.closest('[data-dh-size]'); if (sz) { d.ts = Math.round(Math.max(0.5, Math.min(2.2, (+d.ts || 1) + 0.12 * +sz.dataset.dhSize)) * 100) / 100; save(); dhRedrawTitle(P); return; }
  const b = e.target.closest('[data-dh-set]'); if (!b) return;
  const [k, v] = b.dataset.dhSet.split(':'); d[k] = v === 'toggle' ? !d[k] : k === 'level' ? +v : v; save();
  if (k === 'tc' || k === 'tf') { if (k === 'tf') dhFontLoad(P, v).then(() => dhRedrawTitle(P)); document.querySelectorAll(`[data-dh-set^="${k}:"]`).forEach(x => x.classList.toggle('on', x === b || x.dataset.dhSet === b.dataset.dhSet)); dhRedrawTitle(P); return; }
  updateLive();
});
/* ───────── 🅴 0.6.0 Audio Book — your own script (typed / pasted) → lines one by one → 🎙 the Voice Over Studio
   (Mic only · read at your own pace · 📚 Audio Book effect first) → 💾 MP3 (the whole book or one chapter) ───────── */
const isBook = P => !!(P && P.flow === 'book');
function bookSetup(P) {
  P.flow = 'book'; P.bookText = P.bookText || ''; P.parts = P.parts || [];
  const v = vosState(P); if (!v.preset && !P.bookFxSet) { v.preset = 'book'; P.voFx = 'book'; P.bookFxSet = 1; }
}
function bookCard(P) { bot(P.pdf ? '🅴 Audio Book 📖 — PDF စာအုပ်ကို စာမျက်နှာ တစ်ခုချင်း 🎙 ကိုယ်တိုင် ဖတ်သွင်းမယ်' : '🅴 Audio Book 📖 — script ထည့်ပြီး 🎙 ကိုယ်တိုင် ဖတ်သွင်းမယ်', null, { type: 'book' }, P); }
function bookStats(P) {
  let all = 0, rd = 0;
  (P.parts || []).forEach((p, i) => vosLines(P, i).forEach(x => { all++; if (vosReady(P, i, x.key)) rd++; }));
  return { all, rd, ch: (P.parts || []).length };
}
function bookCardHtml(P) {
  const st = bookStats(P), ps = P.parts || [];
  if (P.pdf) return `<div class="card gold bkc"><div class="ch"><b>📖 Audio Book · PDF</b><span class="small dim">${st.all} မျက်နှာ</span></div>
    <div class="bkPdf">📄 ${esc(String(P.pdf.name || P.name).slice(0, 60))}</div>
    <div class="small mute">စာမျက်နှာ တစ်ခုချင်း ပြမယ် — ဖတ်ပြီး Next ⏭ (လက်နှစ်ချောင်းနဲ့ ချဲ့/ချုံ့)</div>
    <button class="btn wide" data-do="book_read">📖 စာအုပ် ဖွင့်ဖတ်မယ်</button>
    <button class="btn gold wide" data-do="book_rec"${st.all ? '' : ' disabled'}>🎙 အသံသွင်းမယ် · ✓ ${st.rd}/${st.all}</button>
    <button class="btn wide" data-do="book_mp3"${st.rd ? '' : ' disabled'}>💾 MP3 သိမ်းမယ်${st.rd && st.rd < st.all ? ` (${st.rd} မျက်နှာ)` : ''}</button>
    <button class="btn wide${st.rd && st.rd === st.all ? ' gold' : ''}" data-do="book_video"${st.rd ? '' : ' disabled'}>🎬 YouTube Video လုပ်မယ် (ပုံ · loop · လှိုင်း · overlay)</button></div>`;
  const chs = ps.length > 1 ? `<div class="bkChs">${ps.map((p, i) => { const L = vosLines(P, i), r = L.filter(x => vosReady(P, i, x.key)).length;
    return `<div class="bkCh"><span>${i + 1}. ${esc((p.title || 'အခန်း ' + (i + 1)).slice(0, 28))}</span><small>${r}/${L.length}</small><button class="btn sm" data-do="vimp:${i}" title="AI အသံဖိုင်">📁</button><button class="btn sm" data-do="book_mp3:${i}"${r ? '' : ' disabled'}>💾</button></div>`; }).join('')}</div>` : '';
  return `<div class="card gold bkc"><div class="ch"><b>📖 Audio Book · Script</b><span class="small dim">${st.all ? `${st.all} ကြောင်း${st.ch > 1 ? ` · ${st.ch} ခန်း` : ''}` : 'စာ မထည့်ရသေး'}</span></div>
    <textarea class="bkTxt" rows="7" spellcheck="false" placeholder="Script ကို ဒီမှာ ရိုက် / paste ပါ — တစ်ကြောင်းစီ ဖတ်ဖို့ ပြမယ်&#10;# အခန်း ၁ လို ရေးရင် အခန်းခွဲမယ်">${esc(P.bookText || '')}</textarea>
    <div class="row"><button class="btn sm" data-do="book_paste">📋 Paste</button><button class="btn sm gold" data-do="book_apply">✓ စာကြောင်းခွဲ</button></div>
    ${chs}
    <button class="btn gold wide" data-do="book_rec"${st.all ? '' : ' disabled'}>🎙 အသံသွင်းမယ်${st.all ? ` · ✓ ${st.rd}/${st.all}` : ''}</button>
    ${ps.length <= 1 ? `<button class="btn wide" data-do="vimp:0"${st.all ? '' : ' disabled'}>📁 AI အသံဖိုင် ထည့်မယ် (VoicerTool …)</button>` : ''}
    <button class="btn wide" data-do="book_mp3"${st.rd ? '' : ' disabled'}>💾 MP3 သိမ်းမယ်${st.rd && st.rd < st.all ? ` (${st.rd} ကြောင်း)` : ''}</button>
    <button class="btn wide${st.rd && st.rd === st.all ? ' gold' : ''}" data-do="book_video"${st.rd ? '' : ' disabled'}>🎬 YouTube Video လုပ်မယ် (ပုံ · loop · လှိုင်း · overlay)</button></div>`;
}
document.addEventListener('input', e => { if (e.target.classList && e.target.classList.contains('bkTxt')) { const P = cur(); if (isBook(P)) { P.bookText = e.target.value; save(); } } });
function bookPaste(P) {
  const t = N ? call('pasteText') : (window.__mockPaste ? window.__mockPaste(0) : '');
  if (!t || !t.trim()) { toast('📋 Clipboard ထဲ စာမရှိဘူး'); return; }
  P.bookText = (P.bookText ? P.bookText.replace(/\s*$/, '\n') : '') + t; save();
  document.querySelectorAll('.bkTxt').forEach(x => { x.value = P.bookText; });
  toast('📋 ထည့်ပြီး — ✓ စာကြောင်းခွဲ နှိပ်ပါ');
}
/** ✓ the script → chapters → lines (a line read already keeps its voice while its words stay the same) */
function bookApply(P) {
  if (P.pdf) { toast('📖 PDF စာအုပ် — စာမျက်နှာ တစ်ခုချင်း ဖတ်သွင်းပါ'); return; }
  const bx = document.querySelectorAll('#chat .bkTxt'), box = bx[bx.length - 1]; if (box) P.bookText = box.value;   // the newest card
  const chs = C.bookParse(P.bookText, 180);
  if (!chs.length) { toast('📝 Script ထည့်ပါ'); return; }
  const old = P.parts || [], v = vosState(P), segs = {};
  P.parts = chs.map((c, i) => {
    const o = old[i] || {}, oldPlan = o.plan || [], used = {}, rec = {};
    c.lines.forEach((t, k) => {                     // a line read before keeps its voice even when lines above it were added / taken out
      const j = oldPlan.findIndex((x, n) => !used[n] && x.text === t); if (j < 0) return; used[j] = 1;
      if (o.rec && o.rec[j]) rec[k] = o.rec[j];
      const sg = v.segs[vosId(i, j)]; if (sg) segs[vosId(i, k)] = sg;
    });
    return { title: c.title, plan: c.lines.map(t => ({ letter: '', text: t, times: [0, 0], talks: [] })), rec, ov: {} };
  });
  v.segs = segs; v.undo = []; v.pi = Math.min(v.pi || 0, P.parts.length - 1); v.k = 0;
  save(); renderHead();
  const st = bookStats(P);
  bot(`✓ ${st.all} ကြောင်း${st.ch > 1 ? ` · ${st.ch} ခန်း` : ''} — 🎙 နှိပ်ပြီး တစ်ကြောင်းချင်း ဖတ်ပါ`, null, { type: 'book' }, P);
}
function bookRec(P) {
  if (!bookStats(P).all) { toast('📝 Script ထည့်ပြီး ✓ စာကြောင်းခွဲ အရင်နှိပ်ပါ'); return; }
  const v = vosState(P); vosFirstOpen(P, v.pi || 0); vosOpen();
}
/** 💾 the whole book (ch = -1) or one chapter, in order, every line that has its cleaned voice (with the effect) */
function bookMp3(P, ch, keep) {
  const v = vosState(P), files = [];
  (P.parts || []).forEach((p, i) => { if (ch >= 0 && i !== ch) return;
    vosLines(P, i).forEach(x => { const r = vosReady(P, i, x.key); if (!r) return; const f = v.preset && r.fx && r.fx[v.preset]; files.push(f && f.path ? f.path : r.path); }); });
  if (!files.length) { toast('🎙 အသံ မသွင်းရသေးဘူး'); return; }
  const nm = (P.name || 'AudioBook') + (ch >= 0 ? '_ch' + (ch + 1) : '');
  call('voExport', JSON.stringify({ files, name: nm.replace(/\s+/g, '_'), gap: 0.5, keep: !!keep }));
  window.__bookExport = { files, name: nm, keep: !!keep }; toast(`💾 MP3 လုပ်နေတယ် (${files.length} ကြောင်း)…`);
}

function chooseFlow(P, f) {
  if (f === 'dhamma') {
    if (isDhamma(P)) { dhCard(P); return; }
    if (P.video || (P.parts || []).length || isBook(P)) { bot('ဒီ project က တခြား flow နဲ့ စထားပြီ — 🅶 တရားတော် အတွက် Project အသစ် ဖွင့်မယ်', [ch('🆕 🅶 တရားတော်', 'new_dhamma', true)]); return; }
    dhammaSetup(P); save(); me('🅶 တရားတော်', P); renderChat(); dhCard(P); renderHead(); return;
  }
  if (f === 'book') {
    if (P.flow === 'book') { bookCard(P); return; }
    if (P.ytWait) { bot('🅴 Audio Book က video မသုံးဘူး — ဒီ video အတွက် 🅰 · 🅱 · 🅲 · 🅳 တစ်ခု ရွေးပါ (Audio Book ကို Project အသစ်နဲ့ ဖွင့်လို့ရ)', [ch('🆕 🅴 Audio Book', 'new_book')]); return; }
    if (P.video || (P.parts || []).length) { bot('ဒီ project က တခြား flow နဲ့ စထားပြီ — 🅴 Audio Book အတွက် Project အသစ် ဖွင့်မယ်', [ch('🆕 🅴 Audio Book', 'new_book', true)]); return; }
    bookSetup(P); save(); me('🅴 Audio Book', P); renderChat(); bookCard(P); renderHead(); return;
  }
  if (f === 'cartoon') {
    if (P.flow === 'cartoon' && P.video) { bot('🅳 Hindi cartoon နဲ့ လုပ်နေတုန်းပါ 👍', statusChips(P)); return; }
    if (P.flow && P.flow !== 'cartoon' && (P.video || (P.parts || []).length)) { bot('ဒီ project က တခြား flow နဲ့ စထားပြီ — 🅳 အတွက် Project အသစ် ဖွင့်မယ်', [ch('🆕 🅳 Project အသစ်', 'new_cartoon', true)]); return; }
    cartoonSetup(P); save(); me('🅳 Hindi cartoon', P); renderChat(); if (!flowTake(P)) greetCartoon(P); renderHead(); return;
  }
  if (f === 'work') {
    if (P.flow === 'work' && P.video) { bot('🅵 Workflow Process နဲ့ လုပ်နေတုန်းပါ 👍', statusChips(P)); return; }
    if (P.flow && P.flow !== 'work' && (P.video || (P.parts || []).length)) { bot('ဒီ project က တခြား flow နဲ့ စထားပြီ — 🅵 အတွက် Project အသစ် ဖွင့်မယ်', [ch('🆕 🅵 Project အသစ်', 'new_work', true)]); return; }
    P.flow = 'work'; P.wstyle = 'doc'; save(); me('🅵 Workflow Process', P); renderChat(); if (!flowTake(P)) greetWork(P); renderHead(); return;
  }
  if (f === 'real') {
    if (P.flow === 'real' && P.video) { bot('🅰 Real Recap နဲ့ လုပ်နေတုန်းပါ 👍', statusChips(P)); return; }
    P.flow = 'real'; save(); me('🅰 Real Recap', P); renderChat(); if (!flowTake(P)) greetReal(P); renderHead(); return;
  }
  if (f === 'dub' || f === 'story') {
    const want = f === 'dub' ? 'dub' : (P.style && P.style !== 'dub' ? P.style : 'dialogue');
    if (P.flow && P.flow !== 'story' && (P.video || (P.parts || []).length)) { bot('ဒီ project က 🅰 Real Recap နဲ့ စထားပြီ — 🅱 အတွက် Project အသစ် ဖွင့်မယ်', [ch('🆕 🅱 Project အသစ်', 'new_story', true)]); return; }
    P.flow = 'story'; P.style = want; save(); me(want === 'dub' ? '🅲 စကားပြော Dub' : '🅱 ဇာတ်လမ်းတစ်ခုလုံးပြော', P); renderChat(); if (!flowTake(P)) greetStory(P); renderHead(); return;
  }
}
/** ▶ 0.7.1 a video came in before a flow was chosen (YouTube · 🆕 new project) → ask the flow first, then ✂ */
function askFlowFor(P, v) {
  P.ytWait = v; save();
  bot(`🎬 **${v.name}** · ${C.mmss(v.dur)} ရပြီ\nဒီ video နဲ့ ဘာလုပ်မလဲ? ပုံကို နှိပ်ပြီး ရွေးပါ 👇`, null, { type: 'flow' }, P);
}
function flowTake(P) { const v = P.ytWait; if (!v) return false; P.ytWait = null; takeVideo(P, v, true); return true; }

/* ───────── 🅳 Hindi cartoon · မြန်မာ style — Real Recap's format (tags · picture times · TALK · ZIPPY captions),
   told like a bedtime story, ~50 % of the cartoon (40–60 %) · every phrase its own shot · 5′ parts at 2× · clips 0.8× (cartoon moves look right) ───────── */
const isCartoon = P => !!(P && P.flow === 'cartoon');
const CARTOON_MIN = 5;
function cartoonSetup(P) {
  P.flow = 'cartoon'; P.slow = 0.8;
  if (!P.voiceOk) { P.voice = langOf(P).code === 'my' ? 'my-MM-NilarNeural' : langOf(P).tts; P.rate = -5; }
  if (!P.fx) P.fx = RecapFx.clean({ cap: { color: '#ffe600', outline: true, bg: 'none', size: .068, len: 'mid' } });   // cartoon captions
}
function greetCartoon(P) {
  bot('🅳 Hindi cartoon · မြန်မာ style 🎨', [ch('🎬 Video ရွေး', 'pick_video', true)], null, P);
}

/* 🅳 an older answer may still carry "@ ymin,xmin,ymax,xmax" boxes — they are taken out before reading (no zoom by box any more) */
const BOX_RX = /\[([^\[\]]*?)\s*@\s*[\d\s,，]*\]/g;
function cartoonBoxes(text) { return { clean: C.normDigits(String(text || '')).replace(BOX_RX, (m, inner) => '[' + inner.trim() + ']') }; }

/* 🅳 the cartoon cut (0.1.6) — every phrase shows ITS OWN picture, and never runs into another scene:
   · a phrase = one clip from its picture time, 0.8×, inside that one shot (it starts earlier in the shot, or plays
     slower down to 0.5×, or holds the last frame — but it never crosses a cut)
   · 0.1.7 motion zoom: where the picture moves in that clip (the phone's ffmpeg pass, p.motion) → a slow zoom in
     towards it · nothing clear moving / the whole picture moving / two far-apart places → center zoom (in, then out, by turns)
   · after ~5 s of moving pictures, the END of a phrase holds a calm frame of that same shot for up to 3 s
     (slow zoom out / in by turns) and the next phrase comes in with a 1.5 s transition (dissolve · slide · circle) */
const C_EVERY = 5, C_HOLD = 3, C_TD = 1.5, C_Z = 0.06, C_TRANS = ['fade', 'slideleft', 'circleopen'];
/** what moves in [a,b] (movie s) → { cx, cy, z } or null (→ center) · motion = [[t, x0, y0, x1, y1] …] (x0 < 0 = nothing moved) */
const M_WIDE = 0.6, M_TALL = 0.75, M_ZMIN = 1.08, M_ZMAX = 1.35;
function motionFocus(motion, a, b) {
  if (!Array.isArray(motion) || !motion.length) return null;
  const all = motion.filter(m => m[0] >= a - 0.05 && m[0] <= b + 0.05);
  if (all.length < 2) return null;
  const on = all.filter(m => m[1] >= 0 && m[3] > m[1] && m[4] > m[2]);
  if (on.length < all.length * 0.5) return null;                                   // mostly still → center
  const x0 = Math.min(...on.map(m => m[1])), y0 = Math.min(...on.map(m => m[2])), x1 = Math.max(...on.map(m => m[3])), y1 = Math.max(...on.map(m => m[4]));
  const bw = x1 - x0, bh = y1 - y0;
  if (bw > M_WIDE || bh > M_TALL) return null;                                       // camera moves / both sides → center
  const z = Math.max(M_ZMIN, Math.min(M_ZMAX, 1 / (Math.max(bw, bh) * 1.35)));
  return { cx: +((x0 + x1) / 2).toFixed(3), cy: +((y0 + y1) / 2).toFixed(3), z: +z.toFixed(3) };
}
function shotOf(t, shots, end) {
  let a = 0, b = end;
  (shots || []).forEach(c => { if (c <= t + 0.05) a = Math.max(a, c); else b = Math.min(b, c); });
  return [a, Math.max(b, t + 0.5)];
}
function cartoonPhrases(P, p, b, ln, used, nth) {
  const slow = P.slow || 0.8, end = P.video.dur || Infinity, shots = p.shots || [];
  const ph = ln.phrases, rs = recShares(P, p, String(b.i), ph, b.voice);     // 🎙 a recorded line: its real phrase times
  const w = rs && rs.length === ph.length ? rs : ph.map(x => Math.max(2, C.syllables(x.text) + 0.4 * (String(x.text).match(/[A-Za-z0-9]+/g) || []).length));
  const W = w.reduce((a, x) => a + x, 0), speech = b.out - PL.LEAD - PL.TAIL;
  return ph.map((x, k) => {
    const d = speech * w[k] / W + (k === 0 ? PL.LEAD : 0) + (k === ph.length - 1 ? PL.TAIL : 0);
    const at = PL.snapCut(x.times[0], shots), [s0, s1] = shotOf(at, shots, end);
    const need = d * slow;
    let src = at - s0 < 0.1 ? Math.min(at + 0.15, s1 - 0.3) : at;
    if (src + need > s1 - 0.05) src = Math.max(s0 + (s0 > 0 ? 0.1 : 0), s1 - 0.05 - need);   // start earlier in the same shot
    const room = Math.max(0.2, s1 - 0.05 - src);
    const key = Math.round(src * 2), again = (used[key] = (used[key] || 0) + 1) - 1;
    const zb = 1 + 0.06 * Math.min(again, 3), zin = (nth.n++ % 2) === 0;
    const z = (r0, r1) => [+(zb * (zin ? 1 + C_Z * r0 : 1 + C_Z * (1 - r0))).toFixed(3), +(zb * (zin ? 1 + C_Z * r1 : 1 + C_Z * (1 - r1))).toFixed(3)];
    const segs = [];
    if (room >= need) segs.push({ src, out: d, speed: slow });
    else if (room / d >= 0.5) segs.push({ src, out: d, speed: +(room / d).toFixed(3) });     // a short shot: a little slower
    else {                                                                                    // too short even at 0.5×: play it, then hold its last frame
      const mv = room / 0.5;
      segs.push({ src, out: mv, speed: 0.5 });
      segs.push({ src: +(src + room - 0.04).toFixed(3), out: d - mv, speed: 0, freeze: true, hold: true });
    }
    let t = 0;
    segs.forEach(s => { const [z0, z1] = z(t / d, (t + s.out) / d); Object.assign(s, { src: +s.src.toFixed(3), out: +s.out.toFixed(3), z0, z1, ph: k, freeze: !!s.freeze }); t += s.out; });
    // 🎯 motion zoom: one slow zoom in over the whole phrase towards what moves (a held last frame keeps the end of it)
    const mvs = segs.filter(s => !s.freeze), f = mvs.length ? motionFocus(p.motion, mvs[0].src, mvs[0].src + mvs[0].out * mvs[0].speed) : null;
    if (f) { t = 0; segs.forEach(s => { const r0 = t / d, r1 = (t + s.out) / d; Object.assign(s, { cx: f.cx, cy: f.cy, z0: +(zb * (1 + (f.z - 1) * r0)).toFixed(3), z1: +(zb * (1 + (f.z - 1) * (s.hold ? r0 : r1))).toFixed(3), mz: true }); if (s.hold) s.z0 = s.z1; t += s.out; }); }
    return { d, segs, shot: [s0, s1] };
  });
}
function cartoonize(P, p, beats) {
  const st = { m: 0, n: 0, t: 0 }, used = {}, nth = { n: 0 };
  beats.forEach(b => {
    const ln = p.plan[b.i] || {};
    if (b.kind === 'T' || !(ln.phrases && ln.phrases.length)) {      // a TALK: the speaker's own moment (as before) · center
      b.segs.forEach(s => { delete s.cx; delete s.cy; if (fairOf(P) < 60) { s.z0 = 1; s.z1 = 1; delete s.mz; return; } if (s.freeze || !(s.speed > 0)) return;
        const f = motionFocus(p.motion, s.src, s.src + s.out * s.speed); if (f) Object.assign(s, { cx: f.cx, cy: f.cy, z1: +Math.max(s.z1, f.z).toFixed(3), mz: true }); });
      st.m += b.out; return;
    }
    const parts = cartoonPhrases(P, p, b, ln, used, nth);
    parts.forEach((x, k) => {
      const mv = x.segs.filter(s => !s.freeze).reduce((a, s) => a + s.out, 0);
      const nxt = parts[k + 1];
      if (x.segs.some(s => s.hold)) { st.m = 0; return; }            // it already holds a still
      // a freeze at the end of this phrase (its own shot) — only when a next phrase of this line takes the transition
      const hold = Math.min(C_HOLD, x.d - 0.8);
      if (fairOf(P) >= 90 && st.m + mv >= (fairOf(P) >= 120 ? 3 : C_EVERY) && nxt && hold >= 1.5 && nxt.segs[0].out >= C_TD + 0.1 && !nxt.segs[0].freeze) {
        const s = x.segs[0], keep = +(x.d - hold).toFixed(3), srcEnd = s.src + keep * s.speed;
        const still = PL.stillIn(Math.max(s.src, srcEnd - 1.2), Math.min(x.shot[1] - 0.05, srcEnd + 0.6), p.still);
        const zin = st.n++ % 2, r = keep / x.d;
        s.out = keep; s.z1 = +(s.z0 + (s.z1 - s.z0) * r).toFixed(3);
        const fz = s.cx != null ? { src: +still.toFixed(3), out: +hold.toFixed(3), speed: 0, freeze: true, z0: s.z1, z1: 1, cx: s.cx, cy: s.cy, ph: k }   // after a motion zoom: slowly back out
          : { src: +still.toFixed(3), out: +hold.toFixed(3), speed: 0, freeze: true, z0: zin ? 1 : 1 + C_HOLD * 0.05, z1: zin ? 1 + C_HOLD * 0.05 : 1, ph: k };
        x.segs = [s, fz];
        const n0 = nxt.segs[0];
        n0.trans = C_TRANS[st.t++ % C_TRANS.length]; n0.td = +Math.min(C_TD, n0.out - 0.05).toFixed(3);
        st.m = 0;
      } else st.m += mv;
    });
    const res = [].concat(...parts.map(x => x.segs)).map(s => { delete s.hold; if (fairOf(P) < 60) { s.z0 = 1; s.z1 = 1; delete s.cx; delete s.cy; delete s.mz; } return s; });
    const sum = res.reduce((a, s) => a + s.out, 0); res[res.length - 1].out = +(res[res.length - 1].out + b.out - sum).toFixed(3);
    b.segs = res;
  });
  return beats;
}

/* ───────── 🅱 ဇာတ်လမ်းတစ်ခုလုံးပြော — the Zippy_Cut flow, in this chat (no login · no intro) ─────────
   ✂ trim → 10′ parts at 2× → Zippy_Cut's own master prompt (💬 narration + dialog · 📖 narration · 🎙 dub) →
   paste the [N] / [D mm:ss-mm:ss] script → 🎙 one click → ✏️ Studio (clips · design · captions) → 🎬 render = preview */
const SC = window.StoryCore;
const STYLES = { dialogue: '💬 Narration + Dialog', recap: '📖 Narration ပဲ', dub: '🎙 စကားပြော Dub' };
const isStory = P => !!(P && P.flow === 'story');
/* ───────── 🅵 0.8.0 Workflow Process — DIY · restoration · upcycling · repair videos told step by step
   the Real Recap plan (letter tags · picture times) · ~35 % of the video (10′ → 3–4′) · 🎙 one conversational voice ───────── */
const isWork = P => !!(P && P.flow === 'work');
const WORK_MIN = 10;
const WSTYLE = { doc: '🎙 Documentary' };          // 0.11.0 😂 funny taken out — one voice
function greetWork(P) {
  bot(`🅵 Workflow Process · ${WSTYLE.doc}\nလုပ်ပုံ video (DIY · ပြန်ပြင် · ပြန်သုံး · လက်မှု) ရွေးပါ — ၁၀′ → ~၃–၄′`, [ch('🎬 Video ရွေး', 'pick_video', true), ch('▶ YouTube', 'yt_open')], null, P);
}
function setWorkStyle(P) { P.wstyle = 'doc'; save(); }      // old chats' 🎙/😂 chips
const storyRatio = P => SC.ratio(P.style || 'dialogue');
const styleChips = P => Object.keys(STYLES).filter(k => k !== (P.style || 'dialogue')).map(k => ch(STYLES[k], 'style:' + k));
function greetStory(P) {
  bot(`${P.style === 'dub' ? '🅲 စကားပြော Dub 🎙' : '🅱 ဇာတ်လမ်းတစ်ခုလုံးပြော 🎬'} · ${STYLES[P.style || 'dialogue']}`,
    [ch('🎬 Video ရွေး', 'pick_video', true)].concat(styleChips(P)), null, P);
}
function setStyle(P, st) {
  if (!STYLES[st]) return; P.style = st; if (P.video) P.target = lenMins(P, movieLen(P)); save(); updateLive();
  bot(`✓ ${STYLES[st]}` + ((P.parts || []).some(p => p.reply) ? '\nℹ ရပြီးသား AI အဖြေတွေ မပြောင်း — နောက်ကူးမယ့် prompt ကစ ဒီပုံစံ' : ''), null, null, P);
}
/** the Zippy_Cut script → the edit plan: [N] spread over the part between the [D] lines (which keep their own times) */
function storyPlan(P, i, text) {
  const pt = parts(P)[i], sp = P.speed || 2, segs = SC.parse(text), warnings = [];
  if (!segs.length) return { lines: [], warnings: ['⚠ [N] / [D 01:12-01:16] tag တွေ မတွေ့ပါ — AI ကို prompt ပုံစံအတိုင်း ပြန်ရေးခိုင်းပါ'] };
  const fileEnd = (pt.end - pt.start) / sp, cl = t => Math.max(0, Math.min(fileEnd, t)), toM = t => +(pt.start + cl(t) * sp).toFixed(3);
  let outside = 0;
  const R = segs.map(x => {
    if (x.type === 'D' && x.s0 != null) { if (x.s0 > fileEnd + 1 || (x.s1 != null && x.s1 > fileEnd + 1)) outside++; const a = cl(x.s0); return { x, f: [a, Math.max(cl(x.s1 != null ? x.s1 : x.s0 + 2), a + 0.5)] }; }
    return { x, w: Math.max(1, C.narrSeconds(x.text, 0)) };
  });
  // every run of [N] lines gets the movie between the [D] before it and the [D] after it, by length
  for (let k = 0; k < R.length;) {
    if (R[k].f) { k++; continue; }
    let e = k; while (e < R.length && !R[e].f) e++;
    const from = k > 0 ? R[k - 1].f[1] : 0, to = e < R.length ? R[e].f[0] : fileEnd;
    const a0 = Math.min(from, fileEnd), span = Math.max(to - a0, 0), W = R.slice(k, e).reduce((s, r) => s + r.w, 0);
    let t = a0;
    for (let m = k; m < e; m++) {
      const d = span > 2 ? span * R[m].w / W : 4, b = Math.min(fileEnd, t + Math.max(d, 1.5));
      R[m].f = [Math.min(t, Math.max(0, b - 1.5)), b]; t = span > 2 ? t + d : t;
    }
    k = e;
  }
  const lines = []; let nN = 0, nD = 0;
  /* 🅲 Dub: [D] lines only, all timed → one line per [D] (its own voice · Zippy_ui dub pictures, plan_core cutDub) */
  if ((P.style === 'dub' || segs.every(x => x.type === 'D')) && segs.every(x => x.type === 'D' && x.s0 != null)) {
    R.forEach((r, k) => { const nx = R[k + 1];
      lines.push({ letter: String(k + 1), want: '', ok: true, raw: r.x.text, text: r.x.text, phrases: [], dub: true, dubIdx: k,
        file: r.f.slice(), times: [toM(r.f[0]), toM(r.f[1])], limit: nx ? toM(nx.f[0]) : +pt.end.toFixed(3), talks: [] }); });
    if (outside) warnings.push(`⚠ ဖိုင်အရှည် (${C.mmss(fileEnd)}) ကျော်တဲ့ [D] အချိန် ${outside} ခု — အဆုံးမှာ ကပ်ထား`);
    return { lines, warnings };
  }
  R.forEach(r => {
    if (r.x.type === 'D') {
      let host = lines[lines.length - 1];
      if (!host) { host = { letter: '·', want: '', ok: true, raw: '', text: '', phrases: [], file: r.f.slice(), times: [toM(r.f[0]), toM(r.f[1])], talks: [] }; lines.push(host); }
      nD++; host.talks.push({ label: 'D' + nD, ok: true, file: r.f.slice(), times: [toM(r.f[0]), toM(r.f[1])], text: r.x.text });
    } else { nN++; lines.push({ letter: String(nN), want: '', ok: true, raw: r.x.text, text: r.x.text, phrases: [], file: r.f.slice(), times: [toM(r.f[0]), toM(r.f[1])], talks: [] }); }
  });
  if (outside) warnings.push(`⚠ ဖိုင်အရှည် (${C.mmss(fileEnd)}) ကျော်တဲ့ [D] အချိန် ${outside} ခု — အဆုံးမှာ ကပ်ထား`);
  return { lines, warnings };
}
function newProject() {
  const P = makeProject(); S.projects.unshift(P); openProject(P.id); saveNow();
}

/* ───────── actions (chips · card buttons · typed intents) ───────── */
let pendingVideo = null, renaming = false;
function act(d, arg) {
  lastAct = String(d || '').slice(0, 40);
  const P = cur();
  const [name, ...rest] = String(d || '').split(':'); const a = rest.join(':');
  const iArg = arg != null && arg !== '' ? +arg : P.pcur;
  switch (name) {
    case 'pick_video':
      if (!N) { bot('📱 ဖုန်း app ထဲမှာပဲ video ရွေးလို့ရတယ်'); return; }
      call('pickVideo'); return;
    case 'new_project': newProject(); return;
    case 'yt_open': return ytEngine(P, false);
    case 'yt_update': return ytEngine(P, true);
    case 'yt_h': S.ytH = +a || 720; save(); bot(`📺 **${ytH()}p** အထိ ဒေါင်းမယ် — YouTube link ကို ဒီ chat ထဲ ပို့ပါ 🔗`, ytChips()); return;
    case 'yt_cancel': return ytCancel();
    case 'yt_retry': { const j = (S.ytJobs || {})[a]; if (j && j.url) ytGo(P, j.url); return; }
    case 'flow': return chooseFlow(P, a);
    case 'style': return setStyle(P, a);
    case 'wstyle': return setWorkStyle(P, a);
    case 'new_work': { const Q = makeProject({ flow: 'work' }); S.projects.unshift(Q); openProject(Q.id); saveNow(); return; }
    case 'new_cartoon': { const Q = makeProject(); cartoonSetup(Q); S.projects.unshift(Q); openProject(Q.id); saveNow(); return; }
    case 'new_book': { const Q = makeProject({ name: 'Audio Book ' + (S.projects.length + 1) }); bookSetup(Q); S.projects.unshift(Q); openProject(Q.id); saveNow(); bookCard(Q); return; }
    case 'book_rec': return bookRec(P);
    case 'book_mp3': return bookMp3(P, a === '' ? -1 : +a);
    case 'book_paste': return bookPaste(P);
    case 'book_apply': return bookApply(P);
    case 'book_read': { if (!P.pdf) return; const v = vosState(P); rdOpen(P.pdf.src, P.pdf.name, P.pdf.dl, v.k || 0); return; }
    case 'new_story': { const Q = makeProject({ flow: 'story', style: 'dialogue' }); S.projects.unshift(Q); openProject(Q.id); saveNow(); return; }
    case 'flow_pick': me('🔀 Flow ရွေးမယ်', P); bot('ဘယ် flow နဲ့ လုပ်မလဲ?', null, { type: 'flow' }, P); return;
    case 'lang_pick': langSheet(); return;
    case 'list_projects': openDrawer(); return;
    case 'rename_project': renameSheet(); return;
    case 'delete_project': deleteProject(P); return;
    case 'clear_chat': P.msgs = []; greetAfterClear(P); return;
    case 'status': bot(statusText(P), statusChips(P)); return;
    case 'clean': cleanSheet(); return;
    case 'target': return setTarget(+a);
    case 'len': return setLen(P, +a);
    case 'partmin': return P.stage === 'video' ? splitParts(P) : undefined;     // 0.3 chips still in old chats
    case 'trim': return openTrim(P);
    case 'trim_skip': { if (P.video && P.stage === 'video') { me('ဖြတ်စရာ မရှိဘူး', P); trimDone(P, 0, +P.video.dur || 0); } return; }
    case 'video_replace': if (pendingVideo) { const v = pendingVideo; pendingVideo = null; takeVideo(P, v, true); } return;
    case 'video_newproj': if (pendingVideo) { const v = pendingVideo; pendingVideo = null; const Q = makeProject(); S.projects.unshift(Q); askFlowFor(Q, v); openProject(Q.id, true); } return;
    case 'make_ai': return makeAi(P, iArg);
    case 'save_ai': return saveAi(P, iArg);
    case 'tts_fill': P.ttsFill = true; save(); return render(P, true);
    case 'vos_part': { const v = vosState(P), k = iArg; P.pcur = k; v.pi = k; vosFirstOpen(P, k); save(); vosOpen(); return; }
    case 'copy_prompt': if (!P.video) return bot('🎬 Video အရင်ရွေးပါ', [ch('🎬 Video ရွေး', 'pick_video', true)]); copyPrompt(P, iArg); return;
    case 'copy_full': if (!P.video) return; copyPrompt(P, a !== '' && !isNaN(+a) ? +a : iArg, true); return;   // 0.3.2: a new Gemini chat
    case 'open_gemini': if (N) call('openGemini'); else toast('🚀 (preview) Gemini'); window.__geminiOpened = (window.__geminiOpened || 0) + 1; return;
    case 'parts_panel': return ppOpen(a);
    case 'paste_reply': return pasteReply(P, iArg);
    case 'type_reply': return typeSheet(P, iArg);
    case 'copy_fix': if (!P.video) return; return copyFix(P, iArg);
    case 'auto_time': if (!P.video) return; return autoTimeReply(P, iArg);
    case 'redo_part': return redoPart(P, iArg);
    case 'next_part': return nextPart(P);
    case 'prev_part': if (P.pcur > 0) { P.pcur--; showPart(P); } else bot('Part 1 ပါပဲ 🙂'); return;
    case 'goto_part': P.pcur = Math.max(0, Math.min(parts(P).length - 1, iArg)); P.stage = 'part'; showPart(P); return;
    case 'goto_voice': return askVoice(P);
    case 'edit_part': P.pcur = a !== '' && a != null && !isNaN(+a) ? +a : iArg; openEditor('lines'); return;
    case 'open_editor': openEditor(a || ''); return;
    case 've_open': if (window.VE) window.VE.open(); return;                     // 🎞 0.25.0 Video Editor
    case 'ask_voice': return askVoice(P);
    case 'v_more': voiceMore = !voiceMore; updateLive(); return;
    case 'v_pick': P.voice = a; S.lastVoice = a; save(); updateLive(); return;
    case 'v_hear': return voicePreview(P, a);
    case 'v_tone': P.pitch = Math.max(-20, Math.min(20, (P.pitch || 0) + (+a || 0))); S.lastPitch = P.pitch; save(); updateLive(); return;
    case 'v_rate': P.rate = Math.max(-15, Math.min(30, P.rate + (+a || 0))); save(); updateLive(); return;
    case 'v_fit': { const t0 = C.totals(P.parts.map(p => p.blocks), 0); if (t0.lines) { P.rate = C.suggestRate(t0.at0, t0.lines, P.target * 60 * (doneCount(P) / Math.max(1, P.parts.length))); save(); updateLive(); toast('🎯 ' + sgn(P.rate)); } return; }
    case 'v_bg': P.bg = +a; S.lastBg = P.bg; save(); updateLive(); return;
    case 'v_go': {
      P.voiceOk = true; S.lastVoice = P.voice; save();
      const v = voiceOf(P.voice);
      me(`🗣 ${v ? v.mm : ''}${P.pitch ? ` · 🎚 ${P.pitch > 0 ? '+' : ''}${P.pitch} Hz` : ''} · ⏩ ${sgn(P.rate)} · 🔉 ${P.bg ? Math.round(P.bg * 100) + '%' : 'နောက်ခံ မထည့်'}`);
      const pd = P.pending; P.pending = null; save();
      if (pd && pd.voices != null) return planVoices(P, pd.voices, true);
      if (pd && pd.plan) return renderPlan(P, pd.parts || null);
      if (pd) return render(P, !!pd.test, pd.test ? { test: true, part: pd.part } : {});
      if (P.stage === 'voice') P.stage = 'ready';
      save(); bot('👍 ရပြီ', null, { type: 'summary' }); return;
    }
    case 'pick_voice': return pickVoice(P, a);
    case 'voice_preview': return voicePreview(P);
    case 'fit_rate': return fitRate(P, true);
    case 'keep_rate': P.stage = 'ready'; save(); bot(`👍 ${sgn(P.rate)} နဲ့ပဲ ထားမယ်`, null, { type: 'summary' }); return;
    case 'rate': P.rate = Math.max(-15, Math.min(30, P.rate + (+a || 0))); save(); bot(`⏩ အသံ အမြန်နှုန်း ${sgn(P.rate)} · Recap ≈ ${C.mmss(tot(P).est)}`); updateLive(); return;
    case 'plan_play': { const k = a !== '' && a != null && !isNaN(+a) ? +a : P.pcur; return planPlay(P, k, 0, false); }
    case 'new_dhamma': { const Q = makeProject(); S.projects.unshift(Q); openProject(Q.id); dhammaSetup(Q); save(); me('🅶 တရားတော်', Q); renderChat(); dhCard(Q); renderHead(); return; }
    case 'dh_site': window.__dhSite = 1; if (!call('openDhammaSite', DH.SITE_URL, P.id) && !N) toast('🌐 (preview) ' + DH.SITE_URL); return;
    case 'dh_sp': return dhSpSheet(P);
    // 📖 0.23.0 Audio Book · Video
    case 'book_video': { const d = dhState(P); d.vid = 1; if (!d.bt) d.bt = P.name || '';
      if (!d.vset) { d.vset = 1; d.ovs = ['lamp']; d.overlay = 'lamp'; d.spectrum = 'podcast'; d.title = ''; d.sts = [{ k: 'vinyl', cx: 0.84, cy: 0.72, s: 0.24, lv: 1 }]; }
      save(); bot('📖 Audio Book → 🎬 YouTube video — အဆင့်တွေကို ▾ နှိပ်ပြီး ဖွင့်ပါ 👇', null, { type: 'dhamma' }, P); renderHead(); return; }
    case 'bk_audio': return bookMp3(P, -1, true);
    case 'bk_img': { const d = dhState(P); dhCopy(BKC.imagePrompt({ scene: d.bscene, look: d.blook, index: d.bidx, title: d.bt, author: d.ba, reader: d.br, text: d.btext !== false }), '📋 ပုံ prompt ကူးပြီး — Gemini / ChatGPT မှာ paste'); return; }
    case 'bk_flow': { const d = dhState(P); dhCopy(BKC.flowPrompt({ scene: d.bscene, index: d.bidx, motion: d.bmotion }), '📋 Flow prompt ကူးပြီး — ပုံကို ingredient အဖြစ် ထည့်ပြီး paste'); return; }
    case 'dh_flow_open': call('openUrl', DH.FLOW_URL); window.__dhFlow = 1; return;
    case 'dh_music': if (N) call('pickMusic'); else window.Recap.onMusic({ path: '/music/demo.mp3', name: 'Calm_Piano.mp3', dur: 95 }); return;
    case 'dl_page': return dlOpen();
    case 'dl_cancel': call('dlCancel', a); return;
    case 'dh_file': if (!N) { toast('📱 ဖုန်း app ထဲမှာပဲ ဖိုင်ရွေးလို့ရတယ်'); return; } call('pickDhammaAudio'); return;
    case 'dh_clips': if (!N) { toast('📱 ဖုန်း app ထဲမှာပဲ ဖိုင်ရွေးလို့ရတယ်'); return; } call('pickDhammaClips'); return;
    case 'dh_clipdel': { const d = dhState(P); d.clips.splice(+a, 1); save(); updateLive(); return; }
    case 'dh_tpl': return dhTpl(P);
    case 'dh_ov': return dhOvSheet(P);
    case 'dh_full': case 'dh_edit': return dhEdit(P);
    case 'dh_font': if (!N) { toast('📱 ဖုန်း app ထဲမှာပဲ font ထည့်လို့ရတယ်'); return; } call('pickFont'); return;
    case 'dh_copy': { const d = dhState(P); dhCopy(DH.flowPrompt({ tpl: d.tpl, index: d.index, ref: d.ref, look: d.look, motion: d.motion }), '📋 Flow prompt ကူးပြီး'); return; }
    case 'dh_flow': { const d = dhState(P); dhCopy(DH.flowPrompt({ tpl: d.tpl, index: d.index, ref: d.ref, look: d.look, motion: d.motion }), '📋 ကူးပြီး · Flow မှာ paste'); call('openUrl', DH.FLOW_URL); window.__dhFlow = 1; return; }
    case 'dh_gpt': call('openUrl', 'https://chatgpt.com/'); window.__dhGpt = 1; return;
    case 'dh_here': { const d = dhState(P), au = $('dhAudio'); if (!au || !d.audio) return; d[a] = Math.round(au.currentTime || 0); if (a === 'b' && d.b <= (d.a || 0)) d.b = d.audio.sec; save(); updateLive(); toast(`✂ ${a === 'a' ? 'အစ' : 'အဆုံး'} ${hms(d[a])}`); return; }
    case 'dh_render': return dhRender(P);
    case 'battery': call('askBattery'); return;
    case 'dh_cancel': call('dhammaCancel'); return;
    case 'dh_thumb': return dhThumb(P);
    case 'dh_open': case 'dh_share': case 'dh_save': { const o = dhState(P).out; if (!o) return; const nm = String(o.path).split('/').pop();
      if (N && !call('useOutput', nm)) { bot('⚠ ဒီ video ဖိုင် မရှိတော့ဘူး — 🎬 ပြန်ထုတ်ပါ', [ch('🎬 ပြန်ထုတ်', 'dh_render', true)]); return; }
      // 💾 0.24.5 the Dhamma video into the gallery (Movies/Zippy_Recap) — before: only ▶ · 📤 (it stayed inside the app)
      if (name === 'dh_save') { toast('💾 သိမ်းနေတယ်…'); call('saveOutput'); if (!N) setTimeout(() => window.Recap.onSaved(true, 'Movies/Zippy_Recap'), 400); window.__dhOut = name; return; }
      call(name === 'dh_open' ? 'openOutput' : 'shareOutput'); window.__dhOut = name; return; }
    case 'vimp': return vimpOpen(P, a !== '' && !isNaN(+a) ? +a : P.pcur);
    case 'vimp_pick': return vimpPick(P, +a);
    case 'vimp_off': return vimpOff(P, +a);
    case 'vimp_copy': return vimpCopy(P, +a);
    case 'vimp_web': return vimpWeb(P, +a);
    case 'vimp_play': { const [i, k] = a.split(':').map(Number); return vimpPlay(P, i, k); }
    case 'vimp_nudge': { const [i, k, d] = a.split(':').map(Number); return vimpNudge(P, i, k, d); }
    case 'plan_voice': return planVoices(P, a !== '' && a != null && !isNaN(+a) ? +a : P.pcur, true);
    case 'steps': { const k = a !== '' && a != null && !isNaN(+a) ? +a : P.pcur; P.pcur = k; save(); closeEditor(true); bot('⏮ ကြိုက်တဲ့ အဆင့်ကနေ ပြန်စလို့ရတယ် — ရပြီးသားတွေ မပျက်ဘူး', null, { type: 'part', i: k }, P); return; }
    case 'replies': return replySheet(P, +a);
    case 'voice_redo': { const k = +a, q = P.parts[k]; if (q) { q.pv = {}; save(); } return planVoices(P, k, true); }
    case 'part_play': { const q = P.parts[+a]; if (q && q.video) { if (N && call('useOutput', q.video.name)) call('openOutput'); else if (!N) toast('▶ (preview) ' + q.video.name); else bot('⚠ ဒီ video ဖိုင် မရှိတော့ဘူး — 🎬 ပြန်ထုတ်ပါ', [ch('🎬 ပြန်ထုတ်', 'plan_render:' + a, true)]); } return; }
    case 'nara_settings': if (window.ZippyTTS) ZippyTTS.openTtsSettings(); return;
    case 'nara_export': {
      if (!window.ZippyTTS) { toast('Android App ထဲမှာသာ Nara WAV ထုတ်နိုင်ပါတယ်'); return; }
      const script = (P.parts || []).flatMap(part => (part.blocks || []).map(b => String(b.text || '').trim()).filter(Boolean)).join('\n');
      if (!script) { toast('အသံဖတ်မယ့် စာသား မရှိသေးပါ'); return; }
      const naraVoice = voices().find(v => v.nara && v.id === P.voice) || voices().find(v => v.nara && v.myanmar) || voices().find(v => v.nara);
      const voiceId = naraVoice ? naraVoice.id : '';
      toast('Nara TTS နဲ့ WAV အသံဖိုင် ပြင်ဆင်နေပါတယ်…');
      naraSynthesizeLong(script, voiceId, P.rate || 0, P.pitch || 0, (n,total) => toast(`Nara အသံဖိုင် ${n}/${total} ပြီးပါပြီ…`)).then(async blob => {
        const filename = (P.name || 'Zippy_Nara_Voice').replace(/[^\w\u1000-\u109F-]/g,'_') + '.wav';
        if (typeof ZippyTTS.saveWavBase64 === 'function') {
          const bytes = new Uint8Array(await blob.arrayBuffer()); let binary = '';
          for (let i=0;i<bytes.length;i+=0x8000) binary += String.fromCharCode(...bytes.subarray(i,Math.min(i+0x8000,bytes.length)));
          const saved = ZippyTTS.saveWavBase64(btoa(binary), filename);
          if (!saved) throw new Error('ဖုန်းထဲသို့ WAV သိမ်းမရပါ');
          toast('✓ Downloads ထဲသို့ Nara WAV သိမ်းပြီးပါပြီ');
        } else {
          const url = URL.createObjectURL(blob), a = document.createElement('a'); a.href = url; a.download = filename;
          document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 60000); toast('✓ Nara WAV အသံဖိုင် အပြည့်အစုံ ထုတ်ပြီးပါပြီ');
        }
      }).catch(err => toast('⚠ Nara WAV မထုတ်နိုင်ပါ — ' + (err.message || 'error'))); return;
    }
    case 'voice_stop': if (voicing) { voicing.stopping = true; updateLive(); } call('stopVoices'); if (!N) setTimeout(() => window.Recap.onVoicesDone(true), 100); return;
    case 'plan_render': return renderPlan(P, a !== '' && a != null && !isNaN(+a) ? [+a] : null);
    case 'render': return render(P, false);
    case 'test_part': return render(P, true, { test: true, part: iArg });
    case 'show_sync': return P.sync && P.sync.lines.length ? bot('', null, { type: 'sync' }) : bot('🎯 ထုတ်ပြီးမှ ပုံနဲ့ အသံ ကိုက်ညီမှု ပြမယ် — 🧪 တစ်ပိုင်း စမ်းထုတ်ကြည့်မလား?', [ch(`🧪 Part ${P.pcur + 1} စမ်းထုတ်`, 'test_part', true)]);
    case 'preview_line': { const [pi, j] = String(a).split('.').map(Number), b = P.parts[pi] && P.parts[pi].blocks[j]; if (b) { if (N) call('previewLine', b.from, Math.max(b.to, b.from + 2)); else toast(`▶ (preview) ${C.tc(b.from)}`); } return; }
    case 'render_go': return render(P, true);
    case 'stop': return stopBuild();
    case 'play': if (P.out) call('openOutput'); else bot('Recap မထုတ်ရသေးဘူး', [ch('🎬 ထုတ်မယ်', 'render', true)]); if (!N) toast('▶ (preview) ဖုန်း player နဲ့ ဖွင့်မယ်'); return;
    case 'save_out': if (!P.out) return bot('Recap မထုတ်ရသေးဘူး', [ch('🎬 ထုတ်မယ်', 'render', true)]); toast('💾 သိမ်းနေတယ်…'); call('saveOutput'); if (!N) setTimeout(() => window.Recap.onSaved(true, 'Movies/Zippy_Recap'), 400); return;
    case 'share_out': if (!P.out) return bot('Recap မထုတ်ရသေးဘူး'); call('shareOutput'); if (!N) toast('📤 (preview) Share'); return;
  }
}
function greetAfterClear(P) { save(); renderChat(); bot('🧹 စာတွေ ရှင်းပြီး · project က မပျက်ဘူး 👍\n' + stepText(P), statusChips(P)); }
function statusText(P) {
  const ps = parts(P), t = tot(P);
  return `📊 **${P.name}**\n` + (P.video ? `🎞 ${P.video.name} · ${C.mmss(P.video.dur)}\n🎯 Recap ${P.target}' · ✂ ${P.partMin}' × ${ps.length} ပိုင်း · ${P.speed}×\n📦 ${doneCount(P)}/${ps.length} ပိုင်း · 📝 ${t.lines} ကြောင်း · ≈ ${C.mmss(t.est)}\n` : '') + '➡ ' + stepText(P);
}
function statusChips(P) {
  if (isBook(P)) return [ch('📖 Script / 🎙', 'flow:book', true)];
  if (isDhamma(P)) return [ch('🅶 တရားတော် card', 'flow:dhamma', true)];
  const st = step(P);
  if (st === 'idle') return P.flow || P.video ? [ch('🎬 Video ရွေး', 'pick_video', true)] : [ch('🔀 Flow ရွေး', 'flow_pick', true)];
  if (st === 'video') return [ch('✂ ရှေ့/နောက် ဖြတ်မယ်', 'trim', true), ch('ဖြတ်စရာ မရှိဘူး →', 'trim_skip')];
  if (st === 'part') { const nx = nextOf(P, P.pcur); return [ch('⏮ အဆင့်', 'steps'), nx === 'make' ? ch('✂ AI ဖိုင်လုပ်', 'make_ai', true) : nx === 'save' ? ch('💾 Save + 📋 Prompt', 'save_ai', true) : nx === 'paste' ? ch('📋 AI အဖြေ Paste', 'paste_reply', true) : ch('➡ ဆက်', 'next_part', true), ch('✏️ Editor', 'open_editor')]; }
  if (st === 'voice') return voiceChips();
  if (st === 'ready') return [ch('🎬 Recap ထုတ်မယ်', 'render', true), ch('✏️ Editor', 'open_editor')];
  if (st === 'render') return [ch('✕ ရပ်မယ်', 'stop')];
  { const L = partsLeft(P); if (L.length) return [ch(`➡ Part ${L[0] + 1} ဆက်လုပ်`, 'next_part', true), ch('💾 Gallery', 'save_out'), ch('🎞 အပိုင်းများ', 'parts_panel')]; }
  return [ch('💾 Gallery', 'save_out', true), ch('📤 Share', 'share_out'), ch('🆕 Project အသစ်', 'new_project')];
}

/* 🎬 the movie */
function onVideoFor(P, v) {
  const same = P.video && P.video.key === v.key;
  const work = P.parts.some(p => hasBlocks(p) || p.reply);
  if (P.video && !same && work) {
    pendingVideo = v;
    bot(`🔁 Video အသစ် "${v.name}" ရွေးလိုက်တယ်။ ဒီ project မှာ ဇာတ်ကြောင်းတွေ ရှိနေတယ် — ဘယ်လိုလုပ်မလဲ?`, [ch('🆕 Project အသစ်နဲ့', 'video_newproj', true), ch('🔁 ဒီမှာ အစားထိုး (ဇာတ်ကြောင်းပျက်)', 'video_replace'), chSay('မလုပ်တော့ဘူး', 'မလုပ်တော့ဘူး')]);
    if (N && P.video.uri) call('useVideo', P.video.uri, JSON.stringify(P.video));     // keep this project's movie current
    return;
  }
  takeVideo(P, v, !same);
}
function takeVideo(P, v, fresh) {
  P.video = v;
  if (N && v.uri) call('useVideo', v.uri, JSON.stringify(v));
  if (fresh) { P.parts = []; P.pcur = 0; P.out = null; if (/^Recap \d+$/.test(P.name)) P.name = String(v.name).replace(/\.[^.]+$/, '').slice(0, 40); }
  syncParts(P);
  me('🎬 ' + v.name, P);
  if (!fresh && P.stage !== 'idle' && P.stage !== 'video') { bot('✓ Video ပြန်ချိတ်ပြီး — ဆက်လုပ်လို့ရပြီ 👍', statusChips(P), { type: 'video' }, P); renderHead(); return; }
  // 0.0.9 ✂ first: cut the ads / intro at the start and the credits at the end (Zippy_Cut ✂ preview style)
  if (fresh) P.trim = null;
  P.stage = 'video'; P.ask = 'trim'; save();
  bot(`🎬 ${C.mmss(v.dur)} · ✂ ကြော်ငြာ / intro / စာတန်း ဖြတ်မလား`,
    [ch('✂ ရှေ့/နောက် ဖြတ်မယ်', 'trim', true), ch('ဖြတ်စရာ မရှိဘူး →', 'trim_skip')], { type: 'video' }, P);
  renderHead();
  setTimeout(() => { if (cur() === P && P.ask === 'trim') openTrim(P); }, 250);
}
/** ✂ done (or skipped): the app decides the recap length from what is left · 10′ parts · 2× */
function trimDone(P, a, b) {
  const d = +P.video.dur || 0;
  P.trim = b - a >= 60 && (a > 0.5 || b < d - 0.5) ? { a: +a.toFixed(2), b: +b.toFixed(2) } : null;
  if (P.len10 == null && lenCan(P)) P.len10 = (S.lastLen || {})[lenKey(P)] || 0;     // ⏱ a new project: this flow's last choice
  P.target = lenMins(P, movieLen(P)); P.stage = 'video'; P.ask = ''; save();
  if (isWork(P)) bot((P.trim ? `✂ ${C.tc(P.trim.a)} → ${C.tc(P.trim.b)} · ကျန် ${C.mmss(movieLen(P))}\n` : '') + `🅵 ${WSTYLE.doc} · ပြောမယ့်အရှည် ≈ **${C.mmss(movieLen(P) * flowRatio(P))}** (${lenLabel(P)})`, null, null, P);
  else
  if (isStory(P)) bot((P.trim ? `✂ ${C.tc(P.trim.a)} → ${C.tc(P.trim.b)} · ကျန် ${C.mmss(movieLen(P))}\n` : '') + `🅱 ${STYLES[P.style || 'dialogue']} · ဇာတ်လမ်း တစ်ခုလုံး ≈ **${P.target} မိနစ်**` + (lenCan(P) ? ` (${lenLabel(P)})` : ''), styleChips(P), null, P);
  else if (isCartoon(P)) bot((P.trim ? `✂ ${C.tc(P.trim.a)} → ${C.tc(P.trim.b)} · ကျန် ${C.mmss(movieLen(P))}\n` : '') + `🅳 ပုံပြင်ပြောဟန် · ပြန်ပြော ≈ **${P.target} မိနစ်** (${lenLabel(P)})`, null, null, P);
  else bot((P.trim ? `✂ ${C.tc(P.trim.a)} → ${C.tc(P.trim.b)} (ရှေ့ ${C.mmss(P.trim.a)} · နောက် ${C.mmss(d - P.trim.b)} ဖြတ်ပြီ) · ကျန် ${C.mmss(movieLen(P))}\n` : '') +
    `🎯 Recap ကို **${P.target} မိနစ်** လုပ်မယ် (${lenPick(P) ? lenLabel(P) : 'ဇာတ်ကား အရှည်ကနေ app က တွက်ပေးတာ'})`, null, null, P);
  splitParts(P);
  if (lenCan(P)) bot(`⏱ ၁၀ မိနစ်ကို ဘယ်လောက် ပြန်ရချင်လဲ? အခု **${lenLabel(P)}** · Recap ≈ ${P.target} မိနစ် — ပြောင်းချင်ရင် 👇`, lenChips(P), null, P);
  renderHead();
}

/* ───────── 0.0.9 ✂ trim screen (Zippy_Cut ✂ ① preview + 🔴 / 🟢 bar) ───────── */
const TR = { P: null, a: 0, b: 0, stop: Infinity, drag: null };
function openTrim(P) {
  if (!P || !P.video) return;
  const D = +P.video.dur || 0, t = trimOf(P);
  TR.P = P; TR.a = t.a; TR.b = t.b; TR.stop = Infinity;
  const can = !!stBase();
  let el = $('trim'); if (!el) { el = document.createElement('div'); el.id = 'trim'; el.className = 'trimOv'; $('app').appendChild(el); }
  el.innerHTML = `<div class="trimBox" role="dialog" aria-modal="true" aria-label="Trim">
    <div class="trimHd"><b>✂ ကြော်ငြာ · intro · စာတန်း ဖြတ်ပါ</b><small>🎬 ${esc(P.video.name)} · ${C.mmss(D)}</small></div>
    <div class="trimPv">${can ? '<video id="trV" muted playsinline preload="metadata"></video>' : '<div class="stno" id="trNo"></div>'}<span class="trT" id="trT">00:00</span></div>
    <div class="trCtl"><button data-tr="-60">⏪ 1′</button><button data-tr="-10">⏪ 10s</button><button data-tr="play" class="trPlay" id="trPlay">▶</button><button data-tr="10">10s ⏩</button><button data-tr="60">1′ ⏩</button></div>
    <div class="trTrack" id="trTrack"><div class="trSel" id="trSel"></div><div class="trPh" id="trPh"></div><div class="trH" data-h="a" id="trHa"></div><div class="trH b" data-h="b" id="trHb"></div></div>
    <div class="trSet"><button data-tr="a">🔴 ဒီကစ</button><span class="trLen" id="trLen"></span><button data-tr="b">🟢 ဒီမှာဆုံး</button></div>
    <div class="trSet"><button data-tr="ga">⏮ အစ ကြည့်</button><button data-tr="gb">အဆုံး ကြည့် ⏭</button></div>
    <div class="trLen10" id="trLen10"></div>
    <div class="trInfo" id="trInfo"></div>
    <div class="row"><button class="btn" data-tr="cancel">နောက်မှ</button><button class="btn gold nx" data-tr="go" id="trGo">✓ ဒီအတိုင်း စမယ်</button></div>
  </div>`;
  el.hidden = false;
  if (can) {
    if (N && P.video.uri) call('useVideo', P.video.uri, JSON.stringify(P.video));
    const v = $('trV'); v.src = stMovieUrl(P);
    v.addEventListener('timeupdate', () => { trPh(); if (v.currentTime >= TR.stop) { v.pause(); TR.stop = Infinity; } });
    v.addEventListener('seeked', trPh);
    v.addEventListener('play', () => { $('trPlay').textContent = '⏸'; }); v.addEventListener('pause', () => { $('trPlay').textContent = '▶'; });
  }
  const tr = $('trTrack');
  const tAt = x => { const r = tr.getBoundingClientRect(); return Math.round(Math.max(0, Math.min(1, (x - r.left) / Math.max(1, r.width))) * D); };
  const mv = t => { if (TR.drag === 'a') TR.a = Math.max(0, Math.min(t, TR.b - 60)); else if (TR.drag === 'b') TR.b = Math.min(D, Math.max(t, TR.a + 60)); trSeek(TR.drag === 'b' ? Math.max(TR.a, TR.b - 2) : TR.a); trPaint(); };
  tr.addEventListener('pointerdown', e => { const t = tAt(e.clientX), h = e.target.closest('.trH'); TR.drag = h ? h.dataset.h : (Math.abs(t - TR.a) <= Math.abs(t - TR.b) ? 'a' : 'b'); try { tr.setPointerCapture(e.pointerId); } catch (er) {} trPause(); mv(t); e.preventDefault(); });
  tr.addEventListener('pointermove', e => { if (TR.drag) mv(tAt(e.clientX)); });
  const up = () => { TR.drag = null; }; tr.addEventListener('pointerup', up); tr.addEventListener('pointercancel', up);
  trSeek(TR.a); trPaint();
}
function trNow() { const v = $('trV'); return v ? v.currentTime || 0 : (TR.at || 0); }
function trSeek(t) { const D = +TR.P.video.dur || 0; t = Math.max(0, Math.min(D, t)); TR.at = t; const v = $('trV'); if (v) { try { v.currentTime = t; } catch (e) {} } trPh(); }
function trPause() { const v = $('trV'); if (v && !v.paused) v.pause(); }
function trPh() {
  const D = +TR.P.video.dur || 1, t = trNow(), ph = $('trPh'), tt = $('trT'), no = $('trNo');
  if (ph) ph.style.left = (t / D * 100) + '%'; if (tt) tt.textContent = C.tc(t); if (no) no.textContent = '🎞 ' + C.tc(t);
}
function trPaint() {
  if (!$('trSel')) return;
  const D = +TR.P.video.dur || 1, { a, b } = TR, len = b - a;
  $('trSel').style.left = (a / D * 100) + '%'; $('trSel').style.width = ((b - a) / D * 100) + '%';
  $('trHa').style.left = (a / D * 100) + '%'; $('trHb').style.left = (b / D * 100) + '%';
  $('trLen').textContent = `${C.tc(a)} → ${C.tc(b)} · ${C.mmss(len)}`;
  const cm = isCartoon(TR.P) ? CARTOON_MIN : isWork(TR.P) ? WORK_MIN : CUT_MIN;
  const mins = lenMins(TR.P, len), n = C.planParts(len, cm).length;
  if ($('trLen10')) $('trLen10').innerHTML = lenCan(TR.P) ? `<span>⏱ 10′ →</span><div class="seg">${lenChipsHtml(TR.P, 'data-trlen')}</div>` : '';
  $('trInfo').innerHTML = esc(`🎞 Recap ${mins}′ · ${cm}′ စီ ${n} ပိုင်း`) +
    `<br><small>${esc(a > 0.5 || b < D - 0.5 ? `✂ ရှေ့ ${C.mmss(a)} · နောက် ${C.mmss(D - b)} ဖြတ်ထား` : '🔴 အစ · 🟢 အဆုံး')}</small>`;
  trPh();
}
function closeTrim() { const el = $('trim'); if (!el) return; trPause(); const v = $('trV'); if (v) { try { v.removeAttribute('src'); v.load(); } catch (e) {} } el.hidden = true; el.innerHTML = ''; }
document.addEventListener('click', e => {
  const lb = e.target.closest('#trim [data-trlen]'); if (lb && TR.P) { if (TR.P.len10 == null) TR.P.len10 = 0; setLen(TR.P, +lb.dataset.trlen, true); trPaint(); return; }
  const b = e.target.closest('#trim [data-tr]'); if (!b) return;
  const z = b.dataset.tr, P = TR.P, D = +(P && P.video && P.video.dur) || 0, v = $('trV');
  if (z === 'play') { if (!v) return; if (!v.paused) { v.pause(); return; } if (!(v.currentTime >= TR.a && v.currentTime < TR.b - .3)) trSeek(TR.a); TR.stop = TR.b; v.play().catch(() => {}); return; }
  if (z === 'a') { TR.a = Math.max(0, Math.min(Math.round(trNow()), TR.b - 60)); trPaint(); return; }
  if (z === 'b') { TR.b = Math.min(D, Math.max(Math.round(trNow()), TR.a + 60)); trPaint(); return; }
  if (z === 'ga') { trPause(); trSeek(TR.a); return; }
  if (z === 'gb') { trPause(); trSeek(Math.max(TR.a, TR.b - 3)); return; }
  if (z === 'cancel') { closeTrim(); return; }
  if (z === 'go') {
    const work = P.parts.some(p => hasBlocks(p) || p.reply || p.ai), t = trimOf(P), changed = Math.abs(t.a - TR.a) > .5 || Math.abs(t.b - TR.b) > .5;
    if (work && changed && !TR.sure) { TR.sure = true; toast('⚠ အပိုင်းတွေ ပြန်ခွဲရင် ရပြီးသား ဇာတ်ကြောင်း/ဖိုင်တွေ ပျက်မယ် — ထပ်နှိပ်ရင် ဆက်မယ်'); return; }
    TR.sure = false; closeTrim();
    if (work && !changed) return;
    me('✂ ' + C.tc(TR.a) + ' → ' + C.tc(TR.b), P); trimDone(P, TR.a, TR.b); return;
  }
  if (/^-?\d+$/.test(z)) { trSeek(trNow() + (+z)); }
});
const targetChips = () => [ch("10 မိနစ်", 'target:10'), ch("12 မိနစ်", 'target:12', true), ch("15 မိနစ်", 'target:15')];
function partMinChips(P) {
  const d = P.video ? P.video.dur : 7200;
  return [10, 20, 30].map(m => ch(`${m}' · ${C.planParts(d, m).length} ပိုင်း${m === 10 ? ' (Free)' : m === 20 ? ' (Pro)' : ''}`, 'partmin:' + m, m === 10));
}
function setTarget(x) {
  const P = cur(); if (!P.video) return;
  if (!(x >= 5 && x <= 30)) { bot('5–30 မိနစ်ကြား ရွေးပါ', targetChips()); return; }
  P.target = x; save(); updateLive();
  if (P.stage === 'video') { bot(`🎯 ${x} မိနစ် 👍`); splitParts(P); }
  else bot(`🎯 Recap ${x} မိနစ်`, null, { type: 'summary' });
}
/** 0.4.0: always 10' · 2× → ~5 min files for the AI */
function splitParts(P) {
  P.partMin = isCartoon(P) ? CARTOON_MIN : isWork(P) ? WORK_MIN : CUT_MIN; P.speed = CUT_SPEED; P.parts = []; P.pcur = 0; syncParts(P); P.stage = 'part'; P.ask = ''; save();
  const n = parts(P).length;
  const t0 = partTargetP(P, 0);
  bot(`📦 ${n} ပိုင်း · တစ်ပိုင်း ${P.partMin}'`);
  showPart(P);
}
function setPartMin(x) {
  const P = cur(); if (!P.video) return;
  if (!(x >= 5 && x <= 40)) { bot('5–40 မိနစ်ကြား ရွေးပါ', partMinChips(P)); return; }
  const work = P.parts.some(p => hasBlocks(p) || p.reply);
  if (work && x !== P.partMin && P.stage !== 'video') { bot('⚠ အပိုင်း ပြန်ခွဲရင် ဇာတ်ကြောင်းတွေ ပျက်မယ် — ✏️ Editor › 📐 မှာ ပြောင်းပါ'); return; }
  P.partMin = x; P.parts = []; P.pcur = 0; syncParts(P); P.stage = 'part'; P.ask = ''; save();
  const n = parts(P).length;
  bot(`📦 ${n} ပိုင်း · တစ်ပိုင်း ${x}'`);
  showPart(P);
}
function showPart(P) {
  syncParts(P); P.stage = 'part'; save();
  const i = P.pcur, nx = nextOf(P, i);
  const chips = nx === 'make' ? [ch('✂ AI ဖိုင်လုပ်', 'make_ai', true)] : nx === 'save' ? [ch('💾 Save + 📋 Prompt', 'save_ai', true)] : nx === 'paste' ? [ch('📋 AI အဖြေ Paste', 'paste_reply', true), ch('📝 Prompt ပြန်ကူး', 'copy_prompt')] : [ch('➡ ဆက်', 'next_part', true), ch('✏️ ပြင်', 'edit_part')];
  bot('', chips, { type: 'part', i }, P);
  renderHead();
}

/* ✂ 💾 📋 */
function makeAi(P, i) {
  if (!P.video) return bot('🎬 Video အရင်ရွေးပါ', [ch('🎬 Video ရွေး', 'pick_video', true)]);
  const pt = parts(P)[i]; if (!pt) return;
  if (aiJob) { toast(`Part ${aiJob.i + 1} ဖိုင် လုပ်နေတုန်းပါ`); return; }
  if (!N) { mockAi(P, i); return; }
  aiJob = { pid: P.id, i, pct: 0, t0: Date.now() }; P.parts[i].saved = false; S.aiRun = { pid: P.id, i }; saveNow(); updateLive();
  bot('', null, { type: 'cut', i }, P); cutClock();
  call('makeAiPart', i, pt.start, pt.end - pt.start, P.speed);
}
/** 🐞 0.16.3 the page's renderer was killed (low memory) while ✂ made the AI file → the page starts again from the top:
 *  ✂ still running → its card · % again · already done (the answer was lost) → asked once more (the file is kept → at once) */
window.__aiResumeTest = st => { const P = cur(); S.aiRun = { pid: P.id, i: 0 }; window.__aiState = JSON.stringify(st); aiResume(); };   // tools/ui_check.py
function aiResume() {
  const r = S.aiRun; if (!N || !r || aiJob) return;
  let st = {}; try { st = JSON.parse(call('aiState') || '{}'); } catch (e) {}
  const P = proj(r.pid); if (!P || !P.parts || !P.parts[r.i]) { delete S.aiRun; save(); return; }
  if (st.busy) {
    aiJob = { pid: r.pid, i: +st.i || r.i, pct: +st.pct || 0, t0: +st.t0 || Date.now() }; cutClock();
    if (S.cur === r.pid) { updateLive(); toast(`✂ Part ${aiJob.i + 1} AI ဖိုင် ဆက်လုပ်နေတယ် ${aiJob.pct}%`); }
    return;
  }
  delete S.aiRun; save();
  if (!P.parts[r.i].ai && S.cur === r.pid) { P.pcur = r.i; save(); bot(`✂ Part ${r.i + 1} AI ဖိုင် လုပ်နေတုန်း app ပြန်စသွားတယ် (ဖုန်း memory နည်း) — ✂ နှိပ်ရင် ပြီးပြီးသားဆို ချက်ချင်း ရမယ်`, [ch('✂ AI ဖိုင် ယူမယ်', 'make_ai', true)], null, P); }
}
/* 🅳 0.1.7: the phone finds where the picture moves, part by part, one at a time (in the background) */
const motionQ = []; let motionJob = null;
function wantMotion(P, i) {
  if (!isCartoon(P) || !P.video || !P.parts[i] || Array.isArray(P.parts[i].motion)) return;
  if (!N || typeof N.findMotion !== 'function') return;
  if ((motionJob && motionJob.pid === P.id && motionJob.i === i) || motionQ.some(q => q.pid === P.id && q.i === i)) return;
  motionQ.push({ pid: P.id, i }); nextMotion();
}
function nextMotion() {
  if (motionJob || !motionQ.length) return;
  motionJob = motionQ.shift(); const P = proj(motionJob.pid), pt = P ? parts(P)[motionJob.i] : null;
  if (!pt) { motionJob = null; return nextMotion(); }
  call('findMotion', motionJob.i, pt.start, pt.end - pt.start);
}
function saveAi(P, i) {
  const p = P.parts[i]; if (!p) return;
  if (!p.ai) return bot('✂ ဖိုင် အရင်လုပ်ပါ', [ch('✂ AI ဖိုင်လုပ်', 'make_ai', true)]);
  saveJob = { pid: P.id, i };
  const pt = parts(P)[i];
  if (N) call('saveAiPart', i, pt.start, pt.end - pt.start, P.speed, promptFor(P, i));   // 0.3.3: the part's own times → its own file
  else { try { navigator.clipboard.writeText(promptFor(P, i)).catch(() => {}); } catch (e) {} setTimeout(() => window.Recap.onAiSaved(i, true, `Download/Zippy_Recap_AI/${P.video.name.replace(/\.[^.]+$/, '')}_Part${i + 1}_${P.speed}x.mp4`), 300); }
}
function copyPrompt(P, i, full) {
  const t = promptFor(P, i, full); window.__lastPrompt = t;
  if (N) call('copyText', t); else { try { navigator.clipboard.writeText(t).catch(() => {}); } catch (x) {} toast('📋 Prompt ကော်ပီပြီး'); }
  if (full && sameChat(P, i)) bot(`📝 Part ${i + 1} · Prompt အပြည့် ကော်ပီပြီး — Gemini chat အသစ်မှာ ဖိုင်တင်ပြီး paste ပါ`, [ch('📋 AI အဖြေ Paste', 'paste_reply', true)], null, P);
}
function pasteReply(P, i) {
  if (!P.video) return bot('🎬 Video အရင်ရွေးပါ', [ch('🎬 Video ရွေး', 'pick_video', true)]);
  const t = N ? call('pasteText') : (window.__mockPaste ? window.__mockPaste(i) : '');
  if (t && t.trim()) applyReply(P, i, t, true);
  else bot('📋 Clipboard ထဲ စာမရှိဘူး — AI အဖြေကို ကော်ပီပြီး ပြန်နှိပ်ပါ (ဒါမှမဟုတ် ဒီ chat ထဲ paste ပြီး ပို့)', [ch('⌨ ရေးထည့်', 'type_reply')]);
}
const looksReply = t => { const s = C.dotsToColons(C.normDigits(String(t || ''))); return s.length >= 20 && (/^\s*\[\s*[ND](?:\s*\]|\s+\d)/mi.test(s) || /\[?\s*[A-Za-z]\s*[-–—]{2,}\s*\(?\d{1,2}[.:]\d{2}/.test(s) || /\d{1,2}[:：]\d{1,2}(?:[:：]\d{1,2})?(?:[.,]\d+)?\s*[\])）】]?\s*(?:-|–|—|~|〜|to|->|→|－)\s*[\[(（【]?\s*\d{1,2}[:：]\d{1,2}/.test(s)); };
function applyReply(P, i, text, echo) {
  const p = P.parts[i], pt = parts(P)[i]; if (!p || !pt) return;
  if (isCartoon(P)) {
    const bx = cartoonBoxes(text), pr = PL.parsePlan(bx.clean, pt, { speed: P.speed });
    if (pr.lines.length) {
      if (echo) { const first = String(text).trim().replace(/^```\s*/, '').split('\n')[0]; me(`📋 AI အဖြေ · Part ${i + 1}\n${first.slice(0, 70)}…`, P); }
      keepReply(p, text); p.plan = pr.lines; p.ov = {}; planSync(P, i); wantMotion(P, i);
      return useReply(P, i, text, { blocks: p.blocks, warnings: pr.warnings, names: pr.names, plan: true });
    }
  }
  if (isStory(P)) {
    const r = storyPlan(P, i, text);
    if (echo) { const first = String(text).trim().replace(/^```\s*/, '').split('\n')[0]; me(`📋 AI အဖြေ · Part ${i + 1}\n${first.slice(0, 70)}…`, P); }
    if (!r.lines.length) { bot(r.warnings[0], [ch('📝 Prompt ပြန်ကူး', 'copy_prompt', true), ch('📋 AI အဖြေ Paste', 'paste_reply')], null, P); return; }
    keepReply(p, text); p.plan = r.lines; p.ov = {}; planSync(P, i);
    return useReply(P, i, text, { blocks: p.blocks, warnings: r.warnings, names: '', plan: true });
  }
  const pr = PL.parsePlan(text, pt, { speed: P.speed });
  if (pr.lines.length) {                                   // v0.0.1: [Z----00.00.05 ZOOM 3] plan tags
    if (echo) { const first = String(text).trim().replace(/^```\s*/, '').split('\n')[0]; me(`📋 AI အဖြေ · Part ${i + 1}\n${first.slice(0, 70)}…`, P); }
    keepReply(p, text);
    p.plan = pr.lines; p.ov = {}; planSync(P, i);
    return useReply(P, i, text, { blocks: p.blocks, warnings: pr.warnings, names: pr.names, plan: true });
  }
  const r = C.parseReply(text, pt, { speed: P.speed, duration: P.video.dur });
  if (echo) { const first = String(text).trim().split('\n')[0]; me(`📋 AI အဖြေ · Part ${i + 1}\n${first.slice(0, 70)}${first.length > 70 || text.includes('\n') ? '…' : ''}`, P); }
  if (!r.blocks.length) {
    p.warnings = r.warnings;
    // 0.4.2: Gemini wrote the story but its times are gone → 🔧 ask again in the same chat · ⏱ let the app spread it
    const story = C.autoTime(text, pt, { duration: P.video.dur, lang: langOf(P).code }).blocks.length > 0;
    p.rawReply = story ? text : ''; save();
    bot(`⚠ Part ${i + 1} — အချိန် မပါလို့ ဖတ်မရဘူး\nAI အဖြေထဲမှာ ` + '`N00.20.05-00.20.15 ဇာတ်ကြောင်း…`' + ` လို ရှေ့က အချိန်ပါရမယ်။` +
      (story ? `\n\n🔧 ပုံစံပြင် Prompt ကို ကော်ပီ → Gemini chat ထဲမှာပဲ ဆက်ပို့ပါ (video ပြန်တင်စရာ မလို)\n⏱ ဒါမှမဟုတ် app ကပဲ အချိန် ခန့်မှန်းချ` : ''),
      story ? [ch('🔧 ပုံစံပြင် Prompt', 'copy_fix', true), ch('⏱ App က အချိန်ချ', 'auto_time'), ch('📝 Prompt ပြန်ကူး', 'copy_prompt')]
            : [ch('📝 Prompt ပြန်ကူး', 'copy_prompt', true), ch('⌨ ရေးထည့်', 'type_reply')], null, P);
    return;
  }
  return useReply(P, i, text, r);
}
function autoTimeReply(P, i) {
  const p = P.parts[i], pt = parts(P)[i]; if (!p || !pt || !p.rawReply) return bot('📋 AI အဖြေ အရင် paste ပါ', [ch('📋 AI အဖြေ Paste', 'paste_reply', true)]);
  const r = C.autoTime(p.rawReply, pt, { duration: P.video.dur, lang: langOf(P).code });
  if (!r.blocks.length) return bot('⚠ ဇာတ်ကြောင်း စာ မတွေ့ပါ');
  useReply(P, i, p.rawReply, r);
}
function copyFix(P, i) {
  const t = C.buildFixPrompt({ part: parts(P)[i] });
  if (N) call('copyText', t); else { try { navigator.clipboard.writeText(t).catch(() => {}); } catch (x) {} toast('🔧 Prompt ကော်ပီပြီး'); }
  bot(`🔧 ကော်ပီပြီး → Gemini Part ${i + 1}`, [ch('📋 AI အဖြေ Paste', 'paste_reply', true)]);
}
/** v0.0.4: the last 8 AI answers of a part stay — ⏮ can take any of them back (no AI again) */
function keepReply(p, text) {
  const t = String(text || '').trim(); if (!t) return;
  p.replies = (p.replies || []).filter(x => x.text !== t);
  p.replies.unshift({ at: Date.now(), text: t });
  p.replies.length = Math.min(p.replies.length, 8);
}
/** ⏮ an earlier AI answer back */
function replySheet(P, i) {
  const p = P.parts[i]; if (!p || !(p.replies || []).length) return;
  const hm = t => { const d = new Date(t); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };
  sheet(`↩ Part ${i + 1} · AI အဖြေ ${p.replies.length} ခု`, `<div class="small dim" style="margin-bottom:8px">ကြိုက်တာ ရွေးရင် အဲ့အဖြေနဲ့ ပြန်စမယ် (✏️ မှာ ပြင်ထားတာ ပျက်မယ် · အသံ ရပြီးသားက ကျန်)</div>` +
    p.replies.map((r, k) => { const pr = PL.parsePlan(r.text, parts(P)[i], { speed: P.speed }); const n = pr.lines.length || C.parseReply(r.text, parts(P)[i], {}).blocks.length;
      return `<button class="btn wide" style="text-align:left;margin-bottom:6px" data-rep="${k}"><b>${k === 0 ? '🆕 ' : ''}${hm(r.at)} · ${n} ကြောင်း</b><br><small class="dim">${esc(String(r.text).replace(/\[[^\]]*\]|```/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 70))}…</small></button>`; }).join(''),
    [{ label: 'ပိတ်' }]);
  document.querySelectorAll('[data-rep]').forEach(b => b.onclick = () => { const r = p.replies[+b.dataset.rep]; closeSheet(); if (r) applyReply(P, i, r.text, false); });
}
function useReply(P, i, text, r) {
  const p = P.parts[i];
  p.rawReply = ''; if (!r.plan) { p.plan = null; p.pv = {}; }
  keepReply(p, text); p.video = null;
  p.reply = text; p.blocks = r.blocks; p.warnings = r.warnings; if (r.names) p.names = r.names; save();
  const nx = P.parts.findIndex((q, k) => k > i && !hasBlocks(q)), any = P.parts.findIndex(q => !hasBlocks(q));
  if (p.plan) { bot('', [ch('🗣 TTS', 'plan_voice:' + i, true), ch('🎙 ကိုယ်တိုင်သွင်း', 'vos_part:' + i), ch('▶ ကြည့်', 'plan_play:' + i), ch('✏️ ပြင်', 'edit_part:' + i)].concat(nx >= 0 ? [ch(`Part ${nx + 1} →`, 'next_part')] : []), { type: 'lines', i }, P); if (P === cur()) { updateLive(); if (!$('editor').hidden) renderEditor(); } return; }
  const pv = [ch('🧪 စမ်းထုတ်', 'test_part')];
  const chips = nx >= 0 ? [ch(`Part ${nx + 1} →`, 'next_part', true)].concat(pv, [ch('✏️ ပြင်', 'edit_part')]) : any >= 0 ? [ch(`Part ${any + 1} (ကျန်နေ) →`, 'next_part', true), ch('🎙 ဒီအတိုင်း အသံရွေး', 'goto_voice')] : [ch('🎙 အသံ ရွေးမယ် →', 'goto_voice', true), ch('✏️ ပြင်', 'edit_part')];
  bot('', chips, { type: 'lines', i }, P);
  if (P === cur()) { updateLive(); if (!$('editor').hidden) renderEditor(); }
}
function typeSheet(P, i) {
  if (!P.video) return;
  sheet(`⌨ Part ${i + 1} · AI အဖြေ`, `<textarea id="replyTa" placeholder="N00.20.05-00.20.15 ဇာတ်ကြောင်း…&#10;NAMES: …">${esc(P.parts[i].reply)}</textarea>`,
    [{ label: 'ပိတ်' }, { label: '✓ စစ်ပြီး ထည့်', gold: true, fn: () => applyReply(P, i, $('replyTa').value, true) }]);
}
function redoPart(P, i) {
  const p = P.parts[i]; if (!p) return;
  bot(`↻ Part ${i + 1}`, [ch('📝 Prompt ကော်ပီ', 'copy_prompt', true), ch('📋 AI အဖြေ Paste', 'paste_reply')]);
}
/* 0.3.2 🅰 a part's video is done → the next part goes on by itself: ✂ the AI file → 💾 Download + 📋 the
   same-chat prompt (onAiDone → saveAi → onAiSaved). The user only uploads it in the same Gemini chat and pastes. */
const autoNextOn = P => !window.__noAuto;      // 0.3.4: all 4 flows (🅰 🅱 🅲 🅳) · (__noAuto: older UI tests only)
function autoNextOf(P, i) {
  const nx = P.parts.findIndex((q, k) => k > i && !(q.plan && q.plan.length));
  return nx >= 0 ? nx : P.parts.findIndex(q => !(q.plan && q.plan.length));
}
function autoNext(P, i) {
  if (!autoNextOn(P) || !P.video) return;
  const nx = autoNextOf(P, i);
  if (nx < 0) { bot(`🎉 Part ${P.parts.length} ပိုင်းလုံး ဇာတ်ကြောင်း ရပြီ`, null, null, P); return; }
  const q = P.parts[nx]; P.pcur = nx; P.stage = 'part'; save();
  if (q.ai && q.saved) {                                        // already cut and saved → only the prompt again
    copyPrompt(P, nx);
    bot(`➡ Part ${nx + 1} — ဖိုင် ရှိပြီးသား (Download/Zippy_Recap_AI) · 📋 prompt ကော်ပီပြီး\n💬 ${sameChat(P, nx) ? 'Gemini chat အဟောင်းထဲမှာ' : 'AI app မှာ'} ဖိုင်တင် → paste`,
      [ch('🚀 Gemini ဖွင့်', 'open_gemini', true), ch('📋 AI အဖြေ Paste', 'paste_reply')].concat(sameChat(P, nx) ? [ch('📝 chat အသစ် (အပြည့်)', 'copy_full:' + nx)] : []), null, P);
    return;
  }
  if (q.ai) { P.autoSave = nx; save(); bot(`➡ Part ${nx + 1} — 💾 သိမ်း + 📋 prompt`, null, null, P); return saveAi(P, nx); }
  if (aiJob) { bot(`➡ Part ${nx + 1} — ✂ တခြားဖိုင် လုပ်နေတုန်း · ပြီးမှ နှိပ်ပါ`, [ch(`✂ Part ${nx + 1}`, 'make_ai', true)], null, P); return; }
  P.autoAi = nx; save();
  bot(`➡ Part ${nx + 1} / ${P.parts.length} — ✂ AI ဖိုင် အလိုလို စဖြတ်ပြီ · ပြီးရင် 💾 + 📋 လုပ်ပေးမယ်`, null, null, P);
  makeAi(P, nx);
}
function nextPart(P) {
  if (!P.video) return bot('🎬 Video အရင်ရွေးပါ', [ch('🎬 Video ရွေး', 'pick_video', true)]);
  const nx = P.parts.findIndex((q, k) => k > P.pcur && !hasBlocks(q)), any = P.parts.findIndex(q => !hasBlocks(q));
  if (nx >= 0) P.pcur = nx; else if (any >= 0) P.pcur = any; else return askVoice(P);
  showPart(P);
}

/* ───────── v0.0.2 🎬 the edit plan in ✏️ — AI: what (Z range · TALK) · app: how (details cut) ───────── */
function beatsOf(P, i) {
  const p = P.parts[i];
  const bs = PL.fitPart(p.plan, key => { const v = lineVoice(P, p, key); return v ? v.sec : null; },
    { movieSec: P.video.dur, shots: p.shots, still: p.still, rate: P.rate, edit: fairEdit(P),
      sharesFor: (key, ln, sec) => recShares(P, p, key, ln.phrases, sec) });
  return fairMore(P, isCartoon(P) ? cartoonize(P, p, bs) : bs).map(b => (applyOv(P, p, [b]), b));
}
/* ⚖ Fair use — how much the app changes the movie, for 🅰 🅱 🅲 🅳 🅵 (not 🅴 Audio Book) · 0.12.0 = Zippy_Cut 1.0.3's five levels
    30 % = the plain cut: no zoom, no freeze, no transition
    60 % = zoom on the clips · no freeze
    90 % = 60 + a freeze about every 10 s (🅳: the held still + transition every ~5 s of pictures)       ← Pro's default
   120 % = zoom · a freeze every ~5 s · a transition every ~5 s · the whole video ↔ flipped
   150 % = 120, but every freeze zooms OUT slowly · every 10 s a 4 s zoom on the character's face 🙂 (the phone finds it)
   Your own ❄ / clip changes (✂ panel) always win. */
const FAIR = [30, 60, 90, 120, 150];
const fairOf = P => FAIR.includes(+(P && P.fair)) ? +P.fair : 90;
const FAIR_INFO = {
  30: ['ရိုးရိုး', '✂ ဖြတ်ခနဲ ကူး · Zoom မပါ'],
  60: ['အပေါ့', '🔍 Zoom · Freeze မပါ'],
  90: ['အလယ်', '🔍 Zoom · ❄ Freeze ၁၀ စက္ကန့်တစ်ခါ'],
  120: ['အပြင်း', '⇄ Transition ၅ စက္ကန့်တစ်ခါ · ❄ Freeze ၅ စက္ကန့်တစ်ခါ · ↔ Video တစ်ခုလုံး flip · 🔍 Zoom'],
  150: ['အပြင်းဆုံး', '❄ Freeze → zoom out · 🙂 ၁၀ စက္ကန့်တစ်ခါ မျက်နှာ zoom ၄ စက္ကန့် · ↔ flip · ⇄ Transition ၅ စက္ကန့်တစ်ခါ']
};
const fairDesc = v => (FAIR_INFO[v] || FAIR_INFO[90]).join(' — ');
function fairEdit(P) {
  const lv = fairOf(P), e = isCartoon(P) ? { slow: P.slow || 0.8, freezeEvery: 1e9, zoom: 0.05 } : { slow: P.slow || 0.5 };
  if (lv < 90) e.freezeEvery = 1e9;
  if (lv < 60) e.zoom = 0;
  if (lv >= 120 && !isCartoon(P)) e.freezeEvery = 5;
  return e;
}
const FACE_EVERY = 10, FACE_LEN = 4, FACE_Z = 1.5;
const faceKey = src => (+src).toFixed(1);
/** 120 / 150 on top of the cut: ⇄ a transition at a clip change every ~5 s · 150: freezes zoom out · 🙂 face zooms */
function fairMore(P, bs) {
  const lv = fairOf(P); if (lv < 120 || isBook(P)) return bs;
  const faces = P.faces || {};
  let clock = 0, nextT = 5, nextF = FACE_EVERY, tn = 0;
  bs.forEach(b => {
    b.segs.forEach((s, k) => {
      const prev = b.segs[k - 1];
      if (k > 0 && clock >= nextT && !s.trans && !s.freeze && !s.talk && s.out >= 0.9 && prev && prev.out >= 0.7 && Math.abs(prev.src + prev.out * (prev.speed || 0) - s.src) > 0.15) {
        s.trans = C_TRANS[tn++ % C_TRANS.length]; s.td = +Math.min(0.6, s.out - 0.05).toFixed(3); nextT = clock + 5;
      }
      if (lv >= 150 && s.freeze) { const hi = Math.max(s.z0 || 1, s.z1 || 1, 1.12); s.z0 = +hi.toFixed(3); s.z1 = 1; }
      s.__t = clock; clock += s.out;
    });
  });
  if (lv >= 150) {
    const all = [].concat(...bs.map(b => b.segs));
    for (let t = nextF; t <= clock - 1; t += FACE_EVERY) {
      const a = t + 0.05, z = Math.min(clock, a + FACE_LEN);
      const pcs = all.filter(s => !s.freeze && !s.talk && (s.speed || 0) > 0 && s.__t < z - 0.2 && s.__t + s.out > a + 0.2);
      if (pcs.reduce((n, s) => n + s.out, 0) < 1.2) continue;
      pcs.forEach((s, j) => {
        const f = faces[faceKey(s.src + s.out * s.speed / 2)];
        s.cx = f ? f.x : 0.5; s.cy = f ? f.y : 0.42; s.face = 1;
        s.z0 = j === 0 ? 1 : FACE_Z; s.z1 = j === pcs.length - 1 && pcs.length > 1 ? 1 : FACE_Z;
      });
    }
  }
  bs.forEach(b => b.segs.forEach(s => { delete s.__t; }));
  return bs;
}
/** 🙂 150 %: ask the phone for the faces it has not looked at yet (one frame per face zoom) */
let faceJob = null;
function wantFaces(P) {
  if (!P || fairOf(P) < 150 || isBook(P) || !P.video || faceJob || typeof (N && N.findFaces) !== 'function') return;
  const have = P.faces || {}, req = [], seen = {};
  (P.parts || []).forEach((p, i) => { if (!p || !p.plan || !p.plan.length) return;
    try { beatsOf(P, i).forEach(b => b.segs.forEach(s => { if (!s.face) return; const k = faceKey(s.src + s.out * s.speed / 2); if (!(k in have) && !seen[k]) { seen[k] = 1; req.push({ k, t: +k }); } })); } catch (e) {} });
  if (!req.length) return;
  if (call('findFaces', JSON.stringify(req.slice(0, 400)))) { faceJob = { pid: P.id, n: req.length }; toast(`🙂 မျက်နှာ ရှာနေတယ် (${req.length})…`); }
}
function setFair(P, v) { if (!FAIR.includes(v) || fairOf(P) === v) return; P.fair = v; S.lastFair = v; save(); ST.pid = ''; stMount(P); toast(`⚖ Fair use ${v}% · ${FAIR_INFO[v][0]}`); wantFaces(P); }
window.ZcFair = { level: () => fairOf(cur()), flip: () => { const P = cur(); return !!P && !isBook(P) && fairOf(P) >= 120; } };   // zippy_fx.js: ↔ the whole video
function ownerNote() {
  sheet('⚠ ပိုင်ရှင် ရှိပါတယ်', `<div class="ownBox"><div class="oi">!</div><p>ကိုယ်မပိုင်ဆိုင်တဲ့ အရာတိုင်းမှာ (copyright) ပိုင်ရှင် ရှိပါတယ်။ ဒါကြောင့် တချို့ video တွေဟာ fair use (%) ဘယ်လောက်ထည့်ထည့် မင်းရဲ့ အရင်ရည်းစားလိုပဲ — သူ့ပိုင်ရှင်နဲ့သူ ပျော်နေပြီမို့ မင်း မပိုင်ဆိုင်ပါ။ 💔</p>
    <small>Fair use % က app ထဲက ပြင်ဆင်မှု အဆင့်ပဲ ဖြစ်ပြီး ဥပဒေအရ အာမခံချက် မဟုတ်ပါ။</small></div>`, [{ label: 'နားလည်ပါပြီ', gold: true }]);
}
function segBar(b) {
  return b.segs.map(s => `<i class="${s.freeze ? 'FR' : b.kind === 'T' && s.talk ? 'TK' : 'CL'}" style="flex:${s.out}">${s.freeze ? '❄' : s.talk ? '💬' : ''}${C.tc(s.src).slice(3)}</i>`).join('');
}
function planCards(P, i) {
  const p = P.parts[i], beats = beatsOf(P, i), keys = planKeys(p);
  const made = keys.filter(x => lineVoice(P, p, x.key)).length;
  const nf = beats.reduce((a, b) => a + b.segs.filter(s => s.freeze).length, 0), nc = beats.reduce((a, b) => a + b.segs.length, 0);
  let h = `<div class="ptools"><button class="btn sm gold" data-p="voices">🎙 အသံ ${made}/${keys.length}</button><button class="btn sm" data-p="play" data-k="0">▶ Part ${i + 1}</button><button class="btn sm" data-p="render">🎬 Video</button><button class="btn sm" data-p="slow">🐢 ${P.slow || 0.5}×</button><button class="btn sm" data-p="tags">🏷</button></div>
    <div class="small dim">✂ ${nc} · ❄ ${nf} · 💬 ${keys.length - p.plan.length}</div>`;
  p.plan.forEach((ln, k) => {
    const nb = beats.find(b => b.key === String(k)), want = PL.LETTERS_ALL[k] || '?';
    const per = (ln.phrases || []).map((x, m) => { const d = nb.segs.filter(s => s.ph === m).reduce((a, s) => a + s.out, 0); return `<span class="phc">${C.tc(x.times[0]).slice(3)} · ${d.toFixed(1)}s</span>`; }).join('');
    h += `<div class="pln${planNow === k ? ' now' : ''}" data-k="${k}">
      <div class="prow"><span class="let ${ln.ok ? 'ok' : 'bad'}">${esc(ln.letter)}</span><span class="phs">${per}</span>
        <span class="vsec ${nb.estimated ? '' : 'ok'}">${nb.estimated ? '≈' : '🎙'} ${nb.voice.toFixed(1)}s</span></div>
      ${ln.ok ? '' : `<div class="small bad">⚠ ဒီနေရာမှာ ${esc(want)} ဖြစ်ရမယ် — ရှေ့မှာ စာကြောင်း ကျန်/ထပ် ဖြစ်နိုင်</div>`}
      <textarea rows="3" data-p="text" data-k="${k}" aria-label="Narration with picture times">${esc(PL.rawOf(ln))}</textarea>
      <div class="segs">${segBar(nb)}</div>`;
    (ln.talks || []).forEach((t, j) => {
      const tb = beats.find(b => b.key === k + '.' + j);
      h += `<div class="talk"><div class="prow"><b class="tl">💬 ${esc(t.label)}</b>
          <div class="tin" style="flex:1"><input data-p="ttimes" data-k="${k}" data-j="${j}" value="${esc(PL.dt(t.file[0]) + '-' + PL.dt(t.file[1]))}" inputmode="decimal" aria-label="TALK range"><small>→ ${C.tc(t.times[0])}</small></div>
          <span class="vsec ${tb.estimated ? '' : 'ok'}">${tb.estimated ? '≈' : '🎙'} ${tb.voice.toFixed(1)}s</span><button class="btn sm" data-p="tdel" data-k="${k}" data-j="${j}" aria-label="Delete TALK">✕</button></div>
        <textarea rows="1" data-p="ttext" data-k="${k}" data-j="${j}" aria-label="TALK words">${esc(t.text)}</textarea>
        <div class="segs">${segBar(tb)}</div></div>`;
    });
    h += `<div class="prow"><button class="btn sm" data-p="play1" data-k="${k}">▶</button><button class="btn sm" data-p="play" data-k="${k}">▶▶ ဒီကနေ</button><button class="btn sm" data-p="tadd" data-k="${k}">＋💬</button><span style="flex:1"></span><button class="btn sm" data-p="add" data-k="${k}">＋</button><button class="btn sm" data-p="del" data-k="${k}">✕</button></div>
    </div>`;
  });
  return h;
}
/** "00.01.30-00.01.42" (file time) → [a, b] · one time → a short range */
function readRange(P, str, minLen) {
  const f = (C.normDigits(str).match(/\d{1,2}[.:]\d{2}(?:[.:]\d{2})?/g) || []).map(PL.fileTime).filter(x => isFinite(x));
  if (!f.length) return null;
  const a = f[0], b = f[1] > a ? f[1] : a + minLen;
  return [a, Math.max(b, a + 0.5)];
}
function reletter(p) {
  p.plan.forEach((ln, k) => { ln.letter = PL.LETTERS_ALL[k] || '?'; ln.ok = true; (ln.talks || []).forEach((t, j) => { t.label = ln.letter + (j + 1); t.ok = true; }); });
  p.warnings = (p.warnings || []).filter(w => !w.includes('စာလုံးအစဉ်'));
}
function planAct(P, q) {
  const i = P.pcur, p = P.parts[i], pt = parts(P)[i], k = +q.dataset.k, j = +q.dataset.j; if (!p || !p.plan) return;
  const ln = p.plan[k];
  switch (q.dataset.p) {
    case 'slow': P.slow = (P.slow || 0.5) === 0.5 ? 0.7 : (P.slow || 0.5) === 0.7 ? 1 : 0.5; break;
    case 'voices': return planVoices(P, i);
    case 'play': return planPlay(P, i, k || 0, false);
    case 'play1': return planPlay(P, i, k, true);
    case 'add': { const a = ln.phrases[ln.phrases.length - 1].file; p.plan.splice(k + 1, 0, PL.setRaw({ letter: '?', ok: true, talks: [], phrases: [] }, `[${PL.dt(a)}] `, pt, P.speed)); reletter(p); break; }
    case 'render': return renderPlan(P, [i]);
    case 'del': p.plan.splice(k, 1); reletter(p); break;
    case 'tadd': { const f = [ln.phrases[0].file, ln.phrases[0].file + 2]; ln.talks.push({ label: '', ok: true, file: f, times: PL.toMovie(f, pt, P.speed), text: '' }); reletter(p); break; }
    case 'tdel': ln.talks.splice(j, 1); reletter(p); break;
    case 'tags': return sheet('🏷 Tag စာ', `<textarea readonly style="width:100%;min-height:260px">${esc(p.plan.map(l => PL.tagOf(l) + '\n' + PL.rawOf(l) + (l.talks || []).map(t => '\n' + PL.talkTagOf(t) + '\n' + t.text).join('')).join('\n') + (p.names ? '\nNAMES: ' + p.names : ''))}</textarea>`, [{ label: 'ပိတ်' }]);
  }
  planSync(P, i); save(); renderEditor(); updateLive();
}
function planEdit(P, t) {
  const i = P.pcur, p = P.parts[i], pt = parts(P)[i], ln = p && p.plan && p.plan[+t.dataset.k]; if (!ln) return;
  const tk = (ln.talks || [])[+t.dataset.j];
  switch (t.dataset.p) {
    case 'times': { const f = readRange(P, t.value, 5); if (!f) { toast('⏱ 00.01.30-00.01.42 ပုံစံ ရိုက်ပါ'); break; } ln.file = f; ln.times = PL.toMovie(f, pt, P.speed); break; }
    case 'ttimes': { const f = readRange(P, t.value, 2); if (!f || !tk) { toast('⏱ 00.01.30-00.01.32 ပုံစံ ရိုက်ပါ'); break; } tk.file = f; tk.times = PL.toMovie(f, pt, P.speed); break; }
    case 'text': PL.setRaw(ln, t.value.replace(/\s*\n\s*/g, ' '), pt, P.speed); if (!ln.phrases.length) toast('⏱ [00.01.30] ပုံအချိန် ထည့်ပါ'); break;
    case 'ttext': if (tk) tk.text = t.value.replace(/\s*\n\s*/g, ' ').trim(); break;
  }
  planSync(P, i); save(); renderEditor(); updateLive();
}
let planNow = -1, voicing = null, voiceChat = null, vsTick = 0;
/** 🎙 how far the whole batch is: finished lines + the share of the one being made */
function vsFrac(vs) { return Math.min(1, (vs.done + (vs.step ? Math.min(0.97, vs.step.frac || 0) : 0)) / Math.max(1, vs.total)); }
function keyLabel(p, key) { const [k, j] = String(key).split('.'), ln = p.plan[+k]; return !ln ? '' : j == null ? ln.letter : ((ln.talks || [])[+j] || {}).label + ' 💬'; }
/** repaint only the progress bits (no full re-render every 250 ms) */
function vsPaint() {
  const P = cur(); if (!voicing || voicing.pid !== P.id) return;
  updateLive();
  $('pSub').textContent = `🎙 Part ${voicing.i + 1} · အသံ ${voicing.done}/${voicing.total} · ${Math.round(vsFrac(voicing) * 100)}%`;
}
/** 🎙 done → the video request comes back in the chat (Zippy_Cut style) */
function voicesReady(P, i) {
  if (P.renderAfter) { const r = P.renderAfter; P.renderAfter = null; save(); return renderPlan(P, r.parts); }   // 0.0.11: voices for the render → go on
  const p = P.parts[i], nx = P.parts.findIndex((q, k) => k > i && !(q.plan && q.plan.length)), all = P.parts.every(q => q.plan && q.plan.length);
  bot(`🎙 Part ${i + 1} · ⏱ ${C.mmss(partSec(P, p))}`,
    [ch(`🎬 Part ${i + 1} Video လုပ်`, 'plan_render:' + i, true), ch('▶ ကြည့်', 'plan_play:' + i), ch('✏️ ပြင်', 'edit_part:' + i), ch('⏮ အဆင့်', 'steps:' + i)]
      .concat(all ? [ch('🎬 အကုန် ပေါင်းထုတ်', 'plan_render')] : nx >= 0 ? [ch(`Part ${nx + 1} →`, 'next_part')] : []), null, P);
}
/** 🎬 the details cut → PlanJob (parts = [i] for one part · null = the whole recap) */
function renderPlan(P, list, o) {
  o = o || {};
  if (building()) { bot('ထုတ်နေတုန်းပါ ⏳', [ch('✕ ရပ်မယ်', 'stop')]); return; }
  if (!P.video) return bot('🎬 Video အရင်ရွေးပါ', [ch('🎬 Video ရွေး', 'pick_video', true)]);
  const idx = (list || P.parts.map((_, k) => k)).filter(k => P.parts[k] && P.parts[k].plan && P.parts[k].plan.length);
  if (!idx.length) return bot(list && list.length === 1 ? `📝 Part ${list[0] + 1} မှာ edit plan မရှိသေးဘူး — AI အဖြေ 📋 Paste ပါ` : '📝 Plan ပါတဲ့ အပိုင်း မရှိသေးဘူး', statusChips(P));
  // 🎙 0.2.7 your own voice: wait for the lines still being cleaned · lines with no voice → 🎙 go on recording / 🗣 TTS
  if (idx.some(k => P.parts[k].rec && Object.keys(P.parts[k].rec).length) || Object.values((P.vos || {}).segs || {}).length) {
    if (Object.keys(VS.work).length) { VS.renderAfter = { pid: P.id, list }; closeEditor(true); bot('⏳ 🎙', null, null, P); return; }
    const miss = []; idx.forEach(k => planKeys(P.parts[k]).forEach(x => { if (String(x.text || '').trim() && !lineVoice(P, P.parts[k], x.key)) miss.push(k); }));
    if (miss.length && !P.ttsFill) { closeEditor(true); return bot(`🎙 ${miss.length} ကြောင်း အသံ မရှိသေး`, [ch('🎙 ဆက်သွင်း', 'vos_part:' + miss[0], true), ch('🗣 TTS နဲ့ ဖြည့်', 'tts_fill')], null, P); }
  }
  if (!P.voiceOk && !idx.every(k => planKeys(P.parts[k]).every(x => !String(x.text || '').trim() || voRecOf(P, P.parts[k], x.key)))) { P.pending = { plan: true, parts: list }; save(); closeEditor(true); bot('🎙 ထုတ်ခါနီး — အသံ ရွေးပါ (တစ်ခါပဲ မေးမယ်)', null, { type: 'voice' }); return; }
  if (N && P.video.uri && !call('useVideo', P.video.uri, JSON.stringify(P.video))) return bot('⚠ Video ဖိုင် ဖွင့်လို့ မရဘူး — ပြန်ရွေးပါ', [ch('🎬 Video ပြန်ရွေး', 'pick_video', true)]);
  /* 0.0.11 FIX: every voice first — the picture of a line is cut to its voice; a line rendered on a guessed
     length had its voice cut off or a silent tail (the preview showed the real length) */
  { const needI = idx.find(k => { const p = P.parts[k]; return planKeys(p).some(x => x.text && !lineVoice(P, p, x.key)); });
    if (needI != null) { P.renderAfter = { parts: list || null }; save(); closeEditor(true); bot(`🎙 Part ${needI + 1} အသံ မထုတ်ရသေး — အရင်ထုတ်ပြီး 🎬 ဆက်ထုတ်မယ်`, null, null, P); return planVoices(P, needI, true); } }
  if (!o.speed) return speedPick(P, m => renderPlan(P, list, Object.assign({}, o, { speed: m })), idx.length === 1 && P.parts.length > 1 ? `Part ${idx[0] + 1}` : 'Recap');
  const Z = speedSize(P, o.speed);
  const beats = [];
  const fb = []; let ft0 = 0;
  idx.forEach(k => { const p = P.parts[k]; beatsOf(P, k).forEach(b => { const v = lineVoice(P, p, b.key); beats.push({ key: k + ':' + b.key, text: b.text, voice: v ? v.path : '', out: b.out, segs: b.segs });
    fb.push({ id: k + ':' + b.key, text: b.text, dlg: b.kind === 'T', t0: ft0, lead: PL.LEAD, vsec: v ? v.sec : b.voice, out: b.out, voice: v ? v.path : '' }); ft0 += b.out; }); });
  const one = (list && list.length === 1) || (idx.length === 1 && P.parts.length > 1);     // 0.22.0: the only ready part = "Part N" (not the whole recap)
  if (one && !(list && list.length === 1)) list = [idx[0]];
  const plan = { beats, voice: P.voice, rate: P.rate, pitch: P.pitch || 0, short: Z.short, fps: Z.fps, speed: o.speed, codec: P.codec, test: one, part: one ? list[0] : -1,
    voiceVol: P.voiceVol || 1, music: P.music ? { path: P.music.path, vol: P.music.vol } : null };   // 🎵 0.2.4
  window.__lastBuild = plan;
  // 🎨 0.0.8 the Studio design (captions · ratio/size/background · colour · blur · logo · text · frame) → PlanJob's finishing pass
  try { RecapFx.bind(P); if (!RecapFx.isPlain()) plan.finish = RecapFx.makeFinish(fb, (n, d) => call('saveOverlayImage', n, d) || '', () => call('clearOverlayImages')); } catch (e) { console.error(e); }
  buildMeta = { test: one, part: one ? list[0] : null, lines: [] }; S.buildMeta = buildMeta;
  saveNow(); P.out = null; buildPid = P.id; S.buildPid = P.id; buildPct = 0; buildText = ''; stopSure = 0; save();
  closeEditor(true);
  bot(one ? `🎬 Part ${list[0] + 1} ကို details cut နဲ့ ထုတ်မယ် (${beats.length} ကြောင်း)` : `🎬 Recap တစ်ခုလုံး ထုတ်မယ် (${idx.length} ပိုင်း · ${beats.length} ကြောင်း)`, null, null, P);
  bot('', null, { type: 'render' }, P);
  if (N) call('buildPlan', JSON.stringify(plan)); else mockBuild({ lines: beats.map(b => ({ text: b.text })), rate: P.rate });
}
function planVoices(P, i, chat) {
  const p = P.parts[i]; if (!p || !p.plan) return;
  if (chat && !P.voiceOk) { P.pending = { voices: i }; save(); closeEditor(true); bot('🎙 အသံ မထုတ်ခင် — ဘယ်သူ့အသံနဲ့လဲ ရွေးပါ (တစ်ခါပဲ မေးမယ်)', null, { type: 'voice' }); return; }
  if (chat) { closeEditor(true); voiceChat = { pid: P.id, i }; }
  const items = planKeys(p).filter(x => x.text && !lineVoice(P, p, x.key)).map(x => ({ id: `${P.id}:${i}:${x.key}`, text: x.text }));
  if (!items.length) { if (chat) voicesReady(P, i); else toast('🎙 အသံ အကုန် ရပြီးသား'); return; }
  voicing = { texts: {}, pid: P.id, i, total: items.length, done: 0, t0: Date.now(), order: items.map(x => x.id), step: { id: items[0].id, attempt: 1, frac: 0 } };
  items.forEach(it => { voicing.texts[it.id] = it.text; });
  clearInterval(vsTick); vsTick = setInterval(vsPaint, 1000);          // the clock moves even between messages
  if (chat) bot('', null, { type: 'vprog', i }, P);
  if (!chat) toast(`🎙 အသံ ${items.length} ခု လုပ်နေတယ်…`);   // the chat has its own live card
  const j = JSON.stringify({ voice: P.voice, rate: P.rate, pitch: P.pitch || 0, items });
  if (N) call('prepVoices', j);
  else items.forEach((it, n) => setTimeout(() => { window.Recap.onVoice(it.id, true, +(C.narrSeconds(it.text, P.rate) * 1.07).toFixed(2), '/voice/' + n + '.mp3'); if (n === items.length - 1) window.Recap.onVoicesDone(); }, 60 * (n + 1)));
}
function planPlay(P, i, from, only) {
  const p = P.parts[i]; if (!p || !p.plan || !p.plan.length) return toast('📝 ဒီအပိုင်းမှာ plan မရှိသေး');
  if (stCan(P) && !only) { P.pcur = i; openEditor('studio'); const k = ST.beats.findIndex(b => b.i >= (from || 0)); setTimeout(() => stPlay(k > 0 ? ST.bt[k] : 0), 60); return; }
  if (N && P.video.uri && !call('useVideo', P.video.uri, JSON.stringify(P.video))) return bot('⚠ Video ဖိုင် ဖွင့်လို့ မရဘူး — ပြန်ရွေးပါ', [ch('🎬 Video ပြန်ရွေး', 'pick_video', true)]);
  const beats = beatsOf(P, i).filter(b => only ? b.i === from : b.i >= from), miss = beats.filter(b => b.estimated).length;
  if (miss) toast(`🎙 အသံ ${miss} ခု မထုတ်ရသေး — ပုံပဲ ပြမယ် (အချိန် ခန့်မှန်း)`);
  P.pcur = i;
  const lines = beats.map(b => { const v = lineVoice(P, p, b.key); return { i: b.i, letter: b.label, shot: b.kind === 'T' ? '💬' : '', text: b.text, voice: v ? v.path : '', out: b.out, segs: b.segs }; });
  const plan = { start: 0, lines };
  window.__lastPlan = plan;
  if (N) call('playPlan', JSON.stringify(plan)); else fakePlay(plan);
}
/* browser only: a stand-in for the phone's ▶ player */
let fakeT = 0;
function fakePlay(plan) {
  stopFake();
  const d = document.createElement('div'); d.id = 'fake';
  d.innerHTML = '<div class="pic"></div><div class="cap"></div><div class="small dim">tap = ပိတ်</div>';
  d.onclick = () => { stopFake(); window.Recap.onPlan('close', -1); };
  document.body.appendChild(d);
  const pic = d.querySelector('.pic'), cap = d.querySelector('.cap'), steps = [];
  plan.lines.forEach(l => l.segs.forEach((s, j) => steps.push({ l, s, j })));
  let k = 0;
  const next = () => {
    if (k >= steps.length) { stopFake(); window.Recap.onPlan('end', -1); window.Recap.onPlan('close', -1); return; }
    const { l, s, j } = steps[k++];
    if (j === 0) { cap.textContent = l.text; window.Recap.onPlan('line', l.i); }
    const z0 = s.z0 || 1, z1 = s.z1 || (s.zoom ? 1.22 : 1);
    pic.style.transitionDuration = '0s'; pic.style.transform = `scale(${z0})`;
    pic.textContent = `${l.letter} ${l.shot} · ${C.tc(s.src)} · ${s.freeze ? '❄ freeze' : s.speed + '×'} · ${s.out.toFixed(1)}s`;
    if (z1 !== z0) requestAnimationFrame(() => { pic.style.transitionDuration = s.out + 's'; pic.style.transform = `scale(${z1})`; });
    fakeT = setTimeout(next, (window.__fast ? 0.05 : s.out) * 1000);
  };
  next();
}
function stopFake() { clearTimeout(fakeT); const d = $('fake'); if (d) d.remove(); }
window.__fakePlay = fakePlay;      // the PC preview's pretend phone uses it
window.__beats = i => beatsOf(cur(), i);   // tests: the cut of part i

/* 🎙 voice */
let voiceList = [];
function voices() {
  let naraVoices = [];
  if (window.ZippyTTS && typeof ZippyTTS.voices === 'function') {
    try { naraVoices = JSON.parse(ZippyTTS.voices() || '[]').map(v => ({ id: v.id, mm: v.name || v.id, en: v.id, lang: (v.lang || '').slice(0,2), myanmar: !!v.myanmar, female: false, nara: true })); } catch (e) {}
  }
  if (naraVoices.length) return naraVoices;
  if (!voiceList.length) try { voiceList = JSON.parse(call('voices') || '[]'); } catch (e) {}
  if (!voiceList.length) voiceList = [{ id: 'my-MM-NilarNeural', mm: 'နီလာ', en: 'Nilar', female: true, myanmar: true }, { id: 'my-MM-ThihaNeural', mm: 'သီဟ', en: 'Thiha', female: false, myanmar: true }];
  return voiceList;
}
const voiceOf = id => voices().find(v => v.id === id || v.en === id || v.mm === id);
/* 🌐 0.6.0 the voices for this project's language first (Burmese → the Myanmar voices · 中文 → Xiaoxiao …) · the rest under 🌐 */
const langOf = P => C.langSpec(P && P.lang || 'my');
function voicesFor(P) {
  const L = langOf(P), vs = voices().map(v => v.lang ? v : Object.assign({}, v, { lang: v.myanmar ? 'my' : 'multi' }));
  const mine = L.code === 'my' ? vs.filter(v => v.myanmar) : vs.filter(v => v.lang === L.code || (L.code === 'en' && /^en-/.test(v.id) && v.lang === 'multi') || (L.code === 'x' && v.lang === 'multi' && /^en-US/.test(v.id)));
  const m2 = mine.length ? mine : vs.filter(v => v.myanmar);
  return { mine: m2, other: vs.filter(v => !m2.includes(v)) };
}
const voiceChips = () => voicesFor(cur()).mine.filter(Boolean).map(v => ch(`${v.female ? '👩' : '👨'} ${v.mm}`, 'pick_voice:' + v.en, false)).concat([ch('🔊 နားထောင်', 'voice_preview')]);
function askVoice(P) {
  if (!P.video) return bot('🎬 Video အရင်ရွေးပါ', [ch('🎬 Video ရွေး', 'pick_video', true)]);
  const miss = P.parts.map((p, k) => hasBlocks(p) ? 0 : k + 1).filter(Boolean);
  P.stage = 'voice'; save();
  bot(miss.length ? `ℹ Part ${miss.join(', ')} မထည့်ရသေးဘူး — နောက်မှ ထည့်လို့ရ။` : '🎉 ဇာတ်ကြောင်း အကုန်ရပြီ!', null, { type: 'voice' });
  renderHead();
}
function pickVoice(P, a) {
  const v = voiceOf(a) || voiceOf('my-MM-' + a + 'Neural'); if (!v) return;
  P.voice = v.id; S.lastVoice = v.id; save();
  bot(`🗣 ${v.mm} — tone · အမြန် · နောက်ခံ ညှိပြီး ✓ နှိပ်ပါ`, null, { type: 'voice' });
}
function fitRate(P, apply) {
  const t0 = C.totals(P.parts.map(p => p.blocks), 0);
  if (!t0.lines) return bot('📝 ဇာတ်ကြောင်း မထည့်ရသေးဘူး', statusChips(P));
  const done = doneCount(P), total = P.parts.length;
  const want = C.suggestRate(t0.at0, t0.lines, P.target * 60 * (done / Math.max(1, total)));
  if (apply) { P.rate = want; P.stage = P.stage === 'done' ? 'done' : 'ready'; save(); bot(`🎯 အမြန်နှုန်း ${sgn(P.rate)} → Recap ≈ ${C.mmss(tot(P).est)}`, null, { type: 'summary' }); updateLive(); return; }
  const t = tot(P), v = voiceOf(P.voice);
  P.stage = P.stage === 'done' ? 'done' : 'ready'; save();
  if (want === P.rate) { bot(`🗣 ${v ? v.mm : ''} · Recap ≈ ${C.mmss(t.est)} 👍`, null, { type: 'summary' }); return; }
  bot(`🗣 ${v ? v.mm : ''} · အခု Recap ≈ ${C.mmss(t.est)} (ပစ်မှတ် ${P.target}:00)\nအရှည် ကိုက်အောင် အသံအမြန်နှုန်း ညှိမလား?`, [ch(`🎯 ${P.target}' နဲ့ကိုက် (${sgn(want)})`, 'fit_rate', true), ch(`ဒီအတိုင်း (${sgn(P.rate)})`, 'keep_rate')]);
}
let previewing = false, hearing = '', voiceMore = false;
const LANG_SAMPLE = { my: 'မင်္ဂလာပါ။ ဒီဇာတ်ကားရဲ့ ဇာတ်လမ်းအကျဉ်းကို အခု စပြီး ပြောပြပေးပါမယ်။', zh: '大家好，现在我来给大家讲讲这部电影的故事。',
  en: 'Hello everyone. Let me tell you the story of this movie.', th: 'สวัสดีครับ วันนี้จะมาเล่าเรื่องหนังเรื่องนี้ให้ฟังกัน', ko: '안녕하세요. 지금부터 이 영화의 이야기를 들려드릴게요.',
  x: 'Hello everyone. Let me tell you the story of this movie.' };
function voicePreview(P, id) {
  if (window.ZippyTTS && typeof ZippyTTS.previewVoiceTone === 'function') {
    if (previewing || hearing) { ZippyTTS.stopPreview(); const same = hearing === id; previewing = false; hearing = ''; renderEditor(); updateLive(); if (same || !id) return; }
    id = id || P.voice; hearing = id;
    let sample = ''; for (const p of P.parts) if (hasBlocks(p)) { sample = p.blocks[0].text; break; }
    if (!sample) sample = LANG_SAMPLE[langOf(P).code] || LANG_SAMPLE.x;
    try { ZippyTTS.previewVoiceTone(id, P.rate, P.pitch || 0, sample); } catch (e) { toast('Nara TTS ကို စတင်မရပါ'); }
    updateLive(); return;
  }
  if (!N) { toast('🔊 ဖုန်း app ထဲမှာပဲ နားထောင်လို့ရ'); return; }
  if (previewing || hearing) { call('stopPreview'); const same = hearing === id; previewing = false; hearing = ''; renderEditor(); updateLive(); if (same || !id) return; }
  id = id || P.voice; hearing = id;
  let sample = ''; for (const p of P.parts) if (hasBlocks(p)) { sample = p.blocks[0].text; break; }
  if (!sample) sample = LANG_SAMPLE[langOf(P).code] || LANG_SAMPLE.x;
  toast('🔊 ⏳'); updateLive();
  if (typeof N.previewVoiceTone === 'function') call('previewVoiceTone', id, P.rate, P.pitch || 0, sample); else call('previewVoice', id, P.rate, sample);
}

/* 🎬 render */
let buildMeta = null;       // what each plan line is (part · line · snap) → the 🎯 report
function planLines(P, onlyPart) {
  const out = [];
  P.parts.forEach((p, pi) => {
    if (onlyPart != null && pi !== onlyPart) return;
    const bl = (p.blocks || []).map((b, j) => ({ from: b.from, to: b.to, text: (b.text || '').trim(), pi, j })).filter(b => b.text);
    const sn = p.shots && p.shots.length ? C.snapLines(bl, p.shots) : bl.map(b => Object.assign({}, b, { snap: 0 }));
    sn.forEach(b => out.push(b));
  });
  return out.sort((a, b) => a.from - b.from);
}
function render(P, sure, opt) {
  opt = opt || {};
  /* 0.0.11 FIX: a project made with the edit plan ALWAYS renders the way the 🎬 Studio shows it (details cut ·
     clip changes · 🎨 design · captions). Before, 🧪 test or a recap with a part still missing fell back to the old
     0.4 "one piece per line" render — a different video from the preview. */
  if (P.parts.some(q => q.plan && q.plan.length)) {
    if (opt.test) { const k = opt.part != null && !isNaN(+opt.part) ? +opt.part : P.pcur; return renderPlan(P, [k]); }
    const miss = P.parts.map((q, k) => q.plan && q.plan.length ? 0 : k + 1).filter(Boolean);
    if (miss.length && P.parts.length - miss.length === 1) return renderPlan(P, null);          // 0.22.0: one part ready → Part N's video, then the next part goes on
    if (miss.length && !sure) return bot(`📦 Part ${miss.join(', ')} မထည့်ရသေးဘူး — ရှိတဲ့ ${P.parts.length - miss.length} ပိုင်းနဲ့ ထုတ်မလား?`, [ch('➡ ကျန်တာ ထည့်မယ်', 'next_part', true), ch('🎬 ဒီအတိုင်း ထုတ်မယ်', 'render_go')]);
    return renderPlan(P, null);
  }
  if (building()) { if (buildPid !== P.id) bot(`⏳ "${(proj(buildPid) || {}).name}" ထုတ်နေတုန်း — ပြီးမှ ထုတ်ပါ`); else bot('ထုတ်နေတုန်းပါ ⏳', [ch('✕ ရပ်မယ်', 'stop')]); return; }
  if (!P.video) return bot('🎬 Video အရင်ရွေးပါ', [ch('🎬 Video ရွေး', 'pick_video', true)]);
  const test = !!opt.test, only = test ? (opt.part != null ? opt.part : P.pcur) : null;
  if (!P.voiceOk) {                                  // 0.4.1: the voice (and the movie sound under it) is chosen before the first render
    P.pending = { test, part: only }; save(); closeEditor(true);
    bot('🎙 ထုတ်ခါနီး — အသံ ရွေးပါ (တစ်ခါပဲ မေးမယ်)', null, { type: 'voice' });
    return;
  }
  const lines = planLines(P, only);
  if (!lines.length) return bot(test ? `📝 Part ${only + 1} မှာ ဇာတ်ကြောင်း မရှိသေးဘူး` : '📝 ဇာတ်ကြောင်း မရှိသေးဘူး', statusChips(P));
  if (!sure && !test) {
    const miss = P.parts.map((p, k) => hasBlocks(p) ? 0 : k + 1).filter(Boolean), t = tot(P);
    if (miss.length) return bot(`📦 Part ${miss.join(', ')} မထည့်ရသေးဘူး — ဒီအတိုင်း ထုတ်မလား?`, [ch('🎬 ဒီအတိုင်း ထုတ်မယ်', 'render_go', true), ch('➡ ကျန်တာ ထည့်မယ်', 'next_part')]);
    if (t.est < 540 || t.est > 960) return bot(`⏱ Recap ≈ ${C.mmss(t.est)} ဖြစ်မယ် (ပစ်မှတ် ${P.target}:00)`, [ch(`🎯 ကိုက်အောင်ညှိ`, 'fit_rate', true), ch('🎬 ဒီအတိုင်း ထုတ်', 'render_go')]);
  }
  if (N && P.video.uri && !call('useVideo', P.video.uri, JSON.stringify(P.video))) return bot('⚠ Video ဖိုင် ဖွင့်လို့ မရဘူး — ပြန်ရွေးပါ', [ch('🎬 Video ပြန်ရွေး', 'pick_video', true)]);
  if (!opt.speed) return speedPick(P, m => render(P, true, Object.assign({}, opt, { speed: m })), test ? `Part ${only + 1}` : 'Recap');
  const Z = speedSize(P, opt.speed);
  saveNow();
  const plan = { lines: lines.map(l => ({ from: l.from, to: l.to, text: l.text })), voice: P.voice, rate: P.rate, pitch: P.pitch || 0, bg: P.bg,
    short: test ? Math.min(Z.short || 720, 480) || 480 : Z.short, fps: Z.fps, speed: opt.speed, codec: P.codec, test };
  buildMeta = { test, part: only, lines: lines.map(l => ({ pi: l.pi, j: l.j, snap: l.snap || 0, t: l.text.slice(0, 24) })) };
  S.buildMeta = buildMeta;
  P.out = null; buildPid = P.id; S.buildPid = P.id; buildPct = 0; buildText = ''; stopSure = 0; save();
  closeEditor(true);
  if (test) bot(`🧪 Part ${only + 1} · 480p`, null, null, P);
  bot('', null, { type: 'render' }, P);
  if (N) call('build', JSON.stringify(plan)); else mockBuild(plan);
}
function stopBuild() {
  if (!building()) return;
  if (!stopSure) { stopSure = setTimeout(() => { stopSure = 0; updateLive(); }, 3000); updateLive(); return; }
  if (stopSure < 0) return;
  clearTimeout(stopSure); stopSure = -1; updateLive();
  if (N) call('cancelBuild'); else mockStop = true;
}

/* ───────── ⚙ 0.10.0 the phone's strength → the render: 🟢 1080p 30 fps · 🟡 720p 30 fps · 🔴 480p 24 fps
   spec (RAM · CPU · GHz · the phone's encoder) at once · ⚡ the speed test (720p frames a second) wins when it ran
   a size picked by hand in ✏️ Editor › 📐 stays that project's size (🤖 Auto gives it back to the phone) ───────── */
const TIER = { high: { label: '🟢 High', short: 1080, fps: 30, note: 'ကောင်းမွန် · 1080p' }, medium: { label: '🟡 Medium', short: 720, fps: 30, note: 'သင့်တင့် · 720p' }, low: { label: '🔴 Low', short: 480, fps: 24, note: 'ပေါ့ပေါ့ · 480p · 24fps' } };
const benchTier = fps => fps >= 180 ? 'high' : fps >= 80 ? 'medium' : 'low';
function devState() { S.dev = S.dev || { auto: true, manual: 'medium' }; return S.dev; }
function devTier() {
  const d = devState();
  if (!d.auto && TIER[d.manual]) return d.manual;
  if (d.bench && d.bench.ok) return benchTier(+d.bench.fps || 0);
  return d.info && TIER[d.info.tier] ? d.info.tier : 'medium';
}
function devRead() { const d = devState(); try { const j = JSON.parse(call('deviceInfo') || 'null'); if (j && j.tier) { d.info = j; save(); } } catch (e) {} return d.info; }
/** the render size for this project: picked by hand, else the phone's tier (never bigger than the movie) */
function effShort(P) {
  if (P.shortSet) return P.short;
  let s = TIER[devTier()].short; const v = P.video, src = v ? Math.min(+v.w || 0, +v.h || 0) : 0;
  if (src && s > src + 8) s = src >= 712 ? 720 : src >= 472 ? 480 : 0;
  return s;
}
const effFps = P => TIER[devTier()].fps;
/* ⚡ 0.22.0 render speed — asked before every render (one tap) · the phone's strength picks the ✓ one
   ⚡ fast: one size down · 24 fps · lighter drawing (no 2× zoom · smaller blur) · fewer bits   ⚖ normal: as the phone's tier
   💎 best: one size up (never above the movie) · 30 fps · more bits */
const SPEEDS = { fast: { ic: '⚡', mm: 'မြန်', note: '~၂ ဆ မြန် · နည်းနည်း မကြည်' }, normal: { ic: '⚖', mm: 'ပုံမှန်', note: 'ဖုန်းအဆင့်အတိုင်း' }, best: { ic: '💎', mm: 'အကြည်ဆုံး', note: 'ပိုကြည် · ပိုကြာ' } };
const SHORTS = [360, 480, 540, 720, 1080];
const speedRec = () => ({ low: 'fast', medium: 'normal', high: 'best' }[devTier()] || 'normal');
function speedSize(P, m) {
  const s0 = effShort(P), f0 = effFps(P); if (!m || m === 'normal') return { short: s0, fps: f0 };
  const base = s0 || 720, i = Math.max(0, SHORTS.findIndex(x => x >= base));
  if (m === 'fast') return { short: SHORTS[Math.max(1, i - 1)], fps: 24 };
  const v = P && P.video, src = v ? Math.min(+v.w || 0, +v.h || 0) : 0; let s = SHORTS[Math.min(SHORTS.length - 1, i + 1)];
  if (src && s > src + 8) s = s0;
  return { short: s, fps: 30 };
}
/** ⚡ ⚖ 💎 — a sheet before the render (or the kept choice) → go(mode) */
function speedPick(P, go, what) {
  const rec = speedRec();
  if (window.__speedAuto) return go(window.__speedAuto);
  if (S.speedAsk === false) return go(S.speed || rec);
  const opt = m => { const z = speedSize(P, m), X = SPEEDS[m];
    return `<button type="button" class="spdO${m === rec ? ' rec' : ''}" data-spd="${m}"><i>${X.ic}</i><span><b>${X.mm}${m === rec ? ' <em>📱 ဒီဖုန်းအတွက် ✓</em>' : ''}</b><small>${z.short ? z.short + 'p' : 'မူရင်း size'} · ${z.fps} fps · ${X.note}</small></span></button>`; };
  sheet(`🎬 ${what || 'Video ထုတ်မယ်'} — အမြန် ရွေးပါ`, `<div class="small mute">📱 ${esc(TIER[devTier()].label)} ဖုန်း · 🎨 Design / Fair use / overlay ပါရင် ပိုကြာ</div>
    <div class="spdL">${['fast', 'normal', 'best'].map(opt).join('')}</div>
    <label class="spdK"><input type="checkbox" id="spdKeep"> နောက်ဆို ဒီအတိုင်း (မမေးနဲ့) · ⚙ Settings မှာ ပြန်ပြောင်းလို့ရ</label>`, [{ label: 'ပိတ်' }]);
  $('shBody').onclick = e => { const b = e.target.closest('[data-spd]'); if (!b) return; const m = b.dataset.spd;
    if ($('spdKeep') && $('spdKeep').checked) S.speedAsk = false; S.speed = m; save(); closeSheet(); go(m); };
}
window.__zcTier = { effShort: () => effShort(cur()), effFps: () => effFps(cur()), tier: () => devTier(), set: o => { Object.assign(cur(), o); save(); }, video: v => { cur().video = Object.assign({}, cur().video, v); } };   // tools/ui_check.py
let benchRun = false;
function setSheet() {
  const d = devState(), i = d.info || devRead() || null, t = devTier(), T = TIER[t], b = d.bench;
  const spec = i ? `<div class="setDev"><b>📱 ${esc(i.model || '')}</b><small>${esc(i.soc || '')}</small>
      <div class="setFacts"><span>🧠 RAM ${i.ramGb} GB</span><span>⚙ CPU ${i.cores} core${i.ghz ? ' · ' + i.ghz + ' GHz' : ''}</span><span>${i.hw ? (i.hw1080 ? '⚡ ဖုန်း encoder 1080p ✓' : '⚡ ဖုန်း encoder (720p)') : '🐢 ဖုန်း encoder မရှိ'}</span><span>🤖 Android ${i.sdk}</span><span>📊 ${i.score} / 8 မှတ်</span></div></div>`
    : '<div class="small dim">📱 ဖုန်းထဲမှာပဲ စစ်လို့ရပါတယ်</div>';
  sheet('⚙ Settings', `<div class="lbl">📱 ဖုန်း စွမ်းဆောင်ရည်</div>${spec}
    <div class="setTier ${t}"><b>${T.label}</b><span>${esc(T.note)} ${d.auto ? (b && b.ok ? '· ⚡ စမ်းသပ်မှုအရ' : '· spec အရ') : '· ကိုယ်တိုင်ရွေး'}</span></div>
    <div class="small mute">🎬 ထုတ်ရင်: 📐 ${T.short}p · 🎞 ${T.fps} fps · 🚀 ${{ auto: '🤖 Auto', hw: '⚡ ဖုန်း', sw: '🐢 Soft' }[S.lastCodec || 'auto']} — ✏️ Editor › 📐 မှာ project တစ်ခုချင်း ပြောင်းလို့ရ</div>
    <button class="btn wide" id="setBench"${benchRun ? ' disabled' : ''}>${benchRun ? '⏳ စမ်းနေတယ်…' : '⚡ အမြန်နှုန်း စမ်းသပ်မယ် (၅–၁၀ စက္ကန့်)'}</button>
    ${b && b.ok ? `<div class="small dim">⚡ 720p ကို တစ်စက္ကန့် ${b.fps} frame (${b.x}× · ${b.codec === 'hw' ? 'ဖုန်း encoder' : 'software'})</div>` : b && b.busy ? '<div class="small warn">🎬 ထုတ်နေတုန်း — ပြီးမှ စမ်းပါ</div>' : ''}
    <div class="lbl" style="margin-top:12px">🤖 အလိုအလျောက် ချိန်ညှိ</div>
    <div class="seg" id="setAuto"><button class="sg${d.auto ? ' on' : ''}" data-v="1">🤖 ဖုန်းအလိုက်</button><button class="sg${d.auto ? '' : ' on'}" data-v="0">✋ ကိုယ်တိုင်</button></div>
    ${d.auto ? '' : `<div class="seg" id="setMan" style="margin-top:8px">${Object.keys(TIER).map(k => `<button class="sg${d.manual === k ? ' on' : ''}" data-v="${k}">${TIER[k].label}</button>`).join('')}</div>`}
    <div class="lbl" style="margin-top:12px">🎬 Render အမြန်</div>
    <div class="seg" id="setSpd">${[['ask', '❓ အမြဲမေး'], ['fast', '⚡ မြန်'], ['normal', '⚖ ပုံမှန်'], ['best', '💎 ကြည်']].map(([k, l]) => `<button class="sg${(S.speedAsk === false ? S.speed || speedRec() : 'ask') === k ? ' on' : ''}" data-v="${k}">${l}</button>`).join('')}</div>`, [{ label: 'ပိတ်' }]);
  $('setSpd').onclick = e => { const q = e.target.closest('.sg'); if (!q) return; if (q.dataset.v === 'ask') S.speedAsk = true; else { S.speedAsk = false; S.speed = q.dataset.v; } save(); setSheet(); };
  $('setBench').onclick = () => { if (benchRun) return; benchRun = true; setSheet(); if (N) call('deviceBench'); else setTimeout(() => window.Recap.onBench({ ok: true, fps: 132.5, x: 4.4, codec: 'hw', sec: 0.91 }), 300); };
  $('setAuto').onclick = e => { const q = e.target.closest('.sg'); if (!q) return; d.auto = q.dataset.v === '1'; save(); setSheet(); updateLive(); };
  if ($('setMan')) $('setMan').onclick = e => { const q = e.target.closest('.sg'); if (!q) return; d.manual = q.dataset.v; save(); setSheet(); updateLive(); };
}

/* ───────── ▶ 0.7.0 YouTube → this project's movie (yt-dlp on the phone · YtDl.kt) ─────────
   "youtube" → 🔄 engine ready / updated (not again within 6 h) → "send the link" + 📺 quality chips
   a link → ring % (🎞 picture → 🔊 sound → 🔗 joined → 💾 Movies/Zippy_Cut_Pro) → the project's video → ✂ trim as usual */
const YT_H = [360, 480, 720, 1080];
const YT = { job: null, eng: null };
const ytH = () => S.ytH || 720;
const YT_WORD = /^(?:you\s*tube|yt|ယူကျု(?:း|ပ်)?|ယူကျူး?)(?:\s*(update|အပ်ဒိတ်|engine))?$/i;
const YT_STAGE = { init: '⚙ Engine ပြင်ဆင်နေတယ် (ပထမဆုံးအကြိမ် ခဏကြာမယ်)', video: '🎞 ရုပ်ပုံ ဒေါင်းနေတယ်', audio: '🔊 အသံ ဒေါင်းနေတယ်', join: '🔗 ပုံနဲ့ အသံ ပေါင်းနေတယ်', save: '💾 Movies/Zippy_Cut_Pro ထဲ သိမ်းနေတယ်' };
function ytUrlOf(t) {
  for (let u of String(t || '').match(/https?:\/\/\S+/g) || []) {
    u = u.replace(/[.,)"'»]+$/, '');
    try { const h = new URL(u).hostname.toLowerCase(); if (h === 'youtu.be' || h === 'youtube.com' || h.endsWith('.youtube.com')) return u.replace(/^http:/, 'https:'); } catch (e) {}
  }
  return null;
}
const ytChips = () => YT_H.map(h => ch((h === ytH() ? '✓ ' : '') + h + 'p', 'yt_h:' + h, h === ytH()));
function ytKeep(o) { S.ytJobs = S.ytJobs || {}; S.ytJobs[o.id] = o; const ks = Object.keys(S.ytJobs); if (ks.length > 30) ks.sort().slice(0, ks.length - 30).forEach(k => delete S.ytJobs[k]); save(); }
function ytEngine(P, force) {
  if (YT.eng && YT.eng.state === 'run') return;
  if (YT.job && YT.job.state === 'run') return bot('⏳ YouTube ဒေါင်းနေတုန်း — engine ကို ပြီးမှ စစ်မယ်', [ch('✕ ရပ်မယ်', 'yt_cancel')], null, P);
  YT.eng = { id: Date.now(), pid: P.id, state: 'run', stage: 'init', force: !!force };
  bot('', null, { type: 'yteng', i: YT.eng.id }, P);
  if (N) call('ytEngine', true, !!force); else setTimeout(() => window.Recap.onYtEngine({ ok: true, status: 'fresh', version: 'preview' }), 600);
}
function ytGo(P, url) {
  if (YT.job && YT.job.state === 'run') return bot('⏳ YouTube တစ်ခု ဒေါင်းနေတုန်း — ပြီးမှ နောက်တစ်ခု ပို့ပါ', [ch('✕ ရပ်မယ်', 'yt_cancel')], null, P);
  if (YT.eng && YT.eng.state === 'run') return bot('⏳ Engine စစ်နေတုန်း — ခဏနေ link ပြန်ပို့ပါ', null, null, P);
  if (building()) return bot('🎬 Recap ထုတ်နေတုန်း — ပြီးမှ YouTube ဒေါင်းပါ', null, null, P);
  if (!N) return bot('📱 ဖုန်း app ထဲမှာပဲ YouTube ဒေါင်းလို့ရတယ်', null, null, P);
  YT.job = { id: Date.now(), pid: P.id, url, h: ytH(), pct: 0, stage: 'init', text: '', t0: Date.now(), state: 'run' };
  bot('', null, { type: 'yt', i: YT.job.id }, P);
  if (!call('ytDownload', url, ytH())) { window.Recap.onYtDone({ ok: false, error: 'busy' }); return; }
  ytClock();
}
function ytCancel() { if (YT.job && YT.job.state === 'run') { YT.job.stopping = true; updateLive(); call('ytCancel'); } }
function ytErr(e) {
  e = String(e || '');
  if (e === 'cancelled') return '✕ ရပ်လိုက်တယ်';
  if (e === 'busy') return '⏳ တခြားအလုပ် (ထုတ်နေတာ / ဒေါင်းနေတာ) ပြီးမှ link ပြန်ပို့ပါ';
  if (e === 'read') return '⚠ ဒေါင်းပြီးပေမဲ့ video ဖတ်လို့ မရဘူး — တခြား quality နဲ့ ပြန်စမ်းပါ';
  if (/sign in|confirm you|not a bot/i.test(e)) return '🤖 YouTube က "bot လား" စစ်နေတယ် — ခဏနေ ပြန်ကြိုးစားပါ · မရရင် 🔄 Engine update';
  if (/private|members|premium|age/i.test(e)) return '🔒 Private / Member / အသက်ကန့်သတ် video — ဒေါင်းလို့ မရဘူး';
  if (/requested format|format is not available|no video formats/i.test(e)) return '📺 ဒီ quality မရှိဘူး — 360p / 480p နဲ့ စမ်းပါ';
  if (/403|forbidden/i.test(e)) return '⛔ YouTube က ပိတ်လိုက်တယ် (403) — 🔄 Engine update လုပ်ပြီး ပြန်စမ်းပါ';
  if (/unavailable|not available|removed|copyright/i.test(e)) return '🚫 Video မရှိတော့ (ဖျက်ထား / ဒီနိုင်ငံမှာ မရ)';
  if (/unable to download|network|timed? ?out|resolve|connection|reset|ssl/i.test(e)) return '📡 Internet ပြတ်သွားတယ် — ပြန်ဒေါင်းပါ';
  if (/no space|enospc/i.test(e)) return '💾 ဖုန်းထဲ နေရာ မလောက်ဘူး';
  return '⚠ ဒေါင်းမရ: ' + e.slice(0, 140);
}
function ytNet(t) { const m = /of\s+~?\s*([\d.]+\s*\w+)/.exec(t || ''), sp = /at\s+([\d.]+\s*\w+\/s)/.exec(t || ''); return [m ? '📦 ' + m[1] : '', sp ? '⚡ ' + sp[1] : ''].filter(Boolean).join(' · '); }
function ytTimes(j) { const el = (Date.now() - j.t0) / 1000, eta = j.pct >= 3 && j.pct < 100 ? el / j.pct * (100 - j.pct) : NaN; return `⏱ ${C.mmss(el)}${isNaN(eta) ? '' : ` · ≈ ${C.mmss(eta)} ကျန်`}`; }
let ytTick = 0;
function ytClock() {
  clearInterval(ytTick);
  ytTick = setInterval(() => {
    const j = YT.job; if (!j || j.state !== 'run') { clearInterval(ytTick); return; }
    document.querySelectorAll(`#chat [data-yt="${j.id}"] .ytT`).forEach(el => { el.textContent = ytTimes(j); });
  }, 1000);
}
function ytCard(id) {
  const j = YT.job && YT.job.id === id ? YT.job : (S.ytJobs || {})[id];
  if (!j) return '<div class="card dim small">▶ YouTube — app ပိတ်သွားလို့ ရပ်သွားတယ် · link ပြန်ပို့ပါ</div>';
  const host = (() => { try { const u = new URL(j.url); return u.hostname.replace(/^www\./, '') + u.pathname.slice(0, 24); } catch (e) { return ''; } })();
  if (j.state === 'run') {
    const net = ytNet(j.text);
    return `<div class="card gold" data-yt="${j.id}"><div class="ringw"><div class="ring">${ringSvg(j.pct / 100)}<div class="c"><b class="rbig">${Math.floor(j.pct)}%</b></div></div>
      <div class="rtxt"><b>▶ YouTube ဒေါင်းနေတယ်</b><span class="rsmall">${esc(YT_STAGE[j.stage] || '…')}</span>${net ? `<span class="dim">${esc(net)}</span>` : ''}<span class="dim ytT">${ytTimes(j)}</span></div></div>
      <div class="small dim ytU">🔗 ${esc(host)} · 📺 ≤ ${j.h}p · 📱 screen ပိတ်လည်း ဆက်ဒေါင်းမယ်</div>
      <button class="btn wide" data-do="yt_cancel">${j.stopping ? 'ရပ်နေတယ်…' : '✕ ရပ်မယ်'}</button></div>`;
  }
  if (j.state === 'ok') return `<div class="card gold"><div class="ringw"><div class="ring">${ringSvg(1)}<div class="c"><b>✓</b></div></div>
      <div class="rtxt"><b>✓ YouTube ဒေါင်းပြီး</b><span>${esc(j.name || '')}</span><span class="dim">📁 Movies/Zippy_Cut_Pro · ⏱ ${C.mmss(j.sec || 0)}</span></div></div></div>`;
  return `<div class="card"><b>${j.state === 'stop' ? '✕ YouTube ဒေါင်းတာ ရပ်လိုက်တယ်' : '⚠ YouTube ဒေါင်းမရ'}</b>${j.state === 'stop' ? '' : `<span class="small">${esc(ytErr(j.err))}</span>`}<span class="small dim ytU">🔗 ${esc(host)}</span></div>`;
}
const YT_ENG = { ready: '✓ Engine အဆင်သင့်', fresh: '✓ Engine အဆင်သင့် — မကြာခင်က စစ်ပြီးသားမို့ update မလိုပါ', latest: '✓ Engine နောက်ဆုံး version ဖြစ်နေပြီ — update မလိုပါ',
  done: '✓ Engine update ပြီးပါပြီ', offline: '⚠ Update စစ်လို့ မရ (internet?) — ရှိပြီးသား engine နဲ့ ဆက်သုံးလို့ရ', busy: '⏳ ဒေါင်းနေတုန်း — ပြီးမှ စစ်မယ်' };
function ytEngCard(id) {
  const e = YT.eng && YT.eng.id === id ? YT.eng : (S.ytJobs || {})[id];
  if (!e) return '<div class="card dim small">🔄 YouTube engine</div>';
  if (e.state === 'run') return `<div class="card cut"><b>🔄 YouTube engine ${e.stage === 'update' ? 'update လုပ်နေတယ်' : 'စစ်နေတယ်'}…</b><div class="bar2 wait"><i></i></div><span class="small dim">${e.stage === 'update' ? '⬇ yt-dlp version အသစ် ယူနေတယ် (internet လိုတယ်)' : '⚙ ပထမဆုံးအကြိမ်ဆို ခဏကြာမယ်'}</span></div>`;
  if (e.state === 'ok') return `<div class="card"><b>${esc(YT_ENG[e.status] || YT_ENG.ready)}</b>${e.version ? `<span class="small dim">yt-dlp ${esc(e.version)}</span>` : ''}</div>`;
  return `<div class="card"><b>⚠ YouTube engine စလို့ မရ</b><span class="small">${esc(String(e.err || '').slice(0, 160))}</span></div>`;
}

/* ───────── typed messages ───────── */
let missCount = 0, lastFb = '';
function onSend(raw) {
  const text = String(raw || '').trim(); if (!text) return;
  const P = cur();
  if (renaming) { renaming = false; me(text); P.name = text.slice(0, 40); save(); renderHead(); bot(`✏️ နာမည် → "${P.name}"`); return; }
  // ▶ 0.7.0 a YouTube link → downloaded into this project · "youtube" → the engine is readied / updated first
  const yurl = ytUrlOf(text);
  if (yurl) { me(text); ytGo(P, yurl); return; }
  const st = step(P), low = C.normDigits(text).toLowerCase().trim();
  const yw = YT_WORD.exec(low);
  if (yw) { me(text); ytEngine(P, !!yw[1]); return; }
  // an AI answer pasted straight into the chat
  if (P.video && P.parts.length && looksReply(text)) { applyReply(P, P.pcur, text, true); return; }
  // numbers while choosing lengths
  let m = /^(\d{1,2})\s*(?:'|’|မိနစ်|min|minutes?)?\s*(?:စီ)?$/.exec(low);
  if (m && st === 'video') { me(text); if (P.ask === 'partMin') splitParts(P); else setTarget(+m[1]); return; }
  m = /^(?:part|ပိုင်း|အပိုင်း)\s*(\d{1,2})$/.exec(low) || /^(\d{1,2})\s*(?:ပိုင်း|ပိုင်းမြောက်)$/.exec(low);
  if (m && P.video) { me(text); act('goto_part', +m[1] - 1); return; }
  me(text);
  const r = zcMatch(text, st);
  if (r.win) {
    missCount = 0;
    const it = r.win.it, reps = (it.reply || []).filter(Boolean);
    if (reps.length) bot(fill(reps[Math.floor(Math.random() * reps.length)], P), (it.chips || []).filter(c => c && c.label).map(c => c.do ? ch(c.label, c.do, false) : chSay(c.label, c.say || c.label)));
    if (it.do && !(it.chips && it.chips.length && reps.length)) act(it.do);
    return;
  }
  unknown(text);
  if (r.sug.length) { bot('🤔 ဆိုလိုတာ ဒါလား?', r.sug.map(s => chSay((s.it.say || [])[0], (s.it.say || [])[0]))); return; }
  missCount++;
  const fb = ZI.find(x => x.id === (missCount >= 3 ? '_fallback_many' : '_fallback')) || ZI.find(x => x.id === '_fallback');
  let reps = (fb && fb.reply || []).filter(Boolean); if (!reps.length) reps = ['ဆောရီးနော် 🙏 Zippy နားမလည်လိုက်ဘူး… {stepText}'];
  const pool = reps.length > 1 ? reps.filter(x => x !== lastFb) : reps, rep = pool[Math.floor(Math.random() * pool.length)]; lastFb = rep;
  if (missCount >= 3) missCount = 0;
  bot(fill(rep, P), (fb && fb.chips && fb.chips.length ? fb.chips.map(c => c.do ? ch(c.label, c.do) : chSay(c.label, c.say || c.label)) : statusChips(P)));
}

/* ───────── input wiring ───────── */
const msgIn = $('msgIn');
function grow() { msgIn.style.height = 'auto'; msgIn.style.height = Math.min(120, msgIn.scrollHeight) + 'px'; }
msgIn.addEventListener('input', grow);
$('sendBtn').onclick = () => { const t = msgIn.value; msgIn.value = ''; grow(); onSend(t); };
msgIn.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && window.innerWidth > 700 && !msgIn.value.includes('\n')) { e.preventDefault(); $('sendBtn').click(); } });
$('plusBtn').onclick = e => { e.stopPropagation(); $('plus').hidden = !$('plus').hidden; };
$('plus').onclick = e => { const b = e.target.closest('[data-do]'); if (!b) return; $('plus').hidden = true; act(b.dataset.do); };
document.addEventListener('click', e => { if (!$('plus').hidden && !e.target.closest('#plus')) $('plus').hidden = true; });
$('chat').addEventListener('click', e => {
  const c = e.target.closest('.chip');
  if (c) {
    const P = cur(), m = P.msgs.find(x => String(x.id) === c.dataset.m), cp = m && m.chips && m.chips[+c.dataset.k];
    if (!cp) return;
    if (cp.say) { onSend(cp.say); return; }
    me(cp.l); act(cp.do); return;
  }
  const b = e.target.closest('[data-do]');
  if (b && !b.disabled) act(b.dataset.do, b.dataset.i);
});
$('menuBtn').onclick = () => openDrawer();
$('ttlBtn').onclick = () => renameSheet();
$('editBtn').onclick = () => { if ($('editor').hidden) openEditor(''); else closeEditor(); };

/* ───────── sheet ───────── */
let sheetClose = null;
function sheet(title, bodyHtml, buttons, onClose) {
  $('shTitle').textContent = title; $('shBody').innerHTML = bodyHtml; $('shFoot').innerHTML = '';
  (buttons || []).forEach(b => { const el = document.createElement('button'); el.className = 'btn' + (b.gold ? ' gold' : ''); el.textContent = b.label; el.onclick = () => { if (b.keep !== true) closeSheet(); b.fn && b.fn(); }; $('shFoot').appendChild(el); });
  $('shFoot').hidden = !(buttons && buttons.length);
  sheetClose = onClose || null; $('ov').classList.add('open');
}
function closeSheet() { if (!$('ov').classList.contains('open')) return; $('ov').classList.remove('open'); const f = sheetClose; sheetClose = null; f && f(); }
$('shClose').onclick = closeSheet;
$('ov').addEventListener('click', e => { if (e.target === $('ov')) closeSheet(); });
/* ───────── 🌐 0.6.0 the language the recap is told in — 5 quick chips or type any language ───────── */
const LANG_CHIPS = ['my', 'zh', 'en', 'th', 'ko'];
function langSheet() {
  const P = cur(), L = langOf(P), custom = L.code === 'x' ? P.lang : '';
  sheet('🌐 ဘယ်ဘာသာနဲ့ ပြောမလဲ', `<div class="small mute" style="margin-bottom:10px">ဇာတ်ကားက ဘာသာ ဘာပဲဖြစ်ဖြစ် ရ — AI က ဒီဘာသာနဲ့ recap ရေးပြီး ဒီဘာသာ အသံနဲ့ ထုတ်မယ်</div>
    <div class="lgChips">${LANG_CHIPS.map(k => `<button class="btn${L.code === k ? ' gold' : ''}" data-lg="${k}">${C.ZLANGS[k].label}</button>`).join('')}</div>
    <label class="small mute" for="lgFree" style="display:block;margin:12px 0 6px">✏ ကိုယ်တိုင်ရေး (ဥပမာ Japanese · Hindi · Vietnamese · ဂျပန်)</label>
    <input id="lgFree" maxlength="30" value="${esc(custom)}" placeholder="ဘာသာ နာမည်">`,
    [{ label: 'ပိတ်' }, { label: '✓ ဒီဘာသာ', gold: true, fn: () => { const v = $('lgFree').value.trim(); if (v) setLang(P, v); } }]);
  $('shBody').querySelectorAll('[data-lg]').forEach(b => { b.onclick = () => { closeSheet(); setLang(P, b.dataset.lg); }; });
}
function setLang(P, v) {
  const before = langOf(P).code, L = C.langSpec(v);
  P.lang = L.code === 'x' ? L.name : L.code; S.lastLang = P.lang;
  if (L.code !== before || L.code === 'x') { const vf = voicesFor(P); if (!vf.mine.some(x => x.id === P.voice)) P.voice = (vf.mine[0] || { id: L.tts }).id; }
  save(); renderHead();
  const had = (P.parts || []).some(p => p.reply || hasBlocks(p));
  bot(`🌐 ${L.label} — AI က ${L.custom ? L.name : L.label.replace(/^\S+\s/, '')} နဲ့ ရေးမယ် · 🗣 ${(voiceOf(P.voice) || {}).mm || P.voice}` + (had ? '\nℹ ရပြီးသား AI အဖြေတွေ မပြောင်း — နောက်ကူးမယ့် prompt ကစ ဒီဘာသာ' : ''), null, null, P);
}
function renameSheet() {
  const P = cur();
  sheet('✏️ Project နာမည်', `<input id="rnIn" maxlength="40" value="${esc(P.name)}">`, [{ label: 'ပိတ်' }, { label: '✓ သိမ်း', gold: true, fn: () => { const v = $('rnIn').value.trim(); if (v) { P.name = v.slice(0, 40); save(); renderHead(); toast('✏️ ' + P.name); } } }]);
}
function deleteProject(P) {
  if (buildPid === P.id || (aiJob && aiJob.pid === P.id)) { toast('အလုပ်လုပ်နေတုန်း မဖျက်ပါ'); return; }
  sheet('🗑 Project ဖျက်မလား?', `<div class="msgt">"${esc(P.name)}" — ဇာတ်ကြောင်းတွေ · ✂ AI ဖိုင်တွေ ပျက်မယ်။\nGallery ထဲ သိမ်းထားတဲ့ recap နဲ့ မူရင်း video မပျက်ဘူး။</div>`, [{ label: 'မဖျက်တော့ဘူး' }, { label: '🗑 ဖျက်မယ်', gold: true, fn: () => {
    const key = P.video && P.video.key;
    S.projects = S.projects.filter(x => x !== P);
    if (key && !S.projects.some(x => x.video && x.video.key === key)) call('clearAi', key);
    if (!S.projects.length) S.projects.push(makeProject());
    saveNow(); closeDrawer(); openProject(S.projects[0].id); toast('🗑 ဖျက်ပြီး');
  } }]);
}
function cleanSheet() {
  if (!N) { toast('ဖုန်း app ထဲမှာပဲ ရပါတယ်'); return; }
  let c = {}; try { c = JSON.parse(call('cacheInfo') || '{}'); } catch (e) {}
  sheet('🧹 App ထဲက ယာယီဖိုင်', `<div class="msgt">🎬 Recap အပိုင်းငယ်: <b>${mbs(c.pieces || 0)}</b>\n✂ AI ဖိုင် (project အားလုံး): <b>${mbs(c.ai || 0)}</b>\n🎙 အသံဖိုင်: <b>${mbs(c.voice || 0)}</b>\n🎞 ထုတ်ပြီး recap: <b>${mbs(c.out || 0)}</b> (မဖျက်)\n\nမူရင်း video · Download ထဲက ဖိုင် · ဇာတ်ကြောင်းစာ မထိပါ။</div>`,
    [{ label: 'ပိတ်' }, { label: '🧹 ရှင်းမယ်', gold: true, fn: () => {
      if (building() || aiJob) { toast('အလုပ်လုပ်နေတုန်း မရှင်းပါ'); return; }
      call('clearCache', 'all'); S.projects.forEach(P => P.parts.forEach(p => { p.ai = null; p.saved = false; })); save(); updateLive(); toast('🧹 ရှင်းပြီး');
    } }]);
}

/* ───────── ☰ projects ───────── */
const STAGE_MM = { idle: '🎬 video မရွေးရသေး', video: '🎯 အရှည်ရွေး', part: '🤖 ဇာတ်ကြောင်း', voice: '🎙 အသံ', ready: '✓ ထုတ်ဖို့ အဆင်သင့်', render: '🎬 ထုတ်နေ', done: '🎉 ပြီး' };
function openDrawer() {
  const list = S.projects.slice().sort((a, b) => (b.upd || 0) - (a.upd || 0));
  const v = call('appVersion');
  $('drawerRoot').innerHTML = `<div class="shade" id="dShade"></div><nav class="drawer" aria-label="Projects">
    <div class="dh"><img class="logo" src="logo.webp" alt=""><div><b class="gtxt">Zippy_Cut_Pro</b><small>${v ? 'v' + esc(v) + ' · ' : ''}${S.projects.length} project</small></div></div>
    ${licLine()}
    ${boxCards()}
    <div style="padding:0 12px 6px"><button class="btn gold wide" data-pj="new">＋ Project အသစ်</button></div>
    <div class="plist">${list.map(P => {
      const ps = parts(P), st = step(P);
      return `<div class="pj${P.id === S.cur ? ' on' : ''}" data-pj="${P.id}" role="button" tabindex="0"><div class="t"><b>${esc(P.name)}</b><small>${aiJob && aiJob.pid === P.id ? `✂ Part ${aiJob.i + 1} ${aiJob.pct || 0}% · ` : ''}${STAGE_MM[st] || ''}${st === 'render' ? ' ' + Math.floor(buildPct) + '%' : ''}${ps.length ? ` · 📦 ${doneCount(P)}/${ps.length}` : ''}${P.video ? ' · ' + C.mmss(P.video.dur) : ''}</small></div><button class="x" data-del="${P.id}" aria-label="Delete">🗑</button></div>`;
    }).join('')}</div>
    <div class="dfoot"><button class="btn sm" id="galBtn">🖼 Gallery</button><button class="btn sm" id="ppBtn">🎞 Parts</button><button class="icon" id="setBtn" aria-label="Settings">⚙</button><button class="icon" id="cleanBtn" aria-label="Storage">🧹</button></div></nav>`;
  $('dShade').onclick = closeDrawer;
  $('drawerRoot').querySelector('.drawer').onclick = e => {
    const del = e.target.closest('[data-del]'); if (del) { e.stopPropagation(); const P = proj(del.dataset.del); if (P) deleteProject(P); return; }
    const pj = e.target.closest('[data-pj]'); if (!pj) return;
    closeDrawer();
    if (pj.dataset.pj === 'new') newProject(); else if (pj.dataset.pj !== S.cur) openProject(pj.dataset.pj);
  };
  $('cleanBtn').onclick = () => { closeDrawer(); cleanSheet(); };
  $('setBtn').onclick = () => { closeDrawer(); setSheet(); };
  $('galBtn').onclick = () => galOpen();
  $('ppBtn').onclick = () => ppOpen();
  const lo = $('lgOut'); if (lo) lo.onclick = () => { closeDrawer(); logoutAsk(); };
  const rn = $('lgRenew'); if (rn) rn.onclick = () => { closeDrawer(); buyOpen(); };
  $('vbCard').onclick = () => VB.open(); $('poCard').onclick = () => poOpen(); $('dlCard').onclick = () => dlOpen();
  { const vc = $('veCard'); if (vc) vc.onclick = () => { if (window.VE) window.VE.open(); }; }       // 🎞 0.25.0
}
function closeDrawer() { $('drawerRoot').innerHTML = ''; }

/* ───────── ✏️ editor mode ───────── */
let eTab = 'studio';
function openEditor(t) {
  const P = cur();
  if (isBook(P)) { toast('🅴 Audio Book — 🎙 Studio နဲ့ အသံသွင်းပြီး 💾 MP3'); return; }
  if (isDhamma(P)) { toast('🅶 တရားတော် — chat ထဲက card မှာပဲ ပြင်ပါ'); return; }
  if (t === 'lines') t = 'studio';                         // 0.0.7: no script editing — ✏️ = 🎬 Studio
  if (t) eTab = t; else if (!P.video) eTab = 'out'; else eTab = 'studio';
  $('editor').hidden = false; $('composer').hidden = true; renderEditor(); renderHead();
}
function closeEditor(quiet) {
  if ($('editor').hidden) return;
  $('editor').hidden = true; $('composer').hidden = false; stStop(); saveNow();
  if (!quiet) { renderChat(); }
  renderHead();
}
$('etabs').onclick = e => { const b = e.target.closest('.etab'); if (b) { eTab = b.dataset.t; renderEditor(); } };
$('edChat').onclick = () => closeEditor();
$('edMake').onclick = () => { closeEditor(); act('render'); };
function seg(items, cur, key) {
  return `<div class="seg" data-seg="${key}">${items.map(([v, t, s]) => `<button class="sg${v === cur ? ' on' : ''}" data-v="${esc(v)}">${t}${s ? `<small>${s}</small>` : ''}</button>`).join('')}</div>`;
}
function renderEditor() {
  if ($('editor').hidden) return;
  const P = cur(); syncParts(P);
  document.querySelectorAll('.etab').forEach(b => b.classList.toggle('on', b.dataset.t === eTab));
  const t = tot(P);
  $('edMake').textContent = building() ? '⏳ ထုတ်နေတုန်း' : `🎬 ထုတ်မယ်${t.lines ? ' · ' + C.mmss(t.est) : ''}`;
  $('edMake').disabled = !t.lines || building();
  const B = $('ebody');
  if (eTab !== 'studio') { stStop(); ST.pid = ''; }
  B.classList.remove('studio');
  if (eTab === 'studio') { stMount(P); return; }
  if (eTab === 'lines') {
    if (!P.video) { B.innerHTML = '<div class="empty">🎬 Video ရွေးပြီးမှ ဇာတ်ကြောင်း ပြင်လို့ရမယ်</div>'; return; }
    const ps = parts(P), i = P.pcur, p = P.parts[i], pt = ps[i], want = partTargetP(P, i);
    B.innerHTML = `<div class="strip" id="eStrip">${ps.map((_, k) => `<button class="pc ${partState(P, k)}${k === i ? ' on' : ''}" data-k="${k}"><i></i>${k + 1}</button>`).join('')}</div>
      <div class="ch"><b>Part ${i + 1}</b><span class="small dim">${C.tc(pt.start)} – ${C.tc(pt.end)}</span><span class="small ${partState(P, i) === 'done' ? 'ok' : 'warn'}" style="margin-left:auto">${C.mmss(partSec(P, p))} / ${C.mmss(want)}</span></div>
      ${(p.warnings || []).filter(x => x.startsWith('⚠')).map(w => `<div class="warnl">${esc(w)}</div>`).join('')}
      ${p.names ? `<div class="small mute">👥 ${esc(p.names)}</div>` : ''}
      ${p.plan && p.plan.length ? planCards(P, i) : hasBlocks(p) ? p.blocks.map((b, j) => `<div class="ln" data-j="${j}"><button class="tm" data-a="time">${C.tc(b.from)} → ${C.tc(b.to)}${lineBadge(P, i, j, b)}</button><div class="lb"><button data-a="play" aria-label="Play">▶</button><button data-a="del" aria-label="Delete">✕</button></div><textarea rows="2" data-a="txt">${esc(b.text)}</textarea></div>`).join('')
        : '<div class="empty">📋</div>'}
      <div class="row">${p.plan ? '' : '<button class="btn sm" data-a="add">＋ စာကြောင်း</button>'}<button class="btn sm" data-a="paste">📋 AI အဖြေ Paste</button><button class="btn sm" data-a="type">⌨ ရေးထည့်</button>${hasBlocks(p) && !p.plan ? `<button class="btn sm gold" data-a="test">🧪 Part ${i + 1} စမ်းထုတ်</button>` : ''}</div>
      `;
    B.querySelectorAll('textarea').forEach(fitTa);
    const on = B.querySelector('.pc.on'), sp = $('eStrip'); if (on && sp) sp.scrollLeft = Math.max(0, on.offsetLeft - sp.clientWidth / 2 + on.offsetWidth / 2);   // never scrollIntoView (it moves the whole app)
  } else if (eTab === 'voice') {
    const vs = voices(), cls = !t.lines ? '' : (t.est >= 600 && t.est <= 900 ? 'good' : 'warn');
    B.innerHTML = `<div class="sum3"><div><b>${t.lines}</b><span>စာကြောင်း</span></div><div class="${cls}"><b>${C.mmss(t.est)}</b><span>Recap</span></div><div><b>${P.target}:00</b><span>ပစ်မှတ်</span></div></div>
      <div class="lbl">🗣 အသံ</div><div class="vlist">${vs.map(v => `<button class="vo${v.id === P.voice ? ' on' : ''}" data-v="${esc(v.id)}"><b>${v.female ? '👩' : '👨'} ${esc(v.mm)}</b><small>${esc(v.en)}${v.myanmar ? ' · ⭐ မြန်မာ' : ' · 🌐'}</small></button>`).join('')}</div>
      <button class="btn" data-a="listen">${previewing ? '⏹ ရပ်' : '🔊 နားထောင်ကြည့်'}</button>
      <div class="lbl">🎚 Tone</div>${seg([-20, -10, -5, 0, 5, 10, 20].map(h => [h, (h > 0 ? '+' : '') + h, 'Hz']), P.pitch || 0, 'pitch')}
      <div class="lbl">⏩ အမြန်နှုန်း</div><div class="rate"><input type="range" id="eRate" min="-15" max="30" step="1" value="${P.rate}" aria-label="Rate"><b id="eRateT">${sgn(P.rate)}</b></div>
      <button class="btn" data-a="fit"${t.lines ? '' : ' disabled'}>🎯 ${P.target} မိနစ်နဲ့ ကိုက်အောင် ညှိ</button>
      <div class="small dim" id="eEst">${t.lines ? (doneCount(P) < P.parts.length ? `📦 ${doneCount(P)}/${P.parts.length} ပိုင်းပဲ ရှိသေး` : cls === 'good' ? '✓ 10–15 မိနစ်ထဲ ကျတယ်' : '🎯 နှိပ်ရင် ပစ်မှတ်နဲ့ ကိုက်အောင် ညှိမယ်') : 'ဇာတ်ကြောင်း ထည့်ပြီးမှ အရှည် ပြမယ်'}</div>`;
  } else {
    const d = P.video ? P.video.dur : 7200, sh = P.video ? Math.min(P.video.w, P.video.h) : 1080;
    const sizes = [[480, '480p'], [720, '720p'], [1080, '1080p']].filter(([s]) => s <= sh + 8); if (!sizes.length) sizes.push([0, 'မူရင်း']);
    if (!sizes.some(x => x[0] === P.short)) P.short = sizes.some(x => x[0] === 720) ? 720 : sizes[sizes.length - 1][0];
    sizes.unshift([-1, '🤖 Auto', effShort(P) ? effShort(P) + 'p' : 'မူရင်း']);       // ⚙ 0.10.0 the phone decides (Settings)
    B.innerHTML = (isStory(P) ? `<div class="lbl">🅱 ပုံစံ</div>${seg(Object.keys(STYLES).map(k => [k, STYLES[k]]), P.style || 'dialogue', 'style')}<div class="small mute">ဇာတ်လမ်း တစ်ခုလုံး ≈ ${P.target} မိနစ် (${Math.round(flowRatio(P) * 100)}%) · နောက်ကူးမယ့် prompt ကစ</div>` : '') + `<div class="lbl">⏱ အရှည် <small class="dim">· ၁၀ မိနစ် → ?</small></div>${lenCan(P) ? seg((lenKey(P) === 'real' ? [[0, '🤖 Auto']] : []).concat(LEN10.map(v => [v, v + '′'])), lenPick(P) || (lenKey(P) === 'real' ? 0 : lenNow(P)), 'len10') : ''}<div class="small mute">Recap ≈ ${P.target} မိနစ် — ${lenPick(P) ? lenLabel(P) : lenKey(P) === 'real' ? `ဇာတ်ကား ${C.mmss(d)} ကနေ app က တွက် (6 + မိနစ် ÷ 20)` : lenKey(P) === 'dub' ? '🅲 Dub က စကားပြော အကုန် ဘာသာပြန်' : lenLabel(P)}${(P.parts || []).some(q => q.reply) ? ' · ပြောင်းရင် 📋 Prompt ပြန်ကူး' : ''}</div>
      <div class="small mute">✂ ${P.partMin}' · ${P.speed}× · ${C.planParts(d, P.partMin).length} ပိုင်း</div>
      ${P.parts.some(q => q.plan && q.plan.length) ? '' : `<div class="lbl">🔉 မူရင်းသံ</div>${seg([[0, 'မထည့်'], [0.08, '8%'], [0.12, '12%'], [0.2, '20%']], P.bg, 'bg')}`}
      <div class="lbl">📐 အရွယ် <small class="dim">· ${TIER[devTier()].label} ဖုန်း · ${effFps(P)} fps</small></div>${seg(sizes, P.shortSet ? P.short : -1, 'short')}
      <details${P.codec !== 'auto' ? ' open' : ''}><summary class="lbl" style="cursor:pointer">⚙ အဆင့်မြင့်</summary><div class="lbl" style="margin-top:8px">🚀 Encoder</div>${seg([['auto', '🤖 Auto'], ['hw', '⚡ ဖုန်း'], ['sw', '🐢 Soft']], P.codec, 'codec')}<div class="small dim" style="margin-top:4px">ထုတ်တာ error ဖြစ်မှ ပြောင်းပါ</div></details>`;
  }
}
/** ✏️ the last render's verdict for this line (only while the text is still the same) */
function lineBadge(P, pi, j, b) {
  const x = P.sync && P.sync.lines.find(l => l.pi === pi && l.j === j);
  if (!x || !String(b.text || '').startsWith(x.t || '\u0000')) return '';
  return (x.snap ? ' 📍' : '') + (x.over ? ' ⚠' : x.slow > 1.001 ? ' 🐢' : ' ✓');
}
function fitTa(ta) { ta.style.height = 'auto'; ta.style.height = ta.scrollHeight + 'px'; }
let resplitArm = 0;
$('ebody').addEventListener('click', e => {
  const P = cur();
  const fb = e.target.closest('[data-fair]'); if (fb) { if (fb.dataset.fair === 'own') ownerNote(); else setFair(P, +fb.dataset.fair); return; }
  const pc = e.target.closest('.pc'); if (pc) { P.pcur = +pc.dataset.k; save(); renderEditor(); return; }
  const vo = e.target.closest('.vo'); if (vo) { P.voice = vo.dataset.v; S.lastVoice = P.voice; save(); renderEditor(); updateLive(); return; }
  const sg = e.target.closest('.sg');
  if (sg) {
    const key = sg.parentNode.dataset.seg, raw = sg.dataset.v, val = isNaN(+raw) ? raw : +raw;
    if (key === 'partMin' || (key === 'speed' && val !== P.speed)) {
      if (val === P[key]) return;
      const work = P.parts.some(p => hasBlocks(p) || p.reply);
      if (key === 'partMin' && work && resplitArm !== val) { resplitArm = val; toast('⚠ ဇာတ်ကြောင်းတွေ ပျက်မယ် — ထပ်နှိပ်ရင် ပြန်ခွဲမယ်'); return; }
      resplitArm = 0;
      if (key === 'partMin') { P.partMin = val; P.parts = []; P.pcur = 0; syncParts(P); if (P.video) { P.stage = 'part'; } }
      else { P.speed = val; P.parts.forEach(p => { p.ai = null; p.saved = false; }); }
    } else if (key === 'style') { setStyle(P, val); }
    else if (key === 'len10') { setLen(P, val, true); toast(`⏱ ${lenLabel(P)} · Recap ≈ ${P.target} မိနစ်`); }
    else if (key === 'short') { if (val === -1) P.shortSet = false; else { P.short = val; P.shortSet = true; } }
    else { P[key] = val; if (key === 'codec') S.lastCodec = val; if (key === 'pitch') S.lastPitch = val; if (key === 'bg') S.lastBg = val; }
    save(); renderEditor(); return;
  }
  const q = e.target.closest('[data-p]'); if (q && q.tagName !== 'INPUT' && q.tagName !== 'TEXTAREA') return planAct(P, q);
  const b = e.target.closest('[data-a]'); if (!b) return;
  const ln = b.closest('.ln'), j = ln ? +ln.dataset.j : -1, p = P.parts[P.pcur], pt = parts(P)[P.pcur];
  switch (b.dataset.a) {
    case 'play': {
      const bl = p.blocks[j]; if (!bl) return;
      if (N) call('previewLine', bl.from, Math.max(bl.to, bl.from + 2)); else toast(`▶ (preview) ${C.tc(bl.from)} – ${C.tc(bl.to)}`);
      return;
    }
    case 'del': p.blocks.splice(j, 1); save(); renderEditor(); return;
    case 'add': {
      const last = p.blocks[p.blocks.length - 1], from = last ? Math.min(pt.end - 2, last.to) : pt.start;
      p.blocks.push({ from: +from.toFixed(2), to: +Math.min(pt.end, from + 10).toFixed(2), text: '' }); save(); renderEditor();
      const tas = $('ebody').querySelectorAll('textarea'); if (tas.length) tas[tas.length - 1].focus();
      return;
    }
    case 'time': return timeSheet(P, j);
    case 'paste': return pasteReply(P, P.pcur);
    case 'type': return typeSheet(P, P.pcur);
    case 'listen': return voicePreview(P);
    case 'music': if (N) call('pickMusic'); else window.Recap.onMusic({ path: '/music/demo.mp3', name: 'Calm_Piano.mp3', dur: 95 }); return;
    case 'musicOff': P.music = null; save(); stMusicSync(); return renderEditor();
    case 'test': closeEditor(); return render(P, true, { test: true, part: P.pcur });
    case 'fit': {
      const t0 = C.totals(P.parts.map(q => q.blocks), 0); if (!t0.lines) return;
      P.rate = C.suggestRate(t0.at0, t0.lines, P.target * 60 * (doneCount(P) / Math.max(1, P.parts.length))); save(); renderEditor(); toast('🎯 ' + sgn(P.rate)); return;
    }
  }
});
$('ebody').addEventListener('input', e => {
  const P = cur();
  if (e.target.id === 'eRate') { P.rate = +e.target.value; $('eRateT').textContent = sgn(P.rate); save(); return; }
  if (e.target.id === 'sVvol') { P.voiceVol = +e.target.value / 100; $('sVvolT').textContent = e.target.value + '%'; save(); stVoiceVol(); stMusicSync(); return; }
  if (e.target.id === 'sMvol' && P.music) { P.music.vol = +e.target.value / 100; $('sMvolT').textContent = e.target.value + '%'; save(); stMusicSync(); return; }
  if (e.target.id === 'eVvol') { P.voiceVol = +e.target.value / 100; $('eVvolT').textContent = e.target.value + '%'; save(); stVoiceVol(); return; }
  if (e.target.id === 'eMvol' && P.music) { P.music.vol = +e.target.value / 100; $('eMvolT').textContent = e.target.value + '%'; save(); stMusicSync(); return; }
  const ta = e.target.closest('textarea[data-a="txt"]'); if (!ta) return;
  const j = +ta.closest('.ln').dataset.j, p = P.parts[P.pcur]; if (!p.blocks[j]) return;
  p.blocks[j].text = ta.value.replace(/\s*\n\s*/g, ' '); fitTa(ta); save();
});
$('ebody').addEventListener('change', e => {
  if (e.target.id === 'eRate') return renderEditor();
  const t = e.target, P = cur(), p = P.parts[P.pcur]; if (!t.dataset || !t.dataset.p || !p || !p.plan) return;
  planEdit(P, t);
});
$('ebody').addEventListener('focusout', e => {        // an emptied line goes away when you leave it
  const ta = e.target.closest && e.target.closest('textarea[data-a="txt"]'); if (!ta) return;
  const P = cur(), p = P.parts[P.pcur], j = +ta.closest('.ln').dataset.j;
  if (p.blocks[j] && !p.blocks[j].text.trim()) setTimeout(() => { if (p.blocks[j] && !p.blocks[j].text.trim()) { p.blocks.splice(j, 1); save(); renderEditor(); } }, 150);
});
function timeSheet(P, j) {
  const p = P.parts[P.pcur], pt = parts(P)[P.pcur], b = p.blocks[j]; if (!b) return;
  sheet(`⏱ စာကြောင်း ${j + 1} ရဲ့ အချိန်`, `<div class="small dim" style="margin-bottom:8px">Part ${P.pcur + 1}: ${C.tc(pt.start)} – ${C.tc(pt.end)}</div>
    <div class="row" style="flex-wrap:nowrap"><input id="tF" value="${C.tc(b.from)}" inputmode="numeric" aria-label="From"><span>→</span><input id="tT" value="${C.tc(b.to)}" inputmode="numeric" aria-label="To"></div>`,
    [{ label: 'ပိတ်' }, { label: '✓ သိမ်း', gold: true, fn: () => {
      let f = C.parseTime(C.normDigits($('tF').value)), t = C.parseTime(C.normDigits($('tT').value));
      if (isNaN(f) || isNaN(t)) { toast('⚠ 00:20:05 ပုံစံ ရေးပါ'); return; }
      if (t < f) { const x = f; f = t; t = x; }
      if (f < pt.start - 1 || t > pt.end + 1) { toast('⚠ ဒီအပိုင်းရဲ့ အချိန်အတွင်း ဖြစ်ရမယ်'); return; }
      b.from = +Math.max(pt.start, f).toFixed(2); b.to = +Math.min(pt.end, Math.max(t, f + 0.5)).toFixed(2);
      p.blocks.sort((x, y) => x.from - y.from); save(); renderEditor();
    } }]);
}

/* ───────── native → page ───────── */
/* ───────── v0.0.7 🎬 Studio (✏️) — Zippy_Cut Studio style: the edit, live, before render ─────────
   the movie (muted) jumps clip to clip · 🎙 voices play over it · 🐢 slow · ❄ freeze · 🔍 pan & zoom · captions
   timeline: 🎙 lines on top, ✂ clips under · tap a clip → ⏪ ⏩ move its picture · 🎯 find another picture · 🐢 · ❄ · 🔍 · ↺ · ↶
   the changes are kept per part (p.ov) and go into the 🎬 render as they are (beatsOf → PlanJob) */
const ZOOMS = { in: [1, 1.15], out: [1.15, 1], none: [1, 1] };
/** the user's clip changes on top of the app's details cut */
function applyOv(P, p, beats) {
  const ov = p.ov || {};
  beats.forEach(b => b.segs.forEach((s, m) => {
    const o = ov[b.key + '#' + m]; if (!o) return;
    s.base = s.src;
    if (o.d) s.src = +Math.max(0, Math.min((P.video && P.video.dur || 1e9) - 0.5, s.src + o.d)).toFixed(3);
    if (o.fr === true) { s.freeze = true; s.speed = 0; s.z0 = 1; s.z1 = 1.08; }
    else if (o.fr === false) { s.freeze = false; s.speed = o.sp || P.slow || 0.5; }
    if (o.sp && !s.freeze) s.speed = o.sp;
    if (o.z && ZOOMS[o.z]) [s.z0, s.z1] = ZOOMS[o.z];
    s.edited = true;
  }));
  return beats;
}
const ST = { pid: '', i: -1, beats: [], flat: [], bt: [], T: 0, t: 0, playing: false, raf: 0, t0: 0, p0: 0, at: -1, beat: -1, sel: -1, pxs: 26, base: null, find: null, undo: [], muteVoice: false };
function stBase() {
  if (window.__mediaBase != null) return window.__mediaBase;      // tests
  if (ST.base != null) return ST.base;
  ST.base = window.__mediaBase != null ? window.__mediaBase : (call('mediaBase') || '');
  return ST.base;
}
const stCan = P => !!(P && P.video && stBase());
function stMovieUrl(P) { return window.__movieUrl || (stBase() + '/movie?k=' + encodeURIComponent(P.video.key || P.video.name || 'm')); }
function stVoiceUrl(path) { return path ? (window.__voiceUrl ? window.__voiceUrl(path) : stBase() + '/file?p=' + encodeURIComponent(path)) : ''; }
/** the timeline: every clip with its start on screen */
function stBuild(P, i) {
  const p = P.parts[i];
  ST.beats = beatsOf(P, i); ST.flat = []; ST.bt = [];
  let t = 0;
  ST.beats.forEach((b, k) => {
    ST.bt.push(t);
    let u = t; b.segs.forEach((s, m) => { ST.flat.push({ k, m, t0: u, s }); u += s.out; });
    t += b.out;
  });
  ST.T = t;
  ST.voices = ST.beats.map(b => { const v = lineVoice(P, p, b.key); return v ? v.path : ''; });
  ST.fxb = ST.beats.map((b, k) => ({ id: i + ':' + b.key, text: b.text, dlg: b.kind === 'T', t0: ST.bt[k], lead: PL.LEAD, vsec: b.voice, out: b.out, voice: ST.voices[k] }));
}
function stIdx(t) { const f = ST.flat; let lo = 0, hi = f.length - 1, r = 0; while (lo <= hi) { const m = (lo + hi) >> 1; if (f[m].t0 <= t) { r = m; lo = m + 1; } else hi = m - 1; } return r; }
function stMount(P) {
  const i = P.pcur, p = P.parts[i], B = $('ebody'), ps = parts(P);
  const strip = `<div class="strip" id="eStrip">${ps.map((_, k) => `<button class="pc ${partState(P, k)}${k === i ? ' on' : ''}" data-k="${k}"><i></i>${k + 1}</button>`).join('')}</div>`;
  if (!P.video) { B.innerHTML = '<div class="empty">🎬 Video ရွေးပြီးမှ Studio သုံးလို့ရမယ်</div>'; return; }
  setTimeout(() => wantFaces(P), 400);                                  // ⚖ 150 %: 🙂 faces the phone has not looked for yet
  if (!p || !p.plan || !p.plan.length) {
    stStop(); ST.pid = ''; ST.i = -1;
    B.innerHTML = strip + `<div class="empty">🎬 Part ${i + 1} · 📋</div>`;
    stCenterStrip(); return;
  }
  const same = ST.pid === P.id && ST.i === i && $('stg') && !!$('sv') === stCan(P);
  stBuild(P, i);
  if (same) { stPaintTl(); stPaintPanel(); RecapFx.bind(P); RecapFx.renderPanel(); stPauses(); if (!ST.playing) stShow(ST.t, true); return; }
  stStop(); ST.pid = P.id; ST.i = i; ST.t = 0; ST.at = -1; ST.beat = -1; ST.sel = -1; ST.find = null; ST.undo = [];
  const can = stCan(P), miss = ST.voices.filter(v => !v).length;
  B.classList.add('studio');
  const fl = fairOf(P);
  B.innerHTML = `<div class="stTop">${strip}
    <div class="stg" id="stg" data-st="tog">
      ${can ? '<video id="sv" muted playsinline preload="auto"></video><audio id="sa" preload="auto"></audio><audio id="sm" preload="auto" loop></audio>' : '<div class="stno" id="stno"></div>'}
      <div class="sbadge" id="sbadge"></div><span class="stc" id="stc"></span><div class="sbig" id="sbig">▶</div>
    </div>
    <div class="stx">
      <button data-st="prev" aria-label="Previous line">⏮</button><button data-st="tog" class="stplay" id="stPlay" aria-label="Play">▶</button><button data-st="next" aria-label="Next line">⏭</button>
      <span class="sttime" id="stTime"></span>
      <button data-st="zo" aria-label="Zoom out timeline">−</button><button data-st="zi" aria-label="Zoom in timeline">＋</button>
    </div>
    <div class="tl" id="tl"><div class="tli" id="tli"></div></div>
    <div id="fxTabs">${RecapFx.tabsHtml()}<button type="button" data-fxtab="mix"><span>🎵</span><small>အသံ</small></button></div></div>
    <div class="stScroll" id="stScroll">${isBook(P) ? '' : `<div class="stFair"><div class="fseg">${FAIR.map(v => `<button type="button" data-fair="${v}" class="${v === fl ? 'on' : ''}">${v}%</button>`).join('')}</div><span class="fd"><b>⚖ Fair use ${fl}% · ${FAIR_INFO[fl][0]}</b> — ${FAIR_INFO[fl][1]}</span><button type="button" class="stWarn" data-fair="own" aria-label="Copyright"><span>!</span></button></div>`}<div class="stp" id="stp"></div><div id="fxPanel"></div><div id="mixPanel" hidden></div>
    <div class="small dim" id="stLegend">${miss ? `🎙 ${ST.voices.length - miss}/${ST.voices.length}` : ''}</div></div>`;
  if (can) {
    if (N && P.video.uri) call('useVideo', P.video.uri, JSON.stringify(P.video));
    const v = $('sv'); v.src = stMovieUrl(P);
    v.addEventListener('error', () => { $('stno') || toast('⚠ Studio မှာ video မဖွင့်နိုင်ဘူး — ▶ ကြည့် (ဖုန်း player) သုံးပါ'); });
    v.addEventListener('loadeddata', () => { RecapFx.layout(); if (!ST.playing) stShow(ST.t, true); }, { once: true });
  }
  // 🎨 the design layer (Zippy_Cut's): canvas · background · blur boxes · frame/logo/text · captions + its tabs
  RecapFx.bind(P); RecapFx.setClock(() => ST.fxb, () => ST.t);
  RecapFx.mount($('stg'), $('sv')); RecapFx.attachPanel($('fxPanel')); stTab(RecapFx.tab());
  stPauses();
  stPaintTl(); stPaintPanel(); stShow(0, true); stCenterStrip();
}
/** ✂ Clip tab = the clip panel · the other tabs = the design panels (the preview above never moves) */
function stTab(t) {
  RecapFx.setTab(t);
  const mx = $('mixPanel'); if (mx) { mx.hidden = t !== 'mix'; if (t === 'mix') { stMixPaint(); RecapFx.renderPanel(); document.querySelectorAll('.fxCv.editing').forEach(c => c.classList.remove('editing')); if ($('stp')) $('stp').hidden = true; if ($('tl')) $('tl').hidden = true; if ($('stLegend')) $('stLegend').hidden = true; if ($('fxPanel')) $('fxPanel').hidden = true; return; } }
  const clip = t === 'clip'; if ($('stp')) $('stp').hidden = !clip; if ($('tl')) $('tl').hidden = !clip;   /* design tabs: more room for the panel */ if ($('stLegend')) $('stLegend').hidden = !clip; if ($('fxPanel')) $('fxPanel').hidden = clip;
  RecapFx.renderPanel(); RecapFx.layout(); if ($('stScroll')) $('stScroll').scrollTop = 0;
}
/** 📝 ask the phone for the pauses in every voice once (captions follow the voice) */
const pauseAsked = new Set();
function stPauses() {
  const need = (ST.voices || []).filter(v => v && !RecapFx.hasPauses(v) && !pauseAsked.has(v));
  if (!need.length || !N) return; need.forEach(v => pauseAsked.add(v)); call('analyzeVoices', JSON.stringify(need));
}
function stCenterStrip() { const on = document.querySelector('#eStrip .pc.on'), sp = $('eStrip'); if (on && sp) sp.scrollLeft = Math.max(0, on.offsetLeft - sp.clientWidth / 2 + on.offsetWidth / 2); }
function stPaintTl() {
  const tli = $('tli'); if (!tli) return;
  const W = Math.max(ST.T * ST.pxs, 100);
  tli.style.width = W + 'px';
  const beats = ST.beats.map((b, k) => `<i class="stb ${b.kind === 'T' ? 'T' : ''}${ST.voices[k] ? '' : ' est'}" style="left:${ST.bt[k] * ST.pxs}px;width:${Math.max(2, b.out * ST.pxs - 2)}px" data-st="beat" data-k="${k}"><b>${esc(b.kind === 'T' ? '💬 ' + b.label.replace(' TALK', '') : b.label)}</b> ${esc(b.text.slice(0, 40))}</i>`).join('');
  const clips = ST.flat.map((f, n) => { const s = f.s, c = s.freeze ? 'FR' : ST.beats[f.k].kind === 'T' ? 'TK' : s.speed < 0.95 ? 'SL' : 'CL';
    return `<i class="stc2 ${c}${n === ST.sel ? ' sel' : ''}${s.edited ? ' ed' : ''}" style="left:${f.t0 * ST.pxs}px;width:${Math.max(2, s.out * ST.pxs - 2)}px" data-st="clip" data-n="${n}">${s.out * ST.pxs > 38 ? (s.freeze ? '❄' : '') + C.tc(s.src).slice(3) : ''}${s.edited ? '✎' : ''}</i>`; }).join('');
  let ticks = ''; for (let x = 0; x <= ST.T; x += ST.pxs >= 40 ? 5 : 10) ticks += `<u style="left:${x * ST.pxs}px">${C.mmss(x)}</u>`;
  tli.innerHTML = `<div class="tlk">${ticks}</div><div class="tlr">${beats}</div><div class="tlr c">${clips}</div><div class="tlph" id="tlph"></div>`;
  stPh();
}
function stPh() {
  const ph = $('tlph'), tl = $('tl'); if (!ph || !tl) return;
  const x = ST.t * ST.pxs; ph.style.left = x + 'px';
  if (ST.playing && (x < tl.scrollLeft + 30 || x > tl.scrollLeft + tl.clientWidth - 60)) tl.scrollLeft = Math.max(0, x - tl.clientWidth * 0.3);
  const tt = $('stTime'); if (tt) tt.textContent = `${C.mmss(ST.t)} / ${C.mmss(ST.T)}`;
}
/** the picture + sound at timeline time t (enter = jump the movie there even if it is the same clip) */
function stShow(t, enter) {
  ST.t = Math.max(0, Math.min(ST.T, t));
  if (!ST.flat.length) return;
  const n = stIdx(ST.t), f = ST.flat[n], s = f.s, off = Math.max(0, ST.t - f.t0), b = ST.beats[f.k];
  const v = $('sv');
  if (enter || n !== ST.at) {
    if (v && s.trans && n === ST.at + 1 && ST.flat[ST.at] && ST.flat[ST.at].s.freeze) stTrGrab(v);   // 🅳 freeze → transition
    else { const tc = $('stTr'); if (tc) { tc.hidden = true; if (enter) tc.dataset.ok = ''; } }
    ST.at = n;
    if (v) {
      const want = s.src + (s.freeze ? 0 : off * (s.speed || 1));
      try { if (Math.abs((v.currentTime || 0) - want) > 0.25 || enter) v.currentTime = want; } catch (e) {}
      if (s.freeze || !ST.playing) { try { v.pause(); } catch (e) {} }
      else { try { v.playbackRate = Math.max(0.25, Math.min(2, s.speed || 1)); } catch (e) {} v.play().catch(() => {}); }
    } else { const no = $('stno'); if (no) no.textContent = `🎞 ${C.tc(s.src)}${s.freeze ? ' ❄' : s.speed < 0.95 ? ' 🐢' + s.speed + '×' : ''}`; }
    const bd = $('sbadge'); if (bd) bd.textContent = `${b.kind === 'T' ? '💬 ' + b.label.replace(' TALK', '') : b.label} · ${n + 1}/${ST.flat.length}${s.freeze ? ' · ❄' : s.speed < 0.95 ? ' · 🐢 ' + s.speed + '×' : ''}`;
    const cl = $('stc'); if (cl) cl.textContent = '🎞 ' + C.tc(s.src);
    document.querySelectorAll('#tli .stc2.now').forEach(x => x.classList.remove('now'));
    const el = document.querySelector(`#tli .stc2[data-n="${n}"]`); if (el) el.classList.add('now');
  }
  if (enter || f.k !== ST.beat) {
    ST.beat = f.k;
    const a = $('sa');
    if (a) {
      const src = stVoiceUrl(ST.voices[f.k]);
      try { a.pause(); } catch (e) {}
      if (src) {
        if (a.dataset.src !== src) { a.src = src; a.dataset.src = src; }
        const vo = Math.max(0, ST.t - ST.bt[f.k] - PL.LEAD);
        const go = () => { try { a.currentTime = vo; } catch (e) {} if (ST.playing) a.play().catch(() => {}); };
        if (a.readyState >= 1) go(); else a.addEventListener('loadedmetadata', go, { once: true });
      } else { a.removeAttribute('src'); a.dataset.src = ''; }
    }
  }
  // 🔍 pan & zoom: z0 → z1 across the clip
  if (v) { const k = s.out > 0 ? Math.min(1, off / s.out) : 0, z = (s.z0 || 1) + ((s.z1 || 1) - (s.z0 || 1)) * k; v.style.transform = `scale(${z.toFixed(4)})`;
    // 🅳 a zoom on a place: the same window as FFmpeg's zoompan (centre cx, cy · kept inside the picture)
    if (s.cx != null || s.cy != null) { const o = (c) => { if (z <= 1.0001) return 50; const x0 = Math.max(0, Math.min(1 - 1 / z, (c == null ? 0.5 : c) - 0.5 / z)); return x0 / (1 - 1 / z) * 100; }; v.style.transformOrigin = `${o(s.cx).toFixed(2)}% ${o(s.cy).toFixed(2)}%`; }
    else if (v.style.transformOrigin && v.style.transformOrigin !== '50% 50%') v.style.transformOrigin = '50% 50%';
    stTrans(v, s, off); }
  RecapFx.frame();
  stPh();
}
/* 🅳 the transition after a freeze: the frozen frame (copied when the freeze ends) dissolves / slides / opens away */
function stTrans(v, s, off) {
  let c = $('stTr');
  if (!s.trans || !(s.td > 0) || off >= s.td) { if (c && !c.hidden) c.hidden = true; return; }
  if (!c) { c = document.createElement('canvas'); c.id = 'stTr'; c.className = 'stTr'; const host = v.parentNode; if (!host) return; host.appendChild(c); c.hidden = true; }
  if (!c.dataset.ok) return;
  const p = Math.max(0, Math.min(1, off / s.td));
  c.hidden = false;
  c.style.opacity = s.trans === 'fade' ? String(1 - p) : '1';
  c.style.transform = (c.dataset.tf || '') + (s.trans === 'slideleft' ? ` translateX(${(-p * 100).toFixed(2)}%)` : '');
  const m = s.trans === 'circleopen' ? `radial-gradient(circle at 50% 50%, transparent ${(p * 75).toFixed(1)}%, #000 ${(p * 75 + 0.5).toFixed(1)}%)` : 'none';
  c.style.webkitMaskImage = c.style.maskImage = m;
}
/** when a freeze hands over to a transition: keep its last look on the overlay */
function stTrGrab(v) {
  let c = $('stTr'); const host = v && v.parentNode; if (!host) return;
  if (!c) { c = document.createElement('canvas'); c.id = 'stTr'; c.className = 'stTr'; host.appendChild(c); }
  try { c.width = v.videoWidth || 640; c.height = v.videoHeight || 360; c.getContext('2d').drawImage(v, 0, 0, c.width, c.height); c.dataset.ok = '1'; } catch (e) { c.dataset.ok = ''; }
  c.dataset.tf = v.style.transform || ''; c.style.transformOrigin = v.style.transformOrigin || '50% 50%'; c.hidden = true;
}
function stLoop() {
  if (!ST.playing) return;
  const t = ST.t0 + (performance.now() - ST.p0) / 1000;
  if (t >= ST.T) { stShow(ST.T - 0.01, false); stPause(); ST.t = 0; stPh(); return; }
  if (ST.stopAt != null && t >= ST.stopAt) { stPause(); stShow(ST.stopAt - 0.01, false); ST.stopAt = null; return; }
  stShow(t, false);
  ST.raf = requestAnimationFrame(stLoop);
}
/** 🎵 the Studio's sound tab: 🔊 the voice (TTS · 🎙) · 🎵 background music */
function stMixPaint() {
  const P = cur(), mx = $('mixPanel'); if (!P || !mx) return; const vv = Math.round((P.voiceVol || 1) * 100);
  mx.innerHTML = `<div class="mixp"><div class="lbl">🔊 စကားသံ</div><div class="rate"><input type="range" id="sVvol" min="50" max="200" step="5" value="${vv}" aria-label="Voice volume"><b id="sVvolT">${vv}%</b></div>
    <div class="lbl">🎵 နောက်ခံ Music</div>${P.music ? `<div class="mus"><b>🎵 ${esc(P.music.name)}</b><button class="btn sm" data-st="mixMusic" aria-label="Change music">↻</button><button class="btn sm" data-st="mixOff" aria-label="Remove music">✕</button></div>
    <div class="rate"><input type="range" id="sMvol" min="0" max="60" step="1" value="${Math.round((P.music.vol || 0) * 100)}" aria-label="Music volume"><b id="sMvolT">${Math.round((P.music.vol || 0) * 100)}%</b></div>`
    : '<button class="btn" data-st="mixMusic">🎵 Music ထည့်</button>'}</div>`;
}
/* 🎵 0.2.4 the preview: the music under the voice (a little lower while words are heard, as the render does) · the voice at its level */
function stMusicSync() {
  const P = cur(), m = $('sm'); if (!m) return;
  if (!P || !P.music) { try { m.pause(); } catch (e) {} m.removeAttribute('src'); m.dataset.src = ''; return; }
  const src = stVoiceUrl(P.music.path); if (m.dataset.src !== src) { m.src = src; m.dataset.src = src; }
  m.volume = Math.max(0, Math.min(1, (P.music.vol || 0) * (ST.playing && !ST.muteVoice ? 0.55 : 1) * 1.6 / Math.max(1, P.voiceVol || 1)));
  if (ST.playing) { const d = P.music.dur || 0; try { if (d > 0 && Math.abs(m.currentTime - ST.t % d) > 0.6) m.currentTime = ST.t % d; } catch (e) {} m.play().catch(() => {}); } else { try { m.pause(); } catch (e) {} }
}
function stVoiceVol() {
  const P = cur(), a = $('sa'); if (!P || !a) return;
  a.volume = Math.max(0, Math.min(1, P.voiceVol || 1));            // over 100 %: full here · the music goes down instead (stMusicSync)
}
function stPlay(from, stopAt) {
  if (!ST.flat.length) return;
  if (from != null) ST.t = from; if (ST.t >= ST.T - 0.05) ST.t = 0;
  ST.stopAt = stopAt == null ? null : stopAt;
  ST.playing = true; ST.t0 = ST.t; ST.p0 = performance.now(); ST.find = null;
  stShow(ST.t, true); stPlayBtn();
  cancelAnimationFrame(ST.raf); ST.raf = requestAnimationFrame(stLoop);
  stVoiceVol(); stMusicSync();
}
function stPause() {
  ST.playing = false; cancelAnimationFrame(ST.raf);
  try { $('sv') && $('sv').pause(); } catch (e) {} try { $('sa') && $('sa').pause(); } catch (e) {} try { $('sm') && $('sm').pause(); } catch (e) {}
  stPlayBtn();
}
function stStop() { if (ST.playing) stPause(); }
function stPlayBtn() { const b = $('stPlay'), g = $('sbig'); if (b) b.textContent = ST.playing ? '⏸' : '▶'; if (g) g.hidden = ST.playing; }
/* ✂ the clip panel (Zippy_Cut ✋ style) */
function stPaintPanel() {
  const box = $('stp'); if (!box) return;
  const f = ST.flat[ST.sel];
  if (!f) { box.innerHTML = ''; return; }
  const P = cur(), s = f.s, b = ST.beats[f.k], o = (P.parts[P.pcur].ov || {})[b.key + '#' + f.m] || {};
  const zk = Object.keys(ZOOMS).find(k => ZOOMS[k][0] === s.z0 && ZOOMS[k][1] === s.z1) || '';
  const sp = s.freeze ? 0 : s.speed;
  box.innerHTML = `<div class="sth"><b>✂ Clip ${ST.sel + 1}</b><span class="small mute">${esc(b.kind === 'T' ? '💬 ' + b.label : b.label)} · 🎞 ${C.tc(s.src)}${s.base != null && s.base !== s.src ? ` <s class="dim">${C.tc(s.base)}</s>` : ''} · ${s.out.toFixed(1)}s</span></div>
    <div class="strow"><button data-st="d" data-v="-1">⏪ 1s</button><button data-st="d" data-v="-0.2">◀ .2</button><button data-st="find" class="${ST.find ? 'on' : ''}">🎯 ပုံရှာ</button><button data-st="d" data-v="0.2">.2 ▶</button><button data-st="d" data-v="1">1s ⏩</button></div>
    ${ST.find ? `<div class="stfind"><input type="range" id="stFind" min="${-30}" max="30" step="0.1" value="${ST.find.d.toFixed(1)}" aria-label="Find picture"><div class="strow"><span class="small mute" id="stFindT">🎞 ${C.tc(ST.find.at)}</span><button data-st="findok" class="gold">✓ ဒီပုံ</button><button data-st="findno">ပိတ်</button></div></div>` : ''}
    <div class="strow">${[[0.5, '🐢 0.5×'], [0.75, '0.75×'], [1, '1×']].map(([v, l]) => `<button data-st="sp" data-v="${v}" class="${sp === v ? 'on' : ''}">${l}</button>`).join('')}<button data-st="fr" class="${s.freeze ? 'on' : ''}">❄ Freeze</button></div>
    <div class="strow">${[['in', '🔍 ချဲ့'], ['out', '🔎 ချုံ့'], ['none', '▭ မလှုပ်']].map(([k, l]) => `<button data-st="z" data-v="${k}" class="${zk === k ? 'on' : ''}">${l}</button>`).join('')}</div>
    <div class="strow"><button data-st="clip1">▶ ဒီ clip</button><button data-st="reset"${Object.keys(o).length ? '' : ' disabled'}>↺ မူရင်း</button><button data-st="undo"${ST.undo.length ? '' : ' disabled'}>↶ နောက်ပြန်</button></div>`;
}
function stSet(fn) {
  const P = cur(), p = P.parts[P.pcur], f = ST.flat[ST.sel]; if (!f || !p) return;
  const key = ST.beats[f.k].key + '#' + f.m;
  ST.undo.push(JSON.stringify(p.ov || {})); if (ST.undo.length > 40) ST.undo.shift();
  p.ov = p.ov || {}; const o = Object.assign({}, p.ov[key] || {}); fn(o, f.s);
  Object.keys(o).forEach(k => { if (o[k] == null || o[k] === 0 && k === 'd') delete o[k]; });
  if (Object.keys(o).length) p.ov[key] = o; else delete p.ov[key];
  save(); stBuild(P, P.pcur); stPaintTl(); stPaintPanel(); stShow(ST.flat[ST.sel] ? ST.flat[ST.sel].t0 : ST.t, true);
}
function stAct(q) {
  const P = cur(), a = q.dataset.st;
  if (a === 'mixMusic') { if (N) call('pickMusic'); else window.Recap.onMusic({ path: '/music/demo.mp3', name: 'Calm_Piano.mp3', dur: 95 }); return; }
  if (a === 'mixOff') { P.music = null; save(); stMusicSync(); stMixPaint(); return; }
  switch (a) {
    case 'tog': if (ST.playing) stPause(); else stPlay(); return;
    case 'prev': { const k = Math.max(0, (ST.beat > 0 && ST.t - ST.bt[ST.beat] < 0.6) ? ST.beat - 1 : ST.beat); ST.playing ? stPlay(ST.bt[k]) : stShow(ST.bt[k], true); return; }
    case 'next': { const k = Math.min(ST.beats.length - 1, ST.beat + 1); ST.playing ? stPlay(ST.bt[k]) : stShow(ST.bt[k], true); return; }
    case 'zi': ST.pxs = Math.min(80, ST.pxs * 1.5); stPaintTl(); return;
    case 'zo': ST.pxs = Math.max(8, ST.pxs / 1.5); stPaintTl(); return;
    case 'beat': { const k = +q.dataset.k; ST.playing ? stPlay(ST.bt[k]) : stShow(ST.bt[k], true); return; }
    case 'clip': { const n = +q.dataset.n; ST.sel = n; ST.find = null; stPause(); stShow(ST.flat[n].t0 + 0.01, true); stPaintTl(); stPaintPanel(); return; }
    case 'clip1': { const f = ST.flat[ST.sel]; if (f) stPlay(f.t0, f.t0 + f.s.out); return; }
    case 'd': { const dv = +q.dataset.v; return stSet(o => { o.d = +((o.d || 0) + dv).toFixed(2); }); }
    case 'sp': { const v = +q.dataset.v; return stSet(o => { o.sp = v; if (o.fr) o.fr = false; }); }
    case 'fr': return stSet((o, s) => { o.fr = !s.freeze; });
    case 'z': { const v = q.dataset.v; return stSet(o => { o.z = v; }); }
    case 'reset': return stSet(o => { Object.keys(o).forEach(k => delete o[k]); });
    case 'undo': { const p = P.parts[P.pcur], u = ST.undo.pop(); if (u == null) return; p.ov = JSON.parse(u); save(); stBuild(P, P.pcur); stPaintTl(); stPaintPanel(); stShow(ST.t, true); return; }
    case 'find': { const f = ST.flat[ST.sel]; if (!f) return; stPause(); ST.find = ST.find ? null : { d: 0, at: f.s.src }; stPaintPanel(); return; }
    case 'findno': ST.find = null; stPaintPanel(); stShow(ST.t, true); return;
    case 'findok': { const d = ST.find ? ST.find.d : 0; ST.find = null; if (!d) { stPaintPanel(); return; } return stSet(o => { o.d = +((o.d || 0) + d).toFixed(2); }); }
  }
}
$('ebody').addEventListener('click', e => {
  const ft = e.target.closest('[data-fxtab]'); if (ft) { e.stopPropagation(); stTab(ft.dataset.fxtab); return; }
  const q = e.target.closest('[data-st]'); if (!q || !$('ebody').contains(q)) return;
  if (q.disabled) return;
  if (q.id === 'stg' && e.target.closest('.fxCv') && ['cap', 'blur', 'logo', 'text'].includes(RecapFx.tab())) return;
  e.stopPropagation(); stAct(q);
}, true);
$('ebody').addEventListener('input', e => {
  if (e.target.id !== 'stFind' || !ST.find) return;
  const f = ST.flat[ST.sel]; if (!f) return;
  ST.find.d = +e.target.value; ST.find.at = Math.max(0, f.s.src + ST.find.d);
  const v = $('sv'); if (v) { try { v.pause(); v.currentTime = ST.find.at; } catch (er) {} } else { const no = $('stno'); if (no) no.textContent = '🎯 ' + C.tc(ST.find.at); }
  const tt = $('stFindT'); if (tt) tt.textContent = '🎞 ' + C.tc(ST.find.at);
  const cl = $('stc'); if (cl) cl.textContent = '🎯 ' + C.tc(ST.find.at);
}, true);
/* tap / drag on the timeline (not on a block) = seek */
(function () {
  let down = null;
  $('ebody').addEventListener('pointerdown', e => { const tl = e.target.closest('#tl'); if (!tl) return; down = { x: e.clientX, y: e.clientY, sl: tl.scrollLeft }; }, true);
  $('ebody').addEventListener('pointerup', e => {
    const tl = e.target.closest('#tl'); if (!tl || !down) { down = null; return; }
    const moved = Math.abs(e.clientX - down.x) > 8 || Math.abs(tl.scrollLeft - down.sl) > 8; down = null;
    if (moved || e.target.closest('[data-st]')) return;
    const r = $('tli').getBoundingClientRect(), t = (e.clientX - r.left) / ST.pxs;
    ST.playing ? stPlay(t) : stShow(t, true);
  }, true);
})();

window.Recap = {
  onVideo(v) { if (!v) return; onVideoFor(cur(), v); },
  onAiProgress(i, pct) {
    if (!aiJob) return; aiJob.pct = pct;
    const a = document.getElementById(`aip-${aiJob.pid}-${i}`), b = document.getElementById(`aib-${aiJob.pid}-${i}`);
    if (a) a.textContent = `လုပ်နေတယ် ${pct}%`; if (b) b.style.width = pct + '%'; else if (a) updateLive();
    const t = cutTimes(aiJob), box = $('chat'), pinned = box.scrollHeight - box.scrollTop - box.clientHeight < 90;
    document.querySelectorAll(`#chat [data-cut="${aiJob.pid}-${i}"]`).forEach(el => {
      el.querySelector('.cpct').textContent = pct + '%';
      const bar = el.querySelector('.bar2'); bar.classList.remove('wait'); el.querySelector('.cbar').style.width = pct + '%';
      el.querySelector('.cel').textContent = t.el; el.querySelector('.ceta').textContent = t.eta;
    });
    if (pinned) box.scrollTop = box.scrollHeight;          // the card may grow a line — keep it in view
    if (S.cur === aiJob.pid) $('pSub').textContent = headSub(cur());
  },
  onAiDone(i, ok, info) {
    const P = aiJob ? proj(aiJob.pid) : (S.aiRun && proj(S.aiRun.pid)) || cur(); aiJob = null; clearInterval(cutTick); if (S.aiRun) { delete S.aiRun; save(); } if (!P) return;
    if (ok && P.parts[i]) {
      P.parts[i].ai = { mb: info.mb, timecode: info.timecode }; P.parts[i].saved = false;
      P.parts[i].shots = Array.isArray(info.shots) ? info.shots.map(Number).filter(isFinite) : [];
      P.parts[i].still = Array.isArray(info.still) ? info.still.map(Number).filter(isFinite) : [];
      save();
      const ns = P.parts[i].shots.length;
      wantMotion(P, i);
      bot('', null, { type: 'aidone', i }, P);
      if (P.autoAi === i) { P.autoAi = null; P.autoSave = i; save(); saveAi(P, i); }   // 0.3.2 ➡ auto: 💾 + 📋 at once
    } else { if (P.autoAi === i) { P.autoAi = null; save(); } bot(`⚠ Part ${i + 1} ဖိုင် မထွက်ဘူး${info && info.error === 'video' ? ' — video ကို ပြန်ရွေးပါ' : ''}`, [ch('↻ ပြန်လုပ်', 'make_ai', true)], null, P); }
    if (P === cur()) updateLive();
  },
  /** ⚖ 150 %: the faces the phone found → saved · the Studio redrawn */
  onFaceProgress(i, n) { if (n > 0 && i % 5 === 0 && i < n) toast(`🙂 မျက်နှာ ရှာနေတယ် ${i}/${n}`); },
  onFaces(arr) {
    const j = faceJob; faceJob = null; const P = j ? proj(j.pid) : null; if (!P || !Array.isArray(arr)) return;
    P.faces = P.faces || {}; let got = 0;
    arr.forEach(f => { if (!f || typeof f.k !== 'string') return; if (f.none) P.faces[f.k] = 0; else if (isFinite(+f.x) && isFinite(+f.y)) { P.faces[f.k] = { x: Math.max(0, Math.min(1, +f.x)), y: Math.max(0, Math.min(1, +f.y)) }; got++; } });
    save(); toast(`🙂 မျက်နှာ ${got}/${arr.length} တွေ့ပြီ`);
    if (cur() === P && document.getElementById('stg')) { ST.pid = ''; stMount(P); }
  },
  onMotion(i, ok, arr) {
    const j = motionJob; motionJob = null; const P = j ? proj(j.pid) : null;
    if (P && P.parts[j.i] && ok && Array.isArray(arr)) { P.parts[j.i].motion = arr.filter(m => Array.isArray(m) && m.length === 5).map(m => m.map(Number)); save(); }
    nextMotion();
  },
  /* 🎙 0.1.9 Voice Over Studio */
  /** 🛒 0.5.0 plans · order · status answers */
  onLicenseApi(action, r) {
    r = r || {};
    if (action === 'plans') { if (r.ok) { BUY.plans = r.plans || []; BUY.upgrade = +r.upgrade || 0; BUY.pay = r.pay || []; BUY.note = r.note || ''; BUY.contact = r.contact || ''; } else { BUY.plans = BUY.plans || []; BUY.err = r.msg || 'Plan တွေ ယူလို့ မရပါ'; } }
    else if (action === 'order') {
      BUY.busy = false;
      if (r.ok) { BUY.err = ''; BUY.orders = [r.order].concat(BUY.orders.filter(o => o.id !== r.order.id)); S.ordersPending = true; save(); if ($('byLast')) $('byLast').value = ''; toast('✓ ပို့ပြီး — Admin စစ်တာ စောင့်ပါ'); }
      else BUY.err = r.msg || 'ပို့လို့ မရပါ';
    }
    else if (action === 'status' && r.ok) { BUY.orders = r.orders || []; buyUse(BUY.orders); }
    buyPaint();
  },
  /** 🔑 0.4.0 the server's answer · {ok, code, msg, name, days, expires} */
  onLicense(r) {
    r = r || {};
    if (LIC.quiet) { LIC.quiet = false; if (!r.ok && r.code !== 'NET') licBlock(r.msg || 'Key စစ်မရပါ'); return; }   // in already: only a real "no" stops it
    LIC.busy = false; $('lgGo').disabled = false; $('lgGo').textContent = 'Login';
    if (r.ok) { $('login').hidden = true; if (BUY.open) buyClose(); toast(LIC.after ? `${LIC.after} · ${daysLab(r.days)}` : `✓ ${r.name ? r.name + ' · ' : ''}${daysLab(r.days)}`); LIC.after = ''; renderHead(); return; }
    $('lgMsg').className = ''; $('lgMsg').textContent = r.msg || (r.code === 'NET' ? 'Internet မရပါ' : 'Login မရပါ');
  },
  /** ⚡ 0.10.0 the speed test → the tier */
  onBench(r) { benchRun = false; r = r || {}; const d = devState(); if (r.ok) { d.bench = { ok: true, fps: r.fps, x: r.x, codec: r.codec, at: Date.now() }; } else if (r.busy) d.bench = Object.assign({}, d.bench, { busy: true }); save();
    if ($('ov').classList.contains('open') && $('shTitle').textContent === '⚙ Settings') setSheet();
    toast(r.ok ? `⚡ ${TIER[devTier()].label} — 720p ${r.fps} fps` : r.busy ? '🎬 ထုတ်နေတုန်း' : 'စမ်းလို့ မရပါ'); },
  /** ▶ 0.7.0 YouTube: {stage, pct, text} for the download (or the engine while it gets ready) */
  onYt(e) {
    e = e || {};
    const j = YT.job;
    if (j && j.state === 'run') { j.stage = e.stage || j.stage; j.pct = Math.max(j.pct || 0, +e.pct || 0); if (e.text) j.text = e.text; }
    else if (YT.eng && YT.eng.state === 'run') YT.eng.stage = e.stage || YT.eng.stage;
    updateLive();
  },
  onYtEngine(r) {
    r = r || {}; const e = YT.eng; if (!e) return;
    e.state = r.ok ? 'ok' : 'fail'; e.status = r.status || ''; e.version = r.version || ''; e.err = r.error || '';
    ytKeep({ id: e.id, state: e.state, status: e.status, version: e.version, err: e.err });
    updateLive();
    const P = proj(e.pid) || cur();
    if (!r.ok) return bot('⚠ YouTube engine စလို့ မရဘူး — app ကို ပိတ်ပြီး ပြန်ဖွင့်ကြည့်ပါ', [ch('🔄 ပြန်စမ်း', 'yt_update', true)], null, P);
    if (r.status === 'busy') return;
    bot(`🔗 YouTube link ကို ဒီ chat ထဲ ပို့ပါ — ဒေါင်းပြီးတာနဲ့ ဒီ project ရဲ့ video ဖြစ်မယ်\n📺 အမြင့်ဆုံး **${ytH()}p** (ပြောင်းချင်ရင် 👇)`, ytChips(), null, P);
  },
  /** {ok, name, info} · {ok:false, error} */
  onYtDone(r) {
    r = r || {}; const j = YT.job; if (!j) return;
    clearInterval(ytTick);
    j.state = r.ok ? 'ok' : r.error === 'cancelled' ? 'stop' : 'fail'; j.err = r.error || ''; j.name = r.name || ''; j.sec = (Date.now() - j.t0) / 1000; if (r.ok) j.pct = 100;
    ytKeep({ id: j.id, url: j.url, h: j.h, state: j.state, err: j.err, name: j.name, sec: j.sec });
    updateLive();
    let P = proj(j.pid) || cur();
    if (!r.ok) {
      if (j.state === 'fail') bot(ytErr(j.err), [ch('🔁 ပြန်ဒေါင်း', 'yt_retry:' + j.id, true), ch('🔄 Engine update', 'yt_update')].concat(j.h > 480 ? [ch('📺 480p နဲ့', 'yt_h:480')] : []), null, P);
      return;
    }
    if (!r.info) return;
    if (isBook(P)) { const Q = makeProject(); S.projects.unshift(Q); P = Q; }
    if (!P.flow && !P.video) { askFlowFor(P, r.info); if (S.cur !== P.id) openProject(P.id, true); return; }   // 🅰🅱🅲🅳 first
    if (S.cur !== P.id) openProject(P.id, true);
    onVideoFor(P, r.info);
  },
  onGalleryThumb(id, url) { GAL.thumbs[id] = url || ''; if (GAL.open) galPaint(); if (PP.open) ppPaint(); },
  onGalleryDeleted(ok, bad) { toast(`🗑 ${ok}${bad ? ` · ⚠ ${bad}` : ''}`); if (GAL.open) galLoad(); },
  onMusic(o) {
    const P = cur(); if (!P || !o || !o.path) { if (o === null && N) {} return; }
    if (hasDh(P)) { const d = dhState(P); d.music = { path: o.path, name: o.name || 'music', dur: +o.dur || 0, vol: d.music && d.music.vol != null ? d.music.vol : 0.15 }; save(); toast('🎵 ' + d.music.name); if (edOpen()) { ED.sel = { t: 'mu' }; edRefresh(); } updateLive(); return; }   // 🎵 0.23.0 the video's music
    P.music = { path: o.path, name: o.name || 'music', dur: +o.dur || 0, vol: P.music && P.music.vol != null ? P.music.vol : 0.15 }; save();
    if (!$('editor').hidden) { if (eTab === 'studio' && $('mixPanel')) { stMixPaint(); stMusicSync(); } else renderEditor(); } toast('🎵 ' + P.music.name);
  },
  onVoPerm(ok) { toast(ok ? '🎙 Mic ရပြီ — 🎙 ပြန်နှိပ်ပြီး ပြောပါ' : '⚠ Mic ခွင့်မပြုရင် အသံ သွင်းလို့ မရဘူး'); },
  onVosFile(path, ok) {
    // 0.3.1: the take ended by itself (mic taken by a call / another app) while the page still shows ● REC →
    // stop here: the line on the canvas keeps what was said (as ⏹), nothing stays stuck in REC
    if (VS.rec && VS.file === path) {
      const P = cur(), t0 = +call('vosStop'), t = isFinite(t0) && t0 > 0 ? t0 : vosPos();   // (vosStop: the screen may sleep again)
      VS.rec = false; VS.pause = false; clearInterval(VS.tick);
      const id = ok && P ? vosCommit(P, t) : ''; if (id) vosProcess(P, [id]);
      save(); if (VS.open) vosPaint();
      toast(ok ? '⚠ Mic ရပ်သွားတယ် — သွင်းပြီးသား ကျန်တယ် · 🎙 ပြန်နှိပ်ပြီး ဆက်ပါ' : '⚠ ဒီ take မရဘူး (တိုလွန်း / mic) — 🎙 ပြန်သွင်းပါ');
      return;
    }
    if (!ok) toast('⚠ ဒီ take မရဘူး (တိုလွန်း / mic) — ↶ Undo ပြီး ပြန်သွင်းပါ');
  },
  onVosProgress(n, total) { VS.itemT0 = Date.now(); },
  /** 🅶 the talk (from the in-app site or a file) · the Flow clips · the render */
  onDhammaAudio(o) {
    if (!o) return; if (o.err || !o.path) { toast('⚠ ဒီ အသံဖိုင်ကို ဖွင့်လို့ မရဘူး'); return; }
    let P = cur(); if (!hasDh(P)) { P = S.projects.find(isDhamma) || P; if (!isDhamma(P)) { const Q = makeProject(); S.projects.unshift(Q); dhammaSetup(Q); P = Q; } openProject(P.id); }
    dhSetAudio(P, o);
  },
  /** ⬇ 0.19.0 a talk the Download Center finished for a 🅶 project (even when you were somewhere else) */
  onDhammaDl(r) {
    if (!r || !r.info || !r.info.path) return; const P = proj(r.pid); call('dlUsed', r.id); if (!P) return;
    dhState(P); P.flow = 'dhamma'; dhSetAudio(P, r.info);
    if (cur() !== P) toast('🎧 ' + String(r.info.name).slice(0, 40) + ' — ' + P.name + ' ထဲ ရောက်ပြီ');
  },
  onDownloads(list) { dlUpdate(list); },
  /** 📚 0.24.0 a download started on the bookshelf → ⬇ Downloads (📚) with its % · a PDF opens in 📖 when it is done */
  onBookDl(id) { VB.isOpen() && VB.close(); dlLoad(); DLS.f = 'file'; DLS.watch = String(id || ''); dlOpen();
    const o = DLS.list.find(x => x.id === DLS.watch); if (o && o.state === 'done' && pdfIs(o)) setTimeout(() => dlWatchDone(o), 300); },
  /** 📖 a page drawn by the phone */
  onPdfPage(o) { pdfGot(o); },
  /** 📖 the book's voice made into one file for its video */
  onBookAudio(o) { const P = cur(); if (!o || !o.path || !isBook(P)) return; dhState(P).vid = 1; dhSetAudio(P, o); },
  openDownloads() { dlOpen(); },
  /** 🔤 your own font (.ttf / .otf) → this project's font list · used at once */
  onDhammaFont(o) {
    const P = cur(); if (!hasDh(P) || !o) return; if (o.err || !o.path) { toast('⚠ ဒီ font ကို ဖွင့်လို့ မရဘူး (.ttf / .otf)'); return; }
    const d = dhState(P), key = 'u' + String(o.name).replace(/[^a-z0-9]/gi, '').slice(0, 20) + (d.fonts.length + 1);
    d.fonts = d.fonts.filter(f => f.path !== o.path).concat([{ key, name: String(o.name).replace(/\.(ttf|otf)$/i, ''), path: o.path }]).slice(-6); d.tf = key; save();
    dhFontLoad(P, key).then(ok => { toast(ok ? '🔤 ' + o.name + ' ထည့်ပြီ' : '⚠ ဒီ font မရဘူး'); updateLive(); });
  },
  onDhammaClips(arr) {
    const P = cur(); if (!hasDh(P) || !Array.isArray(arr)) return; if (!arr.length) { toast('⚠ မရပါ (mp4 video / jpg · png ပုံ ရွေးပါ)'); return; }
    const d = dhState(P); d.clips = d.clips.concat(arr.map(c => ({ path: c.path, name: c.name, sec: +c.sec || 8, w: c.w, h: c.h, img: !!c.img }))).slice(-8); d.out = null; d.open = 4; save();
    const ni = arr.filter(c => c.img).length, nv = arr.length - ni;
    bot(`🎬 ${nv ? `Video ${nv} ခု` : ''}${nv && ni ? ' + ' : ''}${ni ? `🖼 ပုံ ${ni} ခု` : ''} ထည့်ပြီ (စုစုပေါင်း ${d.clips.length})`, null, { type: 'dhamma' }, P);
  },
  onDhamma(p) {
    if (!DHJ.pid) return; DHJ.pct = Math.max(0, Math.min(100, +p.pct || 0)); DHJ.text = p.text || '';
    document.querySelectorAll('.dhBarI').forEach(b => { b.style.width = DHJ.pct.toFixed(1) + '%'; });
    document.querySelectorAll('.dhTxt').forEach(t => { t.textContent = DHJ.text; });
    document.querySelectorAll('.dhPct').forEach(t => { t.textContent = Math.floor(DHJ.pct) + '%'; });
    document.querySelectorAll('.dhEta').forEach(t => { t.textContent = dhEta(); });
    if (S.cur === DHJ.pid) $('pSub').textContent = headSub(cur());
  },
  onDhammaDone(r) {
    const P = proj((r && r.pid) || DHJ.pid) || cur(); DHJ.pid = ''; if (N) call('dhammaAck'); if (!P) return; const d = dhState(P);
    if (r && r.ok) { d.out = { path: r.path, sec: +r.sec || 0, mb: r.mb || 0 }; save(); bot(`✅ တရားတော် video ထွက်ပြီ · ${hms(r.sec)} · ${r.mb} MB 🙏`, [ch('▶ ကြည့်', 'dh_open', true), ch('💾 Gallery သိမ်း', 'dh_save'), ch('📤 Share', 'dh_share'), ch('🖼 Thumbnail', 'dh_thumb')], null, P); }
    else if (r && r.error === 'cancelled') { bot('⏹ ရပ်လိုက်ပြီ', null, null, P); }
    else bot('⚠ Video မထွက်ဘူး — ' + String(r && r.error || '').slice(0, 160), [ch('↻ ပြန်ထုတ်', 'dh_render', true)], null, P);
    updateLive(); renderHead();
  },
  /** 📁 the picked AI voice: {path, name, sec, pauses} → cut line by line */
  onVoiceFile(o) {
    if (!o) return;
    const P = proj(VIMP.pid) || cur(), i = VIMP.i;
    if (o.err || !o.path) { toast('⚠ ဒီဖိုင်ကို ဖွင့်လို့ မရဘူး — mp3 / m4a / wav ရွေးပါ'); return; }
    const L = vosLines(P, i); if (!P || !L.length) return;
    const sp = PL.splitByPauses(vimpWeights(L), +o.sec, o.pauses || []);
    P.parts[i].vimp = { path: o.path, name: o.name || 'voice', sec: +o.sec, sp, t: Date.now() };
    vimpApply(P, i);
    if (cur() === P) bot(`📁 ${isBook(P) ? '' : 'Part ' + (i + 1) + ' · '}AI အသံ ${C.mmss(+o.sec)} ကို ${L.length} ကြောင်း ခွဲပြီ`, null, { type: 'vimp', i }, P);
  },
  onVosBuilt(res) {
    const P = proj(VS.pid) || cur(); if (!P) return;
    const v = vosState(P); let bad = 0;
    (res || []).forEach(x => {
      const id = String(x.id), [i, key] = vosSplit(id), p = P.parts[i], sent = VS.sent[id] || '';
      delete VS.work[id];
      const s = vosSeg(P, i, key); if (!p || !s || !sent.startsWith(vosSig(s) + '|')) return;   // read again since → this one is old
      if (!x.ok) { bad++; return; }
      const pre = sent.slice(vosSig(s).length + 1), old = p.rec && p.rec[key], sig = vosSig(s);
      p.rec = p.rec || {};
      const fx = old && old.sig === sig ? Object.assign({}, old.fx || {}) : {};
      if (pre && x.fx) fx[pre] = { path: x.fx, sec: +x.fxSec };
      p.rec[key] = { text: s.text, raw: s.file, sig, path: x.path, sec: +x.sec, tempo: +x.tempo || 1, pauses: Array.isArray(x.pauses) ? x.pauses : [], fx };
    });
    P.voFx = v.preset || ''; save();
    if (!VS.open) updateLive();
    if (bad) toast(`🎙 ${bad} ကြောင်း အသံ မကြားရဘူး — ↶ Undo ပြီး ပြန်ဖတ်ပါ`);
    if (VS.renderAfter && !Object.keys(VS.work).length) { const ra = VS.renderAfter; VS.renderAfter = null; const RP = proj(ra.pid); if (RP) { if (VS.open) vosClose(); renderPlan(RP, ra.list); } return; }
    if (VS.finish && !Object.keys(VS.work).length) { vosFinish(); return; }
    if (VS.open) vosPaint();
  },
  onVosPreview(ok, path) {
    VS.prev = false; if (VS.open) vosPaint();
    const a = $('vosAudio'); if (!ok || !a) { if (!ok) toast('⚠ နားထောင်လို့ မရဘူး'); return; }
    a.src = stVoiceUrl(path); a.play().catch(() => {}); window.__vosHeard = path;
  },
  onVoSaved(ok, where) { toast(ok ? `💾 ${where}` : where === 'permission' ? '⚠ Storage ခွင့်ပြုချက် လိုတယ်' : '⚠ MP3 သိမ်းလို့ မရဘူး'); },
  onAiSaved(i, ok, where) {
    const P = saveJob ? proj(saveJob.pid) : cur(); saveJob = null; if (!P) return;
    const auto = P.autoSave === i; if (auto) { P.autoSave = null; save(); }
    if (ok && P.parts[i]) {
      P.parts[i].saved = true; P.pcur = i; save();
      // 0.3.2 part 2 …: the same Gemini chat — 🚀 opens Gemini (it comes back on the last chat) · 📝 the full prompt for a new chat
      if (sameChat(P, i)) bot(`${auto ? '➡ ' : ''}💾 ${where}\n📋 Part ${i + 1} prompt ကော်ပီပြီး\n💬 Gemini chat အဟောင်းထဲမှာပဲ ဖိုင်တင် → paste → ပို့ပါ။ အဖြေကို ကော်ပီပြီး 📋 နှိပ်ပါ`,
        [ch('🚀 Gemini ဖွင့်', 'open_gemini', true), ch('📋 AI အဖြေ Paste', 'paste_reply'), ch('📝 Prompt ပြန်ကူး', 'copy_prompt'), ch('📝 chat အသစ် (အပြည့်)', 'copy_full:' + i)], null, P);
      else bot(`💾 ${where} · 📋 Prompt ကော်ပီပြီး`, [ch('📋 AI အဖြေ Paste', 'paste_reply', true), ch('📝 Prompt ပြန်ကူး', 'copy_prompt'), ch('🚀 Gemini ဖွင့်', 'open_gemini')], null, P);
    } else bot(where === 'permission' ? '⚠ Storage ခွင့်ပြုချက် လိုတယ်' : where === 'nofile' ? '✂ ဖိုင် အရင်လုပ်ပါ' : '⚠ သိမ်းလို့ မရဘူး', [ch(where === 'nofile' ? '✂ AI ဖိုင်လုပ်' : '💾 ပြန်သိမ်း', where === 'nofile' ? 'make_ai' : 'save_ai', true)], null, P);
    if (P === cur()) updateLive();
  },
  onBuild(p) {
    if (!buildPid) return;
    buildPct = Math.max(0, Math.min(100, p.pct)); buildText = p.text || '';
    if (S.cur !== buildPid) return;
    document.querySelectorAll('#chat .rbig').forEach(e => e.textContent = Math.floor(buildPct) + '%');
    document.querySelectorAll('#chat .rsmall').forEach(e => e.textContent = buildText);
    document.querySelectorAll('#chat .rarc').forEach(e => e.setAttribute('stroke-dashoffset', (ARC * (1 - buildPct / 100)).toFixed(1)));
    $('pSub').textContent = stepText(cur());
  },
  onBuildDone(r) {
    const P = proj(buildPid) || cur(); buildPid = null; S.buildPid = ''; clearTimeout(stopSure); stopSure = 0;
    const joined = (buildMeta || S.buildMeta || {}).join;              // 0.3.2 🔗 the parts joined (🎞 side panel)
    if (r.ok) {
      const meta = buildMeta || S.buildMeta || { lines: [] };
      P.out = { sec: r.sec, mb: r.mb, name: r.name, codec: r.codec, test: !!meta.test, part: meta.part };
      P.sync = { at: Date.now(), test: !!meta.test, part: meta.part, lines: (r.pieces || []).map((pc, k) => Object.assign({}, meta.lines[k] || {}, { src: pc.src, slow: pc.slow, over: !!pc.over, out: pc.out })) };
      if (!meta.test) P.stage = 'done';
      save();
      if (meta.test && !(meta.lines || []).length && P.parts[meta.part]) {
        const old = P.parts[meta.part].video;                      // 0.3.2: a part made again → its old file goes (it is replaced)
        if (old && old.name && old.name !== r.name) call('deleteOutput', old.name);
        P.parts[meta.part].video = { name: r.name, sec: r.sec, mb: r.mb, codec: r.codec, at: Date.now() }; save();
      }
      if (meta.test && !(meta.lines || []).length) {
        const nx = autoNextOf(P, meta.part), nv = P.parts.filter(q => q.video).length;
        bot(`🎬 Part ${meta.part + 1} ရပြီ · ${C.mmss(r.sec)} — ▶ ကြည့်ပါ${nv > 1 ? `\n🎞 ပြီးတဲ့ အပိုင်း ${nv} ခု — ညာဘက်အစွန်းကနေ ဆွဲထုတ်ပြီး ကြည့် / ပေါင်း` : ''}`,
          [ch('▶ ကြည့်', 'play', true), ch('🎞 အပိုင်းများ', 'parts_panel'), ch('✏️ ပြင်', 'edit_part:' + meta.part), ch('⏮ အဆင့်', 'steps:' + meta.part)]
            .concat(!autoNextOn(P) ? [ch('➡ နောက်တစ်ပိုင်း', 'next_part')] : nx < 0 && nv > 1 ? [ch(`🔗 ${nv} ပိုင်း ပေါင်းမယ်`, 'parts_panel:join', true)] : []), null, P);
        if (nx < 0 && nv > 1 && nv >= P.parts.length) bot(`🎉 Part ${P.parts.length} ပိုင်းလုံး Video ရပြီ!\n🔗 "ပေါင်းမယ်" နှိပ် → အပိုင်းတွေ အစဉ်လိုက် ✓ ပြီးသား → 🔗 ပေါင်း → ဇာတ်ကား တစ်ကားလုံး video တစ်ခုထဲ ရမယ်`, [ch(`🔗 ${nv} ပိုင်း ပေါင်းမယ်`, 'parts_panel:join', true), ch('🎞 အပိုင်းများ', 'parts_panel')], null, P);
        autoNext(P, meta.part);
      }
      else if (meta.test) bot(`🧪 Part ${meta.part + 1} · ${C.mmss(r.sec)}`, [ch('▶ ကြည့်', 'play', true), ch('🎬 အကုန်ထုတ်', 'render'), ch('✏️ ပြင်', 'edit_part:' + meta.part)], { type: 'sync' }, P);
      else if (joined) {
        P.joined = { parts: joined, name: r.name, at: Date.now() }; save();
        bot(`🎉 🔗 Part ${joined.map(k => k + 1).join(' + ')} ပေါင်းပြီး! ${C.mmss(r.sec)} · ${r.mb} MB`, [ch('▶ ကြည့်', 'play', true), ch('💾 Gallery သိမ်း', 'save_out'), ch('📤 Share', 'share_out'), ch('🎞 အပိုင်းများ', 'parts_panel')], null, P);
      }
      else {
        const left = partsLeft(P);
        if (left.length) bot(`🎉 Video ရပြီ! ${C.mmss(r.sec)} · ${r.mb} MB\n➡ Part ${left.map(k => k + 1).join(', ')} မလုပ်ရသေးဘူး — ဆက်လုပ်ပြီး နောက်ဆုံးမှ 🔗 ပေါင်းမယ်`, [ch(`➡ Part ${left[0] + 1} ဆက်လုပ်`, 'next_part', true), ch('▶ ကြည့်', 'play'), ch('💾 Gallery', 'save_out')], null, P);
        else bot(`🎉 Recap ရပါပြီ! ${C.mmss(r.sec)} · ${r.mb} MB`, [ch('💾 Gallery သိမ်း', 'save_out', true), ch('📤 Share', 'share_out'), ch('🆕 နောက်တစ်ကား', 'new_project')], null, P);
        if (P.sync.lines.length) bot('', null, { type: 'sync' }, P);
      }
      buildMeta = null; S.buildMeta = null;
    } else { buildMeta = null; S.buildMeta = null; }
    if (r.ok) {} else if (joined && r.error === 'cancelled') bot('✕ ပေါင်းတာ ရပ်ပြီး', [ch('🔗 ပြန်ပေါင်း', 'parts_panel:join', true)], null, P);
    else if (joined) bot('⚠ 🔗 ပေါင်းလို့ မရဘူး\n' + String(r.error || '').slice(-300), [ch('🎞 အပိုင်းများ', 'parts_panel', true)], null, P);
    else if (r.error === 'cancelled') bot('✕ ရပ်ပြီး — ပြန်ထုတ်ရင် ပြီးပြီးသား အပိုင်း ပြန်မလုပ်ဘူး', [ch('🎬 ပြန်ထုတ်', 'render_go', true)], null, P);
    else if (r.error === 'video') bot('⚠ Video ဖိုင် ဖွင့်လို့ မရဘူး — ပြန်ရွေးပါ', [ch('🎬 Video ပြန်ရွေး', 'pick_video', true)], null, P);
    else bot('⚠ Recap မထွက်ဘူး\n' + String(r.error || '').slice(-400), [ch('🎬 ပြန်ထုတ်', 'render_go', true), ch('🧹 ရှင်းပြီး ပြန်စမ်း', 'clean')], null, P);
    saveNow();
    if (P === cur()) { updateLive(); renderEditor(); }
  },
  onSaved(ok, where) {
    if (window.ZippyVE && window.ZippyVE.takeSaved(ok, where)) return;          // 🎞 0.25.0 the editor's 💾
    if (window.__dhOut === 'dh_save' && cur() && (isDhamma(cur()) || isBook(cur()))) { window.__dhOut = ''; const P = cur();      // 💾 0.24.5 🅶 / 📖
      bot(ok ? `💾 ${where} မှာ သိမ်းပြီး ✨ Gallery ထဲ ကြည့်လို့ရပြီ` : (where === 'permission' ? '⚠ သိမ်းခွင့် မပေးထားဘူး' : '⚠ သိမ်းလို့ မရဘူး'),
        ok ? [ch('▶ ကြည့်', 'dh_open'), ch('📤 Share', 'dh_share')] : [ch('💾 ပြန်သိမ်း', 'dh_save', true)], null, P); return; }
    const L = partsLeft(cur()); bot(ok ? `💾 ${where} မှာ သိမ်းပြီး ✨ Gallery ထဲ ကြည့်လို့ရပြီ` : '⚠ သိမ်းလို့ မရဘူး', ok ? [ch('📤 Share', 'share_out')].concat(L.length ? [ch(`➡ Part ${L[0] + 1} ဆက်လုပ်`, 'next_part', true)] : [ch('🆕 နောက်တစ်ကား', 'new_project')]) : [ch('💾 ပြန်သိမ်း', 'save_out', true)]); },
  onPreview(ok, what) { previewing = ok && what === 'play'; if (!previewing) hearing = ''; if (!ok) toast('⚠ အသံ မရဘူး — internet စစ်ပါ'); renderEditor(); updateLive(); },
  onLinePreview() {},
  /** v0.0.1 🎙 one line's voice is ready (id = project:part:line) */
  onVoice(id, ok, sec, path) {
    const [pid, pi, key] = String(id).split(':'), P = proj(pid), p = P && P.parts[+pi];
    if (ok && p && p.plan && keyText(p, key) !== '') { p.pv = p.pv || {}; p.pv[key] = { sec: +sec, path, text: voicing && voicing.texts[id] || keyText(p, key), voice: P.voice, rate: P.rate, pitch: P.pitch || 0 }; save(); }
    else if (!ok && voicing) { voicing.fail = (voicing.fail || 0) + 1; voicing.why = path; }
    if (voicing) { voicing.done++; const nx = voicing.order[voicing.done]; voicing.step = nx ? { id: nx, attempt: 1, frac: 0 } : null; }   // the next line is shown at once
    if (P === cur()) { renderEditor(); updateLive(); }
  },
  /** 🎙 the line being made: k of n · attempt · audio bytes so far (≈ 6000 a second) */
  onVoiceStep(id, k, n, attempt, bytes, state, wait) {
    if (!voicing) return;
    const [pid, pi, key] = String(id).split(':'), P = proj(pid), p = P && P.parts[+pi];
    const exp = Math.max(1, C.narrSeconds(voicing.texts[id] || (p ? keyText(p, key) : ''), P ? P.rate : 0) * 6000);
    voicing.step = { id, attempt, frac: bytes / exp, state: state || 'run', wait: +wait || 0, at: Date.now() };
    vsPaint();
  },
  onVoicesDone(stopped) {
    clearInterval(vsTick);
    const fail = voicing && voicing.fail || 0, why = voicing && voicing.why || '', left = voicing ? voicing.total - voicing.done : 0;
    voicing = null; renderEditor(); updateLive();
    const vc = voiceChat; voiceChat = null;
    const Pv = vc ? proj(vc.pid) : cur(), iv = vc ? vc.i : Pv.pcur;
    if (stopped || left > 0) {
      bot(`⏸ 🎙 ရပ်ထားတယ် — ${voicing === null ? '' : ''}ရပြီးသား အသံတွေ ကျန်တယ် · ↻ နှိပ်ရင် ကျန်တာပဲ ဆက်လုပ်မယ်`,
        [ch('↻ ဆက်ထုတ်', 'plan_voice:' + iv, true), ch('⏮ အဆင့်', 'steps:' + iv), ch('✏️ ပြင်', 'edit_part:' + iv)], null, Pv);
      return;
    }
    if (fail) {
      // v0.0.4: the ones that worked are kept — ↻ makes only the missing ones
      bot(`⚠ 🎙 အသံ ${fail} ခု မရဘူး${/^lib:/.test(why) ? ' — Edge TTS က လက်မခံဘူး (' + why.slice(4, 80) + ')' : /^io:/.test(why) ? ' — ' + why.slice(3, 80) : why === 'ssl' || why === 'net' ? ' — internet မရဘူး' : ' (' + why + ')'}\nရပြီးသားတွေ ကျန်တယ် — ↻ နှိပ်ရင် ကျန်တာပဲ ထပ်လုပ်မယ်`,
        [ch('↻ ကျန်တာ ပြန်ထုတ်', 'plan_voice:' + iv, true), ch('⏮ အဆင့်', 'steps:' + iv), ch('✏️ ပြင်', 'edit_part:' + iv)], null, Pv);
      return;
    }
    if (vc) { if (Pv) voicesReady(Pv, vc.i); } else toast('🎙 အသံ ပြီးပြီ — ▶ နဲ့ ကြည့်ပါ');
  },
  onPlan(kind, arg) {
    document.querySelectorAll('.pln.now').forEach(x => x.classList.remove('now'));
    if (kind === 'line') { planNow = +arg; const el = document.querySelector(`.pln[data-k="${arg}"]`); if (el) el.classList.add('now'); }
    else planNow = -1;
    if (kind === 'error') toast('▶ ဖွင့်လို့ မရပါ: ' + arg);
  },
  startReal() { const P = cur(); if (P && !P.video && !(P.parts || []).length) { chooseFlow(P, 'real'); return; } const Q = makeProject({ flow: 'real' }); S.projects.unshift(Q); openProject(Q.id); saveNow(); },
  onPauses(file, arr) { try { RecapFx.setPauses(file, arr); } catch (e) {} },
  back() {
    if (!$('intro').hidden) return 'handled';                       // 🎬 0.4.0 the intro plays out
    if (window.VE && window.VE.isOpen()) { window.VE.back(); return 'handled'; }   // 🎞 0.25.0 Video Editor
    if (BUY.open) { buyClose(); return 'handled'; }                 // 🛒 0.5.0 buy page
    if (VB.isOpen()) { VB.back(); return 'handled'; }              // 📺 0.6.0 Movie Box
    if (edOpen()) { if ($('ov').classList.contains('open')) { closeSheet(); return 'handled'; } if (ED.play) { edStop(); edDraw(); return 'handled'; } edClose(); return 'handled'; }   // 🎬 0.20.0 Edit
    if (RD.open && !VS.open) { rdClose(); return 'handled'; }        // 📖 0.24.0 the PDF reader
    if (DLS.open) { if ($('ov').classList.contains('open')) { closeSheet(); return 'handled'; } dlClose(); return 'handled'; }   // ⬇ 0.19.0 Downloads
    if (PO.open) { if ($('poBusy') && !$('poBusy').hidden) return 'handled'; poClose(); return 'handled'; }   // 🖼 0.6.0 Poster
    if (!$('login').hidden) return 'exit';                          // 🔑 no key → the app closes
    if (VS.open) { vosBack(); return 'handled'; }                   // 🎙 0.1.9 Voice Over Studio
    if (GAL.open) { galClose(); return 'handled'; }                 // 🖼 0.2.3 Gallery
    if (PP.open) { ppClose(); return 'handled'; }                   // 🎞 0.3.2 the finished parts
    if ($('ov').classList.contains('open')) { closeSheet(); return 'handled'; }
    if ($('drawerRoot').innerHTML) { closeDrawer(); return 'handled'; }
    if (!$('plus').hidden) { $('plus').hidden = true; return 'handled'; }
    if ($('fake')) { stopFake(); return 'handled'; }
    if ($('trim') && !$('trim').hidden) { closeTrim(); return 'handled'; }
    if (!$('editor').hidden) { if (ST.playing) { stPause(); return 'handled'; } closeEditor(); return 'handled'; }
    return 'exit';
  }
};

/* ───────── 📁 0.15.0 an AI voice made outside (VoicerTool · ElevenLabs · any TTS) → this part's line voices ─────────
   ① 📋 the part's words in order (one paragraph per line) → ② make ONE mp3 in VoicerTool (opens inside the app · ⬇ Download/Zippy_Cut_Pro)
   → ③ 📁 pick it: the phone reads it as a 🎙 Studio take and finds its quiet moments · plan_core.splitByPauses cuts it
   line by line at the pauses (longer pause = a new line) · every line is cleaned like a 🎙 Studio line → the edit plan · Fair use ·
   captions go on as with the app's own voices · ⚠ unsure cuts are marked · ⏪ ⏩ moves a cut to the pause before / after */
const VIMP = { pid: '', i: 0 }, VOICER_URL = 'https://voicertool.com/';
const vimpWeights = L => L.map(x => Math.max(2, C.syllables(x.text) + 0.4 * (String(x.text).match(/[A-Za-z0-9]+/g) || []).length));
const vimpText = (P, i) => vosLines(P, i).map(x => String(x.text).trim()).join('\n\n');
function vimpOpen(P, i) {
  const L = vosLines(P, i); if (!L.length) { toast(isBook(P) ? '📖 Script အရင်ထည့်ပါ' : '📥 AI အဖြေ အရင်ထည့်ပါ'); return; }
  const n = vimpText(P, i).length, lab = isBook(P) ? ((P.parts[i] && P.parts[i].title) || 'အခန်း ' + (i + 1)) : 'Part ' + (i + 1);
  sheet(`📁 AI အသံဖိုင် · ${lab}`, `<div class="vmHow">
    <div class="vmStep"><b>1</b><div><b>📋 စာ ကူးမယ်</b><small>${L.length} ကြောင်း · စာ ${n.toLocaleString()} လုံး · တစ်ကြောင်းကို စာပိုဒ်တစ်ပိုဒ်</small></div><button class="btn sm gold" data-do="vimp_copy:${i}">📋</button></div>
    <div class="vmStep"><b>2</b><div><b>🎙 AI အသံ ထုတ်မယ်</b><small>VoicerTool (app ထဲမှာ ဖွင့်) ဒါမှမဟုတ် ကြိုက်တဲ့ AI အသံ app · <b>mp3 တစ်ဖိုင်တည်း</b>${n > 5000 ? ' · ၅၀၀၀ လုံးကျော်ရင် ပိုင်းထုတ်ပြီး ပေါင်းပါ' : ''}</small></div><button class="btn sm" data-do="vimp_web:${i}">↗</button></div>
    <div class="vmStep"><b>3</b><div><b>📁 အသံဖိုင် ရွေးမယ်</b><small>app က အသံ ရပ်တဲ့နေရာတွေနဲ့ တစ်ကြောင်းချင်း ဖြတ်ပေးမယ်</small></div><button class="btn sm gold" data-do="vimp_pick:${i}">📁</button></div>
    <p class="small mute">⚠ စာကို မပြင်ဘဲ အစဉ်အတိုင်း ဖတ်ခိုင်းပါ · စာကြောင်းကြား ရပ်တာ (paragraph) ရှိရင် ပိုမှန်တယ်</p></div>`, [{ label: 'ပိတ်' }]);
  $('shBody').querySelectorAll('[data-do]').forEach(b => { b.onclick = () => { const d = b.dataset.do; if (d.startsWith('vimp_pick') || d.startsWith('vimp_web')) closeSheet(); act(d); }; });
}
function vimpCopy(P, i) {
  const t = vimpText(P, i); if (!t) return;
  if (N) call('copyText', t); else { try { navigator.clipboard.writeText(t).catch(() => {}); } catch (e) {} window.__clip = t; toast('📋 ကော်ပီပြီး'); }
}
function vimpWeb(P, i) { vimpCopy(P, i); if (!call('openWeb', VOICER_URL, 'VoicerTool') && !N) toast('🎙 (preview) VoicerTool'); window.__vimpWeb = VOICER_URL; }
function vimpPick(P, i) {
  VIMP.pid = P.id; VIMP.i = i; window.__vimpW = vimpWeights(vosLines(P, i));      // (the PC preview's pretend file uses it)
  if (!N) { toast('📱 ဖုန်း app ထဲမှာပဲ ဖိုင်ရွေးလို့ရတယ်'); return; }
  call('pickVoiceFile');
}
function vimpApply(P, i) {
  const p = P.parts[i], m = p && p.vimp; if (!m) return;
  const L = vosLines(P, i), v = vosState(P), ids = [];
  L.forEach((x, k) => { const pc = m.sp.pieces[k]; if (!pc) return; const id = vosId(i, x.key), old = vosSeg(P, i, x.key);
    if (old && old.file === m.path && old.a === pc[0] && old.b === pc[1] && vosReady(P, i, x.key)) return;      // ⏪ ⏩: only the two lines that moved
    v.segs[id] = { file: m.path, a: pc[0], b: pc[1], text: keyText(p, x.key), imp: 1 }; ids.push(id); });
  save(); vosProcess(P, ids);
}
function vimpCardHtml(P, i) {
  const p = P.parts && P.parts[i], m = p && p.vimp; if (!m) return '<div class="card"><div class="small mute">📁 အသံဖိုင် မရှိတော့ပါ</div></div>';
  const L = vosLines(P, i), bad = m.sp.sure.filter(x => !x).length, busy = L.some(x => VS.work[vosId(i, x.key)]), rd = L.filter(x => vosReady(P, i, x.key)).length;
  const rows = L.map((x, k) => { const pc = m.sp.pieces[k] || [0, 0], ok = k >= m.sp.sure.length || m.sp.sure[k];
    return `<div class="vmRow${ok ? '' : ' warn'}"><b>${k + 1}</b><span>${esc(String(x.text).slice(0, 46))}</span><small>${C.mmss(pc[1] - pc[0])}</small>
      <button class="btn sm" data-do="vimp_play:${i}:${k}" aria-label="Play">▶</button>${k < L.length - 1 ? `<button class="btn sm" data-do="vimp_nudge:${i}:${k}:-1" title="စောစော ဖြတ်">⏪</button><button class="btn sm" data-do="vimp_nudge:${i}:${k}:1" title="နောက်မှ ဖြတ်">⏩</button>` : '<i></i><i></i>'}</div>`; }).join('');
  return `<div class="card vmc"><div class="ch"><b>📁 ${esc(String(m.name).slice(0, 26))}</b><span class="small dim">${C.mmss(m.sec)} → ${L.length} ကြောင်း</span></div>
    <div class="small ${bad ? 'warnT' : 'mute'}">${busy ? `⏳ တစ်ကြောင်းချင်း ပြင်နေတယ် · ${rd}/${L.length}` : bad ? `⚠ ${bad} နေရာ မသေချာ — ▶ နားထောင်ပြီး ⏪ ⏩ နဲ့ ပြင်ပါ` : `✓ ${rd}/${L.length} ကြောင်း · ▶ နားထောင်ကြည့်ပါ`} · ⏪ ⏩ = ဒီစာကြောင်း ဆုံးတဲ့နေရာ</div>
    <div class="vmRows">${rows}</div>
    <div class="row"><button class="btn sm" data-do="vimp:${i}">📁 ဖိုင်ပြောင်း</button><button class="btn sm" data-do="vimp_off:${i}">${isBook(P) ? '✕ ဖြုတ်' : '🗣 TTS ပြန်သုံး'}</button>${isBook(P) ? '' : `<button class="btn sm" data-do="edit_part:${i}">🎬 Studio</button>`}</div></div>`;
}
function vimpPlay(P, i, k) {
  const L = vosLines(P, i), x = L[k]; if (!x) return;
  const r = vosReady(P, i, x.key); if (!r) { toast('⏳ ပြင်နေတုန်း — ခဏနေ ▶ ပြန်နှိပ်ပါ'); return; }
  const pre = vosState(P).preset, path = pre && r.fx && r.fx[pre] ? r.fx[pre].path : r.path;
  const a = window.__vimpAudio || (window.__vimpAudio = new Audio()); a.src = stVoiceUrl(path); a.play().catch(() => {}); window.__vimpPlayed = path;
}
/** 🗣 back to the app's own voices for this part (tap twice) · the 📁 file's lines leave the project */
function vimpOff(P, i) {
  const p = P.parts[i], m = p && p.vimp; if (!m) return;
  if (VIMP.offArm !== P.id + '|' + i) { VIMP.offArm = P.id + '|' + i; toast('⚠ 📁 အသံ ဖြုတ်မလား? ထပ်နှိပ်ပါ'); setTimeout(() => { VIMP.offArm = ''; }, 3000); return; }
  VIMP.offArm = ''; const v = vosState(P);
  vosLines(P, i).forEach(x => { const id = vosId(i, x.key), sg = v.segs[id]; if (sg && sg.file === m.path) delete v.segs[id]; if (p.rec && p.rec[x.key] && p.rec[x.key].raw === m.path) delete p.rec[x.key]; });
  delete p.vimp; save(); updateLive();
  toast(isBook(P) ? '✕ 📁 အသံ ဖြုတ်ပြီး' : '🗣 App ရဲ့ TTS အသံ ပြန်သုံးမယ် — ④ 🎙 နှိပ်ပြီး ထုတ်ပါ');
}
function vimpNudge(P, i, k, d) {
  const p = P.parts[i], m = p && p.vimp; if (!m) return;
  const nx = PL.nudgeCut(m.sp, k, d < 0 ? -1 : 1); if (!nx) { toast(d < 0 ? '⏪ ဒီထက် စောတဲ့ ရပ်တဲ့နေရာ မရှိ' : '⏩ ဒီထက် နောက်ကျတဲ့ ရပ်တဲ့နေရာ မရှိ'); return; }
  m.sp = nx; vimpApply(P, i); updateLive();
  setTimeout(() => vimpPlay(P, i, k), 50);
}
/* ───────── 🎙 0.2.1 Voice Over Studio — "One click နောက်ခံစကားပြော Studio" · Powered by Thu Rain Nway Soe ─────────
   its own screen (🎙 next to ✏️ in the header · always there) · orange + charcoal · one screen, no scrolling
   📋 the chat's step-2 answer → lines to read (as for TTS) · the canvas shows ONE line (never the next one)
   🎙 Rec = one long take · Next ⏭ = "the line before ends here" · ⏹ Stop = this line ends (▶ hear it · ✓ OK)
   EVERY LINE, as soon as it is done (Next = OK · Stop → ✓ OK): the phone moves its marks to the nearest quiet moment
   (lines never overlap), cuts it out, takes the noise away, shortens the long pauses, makes it a little quicker if it
   is much longer than the edit plan's time for it (≤ 1.1× · Dub ≤ 1.25× to fit its place), adds the effect →
   it is that line's voice in the project at once (▶ and the 🎬 Studio play the cleaned one)
   ↶ Undo (Ctrl+Z): the last line / effect / paste back · ✨ effects in a side drawer, one tap, heard at once */
const VOS_FX = [['', '🎤 မူရင်း'], ['recap', '🎬 ရုပ်ရှင် Recap'], ['docu', '🌏 မှတ်တမ်းရုပ်ရှင်'], ['podcast', '🎧 Podcast'], ['studio', '🎙 Studio'],
  ['story', '📖 ပုံပြင်ပြော'], ['book', '📚 Audio Book'], ['news', '📰 သတင်း'], ['radio', '📻 ရေဒီယို'], ['trailer', '🔥 Trailer']];
const VS = { open: false, rec: false, pause: false, pt: 0, nav: false, file: '', a: 0, t0: 0, tick: 0, prev: false, done: null, drawer: false, splash: 0, work: {}, sent: {}, okWait: '', finish: false };
const vosFxName = v => (VOS_FX.find(x => x[0] === (v || '')) || VOS_FX[0])[1];
function vosState(P) { P.vos = P.vos || { pi: P.pcur || 0, k: 0, preset: '', segs: {}, undo: [] }; P.vos.segs = P.vos.segs || {}; P.vos.undo = P.vos.undo || []; return P.vos; }
/** this part's lines to read (narration + TALK, as the TTS reads them) */
function vosLines(P, i) { const p = P.parts && P.parts[i]; return p && p.plan ? planKeys(p).filter(x => String(x.text || '').trim()) : []; }
const vosId = (i, key) => i + '|' + key;
const vosSplit = id => { const s = String(id), c = s.indexOf('|'); return [+s.slice(0, c), s.slice(c + 1)]; };
const vosSig = s => s ? `${s.file}|${s.a}|${s.b}` : '';
/** a line's marks, while its text is still the same */
function vosSeg(P, i, key) { const v = vosState(P), s = v.segs[vosId(i, key)], p = P.parts[i]; return s && p && s.text === keyText(p, key) ? s : null; }
/** a line's cleaned voice in the project, made from exactly these marks (and with the chosen effect) */
function vosReady(P, i, key) {
  const s = vosSeg(P, i, key), p = P.parts[i], r = p && p.rec && p.rec[key], pre = vosState(P).preset || '';
  return s && r && r.sig === vosSig(s) && (!pre || (r.fx && r.fx[pre])) ? r : null;
}
function vosCount(P) {
  let rd = 0, all = 0, rec = 0;
  (P.parts || []).forEach((_, i) => vosLines(P, i).forEach(x => { all++; if (vosSeg(P, i, x.key)) rec++; if (vosReady(P, i, x.key)) rd++; }));
  return { rd, all, rec, work: Object.keys(VS.work).length };
}

function vosOpen() {
  const P = cur(); if (!P) return; vosState(P);
  if (!$('vos')) { const d = document.createElement('div'); d.id = 'vos'; d.hidden = true; document.body.appendChild(d); }
  VS.open = true; VS.done = null; VS.drawer = false; $('vos').hidden = false;
  vosRedoFx(P);                                                          // anything recorded but not cleaned yet → now
  if (S.vosSeen) { vosPaint(); return; }                                 // 🎙 the 5 s start: the first time only
  S.vosSeen = 1; save();
  const dur = window.__fast ? 0.3 : 5;
  $('vos').innerHTML = `<div class="vosSplash"><div class="vosMic">🎙</div><b>One click</b><span>နောက်ခံစကားပြော Studio</span>
    <div class="vosBar"><i id="vosSp" style="animation-duration:${dur}s"></i></div><em id="vosSpN">0%</em><small>Powered by <b>Thu Rain Nway Soe</b></small></div>`;
  const t0 = performance.now();
  clearInterval(VS.splash); VS.splash = setInterval(() => {
    const k = Math.min(1, (performance.now() - t0) / (dur * 1000)), n = $('vosSpN'); if (n) n.textContent = Math.round(k * 100) + '%';
    if (k >= 1) { clearInterval(VS.splash); if (VS.open) vosPaint(); }
  }, 50);
}
function vosClose() {
  if (VS.rec) vosStop(); vosFlush();
  clearInterval(VS.splash); VS.open = false; VS.drawer = false; if ($('vos')) $('vos').hidden = true;
  const a = $('vosAudio'); if (a) try { a.pause(); } catch (e) {}
  save(); renderHead();
  if (isBook(cur())) renderChat();                                       // 🅴 the book card shows the new ✓ count · 💾
}
/** Android ◀ */
function vosBack() { if (VS.drawer) { VS.drawer = false; vosPaint(); } else vosClose(); }

function vosPaint() {
  const P = cur(), box = $('vos'); if (!P || !box || !VS.open) return;
  const ow = $('vosPz'), keep = ow ? { pg: ow.dataset.pg, img: ow.querySelector('img') } : null;     // 📖 the page already drawn stays (no flash)
  const v = vosState(P), ps = parts(P), i = Math.max(0, Math.min(ps.length - 1, v.pi)); v.pi = i;
  const L = vosLines(P, i), k = Math.max(0, Math.min(Math.max(0, L.length - 1), v.k)); v.k = k;
  const ln = L[k], seg = ln ? vosSeg(P, i, ln.key) : null, id = ln ? vosId(i, ln.key) : '', ready = ln ? vosReady(P, i, ln.key) : null, n = vosCount(P);
  let body;
  if (VS.done) body = `<div class="vosDone"><div class="vosBig">✓</div><b>${VS.done.ok} ကြောင်း project ထဲ ရောက်ပြီ</b>
      <span>${esc(vosFxName(VS.done.preset))} · noise reduce · ဖြတ်ညှပ်ကပ် ပြီးသား</span>
      <div class="vosDoneB">${isBook(P) ? '' : '<button data-vo="editor">🎬 Studio မှာ ကြည့်</button>'}<button data-vo="mp3">💾 MP3</button><button data-vo="again">🎙 ဆက်သွင်း</button></div></div>`;
  else if (!L.length && isBook(P)) body = `<div class="vosDone"><div class="vosBig">📖</div><b>Script မထည့်ရသေးဘူး</b>
      <span>Chat ထဲက 🅴 Audio Book ကတ်မှာ script ထည့်ပြီး ✓ စာကြောင်းခွဲ နှိပ်ပါ</span><div class="vosDoneB"><button class="go" data-vo="close">📝 Script ထည့်မယ်</button></div></div>`;
  else if (!L.length) body = `<div class="vosDone"><div class="vosBig">📋</div><b>Chat အဆင့် ၂ — AI အဖြေကို ဒီမှာ Paste</b>
      <span>Part ${i + 1} · ကော်ပီထားတဲ့ AI အဖြေကို စာကြောင်းတွေ ဖြစ်အောင် ပြောင်းပေးမယ်</span><div class="vosDoneB"><button class="go" data-vo="paste">📋 Paste</button></div></div>`;
  else {
    const len = ln.text.length, fs = len <= 40 ? 27 : len <= 80 ? 23 : len <= 140 ? 19 : len <= 220 ? 16.5 : 14.5;
    const lab = isBook(P) ? (P.parts[i].title ? '📖 ' + P.parts[i].title.slice(0, 18) : '📖') : ln.key.includes('.') ? '💬 TALK' : ((P.parts[i].plan[+ln.key] || {}).letter || '');
    const st = VS.rec && VS.pause ? '<span class="vosPzT" id="vosRecT">⏸ PAUSE</span>' : VS.rec ? '<span class="vosRecT" id="vosRecT">● REC</span>'
      : !seg ? '<span class="dimv">မသွင်းရသေး</span>'
      : VS.work[id] ? `<span class="vosSt"><i class="vosWk">⏳ ပြင်နေတယ်</i><button class="vosPl" data-vo="play">▶</button></span>`
      : ready ? `<span class="vosSt"><i class="vosRd">✓ ပြင်ပြီး ${(+(ready.fx && ready.fx[v.preset] ? ready.fx[v.preset].sec : ready.sec)).toFixed(1)}s</i><button class="vosPl" data-vo="play">▶</button></span>`
      : `<span class="vosSt"><button class="vosPl" data-vo="play">▶</button><button class="vosOk" data-vo="ok" aria-label="Clean again">↻</button></span>`;
    const pg = vosPdfPg(P, i, ln.key);                                     // 📖 0.24.0 a PDF book: the page itself (zoom · move)
    body = `<div class="vosCv${VS.rec ? ' rec' : ''}${VS.pause ? ' pz' : ''}${pg != null ? ' pdf' : ''}">
      <div class="vosCvTop"><span>${pg != null ? '📄 စာမျက်နှာ ' + (pg + 1) + ' / ' + L.length : esc(lab) + ' · ' + (k + 1) + '/' + L.length}</span>${st}</div>
      ${pg != null ? `<div class="pzV vosPz" id="vosPz" data-pz="vos" data-pg="${pg}" data-ar="0.707"><div class="pzP"><img alt="" draggable="false"></div><div class="pzSpin">⏳</div></div>`
        : `<div class="vosLine" id="vosLine" style="font-size:${fs}px">${esc(ln.text)}</div>`}
      <div class="vosCvBot">${VS.rec && !VS.pause ? '<i class="vosLv"><b></b><b></b><b></b><b></b><b></b><b></b><b></b></i>' : ''}<span class="vosFxTag" data-vo="drawer">✨ ${esc(vosFxName(v.preset))}</span></div></div>`;
  }
  box.innerHTML = `<div class="vosTop"><button data-vo="close" aria-label="Back">←</button><b>🎙 နောက်ခံစကားပြော Studio</b>
      <button data-vo="drawer" aria-label="Effects">✨</button><button class="save" data-vo="finish"${n.rec && !VS.rec && !VS.done ? '' : ' disabled'}>✓ ပြီးပြီ</button></div>
    <div class="vosInfo">${ps.length > 1 ? `<span class="vosParts">${ps.map((_, m) => `<button data-vo="part" data-v="${m}" class="${m === i ? 'on' : ''}"${VS.rec ? ' disabled' : ''}>P${m + 1}</button>`).join('')}</span>` : '<span>Part 1</span>'}
      <span class="vosCnt${n.rd && n.rd === n.all ? ' ok' : ''}">${n.work ? `⏳ ${n.work} · ` : ''}✓ ${n.rd}/${n.all}</span></div>
    ${n.work ? `<div class="vosPg"><b id="vosPgT">🔇 နောက်ခံဆူညံသံတွေ ဖျောက်နေပါပြီ</b><span id="vosPgC">0:00</span><i><b id="vosPgB"></b></i></div>` : ''}
    <div class="vosMid">${body}</div>
    <div class="vosCtl">
      <button data-vo="undo" aria-label="Undo"${v.undo.length ? '' : ' disabled'}>↶<small>Undo</small></button>
      <button data-vo="prev" aria-label="Previous line"${L.length && !VS.done && !VS.rec && k > 0 ? '' : ' disabled'}>◀<small>${k + 1}/${L.length || 0}</small></button>
      <button class="vosRec${VS.rec ? (VS.pause ? ' pz' : ' on') : ''}" data-vo="rec" aria-label="${VS.rec ? (VS.pause ? 'Resume' : 'Pause') : 'Record'}"${L.length && !VS.done ? '' : ' disabled'}>${VS.rec && !VS.pause ? '⏸' : '🎙'}</button>
      <button data-vo="stop" aria-label="Stop"${VS.rec ? '' : ' disabled'}>⏹<small>Stop</small></button>
      <button class="vosNext" data-vo="next" aria-label="Next"${L.length && !VS.done && (VS.rec || k < L.length - 1) ? '' : ' disabled'}>Next ⏭</button>
    </div>
    <div class="vosDr${VS.drawer ? ' open' : ''}"><div class="vosDrHd"><b>✨ Effect</b><button data-vo="drawer" aria-label="Close">✕</button></div>
      ${VOS_FX.map(([fid, name]) => `<button class="vosFx${(v.preset || '') === fid ? ' on' : ''}" data-vo="fx" data-v="${fid}">${name}${(v.preset || '') === fid ? '<i>✓</i>' : ''}</button>`).join('')}
      <div class="vosDrFt">${VS.prev ? '⏳ ပြင်နေတယ်…' : 'နှိပ် = နားထောင်'}</div></div>
    ${VS.drawer ? '<div class="vosScrim" data-vo="drawer"></div>' : ''}
    <audio id="vosAudio" preload="auto"></audio>
    <div class="vosBy">Powered by Thu Rain Nway Soe</div>`;
  vosTick(); vosPgTick(); vosPdf(keep);
}
/** the cleaning bar: the step (noise · cut and join · level · effect) · % (real lines done + the one in hand) · real clock */
const VOS_STEPS = ['🔇 နောက်ခံဆူညံသံတွေ ဖျောက်နေပါပြီ', '✂ ကြားက တိတ်တာ ဖြတ်ပြီး ဆက်နေပါပြီ', '🔊 အသံ ညီအောင် ညှိနေပါပြီ', '✨ Effect ထည့်နေပါပြီ'];
function vosPgTick() {
  const left = Object.keys(VS.work).length, T = $('vosPgT'), B = $('vosPgB'), K = $('vosPgC');
  if (!left) { clearInterval(VS.pg); VS.pg = 0; return; }
  if (!VS.pg) VS.pg = setInterval(vosPgTick, 200);
  if (!T) return;
  const now = Date.now(), all = Math.max(left, VS.workAll || left), done = all - left, it = (now - (VS.itemT0 || now)) / 1000;
  const pct = Math.min(99, Math.round(100 * (done + Math.min(0.95, 1 - Math.exp(-it / 1.6))) / all));
  const steps = (vosState(cur()).preset ? VOS_STEPS : VOS_STEPS.slice(0, 3)), st = steps[Math.min(steps.length - 1, Math.floor(it / 0.9))];
  const el = Math.floor((now - (VS.workT0 || now)) / 1000);
  T.textContent = all > 1 ? `${st} · ${Math.min(all, done + 1)}/${all}` : st; B.style.width = pct + '%'; K.textContent = `${Math.floor(el / 60)}:${String(el % 60).padStart(2, '0')} · ${pct}%`;
}
function vosTick() {
  const el = $('vosRecT'); if (!el || !VS.rec) return;
  if (VS.pause) return;
  const s = Math.floor((Date.now() - VS.t0) / 1000); el.textContent = `● REC ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
const vosPos = () => { const t = +call('vosPos'); return isFinite(t) ? t : 0; };
/** the line on the canvas ends at [b] of the take → its marks (Undo can take them back) · → its id */
function vosCommit(P, b) {
  const v = vosState(P), L = vosLines(P, v.pi), ln = L[v.k]; if (!ln) return '';
  if (b - VS.a < 0.3) return '';                                         // nothing said yet
  const id = vosId(v.pi, ln.key), p = P.parts[v.pi];
  v.undo.push({ t: 'line', id, prev: v.segs[id] || null, pi: v.pi, k: v.k });
  v.segs[id] = { file: VS.file, a: +VS.a.toFixed(3), b: +b.toFixed(3), text: keyText(p, ln.key) };
  return id;
}
/** the plan's time for a line (as long as a TTS voice would be) · a Dub line: the room it has */
function vosFit(P, i, key) {
  if (isBook(P)) return { fit: 0, max: 1 };                              // 🅴 your own pace — never made quicker
  const p = P.parts[i], [k] = String(key).split('.'), ln = p.plan[+k] || {}, text = keyText(p, key);
  if (!String(key).includes('.') && ln.dub && ln.limit != null) return { fit: Math.max(0.5, (ln.limit - ln.times[0] - PL.LEAD - PL.TAIL) / 1.12), max: 1.25 };
  return { fit: C.narrSeconds(text, P.rate || 0), max: 1.1 };
}
/** ✓ clean these lines now (in the background, one after another) */
function vosProcess(P, ids) {
  const v = vosState(P), pre = v.preset || '', items = [];
  ids.forEach(id => {
    const [i, key] = vosSplit(id), s = vosSeg(P, i, key); if (!s) return;
    const sig = vosSig(s) + '|' + pre; if (VS.sent[id] === sig && VS.work[id]) return;
    VS.work[id] = 1; VS.sent[id] = sig;
    items.push(Object.assign({ id, file: s.file, a: s.a, b: s.b }, vosFit(P, i, key)));
  });
  if (items.length) {
    if (Object.keys(VS.work).length === items.length) { VS.workT0 = VS.itemT0 = Date.now(); VS.workAll = 0; }   // the bar starts now
    VS.workAll = (VS.workAll || 0) + items.length;
    VS.pid = P.id; call('vosBuild', JSON.stringify({ items, preset: pre })); if (VS.open) vosPaint();
  }
}
/** a part opened: the canvas goes to its first line not read yet · 0.3.1: all read → line 1, and 🎙 reads THAT line
 *  again (before, 🎙 jumped past the line on the canvas to line 2 and read over it) */
function vosFirstOpen(P, i) {
  const v = vosState(P), L = vosLines(P, i), k = L.findIndex(x => !vosSeg(P, i, x.key));
  v.k = Math.max(0, k); VS.nav = k < 0 && L.length > 0;
}
/** a line waiting for ✓ OK goes on anyway when the user moves on */
function vosFlush() { const P = cur(); if (VS.okWait && P) { const id = VS.okWait; VS.okWait = ''; vosProcess(P, [id]); } }
/** 0.3.0 ⏸ / 🎙 while a take runs: nothing is written while paused — the take (and the line) goes on from there */
function vosPause() {
  if (!VS.rec) return;
  VS.pause = !VS.pause; call('vosPause', VS.pause);
  if (VS.pause) VS.pt = Date.now(); else VS.t0 += Date.now() - (VS.pt || Date.now());
  vosPaint();
}
function vosRec() {
  const P = cur(); if (VS.rec) { vosPause(); return; }
  vosFlush();
  const v = vosState(P), L = vosLines(P, v.pi), ln = L[v.k];
  // a line already read → go on with the next one · unless ◀ / ▶ chose it (0.3.0: read it again)
  if (!VS.nav && ln && vosSeg(P, v.pi, ln.key) && v.k < L.length - 1) v.k++;
  VS.nav = false; VS.pause = false;
  const f = call('vosStart');
  if (!f) { toast('🎙 Mic ခွင့်ပြုပြီး 🎙 ပြန်နှိပ်ပါ'); vosPaint(); return; }
  VS.rec = true; VS.file = f; VS.a = 0; VS.t0 = Date.now(); VS.done = null;
  clearInterval(VS.tick); VS.tick = setInterval(vosTick, 500);
  vosPaint();
}
function vosNext() {
  const P = cur(), v = vosState(P), L = vosLines(P, v.pi);
  if (!VS.rec) { vosFlush(); if (v.k < L.length - 1) { v.k++; VS.nav = true; save(); vosPaint(); } return; }
  const t = vosPos(), id = vosCommit(P, t);
  if (id) { VS.a = t; vosProcess(P, [id]); }                               // Next = this line is OK → cleaned now
  if (v.k < L.length - 1) v.k++; else { vosStop(); return; }               // the last line → the take ends
  save(); vosPaint();
}
function vosStop() {
  if (!VS.rec) return;
  const P = cur();
  const t = +call('vosStop'); VS.rec = false; VS.pause = false; clearInterval(VS.tick);
  const id = vosCommit(P, isFinite(t) ? t : vosPos());
  if (id) vosProcess(P, [id]);                                             // cleaned at once · stays on this line: ▶ hear it · ↶ read it again
  save(); vosPaint();
}
function vosUndo() {
  const P = cur(), v = vosState(P), op = v.undo.pop(); if (!op) return;
  if (op.t === 'line') {
    const [i, key] = vosSplit(op.id), p = P.parts[i], gone = v.segs[op.id];
    if (p && p.rec && p.rec[key] && gone && p.rec[key].sig === vosSig(gone)) delete p.rec[key];   // the project gets TTS back for it
    if (op.prev) v.segs[op.id] = op.prev; else delete v.segs[op.id];
    delete VS.work[op.id]; delete VS.sent[op.id]; if (VS.okWait === op.id) VS.okWait = '';
    v.pi = op.pi; v.k = op.k; VS.nav = true; if (VS.rec) VS.a = vosPos();
    if (op.prev) vosProcess(P, [op.id]);
  } else if (op.t === 'fx') { v.preset = op.prev; P.voFx = v.preset; vosRedoFx(P); }
  else if (op.t === 'paste') { const p = P.parts[op.pi]; if (p) { p.plan = op.plan; p.ov = op.ov || {}; } v.pi = op.pi; v.k = 0; }
  VS.done = null; save(); vosPaint(); toast('↶ Undo');
}
function vosPaste() {
  const P = cur(), v = vosState(P), i = v.pi, p = P.parts[i];
  if (!P.video) { toast('🎬 Video အရင်ရွေးပါ'); return; }
  const t = N ? call('pasteText') : (window.__mockPaste ? window.__mockPaste(i) : '');
  if (!t || !t.trim()) { toast('📋 Clipboard ထဲ စာမရှိဘူး — AI အဖြေကို ကော်ပီပြီး ပြန်နှိပ်ပါ'); return; }
  const before = JSON.parse(JSON.stringify({ plan: p.plan || null, ov: p.ov || {} }));
  applyReply(P, i, t, true);
  if (vosLines(P, i).length) { v.undo.push({ t: 'paste', pi: i, plan: before.plan, ov: before.ov }); v.k = 0; save(); }
  else toast('⚠ AI အဖြေကို စာကြောင်း မပြောင်းနိုင်ဘူး — ပုံစံ စစ်ပါ');
  vosPaint();
}
/** ▶ a line: the cleaned voice when it is ready (what the project plays), else straight from the take */
function vosPlay(P) {
  const v = vosState(P), L = vosLines(P, v.pi), ln = L[v.k], a = $('vosAudio'); if (!ln || !a || VS.rec) return;
  const r = vosReady(P, v.pi, ln.key), s = vosSeg(P, v.pi, ln.key) || vosHearSeg(P); if (!r && !s) return;
  a.ontimeupdate = null; try { a.pause(); } catch (e) {}
  if (r) { const f = v.preset && r.fx && r.fx[v.preset]; const path = f ? f.path : r.path; window.__vosPlayed = path; a.src = stVoiceUrl(path); a.dataset.src = ''; a.play().catch(() => {}); return; }
  window.__vosPlayed = 'raw'; window.__vosRaw = s;
  const go = () => { try { a.currentTime = s.a; } catch (e) {} a.play().catch(() => {}); };
  a.ontimeupdate = () => { if (a.currentTime >= s.b) { a.pause(); a.ontimeupdate = null; } };
  const src = stVoiceUrl(s.file);
  if (a.dataset.src !== src) { a.src = src; a.dataset.src = src; a.addEventListener('loadedmetadata', go, { once: true }); } else go();
}
/** ▶ a line with an effect (made on the phone, a few seconds) */
function vosHear(seg) {
  const P = cur(), v = vosState(P); if (!seg || VS.prev) return;
  VS.prev = true; vosPaint();
  call('vosPreview', JSON.stringify({ file: seg.file, a: seg.a, b: seg.b, preset: v.preset || '' }));
}
/** the line on the canvas, or the last one recorded */
function vosHearSeg(P) {
  const v = vosState(P), L = vosLines(P, v.pi), ln = L[v.k];
  const s = ln && vosSeg(P, v.pi, ln.key); if (s) return s;
  for (let k = v.undo.length - 1; k >= 0; k--) if (v.undo[k].t === 'line' && v.segs[v.undo[k].id]) return v.segs[v.undo[k].id];
  return null;
}
/** a new effect → the lines already cleaned get it too */
function vosRedoFx(P) {
  const ids = [];
  (P.parts || []).forEach((_, i) => vosLines(P, i).forEach(x => { if (vosSeg(P, i, x.key) && !vosReady(P, i, x.key) && VS.okWait !== vosId(i, x.key)) ids.push(vosId(i, x.key)); }));
  vosProcess(P, ids);
}
function vosFinish() {
  const P = cur(); if (VS.rec) return;
  vosFlush();
  if (Object.keys(VS.work).length) { VS.finish = true; toast('⏳ စာကြောင်းတွေ ပြင်နေတုန်း — ပြီးတာနဲ့ ပြမယ်'); vosPaint(); return; }
  VS.finish = false; const n = vosCount(P);
  VS.done = { ok: n.rd, preset: vosState(P).preset || '' }; vosPaint();
}
function vosAct(q) {
  const P = cur(), v = vosState(P), a = q.dataset.vo;
  switch (a) {
    case 'close': vosClose(); return;
    case 'rec': vosRec(); return;
    case 'next': vosNext(); return;
    case 'prev': if (VS.rec) return; vosFlush(); if (v.k > 0) { v.k--; VS.nav = true; save(); vosPaint(); } return;
    case 'stop': vosStop(); return;
    case 'ok': { const L = vosLines(P, v.pi), ln = L[v.k]; if (!ln) return; const id = vosId(v.pi, ln.key); if (VS.okWait === id) VS.okWait = ''; vosProcess(P, [id]); vosPaint(); return; }
    case 'undo': vosUndo(); return;
    case 'paste': vosPaste(); return;
    case 'drawer': VS.drawer = !VS.drawer; vosPaint(); return;
    case 'fx': { const id = q.dataset.v || ''; if ((v.preset || '') !== id) { v.undo.push({ t: 'fx', prev: v.preset || '' }); v.preset = id; P.voFx = id; save(); vosRedoFx(P); }
      const s = vosHearSeg(P); if (s) vosHear(s); else { toast('🎙 တစ်ကြောင်း အရင်သွင်းပြီးမှ နားထောင်လို့ရမယ်'); vosPaint(); } return; }
    case 'play': vosPlay(P); return;
    case 'part': if (VS.rec) return; vosFlush(); v.pi = +q.dataset.v; vosFirstOpen(P, v.pi); save(); vosPaint(); return;
    case 'finish': vosFinish(); return;
    case 'mp3': if (isBook(P)) { bookMp3(P, -1); return; } { const files = [];
      (P.parts || []).forEach((pp, i) => { if (pp.plan && pp.plan.length) beatsOf(P, i).forEach(x => { const lv = lineVoice(P, pp, x.key); if (lv && lv.path) files.push(lv.path); }); });
      if (files.length) { call('voExport', JSON.stringify({ files, name: (P.name || 'voice') + '_voice', gap: 0.35 })); toast(`💾 MP3 လုပ်နေတယ် (${files.length} ကြောင်း)…`); } return; }
    case 'editor': vosClose(); P.pcur = v.pi; openEditor('studio'); return;
    case 'again': VS.done = null; vosPaint(); return;
  }
}
document.addEventListener('click', e => { const q = e.target.closest('#vos [data-vo]'); if (!q || q.disabled) return; e.preventDefault(); vosAct(q); });
document.addEventListener('keydown', e => { if (!VS.open) return; if ((e.ctrlKey || e.metaKey) && (e.key === 'z' || e.key === 'Z')) { e.preventDefault(); vosUndo(); } });
$('vosBtn').onclick = () => vosOpen();

/* ───────── 🖼 0.2.3 Gallery — the clips made for the AI (Download/Zippy_Recap_AI) · ▶ open · 🗑 delete ───────── */
const GAL = { open: false, items: [], thumbs: {}, arm: '' };
function galOpen() {
  closeDrawer();
  if (!$('gal')) { const d = document.createElement('div'); d.id = 'gal'; document.body.appendChild(d); }
  GAL.open = true; GAL.arm = ''; galLoad();
}
function galLoad() {
  let a = []; try { a = JSON.parse(call('galleryList') || '[]'); } catch (e) {}
  GAL.items = Array.isArray(a) ? a : []; galPaint();
  GAL.items.forEach(x => { if (!(x.id in GAL.thumbs)) { GAL.thumbs[x.id] = ''; call('galleryThumb', x.id); } });
}
function galClose() { GAL.open = false; GAL.arm = ''; const d = $('gal'); if (d) d.innerHTML = ''; }
function galPaint() {
  const d = $('gal'); if (!d || !GAL.open) return;
  const mb = GAL.items.reduce((a, x) => a + (+x.mb || 0), 0), day = t => { try { return new Date(t).toLocaleDateString(); } catch (e) { return ''; } };
  d.innerHTML = `<div class="galShade" data-g="close"></div><aside class="galBox" aria-label="Gallery">
    <div class="galHd"><b>🖼 Gallery</b><span>${GAL.items.length} · ${mb.toFixed(1)} MB</span><button data-g="close" aria-label="Close">✕</button></div>
    <div class="galList">${GAL.items.length ? GAL.items.map(x => `<div class="galIt">
      <button class="galTh" data-g="open" data-id="${esc(x.id)}" aria-label="Open">${GAL.thumbs[x.id] ? `<img src="${GAL.thumbs[x.id]}" alt="">` : '<span>🎞</span>'}<i>▶</i></button>
      <div class="galT"><b>${esc(x.name)}</b><small>${x.mb} MB · ${day(x.t)}</small></div>
      <button class="galDel${GAL.arm === x.id ? ' arm' : ''}" data-g="del" data-id="${esc(x.id)}" aria-label="Delete">${GAL.arm === x.id ? 'ဖျက်?' : '🗑'}</button></div>`).join('')
      : '<div class="galNone">🎞</div>'}</div>
    ${GAL.items.length ? `<button class="galAll${GAL.arm === '*' ? ' arm' : ''}" data-g="all">${GAL.arm === '*' ? `🗑 ${GAL.items.length} ခုလုံး ဖျက်မလား?` : '🗑 အကုန်ဖျက်'}</button>` : ''}
  </aside>`;
}
document.addEventListener('click', e => {
  const q = e.target.closest('#gal [data-g]'); if (!q) return; e.preventDefault();
  const a = q.dataset.g, id = q.dataset.id;
  if (a === 'close') return galClose();
  if (a === 'open') { call('galleryOpen', id); if (!N) toast('▶ (preview)'); return; }
  if (a === 'del') { if (GAL.arm !== id) { GAL.arm = id; galPaint(); return; } GAL.arm = ''; call('galleryDelete', JSON.stringify([id])); return; }
  if (a === 'all') { if (GAL.arm !== '*') { GAL.arm = '*'; galPaint(); return; } GAL.arm = ''; call('galleryDelete', JSON.stringify(GAL.items.map(x => x.id))); }
});

/* ───────── 🎞 0.3.2 the finished parts — a side panel pulled in from the right edge ─────────
   every part with its own video (🎬 Part N ရပြီ): a picture · ▶ in the phone's player · tick the ones to join →
   🔗 one recap (JoinJob: the pictures copied when they match, else one encode) → the usual 🎉 / 💾 / 📤 */
const PP = { open: false, sel: null, selPid: '' };
function ppVideos(P) { return (P && P.parts || []).map((p, i) => ({ i, v: p.video })).filter(x => x.v && x.v.name); }
function ppTab() {
  const t = $('ppTab'); if (!t) return;
  const P = cur(), n = ppVideos(P).length, all = (P && P.parts || []).length;
  t.hidden = (!n && all < 2) || PP.open; $('ppTabN').textContent = n ? n : '';     // 0.3.4: every flow with parts, from the start
}
function ppOpen(mode) {
  const P = cur(); if (!P) return; closeDrawer();
  const vids = ppVideos(P);
  if (!PP.sel || PP.selPid !== P.id || mode === 'join') { PP.sel = new Set(vids.map(x => x.i)); PP.selPid = P.id; PP.seen = new Set(); }
  vids.forEach(x => { const k = x.i + ':' + x.v.name; if (!PP.seen.has(k)) { PP.seen.add(k); PP.sel.add(x.i); } });   // a new video is ticked
  vids.forEach(x => {                                         // the file still there? · its picture
    let o = null; try { o = JSON.parse(call('outInfo', x.v.name) || 'null'); } catch (e) {}
    x.v.gone = !o; if (!o) { PP.sel.delete(x.i); return; }
    x.v.path = o.path; if (!(o.path in GAL.thumbs)) { GAL.thumbs[o.path] = ''; call('galleryThumb', o.path); }
  });
  PP.open = true; ppPaint(); ppTab();
}
function ppClose() { PP.open = false; $('ppRoot').innerHTML = ''; ppTab(); }
function ppPaint() {
  const P = cur(), box = $('ppRoot'); if (!PP.open || !P || !box) return;
  const ps = P.parts || [], vids = ppVideos(P), sel = vids.filter(x => PP.sel.has(x.i) && !x.v.gone);
  const secs = sel.reduce((a, x) => a + (+x.v.sec || 0), 0), mb = sel.reduce((a, x) => a + (+x.v.mb || 0), 0);
  const row = (p, i) => {
    const v = p.video;
    if (!v || !v.name) return `<div class="ppi off"><span class="ck"></span><span class="th">🎬</span><div class="tx"><b>Part ${i + 1}</b><small>${hasBlocks(p) ? '📝 ဇာတ်ကြောင်း ရပြီ · video မထုတ်ရသေး' : p.ai ? '✂ AI ဖိုင် ရပြီ' : 'မစရသေး'}</small></div><span></span></div>`;
    const on = PP.sel.has(i) && !v.gone, th = v.path && GAL.thumbs[v.path];
    return `<div class="ppi${on ? ' on' : ''}${v.gone ? ' off' : ''}" data-pp="tick" data-i="${i}" role="checkbox" aria-checked="${on}" tabindex="0">
      <span class="ck">${on ? '✓' : ''}</span>
      <span class="th">${th ? `<img src="${th}" alt="">` : '🎞'}<em>${C.mmss(+v.sec || 0)}</em></span>
      <div class="tx"><b>Part ${i + 1}</b><small>${v.gone ? '⚠ ဖိုင် မရှိတော့ဘူး — ပြန်ထုတ်ပါ' : `${v.mb || '?'} MB · ${esc(v.name)}`}</small></div>
      <button class="pl" data-pp="play" data-i="${i}" aria-label="Play part ${i + 1}"${v.gone ? ' disabled' : ''}>▶</button></div>`;
  };
  box.innerHTML = `<div class="shade" data-pp="close"></div><aside class="pp" id="ppBox" aria-label="Finished parts">
    <div class="ph"><div class="logo">🎞</div><div class="t"><b>ပြီးတဲ့ အပိုင်းများ</b><small>${vids.length} / ${ps.length} ပိုင်း video ရပြီ · ${esc(P.name)}</small></div><button class="icon" data-pp="close" aria-label="Close">✕</button></div>
    <div class="ppl">${ps.length ? ps.map(row).join('') : '<div class="ppNone">🎞<br>Part တစ်ပိုင်း video ထုတ်ပြီးရင် ဒီမှာ ပေါ်မယ်</div>'}</div>
    <div class="ppf"><div class="sum"><span>✓ ${sel.length} ပိုင်း ရွေးထား</span><span>⏱ ${C.mmss(secs)} · ${Math.round(mb)} MB</span></div>
      <button class="btn gold" data-pp="join"${sel.length >= 2 && !building() ? '' : ' disabled'}>🔗 ${sel.length >= 2 ? `${sel.length} ပိုင်း ပေါင်းမယ်` : '၂ ပိုင်း အနည်းဆုံး ရွေးပါ'}</button></div></aside>`;
}
function ppJoin() {
  const P = cur(); if (!P) return;
  if (building()) { toast('ထုတ်နေတုန်းပါ ⏳'); return; }
  const list = ppVideos(P).filter(x => PP.sel.has(x.i) && !x.v.gone).sort((a, b) => a.i - b.i);
  if (list.length < 2) return;
  ppClose();
  const names = list.map(x => x.v.name);
  buildMeta = { test: false, part: null, lines: [], join: list.map(x => x.i) }; S.buildMeta = buildMeta;
  saveNow(); P.out = null; buildPid = P.id; S.buildPid = P.id; buildPct = 0; buildText = ''; stopSure = 0; save();
  closeEditor(true);
  me(`🔗 Part ${list.map(x => x.i + 1).join(' + ')} ပေါင်းမယ်`, P);
  bot('', null, { type: 'render' }, P);
  window.__lastJoin = names;
  if (N) call('joinParts', JSON.stringify({ names, codec: P.codec || 'auto', speed: S.speed || speedRec() }));
  else mockBuild({ lines: names.map(n => ({ text: n })), rate: P.rate });
}
document.addEventListener('click', e => {
  const q = e.target.closest('#ppRoot [data-pp]'); if (!q || q.disabled) return;
  const P = cur(), a = q.dataset.pp, i = +q.dataset.i;
  if (a === 'close') return ppClose();
  if (a === 'join') return ppJoin();
  if (a === 'play') { e.stopPropagation(); return act('part_play:' + i); }
  if (a === 'tick') { const v = P.parts[i] && P.parts[i].video; if (!v || v.gone) return; if (PP.sel.has(i)) PP.sel.delete(i); else PP.sel.add(i); ppPaint(); }
});
document.addEventListener('keydown', e => { if (PP.open && (e.key === ' ' || e.key === 'Enter')) { const q = e.target.closest && e.target.closest('#ppRoot [data-pp="tick"]'); if (q) { e.preventDefault(); q.click(); } } });
$('ppTab').onclick = () => ppOpen();
/* pull in from the right edge (and push it back out to the right) */
(function ppSwipe() {
  let x0 = 0, y0 = 0, from = '';
  const app = $('app');
  app.addEventListener('touchstart', e => {
    const t = e.touches[0], r = app.getBoundingClientRect(); x0 = t.clientX; y0 = t.clientY; from = '';
    if (PP.open) { if (e.target.closest('#ppBox')) from = 'panel'; }
    else if (r.right - t.clientX < 24 && !VS.open && !GAL.open && !$('drawerRoot').innerHTML && !$('ppTab').hidden) from = 'edge';
  }, { passive: true });
  app.addEventListener('touchmove', e => {
    if (!from) return; const t = e.touches[0], dx = t.clientX - x0, dy = t.clientY - y0;
    if (Math.abs(dy) > Math.abs(dx) * 1.2) { from = ''; return; }
    if (from === 'edge' && dx < -40) { from = ''; ppOpen(); }
    else if (from === 'panel' && dx > 70) { from = ''; ppClose(); }
  }, { passive: true });
  app.addEventListener('touchend', () => { from = ''; }, { passive: true });
})();

/* ───────── 🎬 0.4.0 intro (5 s · game-style loading) → 🔑 pass key login ─────────
   License.kt asks our Apps Script (Sheet "Keys"): one key = one phone · 1/2/3/6/12 months from the first login.
   No server set yet (License.SCRIPT_URL empty) → the app opens as before. */
const LIC = { quiet: false, busy: false, after: '', later: '' };
const INTRO_MS = () => (window.__introMs != null ? window.__introMs : 5000);
const LD_LOG = ['ENGINE · FFMPEG 8.1', 'CUT CORE · 2× · 360p', 'MYANMAR TTS · NILAR · THIHA', 'STUDIO · 9 EFFECTS', 'CAPTIONS · NOTO MYANMAR', 'GEMINI LINK', 'PROJECTS · ' , 'READY'];
const LD_TIPS = ['💡 Part ထွက်တာနဲ့ နောက်တစ်ပိုင်း အလိုလို ဆက်ဖြတ်ပေးတယ်', '💡 ညာဘက်အစွန်းကနေ ဆွဲရင် 🎞 ပြီးတဲ့ အပိုင်းတွေ', '💡 🎙 Studio မှာ ကိုယ့်အသံနဲ့ သွင်းလို့ရတယ်', '💡 🔗 အပိုင်းတွေကို တစ်ချက်နဲ့ ပေါင်း'];
function introRun(then) {
  const ms = INTRO_MS(), box = $('intro');
  if (!ms) { then(); return; }
  box.hidden = false;
  const bar = $('ldBar'); bar.innerHTML = '<i></i>'.repeat(24);
  const cells = bar.children, log = $('ldLog'), t0 = performance.now();
  const stages = ['Loading', 'Checking', 'Syncing', 'Almost'];
  let shown = 0; $('ldTip').textContent = LD_TIPS[Math.floor(Math.random() * LD_TIPS.length)];
  const step = () => {
    const k = Math.min(1, (performance.now() - t0) / ms);
    // a bit uneven, like a real loader: quick starts, small stalls, then it fills
    const p = Math.min(100, Math.floor(100 * (k < 0.3 ? k * 1.6 : k < 0.55 ? 0.48 + (k - 0.3) * 0.5 : k < 0.85 ? 0.605 + (k - 0.55) * 1.15 : 0.95 + (k - 0.85) / 3)));
    $('ldPct').textContent = p + '%';
    for (let i = 0; i < 24; i++) cells[i].classList.toggle('on', i < Math.round(p / 100 * 24));
    $('ldStage').textContent = p >= 100 ? 'Ready ✓' : stages[Math.min(3, Math.floor(k * 4))] + '.'.repeat(1 + Math.floor(performance.now() / 300) % 3);
    const want = Math.min(LD_LOG.length, Math.floor(k * LD_LOG.length) + 1);
    while (shown < want) {
      const t = LD_LOG[shown] + (LD_LOG[shown].endsWith('· ') ? S.projects.length : '');
      log.insertAdjacentHTML('beforeend', `<span>▸ ${esc(t)} ${'.'.repeat(Math.max(2, 30 - t.length))} <b>OK</b></span>`); shown++;
    }
    if (k < 1) requestAnimationFrame(step);
    else setTimeout(() => { box.hidden = true; log.innerHTML = ''; then(); }, 180);
  };
  requestAnimationFrame(step);
}
function licState() { try { return JSON.parse(call('licenseState') || 'null'); } catch (e) { return null; } }
/** after the intro: a good key → in (and checked again quietly) · none → the login page */
function licGate() {
  const s = licState();
  if (!s || !s.configured) return;                       // no server set yet → as before
  if (S.ordersPending) call('licenseApi', 'status', '{}');   // 🛒 an order was waiting → confirmed since?
  if (s.valid) {
    if (s.days <= 3) toast(s.days === 0 ? '🔑 Plan ဒီနေ့ ကုန်မယ်' : `🔑 Plan ${s.days} ရက် ကျန်`);
    LIC.quiet = true; call('licenseCheck', s.key, s.user || ''); return;
  }
  loginShow('');
}
/* 🔑 0.6.0 checked while the app stays open too: every minute the phone's own check (plan over · 3 offline days)
   · every 6 h the server again (⛔ blocked · renewed) · a render / AI cut running → the login waits until it ends */
const LIC_RECHECK = 6 * 3600e3;
function licBlock(msg) {
  if (building() || aiJob) { LIC.later = msg || ' '; return; }
  LIC.later = ''; if (BUY.open) buyClose(); loginShow(msg);
}
function licWatch() {
  if (!$('login').hidden || !$('intro').hidden) return;
  const s = licState(); if (!s || !s.configured) return;
  if (LIC.later) { if (!building() && !aiJob) licBlock(LIC.later.trim()); return; }
  if (!s.valid) { licBlock(s.days <= 0 && s.key ? 'Plan ကုန်သွားပါပြီ — သက်တမ်းတိုးပါ' : 'Internet နဲ့ ပြန်ချိတ်ပြီး Login ဝင်ပါ'); return; }
  if (!LIC.busy && !LIC.quiet && Date.now() - (s.checked || 0) > LIC_RECHECK) { LIC.quiet = true; call('licenseCheck', s.key, s.user || ''); }
}
setInterval(licWatch, 60e3);
/* 🛒 0.24.1 an order waiting → asked again even when the buy page is closed (✅ → logged in / renewed by itself) */
let buyPollT = 0;
function buyPollTick() {
  if (!S || !S.ordersPending || BUY.open || !N) return;
  if (Date.now() - buyPollT < ($('login').hidden ? 120e3 : 30e3)) return;
  buyPollT = Date.now(); call('licenseApi', 'status', '{}');
}
setInterval(buyPollTick, 10e3);
document.addEventListener('visibilitychange', () => { if (!document.hidden) { buyPollT = 0; buyPollTick(); } });
document.addEventListener('visibilitychange', () => { if (!document.hidden) licWatch(); });
function loginShow(msg) {
  const s = licState() || {};
  $('login').hidden = false; $('lgKey').value = s.key || ''; $('lgUser').value = s.user || ''; $('lgBuy').hidden = !s.buy;
  $('lgMsg').textContent = msg || ''; $('lgMsg').className = '';
  LIC.busy = false; $('lgGo').disabled = false; $('lgGo').textContent = 'Login';
}
function loginGo() {
  const k = $('lgKey').value.trim().toUpperCase(), u = userOf();
  if (u.length < 2) { $('lgMsg').className = ''; $('lgMsg').textContent = '👤 User name ထည့်ပါ'; $('lgUser').focus(); return; }
  if (!k) { $('lgKey').focus(); return; }
  if (LIC.busy) return;
  LIC.busy = true; LIC.quiet = false; $('lgGo').disabled = true; $('lgGo').textContent = 'စစ်နေတယ်…'; $('lgMsg').textContent = '';
  try { $('lgKey').blur(); $('lgUser').blur(); } catch (e) {}
  call('licenseCheck', k, u);
}
/** 👤 0.5.0 the name on the login → the Sheet's User column (Zippy Admin › Users) */
function userOf() { const el = $('lgUser'), v = (el && el.value || '').replace(/[#\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim(); return v || ((licState() || {}).user || ''); }
/** ♾ Lifetime = 1200 months (~100 years) on the server */
function mLab(m) { return m >= 1200 ? '♾ Lifetime' : m + ' လ'; }
function daysLab(d) { return d >= 20000 ? '♾ Lifetime' : `${d} ရက် ကျန်`; }
function licLine() {
  const s = licState(); if (!s || !s.configured || !s.valid) return '';
  return `<div class="dplan"><div><b>🔑 ${esc(s.key)}</b><small>${s.name ? '👤 ' + esc(s.name) + ' · ' : ''}${s.days >= 20000 ? '♾ Lifetime' : `${s.days} ရက် ကျန် · ${esc(s.expires)}`}</small></div><div style="display:flex;gap:6px"><button class="btn sm" id="lgRenew">🔁</button><button class="btn sm" id="lgOut">Logout</button></div></div>`;
}
function logoutAsk() {
  sheet('🔑 Logout လုပ်မလား?', '<div class="msgt">Project တွေ မပျက်ပါ · ပြန်ဝင်ရင် key ထည့်ရမယ်</div>',
    [{ label: 'မလုပ်တော့ဘူး' }, { label: 'Logout', gold: true, fn: () => { call('licenseLogout'); loginShow(''); } }]);
}
$('lgGo').onclick = loginGo;
$('lgKey').addEventListener('input', e => { const v = e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, ''); if (v !== e.target.value) e.target.value = v; });
$('lgKey').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); loginGo(); } });
$('lgUser').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); $('lgKey').focus(); } });
$('lgBuy').onclick = () => buyOpen();

/* ───────── 🛒 0.5.0 buy / renew — Sheet "Settings" (prices · where to pay) · "Orders" ← Zippy Admin ✅ ─────────
   ① plan ② pay to one of the wallets ③ the last 5 of the transaction no. → ⏳ until the admin confirms
   ✅ → a new buyer gets a key and is logged in · a renewal gets its months (the app checks the key again) */
const BUY = { open: false, plans: null, pay: [], note: '', contact: '', months: 0, wallet: '', mode: 'renew', orders: [], busy: false, err: '', poll: 0 };
const ks = n => Number(n || 0).toLocaleString('en-US');
/** 0.24.1 a saved key the server knows (a key typed wrong is saved too — it is not a renewal: that sent "Key မှားနေပါတယ်") */
const licKnown = s => !!(s && s.key && s.known !== false);
function buyOpen() {
  BUY.open = true; BUY.err = ''; $('buy').hidden = false;
  const s = licState() || {};
  BUY.mode = licKnown(s) ? 'renew' : 'new';
  if (!BUY.plans) call('licenseApi', 'plans', '{}');
  call('licenseApi', 'status', '{}');
  clearInterval(BUY.poll); BUY.poll = setInterval(() => { if (BUY.open && BUY.orders.some(o => o.status === 'PENDING')) call('licenseApi', 'status', '{}'); }, 15000);
  buyPaint();
}
function buyClose() { BUY.open = false; $('buy').hidden = true; clearInterval(BUY.poll); }
function buyPaint() {
  if (!BUY.open) return;
  const s = licState() || {};
  // 0.8.1 one plan (♾ Lifetime 70,000) → chosen already · a Lifetime key has nothing to renew
  const only = BUY.plans && BUY.plans.length === 1 ? BUY.plans[0] : null, lifeOnly = !!(only && only.months >= 1200), isLife = !!(s.key && s.days >= 20000);
  if (only) BUY.months = only.months;
  if ((isLife && lifeOnly) || !licKnown(s)) BUY.mode = 'new';
  const plan = (BUY.plans || []).find(x => x.months === BUY.months);
  $('byTitle').textContent = BUY.mode === 'renew' && s.key ? (lifeOnly ? '⬆ Lifetime ပြောင်း' : '🔁 သက်တမ်းတိုး') : (lifeOnly ? '♾ Lifetime ဝယ်မယ်' : '🛒 Plan ဝယ်မယ်');
  const st = { PENDING: '⏳ စစ်နေတယ်', OK: '✓ ရပြီ', NO: '✗ မရပါ' };
  const od = BUY.orders.slice(0, 4).map(o => `<div class="${esc(o.status)}"><b>${o.old ? '⬆ ' : ''}${mLab(o.months)} · ${ks(o.amount)} Ks</b><small>${esc(o.wallet)} · …${esc(o.last5)} · ${o.key ? '🔁 ' + esc(o.key) : '🆕 key အသစ်'}${o.newKey ? ' → ' + esc(o.newKey) : ''}${o.note ? ' · ' + esc(o.note) : ''}</small><i>${st[o.status] || esc(o.status)}</i></div>`).join('');
  let h = '';
  if (od) h += `<section><div class="byH">ကိုယ့် order များ</div><div class="byOd" id="byOd">${od}</div>${BUY.orders.some(o => o.status === 'PENDING') ? '<div class="byNote" style="margin-top:6px">⏳ Admin က ငွေဝင်တာ စစ်ပြီး ✅ လုပ်တာနဲ့ အလိုလို ရမယ် — ဒီ page ပိတ်လည်းရ</div>' : ''}</section>`;
  if (BUY.plans === null) h += '<div class="byNote" style="text-align:center;padding:30px 0">⏳ Plan တွေ ယူနေတယ်…</div>';
  else if (!BUY.plans.length) h += `<div class="byNote" style="text-align:center;padding:30px 0">${esc(BUY.err || 'ဝယ်လို့ မရသေးပါ')}</div>`;
  else {
    if (licKnown(s) && !(isLife && lifeOnly)) h += `<section><div class="bySeg"><button data-by="mode" data-v="renew" class="${BUY.mode === 'renew' ? 'on' : ''}">${lifeOnly ? '⬆ ဒီ key ကို Lifetime' : '🔁 သက်တမ်းတိုး'}<small>${esc(s.key)}</small></button><button data-by="mode" data-v="new" class="${BUY.mode === 'new' ? 'on' : ''}">🆕 Key အသစ်<small>ဖုန်းအသစ် / တခြားသူ</small></button></div></section>`;
    // ⬆ 0.8.1 an old Zippy Cut user pays the upgrade price (their old key is checked by the admin · once per key)
    const up = lifeOnly && BUY.upgrade > 0 ? BUY.upgrade : 0; if (!up) BUY.upg = false;
    if (up) h += `<section><div class="byH">ဘယ်သူလဲ</div><div class="bySeg byWho"><button data-by="upg" data-v="0" class="${BUY.upg ? '' : 'on'}">🆕 User အသစ်<em>${ks(only.price)} Ks</em></button><button data-by="upg" data-v="1" class="${BUY.upg ? 'on' : ''}">⬆ Zippy Cut user ဟောင်း<em>${ks(up)} Ks</em><small>Zippy Cut key ဟောင်း ရှိသူ</small></button></div></section>`;
    if (lifeOnly) h += `<section><div class="byLife"><b>∞</b><div><em>♾ Lifetime · ${ks(BUY.upg ? up : only.price)} Ks</em><span>🎬 Video အကန့်အသတ်မရှိ ထုတ်နိုင် · တစ်ခါပေး တစ်သက်လုံးသုံး</span><small>📱 ဖုန်း ၁ လုံး · flow အားလုံး · update အားလုံး</small></div></div></section>`;
    else h += `<section><div class="byH">① PLAN</div><div class="byPl">${BUY.plans.map(x => `<button data-by="plan" data-v="${x.months}" class="${x.months === BUY.months ? 'on' : ''}${x.months >= 1200 ? ' life' : ''}"><b>${x.months >= 1200 ? '∞' : x.months + ' လ'}</b><em>${ks(x.price)}</em><small>${x.months >= 1200 ? 'Lifetime · Ks' : 'Ks'}</small></button>`).join('')}</div></section>`;
    if (plan) {
      h += `<section><div class="byH">${lifeOnly ? '①' : '②'} ငွေလွှဲ</div><div class="byAmt"><b>${ks(BUY.upg ? up : plan.price)} Ks</b><small>ဒီထဲက တစ်ခုခုကို လွှဲပါ</small></div>
        <div class="byPay" style="margin-top:8px">${BUY.pay.map((w, k) => `<div><span>${esc(w.wallet)}</span><code>${esc(w.number)}</code><small>${esc(w.name)}</small><button class="btn sm" data-by="copy" data-v="${k}">📋</button></div>`).join('')}</div></section>
        <section><div class="byH">${lifeOnly ? '②' : '③'} လွှဲပြီးရင်</div>
          <div class="byW">${BUY.pay.map(w => `<button data-by="wallet" data-v="${esc(w.wallet)}" class="${w.wallet === BUY.wallet ? 'on' : ''}">${esc(w.wallet)}</button>`).join('')}</div>
          ${userOf() ? '' : `<label class="byNote" for="byUser" style="display:block;margin:10px 0 6px">👤 ကိုယ့်နာမည် (Key ရရင် ဒီနာမည်နဲ့ ဝင်မယ်)</label><input id="byUser" class="field" maxlength="40" autocomplete="nickname" style="width:100%;padding:12px;border-radius:12px;border:1.5px solid var(--line2);background:#0b0907;color:var(--text);font-size:16px;text-align:center" placeholder="ကိုယ့်နာမည်">`}
          ${BUY.upg ? `<label class="byNote" for="byOld" style="display:block;margin:10px 0 6px">⬆ Zippy Cut key ဟောင်း (Admin က စစ်မယ် · key တစ်ခု တစ်ခါပဲ)</label><input id="byOld" class="field" maxlength="40" autocomplete="off" spellcheck="false" style="width:100%;padding:12px;border-radius:12px;border:1.5px solid var(--line2);background:#0b0907;color:var(--text);font:600 16px ui-monospace,monospace;text-align:center;text-transform:uppercase" placeholder="Zippy Cut key">` : ''}
          <label class="byNote" for="byLast" style="display:block;margin:10px 0 6px">${esc(BUY.note || 'လုပ်ငန်းစဉ်နံပါတ် နောက်ဆုံး ၅ လုံး')}</label>
          <input id="byLast" maxlength="64" autocomplete="off" spellcheck="false" placeholder="•••••" inputmode="text">
          <div id="byMsg" role="status" style="margin-top:6px"></div>
          <button class="btn gold wide" id="byGo" style="margin-top:6px;width:100%;min-height:52px"${BUY.busy ? ' disabled' : ''}>${BUY.busy ? 'ပို့နေတယ်…' : '✓ ပို့မယ်'}</button></section>`;
    }
  }
  if (BUY.contact) h += `<button class="btn" data-by="contact" style="width:100%">💬 မေးချင်တာ ရှိရင် ဆက်သွယ်ရန်</button>`;
  // ⏳ 0.8.2 sent, the admin has not ✅ yet → a big turning ring over the page (✅ → logged in by itself · ✗ → told)
  // "နောက်မှ" hides every order waiting now · a NEW order shows the ring again
  BUY.waitHide = BUY.waitHide || {};
  const pend = BUY.orders.find(o => o.status === 'PENDING' && !BUY.waitHide[o.id]);
  if (pend) h += `<div class="byWait" role="status" aria-live="polite"><div class="byWr" aria-hidden="true"></div>
    <b>ခဏစောင့်ပါ admin မမူးသေးရင် လက်ခံပေးပါလိမ့်မယ်....</b>
    <small>${pend.old ? '⬆ ' : ''}${mLab(pend.months)} · ${ks(pend.amount)} Ks · ${esc(pend.wallet)} …${esc(pend.last5)}</small>
    <small class="dim">✅ ရတာနဲ့ အလိုလို ဝင်သွားမယ် · app ပိတ်ထားလည်း ရ</small>
    <button class="btn" data-by="waitHide">နောက်မှ ပြန်ကြည့်မယ်</button></div>`;
  const keep = $('byLast') ? $('byLast').value : '', keepU = $('byUser') ? $('byUser').value : '', keepO = $('byOld') ? $('byOld').value : '';
  $('byIn').innerHTML = h;
  if ($('byLast')) { $('byLast').value = keep; $('byLast').dataset.n = keep.length; }
  if ($('byOld')) $('byOld').value = keepO;
  if ($('byUser')) $('byUser').value = keepU;
  if (BUY.err && $('byMsg')) $('byMsg').textContent = BUY.err;
}
function buyGo() {
  const s = licState() || {}, last5 = ($('byLast').value || '').trim().toUpperCase();
  BUY.err = '';
  if (!BUY.months) BUY.err = '① Plan ရွေးပါ';
  else if (!BUY.wallet) BUY.err = 'ဘယ်ကနေ လွှဲလဲ ရွေးပါ';
  else if (!/^[A-Z0-9]{5}$/.test(last5)) BUY.err = 'နောက်ဆုံး ၅ လုံး ထည့်ပါ';
  else if (BUY.upg && !/^[A-Z0-9][A-Z0-9_-]{3,39}$/.test(($('byOld') && $('byOld').value || '').trim().toUpperCase().replace(/\s+/g, ''))) BUY.err = '⬆ Zippy Cut key ဟောင်း ထည့်ပါ';
  else if ($('byUser')) { const u = $('byUser').value.replace(/[#\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim(); if (u.length < 2) BUY.err = '👤 ကိုယ့်နာမည် ထည့်ပါ'; else $('lgUser').value = u; }
  if (BUY.err) { $('byMsg').textContent = BUY.err; return; }
  BUY.busy = true; buyPaint();
  call('licenseApi', 'order', JSON.stringify({ months: String(BUY.months), wallet: BUY.wallet, last5, key: BUY.mode === 'renew' && licKnown(s) ? s.key : '', user: userOf(),
    upg: BUY.upg ? '1' : '', old: BUY.upg ? $('byOld').value.trim().toUpperCase().replace(/\s+/g, '') : '' }));
}
/** a confirmed order this phone has not used yet → log in with the new key / take the new months */
function buyUse(orders) {
  S.ordersSeen = S.ordersSeen || {};
  const s = licState() || {};
  const done = orders.filter(o => o.status === 'OK' && !S.ordersSeen[o.id]);
  done.forEach(o => { S.ordersSeen[o.id] = 1; });
  S.ordersPending = orders.some(o => o.status === 'PENDING'); save();
  const fresh = done.find(o => o.newKey), renew = done.find(o => !o.newKey && o.key);
  if (fresh && !s.valid) { LIC.quiet = false; LIC.after = `🎉 Key ရပြီ · ${mLab(fresh.months)}`; $('lgKey').value = fresh.newKey; call('licenseCheck', fresh.newKey, userOf()); return; }
  if (fresh) { call('copyText', fresh.newKey); toast(`🎉 Key အသစ် ${fresh.newKey} · ကော်ပီပြီး`); }   // already in with another key → the new one is for someone else
  if (renew && s.key) { LIC.quiet = false; LIC.after = `🎉 +${mLab(renew.months)} ရပြီ`; call('licenseCheck', s.key, userOf()); }
  const no = orders.find(o => o.status === 'NO' && !S.ordersSeen[o.id]);
  if (no) { S.ordersSeen[no.id] = 1; save(); toast('✗ Order မရပါ' + (no.note ? ' — ' + no.note : '')); }
}
document.addEventListener('click', e => {
  const q = e.target.closest('#buy [data-by]'); if (!q) return;
  const a = q.dataset.by, v = q.dataset.v;
  if (a === 'mode') BUY.mode = v;
  else if (a === 'upg') BUY.upg = v === '1';
  else if (a === 'waitHide') { BUY.waitHide = BUY.waitHide || {}; BUY.orders.forEach(o => { if (o.status === 'PENDING') BUY.waitHide[o.id] = 1; }); }
  else if (a === 'plan') BUY.months = +v;
  else if (a === 'wallet') BUY.wallet = v;
  else if (a === 'copy') { const w = BUY.pay[+v]; if (w) { call('copyText', w.number); if (!N) toast('📋 ' + w.number); } BUY.wallet = BUY.wallet || (w && w.wallet) || ''; }
  else if (a === 'contact') { if (BUY.contact) call('openUrl', BUY.contact); return; }
  BUY.err = ''; buyPaint();
});
$('byIn').addEventListener('click', e => { if (e.target.id === 'byGo') buyGo(); });
// 0.24.1 a whole transaction no. pasted (KBZPay · Wave …) → its LAST 5 (before: the first 5 — not what the admin looks for) ·
// typed one by one → the first 5 as before · ၀–၉ (Myanmar keyboard) → 0–9
$('byIn').addEventListener('input', e => { if (e.target.id === 'byLast') { const el = e.target, prev = +(el.dataset.n || 0);
  const raw = el.value.replace(/[၀-၉]/g, d => String(d.charCodeAt(0) - 0x1040)).toUpperCase().replace(/[^A-Z0-9]/g, '');
  const pasted = e.inputType === 'insertFromPaste' || e.inputType === 'insertFromDrop' || (e.data && e.data.length > 1) || raw.length - prev > 1;
  const v = raw.length > 5 ? (pasted ? raw.slice(-5) : raw.slice(0, 5)) : raw;
  if (v !== el.value) el.value = v; el.dataset.n = v.length; } });
$('byBack').onclick = () => buyClose();
$('byRef').onclick = () => { call('licenseApi', 'plans', '{}'); call('licenseApi', 'status', '{}'); toast('↻'); };

/* ───────── 🖼 0.6.0 Poster (from Zippy_Cut 0.7.9 · 2.6.0 Poster tool) ─────────
   this project's movie → 20 good frames (sharp · well lit · colourful · spread over the movie) → pick 3–5
   → one of 30 designs (poster_core.js · the owner's prompts) → 2 title lines (+ story) → 📋 prompt / 📤 frames + prompt to an AI app */
const PO_MAX = 5, PO_FRAMES = 20, PO_SAMPLES = 48;
const PO = { open: false, frames: [], key: '', sel: new Set(), design: 0, platform: 'TikTok', ratio: '9:16', line1: '', line2: '', story: '', refresh: 0, run: 0 };
try { const s = JSON.parse(localStorage.getItem('zippy_poster') || '{}'); if (Number.isInteger(s.design)) PO.design = Math.max(0, Math.min(29, s.design)); if (s.platform) { PO.platform = s.platform; PO.ratio = s.ratio || '9:16'; } } catch (e) {}
function poRemember() { try { localStorage.setItem('zippy_poster', JSON.stringify({ design: PO.design, platform: PO.platform, ratio: PO.ratio })); } catch (e) {} }
const PO_RATIOS = [['TikTok', '9:16', 'TikTok<br>9:16'], ['Facebook Reels', '9:16', 'Facebook<br>9:16'], ['YouTube', '16:9', 'YouTube<br>16:9']];
/** this project's story so far (the AI's lines) — for "📝 ဇာတ်ကြောင်းကနေ" */
function poStoryOf(P) { return (P && P.parts || []).map(p => (p.plan || []).map(ln => ln.text).filter(Boolean).join(' ')).filter(Boolean).join('\n').slice(0, 1500); }
function poPrompt() { return window.PosterCore.build({ design: PO.design, platform: PO.platform, ratio: PO.ratio, line1: PO.line1, line2: PO.line2, story: PO.story, count: PO.sel.size }); }
function poOpen() {
  const P = cur(); closeDrawer();
  if (!P || !P.video) { toast('🎬 Video ရွေးထားတဲ့ project ထဲကမှ poster လုပ်လို့ရမယ်'); return; }
  if (!stCan(P)) { toast('🎬 Video ကို ဖတ်လို့ မရသေးပါ — app ပြန်ဖွင့်ကြည့်ပါ'); return; }
  if (!window.PosterCore) return;
  PO.open = true;
  const D = window.PosterCore.designs, st = poStoryOf(P);
  $('poRoot').innerHTML = `<section id="po" role="dialog" aria-label="Poster">
    <div class="poTop"><button class="icon" id="poBack" aria-label="Back">←</button><div><b>🖼 Poster ဖန်တီးရန်</b><small>${esc(P.name)} · ပုံရွေး → Design ရွေး → AI ဆီပို့</small></div></div>
    <div class="poBody">
      <section class="poSec"><div class="poHead"><span class="poStep">1</span><div><b>ပုံ ၃–၅ ပုံ ရွေးပါ</b><small id="poHint"></small></div></div>
        <div id="poStatus" role="status"></div><div class="poFrames" id="poFrames"></div>
        <div class="poRow"><button class="btn" data-po="more">↻ တခြားပုံများ</button><button class="btn" data-po="save" id="poSave" disabled>💾 သိမ်းမယ်</button></div></section>
      <section class="poSec"><div class="poHead"><span class="poStep">2</span><div><b>Design ရွေးပါ</b><small id="poDName"></small></div></div>
        <div class="poDs" id="poDs">${D.map((d, i) => `<button class="poD${i === PO.design ? ' sel' : ''}" data-pod="${i}" style="background:${d.bg};background-image:url('${d.file}'),${d.bg};background-size:cover;background-position:center" aria-label="${esc(d.name)}"><span class="n">${String(i + 1).padStart(2, '0')}</span><span class="nm">${esc(d.name)}</span></button>`).join('')}</div></section>
      <section class="poSec"><div class="poHead"><span class="poStep">3</span><div><b>Title နဲ့ ဇာတ်လမ်း</b></div></div>
        <label class="poLab" for="poL1">Title ပထမစာကြောင်း</label><input class="poIn" id="poL1" maxlength="60" placeholder="ဥပမာ – ဆေးမြစ်ရှာသူ">
        <label class="poLab" for="poL2">Title ဒုတိယစာကြောင်း</label><input class="poIn" id="poL2" maxlength="60" placeholder="ဥပမာ – ကံကြမ္မာ ပြောင်းလဲခြင်း">
        <label class="poLab" for="poSt"><span>ဇာတ်လမ်းအကျဉ်း (မထည့်လည်းရ)</span>${st ? '<button class="btn sm" data-po="story">📝 ဇာတ်ကြောင်းကနေ</button>' : ''}</label>
        <textarea class="poIn" id="poSt" maxlength="1500" placeholder="ဇာတ်လမ်းကို ၂–၃ ကြောင်း (ဗလာထားရင် ပုံတွေကနေ AI က ခန့်မှန်းမယ်)"></textarea>
        <div class="poLab">Platform / အချိုး</div>
        <div class="poRat" id="poRat">${PO_RATIOS.map(r => `<button data-por="${r[0]}|${r[1]}" class="${r[0] === PO.platform ? 'on' : ''}">${r[2]}</button>`).join('')}</div></section>
      <section class="poSec"><div class="poHead"><span class="poStep">4</span><div><b>AI ဆီ ပို့ပါ</b><small>ChatGPT · Gemini စတဲ့ AI chat မှာ ပုံနဲ့ prompt ထည့်ပြီး poster ထုတ်ပါ</small></div></div>
        <button class="btn" data-po="copy" style="min-height:50px">📋 Master prompt ကူးမယ်</button>
        <button class="btn gold" data-po="share" id="poShare" style="min-height:54px" disabled>📤 ပုံ + prompt ကို AI app ဆီပို့</button></section>
    </div>
    <div id="poBusy" hidden><div><b class="gtxt">Zippy</b><span id="poBusyT"></span></div></div>
    <video id="poVideo" muted playsinline preload="auto" crossorigin="anonymous" style="position:absolute;width:2px;height:2px;opacity:0;pointer-events:none"></video>
  </section>`;
  $('poL1').value = PO.line1; $('poL2').value = PO.line2; $('poSt').value = PO.story;
  $('poL1').oninput = e => { PO.line1 = e.target.value; }; $('poL2').oninput = e => { PO.line2 = e.target.value; }; $('poSt').oninput = e => { PO.story = e.target.value; };
  $('poBack').onclick = poClose;
  poDName(); poFrames(false);
}
function poClose() { PO.open = false; PO.run++; const v = $('poVideo'); if (v) { try { v.removeAttribute('src'); v.load(); } catch (e) {} } $('poRoot').innerHTML = ''; }
function poDName() { const d = window.PosterCore.designs[PO.design]; $('poDName').textContent = `${String(PO.design + 1).padStart(2, '0')} · ${d.name}`; }
function poBusy(t) { const b = $('poBusy'); if (!b) return; b.hidden = !t; if (t) $('poBusyT').textContent = t; }
function poHint() {
  const n = PO.sel.size; if (!$('poHint')) return;
  $('poHint').textContent = `ရွေးပြီး ${n}/${PO_MAX}`; $('poSave').disabled = !n; $('poShare').disabled = !n;
  $('poSave').textContent = n ? `💾 ${n} ပုံ သိမ်းမယ်` : '💾 ပုံရွေးပြီးမှ';
}
/* sharp, well-exposed, colourful — not a fade / black / flat frame (Zippy_Cut's scoring) */
function poScore(ctx, w, h) {
  const d = ctx.getImageData(0, 0, w, h).data; let sum = 0, sum2 = 0, col = 0, edge = 0, n = 0; const lum = new Float32Array(w * h);
  for (let i = 0, p = 0; i < d.length; i += 4, p++) { const r = d[i], g = d[i + 1], b = d[i + 2], y = .299 * r + .587 * g + .114 * b; lum[p] = y; sum += y; sum2 += y * y; col += Math.abs(r - g) + Math.abs((r + g) / 2 - b); n++; }
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const p = y * w + x; edge += Math.abs(4 * lum[p] - lum[p - 1] - lum[p + 1] - lum[p - w] - lum[p + w]); }
  const mean = sum / n, std = Math.sqrt(Math.max(0, sum2 / n - mean * mean)), colour = col / n, sharp = edge / ((w - 2) * (h - 2));
  let s = sharp * 1.6 + std * 0.9 + colour * 0.5; if (mean < 35 || mean > 225) s *= .25; if (std < 18) s *= .3;
  return s;
}
function poSeek(v, t) { return new Promise(res => { let done = false; const fin = () => { if (done) return; done = true; v.removeEventListener('seeked', fin); res(); }; v.addEventListener('seeked', fin); try { v.currentTime = t; } catch (e) { fin(); } setTimeout(fin, 1500); }); }
const poSay = t => { const e = $('poStatus'); if (e) e.textContent = t; };
async function poFrames(force) {
  const P = cur(), url = stMovieUrl(P), key = url + '|' + PO.refresh;
  if (!force && PO.key === key && PO.frames.length) return poPaint();
  const run = ++PO.run; PO.key = key; PO.frames = []; PO.sel.clear(); poPaint(true);
  const v = $('poVideo'); v.src = url;
  await new Promise(r => { if (v.readyState >= 1) return r(); v.onloadedmetadata = r; v.onerror = r; setTimeout(r, 8000); });
  if (run !== PO.run) return;
  const dur = v.duration || (P.video && P.video.dur) || 0;
  if (!dur || !isFinite(dur) || !v.videoWidth) { poSay('⚠ Video ဖွင့်လို့ မရပါ'); { const f = $('poFrames'); if (f) f.innerHTML = ''; } return; }
  const vw = v.videoWidth, vh = v.videoHeight, land = vw > vh; { const f = $('poFrames'); if (f) f.classList.toggle('land', land); }
  const sw = 48, sh = Math.max(16, Math.round(sw * vh / vw)), sc = document.createElement('canvas'); sc.width = sw; sc.height = sh; const sx = sc.getContext('2d', { willReadFrequently: true });
  const tw = land ? 320 : 200, th = Math.round(tw * vh / vw), tc = document.createElement('canvas'); tc.width = tw; tc.height = th; const tx = tc.getContext('2d');
  const off = (PO.refresh % 3) * 0.33, got = [];
  for (let i = 0; i < PO_SAMPLES; i++) {
    if (run !== PO.run || !PO.open) return;
    const t = dur * (.03 + .94 * ((i + .5 + off) / PO_SAMPLES));
    await poSeek(v, Math.min(dur - .05, t));
    if (run !== PO.run || !PO.open) return;                          // 0.16.3 closed while it looked (→ null.textContent before)
    try { sx.drawImage(v, 0, 0, sw, sh); const s = poScore(sx, sw, sh); tx.drawImage(v, 0, 0, tw, th); got.push({ t, s, thumb: tc.toDataURL('image/jpeg', .72) }); } catch (e) {}
    if (i % 4 === 3) poSay(`ပုံကောင်းတွေ ရှာနေတယ်… ${Math.round((i + 1) / PO_SAMPLES * 100)}%`);
  }
  if (run !== PO.run) return;
  const out = [];
  for (let b = 0; b < PO_FRAMES; b++) { const lo = dur * b / PO_FRAMES, hi = dur * (b + 1) / PO_FRAMES, best = got.filter(x => x.t >= lo && x.t < hi && x.s > 0).sort((a, c) => c.s - a.s)[0]; if (best) out.push(best); }
  PO.frames = out.map((f, i) => ({ id: 'f' + i, t: +f.t.toFixed(3), thumb: f.thumb }));
  poSay(PO.frames.length ? '' : '⚠ ပုံ မရပါ — ↻ ပြန်နှိပ်ပါ');
  poPaint();
}
function poPaint(loading) {
  const box = $('poFrames'); if (!box) return;
  if (loading) { box.innerHTML = Array.from({ length: 8 }, () => '<div class="poF sk"></div>').join(''); $('poStatus').textContent = 'ပုံကောင်းတွေ ရှာနေတယ်…'; poHint(); return; }
  box.innerHTML = PO.frames.map(f => `<button class="poF${PO.sel.has(f.id) ? ' sel' : ''}" data-pof="${f.id}" style="background-image:url(${f.thumb})"><span class="tk">${PO.sel.has(f.id) ? '✓' : ''}</span><span class="tm">${C.mmss(f.t)}</span></button>`).join('');
  poHint();
}
function poTimes() { return PO.frames.filter(f => PO.sel.has(f.id)).map(f => f.t); }
document.addEventListener('click', e => {
  if (!PO.open) return;
  const f = e.target.closest('[data-pof]'), d = e.target.closest('[data-pod]'), r = e.target.closest('[data-por]'), a = e.target.closest('[data-po]');
  if (f) { const id = f.dataset.pof; if (PO.sel.has(id)) PO.sel.delete(id); else { if (PO.sel.size >= PO_MAX) { toast(`အများဆုံး ${PO_MAX} ပုံ`); return; } PO.sel.add(id); } poPaint(); return; }
  if (d) { PO.design = +d.dataset.pod; poRemember(); document.querySelectorAll('#poDs .poD').forEach((x, i) => x.classList.toggle('sel', i === PO.design)); poDName(); return; }
  if (r) { [PO.platform, PO.ratio] = r.dataset.por.split('|'); poRemember(); document.querySelectorAll('#poRat button').forEach(x => x.classList.toggle('on', x === r)); return; }
  if (!a) return;
  const act = a.dataset.po;
  if (act === 'more') { PO.refresh++; poFrames(true); }
  else if (act === 'story') { PO.story = poStoryOf(cur()); $('poSt').value = PO.story; toast('📝 ဇာတ်ကြောင်း ထည့်ပြီး — ပြင်လို့ရ'); }
  else if (act === 'copy') { const t = poPrompt(); if (N) call('copyText', t); else { try { navigator.clipboard.writeText(t).catch(() => {}); } catch (x) {} toast('📋 Master prompt ကူးပြီး'); } window.__poPrompt = t; }
  else if (act === 'save') { const ts = poTimes(); if (!ts.length) return; if (!N) { toast('💾 app ထဲမှာပဲ သိမ်းလို့ရ'); return; } poBusy(`ပုံ ${ts.length} ပုံ အရွယ်အစားအပြည့်နဲ့ သိမ်းနေတယ်…`); call('savePosterFrames', JSON.stringify(ts)); }
  else if (act === 'share') { const ts = poTimes(); if (!ts.length) return; const t = poPrompt(); window.__poPrompt = t; if (!N) { toast('📋 Prompt ကူးပြီး · ပုံပို့တာ app ထဲမှာပဲ'); return; } poBusy('ပုံတွေ ပြင်ဆင်ပြီး AI app ဆီ ပို့နေတယ်…'); call('sharePoster', JSON.stringify(ts), t); }
});
window.ZippyPoster = {
  onSaved(n, where) { poBusy(''); toast(n > 0 ? `✓ ပုံ ${n} ပုံ သိမ်းပြီး · ${where}` : 'ပုံသိမ်းလို့ မရပါ'); },
  onShared(ok) { poBusy(''); toast(ok ? '📋 Prompt ကူးပြီးသား — AI app ထဲမှာ ပုံနဲ့အတူ paste လုပ်ပါ' : 'ပို့လို့ မရပါ'); }
};

/* ───────── 📺 0.6.0 Movie Box (from Zippy_Cut 0.7.9 · 2.11.0) — cards from the "Zippy Videos" Google Sheet
   (the same sheet + Apps Script as Zippy_Cut) · random order every update · today's pick · TOP 10 · NEW · ALL · search
   · a title poster when there is no picture · tap = open the original site (YouTube / TikTok …) ───────── */
const VB = (function () {
  const DAY = 864e5;
  let data = null, loading = false, query = '', order = [], rowOpen = '';
  const SHELF_URL = 'https://mbookshelf.naingdroidapps.com/search-book';                     // 📚 the bookshelf website (the script can also send data.shelf)
  const ROW_IC = [[/workflow|diy/i, '🛠'], [/cartoon|ကာတွန်း/i, '🎨'], [/တရုတ်|chinese|china|c-?drama/i, '🇨🇳'], [/ကိုရီး|korea/i, '🇰🇷'], [/thai|ထိုင်း/i, '🇹🇭']];
  const rowLabel = n => { const f = ROW_IC.find(x => x[0].test(n)); return (f ? f[1] : '▶') + ' ' + n; };
  const rowsOf = () => !data ? [] : (Array.isArray(data.rows) && data.rows.length ? data.rows : [{ name: 'Videos', items: data.items }]).filter(r => r && Array.isArray(r.items) && r.items.length);
  const lsG = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : v; } catch (e) { return d; } };
  const lsS = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };
  const parse = raw => { try { const j = typeof raw === 'string' ? JSON.parse(raw) : raw; return j && j.ok && Array.isArray(j.items) ? j : null; } catch (e) { return null; } };
  const cached = () => parse(call('videosCache') || lsG('zippy_vb_cache', ''));
  const isNew = it => Date.now() - (+it.added || 0) < 7 * DAY;
  const titleOf = it => it.title_mm || it.title || 'ဇာတ်ကား';
  const seenAt = () => +lsG('zippy_vb_seen', '0') || 0;
  const newCount = () => data ? data.items.filter(i => (+i.added || 0) > seenAt()).length : 0;
  const hue = it => { let h = 0; const s = String(it.id || it.link || ''); for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return [350, 215, 20, 265, 190, 40, 300, 160][h % 8]; };
  function shuffle() { if (!data) { order = []; return; } order = data.items.map((_, i) => i); for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; } }
  const ordered = () => data ? order.map(i => data.items[i]).filter(Boolean) : [];
  const IC = { search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-4.2-4.2"/></svg>',
    ref: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/></svg>',
    shuf: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 3h5v5M4 20 21 3M21 16v5h-5M15 15l6 6M4 4l5 5"/></svg>',
    play: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 1.5v13l11-6.5z" fill="currentColor"/></svg>' };
  const ov = document.createElement('div'); ov.id = 'vbOverlay'; ov.setAttribute('aria-hidden', 'true');
  ov.innerHTML = `<div class="vbApp"><header class="vbTop"><button class="vbIb vbBack" type="button" aria-label="Back">←</button><div class="vbBrand">VIDEOS</div><div class="vbSp"></div>
    <button class="vbIb vbSearchBtn" type="button" aria-label="Search">${IC.search}</button><button class="vbIb vbRef" type="button" aria-label="Update">${IC.ref}<i></i></button></header>
    <div class="vbSearch"><span>${IC.search}</span><input class="vbQ" type="text" enterkeyhint="search" autocomplete="off" placeholder="ဇာတ်ကား နာမည် ရိုက်ရှာပါ…"><button class="vbQx" type="button" aria-label="Clear">✕</button></div>
    <main class="vbMain"></main></div>`;
  document.body.appendChild(ov);
  const $v = s => ov.querySelector(s), Q = $v('.vbQ');
  const isOpen = () => ov.classList.contains('open');
  const top = () => { ov.querySelector('.vbApp').scrollTop = 0; };
  function open() { closeDrawer(); ov.classList.add('open'); ov.setAttribute('aria-hidden', 'false'); if (!data) { data = cached(); shuffle(); } render(); top(); refresh(false); markSeen(); }
  function close() { rowOpen = ''; ov.classList.remove('open', 'searching'); ov.setAttribute('aria-hidden', 'true'); Q.value = ''; query = ''; }
  function markSeen() { if (!data || !data.items.length) return; const mx = Math.max(...data.items.map(i => +i.added || 0)); if (mx > seenAt()) lsS('zippy_vb_seen', String(mx)); dots(); }
  function setRef(s) { const b = $v('.vbRef'); b.classList.toggle('busy', s === 'busy'); b.classList.toggle('off', s === 'off'); }
  $v('.vbBack').onclick = close;
  $v('.vbRef').onclick = () => { shuffle(); render(); top(); refresh(true); };
  $v('.vbSearchBtn').onclick = () => { const on = !ov.classList.contains('searching'); ov.classList.toggle('searching', on); if (on) setTimeout(() => Q.focus(), 40); else { Q.value = ''; query = ''; render(); } };
  Q.addEventListener('input', () => { query = Q.value; render(); });
  $v('.vbQx').onclick = () => { Q.value = ''; query = ''; render(); Q.focus(); };
  function refresh(fresh) { if (loading) return; loading = true; setRef('busy'); if (N && N.fetchVideos) call('fetchVideos', !!fresh); else setTimeout(() => window.ZippyVideos.onError(), 50); }
  window.ZippyVideos = {
    onData(raw) { loading = false; const j = parse(raw); if (!j) return this.onError(); lsS('zippy_vb_cache', typeof raw === 'string' ? raw : JSON.stringify(raw));
      const changed = !data || JSON.stringify(data.items) !== JSON.stringify(j.items); data = j; setRef('ok'); if (changed || !order.length) shuffle();
      if (isOpen()) { if (changed) render(); markSeen(); } else dots(); },
    onError() { loading = false; setRef('off'); if (isOpen() && !data) render(); }
  };
  const hl = (text, q) => { const t = String(text || ''); if (!q) return esc(t); const i = t.toLowerCase().indexOf(q.toLowerCase()); return i < 0 ? esc(t) : esc(t.slice(0, i)) + '<mark>' + esc(t.slice(i, i + q.length)) + '</mark>' + esc(t.slice(i + q.length)); };
  const tp = it => `<div class="vbTP" style="--h:${hue(it)}"><span class="vbBar"></span><b>${esc(titleOf(it))}</b><i>ZIPPY • MOVIE</i></div>`;
  function art(it, cls) { const hd = it.thumb_hd || '', src = hd || it.thumb || '';
    const img = src ? `<img class="vbBlur" alt="" src="${esc(src)}" loading="lazy" referrerpolicy="no-referrer"><img class="vbImg" alt="" src="${esc(src)}" loading="lazy" referrerpolicy="no-referrer" data-alt="${esc(hd && it.thumb !== hd ? it.thumb : '')}">` : '';
    return `<div class="${cls} vbArt${src ? '' : ' noimg'}">${img}${tp(it)}${isNew(it) ? '<span class="vbNew">NEW</span>' : ''}</div>`; }
  /* a picture that fails (old TikTok link, no HD) → the small one → the title poster */
  ov.addEventListener('error', e => { const im = e.target; if (!(im instanceof HTMLImageElement)) return; const box = im.closest('.vbArt'); if (!box) return;
    const alt = box.querySelector('.vbImg') && box.querySelector('.vbImg').dataset.alt;
    if (alt && !box.dataset.tried) { box.dataset.tried = '1'; box.querySelectorAll('img').forEach(x => { x.src = alt; }); return; }
    box.querySelectorAll('img').forEach(x => x.remove()); box.classList.add('noimg'); }, true);
  function go(it) { if (/^https:\/\//i.test(it.link || '')) call('openUrl', it.link); else toast('Link မှားနေပါတယ်'); window.__vbOpened = it.link; }
  function card(it) { const b = document.createElement('button'); b.type = 'button'; b.className = 'vbCard'; b.innerHTML = `${art(it, 'vbPoster')}<div class="vbT">${hl(titleOf(it), query)}</div>`; b.onclick = () => go(it); return b; }
  function section(t, sub) { const s = document.createElement('section'); s.className = 'vbRail'; s.innerHTML = `<h3><em>${esc(t)}</em><small>${esc(sub || '')}</small></h3>`; return s; }
  function track(nodes) { const t = document.createElement('div'); t.className = 'vbTrack'; nodes.forEach(n => t.appendChild(n)); return t; }
  function grid(list) { const g = document.createElement('div'); g.className = 'vbGrid'; list.forEach(i => g.appendChild(card(i))); return g; }
  function render() {
    const m = $v('.vbMain'); m.textContent = '';
    if (!data) { m.innerHTML = `<div class="vbEmpty"><b>📺</b><p>${loading ? 'Video စာရင်း ယူနေတယ်…' : 'Internet ဖွင့်ပြီး ↻ ကို နှိပ်ပါ'}</p></div>`; return; }
    const all = ordered();
    if (!all.length) { m.innerHTML = '<div class="vbEmpty"><b>📺</b><p>Video မရှိသေးပါ • မကြာခင် ထည့်ပေးပါမယ်</p></div>'; shelf(m); return; }
    if (query.trim()) { const q = query.trim().toLowerCase(), res = all.filter(i => ((i.title_mm || '') + ' ' + (i.title || '')).toLowerCase().includes(q));
      m.insertAdjacentHTML('beforeend', `<p class="vbCount"><b>${res.length}</b> ကား တွေ့တယ်</p>`);
      if (!res.length) { m.insertAdjacentHTML('beforeend', `<div class="vbEmpty"><p>"${esc(query.trim())}" နဲ့ ဇာတ်ကား မတွေ့ပါ<br>တခြား စကားလုံးနဲ့ ရှာကြည့်ပါ</p></div>`); return; }
      m.appendChild(grid(res)); return; }
    // 0.9.0 rows only: one row per tab of the "Zippy Pro Videos" sheet (newest first) · 📚 the bookshelf at the end
    if (rowOpen) { const R = rowsOf().find(r => r.name === rowOpen); if (R) { const s = section(rowLabel(R.name), `${R.items.length} ကား`); s.querySelector('h3').insertAdjacentHTML('afterbegin', '<button class="vbIb vbRowBack" type="button" aria-label="Back">←</button>'); s.querySelector('.vbRowBack').onclick = () => { rowOpen = ''; render(); top(); }; m.appendChild(s); m.appendChild(grid(R.items)); return; } rowOpen = ''; }
    rowsOf().forEach(R => {
      const s = section(rowLabel(R.name), `${R.items.length} ကား`);
      if (R.items.length > 6) { const b = document.createElement('button'); b.type = 'button'; b.className = 'vbMore'; b.textContent = 'အားလုံး ›'; b.onclick = () => { rowOpen = R.name; render(); top(); }; s.querySelector('h3').appendChild(b); }
      s.appendChild(track(R.items.slice(0, 30).map(card))); m.appendChild(s);
    });
    shelf(m);
  }
  function shelf(m) {
    const url = (data && data.shelf) || SHELF_URL, s = section('📚 စာအုပ်စင်', '');
    const b = document.createElement('button'); b.type = 'button'; b.className = 'vbShelf'; b.disabled = !url;
    b.innerHTML = '<span class="vbShI">📚</span><span class="vbShT"><b>စာအုပ်စင် ဖွင့်မယ်</b><small>' + (url ? 'app ထဲမှာပဲ ရွေးဖတ် · ⬇ ဒေါင်းလို့ရ' : 'မကြာခင် ဖွင့်ပေးပါမယ်') + '</small></span><span class="vbShC">›</span>';
    b.onclick = () => { if (!url) return; window.__vbShelf = url; if (!call('openWeb', url, 'စာအုပ်စင်') && !N) toast('📚 (preview) ' + url); };
    s.appendChild(b); m.appendChild(s);
  }
  function dots() { const n = newCount(); const b = $('menuBtn'); if (b) b.classList.toggle('vbNewDot', !!n); return n; }
  data = cached(); shuffle(); dots();
  setTimeout(() => { if (!isOpen() && !loading) refresh(false); }, 4000);
  if (!document.querySelector('link[data-vbfont]')) { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = 'https://fonts.googleapis.com/css2?family=Bebas+Neue&display=swap'; l.setAttribute('data-vbfont', ''); document.head.appendChild(l); }
  return { open, close, isOpen, newCount: () => newCount(), back() { if (rowOpen) { rowOpen = ''; render(); top(); } else close(); } };
})();
/** ☰ the menu cards */
function boxCards() {
  const n = VB.newCount(); dlLoad(); const na = DLS.list.filter(o => o.state === 'run' || o.state === 'wait').length;
  return `<div class="dcards"><button class="dcard vb" id="vbCard"><span class="ic">▶</span><span class="tx"><b>VIDEOS</b><small>${n ? `Video အသစ် ${n} ခု` : 'Movie Box · ဇာတ်ကား recap တွေ ကြည့်ရန်'}</small></span>${n ? `<span class="dot">${n > 9 ? '9+' : n}</span>` : ''}<span class="ch">›</span></button>
    <button class="dcard po" id="poCard"><span class="ic">🖼</span><span class="tx"><b>POSTER</b><small>ဒီ project ရဲ့ ပုံတွေနဲ့ AI poster · Design ၃၀</small></span><span class="ch">›</span></button>
    <button class="dcard dl" id="dlCard"><span class="ic">⬇</span><span class="tx"><b>DOWNLOADS</b><small>${na ? `⬇ ${na} ခု ဒေါင်းနေတယ်` : 'တရားတော် · စာအုပ် · YouTube — ဒေါင်းထားတာ အကုန်'}</small></span>${na ? `<span class="dot dlDot">${na}</span>` : ''}<span class="ch">›</span></button>
    <button class="dcard ve" id="veCard"><span class="ic">🎞</span><span class="tx"><b>VIDEO EDITOR</b><small>ပုံ + video ဆက် · ✂ ဖြတ် · စာ · Music</small></span><span class="ch">›</span></button></div>`;
}

/* ───────── ⬇ 0.19.0 Downloads — like Chrome's: everything the app downloads (🎧 တရားတော် · 📚 books / files · ▶ YouTube)
   ⬇ now (% · MB · speed · ✕) on top · done ones by day below (▶ open · 📤 share · 🅶 use · 🗑) · the phone keeps downloading when you leave ───────── */
const DLS = { list: [], open: false, f: 'all', st: {}, watch: '' };
const DL_KIND = { dhamma: ['🎧', 'တရားတော်'], file: ['📚', 'စာအုပ် / ဖိုင်'], yt: ['▶', 'YouTube'] };
function dlLoad() { if (!N) { DLS.list = window.__dlList || DLS.list; return; } try { const a = JSON.parse(call('downloads') || '[]'); if (Array.isArray(a)) DLS.list = a; } catch (e) {} }
const dlMb = b => { b = +b || 0; return b >= 1073741824 ? (b / 1073741824).toFixed(2) + ' GB' : (b / 1048576).toFixed(b >= 104857600 ? 0 : 1) + ' MB'; };
const dlRun = o => o.state === 'run' || o.state === 'wait';
function dlText(o) {
  if (o.state === 'done') return '✓ ' + (o.total ? dlMb(o.total) : 'ပြီးပြီ');
  if (o.state === 'fail') return '⚠ ' + (o.err || 'မရပါ');
  if (o.state === 'stop') return '⏸ ရပ်ထားတယ်' + (o.got ? ' · ' + dlMb(o.got) : '');
  if (o.state === 'wait') return '⏳ စောင့်နေတယ်';
  const pc = +o.pct || 0, eta = o.speed > 0 && o.total > o.got ? Math.round((o.total - o.got) / o.speed) : 0;
  return [pc ? Math.floor(pc) + '%' : '', o.total ? dlMb(o.got) + ' / ' + dlMb(o.total) : o.got ? dlMb(o.got) : '', o.speed ? dlMb(o.speed) + '/s' : '', eta ? '⏳ ' + hms(eta) : '', o.kind === 'yt' && o.stage ? o.stage : ''].filter(Boolean).join(' · ') || '⬇ …';
}
function dlDay(t) { const d = new Date(+t || 0), n = new Date(), y = new Date(Date.now() - 864e5);
  return d.toDateString() === n.toDateString() ? 'ဒီနေ့' : d.toDateString() === y.toDateString() ? 'မနေ့က' : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
function dlOpen() {
  closeDrawer(); dlLoad(); DLS.open = true;
  let el = $('dlPage'); if (!el) { el = document.createElement('div'); el.id = 'dlPage'; $('app').appendChild(el); el.onclick = dlClick; }
  el.hidden = false; dlRender();
}
function dlClose() { DLS.open = false; const el = $('dlPage'); if (el) { el.hidden = true; el.innerHTML = ''; } }
function dlItem(o) {
  const k = DL_KIND[o.kind] || DL_KIND.file, run = dlRun(o), b = (act, lab, t) => `<button type="button" class="dlB" data-dla="${act}:${o.id}" aria-label="${t}">${lab}</button>`;
  const btns = run ? b('cancel', '✕', 'Stop')
    : o.state === 'done' ? (pdfIs(o) ? b('open', '📖', 'Read') + b('rec', '🎙', 'Audio Book') : b('open', '▶', 'Open')) + b('share', '📤', 'Share') + (o.kind === 'dhamma' ? b('use', '🅶', 'Use') : '') + b('del', '🗑', 'Delete')
    : (o.kind !== 'yt' && o.url ? b('retry', '↻', 'Retry') : '') + b('del', '🗑', 'Delete');
  return `<div class="dlI ${esc(o.state)}"><span class="dlIc">${k[0]}</span><div class="dlM"><b>${esc(o.name || 'download')}</b>
    <small class="dlTx" data-dl="${o.id}">${esc(dlText(o))}</small>${run ? `<div class="dhBar"><i class="dlBarI" data-dl="${o.id}" style="width:${(+o.pct || 0).toFixed(1)}%"></i></div>` : ''}</div><div class="dlA">${btns}</div></div>`;
}
function dlRender() {
  const el = $('dlPage'); if (!el || el.hidden) return;
  const L = DLS.list.filter(o => DLS.f === 'all' || o.kind === DLS.f), act = L.filter(dlRun), rest = L.filter(o => !dlRun(o));
  let days = '', last = '';
  rest.forEach(o => { const dd = dlDay(o.t); if (dd !== last) { days += `<div class="dlDay">${dd}</div>`; last = dd; } days += dlItem(o); });
  const nAll = DLS.list.filter(dlRun).length;
  el.innerHTML = `<div class="dlTop"><button type="button" data-dla="close" aria-label="Back">←</button><b>⬇ Downloads</b><span class="small mute">${nAll ? nAll + ' ခု ဒေါင်းနေတယ်' : ''}</span></div>
    <div class="dlF">${[['all', 'အားလုံး'], ['dhamma', '🎧 တရားတော်'], ['file', '📚 စာအုပ် / ဖိုင်'], ['yt', '▶ YouTube']].map(([k, l]) => `<button type="button" class="dhc${DLS.f === k ? ' on' : ''}" data-dlf="${k}">${l}</button>`).join('')}</div>
    <div class="dlL">${act.length ? `<div class="dlDay">⬇ ဒေါင်းနေတယ် <small class="dim">· app ပိတ်လည်း ဆက်ဒေါင်းမယ်</small></div>${act.map(dlItem).join('')}` : ''}${days}
    ${L.length ? '' : `<div class="dlNo"><div class="dlNoI">⬇</div><b>ဘာမှ မဒေါင်းရသေးဘူး</b><div class="small mute">🎧 DhammaDownload · 📚 စာအုပ်စင် · ▶ YouTube က ဒေါင်းတာတွေ ဒီမှာ စုပြမယ် — ဒေါင်းနေတာကိုလည်း ဒီမှာ စောင့်ကြည့်လို့ရ</div>
      <div class="row" style="justify-content:center"><button type="button" class="btn gold" data-dla="site">🌐 DhammaDownload</button></div></div>`}</div>`;
}
function dlClick(e) {
  const f = e.target.closest('[data-dlf]'); if (f) { DLS.f = f.dataset.dlf; dlRender(); return; }
  const b = e.target.closest('[data-dla]'); if (!b) return;
  const [what, id] = b.dataset.dla.split(':');
  if (what === 'close') return dlClose();
  if (what === 'site') { dlClose(); let P = cur(); if (!isDhamma(P)) return act('new_dhamma'); return call('openDhammaSite', DH.SITE_URL, P.id); }
  const o = DLS.list.find(x => x.id === id); if (!o) return;
  if (what === 'cancel') { call('dlCancel', id); return; }
  if (what === 'retry') { call('dlRetry', id); return; }
  if (what === 'open') { window.__dlAct = 'open:' + id; if (pdfIs(o)) { rdOpen(pdfSrcOf(o), o.name, o.id); return; } call('dlOpen', id); return; }
  if (what === 'rec') { window.__dlAct = 'rec:' + id; const r = pdfOpenSrc(pdfSrcOf(o)); if (!r || !r.ok) { toast('📖 ' + (PDF_ERR[r && r.err] || PDF_ERR.bad)); return; }
    const P = S.projects.find(q => isBook(q) && q.pdf && q.pdf.src === pdfSrcOf(o)); pdfBook(pdfSrcOf(o), o.name, r.pages, P ? vosState(P).k : 0, o.id); return; }
  if (what === 'share') { call('dlShare', id); window.__dlAct = 'share:' + id; return; }
  if (what === 'use') { dlClose(); call('dlUse', id); window.__dlAct = 'use:' + id; return; }
  if (what === 'del') {
    sheet('🗑 ' + String(o.name).slice(0, 40), '<div class="small mute">စာရင်းကပဲ ဖျက်မလား · ဖုန်းထဲက ဖိုင်ပါ ဖျက်မလား</div>', [
      { label: 'စာရင်းကပဲ', fn: () => { call('dlRemove', id, false); window.__dlAct = 'remove:' + id; } },
      { label: '🗑 ဖိုင်ပါ ဖျက်', gold: true, fn: () => { call('dlRemove', id, true); window.__dlAct = 'delete:' + id; } }]);
  }
}
/* the phone's list came: quick % on the bars · a whole redraw when something started / ended */
function dlUpdate(list) {
  if (!Array.isArray(list)) return; DLS.list = list;
  let changed = false; const st = {};
  list.forEach(o => { st[o.id] = o.state; if (DLS.st[o.id] !== o.state) changed = true; });
  if (Object.keys(DLS.st).length !== list.length) changed = true; DLS.st = st;
  if (changed) { dlRender(); const P = cur(); if (hasDh(P)) updateLive();
    const w = DLS.watch && list.find(o => o.id === DLS.watch); if (w && w.state !== 'run' && w.state !== 'wait') { DLS.watch = ''; if (w.state === 'done') dlWatchDone(w); } const dot = document.querySelector('#dlCard small'); if (dot) dot.textContent = list.filter(dlRun).length ? `⬇ ${list.filter(dlRun).length} ခု ဒေါင်းနေတယ်` : 'တရားတော် · စာအုပ် · YouTube — ဒေါင်းထားတာ အကုန်'; return; }
  list.forEach(o => { if (!dlRun(o)) return;
    document.querySelectorAll(`.dlBarI[data-dl="${o.id}"]`).forEach(b => { b.style.width = (+o.pct || 0).toFixed(1) + '%'; });
    document.querySelectorAll(`.dlTx[data-dl="${o.id}"]`).forEach(t => { t.textContent = dlText(o); }); });
}
/* 📚 0.24.0 the book you just downloaded is here → 📖 (only while you still look at ⬇ Downloads) */
function dlWatchDone(o) { if (!DLS.open || RD.open || VS.open) return; if (pdfIs(o)) { toast('✓ ' + String(o.name).slice(0, 40) + ' — 📖 ဖွင့်ပြီ'); rdOpen(pdfSrcOf(o), o.name, o.id); } }
/* after a start: talks that finished for a 🅶 project while the page was not there */
function dlPending() {
  dlLoad(); DLS.list.forEach(o => { DLS.st[o.id] = o.state; });
  DLS.list.filter(o => o.kind === 'dhamma' && o.state === 'done' && o.pid && !o.used && o.path).forEach(o => {
    const P = proj(o.pid); call('dlUsed', o.id); if (!P) return; dhState(P);
    dhSetAudio(P, { path: o.path, name: o.name, sec: +o.sec || 0, mb: Math.round((+o.total || 0) / 104857.6) / 10, url: o.url });
  });
}

/* ───────── 📖 0.24.0 the app's own PDF reader — a downloaded book (📚 စာအုပ်စင်) opens HERE (no PDF app needed):
   ◀ ▶ / swipe = flip · two fingers = bigger / smaller · double tap = zoom there · drag = move · the page you were on is kept
   🎙 = this book as a 🅴 Audio Book: every page is one "line" in the 🎙 Studio (the page shows while you read it aloud) ───────── */
const PDFI = {};                                                          // src → { page: {url, w, ar} | {want} | {err} }
const PZS = {};                                                           // a zoom view's state: {tag, s, x, y}
const RD = { open: false, src: '', name: '', pages: 0, i: 0, ar: 0.707, key: '', dl: '' };
const pdfIs = o => !!o && (/\.pdf$/i.test(String(o.name || '')) || /pdf/i.test(String(o.mime || '')));
const pdfSrcOf = o => (o && (o.uri || o.path)) || '';
const pdfUrl = path => window.__pdfUrl ? window.__pdfUrl(path) : stVoiceUrl(path);
const PDF_ERR = { gone: 'ဖိုင် မရှိတော့ပါ (ဖျက်/ရွှေ့ထားလား?)', lock: 'Password ပါတဲ့ PDF — ဖွင့်လို့ မရပါ', bad: 'PDF ဖိုင် ပျက်နေတယ် / ဖွင့်လို့ မရပါ', memory: 'ဖုန်း memory မလောက်ပါ', page: 'ဒီစာမျက်နှာ မရှိပါ' };
/** how wide a page is drawn (px): enough for the screen, sharper when zoomed in */
function pdfW(hi) { const w = Math.min(innerWidth || 400, 900) * Math.max(1, window.devicePixelRatio || 2) * (hi ? 2.3 : 1.35); return Math.max(500, Math.min(hi ? 2400 : 1600, Math.round(w / 100) * 100)); }
function pdfNeed(src, i, hi) {
  if (!src || i < 0) return; const c = PDFI[src] = PDFI[src] || {}, e = c[i] || {}, w = pdfW(hi);
  if ((e.w || 0) >= w || (e.want || 0) >= w || (e.err && !hi)) return;
  c[i] = Object.assign(e, { want: w }); call('pdfPage', src, i, w);
}
function pdfOpenSrc(src) { let r = null; try { r = JSON.parse(call('pdfOpen', src) || 'null'); } catch (e) {} return r; }

/* ── pinch · pan · double tap · swipe on one page picture (.pzV > .pzP > img) ── */
function pzLay(v, st) {
  const p = v.querySelector('.pzP'); if (!p) return;
  const vw = v.clientWidth || 1, vh = v.clientHeight || 1, ar = +v.dataset.ar || 0.707;
  const W = vw > vh ? Math.min(vw, vh * ar) : vw, H = W / ar, cw = W * st.s, ch = H * st.s;      // a wide window (PC · tablet): the whole page · a phone: its width
  st.x = cw <= vw ? (vw - cw) / 2 : Math.min(0, Math.max(vw - cw, st.x));
  st.y = ch <= vh ? (vh - ch) / 2 : Math.min(0, Math.max(vh - ch, st.y));
  p.style.width = W + 'px'; p.style.height = H + 'px'; p.style.transform = `translate(${st.x + (st.dx || 0)}px,${st.y}px) scale(${st.s})`;
}
function pzMount(v, id, tag, o) {
  if (!v) return null; o = o || {};
  let st = PZS[id]; if (!st || st.tag !== tag) st = PZS[id] = { tag, s: 1, x: 0, y: 0, dx: 0 };
  st.dx = 0; pzLay(v, st);
  const pts = new Map(); let g = null, lastUp = 0, lastX = 0, lastY = 0;
  const zoomAt = (s, mx, my) => { const r = v.getBoundingClientRect(), px = mx - r.left, py = my - r.top, k = s / st.s; st.x = px - (px - st.x) * k; st.y = py - (py - st.y) * k; st.s = s; pzLay(v, st); if (o.onZoom) o.onZoom(s); };
  v.onpointerdown = e => {
    v.setPointerCapture && v.setPointerCapture(e.pointerId); pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.size === 1) g = { m: '', x0: e.clientX, y0: e.clientY, sx: st.x, sy: st.y, t0: Date.now(), moved: false };
    else if (pts.size === 2) { const [a, b] = [...pts.values()]; g = { m: 'pinch', d0: Math.hypot(a.x - b.x, a.y - b.y) || 1, s0: st.s, x0: st.x, y0: st.y, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, moved: true }; st.dx = 0; pzLay(v, st); }
  };
  v.onpointermove = e => {
    if (!pts.has(e.pointerId) || !g) return; pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (g.m === 'pinch' && pts.size >= 2) {
      const [a, b] = [...pts.values()], d = Math.hypot(a.x - b.x, a.y - b.y), s = Math.max(1, Math.min(5, g.s0 * d / g.d0)), r = v.getBoundingClientRect();
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2, px = g.mx - r.left, py = g.my - r.top, k = s / g.s0;
      st.s = s; st.x = px - (px - g.x0) * k + (mx - g.mx); st.y = py - (py - g.y0) * k + (my - g.my); pzLay(v, st); return;
    }
    const dx = e.clientX - g.x0, dy = e.clientY - g.y0;
    if (!g.m) { if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return; g.moved = true;
      const wide = (v.clientWidth || 1) * st.s > v.clientWidth + 2; g.m = !wide && o.onFlip && Math.abs(dx) > Math.abs(dy) * 1.2 ? 'swipe' : 'pan'; }
    if (g.m === 'swipe') { st.dx = dx; pzLay(v, st); return; }
    st.x = g.sx + dx; st.y = g.sy + dy; pzLay(v, st);
  };
  const up = e => {
    if (!pts.has(e.pointerId)) return; pts.delete(e.pointerId);
    if (pts.size === 1 && g && g.m === 'pinch') { const [a] = [...pts.values()]; g = { m: 'pan', x0: a.x, y0: a.y, sx: st.x, sy: st.y, moved: true }; if (o.onZoom) o.onZoom(st.s); return; }
    if (pts.size || !g) return;
    const gg = g; g = null;
    if (gg.m === 'swipe') { const dx = st.dx, lim = (v.clientWidth || 1) * 0.18; st.dx = 0;
      if (Math.abs(dx) > lim) { o.onFlip(dx < 0 ? 1 : -1); return; } pzLay(v, st); return; }
    if (gg.moved) return;
    const now = Date.now();
    if (now - lastUp < 300 && Math.hypot(e.clientX - lastX, e.clientY - lastY) < 30) { lastUp = 0; zoomAt(st.s > 1.05 ? 1 : 2.5, e.clientX, e.clientY); return; }
    lastUp = now; lastX = e.clientX; lastY = e.clientY;
    if (o.onTap) { const r = v.getBoundingClientRect(), fx = (e.clientX - r.left) / (r.width || 1); setTimeout(() => { if (lastUp === now) o.onTap(fx); }, 310); }
  };
  v.onpointerup = up; v.onpointercancel = up;
  v.onwheel = e => { if (!e.ctrlKey && !e.metaKey) { if (st.s > 1.01 || (v.clientWidth / (+v.dataset.ar || .707)) > v.clientHeight) { e.preventDefault(); st.x -= e.deltaX; st.y -= e.deltaY; pzLay(v, st); } return; }
    e.preventDefault(); zoomAt(Math.max(1, Math.min(5, st.s * (e.deltaY < 0 ? 1.15 : 1 / 1.15))), e.clientX, e.clientY); };
  return st;
}
/** a page's picture into a view (it may come later: ⏳ until then) */
function pzShow(v, src, i, hi) {
  if (!v) return; const e = (PDFI[src] || {})[i] || {}, img = v.querySelector('img'), sp = v.querySelector('.pzSpin');
  if (e.url) { if (e.ar) v.dataset.ar = e.ar; if (img && img.dataset.u !== e.url) { img.dataset.u = e.url; img.src = e.url; } if (sp) sp.hidden = true; const st = PZS[v.dataset.pz]; if (st) pzLay(v, st); }
  else if (sp) { sp.hidden = false; sp.textContent = e.err ? '⚠ ' + (PDF_ERR[e.err] || e.err) : `⏳ စာမျက်နှာ ${i + 1}`; }
  if (!e.err || hi) pdfNeed(src, i, hi);
}

/* ── the reader ── */
function rdOpen(src, name, dl, at) {
  if (!src) { toast('ဖိုင် မရှိတော့ပါ'); return false; }
  const r = pdfOpenSrc(src);
  if (!r || !r.ok) { toast('📖 ' + (PDF_ERR[r && r.err] || PDF_ERR.bad)); return false; }
  S.pdfPos = S.pdfPos || {};
  Object.assign(RD, { open: true, src, name: String(name || 'book.pdf'), pages: +r.pages || 1, ar: +r.ar || 0.707, key: r.key || src, dl: dl || '' });
  RD.i = Math.max(0, Math.min(RD.pages - 1, at != null ? +at : (+S.pdfPos[RD.key] || 0)));
  let el = $('rd'); if (!el) { el = document.createElement('div'); el.id = 'rd'; document.body.appendChild(el); el.onclick = rdClick; el.oninput = e => { if (e.target.id === 'rdSl') { const n = $('rdN'); if (n) n.textContent = `${e.target.value} / ${RD.pages}`; } }; el.onchange = e => { if (e.target.id === 'rdSl') rdGo(+e.target.value - 1); }; }
  el.hidden = false;
  el.innerHTML = `<div class="rdTop"><button type="button" data-rd="close" aria-label="Back">←</button><b>📖 ${esc(RD.name.replace(/\.pdf$/i, ''))}</b>
      <button type="button" class="rdRec" data-rd="rec" aria-label="Audio Book">🎙 Audio Book</button></div>
    <div class="pzV rdV" id="rdV" data-pz="rd" data-ar="${RD.ar}"><div class="pzP"><img alt="" draggable="false"></div><div class="pzSpin">⏳</div></div>
    <div class="rdBot"><button type="button" data-rd="prev" aria-label="Previous page">◀</button>
      <input type="range" id="rdSl" min="1" max="${RD.pages}" value="${RD.i + 1}" aria-label="Page"><span id="rdN">${RD.i + 1} / ${RD.pages}</span>
      <button type="button" data-rd="next" aria-label="Next page">▶</button></div>`;
  rdGo(RD.i, 0);
  return true;
}
function rdClose() { RD.open = false; const el = $('rd'); if (el) { el.hidden = true; el.innerHTML = ''; } save(); }
function rdGo(i, dir) {
  if (!RD.open) return; i = Math.max(0, Math.min(RD.pages - 1, i));
  const v = $('rdV'); if (!v) return;
  if (i === RD.i && dir) { const st = PZS.rd; if (st) { st.dx = 0; pzLay(v, st); } return; }
  RD.i = i; S.pdfPos = S.pdfPos || {}; S.pdfPos[RD.key] = i; save();
  const img = v.querySelector('img'); if (img) { img.removeAttribute('src'); img.dataset.u = ''; }
  const e = (PDFI[RD.src] || {})[i]; v.dataset.ar = (e && e.ar) || RD.ar;
  pzMount(v, 'rd', RD.src + '#' + i, { onFlip: d => rdGo(RD.i + d, d), onTap: fx => { if (fx < 0.18) rdGo(RD.i - 1, -1); else if (fx > 0.82) rdGo(RD.i + 1, 1); },
    onZoom: s => { if (s >= 1.9) pzShow(v, RD.src, RD.i, true); } });
  if (dir) { v.classList.remove('rdIn', 'rdInL'); void v.offsetWidth; v.classList.add(dir > 0 ? 'rdIn' : 'rdInL'); }
  pzShow(v, RD.src, i);
  pdfNeed(RD.src, i + 1); pdfNeed(RD.src, i - 1);                        // the next / the one before, ready for the flip
  const sl = $('rdSl'), n = $('rdN'); if (sl) sl.value = i + 1; if (n) n.textContent = `${i + 1} / ${RD.pages}`;
  const b = document.querySelectorAll('#rd [data-rd="prev"],#rd [data-rd="next"]'); if (b.length === 2) { b[0].disabled = i <= 0; b[1].disabled = i >= RD.pages - 1; }
}
function rdClick(e) {
  const b = e.target.closest('[data-rd]'); if (!b || b.disabled) return;
  const a = b.dataset.rd;
  if (a === 'close') return rdClose();
  if (a === 'prev') return rdGo(RD.i - 1, -1);
  if (a === 'next') return rdGo(RD.i + 1, 1);
  if (a === 'rec') return pdfBook(RD.src, RD.name, RD.pages, RD.i, RD.dl);
}
document.addEventListener('keydown', e => { if (!RD.open || VS.open) return; if (e.key === 'ArrowRight') rdGo(RD.i + 1, 1); else if (e.key === 'ArrowLeft') rdGo(RD.i - 1, -1); else if (e.key === 'Escape') rdClose(); });
window.addEventListener('resize', () => { const v = $('rdV'); if (RD.open && v && PZS.rd) pzLay(v, PZS.rd); const w = $('vosPz'); if (w && PZS.vos) pzLay(w, PZS.vos); });

/* ── 🎙 the book → a 🅴 Audio Book project: one line a page (the Studio shows the page while you read it) ── */
function pdfBook(src, name, pages, at, dl) {
  let P = S.projects.find(q => isBook(q) && q.pdf && q.pdf.src === src);
  if (!P) {
    const title = String(name || 'Book').replace(/\.pdf$/i, '').replace(/[-_]+/g, ' ').trim().slice(0, 60) || 'Audio Book';
    P = makeProject({ name: '📖 ' + title }); bookSetup(P);
    P.pdf = { src, name: String(name || ''), pages: +pages || 1, dl: dl || '' };
    P.parts = [{ title, plan: Array.from({ length: P.pdf.pages }, (_, k) => ({ letter: '', text: 'စာမျက်နှာ ' + (k + 1), pg: k, times: [0, 0], talks: [] })), rec: {}, ov: {} }];
    S.projects.unshift(P); saveNow();
  }
  rdClose(); dlClose();
  openProject(P.id);
  if (!P.msgs.some(m => m.card && m.card.type === 'book')) bookCard(P);
  const v = vosState(P); v.pi = 0; v.k = Math.max(0, Math.min((P.pdf.pages || 1) - 1, +at || 0)); VS.nav = true; save();
  vosOpen();
}
/** 🎙 Studio: the page picture in the canvas (zoom · move) — the line's text is only "စာမျက်နှာ N" */
function vosPdfPg(P, i, key) { if (!isBook(P) || !P.pdf || !P.parts[i]) return null; const ln = P.parts[i].plan[+key]; return ln && ln.pg != null ? +ln.pg : null; }
function vosPdf(keep) {
  const P = cur(), v = $('vosPz'); if (!P || !v || !P.pdf) return;
  const pg = +v.dataset.pg, src = P.pdf.src;
  if (keep && keep.img && keep.img.dataset.u && +keep.pg === pg) { const n = v.querySelector('img'); if (n) n.replaceWith(keep.img); }
  if (!PDFI[src] || !('__open' in PDFI[src])) { const r = pdfOpenSrc(src); PDFI[src] = PDFI[src] || {}; PDFI[src].__open = r && r.ok ? 1 : 0;
    if (!(r && r.ok)) { PDFI[src][pg] = { err: (r && r.err) || 'bad' }; } else if (r.ar) v.dataset.ar = r.ar; }
  const e = PDFI[src][pg]; if (e && e.ar) v.dataset.ar = e.ar;
  pzMount(v, 'vos', src + '#' + pg, { onZoom: s => { if (s >= 1.9) pzShow(v, src, pg, true); } });
  pzShow(v, src, pg); if (PDFI[src].__open) pdfNeed(src, pg + 1);
}
/** a page came from the phone → wherever it shows now */
function pdfGot(o) {
  if (!o || !o.src) return; const c = PDFI[o.src] = PDFI[o.src] || {};
  if (o.err) { if (!(c[o.i] && c[o.i].url)) c[o.i] = { err: o.err }; else delete c[o.i].want; }
  else { const old = c[o.i] || {}; if (!old.url || (+o.w || 0) >= (old.w || 0)) c[o.i] = { url: pdfUrl(o.path), w: +o.w || 0, ar: o.pw && o.ph ? o.pw / o.ph : old.ar || 0 }; }
  const r = $('rdV'); if (RD.open && r && RD.src === o.src && RD.i === o.i) pzShow(r, o.src, o.i);
  const w = $('vosPz'); if (w && +w.dataset.pg === o.i && (cur() || {}).pdf && cur().pdf.src === o.src) pzShow(w, o.src, o.i);
}

/* browser (no phone): fake ✂ and 🎬 */
let mockStop = false;
function mockAi(P, i) {
  aiJob = { pid: P.id, i, pct: 0, t0: Date.now() }; updateLive(); bot('', null, { type: 'cut', i }, P); cutClock(); let p = 0;
  const t = setInterval(() => { p += 12; if (p < 100) window.Recap.onAiProgress(i, p); else { clearInterval(t); window.Recap.onAiDone(i, true, { mb: +(16 + Math.random() * 4).toFixed(1), timecode: true }); } }, 110);
}
function mockBuild(plan) {
  mockStop = false; let pct = 0;
  const t = setInterval(() => {
    if (mockStop) { clearInterval(t); window.Recap.onBuildDone({ ok: false, error: 'cancelled' }); return; }
    pct += 4; window.Recap.onBuild({ pct, text: pct < 15 ? '🎙 အသံ' : pct < 96 ? `🎬 အပိုင်း ${Math.ceil(pct / 96 * plan.lines.length)} / ${plan.lines.length}` : '🔗 ပေါင်းနေတယ်…' });
    if (pct >= 100) { clearInterval(t); window.Recap.onBuildDone({ ok: true, sec: C.totals([plan.lines], plan.rate).est, mb: 210.5, name: 'Zippy_Recap_preview.mp4', codec: 'hw' }); }
  }, 120);
}

/* boot */
(function boot() {
  voices();
  if (!S.projects.length) { const P = makeProject(); S.projects.push(P); S.cur = P.id; }
  setTimeout(devRead, 1200);
  setTimeout(aiResume, 900);                                     // 🐞 0.16.3 the page started again while ✂ ran (low memory)                                     // ⚙ 0.10.0 the phone's spec (cheap · every start)
  if (!proj(S.cur)) S.cur = S.projects[0].id;
  if (N && call('isBuilding')) buildPid = proj(S.buildPid) ? S.buildPid : S.cur;   // the page came back while a build runs (renderer restart)
  else if (S.buildPid) { const P = proj(S.buildPid); S.buildPid = ''; if (P) bot('⚠ ထုတ်နေတုန်း app ပိတ်သွားတယ် — ပြန်ထုတ်ရင် ပြီးပြီးသား အပိုင်း ပြန်မလုပ်ဘူး', [ch('🎬 ဆက်ထုတ်', 'render_go', true)], null, P); }
  openProject(S.cur, false);
  setTimeout(dlPending, 1500);
  setTimeout(dhResume, 1300);                                    // 🅶 0.21.0 the render went on while the app was closed                                   // ⬇ 0.19.0 a talk finished while the page was away → into its project
  setTimeout(() => { if (call('takeOpen') === 'downloads') dlOpen(); }, 2500);   // ⬇ tapped the download notification
  // 🎬 0.4.0 the intro (not when the page comes back while a build runs) → 🔑 the pass key
  if (buildPid) licGate(); else introRun(licGate);
})();
})();
