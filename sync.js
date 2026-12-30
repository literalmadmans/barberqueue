const $q=s=>document.querySelector(s),el=(tag,cls,html)=>Object.assign(document.createElement(tag),{className:cls,innerHTML:html||''});
let ver=0,role='',busy=false,dirty=false,seen=null,keep={},pin=sessionStorage.pin||'';
const api=(method,body)=>fetch('/api/state',{method,body,headers:{'x-pin':pin,'content-type':'application/json'}});
document.head.append(el('style','',`#gate{position:fixed;inset:0;z-index:99;display:grid;place-items:center;background:#174c37;padding:16px}#gate[hidden]{display:none}
#gate form{background:#fff;color:#172e25;padding:28px;border-radius:10px;border-top:8px dashed #e3b75f;width:min(320px,100%);display:grid;gap:12px}#gate input{font-size:1.4rem;padding:10px;text-align:center}
body[data-role=staff] a[href="#finance"],body[data-role=staff] #resetButton{display:none}
.customer.online{box-shadow:inset 4px 0 0 #e3b75f}.customer.online::after{content:attr(data-tag);display:block;font-size:.7rem;font-weight:700;color:#8a6414}
.calls:empty{display:none}.calls{border:2px solid #e3b75f;border-radius:10px;background:#fff;color:#172e25;padding:0 16px;margin-bottom:16px}.calls p{display:flex;flex-wrap:wrap;gap:8px;align-items:center}.calls span{flex:1 1 200px}
.stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:10px;margin-bottom:16px}.stats div{background:#fff;color:#172e25;border:1px solid #d8e0da;border-radius:10px;padding:14px}.stats b{display:block;font-size:1.5rem}
.scroll{overflow-x:auto}.tbl{width:100%;border-collapse:collapse}.tbl th,.tbl td{text-align:left;padding:10px 16px;border-top:1px solid #d8e0da}
.prices{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px;padding:16px}.pad{padding:16px}`));
const gate=el('div','','<form><h1>Royal Razors</h1><p>Staff and owner sign in</p><input type="password" placeholder="PIN" aria-label="PIN" autocomplete="current-password" required><button class="button primary">Sign in</button><p role="alert"></p></form>');
gate.id='gate';document.body.append(gate);
const privacy=()=>location.hash==='#privacy';gate.hidden=privacy();addEventListener('hashchange',()=>gate.hidden=!!role||privacy());
gate.firstChild.onsubmit=e=>{e.preventDefault();const i=gate.querySelector('input');pin=i.value;i.value='';ver=0;pull()};
const out=el('button','button ghost','Log out');out.onclick=()=>{delete sessionStorage.pin;location.reload()};$q('.top-actions').append(out);
const bar=el('div','calls');$q('[data-view=queue] .headline').after(bar);
const work=document.querySelectorAll('[data-view=barbers] .panel')[1],fin=$q('[data-view=finance]');
const table=(head,rows)=>rows.length?'<div class="scroll"><table class="tbl"><tr>'+head.map(h=>'<th>'+h+'</th>').join('')+'</tr>'+rows.map(r=>'<tr>'+r.map(c=>'<td>'+c+'</td>').join('')+'</tr>').join('')+'</table></div>':'<p class="pad">Nothing yet today.</p>';
const money=n=>'₱'+n.toFixed(2),price=v=>(data.prices||{})[v.service]||0;
function extras(){
 if(!role)return;
 for(const c of document.querySelectorAll('.customer[data-visit]')){const v=visit(c.dataset.visit);if(v?.online){c.classList.add('online');c.dataset.tag='Online'+(v.no?' #'+v.no:'')}}
 const close=[...data.chairs.map(c=>c.next),...data.main.slice(0,2)],due=i=>close.includes(i)&&!visit(i).called;
 bar.innerHTML=activeIds().filter(i=>visit(i).online&&!visit(i).arrived).sort((a,b)=>due(b)-due(a)).map(i=>{const p=profile(i);
  return '<p><span>'+(due(i)?'<strong>Call now:</strong> ':'Not arrived: ')+esc(p.name)+' <a href="tel:'+esc(p.phone)+'">'+esc(p.phone)+'</a></span><button class="button secondary" data-mark="called" data-id="'+i+'">'+(visit(i).called?'Called ✓':'Mark called')+'</button><button class="button primary" data-mark="arrived" data-id="'+i+'">Arrived</button></p>'}).join('');
 const done=today().filter(v=>v.status==='done'),staff=Object.values(data.staff),of=s=>done.filter(v=>v.barberId===s.id);
 work.innerHTML='<div class="panel-head"><h2>Today’s work</h2></div>'+table(['Barber','Served','Average minutes'],staff.filter(s=>of(s).length).map(s=>{const t=of(s).filter(v=>v.started&&v.finished);return [esc(s.name),of(s).length,t.length?Math.round(t.reduce((n,v)=>n+v.finished-v.started,0)/t.length/6e4):'–']}));
 if(role!=='owner'){fin.innerHTML='<p class="notice">Sign in with the owner PIN to see Finance.</p>';return}
 if(document.activeElement?.matches('[data-price]'))return;
 if(data.prices)keep.p=data.prices;else if(keep.p)data.prices=keep.p;
 if(data.share!==undefined)keep.s=data.share;else if(keep.s!==undefined)data.share=keep.s;
 const share=data.share??50,sales=done.reduce((n,v)=>n+price(v),0);
 fin.innerHTML='<div class="headline"><div><h1>Owner dashboard</h1><p>Today, at current prices.</p></div><button class="button primary" data-csv>Download sales (CSV)</button></div><div class="stats">'+[['Served',done.length],['In queue',activeIds().length],['Joined online',today().filter(v=>v.online).length],['Sales',money(sales)],['Barbers’ share',money(sales*share/100)],['Shop’s share',money(sales*(1-share/100))]].map(x=>'<div>'+x[0]+'<b>'+x[1]+'</b></div>').join('')+'</div><div class="panel"><div class="panel-head"><h2>Per barber</h2></div>'+table(['Barber','Served','Sales','Barber gets','Shop gets'],staff.filter(s=>of(s).length).map(s=>{const t=of(s).reduce((n,v)=>n+price(v),0);return [esc(s.name),of(s).length,money(t),money(t*share/100),money(t*(1-share/100))]}))+'</div><div class="panel"><div class="panel-head"><h2>Prices and share</h2></div><div class="prices">'+SERVICES.map(s=>'<label>'+s+' (₱)<input type="number" min="0" data-price="'+s+'" value="'+((data.prices||{})[s]||0)+'"></label>').join('')+'<label>Barber share (%)<input type="number" min="0" max="100" data-price="share" value="'+share+'"></label></div></div>';
}
const base=render;render=()=>{base();extras()};
async function pull(){
 if(!pin||busy||dirty||dragId!==null||$q('dialog[open]'))return;
 try{const r=await api('GET');
  if(r.status===401||r.status===429){pin=role='';delete sessionStorage.pin;gate.hidden=false;gate.querySelector('[role=alert]').textContent=r.status===429?'Too many tries. Wait 10 minutes.':'Wrong PIN.';return}
  const j=await r.json();sessionStorage.pin=pin;role=j.role;gate.hidden=true;document.body.dataset.role=role;
  if(j.version!==ver){ver=j.version;data=j.data;last=JSON.stringify(data);undoStack=[];
   const ids=activeIds().filter(i=>visit(i).online);if(seen&&ids.some(i=>!seen.has(i)))toast('New online customer joined.');seen=new Set(ids);render()}
 }catch{toast('Offline. Changes are not being shared.')}
}
store=async()=>{
 if(!role)return;dirty=true;if(busy)return;busy=true;
 try{while(dirty){dirty=false;const r=await api('PUT',JSON.stringify({version:ver,data:JSON.parse(last)}));
  if(r.ok){const j=await r.json();ver=j.version;for(const id in j.nos)if(data.visits[id])data.visits[id].no=j.nos[id]}
  else{ver=0;toast('The queue changed elsewhere. Please redo that step.')}}}
 catch{ver=0;toast('Not saved. Check the connection.')}
 busy=false;await pull();extras();
};
bar.onclick=e=>{const b=e.target.closest('[data-mark]');if(b){visit(b.dataset.id)[b.dataset.mark]=true;commit('Updated.')}};
fin.onchange=e=>{const k=e.target.dataset.price;if(!k)return;const n=Math.max(0,Number(e.target.value)||0);if(k==='share')data.share=Math.min(100,n);else(data.prices??={})[k]=n;e.target.blur();commit('Saved.')};
fin.onclick=e=>{if(!e.target.closest('[data-csv]'))return;
 const cell=x=>'"'+String(x).replace(/^[=+\-@]/,"'$&").replace(/"/g,'""')+'"';
 const rows=Object.values(data.visits).filter(v=>v.status==='done').map(v=>[new Date(v.finished||v.added).toLocaleDateString('en-CA'),data.customers[v.customerId]?.name||'(deleted)',v.service,data.staff[v.barberId]?.name||'',price(v)].map(cell).join(','));
 const a=el('a','');a.href=URL.createObjectURL(new Blob(['\ufeffDate,Customer,Service,Barber,Amount\n'+rows.join('\n')],{type:'text/csv'}));a.download='sales.csv';a.click()};
setInterval(pull,4000);pull();
