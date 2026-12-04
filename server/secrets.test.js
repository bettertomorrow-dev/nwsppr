import test from 'node:test';
import assert from 'node:assert/strict';
import { readSecret } from './secrets.js';
import { createDeviceConnectionInfo } from './connection-info.js';
import { searchStops } from './transport.js';

test('environment credentials supply device connection info and HSL requests', async t => {
  const prior = {...process.env}, priorFetch = globalThis.fetch;
  t.after(() => {process.env = prior; globalThis.fetch = priorFetch;});
  process.env.DEVICE_TOKEN = 'env+token';
  process.env.HSL_API_KEY = 'env-hsl-key';
  assert.equal(await createDeviceConnectionInfo({baseUrl:'http://192.168.1.2:8088/'})(),
    'http://192.168.1.2:8088/?token=env%2Btoken');
  globalThis.fetch = async (url, options) => {
    assert.equal(options.headers['digitransit-subscription-key'],'env-hsl-key');
    return {ok:true,json:async()=>({data:{stops:[]}})};
  };
  assert.deepEqual(await searchStops('Central'),[]);
  process.env.HSL_API_KEY = '';
  await assert.rejects(readSecret('HSL_API_KEY'),{message:'Missing credential'});
});
