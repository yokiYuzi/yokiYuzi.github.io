// Development only. Real credentials, Firebase, and the GitHub adapter are never loaded.
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import {
  constants, cpSync, createReadStream, existsSync, lstatSync, mkdirSync, mkdtempSync,
  readFileSync, readdirSync, rmSync, rmdirSync, statSync, writeFileSync
} from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { basename, dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { asError, dispatch } from '../functions/src/api.js';
import { check, Problem } from '../functions/src/common.js';
import { memoryStore } from './memory.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const port = Number(process.env.PORT || 4173);
check(Number.isInteger(port) && port > 0 && port <= 65535, 'Invalid PORT.');
const host = '127.0.0.1:' + port;
const origin = 'http://' + host;
const workspace = mkdtempSync(join(tmpdir(), 'one-line-preview-'));
const source = join(workspace, 'source');
let output;
process.once('exit', () => rmSync(workspace, { recursive: true, force: true }));
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => process.exit(0));

const inputs = ['index.html', 'robots.txt', 'sitemap.xml', '404.html', 'admin', 'archives',
  'assets', 'blog', 'column', 'content', 'css', 'display', 'guestbook', 'js', 'resume',
  'vendor', 'visitors', 'write'];
const ignored = new Set(['node_modules', 'phoenix Photos', 'README.md']);
for (const name of inputs) {
  if (!existsSync(join(root, name))) continue;
  cpSync(join(root, name), join(source, name), {
    recursive: true, mode: constants.COPYFILE_FICLONE,
    filter(path) {
      return !basename(path).startsWith('.') && !ignored.has(basename(path)) &&
        !lstatSync(path).isSymbolicLink();
    }
  });
}
// Keep the real generated configuration out of the preview, including local file aliases.
const config = "export default {api:'/api',preview:true};\n";
writeFileSync(join(source, 'vendor/config.js'), config);

function build(sha) {
  const next = join(workspace, sha);
  try {
    execFileSync('python3', ['-B', join(root, 'tools/build_site.py'), '--root', source,
      '--output', next, '--skip-livephotos'], {
      cwd: workspace, timeout: 90000,
      env: { PATH: dirname(process.execPath) + ':' + process.env.PATH, GITHUB_SHA: sha },
    });
  } catch (error) {
    rmSync(next, { recursive: true, force: true });
    console.error('Preview build failed:', error.message);
    throw new Problem(400, 'The local build failed. Check the preview console.');
  }
  const previous = output;
  output = next;
  if (previous) rmSync(previous, { recursive: true, force: true });
}

function inside(directory, path) {
  const file = resolve(directory, path);
  check(file.startsWith(directory + sep) && !file.includes('\0'), 'Invalid preview path.');
  return file;
}

function write(path, content) {
  const file = inside(source, path);
  if (content === null) {
    rmSync(file, { force: true });
    // The Markdown build expects every existing slug folder to contain metadata.
    const dir = dirname(file);
    if (dir !== source && !readdirSync(dir).length) rmdirSync(dir);
  } else {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, content);
  }
}

const revision = () => randomBytes(20).toString('hex');
const initial = new Map();
for (const path of readdirSync(source, { recursive: true })) {
  if (/^(?:blog|column|content)\/.+\.(?:html|md|json)$/.test(path)) {
    initial.set(path, readFileSync(inside(source, path)));
  }
}
const history = [{ sha: revision(), date: new Date().toISOString(), title: 'Local snapshot',
  files: initial, touched: new Set(initial.keys()) }];
const latest = () => history.at(-1);
function version(ref) {
  const snapshot = history.find(row => row.sha === ref);
  check(snapshot, 'Local revision not found.', 404);
  return snapshot;
}

// Snapshots share unchanged article buffers. Large assets stay on disk.
const repository = {
  head: () => latest().sha,
  files: ref => [...version(ref).files.keys()],
  read: (path, ref) => version(ref).files.get(path)?.toString('utf8') ?? null,
  history: path => history.filter(row => row.touched.has(path)).slice(-20).reverse()
    .map(({ sha, title, date }) => ({ sha, title, date })),
  status: sha => version(sha) && 'published',
  commit(ref, changes, title) {
    check(latest().sha === ref, 'The preview changed. Reload your draft.', 409);
    const sha = revision();
    const files = new Map(latest().files);
    const undo = new Map();
    try {
      for (const [path, content] of Object.entries(changes)) {
        check(/^(blog|column|content|assets\/uploads)\//.test(path) &&
          (content === null || Buffer.isBuffer(content)), 'Invalid local change.');
        const file = inside(source, path);
        undo.set(path, existsSync(file) ? readFileSync(file) : null);
        write(path, content);
        if (!path.startsWith('assets/')) {
          if (content === null) files.delete(path);
          else files.set(path, content);
        }
      }
      build(sha);
    } catch (error) {
      for (const [path, previous] of undo) write(path, previous);
      throw error;
    }
    history.push({ sha, date: new Date().toISOString(), title, files, touched: new Set(undo.keys()) });
    return sha;
  }
};

const manifest = async () => JSON.parse(readFileSync(join(output, 'articles.json'), 'utf8'));
const store = memoryStore();
async function api(req, route) {
  check(req.method === 'POST' && /^application\/json(?:;|$)/i.test(req.headers['content-type'] ?? ''),
    'Use JSON POST.', 405);
  const role = req.headers['x-preview-role'] ?? null;
  check([null, 'reader', 'owner'].includes(role), 'Invalid preview role.', 403);
  const actor = { uid: role, name: role === 'owner' ? 'Chang Wang' : 'Reader', ownerId: 'owner',
    owner: role === 'owner', rateKey: role || 'guest' };
  const limit = route === 'drafts/upload' ? 10000000 : route.startsWith('comments/') ? 16000 : 1800000;
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    check(size <= limit, 'Request too large.', 413);
    chunks.push(chunk);
  }
  let body;
  try { body = JSON.parse(Buffer.concat(chunks).toString()); }
  catch { throw new Problem(400, 'Invalid JSON.'); }
  return dispatch({ actor, store, manifest, repository: () => repository }, route, body);
}

const mime = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.json': 'application/json', '.txt': 'text/plain', '.xml': 'application/xml', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.pdf': 'application/pdf',
  '.zip': 'application/zip', '.mp4': 'video/mp4'
};
function serve(res, pathname, head) {
  let path;
  try { path = decodeURIComponent(pathname.slice(1)); }
  catch { throw new Problem(400, 'Invalid path.'); }
  if (!path || path.endsWith('/')) path += 'index.html';
  const file = inside(output, path);
  const stats = statSync(file, { throwIfNoEntry: false });
  if (stats?.isDirectory()) {
    res.writeHead(301, { Location: pathname + '/' }).end();
    return;
  }
  check(stats?.isFile(), 'Not found.', 404);
  const ext = extname(file).toLowerCase();
  res.setHeader('Content-Type', mime[ext] || 'application/octet-stream');
  if (head) return res.end();
  if (path === 'vendor/config.js') return res.end(config);
  if (ext === '.html') {
    let html = readFileSync(file, 'utf8')
      .replaceAll(/https:\/\/cdn\.jsdelivr\.net\/npm\/katex@[\d.]+\/dist\//g, '/vendor/katex/');
    if (path === 'visitors/index.html') {
      html = html.replace(/const FB_URL = '[^']+';/, "const FB_URL = 'YOUR_FIREBASE_URL';")
        .replaceAll(/<script src="https:\/\/[^"]+"><\/script>/g, '');
    }
    return res.end(html);
  }
  createReadStream(file).on('error', () => res.destroy()).pipe(res);
}

build(latest().sha);
createServer(async (req, res) => {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
  try {
    check(req.headers.host === host && (!req.headers.origin || req.headers.origin === origin) &&
      req.url.startsWith('/') && !req.url.startsWith('//'), 'Loopback requests only.', 403);
    const url = new URL(req.url, origin);
    check(url.origin === origin, 'Loopback requests only.', 403);
    if (url.pathname.startsWith('/api/')) {
      const result = await api(req, url.pathname.slice(5));
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(result));
    } else {
      check(['GET', 'HEAD'].includes(req.method), 'Method not allowed.', 405);
      serve(res, url.pathname, req.method === 'HEAD');
    }
  } catch (error) {
    if (!(error instanceof Problem)) console.error(error);
    const result = asError(error);
    res.writeHead(result.status, { 'Content-Type': 'application/json' }).end(JSON.stringify(result));
  }
}).listen(port, '127.0.0.1', () => console.log('Local preview at ' + origin + '/ · changes are temporary.'));
