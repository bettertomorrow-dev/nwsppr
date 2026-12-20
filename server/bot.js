import { readFile, mkdir, rename, writeFile, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes, randomUUID } from 'node:crypto';
import { mcpEndpoint, readMcpToken } from './mcp-connection.js';
import { readSecret } from './secrets.js';
import { createOwnerAuthorization } from './bot-owner.js';

const clean=(v,n=90)=>String(v??'').replace(/[\x00-\x1f\x7f<>]/g,'').slice(0,n);
export function telegramConfigured() {
  return ['TELEGRAM_BOT_TOKEN', 'TELEGRAM_BOT_TOKEN_FILE', 'TELEGRAM_OWNER', 'TELEGRAM_OWNER_ID', 'TELEGRAM_OWNER_ID_FILE']
    .some(name => process.env[name] !== undefined);
}

export async function loadBotConfig(dir) {
  const token = await readSecret('TELEGRAM_BOT_TOKEN');
  const username = process.env.TELEGRAM_OWNER;
  const ownerId = username === undefined ? await readSecret('TELEGRAM_OWNER_ID').catch(() => { throw Error('Invalid Telegram configuration'); }) : undefined;
  const authorized = await createOwnerAuthorization({ username, ownerId, dataDir: dir });
  return {token, ownerId, authorized};
}

export async function runBot({dataDir,botConfig,store,fetchSnapshot,searchStops,stopOptions,render,signal,readMcpBearer=readMcpToken,getDeviceConnectionInfo=async()=>{throw Error('Device connection info unavailable');},fetch:transport=globalThis.fetch}) {
  const dir=dataDir ?? (process.env.DATA_DIR || './data');
  const {token, ownerId, authorized} = botConfig ?? await loadBotConfig(dir);
  await mkdir(dir,{recursive:true}); const offsetFile=join(dir,'telegram-offset.json'); let offset=0;
  try {const state=JSON.parse(await readFile(offsetFile,'utf8'));if(!Number.isSafeInteger(state.offset)||state.offset<0)throw Error();offset=state.offset;}catch(e){if(e.code!=='ENOENT')throw Error('Invalid polling state');}
  const api=`https://api.telegram.org/bot${token}/`, dialogs=new Map();
  async function call(method,body={},timeout=30000){const c=new AbortController(),abort=()=>c.abort();if(signal?.aborted)c.abort();else signal?.addEventListener('abort',abort,{once:true});const timer=setTimeout(()=>c.abort(),timeout);try{const r=await transport(api+method,{method:'POST',redirect:'error',headers:{'content-type':'application/json'},body:JSON.stringify(body),signal:c.signal});const j=await r.json();if(!r.ok||!j.ok)throw Error('Telegram request failed');return j.result;}catch(e){throw Error(signal?.aborted?'Bot stopped':'Telegram request failed');}finally{clearTimeout(timer);signal?.removeEventListener('abort',abort);}}
  const send=(chat,text,markup)=>call('sendMessage',{chat_id:chat,text:String(text).replace(/[\x00-\x09\x0b-\x1f\x7f<>]/g,'').slice(0,3500),...(markup?{reply_markup:markup}:{})});
  const endpoint = mcpEndpoint(process.env.MCP_PROXY_HOST);
  const menu = {keyboard:[['Departures','Image'],['Stops','Settings'],['Connect device']],resize_keyboard:true};
  if (endpoint) menu.keyboard.push(['MCP']);

  async function registerMcp(chatId) {
    const scope = {type:'chat', chat_id:chatId};
    const commands = await call('getMyCommands', {scope});
    if (commands.some(item => item.command === 'mcp')) return;
    commands.push({command:'mcp', description:'Set up private HSL access'});
    await call('setMyCommands', {scope, commands});
  }
  const validDialog=d=>{if(!d)return false;if(d.expires<=Date.now()){return false;}return true;};
  function dialog(chat,value){if(dialogs.size>=64&&!dialogs.has(chat))dialogs.delete(dialogs.keys().next().value);dialogs.set(chat,{...value,token:randomBytes(5).toString('hex'),expires:Date.now()+300000});}
  function buttons(d,actions){return{inline_keyboard:actions.map(([label,a])=>[{text:clean(label,50),callback_data:`${d.rev}:${d.token}:${a}`}])};}
  async function save(stops,rev){try{return await store.save({stops},rev);}catch{throw Error('Settings changed. Open Stops again.');}}
  async function departures(chat){const c=await store.read(),s=await fetchSnapshot(c);let out=`Updated ${clean(s.updatedAt||'unknown',20)} · Battery ${s.battery?`${clean(s.battery.percent,4)}% (${clean(s.battery.ageMinutes,6)} min old)`:'unknown'}`;for(const x of s.stops||[])out+=`\n\n${clean(x.name)} (${clean(x.code)})\n${[0,1,2].map(i=>{const d=x.departures?.[i];return d?`${clean(d.time,8)} ${clean(d.route,12)} ${clean(d.direction)}`:'—';}).join('\n')}`;await send(chat,out);}
  async function connectionInfo(chat){
    let value;
    try { value = await getDeviceConnectionInfo(); } catch { await send(chat,'Device connection info is unavailable. Check server configuration.'); return; }
    if (typeof value !== 'string') { await send(chat,'Device connection info is unavailable. Check server configuration.'); return; }
    const text=`Paste this into the device setup page:\n${value}`;
    await call('sendMessage',{chat_id:chat,text,entities:[{type:'code',offset:text.length-value.length,length:value.length}],link_preview_options:{is_disabled:true}});
  }
  async function image(chat){const c=await store.read(),s=await fetchSnapshot(c),base=join(tmpdir(),`nwsppr-${randomUUID()}`),p=base+'.png',f=base+'.bin';try{await render(s,{pngPath:p,framePath:f});const form=new FormData();form.set('chat_id',chat);form.set('photo',new Blob([await readFile(p)],{type:'image/png'}),'departures.png');const ac=new AbortController(),abort=()=>ac.abort();if(signal?.aborted)abort();else signal?.addEventListener('abort',abort,{once:true});const timer=setTimeout(()=>ac.abort(),30000);try{const r=await transport(api+'sendPhoto',{method:'POST',body:form,signal:ac.signal});const j=await r.json();if(!r.ok||!j.ok)throw Error();}finally{clearTimeout(timer);signal?.removeEventListener('abort',abort);}}catch{throw Error(signal?.aborted?'Bot stopped':'Preview failed');}finally{await Promise.all([unlink(p).catch(()=>{}),unlink(f).catch(()=>{})]);}}
  async function on(u){
    const command = typeof u.message?.text === 'string' ? u.message.text.trim().toLowerCase() : '';
    const isMcp = Boolean(endpoint) && !u.callback_query && (command === '/mcp' || command === 'mcp');
    if (!await authorized(u, {requireConfiguredId: isMcp})) {
      if (u.callback_query) await call('answerCallbackQuery', {callback_query_id:u.callback_query.id, text:'Access denied'});
      return;
    }
    const q = u.callback_query, m = u.message, chat = String(q?.message.chat.id ?? m.chat.id);
    if(q){const [rs,tok,a,...extra]=String(q.data??'').split(':');await call('answerCallbackQuery',{callback_query_id:q.id});if(extra.length||!/^\d+$/.test(rs)||!/^\w{10}$/.test(tok)||!a)return;const c=await store.read(),d=dialogs.get(chat);if(Number(rs)!==c.revision||!validDialog(d)||d.token!==tok||d.rev!==c.revision){dialogs.delete(chat);await send(chat,'These choices expired. Open Stops again.');return;}
      if(d.kind==='menu'&&/^(remove|routes|directions|labels|stoplabel)[0-3]$/.test(a)){const i=Number(a.match(/[0-3]$/)[0]),s=c.stops[i];if(!s)return;if(a.startsWith('remove')){dialog(chat,{kind:'remove',rev:c.revision,i});const nd=dialogs.get(chat);await send(chat,`Remove ${clean(s.name)}?`,buttons(nd,[['Confirm','confirm-remove'],['Cancel','cancel']]));return;}const kind=a.replace(/[0-3]$/,'');if(kind==='stoplabel'){dialog(chat,{kind:'stop-label-input',rev:c.revision,i});await send(chat,'Send a stop label up to 20 characters. Send - to restore the automatic next-stop label.');return;}const opts=await stopOptions(s.gtfsId);dialog(chat,{kind,rev:c.revision,i,opts});const nd=dialogs.get(chat);const actions=kind==='routes'?opts.routes.map((r,j)=>[`${s.routes.includes(r)?'✓ ':''}${r}`,`route${j}`]):kind==='directions'?opts.directions.map((x,j)=>[`${s.directions.includes(x.id)?'✓ ':''}${x.route} ${x.label}`,`direction${j}`]):opts.directions.map((x,j)=>[`${clean(x.route)} ${clean(x.label)}`,`label${j}`]);await send(chat,`Select ${kind} for ${clean(s.name)}:`,buttons(nd,actions));return;}if(d.kind==='menu'&&a==='stopadd'){dialog(chat,{kind:'add',rev:c.revision});await send(chat,'Send a stop code or name. /cancel ends this without changes.');return;}
      if(a==='cancel'){dialogs.delete(chat);await send(chat,'Cancelled.');return;}
      if(a==='confirm-remove'){if(d.kind!=='remove'||!c.stops[d.i])return;await save(c.stops.filter((_,i)=>i!==d.i),c.revision);dialogs.delete(chat);await send(chat,'Stop removed.');return;}
      let mat;if((mat=/^pick(\d+)$/.exec(a))&&d.kind==='pick'){const s=d.choices[Number(mat[1])];if(!s)return;if(c.stops.some(x=>x.gtfsId===s.gtfsId)){await send(chat,'Already selected.');return;}if(c.stops.length>=4){dialog(chat,{kind:'replace',rev:c.revision,stop:s});const nd=dialogs.get(chat);await send(chat,'Choose a stop to replace:',buttons(nd,c.stops.map((x,i)=>[`Replace ${x.code}`,`replace${i}`])));return;}const o=await stopOptions(s.gtfsId);await save([...c.stops,{...o,routes:[],directions:[],labels:{}}],c.revision);dialogs.delete(chat);await send(chat,'Stop added.');return;}
      if((mat=/^replace([0-3])$/.exec(a))&&d.kind==='replace'){const i=Number(mat[1]);if(!c.stops[i])return;const o=await stopOptions(d.stop.gtfsId);await save(c.stops.map((x,j)=>j===i?{...o,routes:[],directions:[],labels:{}}:x),c.revision);dialogs.delete(chat);await send(chat,'Stop replaced.');return;}
      if(/^route\d+$/.test(a)&&d.kind==='routes'||/^direction\d+$/.test(a)&&d.kind==='directions'){const route=d.kind==='routes',idx=Number(a.match(/\d+$/)[0]),option=route?d.opts.routes[idx]:d.opts.directions[idx];if(!option)return;const s=c.stops[d.i],routes=[...s.routes],directions=[...s.directions],list=route?routes:directions,k=route?option:option.id;const at=list.indexOf(k);if(at<0)list.push(k);else list.splice(at,1);await save(c.stops.map((x,i)=>i===d.i?{...x,routes,directions}:x),c.revision);dialogs.delete(chat);await send(chat,'Selection saved.');return;}
      if((mat=/^label(\d+)$/.exec(a))&&d.kind==='labels'){const direction=d.opts.directions[Number(mat[1])];if(!direction)return;dialog(chat,{kind:'label-input',rev:c.revision,i:d.i,directionId:direction.id});await send(chat,`Send a display label for ${clean(direction.route)} ${clean(direction.label)}.`);return;}return;
    }
    const text=String(m.text||'').slice(0,500).trim(),low=text.toLowerCase(),d=dialogs.get(chat);
    if (isMcp) {
      if (m.chat.type !== 'private' || m.chat.id !== m.from?.id) return;
      const bearer = (await readMcpBearer()).trim();
      if (!/^[a-f0-9]{64}$/.test(bearer)) throw Error('MCP configuration unavailable');
      const prompt = [
        'Add NWSPPR as a read-only MCP server. First verify this computer is on the home LAN or connected to Tailscale. Stop if it cannot reach the private server over verified HTTPS.',
        'Use Streamable HTTP at ' + endpoint.href + '.',
        'Store the bearer token only in the MCP client’s local secret settings. Never echo it or put it in logs, shell history, source files or shared configuration.',
        'Verify the connection with the read-only HSL tool search_stops for Kampintori and confirm stop H0825.',
        'Bearer ' + bearer
      ].join('\n');
      await call('sendMessage', {
        chat_id: chat,
        text: prompt,
        entities: [{type: 'pre', offset: 0, length: prompt.length}],
        disable_notification: true,
        link_preview_options: {is_disabled: true}
      });
      return;
    }
    if(low==='/connect'||low==='connect device'){await connectionInfo(chat);return;}if(low==='/cancel'){dialogs.delete(chat);await send(chat,'Cancelled.',menu);return;}
    const expired=d&&!validDialog(d);
    if(expired)dialogs.delete(chat);
    if (low === '/start' || low === '/settings' || low === 'settings') {
      await send(chat, 'Choose an action.', menu);
      if (endpoint && low === '/start' && await authorized(u, {requireConfiguredId:true})) {
        await registerMcp(m.chat.id).catch(() => console.error('MCP menu registration failed'));
      }
      return;
    }
    if(low==='/departures'||low==='departures'){await departures(chat);return;}if(low==='image'){await image(chat);return;}
    if(low==='stops'||low==='/stops'){const c=await store.read();dialog(chat,{kind:'menu',rev:c.revision});const md=dialogs.get(chat);await send(chat,'Manage stops', {inline_keyboard:c.stops.flatMap((s,i)=>[[{text:`Remove ${s.code}`,callback_data:`${c.revision}:${md.token}:remove${i}`}],[{text:`Routes ${s.code}`,callback_data:`${c.revision}:${md.token}:routes${i}`}],[{text:`Directions ${s.code}`,callback_data:`${c.revision}:${md.token}:directions${i}`}],[{text:`Stop label ${s.code}`,callback_data:`${c.revision}:${md.token}:stoplabel${i}`}],[{text:`Labels ${s.code}`,callback_data:`${c.revision}:${md.token}:labels${i}`}]]).concat([[{text:'Add stop',callback_data:`${c.revision}:${md.token}:stopadd`}]])});return;}
    if(expired){await send(chat,'That session expired. Open Stops again.');return;}
    if(d?.kind==='add'){const found=(await searchStops(text)).slice(0,8),c=await store.read();dialog(chat,{kind:'pick',rev:c.revision,choices:found});const nd=dialogs.get(chat);if(!found.length){await send(chat,'No matching stops.');return;}await send(chat,'Choose a stop:',buttons(nd,found.map((s,i)=>[`${s.code} ${s.name}`,`pick${i}`])));return;}
    if(d?.kind==='stop-label-input'){const c=await store.read();if(d.rev!==c.revision||!c.stops[d.i]){dialogs.delete(chat);await send(chat,'These choices expired. Open Stops again.');return;}if(!text||Array.from(text).length>20||/[\x00-\x1f\x7f<>]/u.test(text)){await send(chat,'Send a stop label up to 20 characters, or - for automatic.');return;}await save(c.stops.map((x,i)=>i===d.i?{...x,displayLabel:text==='-'?'':text}:x),c.revision);dialogs.delete(chat);await send(chat,'Stop label saved.');return;}
    if(d?.kind==='label-input'){const c=await store.read();if(d.rev!==c.revision||!c.stops[d.i]){dialogs.delete(chat);await send(chat,'These choices expired. Open Stops again.');return;}const label=text.trim();if(!label||label.length>100){await send(chat,'Send a label up to 100 characters.');return;}const s=c.stops[d.i];await save(c.stops.map((x,i)=>i===d.i?{...x,labels:{...x.labels,[d.directionId]:clean(label,100)}}:x),c.revision);dialogs.delete(chat);await send(chat,'Direction label saved.');return;}
    await send(chat,'Use the menu or /departures.',menu);
  }
  while(!signal?.aborted){try{const updates=await call('getUpdates',{offset,timeout:25,allowed_updates:['message','callback_query']},30000);for(const u of updates){if(signal?.aborted)break;if(!Number.isSafeInteger(u.update_id)||u.update_id<0)continue;if(u.update_id<offset)continue;const next=u.update_id+1,tmp=offsetFile+'.'+randomUUID();await writeFile(tmp,JSON.stringify({offset:next}),{mode:0o600});await rename(tmp,offsetFile);offset=next;try{await on(u);}catch(e){if(signal?.aborted)break;const chat=String(u.callback_query?.message?.chat?.id??u.message?.chat?.id??ownerId);await send(chat,e.message==='Settings changed. Open Stops again.'?e.message:'Update failed. Check the server and try again.');}}}catch{if(signal?.aborted)break;await new Promise(resolve=>{const t=setTimeout(done,1500);function done(){signal?.removeEventListener('abort',abort);resolve();}function abort(){clearTimeout(t);done();}signal?.addEventListener('abort',abort,{once:true});});}}
}
