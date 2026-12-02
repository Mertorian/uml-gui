'use strict';
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const root = path.join(__dirname, '..');
const U = require(path.join(root, 'core/dist/umlcore.js'));

const fixtureDir = path.join(__dirname, 'fixtures');
const fixture = (name) => fs.readFileSync(path.join(fixtureDir, name), 'utf8');
const fixtures = () => fs.readdirSync(fixtureDir).filter((f) => /\.puml$/.test(f)).sort();

// the web app's built-in examples are part of the corpus too
function examples() {
  const window = {};
  // eslint-disable-next-line no-eval
  eval(fs.readFileSync(path.join(root, 'web/js/examples.js'), 'utf8').replace('})(window.U);', '})(window.U = {});'));
  return window.U.EXAMPLES;
}

let plantumlOk;
function hasPlantuml() {
  if (plantumlOk === undefined) {
    const r = spawnSync('plantuml', ['-version'], { encoding: 'utf8' });
    plantumlOk = !r.error && r.status === 0;
  }
  return plantumlOk;
}
function plantumlSvg(source) {
  const r = spawnSync('plantuml', ['-pipe', '-tsvg', '-charset', 'UTF-8'], { input: source, encoding: 'utf8', maxBuffer: 1 << 26 });
  if (r.error || !r.stdout.includes('<svg')) throw new Error('PlantUML failed: ' + (r.stderr || r.error));
  return r.stdout;
}

const byKind = (m) => Object.fromEntries(m.nodes.map((n) => [n.id, n.kind]));
const keys = (m) => m.edges.map((e) => e.key);

module.exports = { U, root, fixture, fixtures, examples, hasPlantuml, plantumlSvg, byKind, keys };
