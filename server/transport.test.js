import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rm,chmod} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fetchSnapshot,searchStops,stopOptions} from './transport.js';
import {ConfigStore,defaults} from './config.js';

test('provider filters, times, empty results and errors', async () => {
 const dir=await mkdtemp(join(tmpdir(),'nwsppr-')); const oldFetch=globalThis.fetch, oldKey=process.env.HSL_API_KEY_FILE;
 try {
  process.env.HSL_API_KEY_FILE=join(dir,'key'); await writeFile(process.env.HSL_API_KEY_FILE,'test');
  const base=Math.floor(Date.now()/1000)+60;
  const group=(route,id,times)=>({pattern:{route:{shortName:route},directionId:id,headsign:'Terminal'},stoptimes:times});
  const t=(offset,extra={})=>({serviceDay:base,realtimeDeparture:offset,scheduledDeparture:offset,realtime:true,realtimeState:'UPDATED',...extra});
  let result={s0:{gtfsId:'HSL:1',code:'H1',name:'Stop',stoptimesForPatterns:[group('5',0,[t(400),t(100,{realtimeState:'CANCELED'})]),group('5T',1,[t(200,{realtimeDeparture:null,realtime:false})]),group('5H',1,[t(300)]),group('50',1,[t(1)])]}};
  globalThis.fetch=async()=>({ok:true,json:async()=>({data:result})});
  const stop={gtfsId:'HSL:1',code:'H1',name:'Stop',routes:['5','5T','5H'],directions:['1'],labels:{'1':'Centre'}};
  let snap=await fetchSnapshot({stops:[stop]});
  assert.deepEqual(snap.stops[0].departures.map(x=>x.route),['5T','5H']);
  assert.equal(snap.stops[0].departures[0].direction,'Centre'); assert.equal(snap.stops[0].departures[0].realtime,false);
  stop.routes=[]; assert.deepEqual((await fetchSnapshot({stops:[stop]})).stops[0].departures,[]);
  stop.routes=['5']; stop.directions=[];
  for (const epoch of [Date.UTC(2027,2,28,0,30)/1000,Date.UTC(2027,2,28,1,30)/1000,Date.UTC(2027,0,1,22,30)/1000]) {
   const now=Date.now; Date.now=()=> (epoch-1)*1000;
   try { result.s0.stoptimesForPatterns=[group('5',0,[{...t(0),serviceDay:epoch}])]; const row=(await fetchSnapshot({stops:[stop]})).stops[0].departures[0]; assert.equal(row.time,new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Helsinki',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(epoch*1000))); } finally {Date.now=now;}
  }
  result={stops:[{gtfsId:'HSL:1',code:'H0291',name:'Stop'}]}; assert.equal((await searchStops('H0291')).length,1);
  result={stop:{gtfsId:'HSL:1',code:'H1',name:'Stop',patterns:[{directionId:1,headsign:'Centre',route:{shortName:'5T'}}]}}; assert.deepEqual((await stopOptions('HSL:1')).directions,[{id:'1',label:'Centre',route:'5T'}]);
  globalThis.fetch=async()=>{throw Error('secret URL');}; await assert.rejects(fetchSnapshot({stops:[stop]}),/^Error: Provider failure$/);
 } finally {globalThis.fetch=oldFetch; if(oldKey===undefined) delete process.env.HSL_API_KEY_FILE; else process.env.HSL_API_KEY_FILE=oldKey; await rm(dir,{recursive:true,force:true});}
});
test('atomic configuration and stale revisions',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'nwsppr-')); try {
  const path=join(dir,'config.json'), store=new ConfigStore(path); const initial=await store.read(); assert.equal(initial.stops.length,3);
  const saved=await store.save({stops:[]},0); assert.equal(saved.revision,1);
  const outcomes=await Promise.allSettled([store.save({stops:defaults},1),new ConfigStore(path).save({stops:[]},1)]); assert.equal(outcomes.filter(x=>x.status==='fulfilled').length,1);
  await assert.rejects(store.save({stops:[]},1),/Stale/);
  const before=await store.read(); await assert.rejects(store.save({stops:[{...defaults[0],name:'<bad>'}]},before.revision)); assert.deepEqual(await store.read(),before);
  await chmod(dir,0o500); try { await assert.rejects(store.save({stops:[]},before.revision)); } finally { await chmod(dir,0o700); } assert.deepEqual(await store.read(),before);
 } finally {await rm(dir,{recursive:true,force:true});}
});

test('four-stop config persists custom labels and rejects a fifth or oversized label',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'nwsppr-labels-'));
 try {
  const store=new ConfigStore(join(dir,'config.json'));
  const stops=Array.from({length:4},(_,i)=>({...defaults[0],gtfsId:`HSL:${i}`,displayLabel:i===3?'Toward home':'😀'.repeat(20)}));
  await store.save({stops},0);assert.deepEqual((await store.read()).stops,stops);
  await assert.rejects(store.save({stops:[...stops,{...defaults[0],gtfsId:'HSL:4'}]},1),/Invalid stops/);
  await assert.rejects(store.save({stops:[{...stops[0],displayLabel:'x'.repeat(21)}]},1),/Invalid stop label/);
  assert.equal((await store.read()).revision,1);
 } finally {await rm(dir,{recursive:true,force:true});}
});

test('next stop comes from shown departures; ambiguous or terminal patterns do not invent one',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'nwsppr-next-')),oldFetch=globalThis.fetch,oldKey=process.env.HSL_API_KEY_FILE;
 try {
  process.env.HSL_API_KEY_FILE=join(dir,'key');await writeFile(process.env.HSL_API_KEY_FILE,'fake');
  const base=Math.floor(Date.now()/1000)+60;
  const group=(next,offset)=>({pattern:{route:{shortName:'5'},directionId:0,headsign:'Terminal',stops:[{gtfsId:'HSL:1',name:'Same'},...(next?[{gtfsId:'HSL:2',name:next}]:[])]},stoptimes:[{serviceDay:base,realtimeDeparture:offset,realtime:true}]});
  let groups=[group('Ruoholahti',0),group('Ruoholahti',60),group('Crusellinsilta',120)];
  globalThis.fetch=async()=>({ok:true,json:async()=>({data:Object.fromEntries([0,1,2,3].map(i=>[`s${i}`,{gtfsId:`HSL:${i+1}`,code:`H${i}`,name:'Same',stoptimesForPatterns:groups}]))})});
  const stop={gtfsId:'HSL:1',routes:['5'],directions:[],labels:{},displayLabel:'Toward home'};
  const config={stops:[stop]};
  let snap=await fetchSnapshot(config);assert.equal(snap.stops[0].nextStop,null);assert.equal(snap.stops[0].displayLabel,'Toward home');
  snap=await fetchSnapshot({stops:Array.from({length:4},(_,i)=>({...stop,gtfsId:`HSL:${i+1}`}))});
  assert.equal(snap.stops[0].nextStop,'Ruoholahti');assert.equal(snap.stops[0].departures.length,3);
  groups=[group(null,0)];snap=await fetchSnapshot(config);assert.equal(snap.stops[0].nextStop,null);
  groups=[group('Ruoholahti',0)];snap=await fetchSnapshot(config);assert.equal(snap.stops[0].nextStop,'Ruoholahti');
 } finally {globalThis.fetch=oldFetch;if(oldKey===undefined)delete process.env.HSL_API_KEY_FILE;else process.env.HSL_API_KEY_FILE=oldKey;await rm(dir,{recursive:true,force:true});}
});
