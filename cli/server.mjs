import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Readable } from 'node:stream';
import { parseArgs } from 'node:util';
import worker from '../.cloudflare/entry.ts';
import { version } from '../package.json';

const help = '爆了么 · Baoleme ' + version + '\n\n  baoleme [--port 3210]\n  baoleme --version\n\n' +
  '简体中文 / English / 日本語 / 한국어\n' +
  '在浏览器打开下方地址，按 Ctrl+C 停止。请只在页面中填写 Key。\n' +
  'Open the local URL. Press Ctrl+C to stop. Enter your key in the browser only.\n' +
  'ブラウザで開き、Ctrl+C で停止します。キーは画面でのみ入力してください。\n' +
  '브라우저에서 열고 Ctrl+C로 종료합니다. 키는 화면에만 입력하세요.';
let flags;
try {
  flags = parseArgs({ options: {
    port: { type: 'string', short: 'p', default: '3210' },
    help: { type: 'boolean', short: 'h' }, version: { type: 'boolean', short: 'v' },
  }}).values;
} catch {
  console.error('Usage: baoleme [--port 3210] [--help] [--version]');
  process.exit(1);
}
if (flags.help || flags.version) {
  console.log(flags.version ? version : help);
  process.exit(0);
}
if (!/^\d+$/.test(flags.port) || Number(flags.port) < 1024 || Number(flags.port) > 65535) {
  console.error('Port must be 1024–65535.');
  process.exit(1);
}
const port = Number(flags.port);
const host = '127.0.0.1:' + port;
const base = 'http://' + host;
const root = fileURLToPath(new URL('./public/', import.meta.url));
const types = {
  '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html; charset=utf-8',
  '.png': 'image/png', '.json': 'application/json', '.svg': 'image/svg+xml',
  '.woff': 'font/woff', '.woff2': 'font/woff2',
};
function limiter(max) {
  const counters = new Map();
  return { async limit({ key }) {
    const minute = Math.floor(Date.now() / 60000);
    const current = counters.get(key);
    const count = current?.minute === minute ? current.count + 1 : 1;
    counters.set(key, { minute, count });
    return { success: count <= max };
  }};
}
const env = {
  API_LIMIT: limiter(120), META_LIMIT: limiter(20), RUN_LIMIT: limiter(60),
  ASSETS: { async fetch(req) {
    const path = join(root, new URL(req.url).pathname);
    const type = types[extname(path)];
    if (!type || !path.startsWith(root.endsWith(sep) ? root : root + sep)) return new Response(null, {status:404});
    try {
      const file = await readFile(path);
      return new Response(req.method === 'HEAD' ? null : file, {headers:{ 'Content-Type':type }});
    } catch { return new Response(null, {status:404}); }
  }},
};
const server = createServer({ requestTimeout: 150000, headersTimeout: 10000 }, async (req, res) => {
  try {
    // Check Host separately from origin to prevent DNS rebinding to a loopback service.
    if (req.headers.host !== host || !req.url?.startsWith('/') || req.url.startsWith('//')) {
      res.writeHead(403, { 'Cache-Control': 'no-store' }).end();
      return;
    }
    if (req.url === '/' && req.method === 'GET') {
      res.writeHead(302, { Location:'/topic', 'Cache-Control':'no-store' }).end();
      return;
    }
    const headers = new Headers();
    for (const name of ['content-type', 'content-encoding', 'content-length', 'origin', 'sec-fetch-site', 'x-monid-key'])
      if (typeof req.headers[name] === 'string') headers.set(name, req.headers[name]);
    const input = new Request(base + req.url, { method:req.method, headers,
      ...(req.method === 'POST' ? { body:Readable.toWeb(req), duplex:'half' } : {}) });
    const reply = await worker.fetch(input, env);
    res.writeHead(reply.status, Object.fromEntries(reply.headers));
    if (!reply.body) { res.end(); return; }
    Readable.fromWeb(reply.body).on('error', () => res.destroy()).pipe(res);
  } catch {
    if (!res.headersSent) res.writeHead(400, { 'Cache-Control':'no-store' });
    res.end();
  }
});
server.on('error', err => {
  console.error(err.code === 'EADDRINUSE' ? '端口已占用 / Port in use. Try baoleme --port ' +
    (port === 3211 ? '3212' : '3211') : 'Local server failed to start.');
  process.exitCode = 1;
});
server.listen(port, '127.0.0.1', () => {
  console.log('爆了么 · Baoleme ' + version + '\n\n  ' + base + '/topic\n\n  Ctrl+C  停止 / Stop / 停止 / 종료');
});
