import { timingSafeEqual } from 'node:crypto';
import { readSecret } from './secrets.js';

export function mcpEndpoint(host) {
  if (!host) return undefined;
  const labels = host.split('.');
  const validLabel = (label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label);
  if (host.length > 253 || labels.length < 2 || !labels.every(validLabel) || !/^[a-z]/.test(labels.at(-1))) {
    throw Error('Invalid MCP_PROXY_HOST');
  }
  return new URL('https://' + host + '/mcp');
}

export async function readMcpToken() {
  const token = await readSecret('MCP_TOKEN');
  const hslKey = await readSecret('HSL_API_KEY');
  if (!/^[a-f0-9]{64}$/.test(token) || token === hslKey) {
    throw Error('Invalid MCP token');
  }
  return token;
}

export function acceptsMcpToken(header, token) {
  const supplied = Buffer.from(header ?? '');
  const expected = Buffer.from('Bearer ' + token);
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}
