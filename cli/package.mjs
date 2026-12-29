import { build } from 'esbuild';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, mkdtempSync, writeFileSync, readFileSync, readdirSync,
  lstatSync, chmodSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const dist = join(root, 'dist');
mkdirSync(dist, {recursive:true});
const dir = mkdtempSync(join(dist, 'package-'));
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const {name, version, description, license, homepage, repository} = pkg;
writeFileSync(join(dir, 'package.json'), JSON.stringify({
  name, version, description, license, homepage, repository,
  engines: {node: '>=22.0.0'}, type:'module', bin: { baoleme:'./baoleme.mjs' },
  files:['baoleme.mjs','public','LICENSE','THIRD_PARTY_NOTICES.txt'],
}, null, 2) + '\n');
const entry = join(dir, 'baoleme.mjs');
await build({ absWorkingDir:root, entryPoints:['cli/server.mjs'], outfile:entry,
  bundle:true, platform:'node', format:'esm', target:'node22', legalComments:'inline',
  banner:{js:'#!/usr/bin/env node'}, charset:'utf8', tsconfig:'tsconfig.json' });
chmodSync(entry, 0o755);
copyFileSync(join(root, 'LICENSE'), join(dir, 'LICENSE'));
const modules = ['next','react','react-dom','scheduler','lucide-react','idb','tailwindcss','styled-jsx'];
writeFileSync(join(dir, 'THIRD_PARTY_NOTICES.txt'),modules.map(module => {
  const folder = join(root, 'node_modules', module);
  const file = readdirSync(folder).find(f => /^licen[cs]e(\.md|\.txt)?$/i.test(f));
  if (!file) throw Error('Missing license for ' + module);
  return module + '\n\n' + readFileSync(join(folder,file),'utf8');
}).join('\n\n'));
const assets = join(root, '.cloudflare', 'public');
for (const path of readdirSync(assets, { recursive:true })) {
  const file = join(assets, path);
  if (!lstatSync(file).isFile()) continue;
  if (!/\.(?:html|js|json|css|svg|png|woff2?)$/.test(path)) throw Error('Unexpected asset: '+path);
  const target = join(dir, 'public', path);
  mkdirSync(dirname(target), { recursive:true });
  copyFileSync(file, target);
}
for (const file of readdirSync(dir, {recursive:true})) {
  const path = join(dir,file);
  if (lstatSync(path).isFile() && /(?:monid_(?:live|test)_[\w-]{12,}|gh[pousr]_[\w-]{24,}|github_pat_[\w-]{25,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|(?:oauth_token|api_token)\s*=\s*["'][\w-]{16,})/i.test(readFileSync(path,'latin1')))
    throw Error('Possible credential in release. Packaging blocked.');
}
if (!process.env.npm_execpath) throw Error('Use npm run package:cli');
const result = spawnSync(process.execPath, [process.env.npm_execpath,'pack','--silent','--ignore-scripts','--pack-destination',dist], {cwd:dir, stdio:'inherit'});
if (result.status !== 0) process.exit(result.status || 1);
const bundle = join(dist,'baoleme.tgz');
copyFileSync(join(dist,name+'-'+version+'.tgz'), bundle);
writeFileSync(join(dist,'SHA256SUMS.txt'), createHash('sha256').update(readFileSync(bundle)).digest('hex')+'  baoleme.tgz\n');
console.log('Ready for GitHub Releases: dist/baoleme.tgz, dist/SHA256SUMS.txt');
