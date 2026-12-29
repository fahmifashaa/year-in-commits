'use strict';
// A small GIF writer that runs in a worker, so the page stays smooth while it works.
// Messages: {start:{w,h,keys,samples}} once, {frame,delay} for each frame, {end:true}. Each gets one reply.
let W,H,out,near,palette;
const word=n=>out.push(n&255,n>>8&255);
const bucket=(r,g,b)=>(r>>3)<<10|(g>>3)<<5|b>>3;

// The art is flat colour with soft edges: the most common shades, plus the exact page colours, cover it.
function choose(samples,keys){
  const n=new Uint32Array(32768),sum=new Float64Array(32768*3);
  for(const s of samples){const p=new Uint8ClampedArray(s);
    for(let i=0;i<p.length;i+=4){const k=bucket(p[i],p[i+1],p[i+2]);n[k]++;sum[k*3]+=p[i];sum[k*3+1]+=p[i+1];sum[k*3+2]+=p[i+2]}}
  palette=keys.slice(0,64);const taken=new Set(keys.map(k=>bucket(...k)));
  const common=[...n.keys()].filter(k=>n[k]&&!taken.has(k)).sort((a,b)=>n[b]-n[a]).slice(0,256-palette.length);
  for(const k of common)palette.push([0,1,2].map(j=>Math.round(sum[k*3+j]/n[k])));
  while(palette.length<256)palette.push([0,0,0]);
  near=new Int16Array(32768).fill(-1);
}
function nearest(k){
  const r=(k>>10<<3)+4,g=((k>>5&31)<<3)+4,b=((k&31)<<3)+4;let best=0,d=1e9;
  for(let i=0;i<256;i++){const p=palette[i],e=(p[0]-r)**2*3+(p[1]-g)**2*5+(p[2]-b)**2*3;if(e<d){d=e;best=i}}
  return near[k]=best;
}
function begin(){
  out=[];for(const c of 'GIF89a')out.push(c.charCodeAt(0));
  word(W);word(H);out.push(0xf7,0,0);for(const p of palette)out.push(...p);
  out.push(0x21,0xff,11);for(const c of 'NETSCAPE2.0')out.push(c.charCodeAt(0));out.push(3,1,0,0,0); // loop for ever
}
function frame(buffer,delay){
  out.push(0x21,0xf9,4,4);word(delay);out.push(0,0,0x2c);word(0);word(0);word(W);word(H);out.push(0,8);
  const p=new Uint8ClampedArray(buffer),size=5003,keys=new Int32Array(size).fill(-1),codes=new Uint16Array(size);
  let bits=9,next=258,hold=0,held=0,block=[];
  const flush=()=>{out.push(block.length);for(const b of block)out.push(b);block=[]};
  const emit=c=>{hold|=c<<held;held+=bits;while(held>=8){block.push(hold&255);hold>>=8;held-=8;if(block.length==255)flush()}};
  emit(256);let cur=-1;
  for(let i=0;i<p.length;i+=4){
    const k=bucket(p[i],p[i+1],p[i+2]);let px=near[k];if(px<0)px=nearest(k);
    if(cur<0){cur=px;continue}
    const key=px<<12|cur;let at=(px<<4^cur)%size;
    while(keys[at]!=-1&&keys[at]!=key)at=at?at-1:size-1;
    if(keys[at]==key){cur=codes[at];continue}
    emit(cur);
    if(next<4096){keys[at]=key;codes[at]=next;if(next==1<<bits&&bits<12)bits++;next++}
    else{emit(256);keys.fill(-1);bits=9;next=258}
    cur=px;
  }
  emit(cur);
  // The reader adds one more entry here, which can widen the closing code.
  if(next==1<<bits&&bits<12)bits++;
  emit(257);if(held>0)block.push(hold&255);if(block.length)flush();out.push(0);
}
const parts=[];
onmessage=({data:m})=>{
  if(m.start){W=m.start.w;H=m.start.h;choose(m.start.samples,m.start.keys);begin();postMessage({ok:true});return}
  if(m.frame){frame(m.frame,m.delay);parts.push(new Uint8Array(out));out=[];postMessage({ok:true});return}
  parts.push(new Uint8Array([0x3b]));postMessage({file:new Blob(parts,{type:'image/gif'})});
};
