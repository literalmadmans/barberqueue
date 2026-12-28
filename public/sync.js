let ver=0,busy=false,dirty=false,pin=sessionStorage.pin||(location.hash==='#privacy'?'':prompt('Staff PIN')||'');
const api=(method,body)=>fetch('/api/state',{method,body,headers:{'x-pin':pin,'content-type':'application/json'}});
const bar=document.createElement('div');document.querySelector('[data-view=queue]').prepend(bar);
const fin=document.querySelector('[data-view=finance]');
async function pull(){
 if(busy||dirty||dragId!==null||document.querySelector('dialog[open]'))return;
 try{const r=await api('GET');
  if(r.status===401){sessionStorage.removeItem('pin');bar.textContent='Wrong or missing staff PIN. Reload to try again.';return clearInterval(timer)}
  sessionStorage.pin=pin;const j=await r.json();
  if(j.version!==ver){ver=j.version;data=j.data;last=JSON.stringify(data);undoStack=[];render();extras()}
 }catch{toast('Offline. Changes are not being shared.')}
}
store=async()=>{
 dirty=true;if(busy)return;busy=true;
 try{while(dirty){dirty=false;const r=await api('PUT',JSON.stringify({version:ver,data:JSON.parse(last)}));
  if(r.ok)ver=(await r.json()).version;else{ver=0;toast('The queue changed elsewhere. Please redo that step.')}}}
 catch{ver=0;toast('Not saved. Check the connection.')}
 busy=false;await pull();extras();
};
function extras(){
 const close=[...data.chairs.map(c=>c.next),...data.main.slice(0,2)];
 bar.innerHTML=activeIds().filter(i=>visit(i).online&&!visit(i).arrived).map(i=>{const p=profile(i),due=close.includes(i)&&!visit(i).called;
  return '<p class="notice">'+(due?'<strong>Call now:</strong> ':'Not arrived: ')+esc(p.name)+' <a href="tel:'+esc(p.phone)+'">'+esc(p.phone)+'</a> <button class="button secondary" data-mark="called" data-id="'+i+'">'+(visit(i).called?'Called ✓':'Mark called')+'</button> <button class="button primary" data-mark="arrived" data-id="'+i+'">Arrived</button></p>'}).join('');
 if(fin.contains(document.activeElement))return;
 data.prices??={};data.share??=50;
 const done=today().filter(v=>v.status==='done');
 const rows=Object.values(data.staff).map(s=>{const mine=done.filter(v=>v.barberId===s.id),total=mine.reduce((n,v)=>n+(data.prices[v.service]||0),0),cut=total*data.share/100;
  return mine.length?'<tr><td>'+esc(s.name)+'</td><td>'+mine.length+'</td><td>₱'+total.toFixed(2)+'</td><td>₱'+cut.toFixed(2)+'</td><td>₱'+(total-cut).toFixed(2)+'</td></tr>':''}).join('');
 fin.innerHTML='<div class="headline"><div><h1>Finance</h1><p>Today’s shares, from the prices below.</p></div></div><div class="panel"><div class="panel-head">'+SERVICES.map(s=>'<label>'+s+' ₱<input type="number" min="0" data-price="'+s+'" value="'+(data.prices[s]||0)+'"></label>').join('')+'<label>Barber share %<input type="number" min="0" max="100" data-price="share" value="'+data.share+'"></label></div><table><thead><tr><th>Barber</th><th>Served</th><th>Total</th><th>Barber gets</th><th>Shop gets</th></tr></thead><tbody>'+rows+'</tbody></table></div>';
}
bar.onclick=e=>{const b=e.target.closest('[data-mark]');if(!b)return;visit(b.dataset.id)[b.dataset.mark]=true;commit('Updated.');extras()};
fin.onchange=e=>{const k=e.target.dataset.price,n=Math.max(0,Number(e.target.value)||0);if(k==='share')data.share=Math.min(100,n);else data.prices[k]=n;e.target.blur();commit('Saved.');extras()};
const timer=setInterval(pull,4000);pull();
