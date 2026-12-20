import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createOwnerAuthorization } from './bot-owner.js';
import { runBot } from './bot.js';

const owner = 345678901;
const message = (id, text, { chatId = owner, chatType = 'private', from = owner, username } = {}) => ({ update_id:id, message:{ chat:{id:chatId,type:chatType}, from:{id:from,username}, text } });

async function drive(t, updates, getDeviceConnectionInfo, ownerId = owner, username, mcp = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'bot-connect-'));
  t.after(() => rm(dir, { recursive:true, force:true }));
  const telegramToken = join(dir, 'telegram-token'), ownerFile = join(dir, 'owner');
  await writeFile(telegramToken, 'fake'); await writeFile(ownerFile, String(ownerId));
  if (mcp.bound) await writeFile(join(dir, 'telegram-owner.json'), JSON.stringify({username:'release_owner', id:owner}));
  const prior = { ...process.env };
  if (mcp.read) process.env.MCP_PROXY_HOST = 'mcp.example.org';
  else delete process.env.MCP_PROXY_HOST;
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
    if (method === 'getMyCommands' || method === 'setMyCommands') {
      mcp.calls?.push({method, body});
      return {ok:true, json:async () => ({ok:true, result:method === 'getMyCommands' ? [{command:'start', description:'Start'}] : true})};
    }
    if (method === 'sendMessage') sent.push(body);
    return { ok:true, json:async()=>({ok:true,result:true}) };
  };
  try {
    await runBot({botConfig:mcp.botConfig,readMcpBearer:mcp.read,store:{read:async()=>({revision:0,stops:[]})},fetchSnapshot:async()=>({}),searchStops:async()=>[],stopOptions:async()=>({}),render:async()=>{},getDeviceConnectionInfo,signal:ctrl.signal,fetch});
    return sent;
  } finally { process.env = prior; }
}

test('owner gets one exact code entity and the menu exposes Connect device', async t => {
  const connection = "http://192.168.1.2:8088/?token=a%2Bb%26c%25%23'!";
  let reads = 0;
  const sent = await drive(t, [[message(1, '/settings'), message(2, '/connect'), message(3, 'Connect device')], []], async()=>{ reads++; return connection; });
  assert.equal(reads, 2);
  assert.deepEqual(sent[0].reply_markup.keyboard, [['Departures','Image'],['Stops','Settings'],['Connect device']]);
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

test('/mcp reads the bearer only for the configured private owner and sends a single copyable prompt', async (t) => {
  const dummy = 'b'.repeat(64);
  let reads = 0;
  const sent = await drive(
    t,
    [
      [
        message(1, '/mcp', { chatType: 'group' }),
        message(2, '/mcp', { chatType: 'supergroup' }),
        message(3, '/mcp', { chatId: 999, from: 999, username: 'release_owner' }),
        message(4, '/mcp', { chatId: 999 }),
        message(5, '/mcp', { from: 999 }),
        message(6, '/mcp', { username: 'renamed_owner' }),
      ],
      [],
    ],
    undefined,
    owner,
    '@release_owner',
    {
      bound: true,
      read: async () => {
        reads++;
        return dummy;
      },
    },
  );
  assert.equal(reads, 1);
  assert.equal(sent.length, 1);
  const [reply] = sent;
  assert.equal(reply.chat_id, String(owner));
  assert.deepEqual(reply.entities, [{ type: 'pre', offset: 0, length: reply.text.length }]);
  assert.equal(reply.link_preview_options.is_disabled, true);
  assert.equal(reply.disable_notification, true);
  assert.ok(reply.text.includes('https://mcp.example.org/mcp'));
  for (const phrase of [
    'NWSPPR',
    'Streamable HTTP',
    'home LAN',
    'Tailscale',
    'local secret settings',
    'Never echo',
    'search_stops',
    'H0825',
  ]) {
    assert.ok(reply.text.includes(phrase));
  }
  assert.ok(reply.text.endsWith('Bearer ' + dummy));
  assert.equal(reply.text.split(dummy).length, 2);
  assert.ok(!reply.text.includes('fake-env-token'));
});

test('/mcp cannot claim ownership with only a username', async (t) => {
  let reads = 0;
  const sent = await drive(
    t,
    [
      [message(1, '/mcp', { username: 'release_owner' }), message(2, 'MCP', { username: 'release_owner' })],
      [],
    ],
    undefined,
    owner,
    '@release_owner',
    {
      read: async () => {
        reads++;
        return 'd'.repeat(64);
      },
    },
  );
  assert.equal(reads, 0);
  assert.deepEqual(sent, []);
});

test('/mcp fails without exposing malformed secret material', async (t) => {
  const sent = await drive(t, [[message(1, '/mcp')], []], undefined, owner, '@release_owner', {
    bound: true,
    read: async () => 'invalid-private-material',
  });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].text, 'Update failed. Check the server and try again.');
});

test('MCP button and command share the bot authorization and the same private reply', async (t) => {
  const second = 456789012;
  const users = await Promise.all(
    [owner, second].map((ownerId) => createOwnerAuthorization({ ownerId, dataDir: tmpdir() })),
  );
  const botConfig = {
    token: 'fake',
    authorized: async (update, options) => {
      for (const check of users) if (await check(update, options)) return true;
      return false;
    },
  };
  const privateUser = { chatId: second, from: second };
  let reads = 0;
  const sent = await drive(
    t,
    [
      [
        message(1, 'MCP'),
        message(2, 'MCP', privateUser),
        message(3, '/mcp', privateUser),
        message(4, 'MCP', { chatId: 999, from: 999 }),
        message(5, 'MCP', { chatId: owner, from: second }),
        message(6, '/mcp', { chatId: second, from: owner }),
        message(7, 'MCP', { ...privateUser, chatType: 'group' }),
        message(8, '/mcp', { ...privateUser, chatType: 'supergroup' }),
        {
          update_id: 9,
          callback_query: {
            id: 'test',
            from: { id: second },
            message: { chat: { id: second, type: 'private' }, text: 'MCP' },
            data: '/mcp',
          },
        },
        message(10, 'MCP', { chatId: String(second), from: String(second) }),
      ],
      [],
    ],
    undefined,
    owner,
    undefined,
    {
      botConfig,
      read: async () => {
        reads++;
        return 'd'.repeat(64);
      },
    },
  );
  assert.equal(reads, 3);
  assert.deepEqual(
    sent.map((reply) => reply.chat_id),
    [String(owner), String(second), String(second)],
  );
  assert.deepEqual(sent[1], sent[2]);
  assert.equal(sent[0].text, sent[1].text);
});

test('MCP keyboard uses an existing trusted binding and preserves device pairing', async (t) => {
  let reads = 0;
  const calls = [];
  const sent = await drive(
    t,
    [
      [
        message(1, '/start'),
        message(2, 'MCP'),
        message(3, 'Connect device'),
        message(4, 'MCP', { from: 999, chatId: 999, username: 'release_owner' }),
        message(5, 'MCP', { chatType: 'group' }),
        message(6, '/start', { chatType: 'group' }),
        message(7, '/start', { from: 999, chatId: 999 }),
      ],
      [],
    ],
    async () => 'device-fixture',
    owner,
    '@release_owner',
    {
      bound: true,
      calls,
      read: async () => {
        reads++;
        return 'e'.repeat(64);
      },
    },
  );
  assert.equal(reads, 1);
  assert.equal(sent.length, 3);
  assert.deepEqual(sent[0].reply_markup.keyboard, [
    ['Departures', 'Image'],
    ['Stops', 'Settings'],
    ['Connect device'],
    ['MCP'],
  ]);
  assert.deepEqual(
    calls.map((c) => c.method),
    ['getMyCommands', 'setMyCommands'],
  );
  for (const { body } of calls) assert.deepEqual(body.scope, { type: 'chat', chat_id: owner });
  assert.deepEqual(
    calls[1].body.commands.map((c) => c.command),
    ['start', 'mcp'],
  );
  assert.ok(sent[1].text.includes('Streamable HTTP'));
  assert.equal(sent[2].text, 'Paste this into the device setup page:\ndevice-fixture');
});

test('a username claimed during this session cannot unlock the MCP bearer', async (t) => {
  let reads = 0;
  const sent = await drive(
    t,
    [[message(1, '/start', { username: 'release_owner' }), message(2, 'MCP'), message(3, '/mcp')], []],
    undefined,
    owner,
    '@release_owner',
    {
      read: async () => {
        reads++;
        return 'd'.repeat(64);
      },
    },
  );
  assert.equal(reads, 0);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].text, 'Choose an action.');
});
