export const cuts=[{"id":"catalogo1","name":"Corte navalhado","short":"NAVALHADO","price":30,"image":"catalogo-recortado-1.webp"},{"id":"catalogo2","name":"Corte disfarçado","short":"DISFARÇADO","price":25,"image":"corte-disfarcado-card2.jpg"},{"id":"catalogo3","name":"Corte disfarçado + barba","short":"DISFARÇADO","price":40,"image":"catalogo-recortado-3.webp"},{"id":"catalogo4","name":"Corte navalhado + barba","short":"NAVALHADO","price":45,"image":"catalogo-recortado-4.webp"},{"id":"catalogo5","name":"Corte disfarçado + tesoura","short":"TESOURA","price":30,"image":"catalogo-recortado-5.webp"},{"id":"catalogo6","name":"Corte navalhado + tesoura","short":"TESOURA","price":35,"image":"catalogo-recortado-6.webp"},{"id":"catalogo7","name":"Barba","short":"BARBA","price":20,"image":"catalogo-recortado-7.webp"},{"id":"catalogo8","name":"Sobrancelha","short":"SOBRANCELHA","price":5,"image":"catalogo-recortado-8.webp"},{"id":"catalogo9","name":"Pezinho","short":"PEZINHO","price":10,"image":"catalogo-recortado-9.webp"},{"id":"catalogo10","name":"Pigmentação","short":"PIGMENTAÇÃO","price":10,"image":"catalogo-recortado-10.webp"},{"id":"catalogo11","name":"Corte social","short":"SOCIAL","price":20,"image":"corte-social-recortado.webp"}];
export const services=cuts.map(({id,name,price})=>({id,name,price}));
export const allServices=services;
export const money=(n:number|null)=>n===null?'A consultar':new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL',minimumFractionDigits:Number.isInteger(n)?0:2,maximumFractionDigits:2}).format(n);
export const vipMonthlyUses=4;
export const vipMonthlyCents=(prices:number[])=>Math.round(prices.reduce((sum,cents)=>sum+cents,0)*vipMonthlyUses*89/100);
const openingMinutes=8*60, lastBookingMinutes=19*60, sundayLastBookingMinutes=13*60, slotIntervalMinutes=30;
const formatTime=(minutes:number)=>`${String(Math.floor(minutes/60)).padStart(2,'0')}:${String(minutes%60).padStart(2,'0')}`;
export const businessHours={
  mondayToSaturday:{opens:formatTime(openingMinutes),closes:formatTime(lastBookingMinutes)},
  sunday:{opens:formatTime(openingMinutes),closes:formatTime(sundayLastBookingMinutes)},
};
export function hoursForDate(date:string){
  return new Date(date+'T12:00:00Z').getUTCDay()===0 ? businessHours.sunday : businessHours.mondayToSaturday;
}
const makeSlots=(interval:number)=>Array.from({length:(lastBookingMinutes-openingMinutes)/interval+1},
  (_,i)=>formatTime(openingMinutes+i*interval));
export const slots=makeSlots(slotIntervalMinutes);
// Older appointments remain addressable at their original quarter-hour times.
export const storedSlots=makeSlots(slotIntervalMinutes/2);

export function legacyTimeInSlot(time:string){
  return time.slice(0,3)+(time.endsWith(':00')?'15':'45');
}
export function brazilNow(){const p=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'America/Bahia',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date()).map(x=>[x.type,x.value]));return {date:`${p.year}-${p.month}-${p.day}`,time:`${p.hour}:${p.minute}`};}
export function isOpenDate(date:string){if(!/^\d{4}-\d{2}-\d{2}$/.test(date))return false;const d=new Date(date+'T12:00:00-03:00');return !isNaN(d.getTime())&&d.toISOString().slice(0,10)===date&&date>=brazilNow().date&&date>='2026-01-01';}
export function isValidSlot(date:string,time:string){const now=brazilNow();return isOpenDate(date)&&slots.includes(time)&&time<=hoursForDate(date).closes&&(date>now.date||time>now.time);}
export function nextOpenDate(){let d=new Date(brazilNow().date+'T12:00:00-03:00');for(let i=0;i<8;i++){const date=d.toISOString().slice(0,10);if(isOpenDate(date)&&slots.some(t=>isValidSlot(date,t)))return date;d.setDate(d.getDate()+1);}return d.toISOString().slice(0,10);}

export function bookingServices(ids:unknown){
 if(!Array.isArray(ids)||!ids.length||ids.length>services.length)return null;
 const items=services.filter(item=>ids.includes(item.id));
 if(items.length!==ids.length)return null;
 return {id:items.map(item=>item.id).join(','),name:items.map(item=>item.name).join(' + '),price:items.reduce((sum,item)=>sum+item.price,0)};
}
