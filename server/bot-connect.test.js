import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runBot } from './bot.js';

const owner = 345678901;
const message = (id, text, { chatId = owner, chatType = 'private', from = owner, username } = {}) => ({ update_id:id, message:{ chat:{id:chatId,type:chatType}, from:{id:from,username}, text } });

async function drive(t, updates, getDeviceConnectionInfo, ownerId = owner, username) {
  const dir = await mkdtemp(join(tmpdir(), 'bot-connect-'));
  t.after(() => rm(dir, { recursive:true, force:true }));
  const telegramToken = join(dir, 'telegram-token'), ownerFile = join(dir, 'owner');
  await writeFile(telegramToken, 'fake'); await writeFile(ownerFile, String(ownerId));
  const prior = { ...process.env };
  process.env.TELEGRAM_BOT_TOKEN_FILE = telegramToken;
  process.env.TELEGRAM_OWNER_ID_FILE = ownerFile;
  process.env.DATA_DIR = dir;
  if (username !== undefined) { process.env.TELEGRAM_OWNER = username; process.env.TELEGRAM_BOT_TOKEN = 'fake-env-token'; }
  const ctrl = new AbortController(), sent = [];
  let poll = 0;
  const fetch = async (url, options) => {
    const method = url.split('/').pop(), body = JSON.parse(options.body);
    if (method === 'getUpdates') {
      const item = updates[poll++];
      const batch = typeof item === 'function' ? await item() : item ?? [];
      if (poll >= updates.length) queueMicrotask(() => ctrl.abort());
      return { ok:true, json:async()=>({ok:true,result:batch}) };
    }
    if (method === 'sendMessage') sent.push(body);
    return { ok:true, json:async()=>({ok:true,result:true}) };
  };
  try {
    await runBot({store:{read:async()=>({revision:0,stops:[]})},fetchSnapshot:async()=>({}),searchStops:async()=>[],stopOptions:async()=>({}),render:async()=>{},getDeviceConnectionInfo,signal:ctrl.signal,fetch});
    return sent;
  } finally { process.env = prior; }
}

test('owner gets one exact code entity and the menu exposes Connect device', async t => {
  const connection = "http://192.168.1.2:8088/?token=a%2Bb%26c%25%23'!";
  let reads = 0;
  const sent = await drive(t, [[message(1, '/settings'), message(2, '/connect'), message(3, 'Connect device')], []], async()=>{ reads++; return connection; });
  assert.equal(reads, 2);
  assert.ok(sent[0].reply_markup.keyboard.some(row=>row.includes('Connect device')));
  for (const body of sent.slice(1)) {
    assert.equal(body.text, `Paste this into the device setup page:\n${connection}`);
    assert.deepEqual(body.entities, [{type:'code',offset:'Paste this into the device setup page:\n'.length,length:connection.length}]);
    assert.deepEqual(body.link_preview_options,{is_disabled:true});
  }
});

test('unauthorized and group commands never read connection info', async t => {
  let reads = 0;
  await drive(t, [[message(1, '/connect', {from:999}), message(2, '/connect', {chatType:'group'}), message(3, '/connect', {chatId:999,from:999})], []], async()=>{ reads++; return 'secret'; });
  assert.equal(reads, 0);
});

test('connect command bypasses active and expired pending dialogs', async t => {
  let now = Date.now();
  const original = Date.now;
  Date.now = () => now;
  try {
    let connectionReads = 0;
    const sent = await drive(t, [[message(1, 'Stops'), message(2, '/connect')], async()=>{now+=300001;return [message(3, '/connect')];}, []], async()=>{ connectionReads++; return 'http://192.168.1.2:8088/?token=x'; });
    assert.equal(connectionReads, 2);
    assert.equal(sent.filter(x=>x.entities?.[0]?.type==='code').length, 2);
    assert.equal(sent.some(x=>x.text==='That session expired. Open Stops again.'), false);
  } finally { Date.now = original; }
});

test('provider failures return a fixed redacted message', async t => {
  const sent = await drive(t, [[message(1, '/connect')], []], async()=>{ throw Error('secret token material'); });
  assert.equal(sent[0].text, 'Device connection info is unavailable. Check server configuration.');
  assert.equal(sent.some(x=>x.text.includes('secret token material')), false);
});

test('owner file selects the authorized account without a built-in owner', async t => {
  const configuredOwner = 456789012;
  const sent = await drive(t, [[
    message(1, '/connect'),
    message(2, '/connect', {chatId:configuredOwner, from:owner}),
    message(3, '/connect', {chatId:configuredOwner, from:configuredOwner}),
  ], []], async () => 'configured-owner-only', configuredOwner);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].chat_id, String(configuredOwner));
  assert.ok(sent[0].text.includes('configured-owner-only'));
});

test('invalid owner IDs fail before any Telegram request', async t => {
  for (const ownerId of ['', '0', '-1', 'username', '1.5', '01', '9007199254740992']) {
    await assert.rejects(drive(t, [], async () => { throw Error('must not read'); }, ownerId),
      {message:'Invalid Telegram configuration'});
  }
});

test('environment token and username authorize the configured owner end to end', async t => {
  let reads = 0;
  const sent = await drive(t, [[
    message(1,'/connect',{username:'someone_else'}),
    message(2,'/connect',{username:'release_owner'}),
    message(3,'/connect',{from:999,chatId:999,username:'release_owner'}),
  ], []], async () => { reads++; return 'env-owner-connection'; }, owner, '@release_owner');
  assert.equal(reads,1);
  assert.equal(sent.length,1);
  assert.equal(sent[0].chat_id,String(owner));
});
