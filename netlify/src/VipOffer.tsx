import {useEffect,useState,type FormEvent} from 'react';
import {ArrowLeft,ArrowUpRight} from 'lucide-react';
import {money,vipMonthlyCents,vipMonthlyUses} from './lib/catalog';
import './vip-offer.css';

type Service={id:string;name:string;cents:number};
const currency=(cents:number)=>money(cents/100);

export default function VipOffer(){
  const [services,setServices]=useState<Service[]|null>(null);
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
        const data=await response.json() as {services:Service[]};
        setServices(data.services);
      }).catch(()=>{if(!controller.signal.aborted)setFailed(true);});
    return()=>controller.abort();
  },[]);
  const items=services?.filter(service=>selected.includes(service.id))??[];
  const full=vipMonthlyUses*items.reduce((sum,service)=>sum+service.cents,0);
  const monthly=vipMonthlyCents(items.map(service=>service.cents));
  async function conclude(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(busy||!items.length)return;
    const form=new FormData(event.currentTarget);
    setBusy(true);setError('');setWhatsapp('');
    try{
      const response=await fetch('/api/vip/apply',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({name:form.get('name'),phone:form.get('phone'),services:items.map(s=>s.id),expectedCents:monthly})});
      const data=await response.json() as {error?:string;name:string;phone:string;services:string[];cents:number};
      if(!response.ok)throw new Error(data.error||'Não foi possível registrar o pedido.');
      const message=['Olá, Jaze! Quero contratar meu pacote mensal.',
        'Cliente: '+data.name+' (Cliente VIP)','WhatsApp: +55 '+data.phone,'Serviços: '+data.services.join(', '),
        'Cota mensal: até 4 usos de cada serviço','Valor mensal a pagar: '+currency(data.cents)].join('\n');
      const link='https://wa.me/557192089001?text='+encodeURIComponent(message);
      setWhatsapp(link);
      window.location.assign(link);
    }catch(error){setError(error instanceof Error?error.message:'Tente novamente.');}
    finally{setBusy(false);}
  }
  return <main className="vip-offer">
    <header><a href="/"><ArrowLeft size={18}/> Voltar ao site</a><img src="/logo.jpg" alt="Jaze Barber" width="52" height="52"/></header>
    <h1>Seja Vip</h1>
    <p>Escolha seus serviços e use cada um até quatro vezes no mês. Você ganha 11% de desconto no valor das quatro sessões.</p>
    <div className="vip-offer-layout">
      <fieldset><legend>Monte seu plano</legend>
        {failed?<p role="alert">Não foi possível carregar os serviços. <button onClick={()=>location.reload()}>Tentar de novo</button></p>:
          !services?<p role="status">Carregando serviços…</p>:
          services.length===0?<p>Sem serviços disponíveis agora.</p>:
          services.map(service=><label key={service.id}><input type="checkbox" checked={selected.includes(service.id)}
            onChange={event=>setSelected(ids=>event.target.checked?[...ids,service.id]:ids.filter(id=>id!==service.id))}/>
            <span>{service.name}</span><span>{currency(service.cents)} <small>por sessão</small></span></label>)}
      </fieldset>
      <section className="vip-offer-total" aria-label="Resumo do plano">
        <div className="vip-offer-summary">
        <h2>Seu plano mensal</h2>
        <div aria-live="polite">{items.length?<><p>Quatro sessões por serviço <s>{currency(full)}</s></p>
          <p>Desconto <span>−{currency(full-monthly)}</span></p>
          <strong>{currency(monthly)} <small>/ mês</small></strong></>:<p>Selecione um serviço para calcular a mensalidade.</p>}</div>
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
