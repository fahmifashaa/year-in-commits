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
      rows=Math.min(total,rows+j.items.length);progress(rows,total);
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
  return{login,year,commits,own:!!scope,partial:partial||rows<total*.98};
}

/* ---------- finding the story ---------- */
function study({login,year,commits:c}){
  const count=(a,f)=>a.reduce((m,x)=>{const k=f(x);return m.set(k,(m.get(k)||0)+1)},new Map());
  const top=m=>[...m].reduce((a,b)=>b[1]>a[1]?b:a);
  const byRepo=count(c,x=>x.repo),big=[...byRepo].sort((a,b)=>b[1]-a[1]);
  const keep=big.length<=6?big:big.slice(0,5),rest=big.length-keep.length;
  const first=r=>c.findIndex(x=>x.repo==r);
  const short=r=>r.toLowerCase().startsWith(login.toLowerCase()+'/')?r.slice(login.length+1):r;
  const lanes=keep.map(([r,n])=>({r,n,name:short(r)})).sort((a,b)=>first(a.r)-first(b.r));
  if(rest)lanes.push({r:null,n:c.length-lanes.reduce((s,l)=>s+l.n,0),name:`${rest} others`});
  const at=new Map(lanes.map((l,i)=>[l.r,i]));c.forEach(x=>x.lane=at.has(x.repo)?at.get(x.repo):lanes.length-1);
  const byDay=count(c,dayOf),days=[...byDay.keys()];
  let gap={n:0},streak={n:1,end:days[0]},run=1;
  days.forEach((d,i)=>{if(!i)return;const g=d-days[i-1]-1;if(g>gap.n)gap={n:g,from:days[i-1]+1,to:d-1};run=g?1:run+1;if(run>streak.n)streak={n:run,end:d}});
  const hours=Array(24).fill(0);c.forEach(x=>hours[D(x.t).getUTCHours()]++);
  const months=Array(12).fill(0);c.forEach(x=>months[D(x.t).getUTCMonth()]++);
  const phrases=[...count(c.filter(x=>!x.merge&&x.msg.trim()),x=>x.msg.trim().toLowerCase())].filter(m=>m[1]>2).sort((a,b)=>b[1]-a[1]).slice(0,3);
  const[bd,bn]=top(byDay);
  return{lanes,big,days,gap,streak,hours,months,phrases,short,day:{d:bd,n:bn,a:c.findIndex(x=>dayOf(x)==bd)},claude:c.filter(x=>x.claude).length};
}
function beats(w,s){
  const c=w.commits,n=c.length,out=[],idx=d=>c.findIndex(x=>dayOf(x)>=d);
  const add=(at,title,lines,o={})=>out.push({at,title,lines,...o}),f=c[0],l=c[n-1];
  add(0,`${DAY[D(f.t).getUTCDay()]} ${dm(f.t)}, ${hm(f.t)}`,[`The year’s first ${w.mine?'':'public '}commit, to ${s.short(f.repo)}: “${f.msg}”`]);
  if(s.gap.n>=7)add(Math.max(0,idx(s.gap.to+1)-1),`${s.gap.n} days of nothing`,[`No ${w.mine?'':'public '}commits from ${dm(s.gap.from*dayMs)} to ${dm(s.gap.to*dayMs)}. That was the longest break.`]);
  if(s.phrases.length)add(c.findIndex(x=>x.msg.trim().toLowerCase()==s.phrases[0][0]),'Said it before',['The commit messages that came up most.'],{phrases:s.phrases});
  const mm=s.months.indexOf(Math.max(...s.months)),mn=s.months[mm];
  if(n>=50&&s.months.filter(Boolean).length>2)add(c.findIndex(x=>D(x.t).getUTCMonth()==mm),`${MONTH[mm]} was the busy one`,[`${plural(mn,'commit')}, or ${Math.round(mn/n*100)}% of the year in one month.`]);
  if(s.day.n>=3){const on=c.slice(s.day.a,s.day.a+s.day.n),r=new Set(on.map(x=>x.repo)).size;
    add(s.day.a,`${s.day.n} commits in a day`,[`${DAY[D(s.day.d*dayMs).getUTCDay()]} ${dm(s.day.d*dayMs)}, the shaded stretch of the graph. The first came at ${hm(on[0].t)} and the last at ${hm(on.at(-1).t)}, across ${plural(r,'repo')}.`],{big:1})}
  if(s.streak.n>=3)add(idx(s.streak.end-s.streak.n+1),`${s.streak.n} days without a gap`,[`The longest streak ran from ${dm((s.streak.end-s.streak.n+1)*dayMs)} to ${dm(s.streak.end*dayMs)}.`]);
  if(s.claude>=3)add(c.findIndex(x=>x.claude),'Claude shows up in the log',[`${plural(s.claude,'commit')} list Claude as co-author. This is where the first one landed.`]);
  const now=new Date().getFullYear()==w.year,merges=c.filter(x=>x.merge).length;
  add(n-1,now?'That’s the year so far':'That was the year',[`${plural(s.days.length,'day')} with a commit, ${plural(s.big.length,'repo')} and ${plural(merges,'merge')}. The last commit landed on ${dm(l.t)} at ${hm(l.t)}.`],{big:1,end:1});
  // Charts have no date of their own: put each in the widest open stretch.
  const float=(title,lines,o)=>{const p=[...new Set(out.map(b=>b.at))].sort((a,b)=>a-b);let g=0,at=0;p.forEach((v,i)=>{if(i&&v-p[i-1]>g){g=v-p[i-1];at=p[i-1]+(g>>1)}});add(at,title,lines,o)};
  if(n>=20){const k=s.hours.indexOf(Math.max(...s.hours));float(`The busiest hour is ${pad(k)}:00`,[`${plural(s.hours[k],'commit')} landed between ${pad(k)}:00 and ${pad(k)}:59.`],{hours:1})}
  if(s.big.length>1){const p=Math.round(s.big[0][1]/n*100);float('Where it all went',[`${s.short(s.big[0][0])} took ${p}% of the commits.`],{share:1})}
  return out.sort((a,b)=>a.at-b.at||(a.end||0)-(b.end||0));
}

/* ---------- drawing ---------- */
let W=null,S=null,y=[],xs=[],hi=null,graph=null,width=0;
function show(w){
  W=w;S=study(w);const n=w.commits.length;
  $('#start').hidden=true;$('#wrap').hidden=false;
  document.title=`${w.login}: ${w.year} in ${plural(n,'commit')}`;$('#title').textContent=`${w.year} in ${plural(n,'commit')}`;
  $('#intro').textContent=`Every dot below is a ${w.mine?'':'public '}commit by ${w.login}${w.own?' to their own repos':''}, in the order it was made. The busier the month, the longer it takes to scroll past.`;
  $('#note').textContent=w.mine?`Counts cover your commits on each repo’s default branch, merges included, in public repos and the private ones you chose. Times are in your current time zone. This wrap exists only in this tab: reloading or sharing the address shows public commits only.${w.partial?' Some repos couldn’t be read, so some commits may be missing.':''}`:`Counts cover public commits GitHub credits to ${w.login} on each repo’s default branch, merges included. A commit found in several repos counts once, for the oldest one.${w.own?' There were too many results to read them all, so this covers only repos they own.':''} Times are as recorded in each commit.`+(w.partial?' GitHub returned an incomplete list this time, so some commits may be missing.':'');
  const main=$('#line');main.replaceChildren();
  graph=el(main,'svg',{id:'graph',role:'img','aria-label':`${plural(n,'commit')} in order, one lane per repository. Monthly totals are in the table at the end of the page.`});
  graph.addEventListener('pointermove',point);graph.addEventListener('pointerleave',hideTip);
  for(const b of beats(w,S)){
    const s=h(main,'section',null,'beat'+(b.big?' big':''));s.dataset.at=b.at;h(s,'h2',b.title);b.lines.forEach(t=>h(s,'p',t));
    if(b.phrases){const u=h(s,'ul',null,'msgs');b.phrases.forEach(([m,k])=>{const li=h(u,'li');h(li,'span',cut(m,70));h(li,'b',`${k} times`)})}
    if(b.hours)drawHours(s);
    if(b.share)h(s,'div',null,'share');
    if(b.end){const a=h(s,'div',null,'acts'),k=w.mine?{}:h(a,'button','Copy link'),m=h(a,'button','Make another');
      k.onclick=async()=>{try{await navigator.clipboard.writeText(location.href);k.textContent='Link copied'}catch{k.textContent='Copy it from the address bar'}};
      m.onclick=()=>{location.hash=''}}
  }
  table();width=innerWidth;layout();scrollTo(0,0);$('#title').focus({preventScroll:true});
}
function layout(){
  const c=W.commits,g=graph,small=innerWidth<=760,w=small?112:300,L=S.lanes.length;g.replaceChildren();
  const x0=small?40:64,dx=small?14:40;xs=S.lanes.map((_,i)=>x0+i*dx);
  const month=x=>D(x.t).getUTCMonth();
  const step=Math.max(9,Math.min(40,2600/c.length));let yy=30,pm=-1;y=c.map(x=>{const m=month(x);if(m!=pm){if(pm>=0)yy+=56;pm=m}else yy+=step;return yy});
  if(S.day.n>=3)el(g,'rect',{x:x0-14,y:y[S.day.a]-7,width:dx*(L-1)+28,height:y[S.day.a+S.day.n-1]-y[S.day.a]+14,rx:6,fill:'var(--band)'});
  const ends=S.lanes.map(()=>[-1,0]);c.forEach((x,i)=>{const e=ends[x.lane];if(e[0]<0)e[0]=i;e[1]=i});
  xs.forEach((x,i)=>el(g,'line',{x1:x,x2:x,y1:y[ends[i][0]],y2:y[ends[i][1]],stroke:col(i),'stroke-width':3,'stroke-opacity':.35}));
  pm=-1;c.forEach((x,i)=>{const m=month(x),f=col(x.lane),at={cx:xs[x.lane],cy:y[i]};if(m!=pm){el(g,'text',{class:'mon',x:0,y:y[i]+6},MON[m]);pm=m}
    el(g,'circle',x.merge?{...at,r:3.2,fill:'var(--ground)',stroke:f,'stroke-width':2}:{...at,r:4.2,fill:f})});
  let ly=-99;xs.forEach((x,i)=>el(g,'text',{class:'name',x:x+12,y:ly=Math.max(y[ends[i][0]]+5,i==xs.length-1&&!S.lanes[i].r?-99:ly+16)},cut(S.lanes[i].name,Math.floor((340-x)/8))));
  hi=el(g,'circle',{r:8,fill:'none',stroke:'var(--ink)','stroke-width':2,visibility:'hidden'});
  const H=y.at(-1)+30;g.setAttribute('height',H);g.setAttribute('viewBox',`0 0 ${w} ${H}`);
  share(small);
  let end=0;$$('.beat').forEach(s=>{const t=Math.max(y[+s.dataset.at]-16,end);s.style.top=t+'px';end=t+s.offsetHeight+56});
  $('#line').style.height=Math.max(end,H+10)+'px';place();
}
function share(small){const s=$('.share');if(!s)return;s.replaceChildren();const m=Math.max(...S.lanes.map(l=>l.n));
  S.lanes.map((l,i)=>({...l,i})).sort((a,b)=>!a.r-!b.r||b.n-a.n).forEach(l=>{const bar=()=>{h(s,'div').style.cssText=`background:${col(l.i)};width:${l.n/m*100}%`};
    h(s,'span',small?l.name:cut(l.name,34));if(!small)bar();h(s,'b',fmt(l.n));if(small)bar()})}
function drawHours(p){const n=S.hours,m=Math.max(...n),k=n.indexOf(m),H=150,w=20,s=el(p,'svg',{class:'chart',viewBox:'0 0 480 190',role:'img','aria-label':'Commits by hour: '+n.map((v,i)=>`${pad(i)}:00 ${v}`).join(', ')});
  n.forEach((v,i)=>{const bh=v/m*H,x=i*w+1,t=H+20-bh,r=Math.min(4,bh);
    if(v)el(s,'path',{d:`M${x} ${H+20}V${t+r}q0 ${-r} ${r} ${-r}h${w-2-2*r}q${r} 0 ${r} ${r}V${H+20}z`,fill:'var(--l0)'});
    if(i%6==0||i==23)el(s,'text',{x:x+9,y:H+38,'text-anchor':'middle'},pad(i));
    if(i==k)el(s,'text',{class:'v',x:x+9,y:t-6,'text-anchor':'middle'},fmt(v));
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
  tip(e.clientX,e.clientY,[x.msg||'(no message)',S.short(x.repo),`${dm(x.t)}, ${hm(x.t)}`])}

/* ---------- page flow: the address holds #username/year ---------- */
const hint=$('#status').textContent;let job=null;
function progress(done,total,wait){const s=$('#status'),bar=$('#bar');bar.hidden=!total;if(total)bar.firstChild.style.width=Math.min(100,done/total*100)+'%';
  const base=total?`Read ${fmt(done)} of ${fmt(total)} search results.`:'Starting up.';
  // Count down visually without announcing every second to screen readers.
  s.setAttribute('aria-live',wait?'off':'polite');const left=Math.round((total-done)/PAGE*PACE/6e4);
  s.textContent=wait?`${base} GitHub asked for a pause, so it continues in ${wait} s.`:left>=1?`${base} At least ${plural(left,'minute')} left, because GitHub limits how fast this can go.`:base}
async function route(){
  job&&job.abort();job=null;hideTip();
  let m=null;try{m=decodeURIComponent(location.hash).match(/^#([a-z\d](?:[a-z\d-]{0,38}))\/(\d{4})$/i)}catch{}
  $('#wrap').hidden=true;$('#start').hidden=false;$('#bar').hidden=true;$('#status').textContent=hint;place();document.title='A year in commits';
  if(!m){W=null;return}
  const user=m[1],year=+m[2];$('#user').value=user;$('#year').value=year;
  if($('#year').value!=year){$('#year').value=years[0];$('#status').textContent=`Pick a year from ${years.at(-1)} to ${years[0]}.`;return}
  const key=`wrap:${user.toLowerCase()}/${year}`;
  const mineToo=!!session&&session.login.toLowerCase()==user.toLowerCase();
  if(!mineToo)try{const hit=JSON.parse(sessionStorage.getItem(key));if(hit&&Date.now()-hit.saved<36e5)return show(hit.w)}catch{}
  const mine=job=new AbortController();progress(0,0);
  const say=(t,part)=>{if(job!=mine)return;$('#status').textContent=t;$('#bar').hidden=part==null;$('#bar').firstChild.style.width=(part||0)*100+'%'};
  try{const w=mineToo?await readMine(year,mine.signal,say):await read(user,year,mine.signal,progress);if(job!=mine)return;
    if(!mineToo)try{sessionStorage.setItem(key,JSON.stringify({saved:Date.now(),w}))}catch{}
    show(w)}
  catch(e){if(e.name=='AbortError'||job!=mine)return;$('#bar').hidden=true;$('#status').setAttribute('aria-live','polite');
    $('#status').textContent=e instanceof Shown?e.message:'Something broke while drawing this wrap. Try again, or try another year.';if(!(e instanceof Shown))console.error(e);$('#user').focus()}
}
const years=[];for(let k=new Date().getFullYear();k>=2008;k--){years.push(k);const o=h($('#year'),'option',k);o.value=k}
$('#form').addEventListener('submit',e=>{e.preventDefault();
  const u=$('#user').value.trim().replace(/^(https?:\/\/)?(www\.)?github\.com\//i,'').replace(/^@/,'').replace(/\/.*$/,'');
  if(!/^[a-z\d][a-z\d-]{0,38}$/i.test(u)){$('#status').textContent='GitHub usernames use only letters, numbers and hyphens.';return}
  const next=`#${u}/${$('#year').value}`;location.hash==next?route():location.hash=next});
addEventListener('hashchange',route);addEventListener('scroll',place,{passive:true});
addEventListener('resize',()=>{if(W&&!$('#wrap').hidden&&innerWidth!=width){width=innerWidth;layout()}});
document.fonts.ready.then(()=>{if(W&&!$('#wrap').hidden)layout()});
account();
route().then(finishSignIn);
