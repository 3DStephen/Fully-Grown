// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
// Review page for the render lab:  npm run lab:review  →  http://127.0.0.1:7788
// Per plant: every run as a row (one image per service), pick a favorite, score each image, edit the plant's
// description, regenerate (all services or one). Top: scoreboard per service. Everything is saved in out/<plant>/state.json.
import { IncomingMessage, ServerResponse, createServer } from 'node:http';
import { pathToFileURL } from 'node:url';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  PROVIDERS, ProviderId, REVIEW_PORT, isImageFile, isLocalHost, isLocalOrigin, isPlantId,
  listMeta, listPlants, loadEnv, loadProviders, loadState, loadStyle, outDir, plantDir, saveState, speciesIds,
} from './lib';
import { generate, splitByKey } from './generate';

/** What the handler reaches outside itself: tests swap these so nothing can call a paid service. */
export interface Deps { generate: typeof generate; env: () => Record<string, string | undefined> }
const realDeps: Deps = { generate, env: loadEnv };

const PORT = REVIEW_PORT, HOST = '127.0.0.1';       // this computer only: the page can spend money on the services
const MAX_BODY = 64 * 1024;
const SCORE_KEYS = ['species', 'clean', 'splat'];
let busy: string | null = null;      // plant being generated, so the page can show it

function snapshot() {
  const style = loadStyle();
  const plants = listPlants().map((id) => ({ id, state: loadState(id), runs: listMeta(id) }));
  const board: Record<string, { images: number; favorites: number; failed: number; cost: number; seconds: number; score: number; scored: number }> = {};
  for (const p of PROVIDERS) board[p] = { images: 0, favorites: 0, failed: 0, cost: 0, seconds: 0, score: 0, scored: 0 };
  for (const pl of plants) for (const m of pl.runs) {
    const b = board[m.provider]; b.cost += m.estCostUsd; b.seconds += m.seconds;
    if (m.error) { b.failed++; continue; }
    b.images++;
    if (pl.state.favorite === m.file) b.favorites++;
    const sc = pl.state.scores[m.file]; const vals = sc ? Object.values(sc).filter((v) => typeof v === 'number') as number[] : [];
    if (vals.length) { b.score += vals.reduce((a, c) => a + c, 0) / vals.length; b.scored++; }
  }
  return { style, plants, board, busy };
}

const page = () => `<!doctype html><meta charset="utf-8"><title>Render lab</title>
<style>
body{font:14px system-ui;margin:0;padding:16px 24px;color:#222;background:#fafafa}
h1{font-size:18px;margin:0 0 12px}h2{font-size:16px;margin:28px 0 6px}
table{border-collapse:collapse}td,th{padding:4px 10px;text-align:left;border-bottom:1px solid #ddd}
.plant{background:#fff;border:1px solid #ddd;border-radius:8px;padding:12px 16px;margin:14px 0}
textarea{width:100%;min-height:90px;font:13px/1.4 ui-monospace,monospace;box-sizing:border-box}
.row{display:flex;gap:12px;margin:10px 0;align-items:flex-start}.col{width:280px}
.col img{width:280px;height:280px;object-fit:contain;background:#ddd;border:3px solid transparent;border-radius:4px;cursor:zoom-in}
.col.fav img{border-color:#2a9d3a}.col .cap{font-size:12px;color:#555;display:flex;gap:6px;align-items:center;flex-wrap:wrap}
.err{color:#b00;font-size:12px;width:280px;height:280px;display:flex;align-items:center;padding:12px;box-sizing:border-box;background:#fff0f0}
button{font:inherit;padding:4px 10px;border:1px solid #999;border-radius:5px;background:#fff;cursor:pointer}button:hover{background:#eee}
button.primary{background:#2a9d3a;color:#fff;border-color:#2a9d3a}
input.score{width:34px}input.note{width:100%;font:inherit;box-sizing:border-box}
.busy{color:#b60;font-weight:600}.muted{color:#777}details summary{cursor:pointer;color:#555}
#zoom{position:fixed;inset:0;background:#000c;display:none;align-items:center;justify-content:center}#zoom img{max-width:96vw;max-height:96vh}
</style>
<h1>Render lab <span class="muted" id="hdr"></span></h1>
<div id="board"></div><div id="plants"></div>
<div id="zoom" onclick="this.style.display='none'"><img></div>
<script>
const P=${JSON.stringify(PROVIDERS)};
let D;
async function load(){D=await (await fetch('/api/state')).json();render();}
async function post(url,body){const r=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});if(!r.ok)alert(await r.text());await load();}
function esc(s){return String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]))}
function render(){
  document.getElementById('hdr').textContent='style v'+D.style.version+(D.busy?'  ·  generating '+D.busy+'…':'');
  if(D.busy)setTimeout(load,3000);
  let b='<table><tr><th>Service</th><th>Images</th><th>Favorites</th><th>Avg score</th><th>Failed</th><th>Avg s</th><th>Est. cost</th></tr>';
  for(const p of P){const x=D.board[p];b+='<tr><td>'+p+'</td><td>'+x.images+'</td><td><b>'+x.favorites+'</b></td><td>'+(x.scored?(x.score/x.scored).toFixed(1):'–')+'</td><td>'+x.failed+'</td><td>'+(x.images?(x.seconds/(x.images+x.failed)).toFixed(0):'–')+'</td><td>$'+x.cost.toFixed(2)+'</td></tr>';}
  document.getElementById('board').innerHTML=b+'</table>';
  let h='';
  for(const pl of D.plants){
    const s=pl.state, runs=[...new Set(pl.runs.map(m=>m.run))].sort((a,b)=>b-a);
    h+='<div class="plant"><h2>'+pl.id+(s.favorite?' <span class="muted">★ '+esc(s.favorite)+'</span>':'')+'</h2>';
    h+='<details><summary>Plant description (edit, then regenerate). The shared style comes from style.json.</summary><textarea id="subj-'+pl.id+'">'+esc(s.subject)+'</textarea></details>';
    h+='<div style="margin:8px 0;display:flex;gap:8px;align-items:center">'+(D.busy?'<span class="busy">working…</span>':
      '<button class="primary" onclick="gen(\\''+pl.id+'\\')">Regenerate, all services</button>'+P.map(p=>'<button onclick="gen(\\''+pl.id+'\\',\\''+p+'\\')">only '+p+'</button>').join('')+
      '<label><input type="checkbox" id="ref-'+pl.id+'" '+(s.favorite?'':'disabled')+'> use favorite as reference image</label>')+'</div>';
    for(const r of runs){
      const ms=pl.runs.filter(m=>m.run===r);
      h+='<div class="muted">run '+r+' · style v'+ms[0].styleVersion+(ms[0].referenceImage?' · ref '+esc(ms[0].referenceImage):'')+' · <span title="'+esc(ms[0].prompt)+'">prompt (hover)</span></div><div class="row">';
      for(const p of P){const m=ms.find(x=>x.provider===p);if(!m){h+='<div class="col"></div>';continue;}
        const sc=s.scores[m.file]||{};
        h+='<div class="col'+(s.favorite===m.file?' fav':'')+'">';
        h+=m.error?'<div class="err">'+esc(m.error)+'</div>':'<img src="/img/'+pl.id+'/'+m.file+'" onclick="zoom(this.src)">';
        h+='<div class="cap"><b>'+p+'</b> '+esc(m.model)+' '+m.seconds+'s'+(m.seed!=null?' seed '+m.seed:'')+(m.error?'':' <button onclick="fav(\\''+pl.id+'\\',\\''+m.file+'\\')">★</button>')+'</div>';
        if(!m.error){h+='<div class="cap">species <input class="score" type="number" min=1 max=5 value="'+(sc.species??'')+'" onchange="score(\\''+pl.id+'\\',\\''+m.file+'\\',\\'species\\',this.value)">'+
          ' clean <input class="score" type="number" min=1 max=5 value="'+(sc.clean??'')+'" onchange="score(\\''+pl.id+'\\',\\''+m.file+'\\',\\'clean\\',this.value)">'+
          ' splat <input class="score" type="number" min=1 max=5 value="'+(sc.splat??'')+'" onchange="score(\\''+pl.id+'\\',\\''+m.file+'\\',\\'splat\\',this.value)"></div>';
          h+='<input class="note" placeholder="note" value="'+esc(s.notes[m.file]||'')+'" onchange="note(\\''+pl.id+'\\',\\''+m.file+'\\',this.value)">';}
        h+='</div>';}
      h+='</div>';}
    h+='</div>';}
  document.getElementById('plants').innerHTML=h||'<p>No images yet. Run <code>npm run lab:generate -- reed_avocado</code> first.</p>';
}
function zoom(src){const z=document.getElementById('zoom');z.querySelector('img').src=src;z.style.display='flex';}
const fav=(plant,file)=>post('/api/state',{plant,favorite:file});
const score=(plant,file,k,v)=>post('/api/state',{plant,score:{file,key:k,value:v===''?null:Number(v)}});
const note=(plant,file,v)=>post('/api/state',{plant,note:{file,value:v}});
async function gen(plant,provider){
  const subject=document.getElementById('subj-'+plant).value, useRef=document.getElementById('ref-'+plant).checked;
  await post('/api/generate',{plant,provider,subject,useRef});
}
load();
</script>`;

export const handler = (deps: Deps = realDeps) => async (req: IncomingMessage, res: ServerResponse) => {
  const url = new URL(req.url ?? '/', 'http://x');
  const send = (code: number, body: string | Buffer, type = 'text/plain') => { res.writeHead(code, { 'Content-Type': type }); res.end(body); };
  try {
    // A page on another site, or a DNS name pointed at this computer, must not reach the API.
    if (!isLocalHost(req.headers.host)) return send(403, 'forbidden host');
    if (req.method === 'GET') {
      if (url.pathname === '/') return send(200, page(), 'text/html; charset=utf-8');
      if (url.pathname === '/api/state') return send(200, JSON.stringify(snapshot()), 'application/json');
      if (url.pathname.startsWith('/img/')) {
        const [, , plant, file, ...extra] = url.pathname.split('/');
        if (extra.length || !isPlantId(plant) || !isImageFile(file)) return send(404, 'no');
        const p = join(outDir, plant, file);
        return existsSync(p) ? send(200, readFileSync(p), 'image/png') : send(404, 'no');
      }
      return send(404, 'not found');
    }
    if (req.method !== 'POST') return send(405, 'method not allowed');
    if (!isLocalOrigin(req.headers.origin)) return send(403, 'forbidden origin');
    // JSON only: a cross-site form or a text/plain POST can't send this without a preflight, which is never answered.
    if ((req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase() !== 'application/json') return send(415, 'expected application/json');
    let body = '';
    req.setEncoding('utf8');            // chunks arrive as text, so a multi-byte character can't be split between two
    for await (const c of req) { body += c; if (body.length > MAX_BODY) return send(413, 'request too large'); }
    let b: any;
    try { b = JSON.parse(body); } catch { return send(400, 'bad JSON'); }
    if (!b || typeof b !== 'object' || !isPlantId(b.plant) || !speciesIds().includes(b.plant)) return send(400, 'unknown plant');
    if (url.pathname === '/api/state') {
      const s = loadState(b.plant);
      if ('favorite' in b) {
        if (b.favorite !== null && !isImageFile(b.favorite)) return send(400, 'bad favorite');
        s.favorite = s.favorite === b.favorite ? null : b.favorite;
      }
      if (b.score) {
        const { file, key, value } = b.score;
        if (!isImageFile(file) || !SCORE_KEYS.includes(key) || !(value === null || (Number.isInteger(value) && value >= 1 && value <= 5))) return send(400, 'bad score');
        s.scores[file] ??= {}; (s.scores[file] as any)[key] = value;
      }
      if (b.note) {
        if (!isImageFile(b.note.file) || typeof b.note.value !== 'string' || b.note.value.length > 2000) return send(400, 'bad note');
        s.notes[b.note.file] = b.note.value;
      }
      saveState(b.plant, s);
      return send(200, 'ok');
    }
    if (url.pathname === '/api/generate') {
      if (b.provider != null && b.provider !== '' && !PROVIDERS.includes(b.provider)) return send(400, 'unknown provider');
      if (b.subject != null && (typeof b.subject !== 'string' || b.subject.length > 4000)) return send(400, 'bad subject');
      // Say so now if no chosen service has a key, instead of starting a run that can only fail.
      const { ready, missing } = splitByKey(b.provider ? [b.provider as ProviderId] : [...PROVIDERS], deps.env(), loadProviders());
      if (!ready.length) return send(400, `No key for ${missing.join(', ')}: add one to scripts/render-lab/.env (see .env.example).`);
      if (busy) return send(409, `already generating ${busy}`);
      const s = loadState(b.plant);
      // The favorite becomes a file sent to a paid service, so it must be one of the lab's own images.
      const ref = b.useRef === true && isImageFile(s.favorite) ? join(plantDir(b.plant), s.favorite) : undefined;
      busy = b.plant;
      deps.generate({ plants: [b.plant], providerIds: b.provider ? [b.provider as ProviderId] : undefined, subjectOverride: b.subject || undefined, ref })
        .catch((e) => console.error(e)).finally(() => { busy = null; });
      return send(200, 'started');
    }
    send(404, 'not found');
  } catch (e: any) { send(500, String(e.message ?? e)); }
};

// Start the server only when this file is run itself, so tests can import the handler without opening a port.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  createServer(handler()).listen(PORT, HOST, () => console.log(`Render lab review: http://${HOST}:${PORT}  (this computer only)`));
}
