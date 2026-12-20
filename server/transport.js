import { readSecret } from './secrets.js';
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
    const key = await readSecret('HSL_API_KEY');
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

const lookupFields = `${stopFields} lat lon desc platformCode`;
const alertFields = 'alertHeaderText alertDescriptionText alertUrl effectiveStartDate effectiveEndDate';
const lookupStop = (s) => ({
  ...publicStop(s),
  platform: clean(s.platformCode, 24) || null,
  location: clean(s.desc) || null,
  lat: s.lat ?? null,
  lon: s.lon ?? null,
});
const stopCacheMs = 15 * 60 * 1000;
let codeIndex;
export async function lookupStops(query) {
  if (typeof query !== 'string' || !query.trim() || query.length > 100) throw Error('Invalid search');
  const q = query.trim();
  if (/^HSL:[0-9]+$/i.test(q)) {
    const { stop } = await request(`query($id:String!){stop(id:$id){${lookupFields}}}`, {
      id: q.toUpperCase(),
    });
    return stop ? [lookupStop(stop)] : [];
  }
  if (/^[A-Za-z]?[0-9]+$/.test(q)) {
    if (!codeIndex || Date.now() >= codeIndex.expires) {
      const current = {
        expires: Date.now() + stopCacheMs,
        promise: request(`query{stops{${lookupFields}}}`, {})
          .then((d) => {
            if (!Array.isArray(d.stops)) throw Error('Provider failure');
            const byCode = new Map();
            for (const stop of d.stops) {
              const code = String(stop.code ?? '').toUpperCase();
              if (!code) continue;
              if (!byCode.has(code)) byCode.set(code, []);
              byCode.get(code).push(lookupStop(stop));
            }
            return byCode;
          })
          .catch((e) => {
            if (codeIndex === current) codeIndex = undefined;
            throw e;
          }),
      };
      codeIndex = current;
    }
    const index = await codeIndex.promise;
    return index.get(q.toUpperCase()) ?? [];
  }
  const { stops } = await request(`query($name:String){stops(name:$name){${lookupFields}}}`, { name: q });
  if (!Array.isArray(stops)) throw Error('Provider failure');
  return stops.slice(0, 20).map(lookupStop);
}
const secondsToIso = (t) => (Number.isFinite(t) ? new Date(t * 1000).toISOString() : null);
const activeAlerts = (alerts, now) =>
  (alerts ?? [])
    .filter(
      (a) =>
        (!a.effectiveStartDate || a.effectiveStartDate <= now) &&
        (!a.effectiveEndDate || a.effectiveEndDate > now),
    )
    .map((a) => ({
      title: clean(a.alertHeaderText, 240),
      description: clean(a.alertDescriptionText, 1200),
      url: /^https?:\/\//i.test(a.alertUrl ?? '') ? clean(a.alertUrl, 500) : null,
      startsAt: secondsToIso(a.effectiveStartDate),
      endsAt: secondsToIso(a.effectiveEndDate),
    }))
    .filter((a) => a.title || a.description);
export async function nextDepartures(gtfsId, { limit = 10, route, towards } = {}) {
  if (typeof gtfsId !== 'string' || !/^[\w:.-]{1,80}$/.test(gtfsId)) throw Error('Invalid stop');
  if (!Number.isInteger(limit) || limit < 1 || limit > 30) throw Error('Invalid limit');
  const now = Math.floor(Date.now() / 1000);
  const { stop } = await request(
    `query($id:String!,$count:Int!,$start:Long!){
    stop(id:$id){${lookupFields} alerts{${alertFields}}
      stoptimesForPatterns(startTime:$start,numberOfDepartures:$count,omitCanceled:false){
        pattern{${patternFields} route{shortName mode alerts{${alertFields}}} stops{gtfsId name}}
        stoptimes{serviceDay scheduledDeparture realtimeDeparture realtime realtimeState headsign trip{gtfsId}}
      }
    }
  }`,
    { id: gtfsId, count: limit, start: now },
  );
  if (!stop) return null;
  if (!Array.isArray(stop.stoptimesForPatterns)) throw Error('Provider failure');
  const departures = [],
    seen = new Set(),
    wantedRoute = route?.trim().toUpperCase(),
    wantedPlace = towards?.trim().toLowerCase();
  for (const { pattern, stoptimes } of stop.stoptimesForPatterns) {
    const line = clean(pattern?.route?.shortName, 20);
    if (!line || (wantedRoute && line.toUpperCase() !== wantedRoute)) continue;
    const patternStops = pattern.stops ?? [];
    const index = patternStops.findIndex((s) => s.gtfsId === gtfsId);
    const downstream = index < 0 ? [] : patternStops.slice(index + 1);
    const nextStop = clean(downstream[0]?.name) || null;
    const routeAlerts = activeAlerts(pattern.route?.alerts, now);
    for (const t of stoptimes ?? []) {
      const direction = clean(t.headsign || pattern.headsign);
      if (
        wantedPlace &&
        !direction.toLowerCase().includes(wantedPlace) &&
        !downstream.some((s) =>
          String(s.name ?? '')
            .toLowerCase()
            .includes(wantedPlace),
        )
      )
        continue;
      if (!Number.isFinite(t.serviceDay) || !Number.isFinite(t.scheduledDeparture)) continue;
      const scheduled = t.serviceDay + t.scheduledDeparture;
      const status = clean(t.realtimeState, 32) || null;
      const realtime = t.realtime === true && Number.isFinite(t.realtimeDeparture) && status !== 'CANCELED';
      const predicted = realtime ? t.serviceDay + t.realtimeDeparture : null;
      const departure = predicted ?? scheduled;
      if (departure < now) continue;
      const key = JSON.stringify([t.trip?.gtfsId ?? line, direction, scheduled]);
      if (seen.has(key)) continue;
      seen.add(key);
      departures.push({
        route: line,
        mode: clean(pattern.route?.mode, 20) || null,
        direction,
        nextStop,
        time: clock.format(new Date(departure * 1000)),
        scheduledAt: secondsToIso(scheduled),
        predictedAt: secondsToIso(predicted),
        realtime,
        status,
        alerts: routeAlerts,
        departure,
      });
    }
  }
  departures.sort((a, b) => a.departure - b.departure);
  return {
    stop: lookupStop(stop),
    timeZone: 'Europe/Helsinki',
    fetchedAt: secondsToIso(now),
    alerts: activeAlerts(stop.alerts, now),
    departures: departures.slice(0, limit).map(({ departure, ...row }) => row),
  };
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
