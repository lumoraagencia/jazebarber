import {useEffect,useState,type FormEvent,type ReactNode} from 'react';
import {ArrowUpRight,CalendarDays,Check,ChevronLeft,ChevronRight,Clock,ContactRound,RefreshCw,Scissors,Users} from 'lucide-react';
import {brazilNow,isValidSlot,legacyTimeInSlot,money,slots} from './lib/catalog';
import './admin.css';

type Service={id:string;name:string;short:string;description:string;cents:number;image:string;active:boolean;archived?:boolean};
type Plan={id:string;name:string;description:string;cents:number;services:string[];active:boolean;archived?:boolean};
type Client={name:string;phone:string;memberships:{id:string;plan:Plan;starts:string;ends:string;active:boolean}[]};
type VipRequest={id:string;name:string;phone:string;status:'pending'|'approved';plan:Plan};
type WaitEntry={id:string;date:string;name:string;phone:string;priority:boolean};
type Data={waitlist?:WaitEntry[];requests?:VipRequest[];services:Service[];plans:Plan[];clients:Client[];blocked:string[]};
type Reservation={id:string;date:string;time:string;name:string};
type Appointment=Reservation & {service:string;completed:boolean};
class ApiError extends Error {
  constructor(readonly status:number,readonly data:{error?:string;reservations?:Reservation[]}){
    super(data.error || 'Confira os dados antes de continuar.');
  }
}
async function api<T>(route:string,body?:unknown):Promise<T>{
  const response=await fetch('/api/admin/'+route,body===undefined?{cache:'no-store'}:{
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)
  });
  const data=await response.json() as T & {error?:string;reservations?:Reservation[]};
  if(!response.ok)throw new ApiError(response.status,data);
  return data;
}
const readFile=(file:File)=>new Promise<string>((resolve,reject)=>{
  const reader=new FileReader();
  reader.onload=()=>resolve(String(reader.result));
  reader.onerror=()=>reject(new Error('Não foi possível abrir a foto.'));
  reader.readAsDataURL(file);
});
const dateLabel=(date:string)=>date.split('-').reverse().join('/');
const submit=(action:(values:FormData)=>void)=>(event:FormEvent<HTMLFormElement>)=>{
  event.preventDefault();
  action(new FormData(event.currentTarget));
};
const amount=(value:FormDataEntryValue|null)=>Math.round(Number(value)*100);
const tabs=[{name:'Catálogo',icon:Scissors},{name:'Agenda',icon:CalendarDays},{name:'Planos e clientes VIP',icon:Users},{name:'Clientes',icon:ContactRound}] as const;

export default function Admin(){
  const [stage,setStage]=useState<'loading'|'login'|'password'|'ready'>('loading');
  const [data,setData]=useState<Data|null>(null);
  const [tab,setTab]=useState(0);
  const [message,setMessage]=useState('');
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  async function refresh(){
    try{
      const result=await api<Data & {changePassword?:boolean}>('state');
      if(result.changePassword)setStage('password');
      else{setData(result);setStage('ready');}
    }catch(error){
      setStage('login');
      if(!(error instanceof ApiError && error.status===401))throw error;
    }
  }
  useEffect(()=>{refresh().catch(error=>setError(error.message));},[]);
  async function run(action:()=>Promise<unknown>,success=''){
    setBusy(true);setError('');setMessage('');
    try{await action();setMessage(success);}
    catch(error){
      if(error instanceof ApiError && error.status===401 && stage==='ready'){setStage('login');setData(null);}
      setError(error instanceof Error?error.message:'Tente novamente.');
    }finally{setBusy(false);}
  }
  const save=async(route:string,body:unknown)=>{
    await api(route,body);
    await refresh();
  };
  return <div className="jaze-admin">
    <header className="admin-header"><img src="/logo.jpg" alt="" width="42" height="42"/><h1>Jaze Barber</h1>
      <a href="/" aria-label="Abrir site da Jaze Barber">Ver site <ArrowUpRight size={15}/></a>
      {stage==='ready'&&<button className="admin-secondary" disabled={busy} onClick={()=>run(async()=>{await api('logout',{});setData(null);setStage('login');})}>Sair</button>}
    </header>
    <main className={stage==='ready'?'admin-content':'admin-content admin-access'}>
      <div className="admin-feedback" aria-live="polite">{message&&<p role="status">{message}</p>}{error&&<p role="alert">{error}</p>}</div>
      {stage==='loading'&&<p role="status">Consultando sessão…</p>}
      {stage==='login'&&<form className="admin-form admin-login" onSubmit={submit(values=>run(async()=>{
        await api('login',Object.fromEntries(values));await refresh();
      }))}><h2>Entrar no painel</h2>
        <label>E-mail<input name="email" type="email" autoComplete="username" required/></label>
        <label>Senha<input name="password" type="password" autoComplete="current-password" required/></label>
        <button disabled={busy}>{busy?'Entrando…':'Entrar'}</button>
      </form>}
      {stage==='password'&&<form className="admin-form admin-login" onSubmit={submit(values=>run(async()=>{
        if(values.get('password')!==values.get('confirmation'))throw new Error('As senhas precisam ser iguais.');
        await api('password',{password:values.get('password')});await refresh();
      },'Senha atualizada.'))}><h2>Defina uma nova senha</h2>
        <p>Use pelo menos 12 caracteres. Você está entrando pela primeira vez.</p>
        <label>Nova senha<input name="password" type="password" autoComplete="new-password" minLength={12} maxLength={128} required/></label>
        <label>Repita a nova senha<input name="confirmation" type="password" autoComplete="new-password" minLength={12} maxLength={128} required/></label>
        <button disabled={busy}>{busy?'Salvando…':'Alterar senha'}</button>
      </form>}
      {stage==='ready'&&data&&<>
        <nav className="admin-nav" aria-label="Seções do painel">{tabs.map(({name,icon:Icon},i)=>
          <button className="admin-secondary" key={name} aria-current={tab===i?'page':undefined} onClick={()=>{setTab(i);setMessage('');setError('');}}><Icon size={18}/>{name}</button>
        )}</nav>
        <fieldset disabled={busy} className="admin-section">
          {tab===0&&<Catalog data={data} remove={(id,done)=>run(async()=>{await save('service-delete',{id});done();},'Serviço excluído do catálogo.')} save={(body,done)=>run(async()=>{await save('service',body);done();},'Serviço salvo no catálogo.')}/>}
          {tab===1&&<Agenda data={data} remove={id=>run(()=>save('waitlist-remove',{id}),'Registro retirado da fila.')} save={(body,confirm)=>run(async()=>{
            try{await save('agenda',body);}
            catch(error){if(error instanceof ApiError && error.data.reservations){confirm(error.data.reservations);throw new Error('Revise os horários reservados antes de bloquear.');}throw error;}
            confirm([]);
          },body.block?'Datas bloqueadas.':'Datas desbloqueadas.')}/>}
          {tab===3&&<Appointments blocked={data.blocked} save={(route,body,done)=>run(async()=>{
            await api(route,body);
            done();
          },route==='booking-move'?'Horário remarcado.':'Atendimento encerrado.')}/>}
          {tab===2&&<Vip data={data} generate={(phone,done)=>run(async()=>done((await api<{code:string}>('vip-code',{phone})).code))} save={(route,body,done)=>run(async()=>{await save(route,body);done?.();},'Alteração salva.')}/>}
        </fieldset>
      </>}
    </main>
  </div>;
}

function Catalog({data,save,remove}:{data:Data;remove:(id:string,done:()=>void)=>void;save:(body:unknown,done:()=>void)=>void}){
  const [edit,setEdit]=useState<Service|'new'|null>(null);
  const [confirmDelete,setConfirmDelete]=useState(false);
  const [photo,setPhoto]=useState('');
  const [error,setError]=useState('');
  const selected=edit && edit!=='new'?edit:undefined;
  function open(service:Service|'new'|null){setPhoto('');setError('');setConfirmDelete(false);setEdit(service);}
  return <section><div className="admin-title"><h2>Catálogo</h2><button onClick={()=>open('new')}>Novo serviço</button></div>
    {edit&&<form key={selected?.id??'new'} className="admin-form admin-editor" onSubmit={submit(values=>{
      if(!selected&&!photo){setError('Escolha uma foto.');return;}
      save({...Object.fromEntries(values),id:selected?.id,cents:amount(values.get('price')),active:values.has('active'),photo},()=>open(null));
    })}>
      <h3>{selected?'Editar serviço':'Novo serviço'}</h3>
      <div className="admin-columns"><label>Nome<input name="name" defaultValue={selected?.name} required maxLength={100}/></label>
        <label>Texto sobre a foto<input name="short" defaultValue={selected?.short} required maxLength={30}/></label>
        <label>Preço em reais<input name="price" type="number" min="0" step="0.01" defaultValue={selected?selected.cents/100:''} required/></label>
        <label>Descrição<input name="description" defaultValue={selected?.description} maxLength={280}/></label></div>
      <label>Foto do catálogo<input type="file" accept="image/jpeg,image/png,image/webp" onChange={async e=>{
        const file=e.target.files?.[0];setError('');setPhoto('');
        if(!file)return;
        if(file.size>1500000||!['image/jpeg','image/png','image/webp'].includes(file.type)){setError('Escolha um JPG, PNG ou WebP de até 1,5 MB.');return;}
        try{setPhoto(await readFile(file));}catch(error){setError((error as Error).message);}
      }}/></label>
      {(photo||selected?.image)&&<img className="admin-preview" src={photo||selected?.image} alt="Prévia da foto do catálogo"/>}
      {error&&<p role="alert">{error}</p>}
      <label className="admin-check"><input type="checkbox" name="active" defaultChecked={selected?.active??true}/> Disponível para agendamento</label>
      <div className="admin-actions"><button disabled={!!error}>Salvar serviço</button><button type="button" className="admin-secondary" onClick={()=>open(null)}>Cancelar</button>
        {selected&&!confirmDelete&&<button type="button" className="admin-secondary" onClick={()=>setConfirmDelete(true)}>Excluir serviço</button>}
      </div>
      {selected&&confirmDelete&&<div><p>Excluir {selected.name}? O serviço sairá do catálogo. As reservas existentes serão mantidas.</p>
        <div className="admin-actions">
          <button type="button" onClick={()=>remove(selected.id,()=>open(null))}>Confirmar exclusão</button>
          <button type="button" className="admin-secondary" onClick={()=>setConfirmDelete(false)}>Voltar à edição</button>
        </div>
      </div>}
    </form>}
    <ul className="admin-list">{data.services.filter(service=>!service.archived).map(service=><li key={service.id}>
      <img src={service.image} alt="" loading="lazy"/><div><strong>{service.name}</strong><small>{money(service.cents/100)} · {service.active?'Ativo':'Pausado'}</small></div>
      <button className="admin-secondary" onClick={()=>open(service)} aria-label={'Editar '+service.name}>Editar</button>
    </li>)}</ul>
  </section>;
}

function Agenda({data,save,remove}:{data:Data;remove:(id:string)=>void;save:(body:{dates:string[];block:boolean;confirmedIds?:string[]},review:(rows:Reservation[])=>void)=>void}){
  const today=brazilNow().date;
  const [month,setMonth]=useState(today.slice(0,7));
  const [selected,setSelected]=useState<string[]>([]);
  const [reservations,setReservations]=useState<Reservation[]>([]);
  const first=new Date(month+'-01T12:00:00Z');
  const count=new Date(Date.UTC(first.getUTCFullYear(),first.getUTCMonth()+1,0)).getUTCDate();
  const change=(offset:number)=>setMonth(new Date(Date.UTC(first.getUTCFullYear(),first.getUTCMonth()+offset,1)).toISOString().slice(0,7));
  const update=(block:boolean,confirm=false)=>save({dates:selected,block,confirmedIds:confirm?reservations.map(row=>row.id):[]},rows=>{
    setReservations(rows);
    if(!rows.length)setSelected([]);
  });
  return <section><h2>Agenda</h2><p>Selecione até 31 datas para bloquear ou liberar. As reservas existentes são preservadas.</p>
    <div className="admin-calendar"><div className="admin-calendar-heading"><button className="admin-secondary" aria-label="Mês anterior" onClick={()=>change(-1)}>Anterior</button>
      <strong>{first.toLocaleDateString('pt-BR',{month:'long',year:'numeric',timeZone:'UTC'})}</strong>
      <button className="admin-secondary" aria-label="Próximo mês" onClick={()=>change(1)}>Próximo</button></div>
      <div className="admin-calendar-grid">{['Dom','Seg','Ter','Qua','Qui','Sex','Sáb'].map(day=><small key={day}>{day}</small>)}
        {Array.from({length:first.getUTCDay()},(_,i)=><span key={'blank'+i}/>)}
        {Array.from({length:count},(_,i)=>{
          const date=month+'-'+String(i+1).padStart(2,'0');
          const blocked=data.blocked.includes(date);
          const pressed=selected.includes(date);
          return <button key={date} className="admin-secondary" disabled={date<today||(!pressed&&selected.length>=31)} data-blocked={blocked}
            aria-label={dateLabel(date)+(blocked?' — bloqueado':'')} aria-pressed={pressed}
            onClick={()=>{setReservations([]);setSelected(list=>pressed?list.filter(d=>d!==date):[...list,date]);}}>{i+1}</button>;
        })}
      </div>
      <p>{selected.length} {selected.length===1?'data selecionada':'datas selecionadas'} · Datas riscadas estão bloqueadas.</p>
    </div>
    {reservations.length>0&&<div className="admin-editor"><h3>Reservas existentes</h3><ul>{reservations.map(r=><li key={r.id}>{dateLabel(r.date)} às {r.time} · {r.name}</li>)}</ul>
      <button onClick={()=>update(true,true)}>Bloquear e manter reservas</button></div>}
    {data.waitlist?.some(entry=>entry.date>=today)&&<div className="admin-editor"><h3>Fila de encaixes</h3>
      <ul className="admin-list">{data.waitlist.filter(entry=>entry.date>=today).map(entry=><li key={entry.id}>
        <div><strong>{entry.name}{entry.priority?' (Cliente VIP)':''}</strong><small>{dateLabel(entry.date)} · {entry.phone}</small></div>
        <a className="admin-code-link" target="_blank" rel="noreferrer" href={'https://wa.me/55'+entry.phone}>WhatsApp</a>
        <button className="admin-secondary" onClick={()=>remove(entry.id)}>Retirar</button>
      </li>)}</ul></div>}
    <div className="admin-actions"><button disabled={!selected.length||!!reservations.length} onClick={()=>update(true)}>Bloquear datas</button>
      <button className="admin-secondary" disabled={!selected.length} onClick={()=>update(false)}>Liberar datas</button></div>
  </section>;
}

const weekday=new Intl.DateTimeFormat('pt-BR',{weekday:'long',timeZone:'UTC'});
const formatWeekday=(date:string)=>weekday.format(new Date(date+'T12:00:00Z'));
function Appointments({blocked,save}:{blocked:string[];save:(route:string,body:unknown,done:()=>void)=>void}){
  const [date,setDate]=useState(()=>brazilNow().date);
  const [updated,setUpdated]=useState(0);
  const [loaded,setLoaded]=useState<{date:string;updated:number;bookings?:Appointment[];error?:string}>();
  const [edit,setEdit]=useState<{row:Appointment;action:'move'|'complete'}>();
  const [destination,setDestination]=useState('');
  const [availability,setAvailability]=useState<{date:string;occupied:string[];error?:string}>();
  useEffect(()=>{
    let active=true;
    api<{bookings:Appointment[]}>('bookings?date='+encodeURIComponent(date))
      .then(({bookings})=>{if(active)setLoaded({date,updated,bookings});})
      .catch(error=>{if(active)setLoaded({date,updated,error:error.message});});
    return ()=>{active=false;};
  },[date,updated]);
  useEffect(()=>{
    if(!destination)return;
    let active=true;
    fetch('/api/availability?date='+encodeURIComponent(destination),{cache:'no-store'})
      .then(async response=>{
        const data=await response.json();
        if(!response.ok)throw new Error(data.error??'Não foi possível carregar os horários.');
        if(active)setAvailability({date:destination,occupied:data.occupied});
      })
      .catch(error=>{if(active)setAvailability({date:destination,occupied:[],error:error.message});});
    return ()=>{active=false;};
  },[destination]);
  const day=loaded?.date===date && loaded.updated===updated?loaded:undefined;
  const openTimes=availability?.date===destination && !availability.error && !blocked.includes(destination)
    ?slots.filter(time=>{
      const legacyTime=legacyTimeInSlot(time);
      const ownLegacyBooking=edit?.row.date===destination && edit.row.time===legacyTime;
      return isValidSlot(destination,time) && !availability.occupied.includes(time) &&
        (ownLegacyBooking || !availability.occupied.includes(legacyTime));
    }):[];
  function showDate(value:string){
    if(!value)return;
    setDate(value);setEdit(undefined);setDestination('');
  }
  function advance(days:number){
    const next=new Date(date+'T12:00:00Z');
    next.setUTCDate(next.getUTCDate()+days);
    showDate(next.toISOString().slice(0,10));
  }
  function mutate(route:string,body:unknown,nextDate=date){
    save(route,body,()=>{showDate(nextDate);setUpdated(count=>count+1);});
  }
  return <section aria-labelledby="appointments-heading">
    <h2 id="appointments-heading">Clientes</h2>
    <div className="admin-reservations-toolbar admin-form">
      <label>Data dos agendamentos<input type="date" value={date} onChange={event=>showDate(event.target.value)}/></label>
      <div className="admin-actions">
        <button className="admin-secondary" onClick={()=>advance(-1)}><ChevronLeft size={16} aria-hidden="true"/>Dia anterior</button>
        <button className="admin-secondary" onClick={()=>advance(1)}>Próximo dia<ChevronRight size={16} aria-hidden="true"/></button>
        <button className="admin-secondary" onClick={()=>showDate(brazilNow().date)}><CalendarDays size={16} aria-hidden="true"/>Hoje</button>
        <button className="admin-secondary" onClick={()=>setUpdated(count=>count+1)}><RefreshCw size={15} aria-hidden="true"/>Atualizar</button>
      </div>
    </div>
    {edit&&<form className="admin-form admin-editor" key={edit.row.id+edit.action} onSubmit={submit(values=>{
      const {id,date,time}=edit.row;
      if(edit.action==='move')mutate('booking-move',{id,date,time,newDate:destination,newTime:values.get('time')},destination);
      else mutate('booking-complete',{id,date,time});
    })}>
      <h3>{edit.action==='move'?'Remarcar':'Encerrar'} · {edit.row.name}</h3>
      <p>Horário atual em {dateLabel(edit.row.date)}, às {edit.row.time}.</p>
      {edit.action==='move'?<div className="admin-columns">
        <label>Nova data<input type="date" value={destination} min={brazilNow().date} required onChange={event=>{
          setAvailability(undefined);setDestination(event.target.value);
        }}/></label>
        <label>Novo horário<select name="time" key={destination} required defaultValue="" disabled={!openTimes.length}>
          <option value="">Escolha um horário</option>{openTimes.map(time=><option key={time}>{time}</option>)}
        </select></label>
      </div>:<p>O atendimento ficará como encerrado no histórico.</p>}
      {edit.action==='move'&&destination&&<p role="status">{blocked.includes(destination)?'Data bloqueada.':
        availability?.date!==destination?'Carregando horários…':
        availability.error??(!openTimes.length?'Nenhum horário livre nesta data.':'')}</p>}
      <div className="admin-actions">
        <button disabled={edit.action==='move'&&!openTimes.length}>{edit.action==='move'?'Confirmar novo horário':'Confirmar encerramento'}</button>
        <button type="button" className="admin-secondary" onClick={()=>{setEdit(undefined);setDestination('');}}>Voltar</button>
      </div>
    </form>}
    {!day&&<p role="status">Carregando agendamentos…</p>}
    {day?.error&&<p role="alert">{day.error}</p>}
    {day?.bookings&&!day.bookings.length&&<p className="admin-editor">Nenhum agendamento para {dateLabel(date)}.</p>}
    {!!day?.bookings?.length&&<div className="admin-reservations" role="region" aria-label="Tabela de agendamentos">
      <table role="table">
        <caption>
          <span><CalendarDays size={18} aria-hidden="true"/>{formatWeekday(date)} · {dateLabel(date)}</span>
          <span>{day.bookings.length} {day.bookings.length===1?'agendamento':'agendamentos'}</span>
        </caption>
        <thead role="rowgroup"><tr role="row">
          <th role="columnheader" scope="col">Horário</th><th role="columnheader" scope="col">Cliente</th>
          <th role="columnheader" scope="col">Data</th><th role="columnheader" scope="col">Situação</th><th role="columnheader" scope="col">Ações</th>
        </tr></thead>
        <tbody role="rowgroup">{day.bookings.map(row=><tr role="row" key={row.id}>
          <td role="cell" className="admin-reservation-time"><span><Clock size={15} aria-hidden="true"/>{row.time}</span></td>
          <th role="rowheader" scope="row" className="admin-reservation-client">{row.name}<small>{row.service}</small></th>
          <td role="cell" className="admin-reservation-date"><time dateTime={row.date}>{dateLabel(row.date)}</time><small>{formatWeekday(row.date)}</small></td>
          <td role="cell" className="admin-reservation-state"><span className="admin-booking-status" data-completed={row.completed}>
            {row.completed?<Check size={13} aria-hidden="true"/>:null}{row.completed?'Encerrado':'Agendado'}
          </span></td>
          <td role="cell" className="admin-reservation-actions" data-empty={row.completed}>{!row.completed&&<div className="admin-actions">
            <button className="admin-secondary admin-reschedule-button" aria-label={'Remarcar '+row.name} onClick={()=>{
              setDestination(row.date>=brazilNow().date?row.date:brazilNow().date);
              setEdit({row,action:'move'});
            }}><CalendarDays size={15} aria-hidden="true"/>Remarcar</button>
            <button className="admin-secondary admin-complete-button" aria-label={'Encerrar '+row.name} onClick={()=>setEdit({row,action:'complete'})}><Check size={16} aria-hidden="true"/>Encerrar</button>
          </div>}</td>
        </tr>)}</tbody>
      </table>
    </div>}
  </section>;
}

function Options({children}:{children:ReactNode}){return <div className="admin-options">{children}</div>;}
function Vip({data,save,generate}:{data:Data;generate:(phone:string,done:(code:string)=>void)=>void;save:(route:string,body:unknown,done?:()=>void)=>void}){
  const [plan,setPlan]=useState<Plan|'new'|null>(null);
  const [confirmPlanDelete,setConfirmPlanDelete]=useState(false);
  const [client,setClient]=useState<Client|'new'|null>(null);
  const [invitation,setInvitation]=useState<{phone:string;code:string}|null>(null);
  const current=client&&client!=='new'?data.clients.find(c=>c.phone===client.phone):undefined;
  const selected=plan&&plan!=='new'?plan:undefined;
  const pending=data.requests?.filter(request=>request.status==='pending')??[];
  return <section><h2>Planos e clientes VIP</h2>
    {pending.length>0&&<div className="admin-editor"><h3>Pedidos Seja VIP</h3>
      <ul className="admin-list">{pending.map(request=><li key={request.id}>
        <div><strong>{request.name}</strong><small>{request.phone} · {money(request.plan.cents/100)}/mês · Pagamento pendente</small>
          <small>{request.plan.name}</small>
          <small>{request.plan.services.map(id=>data.services.find(service=>service.id===id)?.name??id).join(', ')}</small></div>
        <button onClick={()=>save('vip-approve',{id:request.id})}>Confirmar pagamento e ativar</button>
      </li>)}</ul>
    </div>}
    <div className="admin-title"><h3>Planos</h3><button onClick={()=>{setConfirmPlanDelete(false);setPlan('new');}}>Novo plano</button></div>
    {plan&&<form key={selected?.id??'new'} className="admin-form admin-editor" onSubmit={submit(values=>save('plan',{
      ...Object.fromEntries(values),id:selected?.id,cents:amount(values.get('price')),services:values.getAll('services'),active:values.has('active')
    },()=>setPlan(null)))}>
      <div className="admin-columns"><label>Nome do plano<input name="name" defaultValue={selected?.name} required maxLength={100}/></label>
        <label>Mensalidade em reais<input name="price" type="number" min="0" step="0.01" defaultValue={selected?selected.cents/100:''} required/></label></div>
      <label>Descrição<input name="description" defaultValue={selected?.description} maxLength={280}/></label>
      <strong>Serviços incluídos</strong><Options>{data.services.filter(s=>!s.archived||selected?.services.includes(s.id)).map(s=><label className="admin-check" key={s.id}>
        <input type="checkbox" name="services" value={s.id} defaultChecked={selected?.services.includes(s.id)}/>{s.name}
      </label>)}</Options>
      <label className="admin-check"><input type="checkbox" name="active" defaultChecked={selected?.active??true}/> Mostrar no Seja Vip e aceitar novas assinaturas</label>
      <div className="admin-actions"><button>Salvar plano</button><button type="button" className="admin-secondary" onClick={()=>setPlan(null)}>Cancelar</button>
        {selected&&!confirmPlanDelete&&<button type="button" className="admin-secondary" onClick={()=>setConfirmPlanDelete(true)}>Excluir plano</button>}
      </div>
      {selected&&confirmPlanDelete&&<div>
        <p>Excluir {selected.name}? O plano sairá do Seja Vip. Os pedidos e as assinaturas registrados serão mantidos.</p>
        <div className="admin-actions">
          <button type="button" onClick={()=>save('plan-delete',{id:selected.id},()=>setPlan(null))}>Confirmar exclusão</button>
          <button type="button" className="admin-secondary" onClick={()=>setConfirmPlanDelete(false)}>Voltar à edição</button>
        </div>
      </div>}
    </form>}
    <ul className="admin-list">{data.plans.filter(p=>!p.archived).map(p=><li key={p.id}><div><strong>{p.name}</strong><small>{money(p.cents/100)}/mês · {p.active?'Ativo':'Inativo'}</small></div><button className="admin-secondary" onClick={()=>{setConfirmPlanDelete(false);setPlan(p);}}>Editar plano</button></li>)}</ul>
    <div className="admin-title"><h3>Clientes</h3><button onClick={()=>setClient('new')}>Novo cliente</button></div>
    {client&&<div key={current?.phone??'new'} className="admin-editor">
      <form className="admin-form" onSubmit={submit(values=>save('client',Object.fromEntries(values),()=>{if(client==='new')setClient(null);}))}>
        <div className="admin-columns"><label>Nome<input name="name" defaultValue={current?.name} maxLength={80} required/></label>
          <label>WhatsApp com DDD<input name="phone" type="tel" defaultValue={current?.phone} readOnly={!!current} required/></label></div>
        <div className="admin-actions"><button>Salvar cliente</button><button type="button" className="admin-secondary" onClick={()=>setClient(null)}>Fechar</button></div>
      </form>
      {current&&<><div className="admin-actions">
        <button type="button" className="admin-secondary" onClick={()=>generate(current.phone,code=>setInvitation({phone:current.phone,code}))}>Gerar código VIP</button>
        {invitation?.phone===current.phone&&<a className="admin-code-link" href={'https://wa.me/55'+current.phone+'?text='+encodeURIComponent(
          'Olá, '+current.name+'! Seu código de acesso VIP da Jaze Barber é '+invitation.code+'. Use em até 15 minutos no site.') } target="_blank" rel="noreferrer">Abrir mensagem com o código <ArrowUpRight size={15}/></a>}
      </div><h3>Assinaturas de {current.name}</h3>
        {current.memberships.length===0&&<p>Cadastre a primeira assinatura abaixo.</p>}
        <ul className="admin-list">{current.memberships.map(m=><li key={m.id}><div><strong>{m.plan.name}</strong>
          <small>{dateLabel(m.starts)} a {dateLabel(m.ends)} · {money(m.plan.cents/100)} · {m.active?(m.ends<brazilNow().date?'Vencida':m.starts>brazilNow().date?'Programada':'Vigente'):'Desativada'}</small></div>
          {m.active&&<button className="admin-secondary" onClick={()=>save('membership',{phone:current.phone,deactivate:m.id})}>Desativar</button>}</li>)}</ul>
        <form className="admin-form" onSubmit={submit(values=>save('membership',{...Object.fromEntries(values),phone:current.phone}))}>
          <label>Plano<select name="plan" required defaultValue=""><option value="">Escolher plano</option>{data.plans.filter(p=>p.active).map(p=><option value={p.id} key={p.id}>{p.name}</option>)}</select></label>
          <div className="admin-columns"><label>Início<input name="starts" type="date" required/></label><label>Vencimento<input name="ends" type="date" required/></label></div>
          <div><button>Ativar ou renovar assinatura</button></div>
        </form></>}
    </div>}
    {data.clients.length===0&&<p>Adicione um cliente para vincular um plano ao WhatsApp dele.</p>}
    <ul className="admin-list">{data.clients.map(c=><li key={c.phone}><div><strong>{c.name}</strong><small>{c.phone}</small></div><button className="admin-secondary" onClick={()=>setClient(c)}>Abrir cliente</button></li>)}</ul>
  </section>;
}
