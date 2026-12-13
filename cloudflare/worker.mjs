const backend='https://jazebarber.netlify.app';
const gets=/^\/api\/(?:availability|catalog|admin\/(?:state|bookings)|photo\/[a-f0-9]{64})$/;
const posts=/^\/api\/(?:bookings|cancel|quote|waitlist|vip\/(?:check|apply)|admin\/(?:login|logout|password|service|service-delete|vip-code|vip-approve|waitlist-remove|agenda|booking-move|booking-complete|plan|plan-delete|client|membership))$/;

export default {async fetch(request,env){
  const url=new URL(request.url);
  if(!url.pathname.startsWith('/api/'))return env.ASSETS.fetch(request);
  const allowed=(request.method==='GET' && gets.test(url.pathname))||(request.method==='POST' && posts.test(url.pathname));
  if(!allowed)return Response.json({error:'Rota não encontrada.'},{status:404});
  const origin=request.headers.get('origin');
  if(request.method==='POST' && origin && origin!==url.origin)return Response.json({error:'Origem não permitida.'},{status:403});
  try{
    const headers=new Headers({'Content-Type':'application/json'});
    const cookie=request.headers.get('cookie');
    if(cookie)headers.set('cookie',cookie);
    const limit=url.pathname==='/api/admin/service'?2050000:12000;
    if(Number(request.headers.get('content-length')||0)>limit)return Response.json({error:'Envio grande demais.'},{status:413});
    const body=request.method==='POST'?await request.text():undefined;
    if(body && body.length>limit)return Response.json({error:'Envio grande demais.'},{status:413});
    const response=await fetch(backend+url.pathname+url.search,{method:request.method,headers,body,redirect:'manual'});
    if(response.status>=300&&response.status<400)throw new Error('Unexpected upstream redirect');
    if(url.pathname.startsWith('/api/photo/'))return new Response(response.body,{status:response.status,headers:response.headers});
    const data=await response.json();
    if(typeof data.cancelUrl==='string' && data.cancelUrl.startsWith(backend+'/cancelar?'))data.cancelUrl=url.origin+data.cancelUrl.slice(backend.length);
    const output=new Headers({'Cache-Control':'no-store'});
    const session=response.headers.get('set-cookie');
    if(session)output.set('Set-Cookie',session);
    return Response.json(data,{status:response.status,headers:output});
  }catch{return Response.json({error:'Não foi possível acessar o site. Tente novamente.'},{status:503});}
}};
