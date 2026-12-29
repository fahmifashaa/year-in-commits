'use strict';
// The token lives in this variable only. Other pages on the same github.io address share
// browser storage, so neither it nor a signed-in wrap is ever written there.
let session=null;
const SI={web:'https://github.com',...window.SIGNIN},signinReady=!!(SI.clientId&&SI.app&&SI.service);
const b64=b=>btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const random=()=>b64(crypto.getRandomValues(new Uint8Array(32)));
const here=()=>location.origin+location.pathname;

async function signIn(){
  const state=random(),verifier=random();
  sessionStorage.setItem('signin',JSON.stringify({state,verifier,year:$('#year').value}));
  const challenge=b64(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier)));
  location.assign(`${SI.web}/login/oauth/authorize?`+new URLSearchParams({client_id:SI.clientId,redirect_uri:here(),state,code_challenge:challenge,code_challenge_method:'S256'}));
}
const service=(path,body)=>fetch(SI.service+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
async function signOut(){
  const t=session&&session.token;session=null;account();if(location.hash)location.hash='';
  if(t){const ok=await service('/revoke',{token:t}).then(r=>r.ok,()=>false);
    $('#status').textContent=ok?'Signed out.':'Signed out here, but GitHub couldn’t be told. The access ends by itself within 8 hours.'}
}
// Runs once on load, to finish a sign-in that GitHub has just sent back.
async function finishSignIn(){
  const q=new URLSearchParams(location.search);
  if(!signinReady||!(q.has('code')||q.has('error')))return;
  let saved=null;try{saved=JSON.parse(sessionStorage.getItem('signin'))}catch{}
  sessionStorage.removeItem('signin');history.replaceState(null,'',here());
  const fail=m=>{$('#status').textContent=m};
  if(saved&&saved.year)$('#year').value=saved.year;
  if(q.has('error'))return fail('Sign-in was cancelled. You can still make a wrap of public commits.');
  if(!saved||saved.state!==q.get('state'))return fail('That sign-in didn’t start in this tab, so it was ignored. Sign in again.');
  fail('Signing in.');
  try{
    const r=await service('/token',{code:q.get('code'),verifier:saved.verifier});if(!r.ok)throw 0;
    const{token}=await r.json(),me=await fetch(API+'/user',{headers:{Authorization:'Bearer '+token}});if(!me.ok)throw 0;
    session={token,login:(await me.json()).login};$('#user').value=session.login;account();
    fail('Choose which private repos this page may read, then make the wrap.');
  }catch{session=null;account();fail('GitHub sign-in didn’t finish. Try signing in again.')}
}
function account(){
  const a=$('#account');a.replaceChildren();a.hidden=!signinReady;if(!signinReady)return;
  const go=(t,f)=>{const b=h(a,'button',t);b.type='button';b.onclick=f;return b};
  if(!session){go('Sign in with GitHub',signIn);h(a,'p','Adds your own private commits. Read-only, and only for repos you choose.');return}
  h(a,'p',`Signed in as ${session.login}.`);
  const l=h(a,'a','Choose private repos');l.href=`${SI.web}/apps/${encodeURIComponent(SI.app)}/installations/new`;l.target='_blank';l.rel='noopener';
  go('Sign out',signOut);
}

/* ---------- reading your own commits, private ones included ---------- */
async function call(path,signal,body){
  for(let tries=0;;tries++){
    let r;try{r=await fetch(API+path,{signal,method:body?'POST':'GET',body:body&&JSON.stringify(body),headers:{Accept:'application/vnd.github+json',Authorization:'Bearer '+session.token}})}
    catch(e){if(e.name=='AbortError')throw e;throw new Shown('Couldn’t reach GitHub. Check your connection, then try again.')}
    if(r.status==401){session=null;account();throw new Shown('Your sign-in has expired. Sign in again to include private commits.')}
    const j=await r.json().catch(()=>({}));
    if(r.status==429||r.status==403&&/rate limit|abuse/i.test(j.message||'')||(j.errors||[]).some(e=>e.type=='RATE_LIMITED'))throw new Shown('GitHub has paused requests for your account. Try again in a few minutes.');
    if(r.ok)return j;
    if(r.status<500||tries)throw new Error('github '+r.status);
    await sleep(1500,signal);
  }
}
const HISTORY=`fragment F on Repository{id databaseId nameWithOwner defaultBranchRef{target{...on Commit{history(first:100,since:$since,until:$until,author:{id:$me},after:AFTER){pageInfo{hasNextPage endCursor} nodes{oid authoredDate message parents{totalCount}}}}}}}`;
async function readMine(year,signal,say){
  // A day either side, so that time zones can't drop a commit; the year is checked again below.
  const since=`${year-1}-12-31T00:00:00Z`,until=`${year+1}-01-02T00:00:00Z`;
  say('Finding your repos.');
  const v=(await call('/graphql',signal,{query:`query($a:DateTime!,$b:DateTime!){viewer{id login contributionsCollection(from:$a,to:$b){commitContributionsByRepository(maxRepositories:100){repository{id}}}}}`,
    variables:{a:`${year}-01-01T00:00:00Z`,b:`${year}-12-31T23:59:59Z`}})).data.viewer;
  const ids=new Set(v.contributionsCollection.commitContributionsByRepository.map(x=>x.repository.id));
  const pages=async(path,key,each)=>{for(let p=1;;p++){const j=await call(`${path}?per_page=100&page=${p}`,signal);j[key].forEach(each);if(j[key].length<100)return}};
  const installs=[];await pages('/user/installations','installations',i=>installs.push(i.id));
  let partial=false;
  for(const i of installs)try{await pages(`/user/installations/${i}/repositories`,'repositories',r=>{if((r.pushed_at||'')>=since)ids.add(r.node_id)})}
    catch(e){if(e instanceof Shown||e.name=='AbortError')throw e;partial=true}
  const todo=[...ids].map(id=>({id,after:null})),seen=new Map(),total=todo.length;let open=new Set(ids);
  const ask=async set=>{
    const vars={me:v.id,since,until},defs=['$me:ID!','$since:GitTimestamp!','$until:GitTimestamp!'],body=[];
    const inner=HISTORY.slice(HISTORY.indexOf('{')+1,-1);
    set.forEach((x,i)=>{vars['i'+i]=x.id;vars['c'+i]=x.after;defs.push(`$i${i}:ID!`,`$c${i}:String`);body.push(`r${i}:node(id:$i${i}){...on Repository{${inner.replace('AFTER','$c'+i)}}}`)});
    const d=(await call('/graphql',signal,{query:`query(${defs}){${body.join(' ')}}`,variables:vars})).data;if(!d)throw new Error('no data');
    set.forEach((x,i)=>{const repo=d['r'+i];if(!repo){partial=true;open.delete(x.id);return}
      const hist=repo.defaultBranchRef&&repo.defaultBranchRef.target.history;
      for(const n of hist?hist.nodes:[]){const at=new Date(n.authoredDate),old=seen.get(n.oid);
        if(!old||repo.databaseId<old.rid)seen.set(n.oid,{sha:n.oid,t:at-at.getTimezoneOffset()*6e4,repo:repo.nameWithOwner,rid:repo.databaseId,merge:n.parents.totalCount>1,msg:n.message.split('\n')[0].slice(0,140),claude:CLAUDE.test(n.message)})}
      if(hist&&hist.pageInfo.hasNextPage)todo.push({id:x.id,after:hist.pageInfo.endCursor});else open.delete(x.id)});
  };
  while(todo.length){
    say(`Read ${plural(seen.size,'commit')}. Checked ${total-open.size} of ${plural(total,'repo')}.`,total?(total-open.size)/total:0);
    const set=todo.splice(0,8);
    try{await ask(set)}
    catch(e){if(e instanceof Shown||e.name=='AbortError')throw e;
      // One slow repo can sink a whole batch, so retry them singly and skip only that one.
      for(const x of set)try{await ask([x])}catch(e){if(e instanceof Shown||e.name=='AbortError')throw e;partial=true;open.delete(x.id)}}
  }
  const commits=[...seen.values()].filter(c=>D(c.t).getUTCFullYear()==year).sort((a,b)=>a.t-b.t);
  if(!commits.length)throw new Shown(`No commits of yours turned up in ${year}. Use “Choose private repos” to add more, or try another year.`);
  return{login:v.login,year,commits,partial,mine:true};
}
