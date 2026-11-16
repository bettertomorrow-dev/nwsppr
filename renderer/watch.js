import { watch } from 'node:fs';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = new URL('.', import.meta.url);
const sources = new Set(['template.html', 'template.js', 'index.js', 'cli.js']);
let child, timer, pending = true, stopping = false;

function render() {
  if (stopping || child || !pending) return;
  pending = false;
  child = spawn(process.execPath, ['cli.js'], {cwd:fileURLToPath(root), stdio:'inherit'});
  child.once('error', error => console.error(error.message));
  child.once('close', code => {
    child = null;
    if (stopping) return;
    console.log(code === 0 ? 'Preview updated.' : 'Render failed; waiting for a change.');
    render();
  });
}

function changed() {
  pending = true;
  clearTimeout(timer);
  timer = setTimeout(render, 150);
}

// Watch directories so editor saves that replace a file remain observable.
const watchers = [
  watch(root, (_event, name) => { if (sources.has(String(name))) changed(); }),
  watch(new URL('icons/', root), changed),
  watch(new URL('fonts/', root), changed),
];

function stop() {
  stopping = true;
  clearTimeout(timer);
  for (const watcher of watchers) watcher.close();
  // Let an active render finish so its browser can close normally.
}
process.once('SIGINT', stop);
process.once('SIGTERM', stop);

console.log('Watching template, renderer code, icons and fonts. Ctrl+C to stop.');
render();
