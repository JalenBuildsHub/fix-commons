import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../dist/', import.meta.url));
const port = Number(process.env.PORT || 4173);
const mime = {'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.js':'text/javascript; charset=utf-8','.svg':'image/svg+xml','.json':'application/json; charset=utf-8','.xml':'application/xml; charset=utf-8','.txt':'text/plain; charset=utf-8'};
createServer(async (req,res) => {
  try {
    if (!['GET','HEAD'].includes(req.method)) {res.writeHead(405,{'Allow':'GET, HEAD'}).end();return;}
    const path = decodeURIComponent(new URL(req.url,'http://localhost').pathname);
    let file = resolve(root,'.'+path);
    if (file !== resolve(root) && !file.startsWith(resolve(root)+sep)) {res.writeHead(403).end();return;}
    if ((await stat(file)).isDirectory()) file = resolve(file,'index.html');
    const content = await readFile(file);
    res.writeHead(200,{'content-type':mime[extname(file)]||'application/octet-stream','cache-control':'no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer'});
    res.end(req.method==='HEAD'?undefined:content);
  } catch {res.writeHead(404,{'content-type':'text/plain'}).end('Not found');}
}).listen(port,'127.0.0.1',()=>console.log(`Fix Commons: http://127.0.0.1:${port}`));

