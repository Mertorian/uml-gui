/* Node-only helpers: run real PlantUML, then apply the GUI layout to its SVG. */
'use strict';
const { spawn } = require('child_process');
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

function runOnce(cmd, source, cwd) {
  return new Promise((resolve, reject) => {
    let child;
    try {
      child = spawn(cmd[0], [...cmd.slice(1), '-pipe', '-tsvg', '-charset', 'UTF-8'], { cwd, env: { ...process.env, JAVA_TOOL_OPTIONS: '-Djava.awt.headless=true' } });
    } catch (e) { reject(e); return; }
    const out = [], err = [];
    child.stdout.on('data', (d) => out.push(d));
    child.stderr.on('data', (d) => err.push(d));
    child.on('error', reject);
    child.on('close', (code) => {
      const svg = Buffer.concat(out).toString('utf8');
      const stderr = Buffer.concat(err).toString('utf8').replace(/Picked up JAVA_TOOL_OPTIONS.*\n?/g, '').trim();
      if (!svg.includes('<svg')) reject(new Error(stderr || `PlantUML exited with code ${code}`));
      else resolve({ svg, stderr, code });
    });
    child.stdin.end(source, 'utf8');
  });
}

/** Runs PlantUML (tries the configured command, `plantuml` on PATH, then java -jar). */
async function runPlantuml(source, opts = {}) {
  let lastErr;
  for (const cmd of candidates(opts)) {
    try { return await runOnce(cmd, source, opts.cwd); }
    catch (e) {
      lastErr = e;
      if (e.code !== 'ENOENT') throw e; // PlantUML ran but failed: report that
    }
  }
  const hint = 'PlantUML not found. Install it (e.g. `plantuml` on PATH) or set the PlantUML command / jar path.';
  throw new Error(lastErr && lastErr.code === 'ENOENT' ? hint : (lastErr ? lastErr.message : hint));
}

/** PlantUML-styled SVG with the saved ' @pos layout applied. */
async function renderStyled(U, xmldom, source, opts = {}) {
  const { svg, stderr } = await runPlantuml(source, opts);
  const res = U.applyLayoutToPlantumlSvg(svg, source, { DOMParser: xmldom.DOMParser, XMLSerializer: xmldom.XMLSerializer });
  return { svg: res.svg, report: res.report, stderr };
}

module.exports = { runPlantuml, renderStyled, splitCommand, dirOf: (f) => (f ? path.dirname(f) : process.cwd()) };
