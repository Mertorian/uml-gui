'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { root, fixture, hasPlantuml } = require('./helpers');

const cli = path.join(root, 'cli/bin/umlgui.js');
const run = (...args) => spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8' });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'umlgui-test-'));
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const file = path.join(tmp, 'notes.puml');
fs.writeFileSync(file, fixture('notes.puml'));

test('cli: --help', () => {
  const r = run('--help');
  assert.equal(r.status, 0);
  assert.match(r.stdout, /umlgui render/);
});

test('cli: render native svg', () => {
  const out = path.join(tmp, 'native.svg');
  const r = run('render', file, '-e', 'native', '-o', out, '-q');
  assert.equal(r.status, 0, r.stderr);
  assert.match(fs.readFileSync(out, 'utf8'), /<svg /);
});

test('cli: render with plantuml styling', { skip: !hasPlantuml() && 'plantuml not on PATH' }, () => {
  const out = path.join(tmp, 'styled.svg');
  const r = run('render', file, '-o', out);
  assert.equal(r.status, 0, r.stderr);
  assert.match(fs.readFileSync(out, 'utf8'), /data-qualified-name/);
});

test('cli: info and strip', () => {
  const r = run('info', file);
  assert.equal(r.status, 0);
  assert.match(r.stdout, /7 elements/);
  const s = run('strip', file);
  assert.equal(s.stdout, fixture('notes.puml'));
});

test('cli: bad input exits non-zero with a message', () => {
  const r = run('render', path.join(tmp, 'missing.puml'));
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /no such file/);
});

test('cli: !include with -I include path (native engine)', () => {
  const { fixtureDir } = require('./helpers');
  const out = path.join(tmp, 'includes.svg');
  const r = run('render', path.join(fixtureDir, 'includes.puml'), '-e', 'native', '-I', path.join(fixtureDir, 'lib'), '-o', out, '-q');
  assert.equal(r.status, 0, r.stderr);
  const svg = fs.readFileSync(out, 'utf8');
  for (const name of ['Shared', 'Status', 'First', 'Invoice']) assert.match(svg, new RegExp(`>${name}<`), name);
  const info = run('info', path.join(fixtureDir, 'includes.puml'), '-I', path.join(fixtureDir, 'lib'));
  assert.match(info.stdout, /Shared .*← .*inc\/shared\.puml/);
});
