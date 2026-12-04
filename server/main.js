import http from 'node:http';
import { readFile, writeFile, rename, unlink, mkdir } from 'node:fs/promises';
import { createHash, timingSafeEqual, randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { ConfigStore } from './config.js';
import { fetchSnapshot, searchStops, stopOptions } from './transport.js';
import { loadBotConfig, runBot, telegramConfigured } from './bot.js';
import { createDeviceConnectionInfo, parseAdvertisedBaseUrl } from './connection-info.js';
import { render } from '../renderer/index.js';
import { readSecret } from './secrets.js';

export function createServer(options = {}) {
  const dir = options.dataDir ?? process.env.DATA_DIR ?? './data';
  const store = options.store ?? new ConfigStore(join(dir, 'config.json'));
  const fetcher = options.fetchSnapshot ?? fetchSnapshot, renderer = options.render ?? render;
  const tokenFile = options.tokenFile ?? process.env.DEVICE_TOKEN_FILE;
  const timeoutMs = options.timeoutMs ?? 30000, providerMs = options.providerMs ?? 10000;
  const controller = new AbortController();
  let renderDone, renderWaiting = false, botFailed = false, botPromise;
  const active = new Set();
  const telemetryFile = join(dir, 'battery.json');
  async function battery() {
    try { const t = JSON.parse(await readFile(telemetryFile, 'utf8')); if (!Number.isFinite(t.receivedAt) || t.receivedAt > Date.now() || !Number.isInteger(t.percent) || t.percent < 0 || t.percent > 100) return null; return {percent:t.percent, ageMinutes:Math.floor((Date.now()-t.receivedAt)/60000)}; } catch { return null; }
  }
  async function snapshot(config, args = {}) { return fetcher(config, {...args, battery:Object.hasOwn(args,'battery') ? args.battery : await battery()}); }
  async function limitedRender(s, paths = {}) {
    const deadline = paths.deadline ?? Date.now()+30000;
    const signal = paths.signal ? AbortSignal.any([controller.signal, paths.signal]) : controller.signal;
    const check = () => { if (signal.aborted || Date.now() >= deadline) throw Error('timeout'); };
    check();
    if (renderWaiting) throw Error('busy');
    if (renderDone) {
      renderWaiting = true;
      let timeout, cancel;
      try {
        await Promise.race([renderDone, new Promise((_, reject) => {
          cancel = () => reject(Error('timeout'));
          signal.addEventListener('abort', cancel, {once:true});
          timeout = setTimeout(cancel, Math.max(0, deadline-Date.now()));
        })]);
        check();
      } finally {
        clearTimeout(timeout);
        signal.removeEventListener('abort', cancel);
        renderWaiting = false;
      }
    }
    const {promise, resolve} = Promise.withResolvers();
    renderDone = promise;
    try { return await renderer(s, {...paths, signal, deadline}); }
    finally { renderDone = undefined; resolve(); }
  }
  const server = http.createServer(async (req, res) => {
    const error = (status, code) => { if (!res.destroyed && !res.headersSent) res.writeHead(status, {'content-type':'application/json', 'cache-control':'no-store'}).end(JSON.stringify({error:code})); };
    let url;
    try { url = new URL(req.url, 'http://localhost'); }
    catch { error(400,'invalid_input'); return; }
    if (req.method === 'GET' && url.pathname === '/healthz' && !url.search) { res.writeHead(botFailed ? 503 : 200, {'content-type':'application/json'}).end(JSON.stringify({status:botFailed?'unhealthy':'ok'})); return; }
    if (req.method !== 'GET' || url.pathname !== '/v1/frame') { error(404,'not_found'); return; }
    let token;
    try { token = await readSecret('DEVICE_TOKEN',tokenFile); if (!token || /\s/.test(token)) throw Error(); } catch { error(503,'configuration_unavailable'); return; }
    const expected = Buffer.from(`Bearer ${token}`), supplied = Buffer.from(req.headers.authorization ?? '');
    if (supplied.length !== expected.length || !timingSafeEqual(supplied,expected)) { error(401,'unauthorized'); return; }
    const values = {};
    for (const [k,v] of url.searchParams) {
      if (!['battery_mv','battery_percent'].includes(k) || k in values || !/^\d+$/.test(v) || !Number.isSafeInteger(Number(v)) || (k === 'battery_mv' ? Number(v)<2500 || Number(v)>5000 : Number(v)>100)) { error(400,'invalid_input'); return; }
      values[k] = Number(v);
    }
    const abort = new AbortController();
    const disconnected = () => { if (!res.writableEnded) abort.abort(); };
    const shutdown = () => abort.abort();
    controller.signal.addEventListener('abort',shutdown,{once:true});
    if (controller.signal.aborted) abort.abort();
    const expires = Date.now()+timeoutMs;
    const check = () => { if (abort.signal.aborted || Date.now() >= expires) throw Error('timeout'); };
    res.on('close',disconnected);
    let timer, providerTimer, paths;
    try {
      const deadline = new Promise((_,reject) => { timer=setTimeout(() => { abort.abort(); reject(Error('timeout')); },timeoutMs); });
      const work = (async () => {
        check(); await mkdir(dir,{recursive:true}); check();
        const record = {receivedAt:Date.now(), mv:values.battery_mv ?? null, percent:values.battery_percent ?? null};
        const tmp = `${telemetryFile}.${randomUUID()}.tmp`;
        try { check(); await writeFile(tmp,JSON.stringify(record),{mode:0o600,flag:'wx',signal:abort.signal}); check(); await rename(tmp,telemetryFile); check(); } finally { await unlink(tmp).catch(()=>{}); }
        let config; try { config=await store.read(); } catch { throw Error('configuration'); }
        check();
        const providerDeadline = new Promise((_,reject) => { providerTimer=setTimeout(()=>{abort.abort(); reject(Error('provider_timeout'));},providerMs); });
        let s; try { s=await Promise.race([snapshot(config,{battery:record.percent === null ? null : {percent:record.percent,ageMinutes:0},signal:abort.signal}),providerDeadline]); } catch(e) { if (e.message === 'provider_timeout' || e.message === 'Provider timeout') throw Error('provider_timeout'); throw Error('provider'); } finally { clearTimeout(providerTimer); }
        if (!Number.isSafeInteger(s.fetchedAt) || s.fetchedAt < 0) throw Error('provider');
        if (abort.signal.aborted) throw Error('timeout');
        const base=join(tmpdir(),`nwsppr-${randomUUID()}`); paths={pngPath:base+'.png',framePath:base+'.bin'};
        try { await limitedRender(s,{...paths,signal:abort.signal,deadline:expires}); if (abort.signal.aborted) throw Error('timeout'); const frame=await readFile(paths.framePath); if (frame.length !== 30000) throw Error('render'); return {frame,s}; }
        finally { await Promise.all(Object.values(paths).map(p=>unlink(p).catch(()=>{}))); }
      })();
      active.add(work); work.finally(()=>active.delete(work)).catch(()=>{});
      const {frame,s}=await Promise.race([work,deadline]);
      if (!res.destroyed) res.writeHead(200,{'content-type':'application/octet-stream','content-length':frame.length,'x-frame-format':'bwry2bpp-v1','x-frame-sha256':createHash('sha256').update(frame).digest('hex'),'x-snapshot-time':String(s.fetchedAt),'cache-control':'no-store'}).end(frame);
    } catch(e) { const code=e.message; if(code==='configuration') error(503,'configuration_unavailable'); else if(code==='busy') error(503,'busy'); else if(code==='provider_timeout'||code==='timeout') error(504,'timeout'); else if(code==='provider') error(502,'provider_failure'); else error(503,'render_unavailable'); }
    finally { clearTimeout(timer); clearTimeout(providerTimer); res.off('close',disconnected); controller.signal.removeEventListener('abort',shutdown); }
  });
  server.startBot = botConfig => {
    if (!telegramConfigured()) return;
    const bot = options.runBot ?? runBot;
    const getDeviceConnectionInfo = options.getDeviceConnectionInfo ?? createDeviceConnectionInfo({baseUrl:options.devicePublicBaseUrl ?? process.env.DEVICE_PUBLIC_BASE_URL,tokenFile});
    botPromise = Promise.resolve().then(()=>bot({dataDir:dir,botConfig,store,fetchSnapshot:snapshot,searchStops,stopOptions,render:limitedRender,getDeviceConnectionInfo,signal:controller.signal})).then(()=>{if(!controller.signal.aborted) botFailed=true;},()=>{if(!controller.signal.aborted) botFailed=true;});
  };
  server.stop = async () => { controller.abort(); await new Promise(resolve=>server.listening ? server.close(resolve) : resolve()); await Promise.allSettled([...active,botPromise].filter(Boolean)); };
  return server;
}
export async function start(options = {}) {
  const dir=options.dataDir ?? process.env.DATA_DIR ?? './data';
  const token = await readSecret('DEVICE_TOKEN', options.tokenFile);
  if (!/^[\x21-\x7e]{1,255}$/.test(token)) throw Error('Invalid device token');
  await readSecret('HSL_API_KEY');
  const botConfig = telegramConfigured() ? await loadBotConfig(dir) : undefined;
  const baseUrl = options.devicePublicBaseUrl ?? process.env.DEVICE_PUBLIC_BASE_URL;
  if (botConfig && (baseUrl !== undefined || process.env.TELEGRAM_OWNER !== undefined)) parseAdvertisedBaseUrl(baseUrl);
  await mkdir(dir,{recursive:true});
  if (!options.store) { const path=join(dir,'config.json'); const initial=await new ConfigStore(path).read(); try { await writeFile(path,JSON.stringify(initial),{mode:0o600,flag:'wx'}); } catch(e) { if(e.code !== 'EEXIST') throw e; } }
  const server=createServer(options); await new Promise((resolve,reject)=>server.once('error',reject).listen(options.port ?? Number(process.env.PORT || 8088),options.host ?? '0.0.0.0',resolve)); server.startBot(botConfig); return server;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  start().then(server=>{ for(const sig of ['SIGINT','SIGTERM']) process.once(sig,()=>server.stop().then(()=>process.exit(0))); }).catch(()=>{ console.error('Server startup failed'); process.exitCode=1; });
}
