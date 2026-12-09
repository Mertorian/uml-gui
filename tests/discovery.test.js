'use strict';
/* How the Node side finds PlantUML: order, fallbacks, error reporting, opt-in server.
 * Uses fake executables on a controlled PATH, so it never depends on what is installed. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { node } = require('./helpers');

const skip = process.platform === 'win32' && 'uses shell-script fakes';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'umlgui-disc-'));
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const SVG = '<svg xmlns="http://www.w3.org/2000/svg"><g class="entity" data-qualified-name="A"/></svg>';
function fakeBin(dir, name, script) {
  fs.mkdirSync(dir, { recursive: true });
  const p = path.join(dir, name);
  fs.writeFileSync(p, `#!/bin/sh\n${script}\n`);
  fs.chmodSync(p, 0o755);
  return p;
}
// a fake "java" that prints which jar it was asked to run, inside an SVG comment
const javaDir = path.join(tmp, 'java-only');
fakeBin(javaDir, 'java', `cat >/dev/null; for a in "$@"; do case "$a" in *.jar) J="$a";; esac; done; echo '<svg xmlns="http://www.w3.org/2000/svg"><!--'"$J"'--></svg>'`);
const jar = path.join(tmp, 'bundled', 'plantuml.jar');
fs.mkdirSync(path.dirname(jar), { recursive: true });
fs.writeFileSync(jar, 'not really a jar');

function withPath(p, fn) {
  const old = { PATH: process.env.PATH, JAVA_HOME: process.env.JAVA_HOME, PLANTUML_CMD: process.env.PLANTUML_CMD, PLANTUML_JAR: process.env.PLANTUML_JAR };
  process.env.PATH = p;
  delete process.env.JAVA_HOME; delete process.env.PLANTUML_CMD; delete process.env.PLANTUML_JAR;
  return Promise.resolve().then(fn).finally(() => Object.assign(process.env, old));
}

test('no `plantuml` on PATH: falls back to a jar bundled with a PlantUML extension', { skip }, () => withPath(javaDir, async () => {
  const r = await node.runPlantuml('@startuml\nclass A\n@enduml', {
    fallback: [{ label: 'plantuml.jar bundled with jebbs.plantuml', jar, cmd: ['java', '-jar', jar] }],
  });
  assert.match(r.svg, /bundled\/plantuml\.jar/);
  assert.equal(r.via, 'plantuml.jar bundled with jebbs.plantuml');
}));

test('explicit settings win over PATH and bundled jars', { skip }, () => withPath(javaDir, async () => {
  const mine = path.join(tmp, 'mine.jar');
  fs.writeFileSync(mine, 'x');
  const r = await node.runPlantuml('x', { jar: mine, fallback: [{ label: 'bundled', jar, cmd: ['java', '-jar', jar] }] });
  assert.match(r.svg, /mine\.jar/);
  assert.equal(r.via, 'UML GUI › PlantUML Jar');
}));

test('nothing works: the error lists every attempt and why it failed', { skip }, () => withPath(path.join(tmp, 'empty'), async () => {
  await assert.rejects(
    node.runPlantuml('x', { jar: path.join(tmp, 'missing.jar'), fallback: [{ label: 'plantuml.jar bundled with jebbs.plantuml', jar, cmd: ['java', '-jar', jar] }] }),
    (e) => {
      assert.equal(e.notFound, true);
      assert.match(e.message, /PlantUML could not be started/);
      assert.match(e.message, /UML GUI › PlantUML Jar: jar not found/);
      assert.match(e.message, /`plantuml` on PATH: not found/);
      assert.match(e.message, /bundled with jebbs\.plantuml: Java not found/);
      return true;
    },
  );
}));

test('$JAVA_HOME is used when java is not on PATH', { skip }, () => withPath(path.join(tmp, 'empty'), async () => {
  const home = path.join(tmp, 'jdk');
  fakeBin(path.join(home, 'bin'), 'java', `cat >/dev/null; echo '${SVG}'`);
  process.env.JAVA_HOME = home;
  const r = await node.runPlantuml('x', { fallback: [{ label: 'bundled', jar, cmd: ['java', '-jar', jar] }] });
  assert.match(r.svg, /data-qualified-name="A"/);
}));

test('a candidate that runs but fails (e.g. Java too old) is skipped with the reason', { skip }, () => withPath(javaDir, async () => {
  const bad = path.join(tmp, 'badbin');
  fakeBin(bad, 'oldjava', 'cat >/dev/null; echo "java.lang.UnsupportedClassVersionError: net/sourceforge/plantuml/Run" >&2; exit 1');
  const r = await node.runPlantuml('x', {
    preferred: [{ label: 'PlantUML extension › Jar', jar, cmd: [path.join(bad, 'oldjava'), '-jar', jar] }],
    fallback: [{ label: 'bundled', jar, cmd: ['java', '-jar', jar] }],
  });
  assert.equal(r.via, 'bundled');
  await assert.rejects(node.runPlantuml('x', { preferred: [{ label: 'old', jar, cmd: [path.join(bad, 'oldjava'), '-jar', jar] }] }), /old: Java too old/);
}));

test('PlantUML server is used only when configured, and only after local attempts fail', { skip }, async () => {
  const seen = [];
  const srv = http.createServer((req, res) => { seen.push(req.url); res.setHeader('content-type', 'image/svg+xml'); res.end(SVG); });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${srv.address().port}/plantuml`;
  try {
    await withPath(path.join(tmp, 'empty'), async () => {
      await assert.rejects(node.runPlantuml('@startuml\nclass A\n@enduml', {}), /could not be started/);
      assert.equal(seen.length, 0, 'no server configured -> nothing sent');
      const r = await node.runPlantuml('@startuml\nclass A\n@enduml', { server: url });
      assert.equal(r.via, `server ${url}`);
      assert.equal(seen.length, 1);
      assert.match(seen[0], new RegExp(`^/plantuml/svg/${node.encodeForServer('@startuml\nclass A\n@enduml').replace(/[-_]/g, '\\$&')}$`));
    });
    await withPath(javaDir, async () => {
      await node.runPlantuml('x', { server: url, fallback: [{ label: 'bundled', jar, cmd: ['java', '-jar', jar] }] });
      assert.equal(seen.length, 1, 'local PlantUML found -> server not contacted');
    });
  } finally { srv.close(); }
});

test('server URL encoding matches PlantUML\'s reference example', () => {
  assert.equal(node.encodeForServer('Bob -> Alice : hello'), 'SyfFKj2rKt3CoKnELR1Io4ZDoSa70000');
});
