// Bundles everything into one index.html that opens with a double-click.
import { build } from 'esbuild';
import { readFileSync, writeFileSync } from 'node:fs';

const out = await build({
  entryPoints: ['src/app.js'], bundle: true, minify: true, write: false, format: 'iife', target: 'es2022',
  define: { 'import.meta.url': '"file:///"' }, external: ['module', 'fs', 'url', 'node:*'], legalComments: 'none', charset: 'utf8',
});
const css = readFileSync('src/style.css', 'utf8');
const html = readFileSync('src/template.html', 'utf8')
  .replace('/*CSS*/', () => css)
  .replace('/*JS*/', () => out.outputFiles[0].text.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '\\x3C!--'));
writeFileSync('index.html', html);
console.log(`index.html ${(html.length / 1e6).toFixed(1)} MB`);
