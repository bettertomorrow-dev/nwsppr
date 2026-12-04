import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDeviceConnectionInfo, parseAdvertisedBaseUrl, parseConnectionString } from './connection-info.js';

const fixtures = JSON.parse(await readFile(new URL('../firmware/informer/connection-fixtures.json', import.meta.url), 'utf8'));

test('shared connection fixtures parse and valid values serialize back to equivalent credentials', () => {
  for (const fixture of fixtures) {
    if (!fixture.valid) {
      assert.throws(() => parseConnectionString(fixture.input));
      continue;
    }
    const parsed = parseConnectionString(fixture.input);
    assert.equal(parsed.endpoint, fixture.endpoint);
    assert.equal(parsed.token, fixture.token);
    const canonical = `${parsed.endpoint.replace('/v1/frame', '')}/?token=${encodeURIComponent(parsed.token)}`;
    assert.deepEqual(parseConnectionString(canonical), parsed);
  }
});

test('connection strings use strict IPv4 and decimal port grammar, without advertisement reachability rules', () => {
  for (const host of ['0.0.0.0', '127.0.0.1', '224.0.0.1', '192.168.1.255']) {
    assert.equal(parseConnectionString(`http://${host}:80/?token=x`).token, 'x');
  }
  for (const port of ['01', '00080', '123456']) assert.throws(() => parseConnectionString(`http://192.168.1.2:${port}/?token=x`));
  for (const host of ['192.168.001.2', '256.1.1.1', '192.168.1']) assert.throws(() => parseConnectionString(`http://${host}:80/?token=x`));
  assert.equal(parseConnectionString('\vhttp://192.168.1.2:80/?token=x\f').token, 'x');
});

test('provider reads the existing token on each call and serializes without rotating it', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'connection-info-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const tokenFile = join(dir, 'token');
  await writeFile(tokenFile, "a+b&c%#'!\n");
  const get = createDeviceConnectionInfo({ baseUrl: 'http://192.168.100.22:8088/', tokenFile });
  const expected = `http://192.168.100.22:8088/?token=${encodeURIComponent("a+b&c%#'!")}`;
  assert.equal(await get(), expected);
  assert.equal(await get(), expected);
  await writeFile(tokenFile, 'changed');
  assert.equal(await get(), 'http://192.168.100.22:8088/?token=changed');
});

test('advertised base URL rejects unsafe hosts and malformed URL shapes', () => {
  for (const value of [undefined, 'http://localhost:8088/', 'http://0.0.0.0:8088/', 'http://127.0.0.1:8088/', 'http://224.1.2.3:8088/', 'http://255.255.255.255:8088/', 'http://192.168.1.255:8088/', 'https://192.168.1.2:8088/', 'http://192.168.1.2/', 'http://192.168.1.2:65536/', 'http://192.168.001.2:8088/', 'http://192.168.1.2:8088/path']) {
    assert.throws(() => parseAdvertisedBaseUrl(value));
  }
  assert.deepEqual(parseAdvertisedBaseUrl('http://192.168.1.2:1/'), { host: '192.168.1.2', port: '1' });
});

test('provider redacts missing or invalid token configuration', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'connection-info-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const tokenFile = join(dir, 'token');
  const missing = createDeviceConnectionInfo({ baseUrl: 'http://192.168.1.2:8088/', tokenFile });
  await assert.rejects(missing(), { message: 'Device connection info unavailable' });
  await writeFile(tokenFile, 'bad token');
  await assert.rejects(missing(), { message: 'Device connection info unavailable' });
});
