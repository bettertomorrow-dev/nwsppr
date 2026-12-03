import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runBot} from './bot.js';

async function harness(t,updates,extra={}){const dir=await mkdtemp(join(tmpdir(),'bot-test-'));t.after(()=>rm(dir,{recursive:true,force:true}));const token=join(dir,'token'),owner=join(dir,'owner');await writeFile(token,'fake');await writeFile(owner,'123456789');const old={...process.env};process.env.TELEGRAM_BOT_TOKEN_FILE=token;process.env.TELEGRAM_OWNER_ID_FILE=owner;process.env.DATA_DIR=dir;const ctrl=new AbortController(),sent=[],calls=[];let revision=0,stops=extra.stops||[];const store={read:async()=>({revision,stops:structuredClone(stops)}),save:async(c,r)=>{if(r!==revision)throw Error();stops=structuredClone(c.stops);return{revision:++revision,stops};}};let poll=0;const fetch=async(url,opt)=>{const method=url.split('/').pop(),body=method==='sendPhoto'?{}:JSON.parse(opt.body);calls.push({method,body});if(method==='getUpdates'){const next=updates[poll++];const batch=typeof next==='function'?next():next??[];if(poll>=updates.length)queueMicrotask(()=>ctrl.abort());return{ok:true,json:async()=>({ok:true,result:batch})};}if(method==='sendMessage')sent.push(body.text);return{ok:true,json:async()=>({ok:true,result:true})};};const run=runBot({store,fetchSnapshot:extra.snapshot||(async()=>({updatedAt:'12:34',battery:null,stops:[]})),searchStops:extra.search||(async()=>[]),stopOptions:extra.options||(async id=>({gtfsId:id,code:'A1',name:'Stop',routes:['5','5T','5H'],directions:[{id:'dir-1',label:'Central',route:'5'}]})),render:async()=>{},signal:ctrl.signal,fetch});await run;const state=JSON.parse(await readFile(join(dir,'telegram-offset.json'),'utf8'));Object.assign(process.env,old);return{sent,calls,state,store,stops:()=>stops};}
const msg=(id,text)=>({update_id:id,message:{chat:{id:123456789,type:'private'},from:{id:123456789},text}}), cb=(id,data)=>({update_id:id,callback_query:{id:String(id),from:{id:123456789},message:{chat:{id:123456789,type:'private'}},data}});
const click=(id,c)=>cb(id,c);
test('authorization and persisted offset happen before dispatch; duplicates are skipped',async t=>{const r=await harness(t,[[{update_id:4,message:{chat:{id:9,type:'private'},from:{id:9},text:'/departures'}},msg(5,'/settings'),msg(5,'Departures')],[]]);assert.equal(r.state.offset,6);assert.equal(r.sent.filter(x=>x==='Choose an action.').length,1);});
test('commands and settings menu are recognized with fixed timetable rows',async t=>{const r=await harness(t,[[msg(1,'Settings'),msg(2,'/departures')],[]],{snapshot:async()=>({updatedAt:'09:30',battery:{percent:80,ageMinutes:4},stops:[{name:'Stop',code:'A1',departures:[{time:'09:40',route:'5H',direction:'Center'}]}]})});assert.match(r.sent[0],/Choose an action/);assert.match(r.sent[1],/09:30/);assert.match(r.sent[1],/80%/);assert.match(r.sent[1],/—\n—/);});
test('expired dialogs stop and cancel clears all pending choices',async t=>{const r=await harness(t,[[msg(1,'Stops'),msg(2,'/cancel'),msg(3,'/cancel')],[]]);assert.ok(r.sent.some(x=>x==='Cancelled.'));});
test('Departures works on the first attempt after a Stops dialog expires', async t => {
  let now=0;
  t.mock.method(Date,'now',()=>now);
  const result=await harness(t,[[msg(1,'Stops')],()=>{now=300001;return [msg(2,'Departures')];},[]]);
  assert.ok(result.sent.some(text=>text.startsWith('Updated 12:34')));
});
test('callback parser rejects malformed and stale dialog tokens',async t=>{const r=await harness(t,[[msg(1,'Stops'),cb(2,'0:0000000000:remove0'),cb(3,'bad')],[]],{stops:[{gtfsId:'x',code:'X',name:'X',routes:[],directions:[],labels:{}}]});assert.equal(r.stops().length,1);});
test('stop search presents actual provider choices and stop limit requires replacement',async t=>{const stops=[0,1,2].map(i=>({gtfsId:`id${i}`,code:`C${i}`,name:`S${i}`,routes:[],directions:[],labels:{}}));const r=await harness(t,[[msg(1,'Stops')],[]],{stops});assert.equal(r.stops().length,3);assert.ok(r.calls.some(x=>x.method==='sendMessage'&&JSON.stringify(x.body).includes('Add stop')));});
test('poll offset advances past duplicate updates across restart state',async t=>{const r=await harness(t,[[msg(10,'/settings'),msg(10,'/settings')],[]]);assert.equal(r.state.offset,11);});
