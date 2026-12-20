import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const validId = id => /^[1-9]\d*$/.test(String(id)) && Number.isSafeInteger(Number(id));

export async function createOwnerAuthorization({ username, ownerId, dataDir }) {
  if (username === undefined) {
    if (!validId(ownerId)) throw Error('Invalid Telegram configuration');
  } else {
    if (!/^@?[a-zA-Z][a-zA-Z0-9_]{0,31}$/.test(username)) throw Error('Invalid Telegram configuration');
    username = username.replace(/^@/, '').toLowerCase();
  }
  const path = join(dataDir, 'telegram-owner.json');
  let boundId;
  if (username !== undefined) {
    try {
      const saved = JSON.parse(await readFile(path, 'utf8'));
      if (saved.username !== username || typeof saved.id !== 'number' || !validId(saved.id)) throw Error();
      boundId = saved.id;
    } catch (error) {
      if (error.code !== 'ENOENT') throw Error('Invalid Telegram owner binding');
    }
  }
  const hasConfiguredId = username === undefined || boundId !== undefined;
  return async (update, {requireConfiguredId = false} = {}) => {
    const sender = update.callback_query?.from ?? update.message?.from;
    const chat = update.callback_query?.message?.chat ?? update.message?.chat;
    if (chat?.type !== 'private' || sender?.is_bot || !validId(sender?.id) || chat.id !== sender.id) return false;
    if (requireConfiguredId && (!hasConfiguredId || update.callback_query || !Number.isSafeInteger(sender.id))) return false;
    if (username === undefined) return String(sender.id) === String(ownerId);
    if (boundId !== undefined) return sender.id === boundId;
    if (sender.username?.toLowerCase() !== username) return false;
    await writeFile(path, JSON.stringify({ username, id:sender.id }), {mode:0o600, flag:'wx'});
    boundId = sender.id;
    return true;
  };
}
