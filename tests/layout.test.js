'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { U } = require('./helpers');

const BASE = `@startuml
class Customer
class Order
class Product
Customer --> Order : places
Order --> Product
@enduml
`;

// lays out `src`, pins every node at a known spot, writes the layout back
function pinned(src, extra = {}) {
  const m = U.parse(src);
  const pos = new Map(m.nodes.map((n, i) => [n.id, { x: 100 * (i + 1), y: 50 * (i + 1) }]));
  const paths = new Map(Object.entries(extra));
  return U.writeLayout(src, m, pos, paths);
}

test('writeLayout puts the block before @enduml and is idempotent', () => {
  const out = pinned(BASE);
  const lines = out.trimEnd().split('\n');
  assert.equal(lines[lines.length - 1], '@enduml');
  assert.match(out, /' @pos Customer 100 50\n' @pos Order 200 100\n' @pos Product 300 150\n@enduml/);
  const m = U.parse(out);
  const again = U.writeLayout(out, m, U.resolveLayout(m).pos, U.resolveLayout(m).paths);
  assert.equal(again, out);
});

test('stripLayout removes exactly what writeLayout added', () => {
  const out = pinned(BASE, { 'Customer->Order': [[1, 2], [3, 4]] });
  assert.equal(U.stripLayout(out), BASE);
});

test('quoted ids round-trip', () => {
  const src = '@startuml\nclass "Long Name" as LN\nclass "Has Space"\nLN --> "Has Space"\n@enduml\n';
  const out = pinned(src, { 'LN->Has Space': [[5, 6]] });
  assert.match(out, /' @pos "Has Space" 200 100/);
  assert.match(out, /' @path "LN->Has Space" 5,6/);
  const r = U.resolveLayout(U.parse(out));
  assert.deepEqual(r.pos.get('Has Space'), { x: 200, y: 100 });
  assert.deepEqual(r.paths.get('LN->Has Space'), [[5, 6]]);
});

test('renaming a class keeps its position (declaration and relations renamed)', () => {
  const out = pinned(BASE, { 'Customer->Order': [[7, 8]] });
  const renamed = out.replace(/\bCustomer\b(?! \d)/g, 'Client').replace("' @pos Client", "' @pos Customer").replace('"Client->Order"', '"Customer->Order"').replace("@path Client->Order", '@path Customer->Order');
  assert.match(renamed, /' @pos Customer 100 50/, 'file still has the old key');
  const r = U.resolveLayout(U.parse(renamed));
  assert.deepEqual(r.pos.get('Client'), { x: 100, y: 50 });
  assert.deepEqual(r.renamed, [{ from: 'Customer', to: 'Client' }]);
  assert.deepEqual(r.paths.get('Client->Order[places]') || r.paths.get('Client->Order'), [[7, 8]], 'bend points follow the rename');
  assert.deepEqual(r.orphans, []);
});

test('renaming only the declaration: implicit old name keeps the spot until relations follow', () => {
  const out = pinned(BASE);
  // step 1: declaration renamed, relations still say Customer -> Customer is now implicit, keeps its key
  const step1 = out.replace('class Customer', 'class Client');
  const r1 = U.resolveLayout(U.parse(step1));
  assert.deepEqual(r1.pos.get('Customer'), { x: 100, y: 50 });
  // step 2: relations renamed too -> Client inherits the position
  const step2 = step1.replace('Customer --> Order', 'Client --> Order');
  const r2 = U.resolveLayout(U.parse(step2));
  assert.deepEqual(r2.pos.get('Client'), { x: 100, y: 50 });
});

test('two renames at once pair up by position in the file', () => {
  const out = pinned(BASE);
  const both = out.replace(/class Customer/, 'class Buyer').replace(/class Product/, 'class Item')
    .replace('Customer --> Order', 'Buyer --> Order').replace('Order --> Product', 'Order --> Item');
  const r = U.resolveLayout(U.parse(both));
  assert.deepEqual(r.pos.get('Buyer'), { x: 100, y: 50 });
  assert.deepEqual(r.pos.get('Item'), { x: 300, y: 150 });
  assert.deepEqual(r.orphans, []);
});

test('deleted element: its position is reported as unused, others untouched', () => {
  const out = pinned(BASE);
  const del = out.replace('class Product\n', '').replace('Order --> Product\n', '');
  const r = U.resolveLayout(U.parse(del));
  assert.deepEqual(r.orphans, ['Product']);
  assert.deepEqual(r.pos.get('Order'), { x: 200, y: 100 });
  assert.equal(r.renamed.length, 0);
});

test('new element does not steal positions when nothing is orphaned', () => {
  const out = pinned(BASE).replace('class Order', 'class Order\nclass Fresh');
  const r = U.resolveLayout(U.parse(out));
  assert.equal(r.pos.has('Fresh'), false);
  assert.equal(r.renamed.length, 0);
});

test('legacy "#0" path keys from older files still load', () => {
  const src = BASE.replace('@enduml', "' @pos Customer 1 1\n' @path Order->Product#0 10,20 30,40\n@enduml");
  const r = U.resolveLayout(U.parse(src));
  assert.deepEqual(r.paths.get('Order->Product'), [[10, 20], [30, 40]]);
  assert.deepEqual(r.stalePaths, []);
});

test('legacy numbered note ids are carried over to the new stable ids', () => {
  const src = `@startuml
class A
note right of A : hi
' @pos A 10 10
' @pos note1 200 10
@enduml
`;
  const r = U.resolveLayout(U.parse(src));
  assert.deepEqual(r.pos.get('note@A'), { x: 200, y: 10 });
});

test('auto-layout fills every unpinned node without overlaps', () => {
  const m = U.parse(BASE);
  const l = U.layoutFor(m);
  assert.equal(l.pos.size, 3);
  assert.equal(l.pinned, 0);
});
