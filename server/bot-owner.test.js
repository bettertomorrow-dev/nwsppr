import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createOwnerAuthorization } from './bot-owner.js';

const message = (id, username, chat = {id, type:'private'}) => ({message:{from:{id,username},chat}});
const callback = (id, username, chat = {id, type:'private'}) => ({callback_query:{from:{id,username},message:{chat}}});
async function directory(t) {
  const dir = await mkdtemp(join(tmpdir(), 'owner-'));
  t.after(() => rm(dir, {recursive:true,force:true}));
  return dir;
}

test('only the configured username can bind, in its own private chat', async t => {
  const dataDir = await directory(t);
  const authorize = await createOwnerAuthorization({username:'@Release_Owner',dataDir});
  for (const update of [message(1,'other_owner'), message(1,undefined),
    message(1,'release_owner',{id:1,type:'group'}),
    message(1,'release_owner',{id:2,type:'private'}),
    callback(1,'other_owner'), {callback_query:{from:{id:1,username:'release_owner'}}},
    message(-1,'release_owner'), message(0,'release_owner'),
    {message:{from:{id:1,username:'release_owner',is_bot:true},chat:{id:1,type:'private'}}}]) {
    assert.equal(await authorize(update),false);
  }
  await assert.rejects(readFile(join(dataDir,'telegram-owner.json')), {code:'ENOENT'});
  assert.equal(await authorize(message(1,'RELEASE_OWNER')),true);
  assert.equal((await stat(join(dataDir,'telegram-owner.json'))).mode & 0o777, 0o600);
  assert.equal(await authorize(callback(1,'release_owner')),true);
});

test('binding survives restart and rename and rejects a reassigned username', async t => {
  const dataDir = await directory(t);
  const authorize = await createOwnerAuthorization({username:'release_owner',dataDir});
  assert.equal(await authorize(message(1,'release_owner')),true);
  const restarted = await createOwnerAuthorization({username:'@RELEASE_OWNER',dataDir});
  assert.equal(await restarted(message(1,'renamed_owner')),true);
  assert.equal(await restarted(callback(1,undefined)),true);
  assert.equal(await restarted(message(2,'release_owner')),false);
  assert.equal(await restarted(callback(2,'release_owner')),false);
  await assert.rejects(createOwnerAuthorization({username:'different_owner',dataDir}),
    {message:'Invalid Telegram owner binding'});
});

test('invalid configuration and damaged binding fail closed', async t => {
  const dataDir = await directory(t);
  for (const username of ['', '@', 'bad name', '@@owner', '12345', 'a'.repeat(33)]) {
    await assert.rejects(createOwnerAuthorization({username,dataDir}), {message:'Invalid Telegram configuration'});
  }
  for (const value of ['{', '{"username":"release_owner","id":0}', '{"username":"release_owner","id":"1"}']) {
    await writeFile(join(dataDir,'telegram-owner.json'),value);
    await assert.rejects(createOwnerAuthorization({username:'release_owner',dataDir}),
      {message:'Invalid Telegram owner binding'});
  }
});
