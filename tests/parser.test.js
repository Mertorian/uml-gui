'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { U, fixture, byKind, keys } = require('./helpers');

const p = (src) => U.parse(`@startuml\n${src}\n@enduml\n`);

test('class kinds, aliases, generics, stereotypes, colours', () => {
  const m = U.parse(fixture('class-kinds.puml'));
  assert.deepEqual(m.errors, []);
  assert.deepEqual(byKind(m), {
    Shape: 'abstract', Animal: 'abstract', Drawable: 'interface', VLI: 'interface', Color: 'enum',
    Deprecated: 'annotation', Customer: 'entity', Point: 'struct', NotFound: 'exception',
    Repository: 'class', Circle: 'class', Box: 'class', Empty: 'class',
  });
  const n = (id) => m.byId.get(id);
  assert.equal(n('VLI').display, 'Very Long Interface');
  assert.equal(n('Repository').generic, 'T');
  assert.equal(n('Box').stereo, 'Entity');
  assert.equal(n('Box').color, '#LightBlue');
  assert.deepEqual(n('Box').members, ['-w : int', '--', '+volume() : int', '==', '+debug()']);
  assert.deepEqual(n('Color').members, ['RED', 'GREEN', 'BLUE']);
  assert.ok(n('Shape').members.includes('+move(dx : int, dy : int)'), 'member shorthand "Shape : …"');
  assert.deepEqual(n('Empty').members, []);
});

test('extends / implements create inheritance arrows', () => {
  const m = U.parse(fixture('class-kinds.puml'));
  const e = m.edges.map((x) => [x.from, x.to, x.rightHead, !!x.dashed]);
  assert.deepEqual(e, [
    ['Circle', 'Shape', 'triangle', false],
    ['Circle', 'Drawable', 'triangle', true],
    ['Circle', 'VLI', 'triangle', true],
  ]);
});

test('arrow heads, line styles, labels, multiplicities, directions', () => {
  const m = U.parse(fixture('arrows.puml'));
  assert.deepEqual(m.errors, []);
  const e = (key) => m.edges.find((x) => x.key === key);
  assert.equal(e('A->D[owns]').leftHead, 'diamondFilled');
  assert.equal(e('A->B[pool]').leftHead, 'diamond');
  assert.equal(e('A->B[pool]').toMult, '0..*');
  assert.equal(e('B->C[uses]').fromMult, '1');
  assert.equal(e('B->C[uses]').toMult, 'many');
  assert.equal(e('B->C[uses]').rightHead, 'arrow');
  assert.equal(e('D->B').dashed, true);
  assert.equal(e('D->A').dashed, false);
  assert.equal(e('B->D').leftHead, 'cross');
  assert.equal(e('C->D[red]').color, '#red');
  assert.equal(e('C->A').hidden, true);
  assert.equal(e('B->A').dir, 'left');
  assert.equal(e('A->A').label, 'self');
  // every arrow head kind we draw shows up somewhere in the fixture
  const heads = new Set(m.edges.flatMap((x) => [x.leftHead, x.rightHead]).filter(Boolean));
  for (const h of ['arrow', 'triangle', 'diamond', 'diamondFilled', 'square', 'cross', 'circlePlus', 'crow']) assert.ok(heads.has(h), h);
});

test('edge keys: plain when unique, label when distinguishable, index as last resort', () => {
  const m = U.parse(fixture('arrows.puml'));
  const bc = keys(m).filter((k) => k.startsWith('B->C'));
  assert.deepEqual(bc, ['B->C[uses]', 'B->C#1', 'B->C[first]', 'B->C[second]', 'B->C#4', 'B->C#5']);
  assert.ok(keys(m).includes('D->A'), 'single arrow has no suffix');
  assert.equal(new Set(keys(m)).size, m.edges.length, 'keys are unique');
  // legacy numbering kept for old files
  assert.equal(m.edges.find((x) => x.key === 'B->C[first]').legacyKey, 'B->C#2');
});

test('reordering labelled arrows keeps their keys', () => {
  const a = p('X --> Y : one\nX --> Y : two');
  const b = p('X --> Y : two\nX --> Y : one');
  const key = (m, label) => m.edges.find((e) => e.label === label).key;
  assert.equal(key(a, 'one'), key(b, 'one'));
  assert.equal(key(a, 'two'), key(b, 'two'));
});

test('use cases & actors: long form, shorthand, implicit, alias rules match PlantUML', () => {
  const m = U.parse(fixture('usecase.puml'));
  assert.deepEqual(m.errors, []);
  assert.deepEqual(byKind(m), {
    Customer: 'actor', Staff: 'actor', Aud: 'actor',
    UC1: 'usecase', UC2: 'usecase', Authenticate: 'usecase', Refill: 'usecase', Auditor: 'actor',
  });
  assert.equal(m.byId.get('Staff').display, 'Bank Staff');
  assert.equal(m.byId.get('UC1').display, 'Withdraw cash');
  assert.equal(m.byId.get('Authenticate').group, 'ATM', 'shorthand declaration inside a container');
  assert.ok(keys(m).includes('UC1->Authenticate'), '(Authenticate) in a relation resolves to the declared one');
  // like PlantUML: once aliased (":Auditor: as Aud"), ":Auditor:" is a *different* actor
  assert.ok(keys(m).includes('Auditor->UC2'));
  assert.equal(m.opts.lr, true);
});

test('containers nest and own their elements; arrows may target containers', () => {
  const m = U.parse(fixture('containers.puml'));
  assert.deepEqual(m.errors, []);
  const g = Object.fromEntries(m.groups.map((x) => [x.id, [x.kind, x.parent]]));
  assert.deepEqual(g, { Frontend: ['package', null], 'API Server': ['node', null], core: ['package', 'API Server'], Internet: ['cloud', null] });
  assert.equal(m.byId.get('Gateway').group, 'core');
  assert.equal(m.byId.get('Orders').group, 'API Server');
  assert.equal(m.byId.get('DB').group, null);
  assert.equal(m.byId.get('DB').kind, 'database');
  assert.ok(m.byId.has('App.jar'));
  assert.ok(keys(m).includes('API Server->Internet'));
  assert.equal(m.byId.has('API Server'), false, 'container is not also a node');
});

test('notes: all forms, stable ids, links', () => {
  const m = U.parse(fixture('notes.puml'));
  assert.deepEqual(m.errors, []);
  const notes = m.nodes.filter((n) => n.kind === 'note');
  assert.deepEqual(notes.map((n) => [n.id, n.display]), [
    ['note@Order', 'single line'],
    ['note@Order#2', 'multi\nline'],
    ['N1', 'floating'],
    ['N2', 'floating\nmulti'],
    ['note@Invoice', 'coloured'],
  ]);
  assert.equal(m.byId.get('note@Invoice').color, '#pink');
  assert.equal(m.edges.filter((e) => e.noteLink).length, 3);
  // adding a note elsewhere doesn't renumber the others
  const more = U.parse(fixture('notes.puml').replace('class Invoice', 'class Invoice\nnote top of Invoice : new'));
  assert.ok(more.byId.has('note@Order') && more.byId.has('note@Order#2'));
});

test('skips styling blocks, comments, legends; reads options', () => {
  const m = U.parse(fixture('misc.puml'));
  assert.deepEqual(m.errors, []);
  assert.deepEqual(Object.keys(byKind(m)), ['Left', 'Right']);
  assert.equal(m.opts.hideCircle, true);
  assert.equal(m.opts.hideEmptyFields, true);
  assert.equal(m.opts.hideEmptyMethods, true);
});

test('unknown lines are reported with line numbers, not fatal', () => {
  const m = p('class A\nthis is not plantuml\nA --> B');
  assert.equal(m.errors.length, 1);
  assert.equal(m.errors[0].line, 3);
  assert.deepEqual(Object.keys(byKind(m)), ['A', 'B']);
});

test('implicit nodes from relations, member lines on undeclared classes', () => {
  const m = p('Foo --> Bar\nBaz : +x : int');
  assert.deepEqual(byKind(m), { Foo: 'class', Bar: 'class', Baz: 'class' });
  assert.deepEqual(m.byId.get('Baz').members, ['+x : int']);
});
