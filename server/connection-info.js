import { readFile } from 'node:fs/promises';

function strictIPv4(host) {
  const parts = host.split('.');
  return parts.length === 4 && parts.every(x => /^(0|[1-9]\d{0,2})$/.test(x) && Number(x) <= 255);
}

function safeAdvertisedHost(host) {
  if (!strictIPv4(host)) return false;
  const parts = host.split('.');
  const [a,,,d] = parts.map(Number);
  return a !== 0 && a !== 127 && !(a >= 224) && d !== 255;
}

export function parseAdvertisedBaseUrl(value) {
  if (typeof value !== 'string') throw Error('Invalid connection configuration');
  const match = /^http:\/\/(\d{1,3}(?:\.\d{1,3}){3}):([1-9]\d{0,4})\/$/.exec(value);
  if (!match || !safeAdvertisedHost(match[1]) || Number(match[2]) > 65535) throw Error('Invalid connection configuration');
  return { host: match[1], port: match[2] };
}

export function parseConnectionString(value) {
  const text = String(value).replace(/^[\x09-\x0d\x20]+|[\x09-\x0d\x20]+$/g, '');
  const match = /^http:\/\/(\d{1,3}(?:\.\d{1,3}){3}):([1-9]\d{0,4})\/\?token=([^&#]*)$/.exec(text);
  if (!match || !strictIPv4(match[1]) || Number(match[2]) > 65535) throw Error('Invalid connection string');
  let token;
  try { token = decodeURIComponent(match[3]); } catch { throw Error('Invalid connection string'); }
  if (!/^[\x21-\x7e]{1,255}$/.test(token)) throw Error('Invalid connection string');
  return { endpoint: `http://${match[1]}:${match[2]}/v1/frame`, token };
}

export function createDeviceConnectionInfo({ baseUrl, tokenFile }) {
  return async function getDeviceConnectionInfo() {
    try {
      const { host, port } = parseAdvertisedBaseUrl(baseUrl);
      const token = (await readFile(tokenFile, 'utf8')).trim();
      if (!/^[\x21-\x7e]{1,255}$/.test(token)) throw Error();
      return `http://${host}:${port}/?token=${encodeURIComponent(token)}`;
    } catch {
      throw Error('Device connection info unavailable');
    }
  };
}
