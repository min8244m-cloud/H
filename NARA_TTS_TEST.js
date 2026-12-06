
const assert = require('node:assert/strict');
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
function naraJoinWavs(buffers) {
  const parsed=buffers.map(buf=>{
    const v=new DataView(buf), u8=new Uint8Array(buf);
    if (v.byteLength<44 || String.fromCharCode(...u8.slice(0,4))!=='RIFF' || String.fromCharCode(...u8.slice(8,12))!=='WAVE') throw new Error('bad wav');
    let pos=12, fmt=null, data=null;
    while(pos+8<=v.byteLength) {
      const id=String.fromCharCode(...u8.slice(pos,pos+4)), size=v.getUint32(pos+4,true), start=pos+8;
      if (start+size>v.byteLength) throw new Error('bad chunk');
      if(id==='fmt ') fmt=u8.slice(start,start+size);
      if(id==='data') data=u8.slice(start,start+size);
      pos=start+size+(size&1);
    }
    if(!fmt||!data) throw new Error('missing chunk');
    return {fmt,data};
  });
  const f0=parsed[0].fmt;
  if(parsed.some(x=>x.fmt.length!==f0.length || x.fmt.some((b,i)=>b!==f0[i]))) throw new Error('format mismatch');
  const total=parsed.reduce((n,x)=>n+x.data.length,0), out=new Uint8Array(12+8+f0.length+(f0.length&1)+8+total), v=new DataView(out.buffer);
  const write=(at,s)=>{for(let i=0;i<s.length;i++)out[at+i]=s.charCodeAt(i);};
  write(0,'RIFF'); v.setUint32(4,out.length-8,true); write(8,'WAVE');
  let p=12; write(p,'fmt '); v.setUint32(p+4,f0.length,true); out.set(f0,p+8); p+=8+f0.length+(f0.length&1);
  write(p,'data'); v.setUint32(p+4,total,true); p+=8;
  for(const x of parsed){out.set(x.data,p);p+=x.data.length;}
  return out;
}
function wav(samples) {
 const fmt=new Uint8Array([1,0,1,0,0x40,0x1f,0,0,0x80,0x3e,0,0,2,0,16,0]);
 const out=new Uint8Array(44+samples.length*2), v=new DataView(out.buffer);
 const w=(p,s)=>{for(let i=0;i<s.length;i++)out[p+i]=s.charCodeAt(i)};
 w(0,'RIFF');v.setUint32(4,out.length-8,true);w(8,'WAVE');w(12,'fmt ');v.setUint32(16,16,true);out.set(fmt,20);w(36,'data');v.setUint32(40,samples.length*2,true);
 samples.forEach((x,i)=>v.setInt16(44+i*2,x,true));return out.buffer;
}
const chunks=naraSplitText(('မင်္ဂလာပါ။ '.repeat(500)),1800);
assert(chunks.length>1); assert(chunks.every(x=>x.length<=1800));
const merged=naraJoinWavs([wav([1,2]),wav([3,4,5])]);
const dv=new DataView(merged.buffer);
assert.equal(String.fromCharCode(...merged.slice(0,4)),'RIFF');
assert.equal(dv.getUint32(40,true),10);
assert.deepEqual([0,1,2,3,4].map(i=>dv.getInt16(44+i*2,true)),[1,2,3,4,5]);
console.log('Nara chunking and WAV concatenation tests passed');
