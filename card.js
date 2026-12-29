'use strict';
// The share picture as a two-sided card: turns by itself, follows a finger or pointer, and saves as a GIF.
// frame: the GIF's size. art: which picture goes on the card.
const CARD={story:{frame:[540,960],art:'post'},post:{frame:[600,750],art:'post'},square:{frame:[640,640],art:'square'},wide:{frame:[800,450],art:'wide'}};
const FILL=.78,DEPTH=2.6;             // card width within the frame, and viewing distance in card widths
const HOLD=1.4,TURN=2.6,LAP=2*(HOLD+TURN); // seconds
const stage=$('#stage'),card=$('#card'),still=matchMedia('(prefers-reduced-motion:reduce)');

// The back: every commit in order, one dot each, coloured by repo. No names, and one colour when the repo count is hidden.
function paintBack(size){
  const[w,H]=SIZES[size],cv=document.createElement('canvas'),x=cv.getContext('2d');cv.width=w;cv.height=H;
  const css=getComputedStyle(document.documentElement),v=k=>css.getPropertyValue('--'+k).trim();
  const wide=size=='wide',side=wide?110:size=='square'?72:84,iw=w-side*2,c=W.commits,n=c.length;
  const font=(weight,px)=>{x.font=`${weight} ${px}px Overpass,"Avenir Next","Segoe UI",sans-serif`};
  x.fillStyle=v('ground');x.fillRect(0,0,w,H);
  const title=size=='post'?['Every commit',`of ${W.year}`]:[`Every commit of ${W.year}`];
  let px=size=='post'?150:wide?130:110;font(900,px);
  if('letterSpacing'in x)x.letterSpacing='-0.03em';
  const long=Math.max(...title.map(t=>x.measureText(t).width));if(long>iw){px=Math.floor(px*iw/long);font(900,px)}
  x.fillStyle=v('ink');title.forEach((t,i)=>x.fillText(t,side-px*.03,side+px*(.72+i*.92)));
  if('letterSpacing'in x)x.letterSpacing='0px';
  const top=side+px*(.74+(title.length-1)*.92)+56,room=H-side-30-48-top;
  // The biggest dots that still let every commit fit.
  let cols=1;while(Math.ceil(n/cols)*(iw/cols)>room||iw/cols>96)cols++;
  const q=iw/cols;
  c.forEach((k,i)=>{const cx=side+(i%cols+.5)*q,cy=top+(Math.floor(i/cols)+.5)*q,f=v('l'+(anon()?0:k.lane));x.beginPath();
    if(k.merge&&q>9){x.lineWidth=q*.14;x.strokeStyle=f;x.arc(cx,cy,q*.31,0,7);x.stroke()}else{x.fillStyle=f;x.arc(cx,cy,q*.38,0,7);x.fill()}});
  font(600,30);x.fillStyle=v('soft');
  x.fillText(S.lanes.length<2||anon()?'One dot per commit':S.lanes.at(-1).r?'One dot per commit, one colour per repo':'One dot per commit. Colours are repos, grey is the rest.',side,H-side);
  return cv;
}

/* ---------- on the page ---------- */
let ry=0,rx=0,clock0=0,base=0,vy=0,grab=null,idle=0,loop=0,last=0;
const ease=k=>k<.5?4*k*k*k:1-(-2*k+2)**3/2;
// Where the card is t seconds into a lap: rest on the front, turn, rest on the back, turn.
const lapAngle=t=>{t%=LAP;const half=t<HOLD+TURN?0:1;t-=half*(HOLD+TURN);return 180*(half+(t<HOLD?0:ease((t-HOLD)/TURN)))};
/* The shine: a fixed light, so the glare slides across as the card turns and is gone when it lies flat.
   at: where along the card's diagonal the glare sits, 0 to 1 (outside that, it's off the card). on: how strong it is. */
const GLARE=[[-.26,0],[-.12,.22],[-.04,.8],[0,1],[.04,.8],[.12,.22],[.26,0]],SLANT=112;
function light(deg,tilt=0){
  const a=((deg+90)%180+180)%180-90,r=Math.PI/180,turned=Math.hypot(Math.sin(a*r),Math.sin(tilt*r));
  return{at:.5+(a-(a<0?-38:38))/46+tilt/70,on:Math.min(1,turned*2.5),dim:turned*.2};
}
const place3d=()=>{
  card.style.transform=`perspective(calc(var(--cw)*${DEPTH})) rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg)`;
  const l=light(ry,rx);card.style.setProperty('--at',(l.at*100).toFixed(1)+'%');card.style.setProperty('--on',l.on.toFixed(3));card.style.setProperty('--dim',l.dim.toFixed(3));
};
const glareCss=`linear-gradient(${SLANT}deg,${GLARE.map(([p,k])=>`rgb(255 255 255/calc(var(--glare)*var(--on)*${k})) calc(var(--at) + ${p*100}%)`).join(',')}),rgb(20 32 74/var(--dim))`;
// The same light, painted on a canvas for the GIF.
function lit(f,deg,glare){
  const l=light(deg),w=f.width,h=f.height,cv=document.createElement('canvas'),x=cv.getContext('2d');cv.width=w;cv.height=h;x.drawImage(f,0,0);
  if(!l.on)return cv;
  x.globalCompositeOperation='source-atop';x.fillStyle=`rgba(20,32,74,${l.dim})`;x.fillRect(0,0,w,h);
  const r=SLANT*Math.PI/180,dx=Math.sin(r),dy=-Math.cos(r),long=Math.abs(w*dx)+Math.abs(h*dy),end=p=>{const s=(l.at+p-.5)*long;return[w/2+dx*s,h/2+dy*s]};
  const g=x.createLinearGradient(...end(-.26),...end(.26));for(const[p,k]of GLARE)g.addColorStop((p+.26)/.52,`rgba(255,255,255,${glare*l.on*k})`);
  x.fillStyle=g;x.fillRect(0,0,w,h);return cv;
}
function tick(now){
  loop=requestAnimationFrame(tick);const dt=Math.min(.05,(now-last)/1000||0);last=now;
  if(grab)return;
  if(idle>0){ // let go: glide, then settle on the nearest side
    idle-=dt;ry+=vy*dt;vy*=Math.exp(-3*dt);rx*=Math.exp(-4*dt);
    if(Math.abs(vy)<60){const to=Math.round(ry/180)*180;ry+=(to-ry)*(1-Math.exp(-5*dt))}
    if(idle<=0){base=Math.round(ry/180)*180;ry=base;rx=vy=0;clock0=now}
  }else if(!still.matches)ry=base+lapAngle((now-clock0)/1000);
  place3d();
}
const flip=by=>{const to=Math.round(ry/180)*180+by;vy=0;idle=0;base=to;const from=ry,t0=performance.now();clock0=t0+650;
  if(still.matches){ry=to;rx=0;return place3d()}
  grab={auto:true};const go=now=>{if(!grab||!grab.auto)return;const k=Math.min(1,(now-t0)/650);ry=from+(to-from)*ease(k);rx*=.9;place3d();if(k<1)requestAnimationFrame(go);else{grab=null;clock0=now}};requestAnimationFrame(go)};
stage.onpointerdown=e=>{if(e.button)return;stage.setPointerCapture(e.pointerId);stage.classList.add('held');grab={x:e.clientX,y:e.clientY,ry,rx,t:e.timeStamp,far:0};vy=0};
stage.onpointermove=e=>{if(!grab||grab.auto)return;
  const dx=e.clientX-grab.x,dy=e.clientY-grab.y,k=200/card.offsetWidth,to=grab.ry+dx*k,dt=(e.timeStamp-grab.t)/1000;
  if(dt>0){vy=vy*.6+(to-ry)/dt*.4;grab.t=e.timeStamp}
  grab.far=Math.max(grab.far,Math.hypot(dx,dy));ry=to;rx=Math.max(-40,Math.min(40,grab.rx-dy*k*.5));place3d()};
const drop=e=>{if(!grab||grab.auto)return;const tap=grab.far<6&&e.type=='pointerup';stage.classList.remove('held');
  if(e.timeStamp-grab.t>80)vy=0;vy=Math.max(-900,Math.min(900,vy));grab=null;idle=2.2;if(tap)flip(180)};
stage.onpointerup=stage.onpointercancel=drop;
stage.onkeydown=e=>{const by={Enter:180,' ':180,ArrowRight:180,ArrowLeft:-180}[e.key];if(by){e.preventDefault();flip(by)}};
function stopCard(){cancelAnimationFrame(loop);loop=0;grab=null;idle=0;ry=rx=vy=base=0}

function deal(size){
  const{frame:[fw,fh],art}=CARD[size],faces=[paint(art),paintBack(art)],[aw,ah]=SIZES[art];
  card.replaceChildren(...faces.map((f,i)=>{const side=document.createElement('div'),shine=document.createElement('i');side.className=i?'face back':'face';shine.style.background=glareCss;side.append(f,shine);return side}));
  stage.style.setProperty('--r',fw/fh);card.style.aspectRatio=aw+'/'+ah;
  if(!loop){stopCard();clock0=last=performance.now();loop=requestAnimationFrame(tick)}
  return faces;
}

/* ---------- as a GIF ---------- */
// Canvas has no 3D, so the turned card is drawn one column of pixels at a time.
function drawTurned(x,fw,fh,faces,deg,bg){
  x.fillStyle=bg;x.fillRect(0,0,fw,fh);
  const a=deg*Math.PI/180,cos=Math.cos(a),sin=Math.sin(a),front=cos>0,f=faces[front?0:1],cw=fw*FILL,ch=cw*f.height/f.width,d=cw*DEPTH;
  const at=k=>k*cos*d/(d+k*sin),from=s=>s*d/(cos*d-s*sin),e=[at(-cw/2),at(cw/2)].sort((m,n)=>m-n);
  if(e[1]-e[0]<1)return;
  for(let s=Math.ceil(e[0]);s<e[1];s++){
    const l=Math.max(e[0],s-.5),r=Math.min(e[1],s+.5),k=from((l+r)/2),tall=ch*d/(d+k*sin),m=v=>(front?v:-v)/cw+.5,u=[m(from(l)),m(from(r))].sort((p,q)=>p-q);
    const sx=Math.max(0,u[0]*f.width),sw=Math.max(.5,Math.min(f.width-sx,(u[1]-u[0])*f.width));
    x.drawImage(f,sx,0,sw,f.height,Math.round(fw/2+s),fh/2-tall/2,1,tall);
  }
}
const rgb=t=>{const c=document.createElement('canvas').getContext('2d');c.fillStyle=t;c.fillRect(0,0,1,1);return[...c.getImageData(0,0,1,1).data].slice(0,3)};
// Shrink by halves first: one big step would leave the small dots ragged.
function shrink(cv,to){let c=cv;while(c.width>to*2){const n=document.createElement('canvas');n.width=Math.ceil(c.width/2);n.height=Math.ceil(c.height/2);n.getContext('2d').drawImage(c,0,0,n.width,n.height);c=n}
  const r=document.createElement('canvas'),x=r.getContext('2d');r.width=c.width;r.height=c.height;x.beginPath();x.roundRect(0,0,r.width,r.height,r.width*.035);x.clip();x.drawImage(c,0,0);return r}
// A photo is a small part of the card, so its colours need places of their own among the GIF's 256.
function photoColours(pic,most){
  const c=document.createElement('canvas');c.width=c.height=40;const x=c.getContext('2d');x.drawImage(pic,0,0,40,40);
  const p=x.getImageData(0,0,40,40).data,all=[];for(let i=0;i<p.length;i+=4)if(p[i+3]>200)all.push([p[i],p[i+1],p[i+2]]);
  const spread=b=>[0,1,2].map(j=>{let lo=255,hi=0;for(const q of b){if(q[j]<lo)lo=q[j];if(q[j]>hi)hi=q[j]}return hi-lo});
  let boxes=all.length?[all]:[];
  while(boxes.length<most){ // split the most varied group in two, again and again
    let at=-1,top=8,axis=0;boxes.forEach((b,i)=>{if(b.length<2)return;const s=spread(b),m=Math.max(...s);if(m>top){top=m;at=i;axis=s.indexOf(m)}});
    if(at<0)break;
    const b=boxes[at].sort((m,n)=>m[axis]-n[axis]),half=b.length>>1;boxes.splice(at,1,b.slice(0,half),b.slice(half));
  }
  return boxes.map(b=>[0,1,2].map(j=>Math.round(b.reduce((s,q)=>s+q[j],0)/b.length)));
}
async function makeGif(size,faces,current,progress){
  const[fw,fh]=CARD[size].frame,cv=document.createElement('canvas'),x=cv.getContext('2d',{willReadFrequently:true});cv.width=fw;cv.height=fh;
  const css=getComputedStyle(document.documentElement),v=k=>css.getPropertyValue('--'+k).trim(),bg=v('l0'),small=faces.map(f=>shrink(f,fw*FILL));
  const glare=+v('glare'),shot=deg=>{drawTurned(x,fw,fh,small.map((f,i)=>i==(Math.cos(deg*Math.PI/180)>0?0:1)?lit(f,deg,glare):f),deg,bg);return x.getImageData(0,0,fw,fh).data.buffer};
  const step=.07,n=Math.round(TURN/step),plan=[];
  for(const side of [0,180]){plan.push([side,HOLD*100]);for(let i=1;i<n;i++)plan.push([side+180*ease(i/n),step*100])}
  const worker=new Worker('gif.js?v=11');
  const tell=(m,move)=>new Promise((ok,no)=>{worker.onmessage=e=>ok(e.data);worker.onerror=()=>no(new Error('gif'));worker.postMessage(m,move)});
  try{
    // GIFs hold 256 colours, so look at the card from many angles: each one shades the card a little differently.
    const ph=Math.round(fw*FILL*faces[0].height/faces[0].width),strip=deg=>{shot(deg);return x.getImageData(0,fh/2-ph*.42,fw,ph*.6).data.buffer},samples=[...[0,180].map(shot),...plan.filter((p,i)=>i%2).map(p=>strip(p[0]))];
    await tell({start:{w:fw,h:fh,samples,keys:['l0','ground','ink','soft','d0','d1','d2','d3','d4','l1','l2','l3','l4','l5'].map(k=>rgb(v(k))).concat(face&&$('#face').checked?photoColours(face,40):[],[.12,.24,.36,.48,.6,.72].map(k=>rgb(v("ink")).map(c=>Math.round(c+(255-c)*k))))}},samples);
    for(let i=0;i<plan.length;i++){
      const b=shot(plan[i][0]);await tell({frame:b,delay:Math.round(plan[i][1])},[b]);
      if(!current())return null;
      progress((i+1)/plan.length);
    }
    return(await tell({end:true})).file;
  }finally{worker.terminate()}
}
box.addEventListener('close',stopCard);
