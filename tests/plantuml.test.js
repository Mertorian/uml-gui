'use strict';
/* The PlantUML engine against the real PlantUML binary (skipped when it isn't installed). */
const test = require('node:test');
const assert = require('node:assert/strict');
const { DOMParser, XMLSerializer } = require('@xmldom/xmldom');
const { U, fixture, fixtures, examples, expandFixture, hasPlantuml, plantumlSvg } = require('./helpers');

const skip = !hasPlantuml() && 'plantuml not on PATH';
const env = { DOMParser, XMLSerializer };

// pin the auto layout, then shuffle it so the result differs from PlantUML's own layout
function shuffledLayout(src, exp) {
  const m = U.parseDiagram(src, exp);
  const l = U.layoutFor(m);
  const ids = m.nodes.map((n) => n.id);
  const pos = new Map(ids.map((id, i) => [id, l.pos.get(ids[(i + 1) % ids.length])]));
  return U.writeLayout(src, m, pos, new Map());
}

function entityCenters(svg) {
  // entity groups carry translate(dx dy); centre = original bbox centre + translate. Approximate via rect/ellipse.
  const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
  const gs = [...doc.getElementsByTagName('g')].filter((g) => (g.getAttribute('class') || '') === 'entity');
  return gs.map((g) => {
    const t = (g.getAttribute('transform') || '').match(/translate\(([-\d.]+) ([-\d.]+)\)/);
    return { qn: g.getAttribute('data-qualified-name'), dx: t ? +t[1] : 0, dy: t ? +t[2] : 0 };
  });
}

const corpus = [
  ...fixtures().map((f) => [f, fixture(f), (t) => expandFixture(f, t)]),
  ...Object.entries(examples()).map(([k, v]) => [`example: ${k}`, v, () => null]),
];

for (const [name, src, expand] of corpus) {
  test(`plantuml engine: ${name}`, { skip }, () => {
    const code = shuffledLayout(src, expand(src));
    const raw = plantumlSvg(code);
    const { svg, report } = U.applyLayoutToPlantumlSvg(raw, code, env, expand(code));
    if (/can't draw Chen diagrams/.test(report.error || '')) return; // PlantUML too old for @startchen
    assert.deepEqual(report.unmatched, [], 'every PlantUML element matched to a parsed element');
    assert.ok(report.moved > 0);
    assert.doesNotMatch(svg, /NaN|undefined|Infinity/);
    const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
    const vb = doc.documentElement.getAttribute('viewBox').split(' ').map(Number);
    assert.equal(vb.length, 4);
    assert.ok(vb[2] > 0 && vb[3] > 0);
    assert.ok(entityCenters(svg).every((e) => Number.isFinite(e.dx) && Number.isFinite(e.dy)));
  });
}

test('plantuml engine: boxes land where the layout says (relative to each other)', { skip }, () => {
  const src = '@startuml\nclass A\nclass B\nclass C\nA --> B\nB --> C\n' +
    "' @pos A 0 0\n' @pos B 400 0\n' @pos C 400 300\n@enduml\n";
  const { svg, report } = U.applyLayoutToPlantumlSvg(plantumlSvg(src), src, env);
  assert.equal(report.moved, 3);
  // B should be right of A at the same height, C below B in the same column
  const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
  const center = (qn) => {
    const g = [...doc.getElementsByTagName('g')].find((x) => x.getAttribute('data-qualified-name') === qn);
    const r = g.getElementsByTagName('rect')[0];
    const t = g.getAttribute('transform').match(/translate\(([-\d.]+) ([-\d.]+)\)/);
    return [+r.getAttribute('x') + +r.getAttribute('width') / 2 + +t[1], +r.getAttribute('y') + +r.getAttribute('height') / 2 + +t[2]];
  };
  const [a, b, c] = ['A', 'B', 'C'].map(center);
  const s = report.scale;
  assert.ok(Math.abs(b[0] - a[0] - 400 * s) < 1.5, `A→B dx ${b[0] - a[0]}`);
  assert.ok(Math.abs(b[1] - a[1]) < 1.5, 'A and B level');
  assert.ok(Math.abs(c[0] - b[0]) < 1.5, 'B and C aligned');
  assert.ok(Math.abs(c[1] - b[1] - 300 * s) < 1.5, `B→C dy ${c[1] - b[1]}`);
});

test('plantuml engine: file without layout passes through untouched', { skip }, () => {
  const src = '@startuml\nclass A\nA --> B\n@enduml\n';
  const raw = plantumlSvg(src);
  const r = U.applyLayoutToPlantumlSvg(raw, src, env);
  assert.equal(r.svg, raw);
});

test('plantuml engine: rename is honoured in styled output too', { skip }, () => {
  const src = '@startuml\nclass Client\nclass B\nClient --> B\n' + "' @pos Customer 0 0\n' @pos B 0 300\n@enduml\n";
  const r = U.applyLayoutToPlantumlSvg(plantumlSvg(src), src, env);
  assert.deepEqual(r.report.renamed, [{ from: 'Customer', to: 'Client' }]);
  assert.equal(r.report.moved, 2);
});
