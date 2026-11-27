// 零依赖静态服务器：仅供本地打开 model-studio 使用。
// 用法：node serve.mjs [--port=8791] [--no-open]
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import net from 'node:net';

const dir = path.dirname(fileURLToPath(import.meta.url));
const argv = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=')));
const requestedPort = Number(argv.port || 8791);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.gif': 'image/gif', '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon', '.webp': 'image/webp',
};

function portAvailable(port) {
  return new Promise((resolve) => {
    const s = net.createServer();
    s.unref();
    s.once('error', () => resolve(false));
    s.listen({ port, host: '127.0.0.1', exclusive: true }, () => s.close(() => resolve(true)));
  });
}

async function pickPort(start) {
  let p = start;
  for (let i = 0; i < 20; i += 1) {
    if (await portAvailable(p)) return p;
    p += 1;
  }
  throw new Error(`找不到可用端口（已尝试 ${start}–${p - 1}）`);
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://127.0.0.1');
    let rel = decodeURIComponent(url.pathname);
    if (rel === '/favicon.ico') { res.writeHead(204).end(); return; }
    if (rel === '/' || rel === '') rel = '/index.html';
    const clean = path.normalize(rel).replace(/^([/\\])+/, '');
    const file = path.join(dir, clean);
    if (!file.startsWith(dir)) { res.writeHead(403).end('Forbidden'); return; }
    const s = await stat(file);
    if (!s.isFile()) { res.writeHead(404).end('Not Found'); return; }
    const body = await readFile(file);
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(body);
  } catch (e) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Not Found');
  }
});

const port = await pickPort(requestedPort);
const url = `http://127.0.0.1:${port}/index.html`;
server.listen(port, '127.0.0.1', () => {
  console.log('3D 方块模型工作台已启动：');
  console.log('  ' + url);
  console.log('按 Ctrl+C 停止服务。');
  if (argv['no-open'] !== undefined && argv['no-open'] !== 'true') return;
  if (process.platform === 'win32') spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore' }).unref();
  else if (process.platform === 'darwin') spawn('open', [url], { detached: true, stdio: 'ignore' }).unref();
  else spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
});
server.on('error', (e) => { console.error('服务器启动失败：' + e.message); process.exit(1); });
