import { readFile, writeFile, rename, unlink } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';

export const defaults = [
  {gtfsId:'HSL:1201403',code:'H0291',name:'Kaapelitehdas',routes:['5','5T','5H'],directions:[],labels:{}},
  {gtfsId:'HSL:1201402',code:'H0290',name:'Kaapelitehdas',routes:['5','5T','5H'],directions:[],labels:{}},
  {gtfsId:'HSL:1201132',code:'H1016',name:'Salmisaari',routes:['21'],directions:[],labels:{}}
];
const locks = new Map();
const safe = (v, max) => typeof v === 'string' && v.length > 0 && v.length <= max && !/[\x00-\x1f\x7f<>]/u.test(v);
function validate(config) {
  if (!config || !Array.isArray(config.stops) || config.stops.length > 4) throw Error('Invalid stops');
  const ids = new Set();
  return config.stops.map(s => {
    if (!s || !safe(s.gtfsId, 80) || !/^[\w:.-]+$/.test(s.gtfsId) || ids.has(s.gtfsId) || !safe(s.code, 32) || !safe(s.name, 100) || !Array.isArray(s.routes) || s.routes.length > 100 || !Array.isArray(s.directions) || s.directions.length > 100 || !s.labels || typeof s.labels !== 'object' || Array.isArray(s.labels)) throw Error('Invalid stop');
    ids.add(s.gtfsId);
    if (s.displayLabel !== undefined && (typeof s.displayLabel !== 'string' || Array.from(s.displayLabel).length > 20 || (s.displayLabel && !safe(s.displayLabel, 40)))) throw Error('Invalid stop label');
    if (s.routes.some(x => !safe(x, 20) || !/^[\p{L}\p{N}_-]+$/u.test(x)) || s.directions.some(x => !safe(x, 80) || !/^[\w:.-]+$/.test(x)) || Object.entries(s.labels).length > 100 || Object.entries(s.labels).some(([k,v]) => !safe(k,80) || !/^[\w:.-]+$/.test(k) || !safe(v,100))) throw Error('Invalid filters');
    return {gtfsId:s.gtfsId,code:s.code,name:s.name,routes:[...s.routes],directions:[...s.directions],labels:{...s.labels},...(s.displayLabel ? {displayLabel:s.displayLabel} : {})};
  });
}
export class ConfigStore {
  constructor(path) { this.path = path; }
  async read() {
    let value;
    try { value = JSON.parse(await readFile(this.path, 'utf8')); }
    catch (e) { if (e.code === 'ENOENT') return {revision:0, stops:structuredClone(defaults)}; throw e; }
    if (!Number.isSafeInteger(value.revision) || value.revision < 0) throw Error('Invalid revision');
    return {revision:value.revision,stops:validate(value)};
  }
  async save(config, expectedRevision) {
    const previous = locks.get(this.path) ?? Promise.resolve();
    const task = previous.catch(() => {}).then(async () => {
      const stops = validate(config), current = await this.read();
      if (!Number.isSafeInteger(expectedRevision) || current.revision !== expectedRevision) throw Error('Stale revision');
      const next = {revision:current.revision + 1,stops};
      const tmp = `${this.path}.${randomUUID()}.tmp`;
      try { await writeFile(tmp, JSON.stringify(next), {mode:0o600,flag:'wx'}); await rename(tmp,this.path); }
      catch (e) { await unlink(tmp).catch(() => {}); throw e; }
      return next;
    });
    locks.set(this.path, task);
    try { return await task; } finally { if (locks.get(this.path) === task) locks.delete(this.path); }
  }
}
