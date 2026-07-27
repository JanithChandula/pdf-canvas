// Dev-only static server for exercising the viewer outside the extension:
//   node tools/dev-server.mjs   ->  http://localhost:8321/viewer/viewer.html?file=/tools/fixtures/sample.pdf
// Serves the project root (so /viewer and /libs resolve exactly like the
// packaged extension) and accepts PUT /tools/fixtures/<name> so in-browser
// test scripts can save export results for inspection. Not part of the
// extension; Chrome ignores this directory when loading unpacked.
import { createServer } from 'node:http';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { join, normalize, extname, basename, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = normalize(join(dirname(fileURLToPath(import.meta.url)), '..'));
const MIME = {
  '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript',
  '.mjs': 'text/javascript', '.pdf': 'application/pdf', '.json': 'application/json',
  // application/wasm lets pdf.js use streaming WASM compilation for its
  // JPEG2000/JBIG2/color decoders.
  '.wasm': 'application/wasm',
};

createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (req.method === 'PUT' && url.pathname.startsWith('/tools/fixtures/')) {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const dir = join(ROOT, 'tools', 'fixtures');
    await mkdir(dir, { recursive: true });
    const name = basename(url.pathname);
    await writeFile(join(dir, name), Buffer.concat(chunks));
    res.writeHead(200).end('saved ' + name);
    return;
  }
  try {
    const path = normalize(join(ROOT, decodeURIComponent(url.pathname)));
    if (!path.startsWith(ROOT)) throw new Error('outside root');
    const data = await readFile(path);
    res.writeHead(200, { 'Content-Type': MIME[extname(path)] || 'application/octet-stream' });
    res.end(data);
  } catch {
    res.writeHead(404).end('not found');
  }
}).listen(8321, () => console.log('dev server: http://localhost:8321'));
