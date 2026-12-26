import { mkdir, readFile, writeFile, readdir, rm, copyFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve, join } from 'node:path';
import { createHash } from 'node:crypto';
import { recipes } from '../recipes.mjs';
import { config } from '../config.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const dist = join(root, 'dist');
const origin = 'https://fixes.nymrel.com';
const sourceRevision = process.env.FIX_COMMONS_SOURCE_REVISION || 'local';
if (sourceRevision !== 'local' && !/^[a-f0-9]{40}$/.test(sourceRevision)) throw new Error('Invalid source revision.');
const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[c]);
const safeUrl = value => {
  const u = new URL(value);
  if (u.protocol !== 'https:' || u.username || u.password) throw new Error('Only public HTTPS source URLs are allowed.');
  return escape(u.href);
};
const list = items => `<ul>${items.map(item => `<li>${escape(item)}</li>`).join('')}</ul>`;
const css = `:root{font-family:Inter,ui-sans-serif,system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:#1a2431;background:#f8f7f3;line-height:1.7}*{box-sizing:border-box}body{margin:0}header,main,footer{width:min(800px,calc(100% - 40px));margin:auto}header{padding:24px 0;border-bottom:1px solid #ddd}header a{font-weight:750;text-decoration:none;color:inherit}main{padding:38px 0 60px}h1{font-size:clamp(2rem,5vw,3.3rem);line-height:1.12;letter-spacing:-.04em}h2{font-size:1.25rem;margin-top:2rem}p{max-width:72ch}a{color:#2456d9}a:focus-visible{outline:3px solid #2d5fe5;outline-offset:4px}.tag{font-size:.78rem;text-transform:uppercase;letter-spacing:.08em;color:#596374}.summary{font-size:1.18rem}.button{display:inline-flex;padding:10px 17px;background:#2759e6;color:#fff;border-radius:8px;text-decoration:none;font-weight:650;margin:8px 0}pre{padding:20px;background:#eaece9;border-radius:12px;overflow:auto;font-size:.88rem;line-height:1.6;white-space:pre-wrap;overflow-wrap:anywhere}code{font-family:ui-monospace,SFMono-Regular,Consolas,monospace}li{margin:.35rem 0}footer{padding:24px 0 38px;border-top:1px solid #ddd;color:#596374;font-size:.85rem}.notice{border-left:3px solid #e0a04d;padding:12px 18px;background:#fffaf0}ul{padding-left:1.3rem}@media(prefers-reduced-motion:reduce){*{scroll-behavior:auto!important}}`;
const shell = ({ title, description, path, content, jsonld }) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="description" content="${escape(description)}"><title>${escape(title)} · Fix Commons</title><link rel="canonical" href="${origin}${path}"><link rel="icon" href="/favicon.svg" type="image/svg+xml"><link rel="stylesheet" href="/guide.css"><meta property="og:title" content="${escape(title)}"><meta property="og:description" content="${escape(description)}"><meta property="og:url" content="${origin}${path}"><meta property="og:type" content="article">${jsonld ? `<script type="application/ld+json">${JSON.stringify(jsonld).replace(/</g, '\\u003c')}</script>` : ''}</head><body><header><a href="/">Nymrel / Fix Commons</a></header><main>${content}</main><footer>Free, open source, and community maintained. <a href="${config.repositoryUrl}">Source & contributions</a> · <a href="/privacy/">Privacy</a> · <a href="/verification/">Evidence standard</a><br>Independent project. Not affiliated with GitHub.</footer></body></html>`;

await rm(dist, { recursive: true, force: true });
await mkdir(dist, { recursive: true });
const publicFiles = ['index.html', 'styles.css', 'app.mjs', 'recipes.mjs', 'diagnose.mjs', 'config.mjs', 'favicon.svg'];
for (const file of publicFiles) await copyFile(join(root, file), join(dist, file));
const homepage = await readFile(join(dist, 'index.html'), 'utf8');
await writeFile(join(dist, 'index.html'), homepage.replace('<!-- FIX_COMMONS_STATIC_RECIPES -->', `<ul>${recipes.map(recipe => `<li><a href="/fixes/${escape(recipe.id)}/">${escape(recipe.title)}</a></li>`).join('')}</ul>`));
await writeFile(join(dist, 'guide.css'), css);
await writeFile(join(dist, '.nojekyll'), '');
const pages = ['/'];
const seen = new Set();
for (const recipe of recipes) {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(recipe.id) || seen.has(recipe.id)) throw new Error('Invalid or duplicate recipe id.');
  seen.add(recipe.id);
  const path = `/fixes/${recipe.id}/`;
  pages.push(path);
  const dir = join(dist, 'fixes', recipe.id);
  await mkdir(dir, { recursive: true });
  const content = `<p class="tag">${escape(recipe.category)} · ${recipe.status === 'documented' ? 'Documentation-backed' : escape(recipe.status)} · Updated ${escape(recipe.updatedAt)}</p><h1>${escape(recipe.title)}</h1><p class="summary">${escape(recipe.summary)}</p><a class="button" href="/#fix/${recipe.id}">Open interactive recipe</a><h2>When this applies</h2><p>${escape(recipe.applicability)}</p><h2>Symptoms</h2>${list(recipe.symptoms)}<h2>Why it happens</h2><p>${escape(recipe.explanation)}</p><h2>Repair</h2>${list(recipe.steps)}<p><code>${escape(recipe.patch.filename)}</code></p><pre><code>${escape(recipe.patch.code)}</code></pre><h2>Validate the change</h2>${list(recipe.verification)}<h2>Rollback</h2><p>${escape(recipe.rollback)}</p><h2>Limits and exceptions</h2>${list(recipe.caveats)}<h2>Evidence</h2><div class="notice">${recipe.evidence.map(e => `<p><strong>${escape(e.label)}</strong><br>${escape(e.detail)}${e.url ? ` <a href="${safeUrl(e.url)}" rel="noreferrer">Evidence source</a>` : ''}</p>`).join('')}</div><h2>Primary sources</h2><ul>${recipe.sources.map(s => `<li><a href="${safeUrl(s.url)}" rel="noreferrer">${escape(s.label)}</a></li>`).join('')}</ul><h2>Improve this recipe</h2><p>Report a correction, propose a patch, or add an independent retest. A proposal becomes part of the catalog after review.</p><a class="button" href="${config.repositoryUrl}/issues/new/choose" rel="noreferrer">Contribute on GitHub</a>`;
  const jsonld = {'@context':'https://schema.org','@type':'TechArticle',headline:recipe.title,description:recipe.summary,dateModified:recipe.updatedAt,author:{'@type':'Organization',name:'Nymrel'},url:origin+path,license:config.repositoryUrl+'/blob/main/LICENSE'};
  await writeFile(join(dir, 'index.html'), shell({title:recipe.title,description:recipe.summary,path,content,jsonld}));
}
for (const [route, file, title] of [['privacy','PRIVACY.md','Privacy'],['verification','VERIFICATION.md','Evidence standard'],['contribute','CONTRIBUTING.md','Contribute a fix']]) {
  const path = `/${route}/`;
  pages.push(path);
  const dir = join(dist, route);
  await mkdir(dir, { recursive: true });
  const text = await readFile(join(root,file),'utf8');
  await writeFile(join(dir,'index.html'),shell({title,description:`${title} for Nymrel Fix Commons.`,path,content:`<h1>${escape(title)}</h1><pre>${escape(text.replace(/^# .+\n/,''))}</pre>`}));
}
await writeFile(join(dist,'404.html'),shell({title:'Page not found',description:'Find a reusable GitHub fix in the Fix Commons library.',path:'/404.html',content:'<h1>That page is missing.</h1><p>Find a recipe in the library, or report a broken link.</p><a class="button" href="/">Open Fix Commons</a>'}));
await writeFile(join(dist, 'catalog.json'), JSON.stringify({schemaVersion:1,version:config.version,generatedFrom:sourceRevision,license:'MIT',recipes},null,2)+'\n');
await writeFile(join(dist, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${pages.map(path=>`<url><loc>${origin}${path}</loc></url>`).join('')}</urlset>\n`);
await writeFile(join(dist, 'robots.txt'), `User-agent: *\nAllow: /\nSitemap: ${origin}/sitemap.xml\n`);
await writeFile(join(dist, 'llms.txt'), `# Nymrel Fix Commons\n\n> Free, community-maintained GitHub and Actions repair recipes. Diagnostic matching runs locally. Initial recipe status is documentation-backed unless stated otherwise; matcher tests do not prove repository repair.\n\n## Catalog\n- [Machine-readable catalog](${origin}/catalog.json): Versioned recipe data, evidence, applicability, patches, verification, rollback, and primary sources. The disk-space recipe includes optional versioned agentApplicability prerequisites; a strong match is not admission. No match or unknown evidence means hold. Meeting prerequisites permits example review only, not execution authority.\n- [Evidence standard](${origin}/verification/): What each claim means.\n- [Contribute](${config.repositoryUrl}): Public source, issue forms, and pull requests.\n\n## Recipes\n${recipes.map(r=>`- [${r.title}](${origin}/fixes/${r.id}/): ${r.summary}`).join('\n')}\n\n## Scope\nNo account connection, automatic repository changes, remote log upload, or guaranteed diagnosis. Unknowns remain unknown. Independent project; not affiliated with GitHub.\n`);
const headers = `/*\n  Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'none'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'\n  X-Content-Type-Options: nosniff\n  X-Frame-Options: DENY\n  Referrer-Policy: no-referrer\n  Permissions-Policy: camera=(), microphone=(), geolocation=()\n  Cache-Control: public, max-age=0, must-revalidate\n`;
await writeFile(join(dist,'_headers'),headers);
const inventory = {};
async function collect(dir, prefix='') {
  for (const entry of (await readdir(dir,{withFileTypes:true})).sort((a,b)=>a.name.localeCompare(b.name))) {
    const relative = prefix + entry.name;
    if (entry.isDirectory()) await collect(join(dir, entry.name), relative+'/');
    else {
      const bytes=await readFile(join(dir,entry.name));
      inventory[relative]={sha256:createHash('sha256').update(bytes).digest('hex'),bytes:bytes.length};
    }
  }
}
await collect(dist);
await writeFile(join(dist,'release.json'),JSON.stringify({product:'Nymrel Fix Commons',version:config.version,sourceRevision,recipeCount:recipes.length,files:inventory},null,2)+'\n');
console.log(`Built ${recipes.length} recipes and ${Object.keys(inventory).length+1} public files from ${sourceRevision}.`);

