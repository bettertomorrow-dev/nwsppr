import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { render, renderHtml, formatSnapshotText } from './index.js';
const root=path.dirname(fileURLToPath(import.meta.url));
const fetchedAt=Date.UTC(2026,10,15,15,42)/1000;
const snapshot={demo:true,fetchedAt,updatedAt:'2026-11-15 17:42',battery:{percent:68,ageMinutes:4},stops:[
 {name:'Kaapelitehdas',nextStop:'Ruoholahti (M)',departures:[{time:'17:42',route:'5',direction:'Munkkiniemi',departureAt:fetchedAt+40},{time:'17:47',route:'5T',direction:'Töölö',departureAt:fetchedAt+330}, {time:'17:58',route:'5H',direction:'Katajanokka',departureAt:fetchedAt+960}]},
 {name:'Kaapelitehdas',nextStop:'Crusellinsilta',departures:[{time:'17:45',route:'5',direction:'Länsiterminaali',departureAt:fetchedAt+210}]},
 {name:'Salmisaari',departures:[]}
]};
const pngPath=path.join(root,'demo-preview.png'),framePath=path.join(root,'demo-frame.bin');
await render(snapshot,{pngPath,framePath});
await writeFile(path.join(root,'demo-preview.txt'),formatSnapshotText(snapshot));
console.log(`Synthetic demo PNG: ${pngPath}\nBWRY frame: ${framePath}`);

await writeFile(path.join(root,'demo-preview.html'),renderHtml(snapshot));

const fourStops={...snapshot,stops:[...snapshot.stops,{name:'Ruoholahti',displayLabel:'Toward home',departures:[{time:'17:44',route:'21',direction:'Lauttasaari',departureAt:fetchedAt+120},{time:'17:48',route:'21',direction:'Lauttasaari',departureAt:fetchedAt+360}]}]};
await render(fourStops,{pngPath:path.join(root,'four-stops-preview.png'),framePath:path.join(root,'four-stops-frame.bin')});
await writeFile(path.join(root,'four-stops-preview.html'),renderHtml(fourStops));
