import { writeFile } from 'node:fs/promises';
import sharp from 'sharp';
import { chromium } from 'playwright';
import { renderHtml } from './template.js';
export { renderHtml } from './template.js';

export const WIDTH = 300, HEIGHT = 400;
export const COLORS = [[0,0,0],[255,255,255],[255,255,0],[255,0,0]];
const PIXELS = WIDTH * HEIGHT;

function bounded(value, max = 96) { return Array.from(String(value ?? '')).slice(0, max).join(''); }
export function formatSnapshotText(snapshot) {
  const battery = (snapshot.battery?.percent == null ? 'Battery: unknown' : `Battery: ${snapshot.battery.percent}%`) + (snapshot.battery?.ageMinutes == null ? '' : ` · ${snapshot.battery.ageMinutes} min old`);
  return [`${snapshot.demo === true ? 'DEMO DATA · ' : ''}${bounded(snapshot.updatedAt)}`, battery, '', ...snapshot.stops.slice(0,4).map(stop => [bounded(stop.name), ...Array.from({length:3}, (_, i) => { const d=stop.departures?.[i]; return d ? `${bounded(d.time,8)}  ${bounded(d.route,12)}  ${bounded(d.direction)}` : '—'; })].join('\n'))].join('\n');
}
export function quantize(raw) { if(raw.length!==PIXELS*3) throw new Error('RGB image must contain exactly 360000 bytes'); const out=Buffer.alloc(raw.length);for(let i=0;i<raw.length;i+=3){let best=0,dist=Infinity;for(let c=0;c<4;c++){const p=COLORS[c],d=(raw[i]-p[0])**2+(raw[i+1]-p[1])**2+(raw[i+2]-p[2])**2;if(d<dist){best=c;dist=d;}}out.set(COLORS[best],i);}return out; }
export function packBwry(raw) { if(raw.length!==PIXELS*3)throw new Error('RGB image must contain exactly 360000 bytes');const out=Buffer.alloc(30000);for(let i=0;i<PIXELS;i++){let best=0,dist=Infinity;for(let c=0;c<4;c++){const p=COLORS[c],j=i*3,d=(raw[j]-p[0])**2+(raw[j+1]-p[1])**2+(raw[j+2]-p[2])**2;if(d<dist){best=c;dist=d;}}out[i>>2]|=best<<(6-2*(i&3));}return out; }
export async function rotateClockwise(raw) { if(raw.length!==PIXELS*3)throw new Error('RGB image must contain exactly 360000 bytes');return sharp(raw,{raw:{width:300,height:400,channels:3}}).rotate(90).raw().toBuffer({resolveWithObject:true}); }
export function unpackBwry(frame) { if(frame.length!==30000)throw new Error('BWRY frame must contain exactly 30000 bytes');const out=Buffer.alloc(PIXELS*3);for(let i=0;i<PIXELS;i++){const c=(frame[i>>2]>>(6-2*(i&3)))&3;COLORS[c].forEach((v,k)=>out[i*3+k]=v);}return out; }
export async function render(snapshot,{pngPath,framePath,signal,deadline = Date.now() + 30000, launcher = chromium} = {}) {
  if(!snapshot||!Array.isArray(snapshot.stops)||snapshot.stops.length>4)throw new Error('snapshot.stops must contain zero to four stops');
  let browser, server, launch, connect, finished = false;
  const grace = promise => Promise.race([Promise.resolve(promise).catch(()=>{}), new Promise(r=>setTimeout(r,500))]);
  const kill = owned => {
    const child = owned?.process();
    if (!child?.pid || child.exitCode != null || child.signalCode != null) return;
    try { if (process.platform !== 'win32') process.kill(-child.pid, 'SIGKILL'); else child.kill('SIGKILL'); }
    catch { try { child.kill('SIGKILL'); } catch {} }
  };
  const closeServer = async owned => {
    const closed = await Promise.race([Promise.resolve().then(()=>owned.close()).then(()=>true,()=>false), new Promise(r=>setTimeout(()=>r(false),500))]);
    if (!closed) kill(owned);
  };
  const abort = new AbortController();
  const cancel = () => abort.abort();
  signal?.addEventListener('abort', cancel, {once:true});
  const timer = setTimeout(cancel, Math.max(0, deadline-Date.now()));
  const check = () => { if (signal?.aborted || abort.signal.aborted || Date.now() >= deadline) throw Error('timeout'); };
  const bounded = async promise => {
    check();
    let onAbort;
    try { const result = await Promise.race([promise, new Promise((_,reject) => { onAbort=()=>reject(Error('timeout')); abort.signal.addEventListener('abort',onAbort,{once:true}); })]); check(); return result; }
    finally { abort.signal.removeEventListener('abort',onAbort); }
  };
  try {
    check();
    launch=launcher.launchServer({headless:true,args:['--disable-lcd-text'],timeout:Math.max(1,deadline-Date.now())});
    launch=launch.then(owned=>{ if (finished) void closeServer(owned); else server=owned; return owned; });
    await bounded(launch);
    connect=launcher.connect(server.wsEndpoint(),{timeout:Math.max(1,deadline-Date.now())});
    connect=connect.then(connection=>{ if (finished) void grace(Promise.resolve().then(()=>connection.close())); else browser=connection; return connection; });
    await bounded(connect); const page=await bounded(browser.newPage({viewport:{width:WIDTH,height:HEIGHT},deviceScaleFactor:1}));
    await bounded(page.setContent(renderHtml(snapshot),{waitUntil:'load'}));
    const raw=await bounded(page.screenshot({type:'png'})); const {data,info}=await bounded(sharp(raw).removeAlpha().raw().toBuffer({resolveWithObject:true}));
    if(info.width!==WIDTH||info.height!==HEIGHT)throw new Error(`Renderer returned ${info.width}x${info.height}`);
    const exact=quantize(data), png=await bounded(sharp(exact,{raw:{width:WIDTH,height:HEIGHT,channels:3}}).png().toBuffer());
    const rotated=await bounded(rotateClockwise(exact)),frame=packBwry(rotated.data);
    check(); await writeFile(pngPath,png,{signal:abort.signal}); check(); await writeFile(framePath,frame,{signal:abort.signal}); check();
    return {pngPath,framePath,width:WIDTH,height:HEIGHT,frameBytes:frame.length,png,frame};
  } catch(error) {
    if(error.message?.includes('Executable doesn\'t exist')) throw new Error('Playwright Chromium is unavailable. Install it with npx playwright install chromium.',{cause:error});
    throw error;
  } finally {
    clearTimeout(timer); signal?.removeEventListener('abort',cancel);
    finished = true;
    await Promise.all([browser && grace(Promise.resolve().then(()=>browser.close())), server && closeServer(server)]);
  }
}
