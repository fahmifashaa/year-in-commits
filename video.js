'use strict';
// The flipping card as an MP4, because Instagram shows a GIF as a still picture.
// The browser compresses the frames (H.264); the code here draws them and wraps the result in an MP4 file.
const FPS=30;
async function videoSetup(size){
  if(!('VideoEncoder'in window&&'VideoFrame'in window))return null;
  const[width,height]=SIZES[size];
  for(const codec of ['avc1.640028','avc1.4d0028','avc1.42e028']){
    const c={codec,width,height,framerate:FPS,bitrate:8e6,avc:{format:'avc'}};
    try{if((await VideoEncoder.isConfigSupported(c)).supported)return c}catch{}
  }
  return null;
}
async function makeVideo(size,faces,setup,current,progress){
  const[w,h]=SIZES[size],cv=document.createElement('canvas'),x=cv.getContext('2d');cv.width=w;cv.height=h;
  const css=getComputedStyle(document.documentElement),v=k=>css.getPropertyValue('--'+k).trim(),bg=v('l0'),glare=+v('glare'),art=faces.map(f=>shrink(f,w*FILL));
  const chunks=[],total=Math.round(LAP*FPS);let config=null,failed=null,shown=null;
  const enc=new VideoEncoder({error:e=>{failed=e},output:(c,meta)=>{
    const data=new Uint8Array(c.byteLength);c.copyTo(data);chunks.push({data,key:c.type=='key',at:c.timestamp});
    if(meta&&meta.decoderConfig&&meta.decoderConfig.description)config=meta.decoderConfig}});
  try{
    enc.configure(setup);
    for(let i=0;i<total;i++){
      const deg=lapAngle(i/FPS);
      if(deg!==shown){const side=Math.cos(deg*Math.PI/180)>0?0:1;drawTurned(x,w,h,art.map((f,j)=>j==side?lit(f,deg,glare):f),deg,bg);shown=deg}
      const frame=new VideoFrame(cv,{timestamp:Math.round(i*1e6/FPS),duration:Math.round(1e6/FPS)});
      enc.encode(frame,{keyFrame:i%FPS==0});frame.close();
      // Let the page breathe, and don't let frames pile up in memory.
      do await new Promise(ok=>setTimeout(ok));while(enc.encodeQueueSize>4&&!failed);
      if(failed)throw failed;
      if(!current())return null;
      progress((i+1)/total);
    }
    await enc.flush();
    if(failed)throw failed;
    if(!config||chunks.length!=total)throw new Error('incomplete video');
    return new Blob(mp4(w,h,chunks,config),{type:'video/mp4'});
  }finally{if(enc.state!='closed')enc.close()}
}

// The smallest MP4 that players and Instagram accept: one video track, with the index before the picture data.
function mp4(w,h,chunks,config){
  const STEP=1000,SCALE=FPS*STEP,n=chunks.length,length=n*STEP;
  const u16=(...a)=>a.flatMap(v=>[v>>8&255,v&255]),u32=(...a)=>a.flatMap(v=>[v>>>24&255,v>>>16&255,v>>>8&255,v&255]);
  const text=s=>[...s].map(c=>c.charCodeAt(0)),zero=k=>Array(k).fill(0);
  const atom=(name,...parts)=>{const body=parts.flat();return[...u32(body.length+8),...text(name),...body]};
  const matrix=u32(0x10000,0,0,0,0x10000,0,0,0,0x40000000);
  const bytes=b=>[...new Uint8Array(b.buffer||b,b.byteOffset||0,b.byteLength)];
  const cs=config.colorSpace||{},code=(map,k,other)=>map[k]||other;
  const colour=atom('colr',text('nclx'),u16(code({bt709:1,bt470bg:5,smpte170m:6},cs.primaries,1),code({bt709:1,smpte170m:6,'iec61966-2-1':13},cs.transfer,1),code({bt709:1,bt470bg:5,smpte170m:6},cs.matrix,1)),[cs.fullRange?128:0]);
  // Some encoders send frames out of order, so say when each is shown.
  const shift=chunks.map((c,i)=>Math.round(c.at*FPS/1e6)*STEP-i*STEP);
  const table=at=>atom('stbl',
    atom('stsd',u32(0,1),atom('avc1',zero(6),u16(1),zero(16),u16(w,h),u32(0x480000,0x480000,0),u16(1),zero(32),u16(24,0xffff),atom('avcC',bytes(config.description)),colour)),
    atom('stts',u32(0,1,n,STEP)),
    shift.some(s=>s)?atom('ctts',u32(0x1000000,n),shift.flatMap(s=>u32(1,s))):[],
    atom('stss',u32(0,chunks.filter(c=>c.key).length),chunks.flatMap((c,i)=>c.key?u32(i+1):[])),
    atom('stsc',u32(0,1,1,n,1)),
    atom('stsz',u32(0,0,n),chunks.flatMap(c=>u32(c.data.length))),
    atom('stco',u32(0,1,at)));
  const head=at=>[
    ...atom('ftyp',text('isom'),u32(512),text('isomiso2avc1mp41')),
    ...atom('moov',
      atom('mvhd',u32(0,0,0,SCALE,length,0x10000),u16(0x100),zero(10),matrix,zero(24),u32(2)),
      atom('trak',
        atom('tkhd',u32(3,0,0,1,0,length),zero(16),matrix,u32(w*65536,h*65536)),
        atom('mdia',
          atom('mdhd',u32(0,0,0,SCALE,length),u16(0x55c4,0)),
          atom('hdlr',u32(0,0),text('vide'),zero(12),text('Video\0')),
          atom('minf',atom('vmhd',u32(1),zero(8)),atom('dinf',atom('dref',u32(0,1),atom('url ',u32(1)))),table(at)))))];
  const size=chunks.reduce((s,c)=>s+c.data.length,0),top=head(head(0).length+8);
  return[new Uint8Array([...top,...u32(size+8),...text('mdat')]),...chunks.map(c=>c.data)];
}
