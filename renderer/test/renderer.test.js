import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { COLORS, packBwry, unpackBwry, renderHtml, render, rotateClockwise } from '../index.js';

test('BWRY pack roundtrip and reject wrong dimensions',()=>{const rgb=Buffer.alloc(360000);for(let i=0;i<120000;i++)COLORS[i%4].forEach((v,k)=>rgb[i*3+k]=v);const frame=packBwry(rgb);assert.equal(frame.length,30000);assert.deepEqual(unpackBwry(frame),rgb);assert.equal(frame[0],0x1b);assert.throws(()=>packBwry(Buffer.alloc(12)),/exactly/);assert.throws(()=>unpackBwry(Buffer.alloc(2)),/exactly/);});
test('real screenshot handles 0..4 stops, clips hostile strings, and preserves frame pixels',async()=>{
  const dir=await mkdtemp(path.join(os.tmpdir(),'nwsppr-render-'));
  try {
    for(let count=0;count<=4;count++){
      const snap={updatedAt:'2026-11-15 17:42'.repeat(20),battery:{percent:68,ageMinutes:4},stops:Array.from({length:count},(_,i)=>({name:`<stop ${i} & "long">${'x'.repeat(300)}`,departures:[{time:'17:48',route:'5T',direction:`<script>alert('&')</script>${'Z'.repeat(300)}`}]}))};
      const html=renderHtml(snap);assert(!html.includes('<script>'));
      const pngPath=path.join(dir,`${count}.png`),framePath=path.join(dir,`${count}.bin`);
      await render(snap,{pngPath,framePath});
      const {data,info}=await sharp(await readFile(pngPath)).removeAlpha().raw().toBuffer({resolveWithObject:true});
      assert.deepEqual([info.width,info.height],[300,400]);
      for(let i=0;i<data.length;i+=3)assert(COLORS.some(c=>c.every((v,k)=>v===data[i+k])),'PNG contains a non-palette pixel');
      for(let y=0;y<22;y++)for(let x=0;x<220;x++){const i=(y*300+x)*3;assert.equal(data[i],data[i+1],'header text must have no LCD colour fringes');assert.equal(data[i],data[i+2]);}
      const rotated=await rotateClockwise(data),decoded=unpackBwry(await readFile(framePath));assert.deepEqual(decoded,rotated.data);
      assert.deepEqual(new Set(Array.from({length:120000},(_,i)=>`${data[i*3]},${data[i*3+1]},${data[i*3+2]}`)).size>=1,true);
    }
    const demo=renderHtml({demo:true,updatedAt:'now',stops:[]});assert.match(demo,/SYNTHETIC DEMO/);
    assert.doesNotMatch(renderHtml({demo:false,updatedAt:'now',stops:[]}),/SYNTHETIC DEMO/);
  } finally { await rm(dir,{recursive:true,force:true}); }
});
test('rotates portrait corners clockwise',async()=>{const src=Buffer.alloc(360000);src.set([255,255,255],0);const {data,info}=await rotateClockwise(src);assert.equal(info.width,400);assert.equal(info.height,300);assert.deepEqual([...data.subarray(399*3,402*3)],[255,255,255,0,0,0,0,0,0]);});

test('abort during launch closes eventual browser without writing output',async()=>{
  const dir=await mkdtemp(path.join(os.tmpdir(),'nwsppr-cancel-')); let closed=false, resolveLaunch;
  const launcher={launchServer:()=>new Promise(r=>{resolveLaunch=r;})}; const controller=new AbortController();
  try {const pending=render({stops:[]},{pngPath:path.join(dir,'a'),framePath:path.join(dir,'b'),signal:controller.signal,launcher}); controller.abort(); await assert.rejects(pending,/timeout/); resolveLaunch({process:()=>null,close:async()=>{closed=true;}}); await new Promise(r=>setImmediate(r)); assert.ok(closed); await assert.rejects(readFile(path.join(dir,'a')),{code:'ENOENT'}); } finally {await rm(dir,{recursive:true,force:true});}
});
test('abort during page operation closes browser and does not write',async()=>{
  const dir=await mkdtemp(path.join(os.tmpdir(),'nwsppr-cancel-')); let closed=false, started; const ready=new Promise(r=>started=r);
  const launcher={launchServer:async()=>({process:()=>null,wsEndpoint:()=>'',close:async()=>{closed=true;}}),connect:async()=>({newPage:async()=>({setContent:()=>{started();return new Promise(()=>{});}}),close:async()=>{}})}; const controller=new AbortController();
  try {const pending=render({stops:[]},{pngPath:path.join(dir,'a'),framePath:path.join(dir,'b'),signal:controller.signal,launcher}); await ready; controller.abort(); await assert.rejects(pending,/timeout/); assert.ok(closed); await assert.rejects(readFile(path.join(dir,'a')),{code:'ENOENT'}); } finally {await rm(dir,{recursive:true,force:true});}
});

test('hung browser close is bounded and kills its owned process',async()=>{
  let started, killed=false; const ready=new Promise(r=>started=r), controller=new AbortController();
  const launcher={launchServer:async()=>({process:()=>({pid:2147483647,kill:()=>{killed=true;}}),wsEndpoint:()=>'',close:()=>new Promise(()=>{})}),connect:async()=>({newPage:async()=>({setContent:()=>{started();return new Promise(()=>{});}}),close:()=>new Promise(()=>{})})};
  const pending=render({stops:[]},{signal:controller.signal,launcher}); await ready; const before=Date.now(); controller.abort(); await assert.rejects(pending,/timeout/); assert.ok(Date.now()-before<2000); assert.ok(killed);
});
