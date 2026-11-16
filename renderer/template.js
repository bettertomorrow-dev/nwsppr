import { readFileSync } from 'node:fs';
import Mustache from 'mustache';

const template = readFileSync(new URL('./template.html', import.meta.url), 'utf8');
Mustache.parse(template);

const batterySvg = readFileSync(new URL('./icons/battery.svg', import.meta.url), 'utf8');
const updateSvg = readFileSync(new URL('./icons/lastUpdate.svg', import.meta.url), 'utf8');
const interFont = readFileSync(new URL('./fonts/InterVariable.woff2', import.meta.url)).toString('base64');
const bounded = (value, limit = 100) => Array.from(String(value ?? '')).slice(0, limit).join('');

export function batterySegments(percent) {
  if (!Number.isFinite(percent) || percent < 0 || percent > 100) return [];
  const p = Math.floor(percent);
  if (p <= 10) return ['red'];
  // Equal spacing between the 90% fourth-bar transition and 10% critical level.
  const thresholds = [11, 37, 64, 90];
  return thresholds.filter(t => p >= t).map(t => p < t + 5 ? '#ffff00' : 'black');
}

function batteryIcon(percent) {
  const bars = batterySegments(percent);
  return batterySvg.replace(/<path d="M(5|8|11|14) 6V10"[^>]*\/>/g, (path, x) => {
    const color = bars[(Number(x) - 5) / 3];
    return color ? path.replace('stroke="black"', `stroke="${color}"`) : '';
  });
}

export function departureBadge(departureAt, fetchedAt) {
  if (!Number.isFinite(departureAt) || !Number.isFinite(fetchedAt) || departureAt < fetchedAt) return null;
  if (departureAt - fetchedAt > 3600) return null;
  const minutes = Math.floor((departureAt - fetchedAt) / 60);
  return {text:minutes === 0 ? 'NOW' : `${minutes}m`, color:minutes <= 3 ? 'red' : minutes <= 6 ? 'yellow' : ''};
}

function updated(snapshot) {
  if (!Number.isFinite(snapshot.fetchedAt)) return bounded(snapshot.updatedAt || 'Time unknown', 28);
  const date = new Date(snapshot.fetchedAt * 1000);
  if (!Number.isFinite(date.getTime())) return 'Time unknown';
  const parts = new Intl.DateTimeFormat('en-GB', {timeZone:'Europe/Helsinki', hour:'2-digit', minute:'2-digit', hourCycle:'h23', day:'2-digit', month:'short'}).formatToParts(date);
  const get = type => parts.find(p => p.type === type).value;
  return `${get('hour')}:${get('minute')} · ${get('day')} ${get('month').toUpperCase()}`;
}

export function renderHtml(snapshot) {
  if (!snapshot || !Array.isArray(snapshot.stops) || snapshot.stops.length > 4) throw Error('snapshot.stops must contain zero to four stops');
  const rows = snapshot.stops.length === 4 ? 2 : 3;
  const percent = batterySegments(snapshot.battery?.percent).length ? Math.floor(snapshot.battery.percent) : null;
  const footnotes = [];
  if (snapshot.demo === true) footnotes.push('SYNTHETIC DEMO · NOT LIVE HSL');
  if (Number.isFinite(snapshot.battery?.ageMinutes) && snapshot.battery.ageMinutes > 0) footnotes.push(`Battery reading ${bounded(Math.floor(snapshot.battery.ageMinutes), 8)}m old`);
  const stops = snapshot.stops.map((stop, i) => ({
    gap:i > 0,
    name:bounded(stop.name),
    hint:bounded(stop.displayLabel || stop.nextStop, stop.displayLabel ? 20 : 100),
    code:bounded(stop.code, 20),
    departures:Array.from({length:rows}, (_, j) => {
      const d = stop.departures?.[j], badge = d && departureBadge(d.departureAt, snapshot.fetchedAt);
      return {
        time:bounded(d?.time ?? '—', 8),
        route:bounded(d?.route, 12),
        direction:bounded(d?.direction),
        badge:badge ? {...badge, long:badge.text.length > 4} : null,
      };
    }),
  }));
  // Only local SVG assets and the bundled font use unescaped template tags.
  return Mustache.render(template, {
    interFont, updateSvg, batterySvg:batteryIcon(percent),
    updated:updated(snapshot), batteryText:percent === null ? '?' : `${percent}%`,
    stops, footnotes,
  });
}
