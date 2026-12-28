import {createServer} from 'node:http';
import {createReadStream} from 'node:fs';
import {stat} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {resolve,sep,extname} from 'node:path';
const root=fileURLToPath(new URL('../dist/',import.meta.url)).replace(/\/$/,'');
const mime={'.js':'text/javascript; charset=utf-8','.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.pdf':'application/pdf','.xlsx':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','.txt':'text/plain; charset=utf-8'};
const port=+(process.env.PORT||4173);
const csp="default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'none'; font-src 'self'; base-uri 'none'; form-action 'none'; object-src 'none'; frame-ancestors 'none'";
const server=createServer(async(req,res)=>{
 res.setHeader('Content-Security-Policy',csp);res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');
 try {
  if(!['GET','HEAD'].includes(req.method)){res.writeHead(405).end();return;}
  const url=new URL(req.url,'http://localhost');
  let path=resolve(root,'.'+decodeURIComponent(url.pathname));
  if(path!==root&&!path.startsWith(root+sep))throw 0;
  let st=await stat(path);
  if(st.isDirectory()){
   if(!url.pathname.endsWith('/')){res.writeHead(308,{location:url.pathname+'/'+url.search}).end();return;}
   path=resolve(path,'index.html');st=await stat(path);
  }
  if(!st.isFile())throw 0;
  res.writeHead(200,{'Content-Type':mime[extname(path)]??'application/octet-stream','Content-Length':st.size});
  if(req.method==='HEAD')res.end();else createReadStream(path).pipe(res);
 }catch{res.writeHead(404,{'Content-Type':'text/plain'}).end('Not found');}
});
server.listen(port,'127.0.0.1',()=>console.log('Timekeeping Studio local preview: http://127.0.0.1:'+server.address().port));
