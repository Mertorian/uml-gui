'use strict';
/* ER diagrams: crow's foot (IE) notation inside class diagrams, and Chen notation (@startchen). */
const test = require('node:test');
const assert = require('node:assert/strict');
const { U, fixture } = require('./helpers');

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

test('crow\'s foot: every IE end parses, other arrows unaffected', () => {
  const m = U.parse('@startuml\nentity A\nentity B\nA |o--o{ B\nA ||--|{ B\nB }o..o| A\nB }|--|| A\nA ||-right-o{ B\nA --o B\nA <|-- B\n@enduml');
  assert.deepEqual(m.errors, []);
  assert.deepEqual(m.edges.map((e) => [e.leftHead, e.rightHead]), [
    ['zeroOrOne', 'zeroOrMany'],
    ['exactlyOne', 'oneOrMany'],
    ['zeroOrMany', 'zeroOrOne'],
    ['oneOrMany', 'exactlyOne'],
    ['exactlyOne', 'zeroOrMany'],
    [null, 'diamond'],
    ['triangle', null],
  ]);
  assert.equal(m.edges[2].dashed, true);
  assert.equal(m.edges[4].dir, 'right');
});

test('crow\'s foot: the "one" side is laid out above the "many" side', () => {
  const m = U.parse(fixture('er-crowsfoot.puml'));
  const { pos } = U.layoutFor(m);
  assert.ok(pos.get('Customer').y < pos.get('Order').y, 'Customer (one) above Order (many)');
  assert.ok(pos.get('Order').y < pos.get('OrderLine').y, 'Order above OrderLine');
  assert.ok(pos.get('Product').y < pos.get('OrderLine').y, 'Product above OrderLine');
});

test('crow\'s foot: glyphs are drawn', () => {
  const svg = U.renderNativeSvg(fixture('er-crowsfoot.puml'));
  assert.ok((svg.match(/<circle[^>]*r="4.5"/g) || []).length >= 3, 'zero-or-* circles');
});

test('chen: entities, relationships, attributes with PlantUML-compatible ids and flags', () => {
  const m = U.parse(fixture('er-chen.puml'));
  assert.equal(m.type, 'chen');
  assert.deepEqual(m.errors, []);
  const n = (id) => m.byId.get(id);
  assert.equal(n('PERSON').kind, 'chen-entity');
  assert.equal(n('OWNS').kind, 'chen-rel');
  assert.equal(n('OWNS').identifying, true);
  assert.equal(n('CAR').weak, true);
  assert.equal(n('PERSON/Name/First').owner, 'PERSON/Name', 'composite attribute');
  assert.equal(n('PERSON/SSN').key, true);
  assert.equal(n('PERSON/Age').derived, true);
  assert.equal(n('PERSON/Phone').multi, true);
  assert.equal(n('CAR/VIN').partialKey, true);
  assert.equal(n('CAR/Model : TEXT').display, 'Model : TEXT');
  assert.equal(n('SCHOOL').display, 'Driving School', 'quoted name with alias');
  assert.equal(n('SCHOOL/Name').owner, 'SCHOOL');
  assert.equal(n('TRAINS').display, 'trains at');
  assert.equal(n('PERSON/d STUDENT, TEACHER /center').kind, 'chen-spec');
});

test('chen: cardinalities, total participation, specialisation, subsets', () => {
  const m = U.parse(fixture('er-chen.puml'));
  const e = (from, to) => m.edges.find((x) => x.from === from && x.to === to);
  assert.equal(e('OWNS', 'PERSON').label, '1');
  assert.equal(e('OWNS', 'CAR').label, 'N');
  assert.equal(e('OWNS', 'CAR').total, true);
  assert.equal(e('TRAINS', 'PERSON').label, '(0,N)');
  assert.equal(e('PERSON', 'PERSON/d STUDENT, TEACHER /center').total, true);
  assert.equal(e('PERSON/d STUDENT, TEACHER /center', 'STUDENT').subset, true);
  assert.equal(e('CAR', 'VEHICLE').superset, 'VEHICLE', 'CAR -<- VEHICLE: CAR is a subset of VEHICLE');
  assert.equal(m.edges.filter((x) => x.attrLink).length, 12);
});

test('chen: attributes stay near their owner and their lines cross no other element', () => {
  const m = U.parse(fixture('er-chen.puml'));
  const { pos, sizes } = U.layoutFor(m);
  // does segment p->q pass through the box of node id (shrunk a little)?
  const crosses = (p, q, id) => {
    const c = pos.get(id), s = sizes.get(id);
    const x0 = c.x - s.w / 2 + 3, x1 = c.x + s.w / 2 - 3, y0 = c.y - s.h / 2 + 3, y1 = c.y + s.h / 2 - 3;
    for (let t = 0; t <= 1; t += 0.02) {
      const x = p.x + (q.x - p.x) * t, y = p.y + (q.y - p.y) * t;
      if (x > x0 && x < x1 && y > y0 && y < y1) return true;
    }
    return false;
  };
  for (const a of m.nodes.filter((n) => n.kind === 'chen-attr')) {
    const p = pos.get(a.id), o = pos.get(a.owner);
    assert.ok(dist(p, o) < 230, `${a.id} is ${Math.round(dist(p, o))}px from its owner`);
    for (const other of m.nodes) {
      if (other.id === a.id || other.id === a.owner) continue;
      assert.ok(!crosses(p, o, other.id), `line ${a.id} -> ${a.owner} runs through ${other.id}`);
    }
  }
});

test('chen: attributes fan away from the owner\'s relationships', () => {
  const m = U.parse(fixture('er-chen.puml'));
  const { pos } = U.layoutFor(m);
  const ang = (a, b) => Math.atan2(pos.get(b).y - pos.get(a).y, pos.get(b).x - pos.get(a).x);
  const diff = (x, y) => { const d = Math.abs(x - y) % (2 * Math.PI); return d > Math.PI ? 2 * Math.PI - d : d; };
  // PERSON connects to OWNS, TRAINS and its specialisation circle; no attribute points straight at them
  const links = ['OWNS', 'TRAINS', 'PERSON/d STUDENT, TEACHER /center'].map((t) => ang('PERSON', t));
  for (const a of ['PERSON/Name', 'PERSON/SSN', 'PERSON/Age', 'PERSON/Phone']) {
    const aa = ang('PERSON', a);
    for (const l of links) assert.ok(diff(aa, l) > 0.25, `${a} sits on a relationship line`);
  }
});

test('chen: specialisation reads top-down', () => {
  const m = U.parse(fixture('er-chen.puml'));
  const { pos } = U.layoutFor(m);
  const spec = 'PERSON/d STUDENT, TEACHER /center';
  assert.ok(pos.get('PERSON').y < pos.get(spec).y);
  assert.ok(pos.get(spec).y < pos.get('STUDENT').y);
  assert.ok(pos.get(spec).y < pos.get('TEACHER').y);
});

test('chen: a new attribute in an arranged diagram goes next to its owner, nothing else moves', () => {
  const src = fixture('er-chen.puml');
  const m = U.parse(src);
  const l = U.layoutFor(m);
  const saved = U.writeLayout(src, m, l.pos, l.paths);
  const grown = saved.replace('  Age <<derived>>', '  Age <<derived>>\n  Email');
  const m2 = U.parse(grown);
  const l2 = U.layoutFor(m2);
  for (const nd of m.nodes) assert.deepEqual(l2.pos.get(nd.id), l.pos.get(nd.id), `${nd.id} moved`);
  const e = l2.pos.get('PERSON/Email');
  assert.ok(dist(e, l2.pos.get('PERSON')) < 260, 'new attribute near PERSON');
  for (const nd of m.nodes) {
    const s = l2.sizes.get(nd.id), p = l2.pos.get(nd.id), es = l2.sizes.get('PERSON/Email');
    const overlap = Math.abs(p.x - e.x) < (s.w + es.w) / 2 && Math.abs(p.y - e.y) < (s.h + es.h) / 2;
    assert.ok(!overlap, `new attribute overlaps ${nd.id}`);
  }
});

test('chen: renders Chen shapes', () => {
  const svg = U.renderNativeSvg(fixture('er-chen.puml'));
  assert.match(svg, /<ellipse[^>]*stroke-dasharray/, 'derived attribute dashed');
  assert.match(svg, /text-decoration="underline"[^>]*>SSN</, 'key underlined');
  assert.ok((svg.match(/stroke-width="2.8"/g) || []).length >= 2, 'total participation lines are thick');
  assert.match(svg, /A7 7 0 0 0/, 'subset cup symbol');
});

// the same shop diagram written with crow's-foot habits: "*" keys, "--" separators, bare relationships
const MIXED = `@startchen
entity CUSTOMER {
  *customer_id : UUID
  --
  name : String
}
entity ORDER {
  *order_id : UUID
  --
  status : String
}
relationship PLACES
relationship PAYS {}
CUSTOMER -1- PLACES
PLACES -N- ORDER
ORDER -1- PAYS
@endchen
`;

test('chen: crow\'s-foot habits are understood and flagged as fixable', () => {
  const m = U.parse(MIXED);
  assert.equal(m.byId.get('PLACES').kind, 'chen-rel', 'bare "relationship PLACES" is a diamond, not a box');
  assert.equal(m.byId.get('PAYS').kind, 'chen-rel');
  assert.equal(m.byId.get('CUSTOMER/customer_id : UUID').key, true, 'attribute above "--" is the key');
  assert.equal(m.byId.get('CUSTOMER/name : String').key, false);
  assert.ok(!m.byId.has('CUSTOMER/*customer_id : UUID'), '"*" is not part of the name');
  assert.equal(m.edges.filter((e) => !e.attrLink).length, 3);
  assert.ok(m.errors.length > 0 && m.errors.every((e) => e.fixable === 'chen'));
});

test('chen: "Fix Chen syntax" output is accepted by PlantUML', { skip: !require('./helpers').hasPlantuml() && 'no plantuml' }, () => {
  const svg = require('./helpers').plantumlSvg(U.fixChenSyntax(MIXED).code);
  assert.match(svg, /<svg/);
  assert.doesNotMatch(svg, /Syntax Error|<\/svg>ERROR/);
});

test('chen: "Fix Chen syntax" produces valid Chen with the same elements, and is idempotent', () => {
  const before = U.parse(MIXED);
  const r = U.fixChenSyntax(MIXED);
  const after = U.parse(r.code);
  assert.equal(r.fixed, before.errors.length);
  assert.deepEqual(after.errors, []);
  assert.deepEqual(after.nodes.map((n) => [n.id, n.kind, !!n.key]), before.nodes.map((n) => [n.id, n.kind, !!n.key]));
  assert.match(r.code, /customer_id : UUID <<key>>/);
  assert.match(r.code, /relationship PLACES \{\n\}/);
  assert.equal(U.fixChenSyntax(r.code).fixed, 0);
});

test('chen: the fix keeps an existing arrangement', () => {
  const m = U.parse(MIXED);
  const l = U.layoutFor(m);
  const arranged = U.writeLayout(MIXED, m, l.pos, l.paths);
  const fixed = U.fixChenSyntax(arranged).code;
  const r = U.resolveLayout(U.parse(fixed));
  for (const n of m.nodes) assert.deepEqual(r.pos.get(n.id), l.pos.get(n.id), n.id);
});

test('chen: no relationship line runs through another element (larger diagram)', () => {
  for (const f of ['er-chen.puml', 'er-chen-shop.puml']) {
    const m = U.parse(fixture(f));
    const { pos, sizes } = U.layoutFor(m);
    for (const e of m.edges) {
      const a = pos.get(e.from), b = pos.get(e.to);
      for (const n of m.nodes) {
        if (n.id === e.from || n.id === e.to) continue;
        const c = pos.get(n.id), s = sizes.get(n.id);
        for (let t = 0.02; t <= 0.98; t += 0.02) {
          const x = a.x + (b.x - a.x) * t, y = a.y + (b.y - a.y) * t;
          assert.ok(!(Math.abs(x - c.x) < s.w / 2 - 2 && Math.abs(y - c.y) < s.h / 2 - 2), `${f}: ${e.from}—${e.to} runs through ${n.id}`);
        }
      }
    }
  }
});

test('chen layout: the "1" side sits above the "N" side', () => {
  const m = U.parse(fixture('er-chen-shop.puml'));
  const { pos } = U.layoutFor(m);
  for (const [one, many] of [['CUSTOMER', 'ORDER'], ['ORDER', 'PAYMENT'], ['CATEGORY', 'PRODUCT'], ['PRODUCT', 'REVIEW']]) {
    assert.ok(pos.get(one).y < pos.get(many).y, `${one} (1) above ${many} (N)`);
  }
});

test('chen layout: each binary relationship diamond sits between its two entities', () => {
  for (const f of ['er-chen.puml', 'er-chen-shop.puml']) {
    const m = U.parse(fixture(f));
    const { pos } = U.layoutFor(m);
    for (const r of m.nodes.filter((n) => n.kind === 'chen-rel')) {
      const ents = [...new Set(m.edges.filter((e) => !e.attrLink && (e.from === r.id || e.to === r.id)).map((e) => (e.from === r.id ? e.to : e.from)))];
      if (ents.length !== 2) continue;
      const [a, b] = ents.map((id) => pos.get(id)), p = pos.get(r.id);
      // the detour through the diamond is small: it is (roughly) on the way
      assert.ok(dist(a, p) + dist(p, b) < dist(a, b) * 1.25, `${f}: ${r.id} is off the way between ${ents.join(' and ')}`);
    }
  }
});

test('PlantUML view: a syntax error is reported with its line and the fix hint', { skip: !require('./helpers').hasPlantuml() && 'no plantuml' }, async () => {
  const { node } = require('./helpers');
  const r = await node.renderStyled(U, require('@xmldom/xmldom'), MIXED, {});
  assert.equal(r.report.syntaxLine, 3, 'the "*customer_id" line');
  assert.match(r.report.error, /Syntax Error/);
  assert.match(r.report.error, /Fix Chen syntax/);
});
