import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import net from 'node:net';
import { createHash } from 'node:crypto';
import { setImmediate } from 'node:timers/promises';
import { createServer, start } from './main.js';

async function fixture(extra={}) {
  const dir=await mkdtemp(join(tmpdir(),'nwsppr-test-')), token=join(dir,'token'); await writeFile(token,'secret');
  const server=createServer({dataDir:dir,tokenFile:token,store:{read:async()=>({stops:[]})},fetchSnapshot:async(_c,{battery})=>({fetchedAt:123,battery,stops:[]}),render:async(_s,{framePath,pngPath})=>{await writeFile(framePath,Buffer.alloc(30000,42));await writeFile(pngPath,'png');},...extra});
  await new Promise(r=>server.listen(0,'127.0.0.1',r)); const base=`http://127.0.0.1:${server.address().port}`;
  return {dir,server,request:(path,auth=true)=>fetch(base+path,{headers:auth?{authorization:'Bearer secret'}:{}}),close:async()=>{await server.stop();await rm(dir,{recursive:true,force:true});}};
}
test('authentication, validation, frame metadata and telemetry',async()=>{
  const f=await fixture(); try {
    assert.equal((await f.request('/v1/frame',false)).status,401);
    for(const q of ['battery_percent=101','battery_mv=2499','battery_mv=3000&battery_mv=3001','x=1']) assert.equal((await f.request('/v1/frame?'+q)).status,400);
    const r=await f.request('/v1/frame?battery_percent=43&battery_mv=3700'), body=Buffer.from(await r.arrayBuffer());
    assert.equal(r.status,200); assert.equal(body.length,30000); assert.equal(r.headers.get('x-frame-format'),'bwry2bpp-v1'); assert.equal(r.headers.get('x-snapshot-time'),'123'); assert.equal(r.headers.get('x-frame-sha256'),createHash('sha256').update(body).digest('hex'));
    const t=JSON.parse(await readFile(join(f.dir,'battery.json'))); assert.equal(t.percent,43); assert.equal(t.mv,3700); assert.ok(Date.now()-t.receivedAt<5000);
    assert.equal((await f.request('/healthz',false)).status,200);
  } finally { await f.close(); }
});
test('failures and deadline abort provider',async()=>{
  let aborted=false; const f=await fixture({providerMs:20,fetchSnapshot:(_c,{signal})=>new Promise((_r,reject)=>signal.addEventListener('abort',()=>{aborted=true;reject(Error('aborted'));}))});
  try { assert.equal((await f.request('/v1/frame')).status,504); assert.ok(aborted); } finally {await f.close();}
  const bad=await fixture({render:async(_s,{framePath})=>writeFile(framePath,'short')}); try {assert.equal((await bad.request('/v1/frame')).status,503);} finally {await bad.close();}
});
test('bot snapshot uses persisted battery age',async()=>{
  let captured, done; const ready=new Promise(r=>done=r); const f=await fixture({runBot:async({fetchSnapshot})=>{captured=await fetchSnapshot({stops:[]}); done();}});
  try { await writeFile(join(f.dir,'battery.json'),JSON.stringify({percent:23,receivedAt:Date.now()-120000})); process.env.TELEGRAM_BOT_TOKEN_FILE='test'; f.server.startBot(); await ready; assert.equal(captured.battery.percent,23); assert.ok(captured.battery.ageMinutes>=2); } finally {delete process.env.TELEGRAM_BOT_TOKEN_FILE;await f.close();}
});
test('bot connection provider uses advertised port and current frame token',{timeout:5000},async()=>{
  let done, captured;
  const ready=new Promise(r=>done=r);
  const previous=process.env.TELEGRAM_BOT_TOKEN_FILE;
  const f=await fixture({devicePublicBaseUrl:'http://192.168.100.22:9000/',runBot:async({getDeviceConnectionInfo})=>{captured=await getDeviceConnectionInfo();done();}});
  try {
    process.env.TELEGRAM_BOT_TOKEN_FILE='test';
    await writeFile(join(f.dir,'token'),'current+token\n');
    f.server.startBot(); await ready;
    assert.equal(captured,'http://192.168.100.22:9000/?token=current%2Btoken');
  } finally {
    if(previous===undefined)delete process.env.TELEGRAM_BOT_TOKEN_FILE;else process.env.TELEGRAM_BOT_TOKEN_FILE=previous;
    await f.close();
  }
});

test('malformed request target does not crash server',async()=>{
  const f=await fixture(); try {
    const response=await new Promise((resolve,reject)=>{const socket=net.connect(f.server.address().port,'127.0.0.1',()=>socket.write('GET //[ HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n')); let data=''; socket.on('data',chunk=>data+=chunk); socket.on('end',()=>resolve(data)); socket.on('error',reject);});
    assert.match(response,/^HTTP\/1.1 400/); assert.equal((await f.request('/healthz',false)).status,200);
  } finally {await f.close();}
});
test('timed out render cleans up before next request',async()=>{
  let calls=0, cleaned=false;
  const f=await fixture({timeoutMs:1000,render:async(_s,{signal,framePath,pngPath})=>{if(++calls===1){await new Promise(r=>signal.addEventListener('abort',r,{once:true})); await new Promise(r=>setTimeout(r,20)); cleaned=true; throw Error('timeout');} assert.ok(cleaned); await writeFile(framePath,Buffer.alloc(30000)); await writeFile(pngPath,'png');}});
  try {assert.equal((await f.request('/v1/frame')).status,504); await new Promise(r=>setTimeout(r,100)); assert.equal((await f.request('/v1/frame')).status,200);} finally {await f.close();}
});

test('client disconnect cancels render and releases the next request',async()=>{
  let calls=0, started, cleaned=false, late=false; const ready=new Promise(r=>started=r);
  const f=await fixture({render:async(_s,{signal,framePath,pngPath})=>{if(++calls===1){started(); await new Promise(r=>signal.addEventListener('abort',r,{once:true})); cleaned=true; return;} assert.ok(cleaned); await writeFile(framePath,Buffer.alloc(30000)); await writeFile(pngPath,'png');}});
  try {
    const socket=net.connect(f.server.address().port,'127.0.0.1',()=>socket.write('GET /v1/frame?battery_percent=37 HTTP/1.1\r\nHost: localhost\r\nAuthorization: Bearer secret\r\n\r\n'));
    socket.on('data',()=>{late=true;}); await ready; socket.destroy();
    for(let i=0;i<100&&!cleaned;i++) await new Promise(r=>setTimeout(r,10));
    assert.ok(cleaned); assert.equal(late,false); assert.equal(JSON.parse(await readFile(join(f.dir,'battery.json'))).percent,37); assert.equal((await f.request('/v1/frame')).status,200);
  } finally {await f.close();}
});

test('environment device token authenticates frames and supplies connection info', async t => {
  const prior = process.env.DEVICE_TOKEN;
  process.env.DEVICE_TOKEN = 'secret';
  t.after(() => { if (prior === undefined) delete process.env.DEVICE_TOKEN; else process.env.DEVICE_TOKEN = prior; });
  const f = await fixture({tokenFile:'/nonexistent/file'});
  try {
    assert.equal((await f.request('/v1/frame')).status,200);
    assert.equal((await f.request('/v1/frame',false)).status,401);
  } finally { await f.close(); }
});

test('one frame waits for an active render within its deadline', async t => {
  const preview=Promise.withResolvers(), release=Promise.withResolvers(), fetched=Promise.withResolvers();
  const previous=process.env.TELEGRAM_BOT_TOKEN;
  process.env.TELEGRAM_BOT_TOKEN='synthetic';
  t.after(() => { if(previous===undefined) delete process.env.TELEGRAM_BOT_TOKEN; else process.env.TELEGRAM_BOT_TOKEN=previous; });
  let calls=0;
  const f=await fixture({
    runBot:async({render})=>{preview.resolve(render);await render({});},
    fetchSnapshot:async()=>{fetched.resolve();return {fetchedAt:123,stops:[]};},
    render:async(_snapshot,{framePath})=>{
      if(++calls===1) { await release.promise; return; }
      await writeFile(framePath,Buffer.alloc(30000));
    }
  });
  try {
    f.server.startBot();
    const renderPreview=await preview.promise;
    const cancel=new AbortController();
    const cancelled=renderPreview({}, {signal:cancel.signal});
    cancel.abort();
    await assert.rejects(cancelled,/timeout/);
    await assert.rejects(renderPreview({}, {deadline:Date.now()+25}),/timeout/);
    const frame=f.request('/v1/frame');
    await fetched.promise;
    await setImmediate();
    assert.equal(calls,1);
    await assert.rejects(renderPreview({}),/busy/);
    release.resolve();
    assert.equal((await frame).status,200);
    assert.equal(calls,2);
  } finally {release.resolve();await f.close();}
});

test('startup checks required settings before serving, and permits HTTP-only operation', async t => {
  const prior = process.env;
  const dataDir = await mkdtemp(join(tmpdir(), 'nwsppr-startup-'));
  t.after(() => { process.env = prior; return rm(dataDir, {recursive:true, force:true}); });
  const settings = {
    DEVICE_TOKEN:'example', HSL_API_KEY:'synthetic', TELEGRAM_BOT_TOKEN:'synthetic',
    TELEGRAM_OWNER:'@example', DEVICE_PUBLIC_BASE_URL:'http://192.0.2.1:8088/'
  };
  const options = {dataDir, host:'127.0.0.1', port:0, runBot:async () => {}};
  for (const key of Object.keys(settings)) {
    process.env = {...settings, [key]:''};
    await assert.rejects(start(options));
  }
  const fileSettings = {};
  for (const [name, value] of Object.entries({
    DEVICE_TOKEN:'example', HSL_API_KEY:'synthetic', TELEGRAM_BOT_TOKEN:'synthetic', TELEGRAM_OWNER_ID:'123456789'
  })) {
    const path = join(dataDir, name);
    await writeFile(path, value, {mode:0o600});
    fileSettings[name + '_FILE'] = path;
  }
  for (const config of [settings, fileSettings, {DEVICE_TOKEN:'example', HSL_API_KEY:'synthetic'}]) {
    process.env = {...config};
    const server = await start(options);
    try { assert.ok(server.listening); } finally { await server.stop(); }
  }
});
