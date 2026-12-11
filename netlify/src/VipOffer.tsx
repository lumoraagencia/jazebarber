import {useEffect,useState,type FormEvent} from 'react';
import {ArrowLeft,ArrowUpRight} from 'lucide-react';
import {money,vipMonthlyCents,vipMonthlyUses} from './lib/catalog';
import './vip-offer.css';

type Service={id:string;name:string;cents:number};
type ReadyPlan={id:string;name:string;description:string;cents:number;services:string[];monthlyOffer?:boolean};
const currency=(cents:number)=>money(cents/100);

export default function VipOffer(){
  const [services,setServices]=useState<Service[]|null>(null);
  const [plans,setPlans]=useState<ReadyPlan[]>([]);
  const [chosenPlan,setChosenPlan]=useState<string>();
  const [selected,setSelected]=useState<string[]>([]);
  const [failed,setFailed]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [whatsapp,setWhatsapp]=useState('');
  useEffect(()=>{
    const controller=new AbortController();
    fetch('/api/catalog',{cache:'no-store',signal:controller.signal})
      .then(async response=>{
        if(!response.ok)throw new Error();
        const data=await response.json() as {services:Service[];plans?:ReadyPlan[]};
        setServices(data.services);
        setPlans(data.plans??[]);
      }).catch(()=>{if(!controller.signal.aborted)setFailed(true);});
    return()=>controller.abort();
  },[]);
  const preset=plans.find(plan=>plan.id===chosenPlan);
  const items=services?.filter(service=>(preset?.services??selected).includes(service.id))??[];
  const full=vipMonthlyUses*items.reduce((sum,service)=>sum+service.cents,0);
  const customTotal=vipMonthlyCents(items.map(service=>service.cents));
  const monthly=preset?.cents??customTotal;
  async function conclude(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(busy||!items.length)return;
    const form=new FormData(event.currentTarget);
    setBusy(true);setError('');setWhatsapp('');
    try{
      const response=await fetch('/api/vip/apply',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({name:form.get('name'),phone:form.get('phone'),planId:preset?.id,services:preset?undefined:items.map(s=>s.id),expectedCents:monthly})});
      const data=await response.json() as {error?:string;name:string;phone:string;services:string[];cents:number;planName:string;monthlyOffer:boolean};
      if(!response.ok)throw new Error(data.error||'Não foi possível registrar o pedido.');
      const message=['Olá, Jaze! Quero contratar meu pacote mensal.',
        'Cliente: '+data.name+' (Cliente VIP)','WhatsApp: +55 '+data.phone,'Serviços: '+data.services.join(', '),
        'Plano: '+data.planName,...(data.monthlyOffer?['Cota mensal: até 4 usos de cada serviço']:[]),
        'Valor mensal a pagar: '+currency(data.cents)].join('\n');
      const link='https://wa.me/557192089001?text='+encodeURIComponent(message);
      setWhatsapp(link);
      window.location.assign(link);
    }catch(error){setError(error instanceof Error?error.message:'Tente novamente.');}
    finally{setBusy(false);}
  }
  return <main className="vip-offer">
    <header><a href="/"><ArrowLeft size={18}/> Voltar ao site</a><img src="/logo.jpg" alt="Jaze Barber" width="52" height="52"/></header>
    <h1>Seja Vip</h1>
    <p>Escolha um plano pronto ou monte seu pacote mensal.</p>
    <section className="vip-benefits" aria-labelledby="vip-benefits-title">
      <h2 id="vip-benefits-title">Vantagens de ser VIP</h2>
      <ul>
        <li><strong>Atendimento prioritário</strong><p>Com o telefone verificado, você tem prioridade na fila de encaixes. Com horário marcado, seu atendimento segue a hora reservada.</p></li>
        <li><strong>Agendamento flexível</strong><p>Escolha qualquer horário disponível. Se o horário desejado estiver ocupado, entre na fila prioritária para uma vaga.</p></li>
        <li><strong>11% de desconto</strong><p>O desconto vale para todos os serviços que você adicionar ao seu pacote personalizado, com quatro sessões por serviço no mês.</p></li>
      </ul>
    </section>
    <div className="vip-offer-layout">
      <div className="vip-options">
      {plans.length>0&&<fieldset className="vip-ready"><legend>Planos prontos</legend>
        {plans.map(plan=><label key={plan.id}>
          <input type="radio" name="vip-package" checked={chosenPlan===plan.id} onChange={()=>{setChosenPlan(plan.id);setError('');setWhatsapp('');}}/>
          <span><strong>{plan.name}</strong><small>{services?.filter(service=>plan.services.includes(service.id)).map(service=>service.name).join(', ')}</small>
          {plan.description&&<small>{plan.description}</small>}</span>
          <span>{currency(plan.cents)} <small>por mês</small></span>
        </label>)}
      </fieldset>}
      <fieldset><legend>Monte seu plano</legend>
        {failed?<p role="alert">Não foi possível carregar os serviços. <button onClick={()=>location.reload()}>Tentar de novo</button></p>:
          !services?<p role="status">Carregando serviços…</p>:
          services.length===0?<p>Sem serviços disponíveis agora.</p>:
          services.map(service=><label key={service.id}><input type="checkbox" checked={!preset&&selected.includes(service.id)}
            onChange={event=>{setChosenPlan(undefined);setError('');setWhatsapp('');setSelected(ids=>event.target.checked?[...new Set([...ids,service.id])]:ids.filter(id=>id!==service.id));}}/>
            <span>{service.name}</span><span>{currency(service.cents)} <small>por sessão</small></span></label>)}
      </fieldset>
      </div>
      <section className="vip-offer-total" aria-label="Resumo do plano">
        <div className="vip-offer-summary">
        <h2>Seu plano mensal</h2>
        <div aria-live="polite">{items.length?<>{preset?<p>{preset.name}</p>:<><p>Quatro sessões por serviço <s>{currency(full)}</s></p>
          <p>Desconto <span>−{currency(full-customTotal)}</span></p></>}
          <strong>{currency(monthly)} <small>/ mês</small></strong></>:<p>Escolha um plano ou selecione um serviço para ver a mensalidade.</p>}</div>
        </div>
        {items.length>0&&<form className="vip-offer-form" onSubmit={conclude}>
          <label>Nome completo<input name="name" autoComplete="name" minLength={3} maxLength={80} required/></label>
          <label>Seu WhatsApp com DDD<input name="phone" type="tel" autoComplete="tel" maxLength={22} required/></label>
          <p>O barbeiro ativa seu plano após confirmar o pagamento.</p>
          {error&&<p role="alert">{error}</p>}
          <button className="button red full" disabled={busy} type="submit">{busy?'Registrando…':'Prosseguir com a contratação do pacote'} <ArrowUpRight size={18}/></button>
          {whatsapp&&<a className="text-button" href={whatsapp}>Pedido registrado. Abrir WhatsApp</a>}
        </form>}
      </section>
    </div>
  </main>;
}
