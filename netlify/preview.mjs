import http from 'node:http';
import {createReadStream, existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync} from 'node:fs';
import {resolve, extname, sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomUUID} from 'node:crypto';
import {Readable} from 'node:stream';
import {build} from 'esbuild';

const root=fileURLToPath(new URL('.',import.meta.url));
const dist=resolve(root,'dist');
const directory=resolve(root,'.preview');
mkdirSync(directory,{recursive:true});
const modulePath=resolve(directory,'api.mjs');
await build({entryPoints:[resolve(root,'functions/api.ts')],outfile:modulePath,bundle:true,platform:'node',format:'esm',packages:'external'});
const {handle}=await import(new URL('./.preview/api.mjs',import.meta.url).href);

export function fileStore(filename){
  const data=existsSync(filename)?JSON.parse(readFileSync(filename,'utf8')):{};
  return {
    async get(key){return data[key]?.data??null;},
    async getWithMetadata(key){return data[key]??null;},
    async setJSON(key,value,options={}){
      if((options.onlyIfNew&&data[key])||(options.onlyIfMatch&&data[key]?.etag!==options.onlyIfMatch))return {modified:false};
      const next={...data,[key]:{data:structuredClone(value),etag:randomUUID()}};
      writeFileSync(filename+'.tmp',JSON.stringify(next));
      renameSync(filename+'.tmp',filename);
      data[key]=next[key];
      return {modified:true};
    }
  };
}
const store=fileStore(resolve(directory,'data.json'));
const types={'.html':'text/html; charset=utf-8','.css':'text/css','.js':'text/javascript','.jpg':'image/jpeg','.webp':'image/webp',
  '.png':'image/png','.svg':'image/svg+xml','.woff2':'font/woff2','.mp4':'video/mp4'};
function listener(store){
  return async (request,response)=>{
    const origin='http://'+request.headers.host;
    const url=new URL(request.url,origin);
    try {
      if(url.pathname.startsWith('/api/')){
        const init={method:request.method,headers:request.headers};
        if(request.method!=='GET'&&request.method!=='HEAD')Object.assign(init,{body:Readable.toWeb(request),duplex:'half'});
        const result=await handle(new Request(url,init),store);
        response.writeHead(result.status,Object.fromEntries(result.headers));
        if(result.body)Readable.fromWeb(result.body).pipe(response);else response.end();
        return;
      }
      const candidate=resolve(dist,'.'+decodeURIComponent(url.pathname));
      if(candidate!==dist&&!candidate.startsWith(dist+sep)){response.writeHead(404).end();return;}
      const path=existsSync(candidate)&&statSync(candidate).isFile()?candidate:resolve(dist,'index.html');
      response.writeHead(200,{'Content-Type':types[extname(path)]??'application/octet-stream'});
      createReadStream(path).pipe(response);
    }catch{
      if(!response.headersSent)response.writeHead(503,{'Content-Type':'application/json'});
      response.end(JSON.stringify({error:'A prévia não conseguiu acessar os dados.'}));
    }
  };
}
export {handle,listener};
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const port=Number(process.env.JAZE_PREVIEW_PORT||4178);
  http.createServer(listener(store)).listen(port,'127.0.0.1',()=>console.log('http://127.0.0.1:'+port+'/admin'));
}
