'use strict';
/* Invariants that must hold for every fixture and every built-in example. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { U, fixture, fixtures, examples, expandFixture } = require('./helpers');

const corpus = [
  ...fixtures().map((f) => [f, fixture(f), (text) => expandFixture(f, text)]),
  ...Object.entries(examples()).map(([k, v]) => [`example: ${k}`, v, () => null]),
];

function overlaps(m, l) {
  const out = [];
  const ns = m.nodes;
  for (let i = 0; i < ns.length; i++) {
    for (let j = i + 1; j < ns.length; j++) {
      const a = l.pos.get(ns[i].id), b = l.pos.get(ns[j].id), sa = l.sizes.get(ns[i].id), sb = l.sizes.get(ns[j].id);
      if (Math.abs(a.x - b.x) < (sa.w + sb.w) / 2 && Math.abs(a.y - b.y) < (sa.h + sb.h) / 2) out.push(`${ns[i].id} / ${ns[j].id}`);
    }
  }
  return out;
}

for (const [name, src, expand] of corpus) {
  test(`corpus: ${name}`, async (t) => {
    const exp = expand(src);
    const m = U.parseDiagram(src, exp);

    await t.test('parses without errors', () => assert.deepEqual(m.errors, []));

    const l = U.layoutFor(m);
    await t.test('auto-layout places every node at finite coordinates', () => {
      for (const n of m.nodes) {
        const p = l.pos.get(n.id);
        assert.ok(p && Number.isFinite(p.x) && Number.isFinite(p.y), n.id);
        const s = l.sizes.get(n.id);
        assert.ok(s.w > 0 && s.h > 0, `size of ${n.id}`);
      }
    });
    await t.test('auto-layout has no overlapping boxes', () => assert.deepEqual(overlaps(m, l), []));

    await t.test('layout round-trips through the file', () => {
      const code = U.writeLayout(src, m, l.pos, l.paths);
      const m2 = U.parseDiagram(code, expand(code));
      assert.deepEqual(m2.errors, []);
      const r = U.resolveLayout(m2);
      assert.equal(r.pos.size, m.nodes.length);
      assert.deepEqual(r.orphans, []);
      for (const n of m.nodes) {
        assert.equal(r.pos.get(n.id).x, Math.round(l.pos.get(n.id).x), n.id);
        assert.equal(r.pos.get(n.id).y, Math.round(l.pos.get(n.id).y), n.id);
      }
      assert.equal(U.stripLayout(code), U.stripLayout(src));
    });

    await t.test('renders to well-formed SVG', () => {
      const svg = U.renderNativeSvg(src, 'light', exp);
      assert.match(svg, /^<\?xml[^>]*>\n<svg [^>]*viewBox="-?\d+ -?\d+ \d+ \d+"/);
      assert.doesNotMatch(svg, /NaN|undefined|Infinity/);
      assert.ok((svg.match(/<g[ >]/g) || []).length >= m.nodes.length);
    });
  });
}
