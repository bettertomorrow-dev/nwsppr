import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const entry = fileURLToPath(new URL('./mcp.js', import.meta.url));
const seed = `
const now=Math.floor(Date.now()/1000);
const stop={gtfsId:'HSL:1040409',code:'H0825',name:'Kampintori',desc:'Malminrinne'};
const current={alertHeaderText:'Notice',effectiveStartDate:now-5,effectiveEndDate:now+60};
const future={alertHeaderText:'Future notice',effectiveStartDate:now+60};
const tag={route:{shortName:'5',mode:'TRAM',alerts:[current,future]},stops:[stop,{gtfsId:'HSL:2',name:'Ruoholahti'}]};
const time={serviceDay:now,headsign:'Jätkäsaari',scheduledDeparture:120,realtimeDeparture:130,realtime:true,trip:{gtfsId:'HSL:trip1'}};
const other={...time,trip:{gtfsId:'HSL:trip2'},scheduledDeparture:240,realtime:false,realtimeDeparture:250};
const canceled={...other,trip:{gtfsId:'HSL:trip3'},scheduledDeparture:360,realtime:true,realtimeState:'CANCELED'};
globalThis.fetch=async(url,{body,headers})=>{
 if(headers['digitransit-subscription-key']!=='dummy') throw Error('missing test key');
 const {query,variables}=JSON.parse(body);
 const data=query.includes('stoptimesForPatterns') ?
  {stop:variables.id===stop.gtfsId ? {...stop,alerts:[current,future],stoptimesForPatterns:[{pattern:tag,stoptimes:[other,time,canceled]}]} : null}:
  query.includes('stop(id:') ? {stop:variables.id===stop.gtfsId?stop:null} :
  {stops:[stop,{gtfsId:'HSL:1040408',code:'H0824',name:'Kampintori'}]};
 return new Response(JSON.stringify({data}));
};
`;
const args = ['--import', 'data:text/javascript,' + encodeURIComponent(seed), entry];
const identity = { name: 'nwsppr-test', version: '1.0.0' };
const mcpToken = 'a'.repeat(64);
const auth = { Authorization: 'Bearer ' + mcpToken };

test('stdio MCP keeps duplicate names, resolves code, and separates live and scheduled times', async () => {
  const client = new Client(identity);
  const transport = new StdioClientTransport({
    command: process.execPath,
    args,
    env: { ...process.env, HSL_API_KEY: 'dummy' },
    stderr: 'pipe',
  });
  try {
    await client.connect(transport);
    assert.deepEqual((await client.listTools()).tools.map((t) => t.name).sort(), [
      'next_departures',
      'search_stops',
    ]);
    const names = await client.callTool({ name: 'search_stops', arguments: { query: 'Kampintori' } });
    assert.deepEqual(
      names.structuredContent.stops.map((x) => x.code),
      ['H0825', 'H0824'],
    );
    const exact = await client.callTool({ name: 'search_stops', arguments: { query: 'h0825' } });
    assert.equal(exact.structuredContent.stops[0].gtfsId, 'HSL:1040409');
    const results = await client.callTool({
      name: 'next_departures',
      arguments: { stop_id: 'HSL:1040409', route: '5', towards: 'Ruoholahti' },
    });
    const data = results.structuredContent;
    assert.equal(data.timeZone, 'Europe/Helsinki');
    assert.equal(data.alerts.length, 1);
    assert.equal(data.departures.length, 3);
    assert.deepEqual(
      data.departures.map((row) => row.realtime),
      [true, false, false],
    );
    assert.equal(data.departures[0].alerts.length, 1);
    assert.equal(data.departures[1].predictedAt, null);
    assert.equal(data.departures[2].status, 'CANCELED');
    assert.equal(
      (await client.callTool({ name: 'next_departures', arguments: { stop_id: 'HSL:0' } })).isError,
      true,
    );
    const none = await client.callTool({
      name: 'next_departures',
      arguments: { stop_id: 'HSL:1040409', route: '50' },
    });
    assert.deepEqual(none.structuredContent.departures, []);
  } finally {
    await client.close();
    await transport.close();
  }
});

test('loopback HTTP supports an MCP client and rejects browser Origin and foreign Host', async () => {
  const socket = createServer();
  socket.listen(0, '127.0.0.1');
  await once(socket, 'listening');
  const { port } = socket.address();
  await new Promise((resolve) => socket.close(resolve));
  const child = spawn(process.execPath, [...args, '--http'], {
    env: {
      ...process.env,
      HSL_API_KEY: 'dummy',
      MCP_TOKEN: mcpToken,
      MCP_PORT: String(port),
      MCP_BIND_HOST: '127.0.0.1',
      MCP_PROXY_HOST: 'mcp.home.example',
    },
    stdio: 'ignore',
  });
  const url = new URL(`http://127.0.0.1:${port}/mcp`);
  const transport = new StreamableHTTPClientTransport(url, { requestInit: { headers: auth } });
  const client = new Client(identity);
  try {
    let status;
    for (let i = 0; i < 60; i++) {
      try {
        status = (await fetch(url)).status;
        break;
      } catch {
        await new Promise((r) => setTimeout(r, 25));
      }
    }
    assert.equal(status, 401);
    const root = new URL('/', url);
    const page = await fetch(root);
    assert.equal(page.status, 200);
    assert.equal(page.headers.get('content-type'), 'text/html; charset=utf-8');
    const html = await page.text();
    assert.match(html, /<h1>NWSPPR\.<\/h1>/);
    assert.ok(!html.includes(mcpToken));
    const head = await fetch(root, { method: 'HEAD' });
    assert.equal(head.status, 200);
    assert.equal(Number(head.headers.get('content-length')), Buffer.byteLength(html));
    assert.equal(await head.text(), '');
    assert.equal((await fetch(root, { method: 'POST' })).status, 404);
    assert.equal((await fetch(new URL('/unknown', root))).status, 404);
    assert.equal((await fetch(new URL('/?query=1', root))).status, 404);
    assert.equal((await fetch(root, { headers: { origin: 'https://example.com' } })).status, 403);
    assert.equal((await fetch(url, { headers: auth })).status, 405);
    const denied = await fetch(url, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + 'b'.repeat(64) },
    });
    assert.equal(denied.status, 401);
    assert.equal(denied.headers.get('www-authenticate'), 'Bearer');
    assert.equal((await fetch(url, { headers: { origin: 'https://example.com' } })).status, 403);
    const { request } = await import('node:http');
    const checkHost = (host, target = url) =>
      new Promise((resolve, reject) => {
        const req = request(target, { headers: { ...auth, host } }, (res) => {
          res.resume();
          resolve(res.statusCode);
        });
        req.on('error', reject);
        req.end();
      });
    assert.equal(await checkHost('foreign.example'), 403);
    assert.equal(await checkHost('foreign.example', root), 403);
    assert.equal(await checkHost('mcp.home.example', root), 200);
    assert.equal(await checkHost('mcp.home.example.evil'), 403);
    assert.equal(await checkHost('mcp.home.example'), 405);
    await client.connect(transport);
    const result = await client.callTool({ name: 'search_stops', arguments: { query: 'HSL:1040409' } });
    assert.equal(result.structuredContent.stops[0].code, 'H0825');
  } finally {
    await client.close().catch(() => {});
    if (child.exitCode === null && child.signalCode === null) {
      const exited = once(child, 'exit');
      child.kill();
      await exited;
    }
  }
});

test('private endpoint rejects credentials, ports, IPs, wildcards and paths', async () => {
  const { mcpEndpoint } = await import('./mcp-connection.js');
  assert.equal(mcpEndpoint('mcp.example.org').href, 'https://mcp.example.org/mcp');
  for (const host of [
    'foo@bar.example',
    'host.example:8080',
    '127.0.0.1',
    '*.example.org',
    'host.example/path',
    'host.example?token=bad',
    'localhost',
  ]) {
    assert.throws(() => mcpEndpoint(host), /Invalid MCP_PROXY_HOST/);
  }
});

test('HTTP refuses public binds, missing proxy hosts and unsafe credentials', async () => {
  const cases = [
    { MCP_BIND_HOST: '0.0.0.0' },
    { MCP_BIND_HOST: '203.0.113.1' },
    { MCP_BIND_HOST: '172.30.250.2' },
    { MCP_TOKEN: '' },
    { MCP_TOKEN: 'too-short' },
    { HSL_API_KEY: mcpToken },
  ];
  for (const config of cases) {
    const child = spawn(process.execPath, [entry, '--http'], {
      env: { HSL_API_KEY: 'dummy', MCP_TOKEN: mcpToken, ...config },
      stdio: 'ignore',
      timeout: 5000,
    });
    const [code] = await once(child, 'exit');
    assert.equal(code, 1);
  }
});
