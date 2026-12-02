import { readFile } from 'node:fs/promises';

export async function readSecret(name, file = process.env[`${name}_FILE`]) {
  const value = process.env[name] ?? await readFile(file, 'utf8');
  if (!value.trim()) throw Error('Missing credential');
  return value.trim();
}
