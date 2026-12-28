'use strict';
/*
 Data shape
 customers  permanent profiles
 visits     one record per trip through the queue; the board only holds visit ids
 staff      barbers; chairs hold whichever barber is on shift
 shifts     time in, time out and breaks
*/
const KEY='queuedesk-shop-v1',UNDO_LIMIT=20,PAGE=50;
const SERVICES=['Haircut','Shave','Haircut and shave','Hair coloring','Other'];
const $=id=>document.getElementById(id);
const now=()=>Date.now();
const esc=v=>String(v??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
const seed=()=>({nextId:1,day:{id:1,started:now()},customers:{},visits:{},staff:{},shifts:[],
 chairs:[1,2,3].map(id=>({id,staffId:null,onBreak:false,serving:null,next:null,queue:[],latePending:false,blockedUntil:0})),main:[],late:[]});

let data=load(),last=JSON.stringify(data),undoStack=[];
function load(){try{const d=JSON.parse(localStorage.getItem(KEY));if(d&&d.chairs&&d.visits)return d;}catch{}return seed();}

/* ---------- lookups ---------- */
const visit=id=>data.visits[id];
const profile=vid=>data.customers[visit(vid)?.customerId]||{name:'Customer',phone:'',notes:''};
const firstWord=n=>String(n||'Customer').trim().split(/\s+/)[0];
const first=vid=>firstWord(profile(vid).name);
const chair=id=>data.chairs.find(c=>c.id===Number(id));
const chairOf=staffId=>staffId?data.chairs.find(c=>c.staffId===staffId):null;
const staffName=id=>data.staff[id]?.name||'Barber';
const ready=c=>!!c.staffId&&!c.onBreak&&!c.latePending;
const today=()=>Object.values(data.visits).filter(v=>v.day===data.day.id);
const time=t=>new Date(t).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'});
const date=t=>new Date(t).toLocaleDateString([],{month:'short',day:'numeric',year:'numeric'});
const clock=ms=>{const s=Math.max(0,Math.ceil(ms/1000));return String(Math.floor(s/60)).padStart(2,'0')+':'+String(s%60).padStart(2,'0');};
const phoneKey=p=>{const d=String(p||'').replace(/\D/g,'');return d.startsWith('63')&&d.length===12?'0'+d.slice(2):d;};
const activeIds=()=>[...data.main,...data.late,...data.chairs.flatMap(c=>[c.serving,c.next,...c.queue])].filter(Boolean);
const activeVisitOf=cid=>activeIds().find(v=>visit(v).customerId===cid);

/* ---------- save, undo ---------- */
let toastTimer;
function toast(msg){$('toast').textContent=msg;$('toast').classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').classList.remove('show'),4000);}
// Service start times follow whoever is actually in the chair.
function syncTimes(){
 const seated=new Map(data.chairs.filter(c=>c.serving&&!c.latePending).map(c=>[c.serving,c.staffId]));
 for(const id of activeIds()){
  const v=visit(id),s=seated.get(id);
  if(!s){v.started=null;v.barberId=null;}
  else if(!v.started||v.barberId!==s){v.started=now();v.barberId=s;}
 }
}
function store(){try{localStorage.setItem(KEY,last);}catch{toast('This change could not be saved on this device.');}}
function commit(msg){
 syncTimes();
 const s=JSON.stringify(data);
 if(s!==last){undoStack.push({state:last,msg});if(undoStack.length>UNDO_LIMIT)undoStack.shift();last=s;store();}
 render();if(msg)toast(msg);
}
function undo(){
 if(dragId!==null||!undoStack.length)return;
 const step=undoStack.pop();data=JSON.parse(step.state);
 // A hold that ran out in the meantime gets one more minute, otherwise it would expire again at once.
 for(const c of data.chairs)if(c.latePending&&c.blockedUntil<=now())c.blockedUntil=now()+60000;
 last=JSON.stringify(data);store();render();toast('Undone: '+step.msg);
}
$('undoButton').onclick=undo;
document.addEventListener('keydown',e=>{
 if((e.ctrlKey||e.metaKey)&&!e.shiftKey&&e.key.toLowerCase()==='z'&&!document.querySelector('dialog[open]')&&!e.target.closest('input,textarea,select')){e.preventDefault();undo();}
});
window.addEventListener('storage',e=>{if(e.key===KEY){data=load();last=JSON.stringify(data);undoStack=[];render();}});

/* ---------- queue engine ---------- */
function locate(id){
 id=Number(id);
 const m=data.main.indexOf(id);if(m>=0)return{zone:'main',index:m};
 for(const c of data.chairs){
  if(c.serving===id)return{zone:'serving',chairId:c.id};
  if(c.next===id)return{zone:'next',chairId:c.id};
  const i=c.queue.indexOf(id);if(i>=0)return{zone:'dedicated',chairId:c.id,index:i};
 }
 const l=data.late.indexOf(id);return l>=0?{zone:'late',index:l}:null;
}
function placeName(l){
 if(l.zone==='main')return'Main queue, position '+(l.index+1);
 if(l.zone==='late')return'Late customers';
 return staffName(chair(l.chairId).staffId)+', '+({serving:'serving',next:'next',dedicated:'dedicated queue position '+(l.index+1)}[l.zone]);
}
function detach(id){
 data.main=data.main.filter(x=>x!==id);data.late=data.late.filter(x=>x!==id);
 for(const c of data.chairs){
  if(c.serving===id){c.serving=null;c.latePending=false;c.blockedUntil=0;}
  if(c.next===id)c.next=null;
  c.queue=c.queue.filter(x=>x!==id);
 }
}
function put(id,dest,before=null){
 if(dest.zone==='serving'||dest.zone==='next'){chair(dest.chairId)[dest.zone]=id;return;}
 const arr=dest.zone==='main'?data.main:dest.zone==='late'?data.late:chair(dest.chairId).queue;
 let i=before===null?(Number.isInteger(dest.index)?Math.min(dest.index,arr.length):arr.length):arr.indexOf(before);
 arr.splice(i<0?arr.length:i,0,id);
 if(dest.zone==='dedicated')visit(id).preferred=chair(dest.chairId).staffId;
}
function move(id,dest,before=null){
 const src=locate(id);if(!src)return false;
 if(src.zone==='serving'&&chair(src.chairId).latePending){toast('Tap Here or Serve now before moving this customer.');return false;}
 if(before===id)return false;
 const c=dest.chairId?chair(dest.chairId):null;
 if(c&&!c.staffId){toast('Add a barber to this chair first.');return false;}
 if(dest.zone==='serving'&&!ready(c)){toast('Tap Serve now to resume this barber first.');return false;}
 const single=dest.zone==='serving'||dest.zone==='next';
 if(single&&src.zone===dest.zone&&src.chairId===dest.chairId)return false;
 const occupant=single?c[dest.zone]:null;
 detach(id);
 if(occupant){detach(occupant);put(occupant,src);}
 put(id,dest,before);
 // Dragged out of a barber's line into the main queue means any barber will do.
 if(dest.zone==='main'&&['dedicated','next','serving'].includes(src.zone))visit(id).preferred=null;
 return true;
}
function promote(c){
 if(!ready(c))return;
 if(!c.serving)c.serving=c.next||c.queue.shift()||null,c.next=null;
 if(!c.next)c.next=c.queue.shift()||null;
}
// Called only from Next / Serve now. Strict first in, first out: nobody passes the front customer,
// but a front customer who asked for another barber on shift moves to that barber's own queue.
function fill(c){
 promote(c);
 while(data.main.length){
  const id=data.main[0],wanted=chairOf(visit(id).preferred);
  if(wanted){data.main.shift();wanted.queue.push(id);if(wanted===c)promote(c);continue;}
  if(!c.serving)c.serving=data.main.shift();
  else if(!c.next)c.next=data.main.shift();
  else break;
 }
}
function finish(c){const id=c.serving;if(!id)return null;const v=visit(id);v.finished=now();v.status='done';v.barberId=c.staffId;c.serving=null;return id;}
function advance(c){
 if(!ready(c))return;
 const old=finish(c);fill(c);
 const serving=c.serving?first(c.serving)+' is now with '+staffName(c.staffId)+'.':'No one is waiting for '+staffName(c.staffId)+'.';
 commit((old?first(old)+' finished. ':'')+serving);
}
function dropLate(c){const id=c.serving;c.serving=null;c.latePending=false;c.blockedUntil=0;if(id)data.late.push(id);return id;}
function serveNow(c){
 if(!c.staffId)return;
 if(c.latePending){const id=dropLate(c);fill(c);commit(first(id)+' moved to late customers.'+(c.serving?' '+first(c.serving)+' is now serving.':''));return;}
 if(c.onBreak){c.onBreak=false;endBreak(c.staffId);advance(c);}
}
const openShift=sid=>data.shifts.find(s=>s.staffId===sid&&!s.out);
function endBreak(sid){const b=openShift(sid)?.breaks.at(-1);if(b&&!b.end)b.end=now();}
function takeBreak(c){
 if(!ready(c))return;
 const old=finish(c);c.onBreak=true;openShift(c.staffId)?.breaks.push({start:now(),end:null});
 const waiting=c.queue.length+(c.next?1:0);
 commit(staffName(c.staffId)+' is on break.'+(old?' '+first(old)+' finished.':'')+(waiting?' '+waiting+' still waiting for them: call to ask if they will wait or change barber.':''));
}

/* ---------- barbers on shift ---------- */
let activeChair=null;
function openBarber(c){
 activeChair=c.id;const off=Object.values(data.staff).filter(s=>!chairOf(s.id)).sort((a,b)=>a.name.localeCompare(b.name));
 $('barberForm').reset();$('barberWhere').textContent='Chair '+c.id;
 $('barberPick').innerHTML=off.map(s=>'<option value="'+s.id+'">'+esc(s.name)+'</option>').join('')+'<option value="new">New barber</option>';
 $('barberPick').parentElement.hidden=!off.length;toggleNewBarber();$('barberDialog').showModal();
}
function toggleNewBarber(){const n=$('barberPick').value==='new';$('newBarberField').hidden=!n;$('barberName').required=n;}
$('barberPick').onchange=toggleNewBarber;
$('barberForm').onsubmit=e=>{
 e.preventDefault();const c=chair(activeChair);let sid=Number($('barberPick').value)||null;
 if(!sid){
  const name=$('barberName').value.trim();if(!name)return;
  const same=Object.values(data.staff).find(s=>s.name.toLowerCase()===name.toLowerCase());
  if(same&&chairOf(same.id)){toast(same.name+' is already on shift.');return;}
  sid=same?.id||data.nextId++;if(!same)data.staff[sid]={id:sid,name};
 }
 startShift(c,sid);$('barberDialog').close();commit(staffName(sid)+' started at '+time(now())+'.');
};
function startShift(c,sid){c.staffId=sid;c.onBreak=false;data.shifts.push({id:data.nextId++,staffId:sid,chair:c.id,day:data.day.id,in:now(),out:null,breaks:[]});}
function beginLeave(c){
 activeChair=c.id;if(!c.serving||c.latePending)return leave(false);
 $('leaveTitle').textContent=staffName(c.staffId)+' is leaving';$('leaveText').textContent=first(c.serving)+' is in the chair.';$('leaveDialog').showModal();
}
function leave(done){
 const c=chair(activeChair),sid=c.staffId;if(!sid)return;
 if(done)finish(c);
 const back=[c.serving,c.next,...c.queue].filter(Boolean);
 endBreak(sid);const s=openShift(sid);if(s)s.out=now();
 Object.assign(c,{staffId:null,onBreak:false,serving:null,next:null,queue:[],latePending:false,blockedUntil:0});
 data.main.unshift(...back);
 $('leaveDialog').close();commit(staffName(sid)+' left at '+time(now())+'.'+(back.length?' '+back.length+' back at the front of the main queue.':''));
}
$('leaveFinish').onclick=()=>leave(true);$('leaveReturn').onclick=()=>leave(false);

/* ---------- late customers ---------- */
let graceId=null;
function openLate(c){if(!ready(c)||!(c.serving||c.next))return;activeChair=c.id;$('lateForm').reset();$('lateWho').textContent=profile(c.serving||c.next).name+', '+staffName(c.staffId);$('lateDialog').showModal();}
$('lateForm').onsubmit=e=>{
 e.preventDefault();const c=chair(activeChair),m=Number($('graceInput').value);
 if(!c.serving){c.serving=c.next;c.next=null;}
 const id=c.serving;$('lateDialog').close();if(!id)return;
 if(!m){dropLate(c);commit(first(id)+' moved to late customers.');return;}
 c.latePending=true;c.blockedUntil=now()+m*60000;commit(first(id)+' has '+m+' minute'+(m===1?'':'s')+' to arrive.');
};
function openExtend(c){activeChair=c.id;$('extendForm').reset();$('extendWho').textContent=first(c.serving);$('extendDialog').showModal();}
$('extendForm').onsubmit=e=>{e.preventDefault();const c=chair(activeChair);if(c.latePending){c.blockedUntil=Math.max(now(),c.blockedUntil)+Number($('extendMinutes').value)*60000;}$('extendDialog').close();commit('Grace period extended.');};
$('theyAreHere').onclick=()=>{$('graceDialog').close();if(!data.late.includes(graceId))return;detach(graceId);data.main.push(graceId);commit(first(graceId)+' is back in the main queue.');};
$('removeLate').onclick=()=>{$('graceDialog').close();removeVisit(graceId);};
$('callLate').onclick=()=>{$('graceDialog').close();call(graceId);};
function call(id){const p=profile(id);toast(p.phone?'Call '+p.name+' at '+p.phone+'.':p.name+' has no phone number. Call their name in the shop.');}
function removeVisit(id){if(!locate(id))return;detach(id);visit(id).status='removed';commit(first(id)+' removed from the queue.');}

/* ---------- add customer ---------- */
let pending=null;
const bySearch=q=>{
 const t=q.trim().toLowerCase(),d=phoneKey(q),all=Object.values(data.customers);
 return (t?all.filter(c=>c.name.toLowerCase().includes(t)||(d.length>2&&phoneKey(c.phone).includes(d))):all).sort((a,b)=>t?a.name.localeCompare(b.name):b.created-a.created);
};
function openAdd(cid){pending=null;$('registerForm').reset();$('regDuplicate').hidden=true;$('findInput').value='';$('stepWho').hidden=false;$('stepVisit').hidden=true;addTab('Search');$('addDialog').showModal();if(cid)choose({id:cid});else $('findInput').focus();}
function addTab(t){
 $('tabSearch').setAttribute('aria-selected',t==='Search');$('tabRegister').setAttribute('aria-selected',t==='Register');
 $('paneSearch').hidden=t!=='Search';$('registerForm').hidden=t==='Search';
 if(t==='Search')renderFind();else{const q=$('findInput').value.trim();if(q&&!$('regName').value&&!$('regPhone').value)$(/^[\d+\s-]+$/.test(q)?'regPhone':'regName').value=q;$('regName').focus();}
}
$('addButton').onclick=()=>openAdd();
$('tabSearch').onclick=()=>addTab('Search');$('tabRegister').onclick=()=>addTab('Register');
$('findInput').oninput=renderFind;
function renderFind(){
 const q=$('findInput').value,found=bySearch(q);
 $('findHint').textContent=!Object.keys(data.customers).length?'No customers yet. Use Register to add the first one.':!found.length?'No match. Use Register to add them.':q.trim()?found.length+' found'+(found.length>20?', showing 20':''):'Recently added';
 $('findResults').innerHTML=found.slice(0,q.trim()?20:6).map(c=>{const busy=activeVisitOf(c.id);return'<button type="button" class="result" data-choose="'+c.id+'"'+(busy?' disabled':'')+'><span><strong>'+esc(c.name)+'</strong><small>'+esc(c.phone||'No phone number')+'</small></span><small>'+(busy?'Already in queue':'')+'</small></button>';}).join('');
}
$('findResults').onclick=e=>{const b=e.target.closest('[data-choose]');if(b)choose({id:Number(b.dataset.choose)});};
$('regDuplicate').onclick=e=>{const b=e.target.closest('[data-choose]');if(b)choose({id:Number(b.dataset.choose)});};
$('regPhone').oninput=()=>{$('regDuplicate').hidden=true;};
$('registerForm').onsubmit=e=>{
 e.preventDefault();const name=$('regName').value.trim(),phone=$('regPhone').value.trim(),k=phoneKey(phone);if(!name)return;
 const dup=k&&Object.values(data.customers).find(c=>phoneKey(c.phone)===k);
 if(dup){$('regDuplicate').innerHTML='This number is already saved for '+esc(dup.name)+'. '+(activeVisitOf(dup.id)?'They are already in the queue.':'<button type="button" class="linkish" data-choose="'+dup.id+'">Use '+esc(dup.name)+'</button>');$('regDuplicate').hidden=false;return;}
 choose({name,phone});
};
function choose(who){
 pending=who;const c=who.id?data.customers[who.id]:who;
 $('visitWho').innerHTML='<strong>'+esc(c.name)+'</strong>'+(who.id?'':' (new)');
 $('visitService').innerHTML='<option value="">Choose a service</option>'+serviceOptions('');
 $('visitBarber').innerHTML=barberOptions(chairOf(c.preferred)?c.preferred:null);
 $('visitNotes').value=c.notes||'';$('visitDeposit').checked=false;
 $('stepWho').hidden=true;$('stepVisit').hidden=false;$('visitService').focus();
}
$('changeWho').onclick=()=>{$('stepWho').hidden=false;$('stepVisit').hidden=true;renderFind();};
$('stepVisit').onsubmit=e=>{
 e.preventDefault();if(!pending)return;
 let cid=pending.id;const notes=$('visitNotes').value.trim(),preferred=Number($('visitBarber').value)||null;
 if(!cid){cid=data.nextId++;data.customers[cid]={id:cid,name:pending.name,phone:pending.phone,notes:'',preferred:null,created:now()};}
 else if(activeVisitOf(cid)){toast('This customer is already in the queue.');return;}
 Object.assign(data.customers[cid],{notes,preferred});
 newVisit(cid,$('visitService').value,preferred,$('visitDeposit').checked);
 $('addDialog').close();location.hash='queue';commit(firstWord(data.customers[cid].name)+' added to the main queue.');
};
function newVisit(cid,service,preferred,deposit){const id=data.nextId++;data.visits[id]={id,customerId:cid,day:data.day.id,service,preferred,deposit,added:now(),started:null,finished:null,barberId:null,status:'active'};data.main.push(id);return id;}
const serviceOptions=v=>SERVICES.map(s=>'<option'+(s===v?' selected':'')+'>'+s+'</option>').join('');
function barberOptions(v){
 const on=data.chairs.filter(c=>c.staffId).map(c=>c.staffId);
 return'<option value="">Any available barber</option>'+on.map(s=>'<option value="'+s+'"'+(s===v?' selected':'')+'>'+esc(staffName(s))+'</option>').join('')+(v&&!on.includes(v)?'<option value="'+v+'" selected>'+esc(staffName(v))+' (off duty)</option>':'');
}

/* ---------- details of someone in the queue ---------- */
let detailId=null;
function openDetails(id){
 const v=visit(id),l=locate(id),p=profile(id);if(!l)return;detailId=id;
 $('detailPosition').textContent=placeName(l);$('detailName').value=p.name;$('detailPhone').value=p.phone;$('detailNotes').value=p.notes;
 $('detailService').innerHTML=serviceOptions(v.service);$('detailPreferred').innerHTML=barberOptions(v.preferred);$('detailDeposit').checked=v.deposit;
 $('detailsDialog').showModal();
}
$('detailsForm').onsubmit=e=>{
 e.preventDefault();const v=visit(detailId),l=locate(detailId),name=$('detailName').value.trim();if(!name||!l)return;
 const phone=$('detailPhone').value.trim(),clash=phoneOwner(phone,v.customerId);if(clash){toast('That number is already saved for '+clash.name+'.');return;}
 const pref=Number($('detailPreferred').value)||null,changed=pref!==v.preferred;
 Object.assign(data.customers[v.customerId],{name,phone,notes:$('detailNotes').value.trim(),preferred:pref});
 Object.assign(v,{service:$('detailService').value,deposit:$('detailDeposit').checked,preferred:pref});
 // They had already reached the front, so a new barber choice puts them back at the front.
 if(changed&&['dedicated','next'].includes(l.zone)){detach(detailId);data.main.unshift(detailId);}
 $('detailsDialog').close();commit(first(detailId)+' updated.');
};
$('callCustomer').onclick=()=>{$('detailsDialog').close();call(detailId);};
$('removeCustomer').onclick=()=>{$('detailsDialog').close();removeVisit(detailId);};
const phoneOwner=(p,except)=>{const k=phoneKey(p);return k?Object.values(data.customers).find(c=>c.id!==except&&phoneKey(c.phone)===k):null;};

/* ---------- customer profiles ---------- */
let profileId=null,shown=PAGE;
$('custSearch').oninput=()=>{shown=PAGE;renderCustomers();};
function renderCustomers(){
 const all=bySearch($('custSearch').value),stats={};
 for(const v of Object.values(data.visits))if(v.status==='done'&&v.customerId){const s=stats[v.customerId]??={n:0,t:0};s.n++;s.t=Math.max(s.t,v.finished);}
 $('custCount').textContent=Object.keys(data.customers).length;
 $('custList').innerHTML=!all.length?'<div class="none">'+($('custSearch').value?'No customer matches that search.':'No customers yet. They appear here once added to the queue.')+'</div>':
 '<table><thead><tr><th>Name</th><th>Phone</th><th>Preference</th><th>Visits</th><th>Last visit</th></tr></thead><tbody>'+all.slice(0,shown).map(c=>{const s=stats[c.id];return'<tr><td><button class="linkish" data-profile="'+c.id+'">'+esc(c.name)+'</button></td><td>'+esc(c.phone)+'</td><td>'+esc(c.notes)+'</td><td data-l="Visits">'+(s?.n||0)+'</td><td data-l="Last visit">'+(s?date(s.t):'None yet')+'</td></tr>';}).join('')+'</tbody></table>'+(all.length>shown?'<div class="none"><button class="button secondary" id="moreCustomers">Show more</button></div>':'');
}
$('custList').onclick=e=>{const b=e.target.closest('[data-profile]');if(b)openProfile(Number(b.dataset.profile));else if(e.target.id==='moreCustomers'){shown+=PAGE;renderCustomers();}};
function openProfile(id){
 const c=data.customers[id];profileId=id;$('profileTitle').textContent=c.name;$('profileSince').textContent='Added '+date(c.created);
 $('profName').value=c.name;$('profPhone').value=c.phone;$('profNotes').value=c.notes;
 const h=Object.values(data.visits).filter(v=>v.customerId===id&&v.status==='done').sort((a,b)=>b.finished-a.finished).slice(0,5);
 $('profHistory').innerHTML=h.length?h.map(v=>'<li><span>'+esc(v.service)+' with '+esc(staffName(v.barberId))+'</span><span>'+date(v.finished)+'</span></li>').join(''):'<li>No finished visits yet</li>';
 $('profileDialog').showModal();
}
$('profileForm').onsubmit=e=>{
 e.preventDefault();const name=$('profName').value.trim(),phone=$('profPhone').value.trim();if(!name)return;
 const clash=phoneOwner(phone,profileId);if(clash){toast('That number is already saved for '+clash.name+'.');return;}
 Object.assign(data.customers[profileId],{name,phone,notes:$('profNotes').value.trim()});$('profileDialog').close();commit(firstWord(name)+' updated.');
};
$('deleteProfile').onclick=()=>{if(activeVisitOf(profileId)){toast('Remove them from the queue first.');return;}$('profileDialog').close();$('deleteDialog').showModal();};
$('confirmDelete').onclick=()=>{
 for(const v of Object.values(data.visits))if(v.customerId===profileId)v.customerId=null;
 delete data.customers[profileId];$('deleteDialog').close();commit('Customer deleted.');
};

/* ---------- reset day ---------- */
$('resetButton').onclick=()=>{
 const w=activeIds().length,d=today().filter(v=>v.status==='done').length,b=data.chairs.filter(c=>c.staffId).length;
 $('resetText').textContent='This clears the board: '+w+' in the queue will be removed, '+b+' barber'+(b===1?'':'s')+' will be timed out, and today\'s served count ('+d+') goes back to zero.';
 $('resetDialog').showModal();
};
$('confirmReset').onclick=()=>{
 for(const id of activeIds())visit(id).status='unserved';
 for(const c of data.chairs)if(c.staffId){endBreak(c.staffId);const s=openShift(c.staffId);if(s)s.out=now();}
 data.chairs=seed().chairs;data.main=[];data.late=[];data.day={id:data.day.id+1,started:now()};
 $('resetDialog').close();commit('New day started.');
};

/* ---------- drawing ---------- */
const btn=(label,act,c,cls,off)=>'<button class="button '+cls+'" type="button" data-action="'+act+'" data-chair="'+c.id+'"'+(off?' disabled':'')+'>'+label+'</button>';
const card=id=>'<button type="button" class="customer" data-visit="'+id+'" aria-label="Details for '+esc(profile(id).name)+'"><span class="first-name">'+esc(first(id))+'</span><span class="svc">'+esc(visit(id).service)+'</span>'+(visit(id).deposit?'<i class="deposit-dot" aria-label="Deposit received"></i>':'')+'</button>';
const none=t=>'<span class="empty-text">'+t+'</span>';
function chairHtml(c){
 if(!c.staffId)return'<article class="barber vacant"><header class="barber-head"><div class="barber-identity"><div class="barber-avatar">'+c.id+'</div><div><h2>Chair '+c.id+'</h2><div class="barber-status off">No barber</div></div></div></header><div class="barber-body"><p>Add who is working here to record their time in.</p>'+btn('＋ Add barber','addBarber',c,'primary')+'</div></article>';
 const hold=c.latePending,rest=c.onBreak,s=openShift(c.staffId);
 const state=rest?'On break':hold?'Grace period':c.serving?'Serving':'Available',cls=hold||rest?'hold':c.serving?'busy':'';
 const seat=rest?'<div class="hold-caption">On break</div><div class="hold-controls">'+btn('Serve now','serveNow',c,'primary')+'</div>'
  :hold?'<div class="hold-caption">'+esc(first(c.serving))+' is late</div><span class="hold-time" data-hold="'+c.id+'">'+clock(c.blockedUntil-now())+'</span><div class="hold-controls">'+btn('Here','here',c,'secondary')+btn('Serve now','serveNow',c,'primary')+btn('Extend','extend',c,'secondary')+btn('Call','call',c,'secondary')+'</div>'
  :c.serving?card(c.serving):none('No customer');
 return'<article class="barber"><header class="barber-head"><div class="barber-identity"><div class="barber-avatar">'+c.id+'</div><div><h2>'+esc(staffName(c.staffId))+'</h2><div class="barber-status '+cls+'">'+state+(s?' · in '+time(s.in):'')+'</div></div></div></header><div class="barber-actions">'
 +btn('Leave','leave',c,'secondary')+btn('Next','next',c,'primary',hold||rest)+btn('Late','late',c,'warning',hold||rest||!(c.serving||c.next))+btn('Break','break',c,'secondary',hold||rest)
 +'</div><div class="barber-body"><section><div class="slot-label">Serving</div><div class="zone serving-zone '+(hold||rest?'holding':'')+'" data-zone="serving" data-chair="'+c.id+'">'+seat+'</div></section><section><div class="slot-label">Next</div><div class="zone next-zone" data-zone="next" data-chair="'+c.id+'">'+(c.next?card(c.next):none('No customer'))+'</div></section><section style="display:flex;flex:1;flex-direction:column"><div class="slot-label">Dedicated queue <small>'+c.queue.length+'</small></div><div class="zone dedicated" data-zone="dedicated" data-chair="'+c.id+'">'+(c.queue.map(card).join('')||none('No dedicated customers'))+'</div></section></div></article>';
}
function lateHtml(){
 return'<aside class="late-panel" data-zone="late" aria-label="Late customers"><header class="late-head"><h2>Late customers</h2><span class="count">'+data.late.length+'</span></header><p class="late-note">Drag customers in or out, or tap one for options.</p><div class="late-list">'+(data.late.map(id=>'<div class="late-card"><button type="button" class="late-return" data-visit="'+id+'" aria-label="Late customer '+esc(profile(id).name)+'"><strong>'+esc(first(id))+'</strong><span class="svc">'+esc(visit(id).service)+'</span></button>'+(visit(id).deposit?'<i class="deposit-dot" aria-label="Deposit received"></i>':'')+'</div>').join('')||'<div class="late-empty">No late customers</div>')+'</div></aside>';
}
function renderShifts(){
 const list=data.shifts.filter(s=>s.day===data.day.id),mins=ms=>{const m=Math.round(ms/60000);return m<60?m+' min':Math.floor(m/60)+' h '+(m%60)+' min';};
 $('shiftList').innerHTML=!list.length?'<div class="none">No one has started a shift today. Use Add barber on the queue board.</div>':'<table><thead><tr><th>Barber</th><th>Time in</th><th>Time out</th><th>Break</th><th>Served</th></tr></thead><tbody>'+list.map(s=>{
  const served=today().filter(v=>v.status==='done'&&v.barberId===s.staffId&&v.finished>=s.in&&v.finished<=(s.out||Infinity)).length;
  return'<tr><td><strong>'+esc(staffName(s.staffId))+'</strong></td><td data-l="Time in">'+time(s.in)+'</td><td data-l="Time out">'+(s.out?time(s.out):'Still working')+'</td><td data-l="Break">'+mins(s.breaks.reduce((n,b)=>n+(b.end||now())-b.start,0))+'</td><td data-l="Served">'+served+'</td></tr>';}).join('')+'</tbody></table>';
}
function render(){
 const serving=data.chairs.filter(c=>c.serving&&!c.latePending).length,waiting=activeIds().length-serving-data.late.length,served=today().filter(v=>v.status==='done').length;
 $('summary').innerHTML='<span><strong>'+serving+'</strong> serving</span><span><strong>'+waiting+'</strong> waiting</span><span><strong>'+served+'</strong> served</span>';
 $('dayLabel').textContent=new Date().toLocaleDateString([],{weekday:'long',month:'long',day:'numeric'});
 const stale=new Date(data.day.started).toDateString()!==new Date().toDateString()&&(served||activeIds().length||data.chairs.some(c=>c.staffId));
 $('oldDay').hidden=!stale;$('oldDay').textContent='This board was started on '+date(data.day.started)+'. Tap Reset day to begin today.';
 $('board').innerHTML=data.chairs.map(chairHtml).join('')+lateHtml();
 $('mainCount').textContent=data.main.length;
 $('mainQueue').innerHTML=data.main.map(card).join('')||(Object.keys(data.customers).length||Object.keys(data.staff).length?none('No customers in the main queue'):'<div class="empty-start">'+none('No customers yet')+'<button class="button secondary" type="button" id="sampleButton">Load sample shop for testing</button></div>');
 const u=undoStack.at(-1);$('undoButton').disabled=!u;$('undoButton').title=u?'Undo: '+u.msg:'Nothing to undo';
 renderCustomers();renderShifts();
}
const VIEWS=['queue','customers','barbers','finance','privacy'];
function route(){
 const v=VIEWS.includes(location.hash.slice(1))?location.hash.slice(1):'queue';
 document.querySelectorAll('[data-view]').forEach(s=>s.hidden=s.dataset.view!==v);
 document.querySelectorAll('.tabs a').forEach(a=>a.hash==='#'+v?a.setAttribute('aria-current','page'):a.removeAttribute('aria-current'));
 if(v==='barbers')renderShifts();window.scrollTo(0,0);
}
window.addEventListener('hashchange',route);

/* ---------- sample data, for testing only ---------- */
function loadSample(){
 ['Ben','Carlo','Dan'].forEach((name,i)=>{const id=data.nextId++;data.staff[id]={id,name};startShift(data.chairs[i],id);});
 const on=data.chairs.map(c=>c.staffId),notes=['Low fade, short on top','','Scissors only','','Keep the fringe','','','Skin fade, line up','',''];
 ['Gabriel Tan','Marco Reyes','Paolo Cruz','Miguel Santos','Joshua Lim','Daniel Ramos','Rafael Flores','Adrian Torres','Ivan Castro','Noah Garcia'].forEach((name,i)=>{
  const id=data.nextId++,pref={2:on[1],5:on[0],8:on[1]}[i]||null;
  data.customers[id]={id,name,phone:'0900 000 00'+String(i+1).padStart(2,'0'),notes:notes[i],preferred:pref,created:now()+i};
  newVisit(id,SERVICES[i%4],pref,i%3===0);
 });
 commit('Sample shop loaded.');
}

/* ---------- taps ---------- */
let dragId=null,candidate=null,ghost=null,ignoreUntil=0,pointer={x:0,y:0},scroller=0;
document.addEventListener('click',e=>{
 const close=e.target.closest('[data-close]');if(close){$(close.dataset.close).close();return;}
 if(e.target.id==='sampleButton'){loadSample();return;}
 const a=e.target.closest('[data-action]');
 if(a){
  const c=chair(a.dataset.chair);
  ({addBarber:openBarber,next:advance,late:openLate,leave:beginLeave,break:takeBreak,serveNow,extend:openExtend,call:c=>call(c.serving),
   here:c=>{const id=c.serving;c.latePending=false;c.blockedUntil=0;commit(first(id)+' is here.');}})[a.dataset.action](c);
  return;
 }
 const t=e.target.closest('[data-visit]');
 if(t&&dragId===null&&now()>ignoreUntil){const id=Number(t.dataset.visit);if(data.late.includes(id)){graceId=id;$('graceTitle').textContent=profile(id).name;$('graceDialog').showModal();}else openDetails(id);}
});

/* ---------- drag, with scrolling near the screen edges ---------- */
const unmark=()=>document.querySelectorAll('.drag-over,.drop-before').forEach(el=>el.classList.remove('drag-over','drop-before'));
function hitAt(){
 const el=document.elementFromPoint(pointer.x,pointer.y),dest=el?.closest('[data-zone]');if(!dest)return null;
 const cardEl=el.closest('[data-visit]'),before=cardEl&&['main','dedicated','late'].includes(dest.dataset.zone)?Number(cardEl.dataset.visit):null;
 return{dest,before,cardEl};
}
function mark(){unmark();const h=hitAt();if(h){h.dest.classList.add('drag-over');if(h.before!==null)h.cardEl.classList.add('drop-before');}}
function autoScroll(){
 if(dragId===null)return;
 const edge=80,top=edge-pointer.y,bottom=pointer.y-(innerHeight-edge),d=top>0?-top:bottom>0?bottom:0;
 if(d){window.scrollBy(0,Math.max(-14,Math.min(14,d/4)));mark();}
 scroller=requestAnimationFrame(autoScroll);
}
document.addEventListener('pointerdown',e=>{const t=e.target.closest('[data-visit]');if(!t||e.button!==0||candidate)return;candidate={id:Number(t.dataset.visit),t,p:e.pointerId,x:e.clientX,y:e.clientY};t.setPointerCapture?.(e.pointerId);});
document.addEventListener('pointermove',e=>{
 if(!candidate||e.pointerId!==candidate.p)return;pointer={x:e.clientX,y:e.clientY};
 if(dragId===null){
  if(Math.hypot(e.clientX-candidate.x,e.clientY-candidate.y)<7)return;
  dragId=candidate.id;candidate.t.classList.add('dragging');
  ghost=document.createElement('div');ghost.className='customer drag-ghost';ghost.textContent=first(dragId);ghost.style.width='120px';document.body.appendChild(ghost);
  scroller=requestAnimationFrame(autoScroll);
 }
 e.preventDefault();ghost.style.left=e.clientX+'px';ghost.style.top=e.clientY+'px';mark();
},{passive:false});
function endDrag(e,cancel){
 if(!candidate||e.pointerId!==candidate.p)return;
 const id=dragId,h=id!==null&&!cancel?hitAt():null;
 candidate.t.classList.remove('dragging');candidate=null;dragId=null;cancelAnimationFrame(scroller);ghost?.remove();ghost=null;unmark();
 if(id===null)return;ignoreUntil=now()+450;
 if(h&&move(id,{zone:h.dest.dataset.zone,chairId:Number(h.dest.dataset.chair)||undefined},h.before))commit(first(id)+' moved.');
}
document.addEventListener('pointerup',e=>endDrag(e,false));document.addEventListener('pointercancel',e=>endDrag(e,true));

/* ---------- grace period clock ---------- */
setInterval(()=>{
 if(dragId!==null)return;
 for(const c of data.chairs){
  if(!c.latePending)continue;
  if(c.blockedUntil<=now()&&!(activeChair===c.id&&$('extendDialog').open)){const id=dropLate(c);commit(first(id)+' did not arrive in time and moved to late customers.');}
  else{const el=document.querySelector('[data-hold="'+c.id+'"]');if(el)el.textContent=clock(c.blockedUntil-now());}
 }
},250);
render();route();
