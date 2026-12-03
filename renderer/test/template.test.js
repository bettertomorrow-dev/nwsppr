import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { batterySegments, departureBadge, renderHtml } from '../template.js';

test('battery bars disappear monotonically with five-percent yellow transitions', () => {
  for (const [p, expected] of [[100,['black','black','black','black']], [95,['black','black','black','black']], [94,['black','black','black','#ffff00']], [90,['black','black','black','#ffff00']], [89,['black','black','black']], [68,['black','black','#ffff00']], [63,['black','black']], [41,['black','#ffff00']], [36,['black']], [15,['#ffff00']], [10,['red']], [0,['red']]]) assert.deepEqual(batterySegments(p), expected);
  for (let p=1;p<=100;p++) assert.ok(batterySegments(p).length >= batterySegments(p-1).length);
  for (const p of [null,undefined,NaN,-1,101]) assert.deepEqual(batterySegments(p),[]);
});

test('countdown floors seconds and treats three minutes as red, six as yellow', () => {
  for (const [seconds,text,color] of [[0,'NOW','red'],[59,'NOW','red'],[60,'1m','red'],[239,'3m','red'],[240,'4m','yellow'],[419,'6m','yellow'],[420,'7m','']]) assert.deepEqual(departureBadge(1000+seconds,1000),{text,color});
  assert.equal(departureBadge(999,1000),null);
  assert.equal(departureBadge(undefined,1000),null);
  assert.deepEqual(departureBadge(4600,1000),{text:'60m',color:''});
  assert.deepEqual(departureBadge(4601,1000),{text:'1h',color:''});
  assert.deepEqual(departureBadge(8200,1000),{text:'1h',color:''});
});

test('real table shares column boundaries and fits four stops, long labels and footer', async () => {
  const browser=await chromium.launch({headless:true});
  try {
    const page=await browser.newPage({viewport:{width:300,height:400},deviceScaleFactor:1});
    for (const count of [0,1,2,3,4]) {
      const snapshot={demo:true,fetchedAt:Date.UTC(2026,10,15,22,30)/1000,battery:{percent:10,ageMinutes:12345},stops:Array.from({length:count},(_,i)=>({name:'Kaapelitehdas'.repeat(10),code:`H${i}`,displayLabel:'Custom label 20 chars',departures:Array.from({length:3},(_,j)=>({time:'23:59',route:'000H',direction:'Hyvin pitkä suunta '.repeat(12),departureAt:Date.UTC(2026,10,15,22,30)/1000+(j===1?72000:j*240)}))}))};
      await page.setContent(renderHtml(snapshot));
      await page.evaluate(()=>document.fonts.ready);
      const geometry=await page.evaluate(()=>({
        rows:[...document.querySelectorAll('.departure')].map(r=>[...r.cells].map(c=>[c.getBoundingClientRect().x,c.getBoundingClientRect().width])),
        footer:document.querySelector('footer').getBoundingClientRect().bottom,
        right:document.querySelector('table').getBoundingClientRect().right,
        header:document.querySelector('.updated').getBoundingClientRect().right <= document.querySelector('.battery').getBoundingClientRect().left,
        updated:document.querySelector('.updated').textContent,
        badgesFit:[...document.querySelectorAll('.badge')].every(b=>b.getBoundingClientRect().right <= b.parentElement.getBoundingClientRect().right),
        interLoaded:document.fonts.check('400 13px Inter') && document.fonts.check('700 14px Inter'),
        digitWidths:[...'0123456789'].map(digit=>{const span=document.createElement('span');span.className='number';span.style.display='inline-block';span.textContent=digit;document.body.append(span);const width=span.getBoundingClientRect().width;span.remove();return width;}),
        numericFamily:getComputedStyle(document.querySelector('.number')).fontFamily,
      }));
      assert.equal(geometry.rows.length,count*(count===4?2:3));
      for (const row of geometry.rows) assert.deepEqual(row,geometry.rows[0]);
      assert.ok(geometry.footer <= 400,`footer clipped at ${count} stops: ${geometry.footer}`);
      assert.ok(geometry.right <= 300);
      assert.ok(geometry.header);
      assert.ok(geometry.badgesFit);
      assert.ok(geometry.interLoaded);
      assert.match(geometry.numericFamily,/Inter/);
      assert.ok(Math.max(...geometry.digitWidths)-Math.min(...geometry.digitWidths)<0.01,'Inter digits must have equal widths');
      assert.match(geometry.updated,/00:30 · 16 NOV/);
    }
    const widths=[];
    for (const route of ['5','000H']) {
      await page.setContent(renderHtml({fetchedAt:1000,stops:[{name:'Kaapelitehdas'.repeat(10),departures:[{time:'17:42',route,departureAt:1030,direction:'A very long destination '.repeat(20)}]}]}));
      await page.evaluate(()=>document.fonts.ready);
      widths.push(await page.locator('.departure').first().locator('td').evaluateAll(cells=>cells.map(c=>c.getBoundingClientRect().width)));
    }
    assert.ok(widths[1][1]>widths[0][1],'route column must expand with its content');
    assert.ok(widths[1][3]<widths[0][3],'direction column must take the remaining width');
    for(const columns of widths) assert.ok(columns.reduce((a,b)=>a+b,0)<=290.1);
    const name='Stop & <b>{{batteryText}}</b>', hint='<img src=x>', direction='<script>window.injected=true</script>', updatedAt='<b>time & date</b>';
    await page.setContent(renderHtml({updatedAt,stops:[{name,displayLabel:hint,departures:[{time:'12:34',route:'5',direction}]},{name:'Plain stop',code:hint,departures:[]}]}));
    const text=await page.evaluate(()=>({
      name:document.querySelector('.stop-name').textContent,
      hint:document.querySelector('.stop-hint').textContent.trim(),
      code:document.querySelectorAll('.stop-hint')[1].textContent,
      direction:document.querySelector('.direction').textContent,
      updated:document.querySelector('.updated .number').textContent,
      injected:document.querySelectorAll('script,img,b').length > 0 || window.injected === true,
    }));
    assert.deepEqual(text,{name,hint,code:hint,direction,updated:updatedAt,injected:false});
  } finally {await browser.close();}
});
