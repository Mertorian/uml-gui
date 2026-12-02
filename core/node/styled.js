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

function candidates(opts = {}) {
  const list = [];
  if (opts.command) list.push(splitCommand(opts.command));
  if (process.env.PLANTUML_CMD) list.push(splitCommand(process.env.PLANTUML_CMD));
  list.push(['plantuml']);
  const jar = opts.jar || process.env.PLANTUML_JAR;
  if (jar) list.push(['java', '-jar', jar]);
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

/** Runs PlantUML with `args` (tries the configured command, `plantuml` on PATH, then java -jar). */
async function runPlantumlArgs(args, input, opts = {}) {
  let lastErr;
  for (const cmd of candidates(opts)) {
    try { return await runOnce(cmd, args, input, opts.cwd, opts); }
    catch (e) { lastErr = e; if (e.code !== 'ENOENT') throw e; }
  }
  const hint = 'PlantUML not found. Install it (e.g. `plantuml` on PATH) or set the PlantUML command / jar path.';
  throw new Error(lastErr && lastErr.code === 'ENOENT' ? hint : (lastErr ? lastErr.message : hint));
}

async function runPlantuml(source, opts = {}) {
  const r = await runPlantumlArgs(['-pipe', '-tsvg', '-charset', 'UTF-8'], source, opts);
  if (!r.stdout.includes('<svg')) throw new Error(r.stderr || `PlantUML exited with code ${r.code}`);
  return { svg: r.stdout, stderr: r.stderr };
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
    const r = await runPlantumlArgs(['-preproc', '-pipe', '-charset', 'UTF-8'], text, { ...opts, cwd });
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
  const [{ svg, stderr }, expanded] = await Promise.all([runPlantuml(source, opts), expand(U, source, opts)]);
  const res = U.applyLayoutToPlantumlSvg(svg, source, { DOMParser: xmldom.DOMParser, XMLSerializer: xmldom.XMLSerializer }, expanded);
  return { svg: res.svg, report: res.report, stderr, expanded };
}

module.exports = { runPlantuml, runPlantumlArgs, renderStyled, expand, fileReader, splitCommand, dirOf: (f) => (f ? path.dirname(f) : process.cwd()) };
