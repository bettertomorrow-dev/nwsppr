// Render the current device screens without accessing the device or server.
import {execFileSync} from 'node:child_process';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import sharp from 'sharp';
import {render, unpackBwry} from './index.js';

const root=fileURLToPath(new URL('../',import.meta.url));
const out=path.resolve(process.argv[2]||path.join(root,'build/screen-gallery'));
await mkdir(out,{recursive:true});
const firmware=path.join(root,'firmware/informer');
const run=(...args)=>execFileSync('rtk',['proxy',...args],{cwd:firmware,stdio:'inherit'});
run('cc','-std=c99','-Wall','-Wextra','-Werror','-c','vendor/qrcode/qrcodegen.c','-o',path.join(out,'qr.o'));
run('c++','-std=c++17','-Wall','-Wextra','-Werror','local_screen.cc','screen_catalog.cc',path.join(out,'qr.o'),'-o',path.join(out,'catalog'));
run(path.join(out,'catalog'),out);
const screens=[];
for(const line of (await readFile(path.join(out,'local-screens.tsv'),'utf8')).trim().split('\n')){
  const [id,label,note]=line.split('\t');
  const raw=unpackBwry(await readFile(path.join(out,id+'.bin')));
  await sharp(raw,{raw:{width:400,height:300,channels:3}}).rotate(-90).png().toFile(path.join(out,id+'.png'));
  screens.push({id,label,note,group:'Local'});
}
const fetchedAt=Date.UTC(2026,10,16,19,45)/1000;
const stops=[
  {name:'Kaapelitehdas',nextStop:'Ruoholahti (M)',departures:[{time:'21:45',route:'5',direction:'Munkkiniemi',departureAt:fetchedAt+40},{time:'21:49',route:'5T',direction:'Töölö',departureAt:fetchedAt+270},{time:'21:53',route:'5H',direction:'Katajanokka',departureAt:fetchedAt+500}]},
  {name:'Kaapelitehdas',nextStop:'Crusellinsilta',departures:[{time:'21:47',route:'5',direction:'Länsiterminaali',departureAt:fetchedAt+150}]},
  {name:'Salmisaari',departures:[]},
  {name:'Ruoholahti',displayLabel:'Toward home',departures:[{time:'21:49',route:'21',direction:'Lauttasaari',departureAt:fetchedAt+270},{time:'22:55',route:'21',direction:'Lauttasaari',departureAt:fetchedAt+4200}]},
];
for(const count of [0,1,2,3,4]){
  const id=`timetable-${count}`,label=`Timetable: ${count} ${count===1?'stop':'stops'}`;
  await render({fetchedAt,battery:{percent:72,ageMinutes:4},stops:stops.slice(0,count)},
    {pngPath:path.join(out,id+'.png'),framePath:path.join(out,id+'.bin')});
  screens.push({id,label,note:'Current server renderer. Synthetic departures. Four stops use two rows each; one to three stops use three.',group:'Timetable'});
}
await render({fetchedAt,battery:{percent:null},stops:[{name:'Kaapelitehdas',departures:[]}]},
  {pngPath:path.join(out,'timetable-empty.png'),framePath:path.join(out,'timetable-empty.bin')});
screens.push({id:'timetable-empty',label:'Timetable: no departures',note:'Empty departures and unknown battery. Synthetic data.',group:'Timetable'});
for(const screen of screens)screen.src='data:image/png;base64,'+(await readFile(path.join(out,screen.id+'.png'))).toString('base64');
await writeFile(path.join(out,'manifest.json'),JSON.stringify(screens.map(({src,...s})=>s),null,2)+'\n');
const data=JSON.stringify(screens).replaceAll('<','\\u003c');
const html=`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Device screen gallery</title><style>
:root{--foreground:#231f20;--secondary:#f5f4f2;--border:#aaa;--primary:#9c1c23;--ring:#9c1c23;--muted-foreground:#555}
*{box-sizing:border-box}body{margin:16px;font-family:system-ui,sans-serif;color:var(--foreground);font-size:14px}
button,select,a{font:inherit}button,select{color:var(--foreground);background:var(--secondary);border:1px solid var(--border);border-radius:6px;padding:8px;cursor:pointer}a{color:var(--primary)}
nav{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:16px}select{flex:1;min-width:180px}
.selected{display:flex;gap:24px;align-items:flex-start;flex-wrap:wrap;margin-bottom:20px}figure{margin:0;max-width:100%}#screen{display:block;width:300px;height:auto;max-width:100%;image-rendering:pixelated;outline:1px solid var(--border)}
.info{flex:1;min-width:180px}h2{font-size:20px;margin:0 0 12px}p{line-height:1.5}small,.meta{color:var(--muted-foreground)}
#all{display:grid;grid-template-columns:repeat(auto-fit,minmax(90px,1fr));gap:8px}.thumb{padding:6px;display:flex;flex-direction:column;text-align:left;gap:5px}.thumb img{width:100%;height:auto;image-rendering:pixelated}.thumb span{font-size:11px;line-height:1.25}.thumb[aria-current=true]{border:2px solid var(--primary);padding:5px}button:focus-visible,select:focus-visible{outline:2px solid var(--ring);outline-offset:2px}
@media(max-width:430px){.selected{gap:12px}.info{min-width:100%}#all{grid-template-columns:repeat(3,1fr)}}
</style>
<nav aria-label="Screen navigation"><button id="prev" aria-label="Previous screen">←</button><select id="picker" aria-label="Select screen"></select><button id="next" aria-label="Next screen">→</button><button id="zoom">2×</button><a id="download" download>PNG</a></nav>
<section class="selected" aria-live="polite"><figure><img id="screen" width="300" height="400" alt=""></figure><div class="info"><h2 id="label"></h2><p id="note"></p><p class="meta">300 × 400 px · exact four-color frame<br>Synthetic values. Software render.</p><p class="meta">Select a thumbnail to inspect it above. PNG opens the selected image at its original size.</p><p id="position" class="meta"></p></div></section>
<div id="all" aria-label="All screens"></div>
<script>
const screens=${data};let selected=0,zoomed=false;
const get=id=>document.getElementById(id),picker=get('picker'),all=get('all');
screens.forEach((s,i)=>{const option=document.createElement('option');option.value=i;option.textContent=(i+1)+'. '+s.label;picker.append(option);const button=document.createElement('button');button.className='thumb';button.setAttribute('aria-label',option.textContent);const img=document.createElement('img');img.src=s.src;img.alt='';img.width=90;img.height=120;const label=document.createElement('span');label.textContent=option.textContent;button.append(img,label);button.onclick=()=>{show(i);get('screen').scrollIntoView({behavior:'smooth',block:'start'})};all.append(button)});
function show(i){selected=(i+screens.length)%screens.length;const s=screens[selected];get('screen').src=s.src;get('screen').alt=s.label;get('label').textContent=s.label;get('note').textContent=s.note;get('download').href=s.src;get('download').download=s.id+'.png';get('position').textContent=(selected+1)+' / '+screens.length+' · '+s.group;picker.value=selected;[...all.children].forEach((b,j)=>b.setAttribute('aria-current',j===selected?'true':'false'))}
picker.onchange=()=>show(+picker.value);get('prev').onclick=()=>show(selected-1);get('next').onclick=()=>show(selected+1);get('zoom').onclick=()=>{zoomed=!zoomed;get('screen').style.width=zoomed?'600px':'300px';get('zoom').textContent=zoomed?'1×':'2×'};show(0);
</script>`;
await writeFile(path.join(out,'index.html'),html);
console.log(`Rendered ${screens.length} screens: ${path.join(out,'index.html')}`);
