'use strict';
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const root = path.join(__dirname, '..');
const U = require(path.join(root, 'core/dist/umlcore.js'));
const node = require(path.join(root, 'core/node/styled.js'));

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

// UMLGUI_TEST_PLANTUML="java -jar /path/plantuml.jar" runs the PlantUML tests against another version
const PUML = (process.env.UMLGUI_TEST_PLANTUML || 'plantuml').split(/\s+/);
let plantumlOk;
function hasPlantuml() {
  if (plantumlOk === undefined) {
    const r = spawnSync(PUML[0], [...PUML.slice(1), '-version'], { encoding: 'utf8' });
    plantumlOk = !r.error && /PlantUML version/i.test(r.stdout || '');   // old jars exit non-zero here
  }
  return plantumlOk;
}
// fixtures resolve !include relative to tests/fixtures, plus the lib/ include path
const includePaths = [path.join(fixtureDir, 'lib')];
function expandFixture(name, text = fixture(name)) {
  const mainPath = path.join(fixtureDir, name);
  return U.needsPreprocess(text) ? U.preprocess(text, { read: node.fileReader({ includePaths }), mainPath }) : null;
}
function plantumlSvg(source) {
  const r = spawnSync(PUML[0], [...PUML.slice(1), '-pipe', '-tsvg', '-charset', 'UTF-8'], {
    input: source, encoding: 'utf8', maxBuffer: 1 << 26, cwd: fixtureDir,
    env: { ...process.env, JAVA_TOOL_OPTIONS: `-Djava.awt.headless=true -Dplantuml.include.path=${includePaths.join(path.delimiter)}` },
  });
  if (r.error || !r.stdout.includes('<svg')) throw new Error('PlantUML failed: ' + (r.stderr || r.error));
  return r.stdout;
}

const byKind = (m) => Object.fromEntries(m.nodes.map((n) => [n.id, n.kind]));
const keys = (m) => m.edges.map((e) => e.key);

module.exports = { U, node, root, fixtureDir, includePaths, fixture, fixtures, examples, expandFixture, hasPlantuml, plantumlSvg, byKind, keys };
