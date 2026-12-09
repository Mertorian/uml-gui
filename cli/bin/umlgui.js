#!/usr/bin/env node
'use strict';
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const U = require('../lib/umlcore.js');
const { renderStyled, expand } = require('../lib/styled.js');

const HELP = `umlgui — render PlantUML using the layout you arranged in UML GUI

Usage:
  umlgui render <file.puml>... [options]   render each file (writes next to it by default)
  umlgui strip  <file.puml>                print the file without UML GUI layout comments
  umlgui info   <file.puml>                show what UML GUI understood

Render options:
  -o, --out <file|dir>     output file (single input) or directory
  -f, --format <svg|png>   output format (default: from --out extension, else svg)
  -e, --engine <name>      plantuml  real PlantUML render with your layout applied (default)
                           native    the UML GUI renderer (no Java needed)
      --theme <light|dark> theme for the native engine (default: light)
      --scale <n>          PNG scale factor (default: 2)
      --plantuml <cmd>     PlantUML command (default: $PLANTUML_CMD or "plantuml")
      --jar <path>         use "java -jar <path>" (or set $PLANTUML_JAR)
  -I, --include-path <dir> extra folder to search for !include files (repeatable)
      --server <url>       PlantUML server to use if no local PlantUML works (sends the diagram there)
      --stdout             write to stdout instead of a file
  -q, --quiet              no progress output

PlantUML is looked for in: --plantuml/--jar, $PLANTUML_CMD/$PLANTUML_JAR, \`plantuml\` on PATH,
then plantuml.jar bundled with a PlantUML extension in VS Code / VSCodium / Cursor.
`;

function parseArgs(argv) {
  const a = { _: [], engine: 'plantuml', theme: 'light', scale: 2 };
  for (let i = 0; i < argv.length; i++) {
    const t = argv[i];
    const v = () => { if (i + 1 >= argv.length) die(`missing value for ${t}`); return argv[++i]; };
    switch (t) {
      case '-o': case '--out': a.out = v(); break;
      case '-f': case '--format': a.format = v().toLowerCase(); break;
      case '-e': case '--engine': a.engine = v(); break;
      case '--theme': a.theme = v(); break;
      case '--scale': a.scale = +v(); break;
      case '--plantuml': a.plantuml = v(); break;
      case '--jar': a.jar = v(); break;
      case '--server': a.server = v(); break;
      case '-I': case '--include-path': (a.include = a.include || []).push(v()); break;
      case '--stdout': a.stdout = true; break;
      case '-q': case '--quiet': a.quiet = true; break;
      case '-h': case '--help': a.help = true; break;
      default: if (t.startsWith('-')) die(`unknown option ${t}`); a._.push(t);
    }
  }
  return a;
}

// last resort: plantuml.jar bundled with a PlantUML extension in VS Code / VSCodium / Cursor
function editorJars() {
  const home = require('os').homedir();
  const out = [];
  for (const dir of ['.vscode', '.vscode-oss', '.cursor', '.windsurf'].map((d) => path.join(home, d, 'extensions'))) {
    let names = [];
    try { names = fs.readdirSync(dir); } catch (_) { continue; }
    for (const n of names.filter((x) => /plantuml/i.test(x)).sort().reverse()) {
      const jar = path.join(dir, n, 'plantuml.jar');
      if (fs.existsSync(jar)) out.push({ label: `plantuml.jar bundled with ${n} (${path.basename(path.dirname(dir))})`, jar, cmd: ['java', '-jar', jar] });
    }
  }
  return out.sort((x, y) => Number(!/jebbs/.test(x.label)) - Number(!/jebbs/.test(y.label)));
}

function die(msg) { process.stderr.write(`umlgui: ${msg}\n`); process.exit(1); }

async function nativeSvg(source, theme, opts) {
  return U.renderNativeSvg(source, theme, await expand(U, source, opts));
}

function toPng(svg, scale) {
  try {
    const { Resvg } = require('@resvg/resvg-js');
    const fontFiles = [];
    const fontDir = path.join(__dirname, '..', 'lib', 'fonts');
    if (fs.existsSync(fontDir)) for (const f of fs.readdirSync(fontDir)) if (/\.(ttf|otf)$/i.test(f)) fontFiles.push(path.join(fontDir, f));
    const r = new Resvg(svg, { fitTo: { mode: 'zoom', value: scale }, font: { loadSystemFonts: true, fontFiles, defaultFontFamily: 'DejaVu Sans' } });
    return r.render().asPng();
  } catch (e) {
    if (e.code !== 'MODULE_NOT_FOUND') throw e;
  }
  const r = spawnSync('rsvg-convert', ['-z', String(scale), '-f', 'png'], { input: svg, maxBuffer: 1 << 28 });
  if (r.error || r.status !== 0) die('PNG output needs @resvg/resvg-js (npm i @resvg/resvg-js) or rsvg-convert on PATH');
  return r.stdout;
}

async function render(file, a, multi) {
  const source = fs.readFileSync(file, 'utf8');
  let format = a.format || (a.out && !multi && /\.png$/i.test(a.out) ? 'png' : 'svg');
  let svg, report;
  const includePaths = (a.include || []).map((p) => path.resolve(p));
  const popts = { command: a.plantuml, jar: a.jar, cwd: path.dirname(path.resolve(file)), mainPath: path.resolve(file), includePaths, fallback: editorJars(), server: a.server };
  if (a.engine === 'native') svg = await nativeSvg(source, a.theme, popts);
  else if (a.engine === 'plantuml') {
    const r = await renderStyled(U, require('@xmldom/xmldom'), source, popts);
    svg = r.svg; report = r.report;
  } else die(`unknown engine "${a.engine}" (use plantuml or native)`);

  const data = format === 'png' ? toPng(svg, a.scale) : Buffer.from(svg, 'utf8');
  if (a.stdout) { process.stdout.write(data); return; }
  let out;
  if (a.out && !multi && !(fs.existsSync(a.out) && fs.statSync(a.out).isDirectory())) out = a.out;
  else {
    const dir = a.out || path.dirname(file);
    fs.mkdirSync(dir, { recursive: true });
    out = path.join(dir, path.basename(file).replace(/\.[^.]+$/, '') + '.' + format);
  }
  fs.writeFileSync(out, data);
  if (!a.quiet) {
    let note = '';
    if (report) {
      note = report.note ? ` (${report.note})` : ` (${report.moved} placed, ${report.links} links re-routed${report.via ? `, via ${report.via}` : ''})`;
      if (report.error) note += `\n  ! ${report.error}`;
      if (report.unmatched && report.unmatched.length) note += `\n  ! not placed: ${report.unmatched.join(', ')}`;
    }
    process.stderr.write(`${file} -> ${out}${note}\n`);
  }
}

async function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  const a = parseArgs(rest);
  if (!cmd || cmd === '-h' || cmd === '--help' || a.help) { process.stdout.write(HELP); return; }
  if (!a._.length) die('no input file');
  for (const f of a._) if (!fs.existsSync(f)) die(`no such file: ${f}`);

  if (cmd === 'render') {
    let failed = 0;
    for (const f of a._) {
      try { await render(f, a, a._.length > 1); }
      catch (e) { failed++; process.stderr.write(`${f}: ${e.message}\n`); }
    }
    process.exit(failed ? 1 : 0);
  } else if (cmd === 'strip') {
    process.stdout.write(U.stripLayout(fs.readFileSync(a._[0], 'utf8')));
  } else if (cmd === 'info') {
    const src = fs.readFileSync(a._[0], 'utf8');
    const exp = await expand(U, src, { command: a.plantuml, jar: a.jar, mainPath: path.resolve(a._[0]), includePaths: (a.include || []).map((p) => path.resolve(p)) });
    const m = U.parseDiagram(src, exp);
    if (exp) {
      console.log(`includes (${exp.mode === 'plantuml' ? 'expanded by PlantUML' : 'built-in preprocessor'}): ${exp.files.length ? exp.files.map((f) => path.relative(process.cwd(), f)).join(', ') : 'none'}`);
      for (const w of exp.warnings) console.log(`  ! ${w.file ? path.relative(process.cwd(), w.file) : a._[0]}${w.line ? ':' + w.line : ''}: ${w.msg}`);
    }
    const r = U.resolveLayout(m);
    console.log(`${m.nodes.length} elements (${r.pos.size} with saved positions), ${m.groups.length} containers, ${m.edges.length} relations, ${r.paths.size} bent lines`);
    for (const n of m.nodes) console.log(`  ${r.pos.has(n.id) ? '●' : '○'} ${n.kind.padEnd(10)} ${n.id}${n.group ? `  (in ${n.group})` : ''}${n.origin && n.origin.file ? `  ← ${path.relative(process.cwd(), n.origin.file) || n.origin.file}` : ''}`);
    for (const x of r.renamed) console.log(`  ↪ position of "${x.from}" used for "${x.to}" (renamed?)`);
    for (const o of r.orphans) console.log(`  ! saved position for "${o}" matches nothing`);
    for (const k of r.stalePaths) console.log(`  ! saved bend points for "${k}" match no arrow`);
    for (const e of m.errors) console.log(`  ! line ${e.line}: ${e.msg}`);
  } else die(`unknown command "${cmd}" (try --help)`);
}

main().catch((e) => die(e.message));
