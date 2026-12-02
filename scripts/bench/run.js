// Drag-performance benchmark in a hidden Electron (Chromium) window.
//   npm run bench            (300 classes)    BENCH_N=600 npm run bench
// Uses $ELECTRON, else `electron` on PATH.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { spawn, execFileSync } = require('child_process');

const root = path.join(__dirname, '..', '..');
const N = +process.env.BENCH_N || 300;
const stress = execFileSync(process.execPath, [path.join(root, 'scripts/gen-stress.js'), String(N)], { encoding: 'utf8' });
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2' };

const server = http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split('?')[0]);
  if (url === '/stress.puml') { res.end(stress); return; }
  const file = path.join(root, url);
  if (!file.startsWith(root) || !fs.existsSync(file)) { res.statusCode = 404; res.end(); return; }
  res.setHeader('content-type', types[path.extname(file)] || 'application/octet-stream');
  fs.createReadStream(file).pipe(res);
}).listen(0, '127.0.0.1', () => {
  const url = `http://127.0.0.1:${server.address().port}/scripts/bench/bench.html`;
  const out = path.join(require('os').tmpdir(), `umlgui-bench-${process.pid}.json`);
  const electron = process.env.ELECTRON || 'electron';
  const child = spawn(electron, ['--no-sandbox', path.join(__dirname, 'electron'), url, out], { stdio: 'ignore' });
  child.on('error', () => { console.error(`Could not start "${electron}". Set ELECTRON=/path/to/electron.`); server.close(); process.exit(1); });
  child.on('exit', () => {
    server.close();
    if (!fs.existsSync(out)) { console.error('benchmark produced no result'); process.exit(1); }
    const r = JSON.parse(fs.readFileSync(out, 'utf8'));
    fs.unlinkSync(out);
    if (r.error) { console.error(r.error); process.exit(1); }
    console.log(`${N} classes, ${r.edgesTotal} arrows`);
    console.log(`  full redraw (old way):  median ${r.old.medianFrame} ms/frame, p90 ${r.old.p90Frame} ms`);
    console.log(`  incremental (current):  median ${r.medianFrame} ms/frame, p90 ${r.p90Frame} ms`);
    console.log(`  drop (save layout): ${r.dropMs} ms, differs from fresh reload: ${r.afterDropDrift}`);
    console.log(`  arrows re-rendered per drag: ${r.edgesChanged}, full-redraw drift: ${r.fullRedrawMutations.length}`);
    console.log(`  functional: ${JSON.stringify(r.functional)}`);
    const ok = r.moved && r.fullRedrawMutations.length === 0 && r.afterDropDrift === 0 && r.functional.bendSaved && r.functional.afterEscape === 0;
    process.exit(ok ? 0 : 1);
  });
});
