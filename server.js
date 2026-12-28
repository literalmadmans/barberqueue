const http=require('http'),fs=require('fs'),path=require('path'),crypto=require('crypto');
const PIN=process.env.STAFF_PIN,FILE='data.json',SERVICES=['Haircut','Shave','Haircut and shave','Hair coloring','Other'];
let db={version:1,data:{nextId:1,day:{id:1,started:Date.now()},customers:{},visits:{},staff:{},shifts:[],main:[],late:[],
 chairs:[1,2,3].map(id=>({id,staffId:null,onBreak:false,serving:null,next:null,queue:[],latePending:false,blockedUntil:0}))}};
try{db=JSON.parse(fs.readFileSync(FILE))}catch{}
const today=d=>Object.values(d.visits).filter(v=>v.day===d.day.id);
function save(){let n=Math.max(0,...today(db.data).map(v=>v.no||0));for(const v of today(db.data))v.no??=++n;db.version++;fs.writeFileSync(FILE,JSON.stringify(db))}
const phoneKey=p=>p.replace(/\D/g,'').replace(/^63(?=\d{10}$)/,'0');
const hits={};
http.createServer((req,res)=>{
 const send=(code,obj)=>{res.writeHead(code,{'content-type':'application/json','cache-control':'no-store'});res.end(JSON.stringify(obj))};
 let body='';req.on('data',c=>{body+=c;if(body.length>3e6)req.destroy()});
 req.on('end',()=>{try{
  const url=req.url.split('?')[0],d=db.data;
  if(url==='/api/state'){
   if(!PIN||req.headers['x-pin']!==PIN)return send(401,{});
   if(req.method==='GET')return send(200,db);
   const b=JSON.parse(body);if(b.version!==db.version)return send(409,{});
   db.data=b.data;save();return send(200,{version:db.version});
  }
  if(url==='/api/shop')return send(200,{waiting:d.main.length,barbers:d.chairs.filter(c=>c.staffId).map(c=>({id:c.staffId,name:d.staff[c.staffId].name}))});
  if(url==='/api/join'&&req.method==='POST'){
   const ip=String(req.headers['x-forwarded-for']||req.socket.remoteAddress).split(',').pop(),t=Date.now();
   hits[ip]=(hits[ip]||[]).filter(x=>t-x<6e5);if(hits[ip].push(t)>10||d.main.length>=50)return send(429,{error:'The online queue is busy. Please call the shop.'});
   const b=JSON.parse(body),name=String(b.name||'').trim().slice(0,70),phone=String(b.phone||'').trim();
   if(!name||!/^[\d+\s-]{7,30}$/.test(phone)||!SERVICES.includes(b.service))return send(400,{error:'Enter your name, phone number and service.'});
   let c=Object.values(d.customers).find(c=>phoneKey(c.phone)===phoneKey(phone));
   const active=[...d.main,...d.late,...d.chairs.flatMap(x=>[x.serving,x.next,...x.queue])];
   if(c&&active.some(i=>d.visits[i]?.customerId===c.id))return send(409,{error:'This number is already in the queue.'});
   if(!c){const id=d.nextId++;c=d.customers[id]={id,name,phone,notes:'',preferred:null,created:t}}
   const id=d.nextId++,preferred=d.chairs.some(x=>x.staffId&&x.staffId===b.preferred)?b.preferred:null,token=crypto.randomUUID();
   d.visits[id]={id,customerId:c.id,day:d.day.id,service:b.service,preferred,deposit:false,added:t,started:null,finished:null,barberId:null,status:'active',online:true,token};
   d.main.push(id);save();return send(200,{token});
  }
  if(url.startsWith('/api/ticket/')){
   const v=Object.values(d.visits).find(v=>v.token===url.slice(12));if(!v)return send(404,{});
   let status='Waiting',ahead=d.main.indexOf(v.id);
   for(const c of d.chairs){if(c.serving===v.id)status='It’s your turn';if(c.next===v.id)status='You’re next';const i=c.queue.indexOf(v.id);if(i>=0)ahead=i+1}
   if(d.late.includes(v.id))status='Marked late. Please see the counter.';
   if(v.status!=='active')status=v.status==='done'?'Finished. Thank you!':'No longer in the queue';
   return send(200,{no:v.no,status,ahead:status==='Waiting'?ahead:null});
  }
  const name=url==='/'?'index.html':url==='/staff'?'staff.html':path.basename(url);
  fs.readFile(path.join(__dirname,'public',name),(e,f)=>{if(e)return send(404,{});res.writeHead(200,{'content-type':{'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css'}[path.extname(name)]||'text/plain'});res.end(f)});
 }catch{send(400,{error:'Something went wrong.'})}});
}).listen(process.env.PORT||3000);
