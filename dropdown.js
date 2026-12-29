'use strict';
/* A dropdown in the site's own style. Turns a <button> into one:
     dropdown(button, [2026, 2025, …])
   Read or set button.value as with a <select>; setting something that isn't in the list gives ''.
   A choice made by the user sends a 'change' event. */
function dropdown(button,items){
  items=items.map(String);
  const box=document.createElement('span'),face=document.createElement('span'),list=document.createElement('ul');
  let chosen=0,at=0,open=false,typed='',typing=0;
  box.className='drop';button.replaceWith(box);box.append(button,list);
  button.type='button';button.replaceChildren(face);
  list.id=button.id+'-list';list.hidden=true;list.setAttribute('role','listbox');
  for(const[k,v]of Object.entries({role:'combobox','aria-haspopup':'listbox','aria-expanded':'false','aria-controls':list.id}))button.setAttribute(k,v);
  const label=button.labels&&button.labels[0];
  if(label){label.id=label.id||button.id+'-label';list.setAttribute('aria-labelledby',label.id)}
  const rows=items.map((t,i)=>{
    const li=document.createElement('li');li.id=`${list.id}-${i}`;li.textContent=t;li.setAttribute('role','option');
    li.onclick=()=>pick(i);li.onpointermove=e=>{if(e.pointerType=='mouse'&&at!=i)go(i,false)};
    list.append(li);return li;
  });
  const set=i=>{
    chosen=i;face.textContent=items[i]??'';
    rows.forEach((li,k)=>li.setAttribute('aria-selected',k==i));
  };
  function go(i,scroll=true){
    rows[at].classList.remove('at');at=Math.max(0,Math.min(items.length-1,i));rows[at].classList.add('at');
    button.setAttribute('aria-activedescendant',rows[at].id);
    if(scroll){const li=rows[at],pad=8;list.scrollTop=Math.min(li.offsetTop-pad,Math.max(list.scrollTop,li.offsetTop+li.offsetHeight+pad-list.clientHeight))}
  }
  function show(){
    if(open)return;open=true;list.hidden=false;button.setAttribute('aria-expanded','true');
    // Open towards the side with more room, and never taller than that room.
    const r=button.getBoundingClientRect(),below=innerHeight-r.bottom-20,above=r.top-20,up=below<220&&above>below;
    box.classList.toggle('up',up);list.style.maxHeight=Math.max(120,Math.min(326,up?above:below))+'px';list.scrollTop=0;
    go(Math.max(0,chosen));
  }
  function hide(){
    if(!open)return;open=false;list.hidden=true;button.setAttribute('aria-expanded','false');button.removeAttribute('aria-activedescendant');
  }
  function pick(i){hide();if(i!=chosen){set(i);button.dispatchEvent(new Event('change',{bubbles:true}))}}
  function type(key){
    clearTimeout(typing);typing=setTimeout(()=>typed='',900);typed+=key.toLowerCase();
    // "19" finds 2019 as well as "2019" does.
    let i=items.findIndex(t=>t.toLowerCase().startsWith(typed));if(i<0)i=items.findIndex(t=>t.toLowerCase().includes(typed));
    if(i>=0)go(i);
  }
  button.onclick=()=>open?hide():show();
  button.onkeydown=e=>{
    if(e.ctrlKey||e.metaKey)return;
    const step={ArrowDown:1,ArrowUp:-1,PageDown:5,PageUp:-5,Home:-items.length,End:items.length}[e.key];
    if(step){e.preventDefault();if(e.altKey)return e.key=='ArrowUp'&&open?pick(at):show();if(!open){show();if(Math.abs(step)==1)return}go(at+step)}
    else if(e.key=='Enter'||e.key==' '&&!typed){e.preventDefault();open?pick(at):show()}
    else if(e.key=='Escape'&&open){e.preventDefault();e.stopPropagation();hide()}
    else if(e.key=='Tab'&&open)pick(at);
    else if(e.key.length==1&&!e.altKey){e.preventDefault();show();type(e.key)}
  };
  list.onmousedown=e=>e.preventDefault(); // keep the focus on the button
  button.addEventListener('blur',hide);
  document.addEventListener('pointerdown',e=>{if(open&&!box.contains(e.target))hide()});
  addEventListener('resize',hide);
  Object.defineProperty(button,'value',{get:()=>items[chosen]??'',set:v=>{hide();set(items.indexOf(String(v)))}});
  set(0);
}
