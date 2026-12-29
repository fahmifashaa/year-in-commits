'use strict';
const API=(window.SIGNIN&&window.SIGNIN.api)||'https://api.github.com',EASY=1000,MAX=3000,PAGE=100;
const CLAUDE=/^co-authored-by:\s*claude\b/im;
const NS='http://www.w3.org/2000/svg',$=s=>document.querySelector(s),$$=s=>[...document.querySelectorAll(s)];
const MON='Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
const MONTH='January February March April May June July August September October November December'.split(' ');
const DAY='Sunday Monday Tuesday Wednesday Thursday Friday Saturday'.split(' ');
const fmt=n=>n.toLocaleString('en'),pad=n=>String(n).padStart(2,'0'),plural=(n,w)=>`${fmt(n)} ${w}${n==1?'':'s'}`;
const cut=(s,n)=>s.length>n?s.slice(0,n-1)+'…':s,col=i=>`var(--l${i})`;
const el=(p,t,a={},x)=>{const e=document.createElementNS(NS,t);for(const k in a)e.setAttribute(k,a[k]);if(x!=null)e.textContent=x;p.append(e);return e};
const h=(p,t,x,c)=>{const e=document.createElement(t);if(x!=null)e.textContent=x;if(c)e.className=c;p.append(e);return e};
const dayMs=864e5,dayOf=c=>Math.floor(c.t/dayMs),D=t=>new Date(t);
const dm=t=>`${D(t).getUTCDate()} ${MONTH[D(t).getUTCMonth()]}`,hm=t=>`${pad(D(t).getUTCHours())}:${pad(D(t).getUTCMinutes())}`;

/* ---------- reading from GitHub ---------- */
class Shown extends Error{}
const sleep=(ms,signal)=>new Promise((ok,no)=>{const t=setTimeout(ok,ms);signal.addEventListener('abort',()=>{clearTimeout(t);no(new DOMException('','AbortError'))},{once:true})});
let PACE=6500;const sent=[]; // ten searches a minute, sent evenly: bursts earn longer pauses
let rest=0; // when the search allowance refills, if the last answer used it up
async function hold(sec,signal,say){for(let s=Math.ceil(sec);s>0;s--){say(s);await sleep(1000,signal)}}
async function get(path,signal,say){
  const search=path.startsWith('/search');
  for(let tries=0,limited=0;;tries++){
    if(search&&rest>Date.now())await hold((rest-Date.now())/1000,signal,say);
    if(search){
      const early=sent.filter(t=>t>Date.now()-6e4).length<3,gap=early?0:sent.at(-1)+PACE-Date.now();
      if(gap>0)await sleep(gap,signal);
      sent.push(Date.now());
    }
    let r;
    try{r=await fetch(API+path,{signal,headers:{Accept:'application/vnd.github+json'}})}
    catch(e){if(e.name=='AbortError')throw e;throw new Shown('Couldn’t reach GitHub. Check your connection, then try again.')}
    const spent=r.headers.get('x-ratelimit-remaining')=='0',reset=+r.headers.get('x-ratelimit-reset')*1000+1000;
    if(search&&spent)rest=Math.min(reset,Date.now()+9e4);
    if(r.ok)return r.json();
    if(r.status==404)throw new Shown('missing');
    const why=r.status==403||r.status==429?await r.json().then(j=>j.message||'',()=>''):'';
    if(r.status==429||spent||/rate limit|abuse/i.test(why)){
      // An unexplained limit is GitHub's burst protection: wait one minute, then two.
      const wait=+r.headers.get('retry-after')||(spent?(reset-Date.now())/1000:60*2**limited);
      if(wait>120||++limited>3)throw new Shown(`GitHub has paused requests from your network. Try again in about ${plural(Math.max(1,Math.ceil(wait/60)),'minute')}.`);
      rest=0;await hold(Math.max(1,wait),signal,say);
      continue;
    }
    if(r.status>=500&&tries<2){await sleep(1500,signal);continue}
    throw new Shown(`GitHub answered with an error (${r.status}). Try again in a minute.`);
  }
}
function tidy(item){
  const d=item.commit.author.date;
  return{sha:item.sha,at:d,t:Date.parse(d.slice(0,19)+'Z'),repo:item.repository.full_name,rid:item.repository.id,merge:item.parents.length>1,
    msg:item.commit.message.split('\n')[0].slice(0,140),claude:CLAUDE.test(item.commit.message)};
}
async function read(user,year,signal,progress){
  let who;
  // Search ignores an unknown author and returns everyone's commits, so confirm the account first.
  try{who=await get('/users/'+encodeURIComponent(user),signal,s=>progress(0,0,s))}
  catch(e){if(e.message=='missing')throw new Shown(`There’s no GitHub account called “${user}”. Check the spelling.`);throw e}
  const login=who.login,seen=new Map();
  // GitHub lists a commit once per repo that holds a copy, re-uploads included. Repo ids only go up,
  // so the lowest id is the oldest repo: the original.
  const keep=i=>{const c=tidy(i),old=seen.get(c.sha);if(!old||c.rid<old.rid)seen.set(c.sha,c)};
  const ask=(scope,from,p)=>get(`/search/commits?q=${encodeURIComponent(`author:${login}${scope} author-date:${from}..${year}-12-31`)}&sort=author-date&order=asc&per_page=${PAGE}&page=${p}`,signal,s=>progress(rows,total,s));
  let from=`${year}-01-01`,total=0,rows=0,partial=false,scope='',next=await ask(scope,from,1);
  // Long lists are mostly copies in other people's repos, and GitHub pauses long anonymous reads.
  if(next.total_count>EASY){
    const own=await ask(` user:${login}`,from,1),all=next.total_count;
    if(own.total_count&&own.total_count<=MAX){next=own;scope=` user:${login}`}
    else if(all>MAX)throw new Shown(`GitHub lists ${fmt(all)} results for ${login} in ${year}, and this page can read up to ${fmt(MAX)}. Try another year.`)}
  total=next.total_count;
  for(;;){
    let last=null,full=false;
    for(let p=1;p<=10;p++){
      const j=next||await ask(scope,from,p);next=null;
      partial=partial||j.incomplete_results;
      for(const i of j.items){last=i.commit.author.date;if(i.author&&i.author.login.toLowerCase()==login.toLowerCase())keep(i)}
      rows=Math.min(total,rows+j.items.length);progress(rows,total,0,seen.values());
      if(j.items.length<PAGE)break;
      full=p==10;
    }
    // Search stops at 1,000 results, so carry on from the last date it returned.
    if(!full)break;
    let to=new Date(last).toISOString().slice(0,19)+'Z';
    if(to==from){to=new Date(Date.parse(last)+1000).toISOString().slice(0,19)+'Z';partial=true}
    from=to;
  }
  const commits=[...seen.values()].filter(c=>D(c.t).getUTCFullYear()==year).sort((a,b)=>a.t-b.t);
  if(!commits.length)throw new Shown(`${login} has no public commits that GitHub can find in ${year}. Try another year.`);
  return{login,name:who.name,avatar:who.avatar_url,year,commits,own:!!scope,partial:partial||rows<total*.98};
}

/* ---------- finding the story ---------- */
let hidden=false; // hides repo names and messages, for screenshots
const WORDS='no one two three four five six seven eight nine ten'.split(' '),word=n=>WORDS[n]||fmt(n),Cap=s=>s[0].toUpperCase()+s.slice(1);
const wday=d=>DAY[D(d*dayMs).getUTCDay()],mon=d=>D(d*dayMs).getUTCMonth();
const range=(a,b)=>a==b?`on ${dm(a*dayMs)}`:`from ${mon(a)==mon(b)?D(a*dayMs).getUTCDate():dm(a*dayMs)} to ${dm(b*dayMs)}`;
const partOf=k=>k<5?'night':k<12?'morning':k<17?'afternoon':k<21?'evening':'night';
const clock=k=>k==0?'midnight':k==12?'noon':`${k%12||12} ${k<12?'in the morning':k<17?'in the afternoon':k<21?'in the evening':'at night'}`;
const ago=n=>n==0?'that same day':n==1?'the day before':`${word(n)} days before`;
const most=m=>[...m].reduce((a,b)=>b[1]>a[1]?b:a);
const count=(a,f)=>a.reduce((m,x)=>{const k=f(x);return m.set(k,(m.get(k)||0)+1)},new Map());
function study({login,year,commits:c}){
  const byRepo=count(c,x=>x.repo),big=[...byRepo].sort((a,b)=>b[1]-a[1]),rank=new Map(big.map(([r],i)=>[r,i+1]));
  const keep=big.length<=6?big:big.slice(0,5),rest=big.length-keep.length;
  const first=r=>c.findIndex(x=>x.repo==r);
  // Leave the owner off unless two repos share a name; the tooltip always has the full one.
  const bare=r=>r.slice(r.indexOf('/')+1),same=count(big,b=>bare(b[0]).toLowerCase()),mine=r=>r.toLowerCase().startsWith(login.toLowerCase()+'/');
  const short=r=>hidden?`repo ${rank.get(r)}`:mine(r)||same.get(bare(r).toLowerCase())==1?bare(r):r;
  const lanes=keep.map(([r,n])=>({r,n,name:short(r)})).sort((a,b)=>first(a.r)-first(b.r));
  if(rest)lanes.push({r:null,n:c.length-lanes.reduce((s,l)=>s+l.n,0),name:`${rest} others`});
  const at=new Map(lanes.map((l,i)=>[l.r,i]));c.forEach(x=>x.lane=at.has(x.repo)?at.get(x.repo):lanes.length-1);
  const byDay=count(c,dayOf),days=[...byDay.keys()];
  const gaps=[];let streak={n:1,end:days[0]},run=1;
  days.forEach((d,i)=>{if(!i)return;const g=d-days[i-1]-1;if(g)gaps.push({n:g,from:days[i-1]+1,to:d-1});run=g?1:run+1;if(run>streak.n)streak={n:run,end:d}});
  const longest=Math.max(0,...gaps.map(g=>g.n));
  const hours=Array(24).fill(0);c.forEach(x=>hours[D(x.t).getUTCHours()]++);
  const months=Array(12).fill(0);c.forEach(x=>months[D(x.t).getUTCMonth()]++);
  const said=count(c.filter(x=>!x.merge&&x.msg.trim()),x=>x.msg.trim().toLowerCase());
  const phrases=[...said].filter(m=>m[1]>2).sort((a,b)=>b[1]-a[1]).slice(0,3);
  // The same letters in another order is nearly always a typo of the same message.
  const key=s=>[...s].sort().join(''),slip=[...said].find(([m,k])=>k<3&&m.length>4&&phrases.some(p=>p[0]!=m&&key(p[0])==key(m)));
  if(slip)phrases.push(slip);
  const peak=([d,n])=>({d,n,a:c.findIndex(x=>dayOf(x)==d)}),day=peak(most(byDay));
  const far=[...byDay].filter(([d])=>Math.abs(d-day.d)>30),other=far.length?peak(most(new Map(far))):null;
  let week={n:0};days.forEach((d,i)=>{const w=days.slice(i).filter(x=>x<d+7),n=w.reduce((s,x)=>s+byDay.get(x),0);if(n>week.n)week={n,from:d,to:w.at(-1)}});
  // Latest night: the commit closest to dawn, before 05:00.
  const mins=x=>Math.floor(x.t%dayMs/6e4),late=c.filter(x=>mins(x)<300).reduce((a,x)=>!a||mins(x)>mins(a)?x:a,null);
  return{lanes,big,days,longest,breaks:gaps.filter(g=>g.n==longest),streak,hours,months,phrases,short,day,other,week,late,first,claude:c.filter(x=>x.claude).length};
}
function beats(w,s){
  const c=w.commits,n=c.length,out=[],idx=d=>c.findIndex(x=>dayOf(x)>=d),pub=w.mine?'':'public ';
  const add=(at,title,lines,o={})=>out.push({at,title,lines:lines.filter(Boolean),...o}),f=c[0],l=c[n-1],F=dayOf(f),L=dayOf(l);
  const today=new Date(),now=today.getFullYear()==w.year,yearEnd=Date.UTC(w.year,11,31)/dayMs;
  const stop=now?Math.floor(Date.UTC(w.year,today.getMonth(),today.getDate())/dayMs):yearEnd;
  // How one day went: where the commits landed, and how new that repo was.
  const where=p=>{const on=c.slice(p.a,p.a+p.n),[r,k]=most(count(on,x=>x.repo)),old=p.d-dayOf(c[s.first(r)]);
    const fresh=s.big.length>1&&old<=7&&p.d-F>7?old?`, a repo you hadn’t touched all year until ${ago(old)}`:', a repo you hadn’t touched all year until then':'';
    const repos=new Set(on.map(x=>x.repo)).size;
    return{on,text:repos==1?`${p.n==2?'Both':`All ${fmt(p.n)}`} went to ${s.short(r)}${fresh}.`:k/p.n>=.5?`${k>10?`Of those, ${fmt(k)}`:`${Cap(word(k))} of them`} went to ${s.short(r)}${fresh}.`:`They were spread over ${word(repos)} repos.`}};

  const k0=s.big.find(b=>b[0]==f.repo)[1],top=s.big[0][0]==f.repo&&s.big.length>1,hr=D(f.t).getUTCHours();
  add(0,`${wday(F)} ${dm(f.t)}, ${hm(f.t)}`,[
    `${hidden||!f.msg.trim()?'Your':`“${cut(f.msg.trim(),90)}${/[.!?…]$/.test(cut(f.msg.trim(),90))?'':'.'}” That was your`} first ${pub}commit of the year, to ${s.short(f.repo)}, ${hr<5?`in the small hours of a ${wday(F)}`:`on a ${wday(F)} ${partOf(hr)}`}.`+
    (n==1?' It was also the only one.':k0==1?' You didn’t commit there again all year.':` ${s.big.length==1?'Everything else went there too':`The repo ended up with ${fmt(k0)} commits${top?', more than any other':''}`}${s.big.length>1&&l.repo==f.repo?', and your last commit here belongs to it too':''}.`)]);

  if(s.longest>=7){const b=s.breaks,g=b.at(-1),again=L-g.to>g.n*3&&stop-L<g.n;
    add(Math.max(0,idx((b.length==2?g:b[0]).to+1)-1),`${s.longest} days of nothing${b.length==2?', twice':b.length>2?`, ${word(b.length)} times`:''}`,[
      `You didn’t make a single ${pub}commit ${range(b[0].from,b[0].to)}${b.length==2?`, or ${range(g.from,g.to)}`:''}. ${b.length>1?'Those were your longest breaks':'That was your longest break'}${again?', and you haven’t taken one that long since':''}.`])}

  const o=s.other;
  if(o&&n>=60&&o.n>=5){const q=where(o);
    add(o.a,`${o.n} commits in one ${wday(o.d)}`,[`On ${dm(o.d*dayMs)} you started at ${hm(q.on[0].t)} and finished at ${hm(q.on.at(-1).t)}. ${q.text}`])}

  if(s.phrases.length&&!hidden){const p=s.phrases[0][0],hit=c.filter(x=>x.msg.trim().toLowerCase()==p),a=MONTH[mon(dayOf(hit[0]))],b=MONTH[mon(dayOf(hit.at(-1)))];
    add(c.indexOf(hit[0]),p.length<=24?`The “${p}” era`:'Said it before',[`${a==b?`In ${a}`:`Between ${a} and ${b}`}, ${p.length<=24?'your commit messages got to the point':'you kept reaching for the same commit message'}.`],{phrases:s.phrases})}

  if(s.claude>=3){const by=Array(12).fill(0);c.forEach(x=>x.claude&&by[D(x.t).getUTCMonth()]++);const m=by.indexOf(Math.max(...by)),i=c.findIndex(x=>x.claude);
    add(i,'Claude shows up in the log',[`${fmt(s.claude)} commits this year list Claude as co-author. The first was on ${dm(c[i].t)}. ${by.filter(Boolean).length>1?by[m]==s.months[m]?`In ${MONTH[m]} it was every one of them.`:`In ${MONTH[m]} it was ${fmt(by[m])} out of ${fmt(s.months[m])}.`:''}`])}

  if(s.day.n>=3){const q=where(s.day),night=s.late&&dayOf(s.late)==s.day.d&&s.late!=q.on[0]&&s.late!=q.on.at(-1);
    add(s.day.a,`${s.day.n} commits in a day`,[`${wday(s.day.d)} ${dm(s.day.d*dayMs)}, the shaded stretch beside this. The first came at ${hm(q.on[0].t)} and the last at ${hm(q.on.at(-1).t)}${night?`, with one at ${hm(s.late.t)} that was your latest night of the year`:''}.`,q.text],{big:1})}

  const k=s.week,span=k.to-k.from+1,part=k.n/n;
  if(n>=100&&part>=.12&&span>1){const half=s.months.slice(0,6).reduce((a,b)=>a+b),fr=[[.5,'Half'],[1/3,'One third'],[.25,'A quarter'],[.2,'One fifth']].find(x=>Math.abs(x[0]-part)<.012);
    add(c.findLastIndex(x=>dayOf(x)<=k.to),`${fr?fr[1]:Math.round(part*100)+'%'} of the year in ${word(span)} days`,[`You made ${fmt(k.n)} commits ${range(k.from,k.to)}. ${mon(k.from)>5&&half&&half<k.n*1.2?`The whole first half of the year had ${fmt(half)}.`:`Spread evenly, the year would come to ${fmt(Math.max(1,Math.round(n/(stop-yearEnd+(w.year%4?365:366))*span)))} in that time.`}`])}

  if(s.streak.n>=3){const a=s.streak.end-s.streak.n+1,sun=Array.from({length:s.streak.n},(_,i)=>D((a+i)*dayMs).getUTCDay()),we=Math.min(sun.filter(x=>x==0).length,sun.filter(x=>x==6).length);
    add(idx(a),`${s.streak.n} days without a gap`,[`Your longest streak ran ${range(a,s.streak.end)}${we==1?', weekend included':we>1?', weekends included':''}. ${s.streak.n==s.longest?'It’s exactly as long as your longest break.':''}`])}

  const left=yearEnd-stop,merges=c.filter(x=>x.merge).length;
  add(n-1,now?'That’s your year so far':'That was your year',[`${plural(s.days.length,'day')} with a commit${merges?`, and ${plural(merges,'merge')}`:''}. The ${now?'latest':'last'} landed on ${wday(L)} ${dm(l.t)} at ${hm(l.t)}${now&&left>0?`, ${left==1?'so there’s still one day':`so there are still ${word(left)} days`} left to spoil the numbers`:''}.`],{big:1,end:1});

  // Charts have no date of their own: put each in the widest open stretch.
  const float=(title,lines,o)=>{const p=[...new Set(out.map(b=>b.at))].sort((a,b)=>a-b);let g=0,at=0;p.forEach((v,i)=>{if(i&&v-p[i-1]>g){g=v-p[i-1];at=p[i-1]+(g>>1)}});add(at,title,lines,o)};
  if(n>=20){const h=s.hours,m=h.indexOf(Math.max(...h)),dist=i=>Math.min(Math.abs(i-m),24-Math.abs(i-m));
    const second=h.map((v,i)=>i).filter(i=>dist(i)>3&&h[i]>h[(i+23)%24]&&h[i]>h[(i+1)%24]&&h[i]>=Math.max(3,h[m]*.25)).sort((a,b)=>h[b]-h[a])[0];
    float(`Your busiest hour is ${clock(m)}`,[`${plural(h[m],'commit')} landed between ${pad(m)}:00 and ${pad(m)}:59.${second!=null?` There’s a second wind at ${pad(second)}:00.`:''}`],{hours:[m,second]})}
  if(s.big.length>1){const r=s.big.length,t3=Math.round(s.big.slice(0,3).reduce((a,b)=>a+b[1],0)/n*100),t1=Math.round(s.big[0][1]/n*100);
    float('Where it all went',[r>4&&t3>=60?`${Cap(word(r))} repos, though three of them took ${t3}% of your commits.`:`${Cap(word(r))} repos, with ${t1}% of your commits in ${s.big[1][1]==s.big[0][1]?'each of the busiest':s.short(s.big[0][0])}.`],{share:1})}
  return out.sort((a,b)=>a.at-b.at||(a.end||0)-(b.end||0));
}

/* ---------- drawing ---------- */
let W=null,S=null,y=[],xs=[],hi=null,graph=null,width=0;
function show(w,again){
  if(!again)hidden=false;
  W=w;S=study(w);const n=w.commits.length;
  load=null;$('#start').hidden=true;$('#wrap').hidden=false;$('#wrap').classList.remove('wait');
  document.title=`${w.login}: ${w.year} in ${plural(n,'commit')}`;$('#title').textContent=`${w.year} in ${plural(n,'commit')}`;
  $('#intro').textContent=`Every dot below is one of ${w.mine?'yours':`your public commits${w.own?' to your own repos':''}`}, ${w.name||w.login}, in the order you made it. The busier the month, the longer it takes to scroll past.`;
  $('#note').textContent=w.mine?`Counts cover your commits on each repo’s default branch, merges included, in public repos and the private ones you chose. Times are in your current time zone. This wrap exists only in this tab: reloading or sharing the address shows public commits only.${w.partial?' Some repos couldn’t be read, so some commits may be missing.':''}`:`Counts cover public commits GitHub credits to @${w.login} on each repo’s default branch, merges included. A commit found in several repos counts once, for the oldest one.${w.own?` There were too many results to read them all, so this covers only repos @${w.login} owns.`:''} Times are as recorded in each commit.`+(w.partial?' GitHub returned an incomplete list this time, so some commits may be missing.':'');
  const main=$('#line');main.replaceChildren();
  graph=el(main,'svg',{id:'graph',role:'img','aria-label':`${plural(n,'commit')} in order, one lane per repository. Monthly totals are in the table at the end of the page.`});
  graph.addEventListener('pointermove',point);graph.addEventListener('pointerleave',hideTip);
  for(const b of beats(w,S)){
    const s=h(main,'section',null,'beat'+(b.big?' big':''));s.dataset.at=b.at;h(s,'h2',b.title);b.lines.forEach(t=>h(s,'p',t));
    if(b.phrases){const u=h(s,'ul',null,'msgs');b.phrases.forEach(([m,k])=>{const li=h(u,'li');h(li,'span',cut(m,70));h(li,'b',k==1?'once':k==2?'twice':`${k} times`)})}
    if(b.hours)drawHours(s,b.hours);
    if(b.share)h(s,'div',null,'share');
    if(b.end){const a=h(s,'div',null,'acts'),z=h(a,'button','Share your year','main'),k=w.mine?{}:h(a,'button','Copy link'),m=h(a,'button','Make another');
      const v=h(a,'button',hidden?'Show repo names and messages':'Hide repo names and messages');v.setAttribute('aria-pressed',hidden);
      v.onclick=()=>{const was=v.getBoundingClientRect().top;hidden=!hidden;show(W,1);const again=$('.acts [aria-pressed]');scrollBy(0,again.getBoundingClientRect().top-was);again.focus({preventScroll:true})};
      k.onclick=async()=>{try{await navigator.clipboard.writeText(location.href);k.textContent='Link copied'}catch{k.textContent='Copy it from the address bar'}};
      z.onclick=()=>openShare();m.onclick=()=>{location.hash=''}}
  }
  table();width=innerWidth;layout();if(!again){scrollTo(0,0);$('#title').focus({preventScroll:true})}
}
function layout(){
  const c=W.commits,g=graph,small=innerWidth<=760,w=small?112:300,L=S.lanes.length;g.replaceChildren();
  const x0=small?40:64,dx=small?14:40;xs=S.lanes.map((_,i)=>x0+i*dx);
  const month=x=>D(x.t).getUTCMonth();
  const step=Math.max(9,Math.min(40,2600/c.length));let yy=30,pm=-1;
  // With few dots the text would run ahead of them, so each dot waits for the story before it.
  year();share(small);const wait=c.length<150?$$('.beat').map(s=>[+s.dataset.at,s.offsetHeight+56]):[];let told=0;
  y=c.map((x,i)=>{const m=month(x);if(m!=pm){if(pm>=0)yy+=56;pm=m}else yy+=step;
    if(wait.length&&wait[0][0]==i){yy=Math.max(yy,told+16);told=yy-16;while(wait.length&&wait[0][0]==i)told+=wait.shift()[1]}
    return yy});
  if(S.day.n>=3)el(g,'rect',{x:x0-14,y:y[S.day.a]-7,width:dx*(L-1)+28,height:y[S.day.a+S.day.n-1]-y[S.day.a]+14,rx:6,fill:'var(--band)'});
  const ends=S.lanes.map(()=>[-1,0]);c.forEach((x,i)=>{const e=ends[x.lane];if(e[0]<0)e[0]=i;e[1]=i});
  xs.forEach((x,i)=>el(g,'line',{x1:x,x2:x,y1:y[ends[i][0]],y2:y[ends[i][1]],stroke:col(i),'stroke-width':3,'stroke-opacity':.35}));
  pm=-1;c.forEach((x,i)=>{const m=month(x),f=col(x.lane),at={cx:xs[x.lane],cy:y[i]};if(m!=pm){el(g,'text',{class:'mon',x:0,y:y[i]+6},MON[m]);pm=m}
    el(g,'circle',x.merge?{...at,r:3.2,fill:'var(--ground)',stroke:f,'stroke-width':2}:{...at,r:4.2,fill:f})});
  let ly=-99;xs.forEach((x,i)=>el(g,'text',{class:'name',x:x+12,y:ly=Math.max(y[ends[i][0]]+5,i==xs.length-1&&!S.lanes[i].r?-99:ly+16)},cut(S.lanes[i].name,Math.floor((340-x)/8))));
  hi=el(g,'circle',{r:8,fill:'none',stroke:'var(--ink)','stroke-width':2,visibility:'hidden'});
  const H=y.at(-1)+30;g.setAttribute('height',H);g.setAttribute('viewBox',`0 0 ${w} ${H}`);
  let end=0;$$('.beat').forEach(s=>{const t=Math.max(y[+s.dataset.at]-16,end);s.style.top=t+'px';end=t+s.offsetHeight+56});
  $('#line').style.height=Math.max(end,H+10)+'px';place();
}
// Four shades split this person's active days into quarters, so quiet years still show a shape.
function shader(by){const v=[...by.values()].sort((a,b)=>a-b),max=v.at(-1),cuts=[.25,.5,.75].map(f=>v[Math.floor((v.length-1)*f)]);
  return k=>!k?0:max<=4?k:1+cuts.filter(c=>k>c).length}
// The year as a grid of days, a column per week starting on Sunday, like GitHub's own.
function year(yr=W.year,by=count(W.commits,dayOf),live=false){
  const g=$('#grid'),w=g.parentNode.clientWidth,small=w<600,jan=Date.UTC(yr,0,1)/dayMs,n=Date.UTC(yr+1,0,1)/dayMs-jan,off=D(jan*dayMs).getUTCDay();
  const cols=Math.ceil((off+n)/7),x0=small?0:40,y0=24,q=(w-x0)/cols,now=new Date(),today=Date.UTC(now.getFullYear(),now.getMonth(),now.getDate())/dayMs;
  const shade=shader(by),max=Math.max(...by.values());
  g.replaceChildren();g.setAttribute('viewBox',`0 0 ${w} ${y0+q*7}`);g.setAttribute('height',y0+q*7);
  g.setAttribute('aria-label',live?`The days of ${yr}, filling in as commits are read.`:`${plural(by.size,'day')} with a commit in ${yr}, one dot per day. The busiest had ${fmt(max)}.`);
  if(!small)[1,3,5].forEach(d=>el(g,'text',{x:0,y:y0+q*(d+.5)+4},DAY[d].slice(0,3)));
  MON.forEach((m,i)=>el(g,'text',{x:x0+Math.ceil((off+Date.UTC(yr,i,1)/dayMs-jan)/7)*q,y:12},m));
  for(let i=0;i<n;i++){const k=by.get(jan+i)||0,c=(off+i)%7;el(g,'circle',{cx:x0+(Math.floor((off+i)/7)+.5)*q,cy:y0+(c+.5)*q,r:q*.4,fill:`var(--d${shade(k)})`,...(jan+i>today&&!k?{opacity:.4}:{})})}
  if(live){
    $$('#grid circle').forEach((c,i)=>{if(jan+i<=today)c.style.animationDelay=Math.floor((off+i)/7)*40+'ms';else c.classList.add('later')});
    g.onpointerleave=g.onpointermove=g.onclick=null;lightDays();return;
  }
  const ring=el(g,'circle',{r:q*.5+1,fill:'none',stroke:'var(--ink)','stroke-width':2,visibility:'hidden'});
  const pick=e=>{const b=g.getBoundingClientRect(),c=Math.floor((e.clientX-b.left-x0)/q),d=Math.floor((e.clientY-b.top-y0)/q),i=c*7+d-off;
    return c>=0&&d>=0&&d<7&&i>=0&&i<n?{c,d,day:jan+i,k:by.get(jan+i)||0}:null};
  const clear=()=>{ring.setAttribute('visibility','hidden');g.classList.remove('on');hideTip()};
  g.onpointerleave=clear;
  g.onpointermove=e=>{const p=pick(e);if(!p)return clear();ring.setAttribute('cx',x0+(p.c+.5)*q);ring.setAttribute('cy',y0+(p.d+.5)*q);ring.setAttribute('visibility','visible');g.classList.toggle('on',!!p.k);
    tip(e.clientX,e.clientY,[p.k?plural(p.k,'commit'):p.day>today?'Still to come':'No commits',`${wday(p.day)} ${dm(p.day*dayMs)}`])};
  // Clicking a day goes to its first commit in the timeline.
  g.onclick=e=>{const p=pick(e);if(!p||!p.k)return;clear();scrollTo({top:graph.getBoundingClientRect().top+scrollY+y[W.commits.findIndex(x=>dayOf(x)==p.day)]-innerHeight*.3,behavior:matchMedia('(prefers-reduced-motion:reduce)').matches?'auto':'smooth'})};
}
function share(small){const s=$('.share');if(!s)return;s.replaceChildren();const m=Math.max(...S.lanes.map(l=>l.n));
  S.lanes.map((l,i)=>({...l,i})).sort((a,b)=>!a.r-!b.r||b.n-a.n).forEach(l=>{const bar=()=>{h(s,'div').style.cssText=`background:${col(l.i)};width:${l.n/m*100}%`};
    h(s,'span',small?l.name:cut(l.name,34));if(!small)bar();h(s,'b',fmt(l.n));if(small)bar()})}
function drawHours(p,marks){const n=S.hours,m=Math.max(...n),H=150,w=20,s=el(p,'svg',{class:'chart',viewBox:'0 0 480 190',role:'img','aria-label':'Commits by hour: '+n.map((v,i)=>`${pad(i)}:00 ${v}`).join(', ')});
  n.forEach((v,i)=>{const bh=v/m*H,x=i*w+1,t=H+20-bh,r=Math.min(4,bh);
    if(v)el(s,'path',{d:`M${x} ${H+20}V${t+r}q0 ${-r} ${r} ${-r}h${w-2-2*r}q${r} 0 ${r} ${r}V${H+20}z`,fill:'var(--l0)'});
    if(i%6==0||i==23)el(s,'text',{x:x+9,y:H+38,'text-anchor':'middle'},pad(i));
    if(marks.includes(i))el(s,'text',{class:'v',x:x+9,y:t-6,'text-anchor':'middle'},fmt(v));
    const hit=el(s,'rect',{x:i*w,y:0,width:w,height:H+20,fill:'transparent'});
    hit.onpointermove=e=>tip(e.clientX,e.clientY,[plural(v,'commit'),`${pad(i)}:00 to ${pad(i)}:59`]);hit.onpointerleave=hideTip})}
function table(){const t=$('#tbl');t.replaceChildren();const row=(v,head)=>{const r=t.insertRow();v.forEach((x,i)=>h(r,head||!i?'th':'td',typeof x=='number'?fmt(x):x))};
  row(['',...S.lanes.map(l=>l.name),'Total'],1);
  MON.forEach((m,k)=>{const q=S.lanes.map(()=>0);W.commits.forEach(x=>{if(D(x.t).getUTCMonth()==k)q[x.lane]++});row([m,...q,S.months[k]])});
  row(['Year',...S.lanes.map(l=>l.n),W.commits.length])}
function place(){const p=$('#pos');if(!W||$('#wrap').hidden){p.classList.remove('on');return}
  const t=graph.getBoundingClientRect().top,mid=innerHeight*.5-t;
  if(mid<y[0]||t>innerHeight*.6||mid>y.at(-1)+innerHeight*.5){p.classList.remove('on');return}
  let lo=0,b=y.length-1;while(lo<b){const m=(lo+b+1)>>1;y[m]<=mid?lo=m:b=m-1}
  const d=D(W.commits[lo].t);p.textContent=`${d.getUTCDate()} ${MON[d.getUTCMonth()]}`;h(p,'span',`${fmt(lo+1)} of ${fmt(y.length)}`);p.classList.add('on')}
function tip(x,yy,lines){const t=$('#tip');t.replaceChildren();lines.forEach((l,i)=>h(t,i?'span':'strong',l));t.hidden=false;
  t.style.left=Math.min(x+16,innerWidth-t.offsetWidth-8)+'px';t.style.top=Math.max(8,Math.min(yy+14,innerHeight-t.offsetHeight-8))+'px'}
function hideTip(){$('#tip').hidden=true;hi&&hi.setAttribute('visibility','hidden')}
function point(e){const my=e.clientY-graph.getBoundingClientRect().top;let k=0,b=1e9;y.forEach((v,i)=>{const q=Math.abs(v-my);if(q<b){b=q;k=i}});
  if(b>14)return hideTip();const x=W.commits[k];hi.setAttribute('cx',xs[x.lane]);hi.setAttribute('cy',y[k]);hi.setAttribute('visibility','visible');
  tip(e.clientX,e.clientY,[hidden?`Commit ${fmt(k+1)}`:x.msg||'(no message)',hidden?S.short(x.repo):x.repo,`${dm(x.t)}, ${hm(x.t)}`])}

/* ---------- page flow: the address holds #username/year ---------- */
const hint=$('#status').textContent;let job=null;
// The result page opens straight away and fills in: the title counts up and days light up as commits are read.
let load=null;
function begin(user,yr){
  W=null;load={yr,by:new Map(),n:0,at:0};
  $('#start').hidden=true;$('#wrap').hidden=false;$('#wrap').classList.add('wait');
  document.title=`${user}: reading ${yr}`;$('#told').textContent=`Finding @${user} on GitHub.`;bar(null);
  const t=$('#title');t.textContent=`${yr} in `;h(t,'span',null,'blank').setAttribute('aria-hidden','true');t.append(' commits');
  const main=$('#line');main.replaceChildren();main.style.height='auto';
  const g=h(main,'div',null,'ghost');g.setAttribute('aria-hidden','true');h(g,'div',null,'rail');
  const list=h(g,'div');for(let i=0;i<3;i++){const b=h(list,'div');h(b,'i');h(b,'i');h(b,'i')}
  year(yr,load.by,true);scrollTo(0,0);t.focus({preventScroll:true});
}
function bar(part){const b=$('#bar');b.classList.toggle('any',part==null);b.firstChild.style.width=part==null?'':Math.min(100,part*100)+'%'}
function lightDays(){
  const shade=shader(load.by),jan=Date.UTC(load.yr,0,1)/dayMs;
  $$('#grid circle').forEach((c,i)=>{const k=load.by.get(jan+i)||0;c.setAttribute('fill',`var(--d${shade(k)})`);c.classList.toggle('lit',!!k)});
}
function arrive(found){
  const c=[...found].filter(x=>D(x.t).getUTCFullYear()==load.yr);if(c.length==load.n)return;
  const mine=load,from=load.at,t0=performance.now();load.by=count(c,dayOf);load.n=c.length;lightDays();
  const step=now=>{ // count up to the new total, unless a newer one has arrived
    if(load!=mine||load.n!=c.length)return;const k=Math.min(1,(now-t0)/700);
    load.at=Math.round(from+(c.length-from)*(1-(1-k)**3));$('#title').textContent=`${load.yr} in ${plural(load.at,'commit')}`;if(k<1)requestAnimationFrame(step)};
  requestAnimationFrame(step);
}
// A long name widens its box, then takes a line of its own, then gets smaller, so that all of it can be read.
function fitUser(){
  const u=$('#user'),line=u.parentNode,full=line.clientWidth;if(!full)return;
  u.style.width=u.style.fontSize='';if(u.scrollWidth<=u.clientWidth)return;
  const need=u.scrollWidth+4,px=parseFloat(getComputedStyle(u).fontSize);
  if(need<=full){u.style.width=need+'px';return}
  u.style.width='100%';u.style.fontSize=Math.max(16,Math.floor(px*full/need))+'px';
}
// Back to the form, with the name still filled in.
function backToForm(){load=null;$('#wrap').hidden=true;$('#wrap').classList.remove('wait');$('#start').hidden=false;fitUser()}
function progress(done,total,wait,found){const s=$('#told');bar(total?done/total:null);if(found)arrive(found);
  const base=total?`Read ${fmt(done)} of ${fmt(total)} search results.`:s.textContent.startsWith('Finding')?s.textContent.split('. ')[0].replace(/\.?$/,'.'):'Starting up.';
  // Count down visually without announcing every second to screen readers.
  s.setAttribute('aria-live',wait?'off':'polite');const left=Math.round((total-done)/PAGE*PACE/6e4);
  s.textContent=wait?`${base} GitHub asked for a pause, so it continues in ${wait} s.`:left>=1?`${base} At least ${plural(left,'minute')} left, because GitHub limits how fast this can go.`:base}
async function route(){
  job&&job.abort();job=null;hideTip();
  let m=null;try{m=decodeURIComponent(location.hash).match(/^#([a-z\d](?:[a-z\d_-]{0,38}))\/(\d{4})$/i)}catch{}
  backToForm();$('#status').textContent=hint;place();document.title='A year in commits';
  if(!m){W=null;return}
  const user=m[1],year=+m[2];$('#user').value=user;$('#year').value=year;fitUser();
  if($('#year').value!=year){$('#year').value=years[0];$('#status').textContent=`Pick a year from ${years.at(-1)} to ${years[0]}.`;return}
  const key=`wrap2:${user.toLowerCase()}/${year}`;
  const mineToo=!!session&&session.login.toLowerCase()==user.toLowerCase();
  if(!mineToo)try{const hit=JSON.parse(sessionStorage.getItem(key));if(hit&&Date.now()-hit.saved<36e5)return show(hit.w)}catch{}
  const mine=job=new AbortController();begin(user,year);
  const say=(t,part,found)=>{if(job!=mine)return;$('#told').textContent=t;bar(part);if(found)arrive(found)};
  try{const w=mineToo?await readMine(year,mine.signal,say):await read(user,year,mine.signal,(...a)=>{if(job==mine)progress(...a)});if(job!=mine)return;
    if(!mineToo)try{sessionStorage.setItem(key,JSON.stringify({saved:Date.now(),w}))}catch{}
    show(w)}
  catch(e){if(e.name=='AbortError'||job!=mine)return;backToForm();document.title='A year in commits';
    $('#status').textContent=e instanceof Shown?e.message:'Something broke while drawing this wrap. Try again, or try another year.';if(!(e instanceof Shown))console.error(e);$('#user').focus()}
}
const years=[];for(let k=new Date().getFullYear();k>=2008;k--){years.push(k);const o=h($('#year'),'option',k);o.value=k}
$('#form').addEventListener('submit',e=>{e.preventDefault();
  const u=$('#user').value.trim().replace(/^(https?:\/\/)?(www\.)?github\.com\//i,'').replace(/^@/,'').replace(/\/.*$/,'');
  if(!/^[a-z\d][a-z\d_-]{0,38}$/i.test(u)){$('#status').textContent='GitHub usernames use only letters, numbers, hyphens and underscores, up to 39 of them.';return}
  const next=`#${u}/${$('#year').value}`;location.hash==next?route():location.hash=next});
$('#user').addEventListener('input',fitUser);
addEventListener('hashchange',route);addEventListener('scroll',place,{passive:true});
$('#stop').onclick=()=>{job&&job.abort();job=null;backToForm();$('#user').focus();location.hash=''};
addEventListener('resize',()=>{fitUser();if(load&&innerWidth!=width){width=innerWidth;year(load.yr,load.by,true)}else if(W&&!$('#wrap').hidden&&innerWidth!=width){width=innerWidth;layout()}});
document.fonts.ready.then(()=>{fitUser();if(W&&!$('#wrap').hidden)layout()});
account();
route().then(finishSignIn);
