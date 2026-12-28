// Collects the licenses of the packages bundled in the renderer.
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const root = path.join(import.meta.dirname, '..');
const lock = JSON.parse(readFileSync(path.join(root, 'package-lock.json'), 'utf8')).packages;
const buildOnly = new Set(['electron', 'electron-builder', 'vite', '@vitejs/plugin-vue2', 'sass', 'playwright-core']);

const seen = new Set();
const resolve = (name, from) => {
  for (let dir = from; ; dir = dir.slice(0, Math.max(0, dir.lastIndexOf('/node_modules/')))) {
    const key = `${dir ? `${dir}/` : ''}node_modules/${name}`;
    if (lock[key]) return key;
    if (!dir) return null;
  }
};
const visit = (key) => {
  if (!key || seen.has(key)) return;
  seen.add(key);
  Object.keys(lock[key].dependencies || {}).forEach(name => visit(resolve(name, key)));
};
Object.keys(lock[''].devDependencies).filter(name => !buildOnly.has(name)).forEach(name => visit(resolve(name, '')));

const sections = [...seen].sort().map((key) => {
  const dir = path.join(root, key);
  const file = existsSync(dir) && readdirSync(dir).find(name => /^(licen[sc]e|copying)/i.test(name));
  return [`${key.replace(/^.*node_modules\//, '')} ${lock[key].version} (${lock[key].license || 'see package'})`,
    file ? readFileSync(path.join(dir, file), 'utf8').trim() : ''].join('\n\n');
});
writeFileSync(path.join(root, 'dist/third-party-licenses.txt'), `${sections.join(`\n\n${'-'.repeat(80)}\n\n`)}\n`);
