'use strict';
// Draws the wrap as an image. It never includes repo names or commit messages, so private work stays private.
const SIZES={story:[1080,1920],post:[1080,1350],square:[1080,1080],wide:[1920,1080]};
const box=$('#share'),phone=matchMedia('(hover:none) and (pointer:coarse)').matches;
let made=null,turn=0; // the finished image, and which request it belongs to
// Hiding the account also drops this site's address when that address contains the same name.
const anon=()=>$('#anon').checked,site=()=>window.SITE??location.host+location.pathname.replace(/\/(index\.html)?$/,'');
const named=()=>site().toLowerCase().includes(W.login.toLowerCase());
const note=t=>{$('#shared').textContent=t};

function lines(){
  const c=W.commits,n=c.length,s=S,hour=s.hours.indexOf(Math.max(...s.hours)),merges=c.filter(x=>x.merge).length;
  return[
    s.day.n>1&&`${plural(s.day.n,'commit')} on ${dm(s.day.d*dayMs)}`,
    s.streak.n>2&&`${s.streak.n} days without a gap`,
    n>=20&&`Busiest at ${clock(hour)}`,
    `${plural(s.days.length,'day')} with a commit`,
    `${plural(s.big.length,'repo')}${merges?` and ${plural(merges,'merge')}`:''}`,
  ].filter(Boolean);
}
function paint(size){
  const[w,H]=SIZES[size],cv=document.createElement('canvas'),x=cv.getContext('2d');cv.width=w;cv.height=H;
  const css=getComputedStyle(document.documentElement),v=k=>css.getPropertyValue('--'+k).trim();
  const story=size=='story',wide=size=='wide',side=wide?110:size=='square'?72:84;
  // Stories keep clear of the strips Instagram covers at the top and bottom.
  const top=story?250:side,bottom=H-(story?330:side),iw=w-side*2;
  const font=(weight,px)=>{x.font=`${weight} ${px}px Overpass,"Avenir Next","Segoe UI",sans-serif`};
  const fit=(t,weight,px,max)=>{font(weight,px);const m=x.measureText(t).width;if(m>max){px=Math.floor(px*max/m);font(weight,px)}return px};
  x.fillStyle=v('ground');x.fillRect(0,0,w,H);
  if('letterSpacing'in x)x.letterSpacing='-0.03em';

  const total=plural(W.commits.length,'commit'),title=size=='square'||wide?[`${W.year} in ${total}`]:[`${W.year} in`,total];
  // The picture sits at the right end of the title's first line, about as tall as the line.
  const pic=face&&$('#face').checked?face:null,round=title.length>1?.86:1;let tp=Math.min(...title.map(t=>fit(t,900,story?190:wide?180:150,iw)));
  if(pic){font(900,tp);const need=x.measureText(title[0]).width+tp*(round+.3);if(need>iw)tp=Math.floor(tp*iw/need)}
  const titleH=tp*(.74+(title.length-1)*.92);

  const jan=Date.UTC(W.year,0,1)/dayMs,days=Date.UTC(W.year+1,0,1)/dayMs-jan,off=D(jan*dayMs).getUTCDay(),weeks=Math.ceil((off+days)/7);
  // On tall images the year is split in two, so that each day stays big enough to see on a phone.
  const per=wide?weeks:27,q=iw/per,label=wide?34:size=='square'?38:44,bands=Math.ceil(weeks/per),bandGap=size=='square'?22:34,gridH=bands*(label+q*7)+(bands-1)*bandGap;
  const row=story?84:wide?84:size=='post'?62:56,text=story?52:wide?52:size=='post'?42:36,who=anon()?'':'github.com/'+W.login,from=anon()&&named()?'':site(),foot=who||from?30:0,area=bottom-top;
  const min=34,columns=wide?2:1,said=lines(),room=Math.floor((area-titleH-gridH-foot-min*3)/row),tell=said.slice(0,Math.max(2,Math.min(5,room*columns)));
  const deep=Math.ceil(tell.length/columns),listH=deep*row,gap=(area-titleH-gridH-listH-foot)/3;

  let yy=top;x.fillStyle=v('ink');font(900,tp);title.forEach((t,i)=>x.fillText(t,side-tp*.03,yy+tp*(.72+i*.92)));
  if(pic){
    const r=tp*round/2,cx=w-side-r,cy=yy+tp*.37,s=Math.min(pic.width,pic.height);
    x.save();x.beginPath();x.arc(cx,cy,r,0,7);x.fillStyle=v('d0');x.fill();x.clip();x.imageSmoothingQuality='high';
    x.drawImage(pic,(pic.width-s)/2,(pic.height-s)/2,s,s,cx-r,cy-r,r*2,r*2);x.restore();
  }
  yy+=titleH+gap;
  if('letterSpacing'in x)x.letterSpacing='0px';

  const by=count(W.commits,dayOf),shade=shader(by),now=new Date(),today=Date.UTC(now.getFullYear(),now.getMonth(),now.getDate())/dayMs;
  const spot=i=>{const k=Math.floor((off+i)/7),b=Math.floor(k/per);return[side+(k-b*per+.5)*q,yy+b*(label+q*7+bandGap)+label+((off+i)%7+.5)*q]};
  for(let i=0;i<days;i++){const k=by.get(jan+i)||0,[cx,cy]=spot(i);x.globalAlpha=jan+i>today&&!k?.4:1;x.fillStyle=v('d'+shade(k));x.beginPath();x.arc(cx,cy,q*.4,0,7);x.fill()}
  x.globalAlpha=1;x.fillStyle=v('soft');font(600,wide?24:26);
  MON.forEach((m,i)=>{const k=Math.ceil((off+Date.UTC(W.year,i,1)/dayMs-jan)/7),b=Math.floor(k/per);x.fillText(m,side+(k-b*per)*q+q*.1,yy+b*(label+q*7+bandGap)+(label-14))});
  yy+=gridH+gap;

  // The facts hang off a line of dots, like the timeline on the page.
  const mid=i=>yy+row*(i%deep+.5),left=i=>side+Math.floor(i/deep)*(iw/columns);
  x.strokeStyle=v('l0');x.lineWidth=6;x.globalAlpha=.35;for(let i=0;i<tell.length;i+=deep){x.beginPath();x.moveTo(left(i)+12,mid(i));x.lineTo(left(i)+12,mid(Math.min(i+deep,tell.length)-1));x.stroke()}x.globalAlpha=1;
  tell.forEach((t,i)=>{x.fillStyle=v('l0');x.beginPath();x.arc(left(i)+12,mid(i),12,0,7);x.fill();x.fillStyle=v('ink');const p=fit(t,900,text,iw/columns-60);x.fillText(t,left(i)+50,mid(i)+p*.35)});

  if(foot){
    font(600,foot);const both=x.measureText(who+from).width+40,fp=Math.min(foot,Math.floor(foot*iw/both));font(600,fp);
    x.fillStyle=v('ink');x.fillText(who,side,bottom);x.fillStyle=v('soft');if(who)x.textAlign='right';x.fillText(from,who?w-side:side,bottom);
  }
  return cv;
}
// The profile picture, if there is one and it loads in time. Without it the image simply has no circle.
let face=null,faceUrl='',faceJob=null;
function loadFace(){
  const u=W.avatar||'';
  if(!faceJob||u!=faceUrl){face=null;faceUrl=u;faceJob=u?fetchFace(u):Promise.resolve()}
  return faceJob;
}
async function fetchFace(u){
  try{
    const r=await fetch(/^https:/.test(u)?u+(u.includes('?')?'&':'?')+'s=400':u,{signal:AbortSignal.timeout(6000),credentials:'omit',referrerPolicy:'no-referrer'});
    if(!r.ok)throw 0;
    const b=await createImageBitmap(await r.blob());if(faceUrl==u)face=b;
  }catch{}
}
const flipping=()=>$('#share [name=look]:checked').value=='card';
// What a finished file is called, by its type.
const KIND={'video/mp4':['video','mp4'],'image/gif':['GIF','gif'],'image/png':['image','png']};
const kind=()=>{const k=KIND[made.type][0];return k[0].toUpperCase()+k.slice(1)};
const wrapFile=(blob,size)=>new File([blob],`${anon()?'year-in-commits':W.login}-${W.year}-${size}.${KIND[blob.type][1]}`,{type:blob.type});
let gif=null; // makes the GIF when asked, once the video is ready
async function make(){
  const mine=++turn,size=$('#share [name=size]:checked').value,img=$('#preview'),[w,H]=SIZES[size];
  const live=flipping(),go=$('#save'),current=()=>mine==turn&&box.open;
  made=gif=null;$$('#share .do button').forEach(b=>b.disabled=true);$('#gif').hidden=true;
  img.hidden=live;stage.hidden=!live;$('#gifnote').hidden=!live;go.textContent=live?'Getting ready':'Save image';if(!live)stopCard();
  await Promise.all([loadFace(),...[600,900].map(k=>document.fonts.load(`${k} 40px Overpass`))]).catch(()=>{});
  if(!current())return;
  $('#facerow').hidden=!face;
  let blob=null;
  if(live){
    const faces=deal(size),told=(b,t)=>k=>{b.textContent=`${t}, ${Math.round(k*100)}%`};
    const setup=await videoSetup(size);if(!current())return;
    $('#still').hidden=!!setup;$('#moves').hidden=!setup;
    if(setup)try{blob=await makeVideo(size,faces,setup,current,told(go,'Making the video'))}catch(e){console.error(e)}
    if(!current())return;
    // A GIF takes time and most people want the video, so only make one when asked.
    if(blob)gif=async()=>{const b=await makeGif(size,faces,current,told($('#gif'),'Making it'));return b&&wrapFile(b,size)};
    // This browser can't make a video: offer the GIF instead.
    else{$('#still').hidden=false;$('#moves').hidden=true;try{blob=await makeGif(size,faces,current,told(go,'Making the GIF'))}catch(e){console.error(e)}}
  }else blob=await new Promise(ok=>paint(size).toBlob(ok,'image/png'));
  if(!current())return;
  if(!blob){go.textContent='Save';return note(`The ${live?'card':'image'} couldn’t be saved in this browser. Try another one.`)}
  made=wrapFile(blob,size);go.textContent='Save '+KIND[made.type][0];
  $('#gif').hidden=!gif;$('#gif').textContent='Save GIF';
  if(live)return $$('#share .do button').forEach(b=>b.disabled=false);
  if(img.src)URL.revokeObjectURL(img.src);
  img.src=URL.createObjectURL(blob);img.width=w;img.height=H;
  img.alt=`${W.year} in ${plural(W.commits.length,'commit')}${anon()?'':`, by ${W.login}`}. ${lines().join('. ')}.`;
  $$('#share .do button').forEach(b=>b.disabled=false);
}
function save(file=made){
  const a=document.createElement('a');a.href=URL.createObjectURL(file);a.download=file.name;document.body.append(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(a.href),6e4);
}
const canSend=()=>phone&&navigator.canShare&&navigator.canShare({files:[made]});
// Neither app lets a website hand it an image, but a phone's own share sheet can.
async function send(app,fallback){
  if(!canSend())return fallback();
  note(`Choose ${app} in the list your phone shows.`);
  try{await navigator.share({files:[made]});note('')}
  catch(e){if(e.name=='AbortError')note('');else fallback()}
}
const visit=u=>window.open(u,'_blank','noopener');
$('#gif').onclick=async()=>{
  const job=gif,b=$('#gif');if(!job||b.disabled)return;
  b.disabled=true;note('');let file=null;
  try{file=await job()}catch(e){console.error(e)}
  if(gif!=job)return; // something changed meanwhile
  b.disabled=false;b.textContent='Save GIF';
  if(!file)return box.open&&note('The GIF couldn’t be made in this browser. The video still works.');
  save(file);note(phone?'GIF saved. Look for it in your files or downloads.':'GIF saved to your downloads.');
};
$('#save').onclick=()=>{save();note(phone&&made.type=='video/mp4'&&canSend()?'Saved to your files or downloads. If it isn’t in your photos, tap Instagram and choose Save Video in the list.':phone&&flipping()?'Saved. Look for it in your files or downloads.':phone?'Saved. If it isn’t in your photos, press and hold the picture above and save it from there.':'Saved to your downloads.')};
$('#insta').onclick=()=>send('Instagram',()=>{save();visit('https://www.instagram.com/');note(kind()+' saved. In Instagram, choose Create and add it.')});
$('#threads').onclick=()=>send('Threads',()=>{save();
  // A signed-in wrap can't be opened by link, so point to the start page instead.
  const post={text:`${W.year} in ${plural(W.commits.length,'commit')}`};
  if(window.SITE!=='')if(!anon())post.url=W.mine?here():here()+location.hash;else if(!named())post.url=here();
  visit('https://www.threads.com/intent/post?'+new URLSearchParams(post));note(kind()+' saved. Add it to the post that just opened in Threads.')});
$$('#share input').forEach(i=>i.onchange=()=>{note('');make()});
$('#shut').onclick=()=>box.close();
box.onclick=e=>{if(e.target==box)box.close()};
function openShare(){hideTip();if(!face)faceJob=null; // try a failed picture again
note('');box.showModal();make()}
$('#open').onclick=openShare;
