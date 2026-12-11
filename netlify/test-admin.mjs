import assert from 'node:assert/strict';
import http from 'node:http';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {scryptSync} from 'node:crypto';
import {fileStore,listener} from './preview.mjs';

const dir=mkdtempSync(join(tmpdir(),'jaze-admin-test-'));
const initial='local-test-password';
const salt='preview-test-salt';
process.env.JAZE_ADMIN_BOOTSTRAP_HASH=salt+':'+scryptSync(initial,salt,64).toString('hex');
const store=fileStore(join(dir,'data.json'));
const server=http.createServer(listener(store));
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const base='http://127.0.0.1:'+server.address().port;
let admin='',vip='';
async function api(path,{body,cookie,expect=200}={}){
  const response=await fetch(base+'/api/'+path,body===undefined?{headers:{cookie:cookie??''}}:{
    method:'POST',headers:{'Content-Type':'application/json',cookie:cookie??''},body:JSON.stringify(body)
  });
  const data=await response.json();
  assert.equal(response.status,expect,JSON.stringify(data));
  return {data,cookie:response.headers.get('set-cookie')?.split(';')[0]};
}
const date=(offset)=>new Date(Date.now()+86400000*offset).toISOString().slice(0,10);
try{
  await api('admin/state',{expect:401});
  await api('admin/service',{body:{},expect:401});
  const login=await api('admin/login',{body:{email:'jazebrasil22@gmail.com',password:initial}});
  assert.equal(login.data.changePassword,true);
  await api('admin/service',{cookie:login.cookie,body:{},expect:403});
  admin=(await api('admin/password',{cookie:login.cookie,body:{password:'local-password-changed'}})).cookie;
  await api('admin/state',{cookie:login.cookie,expect:401});
  const state=()=>api('admin/state',{cookie:admin}).then(r=>r.data);
  const original=(await state()).services.find(s=>s.id==='catalogo11');
  const photo='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0AWvAAAAAElFTkSuQmCC';
  await api('admin/service',{cookie:admin,body:{...original,cents:2390,photo}});
  const updated=(await api('catalog')).data.services.find(s=>s.id===original.id);
  assert.equal(updated.cents,2390);
  assert.equal((await fetch(base+updated.image)).headers.get('content-type'),'image/png');
  await api('admin/service',{cookie:admin,body:{name:'Serviço de teste',short:'TESTE',description:'Prévia',cents:1500,active:true,photo}});
  const added=(await state()).services.find(s=>s.name==='Serviço de teste');
  assert.ok(added);
  await api('admin/service',{cookie:admin,body:{...added,active:false}});
  assert.ok(!(await api('catalog')).data.services.some(s=>s.id===added.id));
  await api('admin/service',{cookie:admin,body:{...added,active:true}});
  assert.ok((await api('catalog')).data.services.some(s=>s.id===added.id));

  const phone='(71) 99999-0000';
  const booking={serviceIds:[original.id],phone,date:date(2),time:'19:00',name:'Contato teste'};
  await api('admin/client',{cookie:admin,body:{name:'Cliente teste',phone:'+55 '+phone}});
  const plan=(await state()).plans[0];
  await api('admin/membership',{cookie:admin,body:{phone,plan:plan.id,starts:date(1),ends:date(3)}});
  await api('admin/plan',{cookie:admin,body:{...plan,cents:9990,services:[added.id]}});
  const unverified=(await api('quote',{body:booking})).data;
  assert.equal(unverified.price,23.90);
  assert.equal(unverified.vip,false);
  assert.equal('clientName' in unverified,false);
  const {code}=(await api('admin/vip-code',{cookie:admin,body:{phone}})).data;
  await api('vip/check',{body:{phone:'71999990001',code},expect:400});
  vip=(await api('vip/check',{body:{phone,code}})).cookie;
  await api('vip/check',{body:{phone,code},expect:400});
  const verified=(await api('quote',{body:booking,cookie:vip})).data;
  assert.equal(verified.price,0);
  assert.equal(verified.clientName,'Cliente teste');
  assert.equal(verified.vip,true);
  assert.equal((await api('quote',{body:{...booking,date:date(4)},cookie:vip})).data.vip,false);

  await api('admin/agenda',{cookie:admin,body:{dates:[booking.date,date(3)],block:true}});
  assert.equal((await api('availability?date='+booking.date)).data.blocked,true);
  await api('bookings',{body:booking,cookie:vip,expect:409});
  await api('admin/agenda',{cookie:admin,body:{dates:[booking.date,date(3)],block:false}});
  const reservation=await api('bookings',{body:{...booking,expectedCents:0},cookie:vip,expect:201});
  assert.equal(reservation.data.price,0);
  assert.equal(reservation.data.vip,true);
  assert.equal(reservation.data.name,'Cliente teste');
  await api('bookings',{body:booking,cookie:vip,expect:409});
  const block={dates:[booking.date],block:true};
  const review=await api('admin/agenda',{cookie:admin,body:block,expect:409});
  assert.equal(review.data.reservations[0].name,'Cliente teste');
  await api('admin/agenda',{cookie:admin,body:{...block,confirmedIds:review.data.reservations.map(row=>row.id)}});
  await api('admin/agenda',{cookie:admin,body:{dates:[booking.date],block:false}});
  assert.deepEqual((await api('availability?date='+booking.date)).data.occupied,['19:00']);
  await api('cancel',{body:{id:new URL(reservation.data.cancelUrl).searchParams.get('id')}});
  assert.deepEqual((await api('availability?date='+booking.date)).data.occupied,[]);
  const membership=(await state()).clients[0].memberships[0];
  await api('admin/membership',{cookie:admin,body:{phone,deactivate:membership.id}});
  assert.equal((await api('quote',{body:booking,cookie:vip})).data.vip,false);
  const applicant={name:'Cliente do Pacote',phone:'71999990002',services:[original.id],expectedCents:8508};
  const application=(await api('vip/apply',{body:applicant,expect:201})).data;
  assert.equal(application.cents,8508);
  assert.equal((await api('vip/apply',{body:{...applicant,phone:'+55 '+applicant.phone},expect:201})).data.id,application.id);
  assert.equal((await state()).requests.find(r=>r.id===application.id).status,'pending');
  const waitDate=date(4);
  await api('waitlist',{body:{date:waitDate,name:'Cliente comum',phone:'71999990003'}});
  const pendingCode=(await api('admin/vip-code',{cookie:admin,body:{phone:applicant.phone}})).data.code;
  const applicantCookie=(await api('vip/check',{body:{phone:applicant.phone,code:pendingCode}})).cookie;
  assert.equal((await api('waitlist',{cookie:applicantCookie,body:{date:waitDate,name:applicant.name,phone:applicant.phone}})).data.priority,true);
  assert.equal((await state()).waitlist[0].phone,applicant.phone);
  await api('admin/vip-approve',{cookie:admin,body:{id:application.id}});
  const packageBooking={...booking,phone:applicant.phone,date:waitDate};
  const reserved=[];
  for(const time of ['08:00','09:00','10:00','11:00']){
    const result=await api('bookings',{cookie:applicantCookie,body:{...packageBooking,time,expectedCents:0},expect:201});
    assert.equal(result.data.price,0);
    reserved.push(result.data);
  }
  const fifth={...packageBooking,time:'12:00'};
  assert.equal((await api('quote',{cookie:applicantCookie,body:fifth})).data.price,23.9);
  await api('cancel',{body:{id:new URL(reserved[0].cancelUrl).searchParams.get('id')}});
  assert.equal((await api('quote',{cookie:applicantCookie,body:fifth})).data.price,0);
  await api('admin/service-delete',{body:{id:original.id},expect:401});
  await api('admin/service-delete',{cookie:admin,body:{id:original.id}});
  assert.equal((await state()).services.find(s=>s.id===original.id).archived,true);
  assert.ok(!(await api('catalog')).data.services.some(s=>s.id===original.id));
  await api('quote',{body:packageBooking,cookie:applicantCookie,expect:422});
  assert.ok((await api('availability?date='+waitDate)).data.occupied.includes('09:00'));
  console.log('API: first login, access control, catalog and photos, date blocks, booking/cancellation, verified VIP and plan snapshot passed.');
}finally{
  await new Promise(resolve=>server.close(resolve));
  rmSync(dir,{recursive:true,force:true});
}
