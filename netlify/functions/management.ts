import {createHash, createPublicKey, randomBytes, randomUUID, scryptSync, timingSafeEqual, verify} from 'node:crypto';
import {brazilNow,cuts, isOpenDate, isValidSlot, legacyTimeInSlot, storedSlots, vipMonthlyCents, vipMonthlyUses} from '../../lib/catalog';

export const reply = (data: unknown, status = 200, headers: Record<string,string> = {}) =>
  Response.json(data, {status, headers: {'Cache-Control': 'no-store', ...headers}});

export const digest = (value: string) => createHash('sha256').update(value).digest('hex');
const token = () => randomBytes(32).toString('hex');
const key = 'management/v1';
const provisioningKey=createPublicKey({key:Buffer.from('MCowBQYDK2VwAyEALPXaaKktPiKy/ol3ZMcyXeIW2X01rTHM2waLedGzprU=','base64'),format:'der',type:'spki'});
const adminEmail = 'jazebrasil22@gmail.com';
type Service = {id:string; name:string; short:string; description:string; cents:number; image:string; active:boolean; archived?:boolean};
type Plan = {id:string; name:string; description:string; cents:number; active:boolean; services:string[]; monthlyOffer?:boolean; archived?:boolean};
type Membership = {id:string; plan:Plan; starts:string; ends:string; active:boolean};
type Client = {phone:string; name:string; memberships:Membership[]};
type VipRequest = {id:string;name:string;phone:string;plan:Plan;created:number;status:'pending'|'approved'};
type WaitEntry={id:string;date:string;name:string;phone:string;priority:boolean;created:number};
type State = {services:Service[]; plans:Plan[]; clients:Client[]; blocked:string[]; requests?:VipRequest[]; waitlist?:WaitEntry[]; password?:string; bootstrapHash?:string};
type Store = {
  get(key:string, options:{type:'json'}):Promise<any>;
  getWithMetadata(key:string, options:{type:'json'}):Promise<{data:any; etag:string}|null>;
  setJSON(key:string, value:unknown, options?:{onlyIfNew?:boolean; onlyIfMatch?:string}):Promise<{modified:boolean}>;
};
class RequestError extends Error {
  constructor(message:string, readonly status = 400) {super(message);}
}
const requireInput = (condition:unknown, message = 'Confira os campos informados.', status = 400) => {
  if (!condition) throw new RequestError(message, status);
};
const initial = ():State => ({
  services: cuts.map(s=>({...s, image:'/assets/'+s.image, description:'', cents:s.price*100, active:true})),
  plans:[{id:'cortes-mensais', name:'Cortes mensais', description:'Cortes ilimitados nos serviços incluídos', cents:7790, active:true, services:['catalogo11']}],
  clients:[], blocked:[]
});
export async function readState(store:Store) {
  const record = await store.getWithMetadata(key,{type:'json'});
  return {state:(record?.data ?? initial()) as State, etag:record?.etag};
}
export async function agendaWrite(store:Store,action:()=>Promise<Response>){
  // Back both booking creation and date blocking with the same distributed lock.
  const key='locks/agenda', owner=randomUUID();
  for(let attempt=0;attempt<12;attempt++){
    const current=await store.getWithMetadata(key,{type:'json'});
    if(!current || current.data.until<=Date.now()){
      const lock=await store.setJSON(key,{owner,until:Date.now()+120000},current?{onlyIfMatch:current.etag}:{onlyIfNew:true});
      if(lock.modified){
        try{return await action();}
        finally{
          const active=await store.getWithMetadata(key,{type:'json'}).catch(()=>null);
          if(active?.data.owner===owner)await store.setJSON(key,{until:0},{onlyIfMatch:active.etag}).catch(()=>{});
        }
      }
    }
    await new Promise(resolve=>setTimeout(resolve,30+Math.random()*35));
  }
  return reply({error:'A agenda está sendo atualizada. Tente novamente.'},503);
}
async function save(store:Store, state:State, etag?:string) {
  const result = await store.setJSON(key,state,etag ? {onlyIfMatch:etag} : {onlyIfNew:true});
  requireInput(result.modified,'Houve outra alteração. Recarregue o painel e tente novamente.',409);
}
const text = (value:unknown, max:number, min=0) => {
  const valueText = typeof value === 'string' ? value.trim() : '';
  requireInput(valueText.length >= min && valueText.length <= max && !/[\r\n\x00]/.test(valueText));
  return valueText;
};
export function normalizePhone(value:unknown) {
  const digits = typeof value === 'string' ? value.replace(/\D/g,'') : '';
  const local = digits.length >= 12 && digits.startsWith('55') ? digits.slice(2) : digits;
  return /^[1-9]\d{9,10}$/.test(local) ? local : '';
}
const calendarDate = (value:unknown) => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value+'T12:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0,10) === value;
};
const cents = (value:unknown) => {
  requireInput(Number.isSafeInteger(value) && Number(value) >= 0 && Number(value) <= 100000000);
  return Number(value);
};
const cookie = (request:Request, name:string) =>
  request.headers.get('cookie')?.match(new RegExp('(?:^|;\\s*)'+name+'=([a-f0-9]{64})(?:;|$)'))?.[1];
const setCookie = (request:Request, name:string, value:string, seconds:number) => ({
  'Set-Cookie': name+'='+value+'; Path=/api; HttpOnly; SameSite=Strict; Max-Age='+seconds+
    (new URL(request.url).protocol === 'https:' || request.headers.get('x-forwarded-proto') === 'https' ? '; Secure' : '')
});
function passwordHash(value:string) {
  const salt = token();
  return salt+':'+scryptSync(value,salt,64).toString('hex');
}
function matchesPassword(value:string, stored:string) {
  const [salt,hash] = stored.split(':');
  if (!salt || !/^[a-f0-9]{128}$/.test(hash ?? '')) return false;
  return timingSafeEqual(scryptSync(value,salt,64), Buffer.from(hash,'hex'));
}
async function session(store:Store, request:Request, name:string) {
  const value = cookie(request,name);
  const entry = value && await store.get('sessions/'+name+'/'+digest(value),{type:'json'});
  return entry && entry.until > Date.now() ? entry : null;
}
async function loginSession(store:Store, request:Request, name:string, data:object, seconds:number) {
  const value = token();
  await store.setJSON('sessions/'+name+'/'+digest(value),{...data,until:Date.now()+seconds*1000});
  return setCookie(request,name,value,seconds);
}
async function throttle(store:Store, request:Request, action:string, max:number, subject='') {
  // Netlify supplies the client IP header. Phone and account limits also apply across IPs.
  const ip = request.headers.get('x-nf-client-connection-ip') || 'local';
  for (const identity of [ip,...(subject ? [subject] : [])]) {
    const id = 'limits/'+digest(action+':'+identity);
    let updated = false;
    for (let retry=0; retry<4 && !updated; retry++) {
      const old = await store.getWithMetadata(id,{type:'json'});
      const expired = !old || old.data.until <= Date.now();
      const count = expired ? 0 : old.data.count;
      requireInput(count < max,'Muitas tentativas. Aguarde alguns minutos.',429);
      updated = (await store.setJSON(id,{count:count+1,until:expired ? Date.now()+600000 : old!.data.until},
        old ? {onlyIfMatch:old.etag} : {onlyIfNew:true})).modified;
    }
    requireInput(updated,'Tente novamente em alguns segundos.',429);
  }
}
function vipCodeKey(phone:string){return 'vip-codes/'+digest(phone);}
async function consumeVipCode(store:Store,phone:string,code:string){
  const key=vipCodeKey(phone);
  const record=await store.getWithMetadata(key,{type:'json'});
  if(!record || record.data.until<=Date.now() || record.data.hash!==digest(phone+':'+code))return false;
  return (await store.setJSON(key,{until:0},{onlyIfMatch:record.etag})).modified;
}
type Redemption = {membership:string;service:string};
type BookingPointer = {key:string;id:string};
const bookingKey=(id:string)=>'reservation/'+id;

async function bookingLocation(store:Store,pointer:BookingPointer){
  const canonical=bookingKey(pointer.id);
  const record=await store.getWithMetadata(canonical,{type:'json'});
  return record ? {key:canonical,record} :
    {key:pointer.key,record:await store.getWithMetadata(pointer.key,{type:'json'})};
}

export async function cancelBooking(store:Store,pointer:BookingPointer){
  return agendaWrite(store,async()=>{
    const {key,record}=await bookingLocation(store,pointer);
    if(!record || record.data.id!==pointer.id || record.data.cancelled || record.data.completedAt)
      return reply({cancelled:false});
    const saved=await store.setJSON(key,{...record.data,cancelled:true},{onlyIfMatch:record.etag});
    return reply({cancelled:saved.modified});
  });
}

export async function resolveSlot(store:Store, key:string, row:any){
  if(!row)return null;
  const canonical=await store.get(bookingKey(row.bookingId??row.id),{type:'json'});
  const current=canonical??(row.bookingId?null:row);
  return current && !current.cancelled && key==='slots/'+current.date+'/'+current.time ? current : null;
}

export async function legacyBookingInSlot(store:Store,date:string,time:string){
  const key='slots/'+date+'/'+legacyTimeInSlot(time);
  return resolveSlot(store,key,await store.get(key,{type:'json'}));
}

const usageKey=(entry:Redemption)=>'vip-usage/'+entry.membership+'/'+entry.service;
async function activeUsage(store:Store,entry:Redemption):Promise<BookingPointer[]>{
  const pointers:BookingPointer[]=await store.get(usageKey(entry),{type:'json'})??[];
  const rows=await Promise.all(pointers.map(async pointer=>(await bookingLocation(store,pointer)).record?.data));
  return pointers.filter((pointer,index)=>rows[index]?.id===pointer.id&&!rows[index].cancelled);
}
export async function trackUsage(store:Store,entries:Redemption[],pointer:BookingPointer){
  for(const entry of entries){
    const active=await activeUsage(store,entry);
    await store.setJSON(usageKey(entry),[...active,pointer]);
  }
}
export async function bookingQuote(store:Store, request:Request, state:State, body:any) {
  const ids = body.serviceIds ?? [body.serviceId];
  requireInput(Array.isArray(ids) && ids.length > 0 && ids.length <= 100 && new Set(ids).size === ids.length, 'Selecione pelo menos um serviço.');
  const items = state.services.filter(s=>s.active && ids.includes(s.id));
  requireInput(items.length===ids.length,'Seu carrinho tem um serviço indisponível. Atualize a página e revise a seleção.',422);
  requireInput(isValidSlot(body.date,body.time),'Confira a data e o horário selecionados.');
  requireInput(!state.blocked.includes(body.date),'Essa data foi bloqueada. Escolha outro dia.',409);
  const phone = normalizePhone(body.phone);
  const verified = await session(store,request,'jaze_vip');
  const client = phone && verified?.phone===phone ? state.clients.find(c=>c.phone===phone) : undefined;
  const eligible = client?.memberships.filter(m=>m.active && m.starts<=body.date && body.date<=m.ends) ?? [];
  const redemptions:Redemption[]=[];
  let total=0;
  const exhausted:string[]=[];
  for(const item of items){
    const candidates=eligible.filter(m=>m.plan.services.includes(item.id));
    if(candidates.some(m=>!m.plan.monthlyOffer))continue;
    let covered=false;
    for(const membership of candidates.sort((a,b)=>a.ends.localeCompare(b.ends))){
      const entry={membership:membership.id,service:item.id};
      if((await activeUsage(store,entry)).length>=vipMonthlyUses)continue;
      redemptions.push(entry);covered=true;break;
    }
    if(!covered){
      total+=item.cents;
      if(candidates.length)exhausted.push(item.name);
    }
  }
  return {id:items.map(s=>s.id).join(','), name:items.map(s=>s.name).join(' + '),
    price:total/100, clientName:eligible.length ? client?.name : undefined, vip:eligible.length>0, redemptions, exhausted};
}
async function imageUpload(store:Store, value:unknown) {
  const parsed = typeof value==='string' && /^data:image\/(jpeg|png|webp);base64,([a-zA-Z0-9+/=]+)$/.exec(value);
  if (!parsed) throw new RequestError('Envie uma foto JPG, PNG ou WebP.');
  const [,format,base64]=parsed;
  const file=Buffer.from(base64,'base64');
  const valid = format==='jpeg' ? file.subarray(0,3).equals(Buffer.from([255,216,255])) :
    format==='png' ? file.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])) :
      file.toString('ascii',0,4)==='RIFF' && file.toString('ascii',8,12)==='WEBP';
  requireInput(valid && file.length<=1500000,'A foto deve ser um JPG, PNG ou WebP de até 1,5 MB.');
  const id=digest(base64);
  await store.setJSON('photos/'+id,{format,base64},{onlyIfNew:true});
  return '/api/photo/'+id;
}
function replace<T extends {id:string}>(list:T[], value:T) {
  const index=list.findIndex(row=>row.id===value.id);
  if (index<0) list.push(value);
  else list[index]=value;
}
export async function existingBookings(store:Store, date:string) {
  const rows=await Promise.all(storedSlots.map(async time=>{
    const key='slots/'+date+'/'+time;
    return resolveSlot(store,key,await store.get(key,{type:'json'}));
  }));
  return rows.filter(Boolean);
}
const bookingSummary=(row:any)=>({
  id:row.id,date:row.date,time:row.time,name:row.name,service:row.service,
  completed:!!row.completedAt,
});

async function updateBooking(store:Store,state:State,route:string,body:any){
  requireInput(calendarDate(body.date) && storedSlots.includes(body.time) && typeof body.id==='string');
  const source='slots/'+body.date+'/'+body.time;
  const slot=await store.getWithMetadata(source,{type:'json'});
  const current=await resolveSlot(store,source,slot?.data);
  requireInput(current?.id===body.id,'O agendamento mudou. Atualize a lista.',409);
  requireInput(!current.completedAt,'Este atendimento já foi encerrado.',409);
  let location=await bookingLocation(store,{key:source,id:current.id});
  if(route==='admin/booking-complete'){
    const result=await store.setJSON(location.key,{...current,completedAt:Date.now()},{onlyIfMatch:location.record!.etag});
    requireInput(result.modified,'O agendamento mudou. Atualize a lista.',409);
    return reply({ok:true});
  }

  const date=body.newDate,time=body.newTime;
  requireInput(isValidSlot(date,time),'Escolha uma data e um horário futuros.');
  requireInput(!state.blocked.includes(date),'Essa data está bloqueada.',409);
  const destination='slots/'+date+'/'+time;
  if(destination===source)return reply({ok:true});
  const target=await store.getWithMetadata(destination,{type:'json'});
  const legacy=await legacyBookingInSlot(store,date,time);
  requireInput(!await resolveSlot(store,destination,target?.data) && (!legacy || legacy.id===current.id),
    'Esse horário já está reservado.',409);
  if(current.vip && date!==current.date){
    const relevant=state.clients.find(client=>client.phone===current.phone)?.memberships.filter(membership=>
      membership.starts<=current.date && current.date<=membership.ends &&
      membership.plan.services.some(service=>String(current.serviceId??'').split(',').includes(service)))??[];
    requireInput(relevant.length && relevant.every(membership=>membership.starts<=date && date<=membership.ends),
      'Para manter as condições VIP, escolha uma data dentro da vigência dos planos aplicados.',409);
  }

  // Slot references resolve against the canonical record's current date and time.
  // The destination becomes occupied and the source is freed by the same write.
  const canonical=bookingKey(current.id);
  if(location.key!==canonical){
    await store.setJSON(canonical,current,{onlyIfNew:true});
    location=await bookingLocation(store,{key:source,id:current.id});
  }
  if(!slot?.data.bookingId){
    const linked=await store.setJSON(source,{bookingId:current.id},{onlyIfMatch:slot!.etag});
    requireInput(linked.modified,'O agendamento mudou. Atualize a lista.',409);
  }
  const reserved=await store.setJSON(destination,{bookingId:current.id},target?{onlyIfMatch:target.etag}:{onlyIfNew:true});
  requireInput(reserved.modified,'Esse horário já está reservado.',409);
  const moved=await store.setJSON(canonical,{...current,date,time},{onlyIfMatch:location.record!.etag});
  requireInput(moved.modified,'O agendamento mudou. Atualize a lista.',409);
  return reply({ok:true});
}

export async function management(request:Request,store:Store, route:string,locked=false):Promise<Response> {
  if (route.startsWith('photo/') && request.method==='GET') {
    const id=route.slice(6);
    const photo=/^[a-f0-9]{64}$/.test(id) && await store.get('photos/'+id,{type:'json'});
    return photo ? new Response(new Uint8Array(Buffer.from(photo.base64,'base64')),{
      headers:{'Content-Type':'image/'+photo.format,'Cache-Control':'public, max-age=31536000, immutable','X-Content-Type-Options':'nosniff'}
    }) : reply({error:'Foto não encontrada.'},404);
  }
  const {state,etag}=await readState(store);
  if (route==='catalog' && request.method==='GET') {
    const services=state.services.filter(s=>s.active);
    const plans=state.plans.filter(plan=>plan.active&&plan.services.length&&plan.services.every(id=>services.some(s=>s.id===id)));
    return reply({services,plans,blocked:state.blocked.filter(isOpenDate),verification:true});
  }
  const admin = await session(store,request,'jaze_admin');
  const authorized = admin && admin.password === digest(state.password ?? '');
  if (route==='admin/state' && request.method==='GET') {
    if (!authorized) return reply({error:'Entre para acessar o painel.'},401);
    if (admin.bootstrap) return reply({changePassword:true});
    const {password,bootstrapHash,...data}=state;
    return reply({...data,waitlist:[...(data.waitlist??[])].sort((a,b)=>b.priority===a.priority?a.created-b.created:b.priority?1:-1)});
  }
  if(route==='admin/bookings' && request.method==='GET'){
    requireInput(authorized,'Entre para acessar o painel.',401);
    requireInput(!admin.bootstrap,'Troque a senha inicial para acessar o painel.',403);
    const date=new URL(request.url).searchParams.get('date');
    requireInput(calendarDate(date),'Escolha uma data válida.');
    return reply({bookings:(await existingBookings(store,date!)).map(bookingSummary)});
  }
  if (request.method!=='POST') return reply({error:'Rota não encontrada.'},404);
  const size = route==='admin/service' ? 2050000 : 12000;
  requireInput(Number(request.headers.get('content-length')||0)<=size,'Envio grande demais.',413);
  if(['admin/agenda','admin/booking-move','admin/booking-complete'].includes(route) && !locked){
    requireInput(authorized && !admin.bootstrap,'Entre para acessar o painel.',401);
    return agendaWrite(store,()=>management(request,store,route,true));
  }
  const raw=await request.text();
  requireInput(raw.length<=size,'Envio grande demais.',413);
  let body:any;
  try {body=JSON.parse(raw);} catch {throw new RequestError('Confira os dados enviados.');}
  requireInput(body && typeof body==='object' && !Array.isArray(body));
  switch (route) {
    case 'quote': {
      const {redemptions,...quote}=await bookingQuote(store,request,state,body);
      return reply(quote);
    }
    case 'waitlist': {
      const name=text(body.name,80,2);
      const phone=normalizePhone(body.phone);
      requireInput(phone && isOpenDate(body.date),'Informe seu telefone com DDD e escolha uma data válida.');
      requireInput(!state.blocked.includes(body.date),'Esta data está bloqueada.',409);
      const verified=await session(store,request,'jaze_vip');
      const priority=verified?.phone===phone && !!state.clients.find(c=>c.phone===phone);
      const list=state.waitlist??=[];
      const existing=list.find(entry=>entry.phone===phone&&entry.date===body.date);
      if(existing){
        if(priority&&!existing.priority){
          existing.priority=true;
          existing.name=state.clients.find(c=>c.phone===phone)?.name??name;
          await save(store,state,etag);
        }
      }else{
        await throttle(store,request,route,10,phone);
        list.push({id:randomUUID(),date:body.date,name:priority?state.clients.find(c=>c.phone===phone)!.name:name,
          phone,priority,created:Date.now()});
        await save(store,state,etag);
      }
      return reply({joined:true,priority:!!priority});
    }
    case 'vip/apply': {
      const name=text(body.name,80,3);
      requireInput(name.split(/\s+/).length>=2,'Informe seu nome completo.');
      const phone=normalizePhone(body.phone);
      requireInput(phone,'Informe o WhatsApp com DDD.');
      const preset=typeof body.planId==='string'&&state.plans.find(p=>p.id===body.planId&&p.active);
      if(body.planId)requireInput(preset,'Este plano saiu do catálogo. Atualize a página.',409);
      const ids=preset ? preset.services : body.services;
      requireInput(Array.isArray(ids) && ids.length>0 && ids.length<=100,'Escolha os serviços do plano.');
      const items=state.services.filter(s=>s.active&&ids.includes(s.id));
      requireInput(items.length===new Set(ids).size,'Um serviço saiu do catálogo. Atualize a página.',409);
      const price=preset ? preset.cents : vipMonthlyCents(items.map(s=>s.cents));
      requireInput(price===body.expectedCents,'O valor mudou. Atualize a página para conferir o novo total.',409);
      const plan:Plan=preset || {id:'custom-'+randomUUID(),name:'Seja VIP',description:'Até quatro usos de cada serviço no mês',cents:price,
        active:true,services:items.map(s=>s.id),monthlyOffer:true};
      const requests=state.requests??=[];
      let entry=requests.find(r=>r.phone===phone&&r.status==='pending'&&r.plan.cents===price&&
        r.plan.services.join(',')===plan.services.join(',')&&
        (preset?r.plan.id===preset.id:!state.plans.some(p=>p.id===r.plan.id)));
      if(!entry){
        await throttle(store,request,route,8,phone);
        entry={id:randomUUID(),name,phone,plan,created:Date.now(),status:'pending'};
        requests.push(entry);
        if(!state.clients.some(c=>c.phone===phone))state.clients.push({name,phone,memberships:[]});
        await save(store,state,etag);
      }else if(entry.name!==name){
        entry={...entry,name};
        await throttle(store,request,route,8,phone);
        requests[requests.findIndex(r=>r.id===entry!.id)]=entry;
        await save(store,state,etag);
      }
      return reply({name,phone,cents:price,services:items.map(s=>s.name),id:entry.id,planName:plan.name,monthlyOffer:!!plan.monthlyOffer},201);
    }
    case 'vip/check': {
      const phone=normalizePhone(body.phone);
      const code=text(body.code,12,12).toUpperCase();
      requireInput(phone && /^[A-F0-9]{12}$/.test(code),'Confira o telefone e o código recebido.');
      await throttle(store,request,route,8,phone);
      requireInput(await consumeVipCode(store,phone,code),'Código inválido ou expirado. Peça um novo código à Jaze.');
      const registered=state.clients.find(client=>client.phone===phone);
      const entries=state.waitlist?.filter(entry=>entry.phone===phone&&!entry.priority)??[];
      if(registered&&entries.length){
        for(const entry of entries){entry.priority=true;entry.name=registered.name;}
        // A simultaneous panel edit must not prevent login; the customer can rejoin to upgrade the entry.
        await save(store,state,etag).catch(error=>{if(!(error instanceof RequestError&&error.status===409))throw error;});
      }
      return reply({verified:true},200,await loginSession(store,request,'jaze_vip',{phone},30*86400));
    }
    case 'admin/provision': {
      requireInput(!state.password && !state.bootstrapHash && !process.env.JAZE_ADMIN_BOOTSTRAP_HASH,
        'O primeiro acesso já está configurado.',409);
      const hash=text(body.hash,193,193);
      const signature=text(body.signature,128,128);
      const expires=body.expires;
      requireInput(/^[a-f0-9]{64}:[a-f0-9]{128}$/.test(hash) && /^[a-f0-9]{128}$/.test(signature) &&
        Number.isSafeInteger(expires) && expires>Date.now() && expires<=Date.now()+600000,
        'Solicitação inválida.',403);
      const payload=Buffer.from('jaze-admin-bootstrap/v1:'+expires+':'+hash);
      requireInput(verify(null,payload,provisioningKey,Buffer.from(signature,'hex')),'Solicitação inválida.',403);
      state.bootstrapHash=hash;
      await save(store,state,etag);
      return reply({configured:true},201);
    }
    case 'admin/login': {
      const email=text(body.email,254).toLowerCase();
      const password=text(body.password,128,1);
      await throttle(store,request,'login',10);
      const bootstrap = !state.password && (state.bootstrapHash ?? process.env.JAZE_ADMIN_BOOTSTRAP_HASH);
      requireInput(state.password || bootstrap,'O primeiro acesso ainda precisa ser configurado.',503);
      const valid = matchesPassword(password,state.password ?? String(bootstrap));
      requireInput(email===adminEmail && valid,'E-mail ou senha incorretos.',401);
      return reply({changePassword:!!bootstrap},200,await loginSession(store,request,'jaze_admin',
        {password:digest(state.password ?? ''),bootstrap:!!bootstrap},bootstrap?600:28800));
    }
    case 'admin/logout': {
      const value=cookie(request,'jaze_admin');
      if (value) await store.setJSON('sessions/jaze_admin/'+digest(value),{until:0});
      return reply({ok:true},200,setCookie(request,'jaze_admin','',0));
    }
  }
  requireInput(authorized,'Entre para acessar o painel.',401);
  if (route==='admin/password') {
    const password=text(body.password,128,12);
    requireInput(admin.bootstrap,'A senha inicial já foi alterada.',409);
    requireInput(!matchesPassword(password,state.bootstrapHash ?? process.env.JAZE_ADMIN_BOOTSTRAP_HASH ?? ''),'Escolha uma senha diferente da inicial.');
    state.password=passwordHash(password);
    delete state.bootstrapHash;
    await save(store,state,etag);
    return reply({ok:true},200,await loginSession(store,request,'jaze_admin',{password:digest(state.password)},28800));
  }
  requireInput(!admin.bootstrap,'Troque a senha inicial para acessar o painel.',403);
  switch(route) {
    case 'admin/booking-move':
    case 'admin/booking-complete':
      return updateBooking(store,state,route,body);
    case 'admin/waitlist-remove': {
      state.waitlist=state.waitlist?.filter(entry=>entry.id!==body.id);
      break;
    }
    case 'admin/vip-approve': {
      const entry=state.requests?.find(r=>r.id===body.id&&r.status==='pending');
      if(!entry)throw new RequestError('Solicitação pendente não encontrada.',404);
      const starts=brazilNow().date;
      const end=new Date(starts+'T12:00:00Z');
      end.setUTCDate(end.getUTCDate()+29);
      const ends=end.toISOString().slice(0,10);
      let client=state.clients.find(c=>c.phone===entry.phone);
      if(!client){
        client={name:entry.name,phone:entry.phone,memberships:[]};
        state.clients.push(client);
      }
      requireInput(!client.memberships.some(m=>m.active&&m.plan.monthlyOffer&&m.starts<=ends&&m.ends>=starts),
        'Este cliente já possui uma assinatura Seja VIP nesse período.');
      client.memberships.push({id:randomUUID(),plan:entry.plan,starts,ends,active:true});
      entry.status='approved';
      break;
    }
    case 'admin/vip-code': {
      const phone=normalizePhone(body.phone);
      const client=state.clients.find(item=>item.phone===phone);
      if(!client)throw new RequestError('Cliente não encontrado.',404);
      const code=randomBytes(6).toString('hex').toUpperCase();
      await store.setJSON(vipCodeKey(phone),{hash:digest(phone+':'+code),until:Date.now()+15*60*1000});
      return reply({code});
    }
    case 'admin/service-delete': {
      const service=state.services.find(s=>s.id===body.id && !s.archived);
      if(!service)throw new RequestError('Serviço não encontrado.',404);
      service.archived=true;
      service.active=false;
      break;
    }
    case 'admin/service': {
      const old=state.services.find(s=>s.id===body.id&&!s.archived);
      requireInput(!body.id || old,'Serviço não encontrado.',404);
      const service:Service={id:old?.id ?? randomUUID(),name:text(body.name,100,2),
        short:text(body.short,30,1),description:text(body.description,280),cents:cents(body.cents),
        image:old?.image ?? '',active:body.active===true};
      if (body.photo) service.image=await imageUpload(store,body.photo);
      requireInput(service.image,'Escolha uma foto para o catálogo.');
      replace(state.services,service);
      break;
    }
    case 'admin/agenda': {
      const dates=body.dates;
      requireInput(Array.isArray(dates) && dates.length>0 && dates.length<=31 && dates.every(calendarDate));
      if (body.block===true) {
        requireInput(dates.every(isOpenDate),'Escolha datas a partir de hoje.');
        const reservations=(await Promise.all([...new Set<string>(dates)].map(date=>existingBookings(store,date)))).flat().filter(row=>!row.completedAt).map(bookingSummary);
        const confirmed=new Set(Array.isArray(body.confirmedIds)?body.confirmedIds:[]);
        if (reservations.some(row=>!confirmed.has(row.id))) return reply({reservations},409);
        state.blocked=[...new Set([...state.blocked,...dates])].sort();
      } else state.blocked=state.blocked.filter(date=>!dates.includes(date));
      break;
    }
    case 'admin/plan-delete': {
      const plan=state.plans.find(p=>p.id===body.id&&!p.archived);
      if(!plan)throw new RequestError('Plano não encontrado.',404);
      plan.active=false;
      plan.archived=true;
      break;
    }
    case 'admin/plan': {
      const old=state.plans.find(p=>p.id===body.id&&!p.archived);
      requireInput(!body.id || old,'Plano não encontrado.',404);
      requireInput(Array.isArray(body.services) && body.services.length>0 &&
        body.services.every((id:string)=>state.services.some(s=>s.id===id)),'Selecione os serviços do plano.');
      const services=[...new Set<string>(body.services)];
      const monthlyOffer=body.monthlyOffer===true;
      if(monthlyOffer)requireInput(services.every(id=>state.services.some(s=>s.id===id&&s.active)),'O plano deve incluir serviços disponíveis.');
      const price=monthlyOffer?vipMonthlyCents(state.services.filter(s=>services.includes(s.id)).map(s=>s.cents)):cents(body.cents);
      replace(state.plans,{id:old?.id ?? randomUUID(),name:text(body.name,100,2),description:text(body.description,280),
        cents:price,active:body.active===true,services,monthlyOffer});
      break;
    }
    case 'admin/client': {
      const phone=normalizePhone(body.phone);
      requireInput(phone,'Informe um número com DDD.');
      const name=text(body.name,80,2);
      const old=state.clients.find(c=>c.phone===phone);
      if (old) old.name=name;
      else state.clients.push({phone,name,memberships:[]});
      break;
    }
    case 'admin/membership': {
      const client=state.clients.find(c=>c.phone===normalizePhone(body.phone));
      if (!client) throw new RequestError('Cliente não encontrado.',404);
      if (body.deactivate) {
        const membership=client.memberships.find(m=>m.id===body.deactivate);
        if (!membership) throw new RequestError('Assinatura não encontrada.',404);
        membership.active=false;
      } else {
        const plan=state.plans.find(p=>p.id===body.plan && p.active);
        if (!plan) throw new RequestError('Escolha um plano ativo.');
        requireInput(calendarDate(body.starts) && calendarDate(body.ends) && body.starts<=body.ends,'Confira o início e o vencimento.');
        if(plan.monthlyOffer){
          const interval=(Date.parse(body.ends)-Date.parse(body.starts))/86400000;
          requireInput(interval<31,'O plano Seja VIP deve ter vigência de até 31 dias.');
          requireInput(!client.memberships.some(m=>m.active&&m.plan.monthlyOffer&&m.starts<=body.ends&&m.ends>=body.starts),
            'Já existe uma assinatura Seja VIP nesse período. Escolha datas sem sobreposição.');
        }
        client.memberships.push({id:randomUUID(),plan,starts:body.starts,ends:body.ends,active:true});
      }
      break;
    }
    default:return reply({error:'Rota não encontrada.'},404);
  }
  await save(store,state,etag);
  return reply({ok:true});
}
export const failure = (error:unknown) => error instanceof RequestError ?
  reply({error:error.message},error.status) : reply({error:'Não foi possível acessar os dados. Tente novamente.'},503);
