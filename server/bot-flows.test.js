import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ConfigStore } from './config.js';
import { runBot } from './bot.js';

const owner = 234567890;
const message = (id, text, from = owner) => ({ update_id:id, message:{ chat:{id:owner,type:'private'}, from:{id:from}, text } });
const callback = (id, data, from = owner) => typeof data === 'function' ? markup => callback(id, data(markup), from) : ({ update_id:id, callback_query:{id:String(id),from:{id:from},message:{chat:{id:owner,type:'private'}},data} });
const keys = markup => markup?.inline_keyboard?.flatMap(row=>row).map(x=>[x.text,x.callback_data]) ?? [];

async function setup(t, {stops, searchStops, stopOptions} = {}) {
  const dir=await mkdtemp(join(tmpdir(),'bot-flows-')), secrets=join(dir,'secrets'), data=join(dir,'data');
  await mkdir(secrets); await mkdir(data); const token=join(secrets,'token'), ownerFile=join(secrets,'owner');
  await writeFile(token,'fake-token'); await writeFile(ownerFile,String(owner));
  const old={...process.env}; process.env.TELEGRAM_BOT_TOKEN_FILE=token; process.env.TELEGRAM_OWNER_ID_FILE=ownerFile; process.env.DATA_DIR=data;
  t.after(async()=>{process.env=old;await rm(dir,{recursive:true,force:true});});
  const store=new ConfigStore(join(data,'config.json'));
  if(stops) await store.save({stops},0);
  return {dir,data,store,searchStops:searchStops??(async()=>[]),stopOptions:stopOptions??(async id=>({gtfsId:id,code:'H0291',name:'Kaapelitehdas',routes:['5','5T','5H'],directions:[{id:'d5',route:'5',label:'Keskusta'},{id:'d5t',route:'5T',label:'Munkkiniemi'}]}))};
}

async function drive(t, env, makeUpdates, {restart=false}={}) {
  const sent=[], calls=[], effects={fetch:0,search:0,options:0,save:0,render:0};
  const realSave=env.store.save.bind(env.store); env.store.save=async(...args)=>{effects.save++;return realSave(...args);};
  let sentIndex=0, lastMarkup;
  const ctrl=new AbortController(); let poll=0;
  const transport=async(url,opt)=>{
    const method=url.split('/').pop(), body=method==='sendPhoto'?{}:JSON.parse(opt.body); calls.push({method,body});
    if(method==='getUpdates'){
      const batch=await makeUpdates(poll++,lastMarkup);
      if(poll>makeUpdates.count) queueMicrotask(()=>ctrl.abort());
      return{ok:true,json:async()=>({ok:true,result:batch})};
    }
    if(method==='sendMessage'||method==='answerCallbackQuery'){
      const state=JSON.parse(await readFile(join(env.data,'telegram-offset.json'),'utf8'));
      const currentUpdate=makeUpdates.currentId;
      assert.ok(state.offset>=currentUpdate+1,'offset must be persisted before message side effects');
      if(method==='sendMessage'){sent.push(body); lastMarkup=body.reply_markup;}
    }
    return{ok:true,json:async()=>({ok:true,result:true})};
  };
  const run=()=>runBot({store:env.store,fetchSnapshot:async c=>{effects.fetch++;return{updatedAt:'12:00',battery:null,stops:[]};},searchStops:async q=>{effects.search++;return env.searchStops(q);},stopOptions:async id=>{effects.options++;return env.stopOptions(id);},render:async()=>{effects.render++;},signal:ctrl.signal,fetch:transport});
  if(restart){await run();} else await run();
  return {sent,calls,effects};
}

function flow(updates) {
  const fn=async(i,markup)=>{const item=updates[i];if(!item)return[];let u=item;if(typeof item==='function')u=await item(markup);fn.currentId=u.update_id;return[u];};
  fn.count=updates.length+1;return fn;
}
function choose(label){return (markup)=>{const item=keys(markup).find(([text])=>text.includes(label));assert.ok(item,`menu has ${label}`);return item[1];};}

test('route toggles preserve other filters; direction and label edits use provider choices',async t=>{
  const e=await setup(t,{stops:[{gtfsId:'HSL:1201403',code:'H0291',name:'Kaapelitehdas',routes:['5','5H'],directions:[],labels:{}}]});
  const updates=[message(1,'Stops'),callback(2,choose('Routes H0291')),callback(3,choose('5T')),message(4,'Stops'),callback(5,choose('Directions H0291')),callback(6,choose('5T Munkkiniemi')),message(7,'Stops'),callback(8,choose('Labels H0291')),callback(9,choose('5T Munkkiniemi')),message(10,'My label')];
  const r=await drive(t,e,flow(updates)); const c=await e.store.read();
  assert.deepEqual(c.stops[0],{gtfsId:'HSL:1201403',code:'H0291',name:'Kaapelitehdas',routes:['5','5H','5T'],directions:['d5t'],labels:{d5t:'My label'}});
  assert.equal(c.revision,4); assert.equal(r.effects.options,3);
});

test('cancel keeps stop; confirmation removes it, and fifth selection replaces',async t=>{
  const stops=[0,1,2,3].map(i=>({gtfsId:`id${i}`,code:`H${i}`,name:`Stop ${i}`,routes:['5'],directions:[],labels:{}}));
  const e=await setup(t,{stops,searchStops:async q=>[{gtfsId:'id4',code:'H4',name:'Stop 4'}]});
  let cancelled=false;
  const updates=[message(1,'Stops'),callback(2,choose('Remove H0')),callback(3,choose('Cancel')),
    async()=>{assert.equal((await e.store.read()).stops.length,4);cancelled=true;return message(4,'Stops');},
    callback(5,choose('Add stop')),message(6,'H4'),callback(7,choose('H4 Stop 4')),callback(8,choose('Replace H1')),
    message(9,'Stops'),callback(10,choose('Remove H0')),callback(11,choose('Confirm'))];
  await drive(t,e,flow(updates)); const c=await e.store.read();
  assert(cancelled);assert.deepEqual(c.stops.map(x=>x.gtfsId),['id4','id2','id3']); assert.equal(c.revision,3);
});

test('cancelled and expired dialog callbacks cannot mutate config',async t=>{
  const e=await setup(t,{stops:[{gtfsId:'id',code:'H1',name:'One',routes:['5'],directions:[],labels:{}}]});
  let oldButton;
  const original=Date.now;let now=original();Date.now=()=>now;
  try {
    const f=flow([message(1,'Stops'),callback(2,choose('Routes H1')),
      markup=>{oldButton=choose('5T')(markup);return message(3,'/cancel');},
      ()=>callback(4,oldButton),message(5,'Stops'),callback(6,choose('Routes H1')),
      markup=>{now+=300001;return callback(7,choose('5T')(markup));}]);
    await drive(t,e,f);
  }finally{Date.now=original;}
  const c=await e.store.read();assert.equal(c.revision,1);assert.deepEqual(c.stops[0].routes,['5']);
});

test('unauthorized commands and callbacks have no data side effects',async t=>{
  const e=await setup(t); const f=flow([message(1,'/departures',999),callback(2,'0:badtoken:stopadd',999)]);
  const r=await drive(t,e,f); assert.deepEqual(r.effects,{fetch:0,search:0,options:0,save:0,render:0});
});

test('persisted polling offset skips duplicate update after restart',async t=>{
  const e=await setup(t); let calls=0;
  const f=flow([message(8,'/settings')]); const r=await drive(t,e,f); assert.equal(r.sent.length,1);
  const offset=JSON.parse(await readFile(join(e.data,'telegram-offset.json'),'utf8')).offset; assert.equal(offset,9);
  const duplicate=flow([message(8,'/departures')]);
  const ctrl=new AbortController(); let polls=0;
  const transport=async(url,opt)=>{const method=url.split('/').pop(),body=JSON.parse(opt.body);if(method==='getUpdates'){assert.equal(body.offset,9);if(++polls===2)queueMicrotask(()=>ctrl.abort());return{ok:true,json:async()=>({ok:true,result:[message(8,'/departures')]})};}calls++;return{ok:true,json:async()=>({ok:true,result:true})};};
  await runBot({store:e.store,fetchSnapshot:async()=>{throw Error('must not fetch');},searchStops:e.searchStops,stopOptions:e.stopOptions,render:async()=>{},signal:ctrl.signal,fetch:transport});
  assert.equal(calls,0); assert.equal(duplicate.count,2);
});

test('label input rejects a changed configuration revision',async t=>{
 const stop={gtfsId:'id',code:'H1',name:'One',routes:['5'],directions:[],labels:{}};
 const e=await setup(t,{stops:[stop]});
 const r=await drive(t,e,flow([message(1,'Stops'),callback(2,choose('Labels H1')),callback(3,choose('5T Munkkiniemi')),
  async()=>{await e.store.save({stops:[{...stop,name:'Changed'}]},1);return message(4,'Old label');}]));
 const c=await e.store.read();assert.equal(c.revision,2);assert.deepEqual(c.stops[0].labels,{});assert(r.sent.some(x=>x.text.includes('expired')));
});

test('fourth stop can be added and its custom label validated and cleared',async t=>{
 const stops=[0,1,2].map(i=>({gtfsId:`id${i}`,code:`H${i}`,name:'Same name',routes:['5'],directions:[],labels:{}}));
 const e=await setup(t,{stops,searchStops:async()=>[{gtfsId:'id3',code:'H3',name:'Same name'}],stopOptions:async id=>({gtfsId:id,code:'H3',name:'Same name',routes:['5'],directions:[]})});
 const r=await drive(t,e,flow([message(1,'Stops'),callback(2,choose('Add stop')),message(3,'H3'),callback(4,choose('H3 Same name')),
  message(5,'Stops'),callback(6,choose('Stop label H3')),message(7,'x'.repeat(21)),message(8,'Toward home'),
  async()=>{assert.equal((await e.store.read()).stops[3].displayLabel,'Toward home');return message(9,'Stops');},
  callback(10,choose('Stop label H3')),message(11,'-')]));
 const c=await e.store.read();assert.equal(c.stops.length,4);assert.equal(c.stops[3].displayLabel,undefined);assert.equal(c.revision,4);
 assert.ok(r.sent.some(x=>x.text.includes('up to 20 characters, or')));
});
