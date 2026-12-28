import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import * as sass from 'sass';

const require = createRequire(import.meta.url);
const styles = path.join(import.meta.dirname, '../vendor/stackedit/src/styles');

const inlineFont = file =>
  `url(data:font/${path.extname(file).slice(1)};base64,${readFileSync(file).toString('base64')})`;

const compile = (name) => {
  const { css } = sass.compile(path.join(styles, name), {
    style: 'compressed',
    loadPaths: [path.join(import.meta.dirname, '../node_modules')],
    quietDeps: true,
    logger: sass.Logger.silent,
  });
  return css.replace(/^\uFEFF/, '')
    .replace(/url\(["']?(\.\.\/assets\/fonts\/[^"')]+)["']?\)/g, (match, file) => inlineFont(path.join(styles, file)));
};

const katex = () => {
  const file = require.resolve('katex/dist/katex.min.css');
  // Chromium and every current browser support woff2, skip the other formats
  return readFileSync(file, 'utf8')
    .replace(/src:url\((fonts\/[^)]+\.woff2)\) format\("woff2"\)[^;}]*/g, (match, font) =>
      `src:${inlineFont(path.join(path.dirname(file), font))} format("woff2")`);
};

/** Self-contained equivalent of https://stackedit.io/style.css */
export function buildExportCss() {
  const css = [katex(), ...['fonts.scss', 'prism.scss', 'base.scss'].map(compile)].join('\n');
  const external = css.match(/url\((?!["']?data:)[^)]*\)/);
  if (external) throw new Error(`Export stylesheet is not self-contained: ${external[0]}`);
  if (css.includes('</style')) throw new Error('Export stylesheet can not be inlined');
  return css;
}
