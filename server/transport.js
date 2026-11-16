import { readFile } from 'node:fs/promises';
const endpoint = 'https://api.digitransit.fi/routing/v2/hsl/gtfs/v1';
const clock = new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Helsinki',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const clean = (s, n=100) => String(s ?? '').replace(/[\x00-\x1f\x7f<>]/g,'').slice(0,n);
const stopFields = 'gtfsId code name';
const patternFields = 'directionId headsign route { shortName }';
async function request(query, variables, signal) {
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal?.aborted) abort(); else signal?.addEventListener('abort',abort,{once:true});
  let timer;
  try {
    const key = (await readFile(process.env.HSL_API_KEY_FILE,'utf8')).trim();
    const timeout = new Promise((_,reject) => { timer=setTimeout(() => { controller.abort(); reject(Error('Provider timeout')); },10000); });
    const response = await Promise.race([fetch(endpoint,{method:'POST',headers:{'content-type':'application/json','digitransit-subscription-key':key,'user-agent':'nwsppr/1'},body:JSON.stringify({query,variables}),signal:controller.signal}),timeout]);
    if (!response.ok) throw Error('Provider failure');
    const data = await Promise.race([response.json(),timeout]);
    if (data.errors || !data.data) throw Error('Provider failure');
    return data.data;
  } catch (e) { throw Error(e.message === 'Provider timeout' ? 'Provider timeout' : 'Provider failure'); }
  finally { clearTimeout(timer); signal?.removeEventListener('abort',abort); }
}
const publicStop = s => ({gtfsId:clean(s.gtfsId,80),code:clean(s.code,32),name:clean(s.name)});
export async function searchStops(query) {
  if (typeof query !== 'string' || !query.trim() || query.length > 100) throw Error('Invalid search');
  const code = /^[A-Za-z]\d+$/.test(query.trim());
  const d = code ? await request(`query { stops { ${stopFields} } }`,{}) : await request(`query($name:String){ stops(name:$name) { ${stopFields} } }`,{name:query.trim()});
  if (!Array.isArray(d.stops)) throw Error('Provider failure');
  return d.stops.filter(s => !code || String(s.code ?? '').toUpperCase() === query.trim().toUpperCase()).slice(0,20).map(publicStop);
}
export async function stopOptions(gtfsId) {
  if (typeof gtfsId !== 'string' || !/^[\w:.-]{1,80}$/.test(gtfsId)) throw Error('Invalid stop');
  const d = await request(`query($id:String!){ stop(id:$id) { ${stopFields} patterns { ${patternFields} } } }`,{id:gtfsId});
  if (!d.stop || !Array.isArray(d.stop.patterns)) throw Error('Provider failure');
  const directions = [], routes = new Set(), seen = new Set();
  for (const p of d.stop.patterns) {
    const route=clean(p.route?.shortName,20), id=p.directionId == null ? '' : String(p.directionId), label=clean(p.headsign);
    if (route) routes.add(route);
    const k=JSON.stringify([id,label,route]);
    if (id && route && label && !seen.has(k)) { directions.push({id,label,route}); seen.add(k); }
  }
  return {...publicStop(d.stop),routes:[...routes].sort(),directions};
}
export async function fetchSnapshot(config,{battery=null,signal}={}) {
  if (!config || !Array.isArray(config.stops) || config.stops.length > 4) throw Error('Invalid configuration');
  const vars = Object.fromEntries(config.stops.map((s,i)=>[`id${i}`,s.gtfsId]));
  const defs = config.stops.map((_,i)=>`$id${i}:String!`).join(',');
  const selections = config.stops.map((_,i)=>`s${i}:stop(id:$id${i}) { ${stopFields} stoptimesForPatterns(numberOfDepartures: 100, omitCanceled: true) { pattern { ${patternFields} stops { gtfsId name } } stoptimes { serviceDay realtimeDeparture scheduledDeparture realtime realtimeState headsign } } }`).join(' ');
  const d = config.stops.length ? await request(`query(${defs}) { ${selections} }`,vars,signal) : {};
  const fetchedAt=Math.floor(Date.now()/1000);
  const stops=config.stops.map((s,i)=>{
    const data=d[`s${i}`];
    if (!data || !Array.isArray(data.stoptimesForPatterns)) throw Error('Provider failure');
    const departures=[];
    for (const group of data.stoptimesForPatterns) {
      const p=group.pattern, route=clean(p?.route?.shortName,20), directionId=p?.directionId == null ? '' : String(p.directionId);
      if (!s.routes.includes(route) || (s.directions.length && !s.directions.includes(directionId))) continue;
      const following = new Set((p.stops ?? []).flatMap((stop,j,all)=>stop.gtfsId === s.gtfsId && all[j+1]?.name ? [clean(all[j+1].name)] : []));
      const nextStop = following.size === 1 ? [...following][0] : null;
      if (!Array.isArray(group.stoptimes)) throw Error('Provider failure');
      for (const t of group.stoptimes) {
        if (t.realtimeState === 'CANCELED') continue;
        const offset=t.realtimeDeparture ?? t.scheduledDeparture;
        if (!Number.isFinite(t.serviceDay) || !Number.isFinite(offset)) throw Error('Provider failure');
        const departureAt=t.serviceDay+offset;
        if (departureAt < fetchedAt) continue;
        departures.push({time:clock.format(new Date(departureAt*1000)),route,direction:clean(s.labels[directionId] || t.headsign || p.headsign),directionId,departureAt,realtime:t.realtime === true,nextStop});
      }
    }
    departures.sort((a,b)=>a.departureAt-b.departureAt);
    const visible = departures.slice(0, config.stops.length === 4 ? 2 : 3);
    const nextStops = new Set(visible.map(d=>d.nextStop));
    return {...publicStop(data),displayLabel:s.displayLabel ?? '',nextStop:nextStops.size === 1 ? [...nextStops][0] : null,departures:departures.slice(0,3)};
  });
  return {fetchedAt,updatedAt:clock.format(new Date(fetchedAt*1000)),demo:false,battery,stops};
}
