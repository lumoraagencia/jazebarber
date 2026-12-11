import {getStore} from '@netlify/blobs';
import {isOpenDate,slots} from '../../lib/catalog';
import {agendaWrite,bookingQuote,digest,existingBookings,failure,management,normalizePhone,readState,reply,trackUsage} from './management';

export async function handle(request:Request,store:any){
  const url=new URL(request.url);
  const route=url.pathname.replace(/^\/(?:api|\.netlify\/functions\/api)\//,'');
  const origin=request.headers.get('origin');
  if(request.method==='POST' && origin && origin!==url.origin)return reply({error:'Origem não permitida.'},403);
  if(request.method==='GET' && route==='availability'){
    const date=url.searchParams.get('date')||'';
    if(!isOpenDate(date))return reply({error:'Escolha uma data a partir de hoje.'},400);
    const {state}=await readState(store);
    if(state.blocked.includes(date))return reply({occupied:slots,blocked:true});
    return reply({occupied:(await existingBookings(store,date)).map(row=>row.time)});
  }
  if(!['bookings','cancel'].includes(route))return management(request,store,route).catch(failure);
  if(request.method!=='POST')return reply({error:'Rota não encontrada.'},404);
  if(Number(request.headers.get('content-length')||0)>4096)return reply({error:'Dados inválidos.'},413);
  const input=await request.text();
  if(input.length>4096)return reply({error:'Dados inválidos.'},413);
  let body:any;
  try{body=JSON.parse(input);}catch{return reply({error:'Dados inválidos.'},400);}
  if(!body||typeof body!=='object')return reply({error:'Dados inválidos.'},400);
  if(route==='bookings')return agendaWrite(store,async()=>{
    const {state}=await readState(store);
    let service;
    try{service=await bookingQuote(store,request,state,body);}catch(error){return failure(error);}
    const name=service.clientName??(typeof body.name==='string'?body.name.trim():'');
    const phone=normalizePhone(body.phone);
    if(name.length<2||name.length>80||/[\r\n]/.test(name)||!phone)return reply({error:'Confira seu nome e telefone.'},400);
    if(body.expectedCents!==undefined&&body.expectedCents!==Math.round(service.price*100))
      return reply({error:'O valor mudou. Volte ao contato e revise o resumo.'},412);
    const {date,time}=body;
    const key='slots/'+date+'/'+time;
    const old=await store.getWithMetadata(key,{type:'json'});
    if(old&&!old.data.cancelled)return reply({error:'Esse horário acabou de ser reservado. Escolha outro.'},409);
    const id=crypto.randomUUID(),token=crypto.randomUUID()+crypto.randomUUID().replaceAll('-',''),cancelHash=digest(token);
    const record={id,date,time,serviceId:service.id,service:service.name,price:service.price,name,phone,vip:service.vip,
      cancelHash,createdAt:Date.now(),cancelled:false};
    await store.setJSON('tokens/'+cancelHash,{key,id});
    const latest=await readState(store);
    if(latest.state.blocked.includes(date))return reply({error:'Essa data foi bloqueada. Escolha outro dia.'},409);
    // Revalidate when the catalog, agenda or membership changed while the request was open.
    const current=await bookingQuote(store,request,latest.state,body).catch(failure);
    if(current instanceof Response)return current;
    if(JSON.stringify(current)!==JSON.stringify(service))return reply({error:'O resumo mudou. Confira os dados novamente.'},412);
    await trackUsage(store,current.redemptions,{key,id});
    const saved=await store.setJSON(key,record,old?{onlyIfMatch:old.etag}:{onlyIfNew:true});
    if(!saved.modified)return reply({error:'Esse horário acabou de ser reservado. Escolha outro.'},409);
    return reply({id,cancelUrl:url.origin+'/cancelar?id='+token,service:service.name,price:service.price,date,time,name,phone,vip:service.vip},201);
  });
  if(typeof body.id!=='string'||!/^[a-f0-9-]{68}$/.test(body.id))return reply({error:'Link de cancelamento inválido.'},400);
  const pointer=await store.get('tokens/'+digest(body.id),{type:'json'});
  if(!pointer)return reply({cancelled:false});
  const current=await store.getWithMetadata(pointer.key,{type:'json'});
  if(!current||current.data.id!==pointer.id||current.data.cancelled)return reply({cancelled:false});
  const saved=await store.setJSON(pointer.key,{...current.data,cancelled:true},{onlyIfMatch:current.etag});
  return reply({cancelled:saved.modified});
}

export default async function handler(request:Request){
  try{return await handle(request,getStore({name:'jaze-bookings',consistency:'strong'}));}
  catch(error){return failure(error);}
}
