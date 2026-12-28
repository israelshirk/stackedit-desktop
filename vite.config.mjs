import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue2';
import { buildExportCss } from './scripts/export-css.mjs';

const require = createRequire(import.meta.url);
const root = import.meta.dirname;
const vendor = path.join(root, 'vendor/stackedit');
const { version } = require('./package.json');

// StackEdit imports .md, .yml and .html files as strings.
const rawText = () => ({
  name: 'stackedit-raw-text',
  enforce: 'pre',
  resolveId(source, importer) {
    if (!importer?.startsWith(path.join(vendor, 'src')) || !/\.(md|yml|html)$/.test(source)) return null;
    // The suffix keeps Vite from handling .html files as pages
    return `${path.resolve(path.dirname(importer), source)}?text`;
  },
  load(id) {
    if (!id.endsWith('?text')) return null;
    const file = id.slice(0, -'?text'.length);
    this.addWatchFile(file);
    return `export default ${JSON.stringify(readFileSync(file, 'utf8'))};`;
  },
});

// Stylesheet inlined in HTML and PDF exports (upstream fetches it from stackedit.io).
const exportCss = () => ({
  name: 'stackedit-export-css',
  resolveId: id => (id === 'virtual:export-css' ? `\0${id}` : null),
  load: id => (id === '\0virtual:export-css'
    ? `export default ${JSON.stringify(buildExportCss())};`
    : null),
});

// Prism with every language, ordered by dependency (upstream patches node_modules for this).
const fullPrism = () => ({
  name: 'stackedit-full-prism',
  enforce: 'pre',
  resolveId: (id, importer) => (id === 'prismjs' && importer !== '\0full-prism' ? '\0full-prism' : null),
  load(id) {
    if (id !== '\0full-prism') return null;
    const { languages } = require('prismjs/components.json');
    const getLoader = require('prismjs/dependencies.js');
    const ids = getLoader(require('prismjs/components.json'), Object.keys(languages).filter(l => l !== 'meta')).getIds();
    return [
      "import Prism from 'prismjs/components/prism-core';",
      ...ids.map(lang => `import 'prismjs/components/prism-${lang}';`),
      'export default Prism;',
    ].join('\n');
  },
});

// markdown-it-imsize can measure pictures from the file system, which is off by default
// and can not work in a page.
const noImageMeasuring = () => ({
  name: 'stackedit-no-image-measuring',
  enforce: 'pre',
  resolveId: (id, importer) => (id === './imsize' && importer?.includes('markdown-it-imsize') ? '\0no-imsize' : null),
  load: id => (id === '\0no-imsize'
    ? "export default () => { throw new Error('Not supported'); };"
    : null),
});

export default defineConfig({
  root: path.join(root, 'src/renderer'),
  base: '/',
  plugins: [rawText(), exportCss(), fullPrism(), noImageMeasuring(), vue()],
  define: {
    VERSION: JSON.stringify(version),
    NODE_ENV: JSON.stringify('production'),
    global: 'globalThis',
  },
  resolve: {
    extensions: ['.mjs', '.js', '.vue', '.json'],
    alias: { '@stackedit': path.join(vendor, 'src') },
  },
  css: {
    preprocessorOptions: {
      scss: { loadPaths: [path.join(root, 'node_modules')], quietDeps: true, silenceDeprecations: ['import', 'global-builtin', 'color-functions', 'slash-div'] },
    },
  },
  worker: { format: 'iife' },
  build: {
    outDir: path.join(root, 'dist/renderer'),
    emptyOutDir: true,
    target: 'chrome140',
    modulePreload: { polyfill: false },
    chunkSizeWarningLimit: 4000,
  },
});
