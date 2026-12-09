/* Node-only helpers: run real PlantUML, expand includes, apply the GUI layout to PlantUML's SVG. */
'use strict';
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

function splitCommand(s) {
  const out = [];
  s.replace(/"([^"]*)"|'([^']*)'|(\S+)/g, (m, a, b, c) => { out.push(a ?? b ?? c); return m; });
  return out;
}

/* Where to look for PlantUML, in order. Each candidate: { label, cmd: [exe, ...args] }.
 *   opts.command / opts.jar      explicit settings (umlgui.plantumlCommand / umlgui.plantumlJar)
 *   opts.preferred               host-provided, before PATH (e.g. the PlantUML extension's plantuml.jar setting)
 *   $PLANTUML_CMD / $PLANTUML_JAR
 *   `plantuml` on PATH
 *   opts.fallback                host-provided, last (e.g. jars bundled inside installed PlantUML extensions) */
function javaExe(opts) {
  return opts.java || 'java';
}
function candidates(opts = {}) {
  const list = [];
  const java = javaExe(opts);
  if (opts.command) list.push({ label: 'UML GUI › PlantUML Command', cmd: splitCommand(opts.command) });
  if (opts.jar) list.push({ label: 'UML GUI › PlantUML Jar', cmd: [java, '-jar', opts.jar], jar: opts.jar });
  for (const c of opts.preferred || []) list.push(c);
  if (process.env.PLANTUML_CMD) list.push({ label: '$PLANTUML_CMD', cmd: splitCommand(process.env.PLANTUML_CMD) });
  if (process.env.PLANTUML_JAR) list.push({ label: '$PLANTUML_JAR', cmd: [java, '-jar', process.env.PLANTUML_JAR], jar: process.env.PLANTUML_JAR });
  list.push({ label: '`plantuml` on PATH', cmd: ['plantuml'] });
  for (const c of opts.fallback || []) list.push(c);
  return list;
}

// JVM options: headless, plus our include folders so PlantUML resolves !include like we do
function javaOptions(opts) {
  let o = '-Djava.awt.headless=true';
  const dirs = (opts.includePaths || []).filter(Boolean);
  if (dirs.length) o += ` "-Dplantuml.include.path=${dirs.join(path.delimiter)}"`;
  return o;
}

function runOnce(cmd, args, input, cwd, opts = {}) {
  return new Promise((resolve, reject) => {
    let child;
    try {
      child = spawn(cmd[0], [...cmd.slice(1), ...args], { cwd, env: { ...process.env, JAVA_TOOL_OPTIONS: javaOptions(opts) } });
    } catch (e) { reject(e); return; }
    const out = [], err = [];
    child.stdout.on('data', (d) => out.push(d));
    child.stderr.on('data', (d) => err.push(d));
    child.on('error', reject);
    child.on('close', (code) => resolve({
      stdout: Buffer.concat(out).toString('utf8'),
      stderr: Buffer.concat(err).toString('utf8').replace(/Picked up JAVA_TOOL_OPTIONS.*\n?/g, '').trim(),
      code,
    }));
    child.stdin.end(input, 'utf8');
  });
}

// remember which candidate worked, so later calls don't re-try the broken ones first
const lastGood = new Map();

/** Runs PlantUML with `args`, trying every candidate until one produces acceptable output.
 *  Throws an error whose message lists what was tried and why each attempt failed. */
async function runPlantumlArgs(args, input, opts = {}, accept = (r) => r.stdout.length > 0) {
  const list = candidates(opts);
  const key = JSON.stringify(list.map((c) => c.cmd));
  const first = lastGood.get(key);
  const order = first != null && list[first] ? [list[first], ...list.filter((_, i) => i !== first)] : list;
  const tried = [];
  for (const c of order) {
    if (c.jar && !fs.existsSync(c.jar)) { tried.push({ label: c.label, why: `jar not found: ${c.jar}` }); continue; }
    let cmd = c.cmd;
    let r;
    try { r = await runOnce(cmd, args, input, opts.cwd, opts); }
    catch (e) {
      // "java" not on PATH: try $JAVA_HOME before giving up on this candidate
      if (e.code === 'ENOENT' && cmd[0] === 'java' && process.env.JAVA_HOME) {
        cmd = [path.join(process.env.JAVA_HOME, 'bin', process.platform === 'win32' ? 'java.exe' : 'java'), ...cmd.slice(1)];
        try { r = await runOnce(cmd, args, input, opts.cwd, opts); } catch (e2) { e = e2; }
      }
      if (!r) {
        const isJava = /(^|[\\/])java(\.exe)?$/i.test(cmd[0]);
        tried.push({ label: c.label, why: e.code === 'ENOENT' ? (isJava ? 'Java not found' : 'not found') : e.message });
        continue;
      }
    }
    if (accept(r)) { lastGood.set(key, list.indexOf(c)); return { ...r, via: c.label }; }
    const line = (r.stderr || `exit code ${r.code}`).split('\n').find((l) => l.trim()) || '';
    tried.push({ label: c.label, why: /UnsupportedClassVersion|class file version/.test(r.stderr) ? 'Java too old for this PlantUML (needs a newer Java)' : line.slice(0, 160) });
  }
  const err = new Error('PlantUML could not be started.\n' + tried.map((t) => `• ${t.label}: ${t.why}`).join('\n'));
  err.tried = tried;
  err.notFound = true;
  throw err;
}

/* ---------- PlantUML server (only when configured) ---------- */
const B64 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-_';
function encodeForServer(text) {
  const buf = require('zlib').deflateRawSync(Buffer.from(text, 'utf8'), { level: 9 });
  let r = '';
  for (let i = 0; i < buf.length; i += 3) {
    const b1 = buf[i], b2 = i + 1 < buf.length ? buf[i + 1] : 0, b3 = i + 2 < buf.length ? buf[i + 2] : 0;
    r += B64[b1 >> 2] + B64[((b1 & 3) << 4) | (b2 >> 4)] + B64[((b2 & 15) << 2) | (b3 >> 6)] + B64[b3 & 63];
  }
  return r;
}
async function renderOnServer(server, text) {
  const base = server.replace(/\/+$/, '');
  const res = await fetch(`${base}/svg/${encodeForServer(text)}`);
  const body = await res.text();
  if (!body.includes('<svg')) throw new Error(`PlantUML server ${base} answered ${res.status}`);
  return body;
}

/** SVG from local PlantUML, else (only if opts.server is set) from that PlantUML server.
 *  `serverText`: what to send to the server (it can't read local !include files, so hosts pass
 *  the already-expanded text when they have it). */
async function runPlantuml(source, opts = {}, serverText) {
  try {
    const r = await runPlantumlArgs(['-pipe', '-tsvg', '-charset', 'UTF-8'], source, opts, (x) => x.stdout.includes('<svg'));
    return { svg: r.stdout, stderr: r.stderr, via: r.via };
  } catch (e) {
    if (!opts.server) throw e;
    try { return { svg: await renderOnServer(opts.server, serverText || source), stderr: '', via: `server ${opts.server}` }; }
    catch (se) { e.message += `\n• PlantUML server: ${se.message}`; throw e; }
  }
}

/* ---------- includes / preprocessing ---------- */

/** Reader for U.preprocess: resolves relative to the including file, then the include paths.
 *  `overlay(path)` may return unsaved editor text for a file. */
function fileReader({ includePaths = [], overlay } = {}) {
  return (target, from) => {
    const bases = [from ? path.dirname(from) : process.cwd(), ...includePaths];
    for (const base of bases) {
      const p = path.resolve(base, target);
      const text = overlay && overlay(p);
      if (text != null) return { path: p, text };
      try { if (fs.statSync(p).isFile()) return { path: p, text: fs.readFileSync(p, 'utf8') }; } catch (_) { /* next */ }
    }
    return null;
  };
}

/** Expanded diagram for U.parseDiagram, or null when the file has no preprocessor lines.
 *  Uses the built-in preprocessor; falls back to `plantuml -preproc` for what it can't evaluate. */
async function expand(U, text, opts = {}) {
  if (!U.needsPreprocess(text)) return null;
  const pre = U.preprocess(text, { read: fileReader(opts), mainPath: opts.mainPath });
  if (!pre.needsPlantuml || opts.noPlantuml) return pre;
  try {
    const cwd = opts.mainPath ? path.dirname(opts.mainPath) : opts.cwd;
    const r = await runPlantumlArgs(['-preproc', '-pipe', '-charset', 'UTF-8'], text, { ...opts, cwd }, (x) => /@start\w+/i.test(x.stdout));
    // output is the expanded diagram; PlantUML may append error text after @enduml
    const lines = r.stdout.replace(/\r/g, '').split('\n');
    let end = lines.findIndex((l) => /^\s*@end\w+/i.test(l));
    if (end < 0) end = lines.length - 1;
    const out = lines.slice(0, end + 1).join('\n');
    if (!/@start\w+/i.test(out)) throw new Error(r.stderr || 'no output');
    return { text: out, map: U.mapPreprocessed(out, pre), files: pre.files, warnings: pre.warnings.filter((w) => w.unresolved), needsPlantuml: false, mode: 'plantuml' };
  } catch (e) {
    pre.warnings.push({ file: null, line: null, msg: `needs PlantUML to expand fully (${e.message.split('\n')[0]})` });
    return pre;
  }
}

/** PlantUML-styled SVG with the saved ' @pos layout applied. */
async function renderStyled(U, xmldom, source, opts = {}) {
  const expanded = await expand(U, source, opts).catch(() => null);
  const serverText = expanded && expanded.mode === 'builtin' ? expanded.text : source;
  const { svg, stderr, via } = await runPlantuml(source, opts, serverText);
  // on a diagram error PlantUML still draws an error image, and prints "ERROR / line / message" on stderr
  const withError = /^\s*ERROR\s*\n\s*\d+/.test(stderr || '') ? svg.replace(/\s*$/, '') + '\n' + stderr : svg;
  const res = U.applyLayoutToPlantumlSvg(withError, source, { DOMParser: xmldom.DOMParser, XMLSerializer: xmldom.XMLSerializer }, expanded);
  return { svg: res.svg, report: { ...res.report, via }, stderr, expanded };
}

module.exports = { runPlantuml, runPlantumlArgs, renderStyled, expand, fileReader, splitCommand, candidates, encodeForServer, dirOf: (f) => (f ? path.dirname(f) : process.cwd()) };
