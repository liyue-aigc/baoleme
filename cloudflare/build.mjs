import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, copyFileSync, readFileSync, readdirSync, rmSync, writeFileSync, lstatSync } from 'node:fs';
import { join, resolve, dirname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const basePath = '/topic';
const build = join(root, '.cloudflare');
const site = join(build, 'site');
const output = join(build, 'public');
const entry = join(build, 'entry.ts');
// A separate Next project excludes server routes from static export and leaves local .next intact.
if (existsSync(build) && lstatSync(build).isSymbolicLink()) throw new Error('Unexpected staging symlink');
for (const path of [site, output, entry]) {
  if (dirname(path) !== build || (existsSync(path) && lstatSync(path).isSymbolicLink()))
    throw new Error('Invalid staging path');
  rmSync(path, { force: true, recursive: true });
}
mkdirSync(site, { recursive: true });
for (const file of ['package.json', 'tsconfig.json', 'postcss.config.mjs', 'app/layout.tsx', 'app/page.tsx',
  'app/globals.css', 'app/icon.svg', 'components', 'lib']) {
  const files = lstatSync(join(root, file)).isDirectory()
    ? readdirSync(join(root, file), { recursive: true }).filter(f => /\.tsx?$/.test(f) || f === 'translations.json').map(f => join(file, f))
    : [file];
  for (const path of files) {
    mkdirSync(dirname(join(site, path)), { recursive: true });
    copyFileSync(join(root, path), join(site, path));
  }
}
writeFileSync(join(site, 'next.config.mjs'), 'export default ' + JSON.stringify({
  output: 'export', basePath, poweredByHeader: false, devIndicators: false, turbopack: { root },
}));
const result = spawnSync(process.execPath, [join(root, 'node_modules/next/dist/bin/next'), 'build'], {
  cwd: site, stdio: 'inherit',
  env: { ...process.env, NEXT_PUBLIC_BASE_PATH: basePath, NEXT_TELEMETRY_DISABLED: '1' },
});
if (result.error) throw result.error;
if (result.status !== 0) process.exit(result.status || 1);

const out = join(site, 'out');
function publish(from, path) {
  const dest = resolve(output, path);
  if (!dest.startsWith(output + sep) || !lstatSync(from).isFile()) throw new Error('Invalid public file');
  const content = readFileSync(from);
  if (/monid_(?:live|test)_[\w-]{12,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|(?:api_token|oauth_token)\s*=\s*["'][\w-]{16,}/i.test(content.toString('latin1')))
    throw new Error('Possible credential in bundle. Upload blocked.');
  mkdirSync(dirname(dest), { recursive: true });
  copyFileSync(from, dest);
}
const html = readFileSync(join(out, 'index.html'), 'utf8');
const src = Array.from(html.matchAll(/(?:href|src)="(\/[^"]*)"/g), m => m[1]);
if (src.length < 2 || src.some(p => !p.startsWith(basePath + '/')))
  throw new Error('An asset is missing the /topic prefix: ' + src.join(', '));
publish(join(out, 'index.html'), 'index.html');
publish(join(root, 'app/icon.svg'), 'icon.svg');
for (const file of ['preview/covers.png', 'preview/items.json', 'brand/tt.svg', 'brand/rd.svg', 'brand/dy.svg', 'brand/yt.svg'])
  publish(join(root, 'public', file), file);
const statics = join(out, '_next/static');
for (const file of readdirSync(statics, {recursive: true})) {
  if (/\.(js|css|woff2?)$/.test(file)) publish(join(statics, file), join('_next/static', file));
}
for (const path of src) {
  const clean = path.slice(basePath.length).split('?')[0];
  if (!existsSync(join(output, clean))) throw new Error('Missing static asset ' + path);
}
const hashes = new Set();
for (const [,attrs,script] of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
  if (!/\bsrc\s*=/.test(attrs) && script)
    hashes.add("'sha256-" + createHash('sha256').update(script.replace(/\r\n?/g, '\n')).digest('base64') + "'");
}
if (!hashes.size) throw new Error('Check the Next.js script policy');
writeFileSync(entry, "import { createWorker } from '../cloudflare/worker';\nexport default createWorker(" +
  JSON.stringify([...hashes].join(' ')) + ', ' + JSON.stringify(basePath) + ');\n');
console.log('Cloudflare package ready, inline scripts pinned by ' + hashes.size + ' CSP hashes.');
