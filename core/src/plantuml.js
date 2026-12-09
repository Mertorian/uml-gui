/* Post-processor for REAL PlantUML output.
 *
 * PlantUML (>= ~1.2025) tags its SVG: every element is <g class="entity" data-qualified-name=…
 * (older versions, 1.2022–1.2024, use <g id="elem_X">; see normalizeLegacy)
 * data-source-line=…>, every package <g class="cluster">, every arrow <g class="link"
 * data-entity-1=… data-entity-2=…>. We let PlantUML draw everything (themes, skinparams, fonts),
 * then move each entity to its saved ' @pos, stretch packages around their contents and
 * re-route the arrows (rigidly carrying arrow heads, labels and multiplicities along).
 *
 *   U.applyLayoutToPlantumlSvg(svgText, pumlSource, { DOMParser, XMLSerializer }, expanded?) -> { svg, report }
 */
(function (U) {
  'use strict';

  const NUM = /-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi;
  const r2 = (v) => Math.round(v * 100) / 100;
  const fmt = (p) => `${r2(p[0])},${r2(p[1])}`;

  // ---------- path helpers (PlantUML emits absolute commands) ----------
  function tokenize(d) { return d.match(/[MLCQASTHVZmlcqasthvz]|-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) || []; }

  // walks a path; calls f(point, isControl) for every coordinate pair; returns rewritten d
  function mapPath(d, f) {
    const t = tokenize(d);
    const out = [];
    let i = 0, cmd = 'M', cur = [0, 0];
    const num = () => +t[i++];
    while (i < t.length) {
      if (/[a-z]/i.test(t[i])) {
        cmd = t[i++];
        if (cmd === 'Z' || cmd === 'z') { out.push('Z'); continue; }
      }
      const C = cmd.toUpperCase();
      const rel = cmd !== C;
      const abs = (p) => (rel ? [cur[0] + p[0], cur[1] + p[1]] : p);
      if (C === 'M' || C === 'L' || C === 'T') {
        const p = abs([num(), num()]); out.push(C + f(p, false).map(r2).join(',')); cur = p;
      } else if (C === 'C') {
        const a = abs([num(), num()]), b = abs([num(), num()]), p = abs([num(), num()]);
        out.push('C' + [f(a, true), f(b, true), f(p, false)].map(fmt).join(' ')); cur = p;
      } else if (C === 'Q' || C === 'S') {
        const a = abs([num(), num()]), p = abs([num(), num()]);
        out.push(C + [f(a, true), f(p, false)].map(fmt).join(' ')); cur = p;
      } else if (C === 'A') {
        const rx = num(), ry = num(), rot = num(), la = num(), sw = num();
        const p = abs([num(), num()]);
        out.push(`A${rx},${ry} ${rot} ${la} ${sw} ${fmt(f(p, false))}`); cur = p;
      } else if (C === 'H') {
        const p = [rel ? cur[0] + num() : num(), cur[1]]; out.push('L' + fmt(f(p, false))); cur = p;
      } else if (C === 'V') {
        const p = [cur[0], rel ? cur[1] + num() : num()]; out.push('L' + fmt(f(p, false))); cur = p;
      } else { i++; }
    }
    return out.join(' ');
  }
  function pathPoints(d) { const pts = []; mapPath(d, (p, c) => { pts.push({ p, c }); return p; }); return pts; }

  // ---------- DOM helpers (works with browser DOM and @xmldom/xmldom) ----------
  const els = (node) => { const a = []; for (let c = node.firstChild; c; c = c.nextSibling) if (c.nodeType === 1) a.push(c); return a; };
  const descendants = (node) => { const a = []; const walk = (n) => { for (const c of els(n)) { a.push(c); walk(c); } }; walk(node); return a; };
  const cls = (el) => (el.getAttribute('class') || '').split(/\s+/);
  const num = (el, a) => parseFloat(el.getAttribute(a) || '0');

  function shapeBox(el, acc) {
    const add = (x, y) => { acc.x0 = Math.min(acc.x0, x); acc.y0 = Math.min(acc.y0, y); acc.x1 = Math.max(acc.x1, x); acc.y1 = Math.max(acc.y1, y); };
    switch (el.tagName) {
      case 'rect': add(num(el, 'x'), num(el, 'y')); add(num(el, 'x') + num(el, 'width'), num(el, 'y') + num(el, 'height')); break;
      case 'ellipse': case 'circle': {
        const rx = el.hasAttribute('r') ? num(el, 'r') : num(el, 'rx'), ry = el.hasAttribute('r') ? num(el, 'r') : num(el, 'ry');
        add(num(el, 'cx') - rx, num(el, 'cy') - ry); add(num(el, 'cx') + rx, num(el, 'cy') + ry); break;
      }
      case 'line': add(num(el, 'x1'), num(el, 'y1')); add(num(el, 'x2'), num(el, 'y2')); break;
      case 'polygon': case 'polyline': { const n = (el.getAttribute('points') || '').match(NUM) || []; for (let i = 0; i + 1 < n.length; i += 2) add(+n[i], +n[i + 1]); break; }
      case 'path': for (const { p } of pathPoints(el.getAttribute('d') || '')) add(p[0], p[1]); break;
      case 'text': {
        const fs = num(el, 'font-size') || 13;
        const w = el.hasAttribute('textLength') ? num(el, 'textLength') : (el.textContent || '').length * fs * 0.55;
        const x = num(el, 'x'), y = num(el, 'y');
        add(x, y - fs * 0.8); add(x + w, y + fs * 0.25); break;
      }
      default: break;
    }
  }
  function boxOfEls(list, skip) {
    const acc = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
    for (const el of list) if (!skip || !skip(el)) shapeBox(el, acc);
    return isFinite(acc.x0) ? acc : null;
  }

  // apply a point transform to every coordinate of an element (in place)
  function mapElement(el, f) {
    const pt = (x, y) => f([x, y]);
    switch (el.tagName) {
      case 'rect': {
        const a = pt(num(el, 'x'), num(el, 'y')), b = pt(num(el, 'x') + num(el, 'width'), num(el, 'y') + num(el, 'height'));
        el.setAttribute('x', r2(a[0])); el.setAttribute('y', r2(a[1]));
        el.setAttribute('width', r2(Math.max(0, b[0] - a[0]))); el.setAttribute('height', r2(Math.max(0, b[1] - a[1])));
        break;
      }
      case 'ellipse': case 'circle': { const c = pt(num(el, 'cx'), num(el, 'cy')); el.setAttribute('cx', r2(c[0])); el.setAttribute('cy', r2(c[1])); break; }
      case 'line': {
        const a = pt(num(el, 'x1'), num(el, 'y1')), b = pt(num(el, 'x2'), num(el, 'y2'));
        el.setAttribute('x1', r2(a[0])); el.setAttribute('y1', r2(a[1])); el.setAttribute('x2', r2(b[0])); el.setAttribute('y2', r2(b[1]));
        break;
      }
      case 'polygon': case 'polyline': {
        const n = (el.getAttribute('points') || '').match(NUM) || [];
        const o = [];
        for (let i = 0; i + 1 < n.length; i += 2) o.push(fmt(f([+n[i], +n[i + 1]])));
        el.setAttribute('points', o.join(' '));
        break;
      }
      case 'path': el.setAttribute('d', mapPath(el.getAttribute('d') || '', (p) => f(p))); break;
      case 'text': { const a = pt(num(el, 'x'), num(el, 'y')); el.setAttribute('x', r2(a[0])); el.setAttribute('y', r2(a[1])); break; }
      default: break;
    }
  }

  function addTransform(el, t) {
    const cur = el.getAttribute('transform');
    el.setAttribute('transform', cur ? `${t} ${cur}` : t);
  }

  // ---------- geometry ----------
  function clipBox(b, from, toward) {
    // point where the segment center->toward leaves box b (rect or ellipse)
    const cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2, w = b.x1 - b.x0, h = b.y1 - b.y0;
    const dx = toward[0] - cx, dy = toward[1] - cy;
    if (!dx && !dy) return [cx, cy];
    let t;
    if (b.ellipse) t = 1 / Math.sqrt((dx / (w / 2)) ** 2 + (dy / (h / 2)) ** 2);
    else t = Math.min(dx ? (w / 2) / Math.abs(dx) : Infinity, dy ? (h / 2) / Math.abs(dy) : Infinity);
    void from;
    return t >= 1 ? [cx, cy] : [cx + dx * t, cy + dy * t];
  }
  // distance along ray p + s*u until it enters box b (slab method); null if it misses
  function rayEnter(b, p, u) {
    let t0 = -Infinity, t1 = Infinity;
    for (const [o, d, lo, hi] of [[p[0], u[0], b.x0, b.x1], [p[1], u[1], b.y0, b.y1]]) {
      if (Math.abs(d) < 1e-9) { if (o < lo || o > hi) return null; continue; }
      let a = (lo - o) / d, c = (hi - o) / d;
      if (a > c) [a, c] = [c, a];
      t0 = Math.max(t0, a); t1 = Math.min(t1, c);
    }
    if (t0 > t1 || t1 < 0) return null;
    return Math.max(0, t0);
  }
  const unit = (a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1]; const L = Math.hypot(dx, dy) || 1; return [dx / L, dy / L]; };
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const boxDist = (b, p) => Math.hypot(Math.max(b.x0 - p[0], 0, p[0] - b.x1), Math.max(b.y0 - p[1], 0, p[1] - b.y1));
  const center = (b) => [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2];
  const shift = (b, dx, dy) => ({ ...b, x0: b.x0 + dx, x1: b.x1 + dx, y0: b.y0 + dy, y1: b.y1 + dy });
  function polyMid(pts) {
    let L = 0; const seg = [];
    for (let i = 1; i < pts.length; i++) { seg.push(dist(pts[i - 1], pts[i])); L += seg[seg.length - 1]; }
    let h = L / 2;
    for (let i = 0; i < seg.length; i++) {
      if (h <= seg[i] || i === seg.length - 1) { const f = seg[i] ? h / seg[i] : 0; return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * f, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * f]; }
      h -= seg[i];
    }
    return pts[0];
  }
  function bezierMid(d) {
    // sample the original curve to find its true midpoint
    const pts = [];
    let prev = null;
    const t = pathPoints(d);
    for (let i = 0; i < t.length; i++) {
      if (!t[i].c) {
        if (prev && i >= 2 && t[i - 1].c && t[i - 2].c) {
          const [a, b, c, e] = [prev, t[i - 2].p, t[i - 1].p, t[i].p];
          for (let k = 1; k <= 12; k++) {
            const s = k / 12, m = 1 - s;
            pts.push([m * m * m * a[0] + 3 * m * m * s * b[0] + 3 * m * s * s * c[0] + s * s * s * e[0], m * m * m * a[1] + 3 * m * m * s * b[1] + 3 * m * s * s * c[1] + s * s * s * e[1]]);
          }
        } else pts.push(t[i].p);
        prev = t[i].p;
      }
    }
    return pts.length > 1 ? polyMid(pts) : pts[0] || [0, 0];
  }

  /* PlantUML before ~1.2025 tags its SVG differently: <g id="elem_Name">, <g id="cluster_Name">,
   * <g id="link_From_To"> (short names, no source lines). Bundled jars in the popular VS Code
   * PlantUML extensions are that old, so rewrite those groups into the current attributes. */
  function normalizeLegacy(all, doc) {
    const elems = all.filter((g) => /^elem_/.test(g.getAttribute('id') || ''));
    if (!elems.length || all.some((g) => cls(g).includes('entity'))) return false;
    // the title is bare bold text ahead of the first element group: wrap it so it can be moved
    const root = elems[0].parentNode;
    const lead = [];
    for (const k of els(root)) { if (k.tagName === 'g') break; if (k.tagName === 'text' && k.getAttribute('font-weight') === 'bold') lead.push(k); }
    if (lead.length) {
      const tg = doc.createElementNS('http://www.w3.org/2000/svg', 'g');
      tg.setAttribute('class', 'title');
      root.insertBefore(tg, lead[0]);
      for (const t of lead) tg.appendChild(t);
      all.push(tg);
    }
    const names = new Set();
    for (const g of elems) {
      const name = g.getAttribute('id').slice(5);
      names.add(name);
      g.setAttribute('class', 'entity');
      g.setAttribute('data-qualified-name', name);
    }
    for (const g of all) {
      const id = g.getAttribute('id') || '';
      if (/^cluster_/.test(id)) {
        g.setAttribute('class', 'cluster');
        g.setAttribute('data-qualified-name', id.slice(8));
      } else if (/^link_/.test(id)) {
        // names may contain "_": find the split where both halves are known elements
        const rest = id.slice(5);
        for (let i = rest.indexOf('_'); i > 0; i = rest.indexOf('_', i + 1)) {
          const a = rest.slice(0, i), b = rest.slice(i + 1);
          if (names.has(a) && names.has(b)) {
            g.setAttribute('class', 'link');
            g.setAttribute('data-entity-1', 'elem_' + a);
            g.setAttribute('data-entity-2', 'elem_' + b);
            break;
          }
        }
      }
    }
    return true;
  }

  /* Chen diagrams (PlantUML 1.2025+): element groups carry no tags at all, only the arrows do, and
   * their comments name both ends ("link PERSON/Name to PERSON"). Our ids use PlantUML's naming, so:
   * tag the plain groups in order (checking their text against our nodes), then wire arrows by name. */
  function normalizeChen(svg, all, model) {
    const root = els(svg).find((k) => k.tagName === 'g');
    if (!root) return false;
    const plain = els(root).filter((k) => k.tagName === 'g' && !k.getAttribute('class') && !k.getAttribute('id'));
    if (!plain.length) return false;
    const textOf = (g) => descendants(g).filter((k) => k.tagName === 'text').map((k) => k.textContent).join(' ').trim();
    const nodes = model.nodes.filter((n) => n.kind !== 'note');
    let ptr = 0;
    const byName = new Map();
    plain.forEach((g, i) => {
      const t = textOf(g);
      let hit = -1;
      for (let j = ptr; j < nodes.length && hit < 0; j++) {
        const d = nodes[j].kind === 'chen-spec' ? nodes[j].spec : nodes[j].display;
        if (t === d || t.replace(/\s+/g, ' ') === String(d).replace(/\s+/g, ' ')) hit = j;
      }
      if (hit < 0) return;
      ptr = hit + 1;
      const id = `chen_${i}`;
      g.setAttribute('class', 'entity');
      g.setAttribute('id', id);
      g.setAttribute('data-qualified-name', nodes[hit].id);
      byName.set(nodes[hit].id, id);
    });
    for (const g of all) {
      if (!cls(g).includes('link')) continue;
      let c = g.previousSibling;
      while (c && c.nodeType === 3) c = c.previousSibling;
      const m = c && c.nodeType === 8 && /^\s*(?:reverse\s+)?link\s+(.*)\s*$/.exec(c.nodeValue);
      if (!m) continue;
      // names may contain " to ": try every split
      const text = m[1].trim();
      for (let i = text.indexOf(' to '); i > 0; i = text.indexOf(' to ', i + 1)) {
        const a = byName.get(text.slice(0, i)), b = byName.get(text.slice(i + 4));
        if (a && b) { g.setAttribute('data-entity-1', a); g.setAttribute('data-entity-2', b); break; }
      }
    }
    return true;
  }

  // ---------- main ----------
  function applyLayoutToPlantumlSvg(svgText, source, env, expanded) {
    const model = U.parseDiagram(source, expanded);
    const report = { moved: 0, links: 0, unmatched: [] };
    // PlantUML appends "ERROR / <0-based line> / <message>" after the SVG when the diagram has an error
    const tail = /<\/svg>\s*ERROR\s*\n\s*(\d+)\s*\n([^\n]*)/.exec(svgText);
    if (tail) {
      const line = +tail[1] + 1;
      const fixable = model.errors.some((e) => e.fixable);
      report.error = `PlantUML reports "${tail[2].replace(/\s*\(Assumed diagram type:[^)]*\)/, '').trim()}" on line ${line}` +
        (fixable ? ' — this file uses syntax PlantUML rejects; click "Fix Chen syntax" in the status bar.' : '.');
      report.syntaxLine = line;
      return { svg: svgText.slice(0, svgText.indexOf('</svg>') + 6), report };
    }
    if (!Object.keys(model.layout.pos).length) return { svg: svgText, report: { ...report, note: 'no @pos lines — nothing to do' } };

    const doc = new env.DOMParser().parseFromString(svgText, 'image/svg+xml');
    const svg = doc.documentElement;
    const all = descendants(svg).filter((e) => e.tagName === 'g');
    if (normalizeLegacy(all, doc)) report.format = 'legacy';
    else if (model.type === 'chen' && normalizeChen(svg, all, model)) report.format = 'chen';
    const entities = all.filter((g) => cls(g).includes('entity'));
    const clusters = all.filter((g) => cls(g).includes('cluster'));
    const links = all.filter((g) => cls(g).includes('link'));
    const title = all.find((g) => cls(g).includes('title'));

    // our layout (fill unpinned nodes exactly like the GUI does)
    const lay = U.layoutFor(model);
    const { sizes, pos } = lay;

    // match PlantUML entities to our nodes
    const ent = new Map(); // svg id -> info
    const used = new Set();
 if (!entities.length && model.type === 'chen') {
      report.error = /No valid @start|No @startuml/.test(svgText)
        ? 'This PlantUML version can\'t draw Chen diagrams (@startchen needs a newer PlantUML than the one bundled with the PlantUML extension). Point UML GUI at a recent plantuml.jar.'
        : 'Couldn\'t match PlantUML\'s Chen drawing to the diagram.';
      return { svg: svgText, report };
    }
    if (!entities.length) {
      report.error = 'This PlantUML version does not tag its SVG output, so the layout can\'t be applied (needs PlantUML 1.2022 or newer).';
      return { svg: svgText, report };
    }
    // anonymous notes ("GMN<n>" in PlantUML, note@X in our model) pair up in declaration order
    const anonNotes = model.nodes.filter((n) => n.kind === 'note' && /^note[@\d]/.test(n.id));
    for (const g of entities) {
      const qn = g.getAttribute('data-qualified-name') || '';
      const line = g.hasAttribute('data-source-line') ? +g.getAttribute('data-source-line') + 1 : NaN;
      let node = model.nodes.find((n) => n.kind !== 'note' && (n.id === qn || qn.endsWith('.' + n.id)) && (n.line === line || n.implicit))
        || model.nodes.find((n) => n.id === qn || qn.endsWith('.' + n.id))
        || model.nodes.find((n) => n.kind !== 'note' && !used.has(n.id) && (n.display === qn || qn.endsWith('.' + n.display)))
        || model.nodes.find((n) => n.kind !== 'note' && !used.has(n.id) && n.line === line)
        // legacy SVG drops namespaces: "Billing.Service" is tagged as just "Service"
        || model.nodes.find((n) => n.kind !== 'note' && !used.has(n.id) && n.id.endsWith('.' + qn))
        || model.nodes.find((n) => n.kind === 'note' && !used.has(n.id) && (n.line === line || n.line === line - 1))
        || (/^GMN\d+$/.test(qn) ? anonNotes.find((n) => !used.has(n.id)) : null);
      if (node) used.add(node.id);
      const kids = descendants(g);
      const isNote = node && node.kind === 'note';
      // a note's "beak" points outside its body: measure the body from its text + fold only
      let box = boxOfEls(kids, isNote ? (el) => el.tagName === 'path' && el === kids.find((k) => k.tagName === 'path') : null);
      if (!box) continue;
      if (isNote) box = { x0: box.x0 - 6, y0: box.y0 - 6, x1: box.x1 + 6, y1: box.y1 + 4 };
      const first = kids[0];
      box.ellipse = !!first && first.tagName === 'ellipse' && num(first, 'rx') > 20;
      // old PlantUML draws an arrow to a package as a small stand-in element named like the package
      const groupProxy = !node && (model.groupById.has(qn) ? qn : null);
      ent.set(g.getAttribute('id'), { g, qn, node, box, newBox: box, kids, isNote, groupProxy });
      if (!node && !groupProxy) report.unmatched.push(qn);
    }

    // scale our coordinates to PlantUML's (its boxes are usually a bit larger)
    const ratios = [];
    for (const e of ent.values()) {
      if (!e.node || !e.box) continue;
      const s = sizes.get(e.node.id);
      ratios.push(((e.box.x1 - e.box.x0) / s.w + (e.box.y1 - e.box.y0) / s.h) / 2);
    }
    ratios.sort((a, b) => a - b);
    const scale = Math.min(2, Math.max(0.8, ratios.length ? ratios[ratios.length >> 1] : 1));

    // move entities
    for (const e of ent.values()) {
      if (!e.node || !pos.has(e.node.id)) continue;
      const p = pos.get(e.node.id);
      const c = center(e.box);
      const dx = p.x * scale - c[0], dy = p.y * scale - c[1];
      e.dx = dx; e.dy = dy;
      e.newBox = shift(e.box, dx, dy);
      addTransform(e.g, `translate(${r2(dx)} ${r2(dy)})`);
      report.moved++;
    }

    // re-aim note beaks at their (moved) targets
    for (const e of ent.values()) {
      if (!e.isNote) continue;
      const body = e.kids.find((k) => k.tagName === 'path');
      if (!body || !e.node.attach) continue;
      const target = [...ent.values()].find((x) => x.node && x.node.id === e.node.attach);
      if (!target) continue;
      // body rectangle = the body path's own points, minus the beak tip
      const pts = pathPoints(body.getAttribute('d')).map((x) => x.p);
      const eb = e.box;
      const inner = pts.filter((p) => p[0] >= eb.x0 - 8 && p[0] <= eb.x1 + 8 && p[1] >= eb.y0 - 8 && p[1] <= eb.y1 + 8);
      if (inner.length < 3) continue;
      const x0 = Math.min(...inner.map((p) => p[0])), x1 = Math.max(...inner.map((p) => p[0]));
      const y0 = Math.min(...inner.map((p) => p[1])), y1 = Math.max(...inner.map((p) => p[1]));
      const dx = e.dx || 0, dy = e.dy || 0;
      const nc = [(x0 + x1) / 2 + dx, (y0 + y1) / 2 + dy];
      const t = clipBox(target.newBox, null, nc);
      const tip = [t[0] - dx, t[1] - dy];
      const mx = Math.min(Math.max(tip[0], x0 + 14), x1 - 14), my = Math.min(Math.max(tip[1], y0 + 14), y1 - 14);
      const vx = tip[0] - (x0 + x1) / 2, vy = tip[1] - (y0 + y1) / 2;
      const inside = tip[0] > x0 && tip[0] < x1 && tip[1] > y0 && tip[1] < y1;
      const side = inside ? null : Math.abs(vx) * (y1 - y0) > Math.abs(vy) * (x1 - x0) ? (vx < 0 ? 'l' : 'r') : (vy < 0 ? 't' : 'b');
      const c = 10, P = (x, y) => `${r2(x)},${r2(y)}`;
      let d = `M${P(x0, y0)}`;
      if (side === 't') d += ` L${P(mx - 4, y0)} L${P(tip[0], tip[1])} L${P(mx + 4, y0)}`;
      d += ` L${P(x1 - c, y0)} L${P(x1, y0 + c)}`;
      if (side === 'r') d += ` L${P(x1, my - 4)} L${P(tip[0], tip[1])} L${P(x1, my + 4)}`;
      d += ` L${P(x1, y1)}`;
      if (side === 'b') d += ` L${P(mx + 4, y1)} L${P(tip[0], tip[1])} L${P(mx - 4, y1)}`;
      d += ` L${P(x0, y1)}`;
      if (side === 'l') d += ` L${P(x0, my + 4)} L${P(tip[0], tip[1])} L${P(x0, my - 4)}`;
      d += ' Z';
      body.setAttribute('d', d);
    }

    // stretch clusters around their (moved) contents, keeping their original insets
    for (const g of clusters) {
      const qn = g.getAttribute('data-qualified-name') || '';
      const gid = model.groupById.has(qn) ? qn : qn.split('.').pop();
      const inGroup = (node) => {
        for (let p = node && node.group; p != null; p = (model.groupById.get(p) || {}).parent) if (p === gid) return true;
        return false;
      };
      const members = [...ent.values()].filter((e) => e.qn.startsWith(qn + '.') || inGroup(e.node));
      if (!members.length) continue;
      const kids = descendants(g);
      const ob = boxOfEls(kids);
      const union = (key) => members.reduce((a, e) => {
        const b = e[key];
        return { x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) };
      }, { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity });
      const om = union('box'), nm = union('newBox');
      const nb = { x0: nm.x0 - (om.x0 - ob.x0), y0: nm.y0 - (om.y0 - ob.y0), x1: nm.x1 + (ob.x1 - om.x1), y1: nm.y1 + (ob.y1 - om.y1) };
      const mx = (ob.x0 + ob.x1) / 2, my = (ob.y0 + ob.y1) / 2;
      const f = (p) => [p[0] < mx ? p[0] + nb.x0 - ob.x0 : p[0] + nb.x1 - ob.x1, p[1] < my ? p[1] + nb.y0 - ob.y0 : p[1] + nb.y1 - ob.y1];
      for (const k of kids) mapElement(k, f);
    }

    // package stand-ins sit centred on their (resized) package's top edge
    for (const e of ent.values()) {
      if (!e.groupProxy) continue;
      const cg = clusters.find((g) => { const q = g.getAttribute('data-qualified-name') || ''; return q === e.groupProxy || q.split('.').pop() === e.groupProxy; });
      const cb = cg && boxOfEls(descendants(cg));
      if (!cb) continue;
      const c = center(e.box);
      const dx = (cb.x0 + cb.x1) / 2 - c[0], dy = cb.y0 - (e.box.y1 - e.box.y0) / 2 - 6 - c[1];
      e.dx = dx; e.dy = dy; e.newBox = shift(e.box, dx, dy);
      addTransform(e.g, `translate(${r2(dx)} ${r2(dy)})`);
    }

    // re-route links
    const pairSeen = new Map();
    for (const g of links) {
      const e1 = ent.get(g.getAttribute('data-entity-1')), e2 = ent.get(g.getAttribute('data-entity-2'));
      if (!e1 || !e2) continue;
      const kids = els(g);
      const main = kids.find((k) => k.tagName === 'path');
      if (!main) continue;
      if (e1 === e2) { addTransform(g, `translate(${r2(e1.dx || 0)} ${r2(e1.dy || 0)})`); continue; }
      const od = main.getAttribute('d');
      const opts = pathPoints(od);
      const anchors = opts.filter((x) => !x.c).map((x) => x.p);
      const P0 = anchors[0], P1 = anchors[anchors.length - 1];
      const ctrlAfter0 = opts[1] ? opts[1].p : P1, ctrlBefore1 = opts[opts.length - 2] ? opts[opts.length - 2].p : P0;
      const forward = boxDist(e1.box, P0) + boxDist(e2.box, P1) <= boxDist(e2.box, P0) + boxDist(e1.box, P1);
      const [bs, be] = forward ? [e1, e2] : [e2, e1]; // entity at path start / end

      // our edge (for bend points)
      const line = g.hasAttribute('data-source-line') ? +g.getAttribute('data-source-line') + 1 : NaN;
      const ids = [e1.node && e1.node.id, e2.node && e2.node.id];
      const between = (x) => ids.includes(x.from) && ids.includes(x.to) && !x.noteLink && !x.hidden;
      let edge = model.edges.find((x) => x.line === line && between(x));
      if (!edge) {
        const pk = ids.slice().sort().join('\u0000');
        const k = pairSeen.get(pk) || 0;
        pairSeen.set(pk, k + 1);
        edge = model.edges.filter(between)[k];
      }
      let wps = edge && lay.paths.get(edge.key) ? lay.paths.get(edge.key).map((p) => [p[0] * scale, p[1] * scale]) : [];
      if (edge && bs.node && edge.from !== bs.node.id) wps = wps.slice().reverse();

      // per-end info from the original drawing
      const endInfo = (P, ctrl, box) => {
        const u = unit(ctrl, P);
        const gap = rayEnter(box, P, u);
        return { P, u, gap: gap == null ? 0 : Math.min(gap, 30) };
      };
      const s0 = endInfo(P0, ctrlAfter0, bs.box), s1 = endInfo(P1, ctrlBefore1, be.box);
      const cS = center(bs.newBox), cE = center(be.newBox);
      const firstT = wps.length ? wps[0] : cE, lastT = wps.length ? wps[wps.length - 1] : cS;
      const B0 = clipBox(bs.newBox, null, firstT), B1 = clipBox(be.newBox, null, lastT);
      const u0 = unit(firstT, B0), u1 = unit(lastT, B1);
      const N0 = [B0[0] - u0[0] * s0.gap, B0[1] - u0[1] * s0.gap];
      const N1 = [B1[0] - u1[0] * s1.gap, B1[1] - u1[1] * s1.gap];
      const npts = [N0, ...wps, N1];
      main.setAttribute('d', 'M' + npts.map(fmt).join(' L'));

      const rigid = (o, n, uo, un) => {
        const ang = (Math.atan2(un[1], un[0]) - Math.atan2(uo[1], uo[0])) * 180 / Math.PI;
        return `translate(${r2(n[0])} ${r2(n[1])}) rotate(${r2(ang)}) translate(${r2(-o[0])} ${r2(-o[1])})`;
      };
      const oMid = bezierMid(od), nMid = polyMid(npts);
      for (const k of kids) {
        if (k === main) continue;
        const kb = boxOfEls([k]);
        if (!kb) continue;
        const c = center(kb);
        const d0 = dist(c, P0), d1 = dist(c, P1), dm = dist(c, oMid);
        if (k.tagName === 'text') {
          const [o, n] = dm <= Math.min(d0, d1) ? [oMid, nMid] : d0 < d1 ? [P0, N0] : [P1, N1];
          addTransform(k, `translate(${r2(n[0] - o[0])} ${r2(n[1] - o[1])})`);
        } else if (Math.min(d0, d1) < 40) {
          addTransform(k, d0 < d1 ? rigid(P0, N0, s0.u, u0) : rigid(P1, N1, s1.u, u1));
        } else {
          // mid-line symbols (e.g. the ∪ of a Chen subset) turn with the line
          addTransform(k, rigid(oMid, nMid, unit(P0, P1), unit(N0, N1)));
        }
      }
      report.links++;
    }

    // new canvas bounds
    const acc = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
    const grow = (b) => { if (!b) return; acc.x0 = Math.min(acc.x0, b.x0); acc.y0 = Math.min(acc.y0, b.y0); acc.x1 = Math.max(acc.x1, b.x1); acc.y1 = Math.max(acc.y1, b.y1); };
    for (const e of ent.values()) grow(e.newBox);
    for (const g of clusters) grow(boxOfEls(descendants(g)));
    for (const g of links) {
      const main = els(g).find((k) => k.tagName === 'path');
      if (main) grow(boxOfEls([main]));
    }
    if (!isFinite(acc.x0)) return { svg: svgText, report };
    let top = acc.y0;
    if (title) {
      const tb = boxOfEls(descendants(title));
      if (tb) {
        const tw = tb.x1 - tb.x0, th = tb.y1 - tb.y0;
        const nx = (acc.x0 + acc.x1) / 2 - tw / 2, ny = acc.y0 - th - 16;
        addTransform(title, `translate(${r2(nx - tb.x0)} ${r2(ny - tb.y0)})`);
        top = ny;
      }
    }
    const M = 10;
    const x = Math.floor(acc.x0 - M), y = Math.floor(top - M), w = Math.ceil(acc.x1 - acc.x0 + 2 * M), h = Math.ceil(acc.y1 - top + 2 * M);
    svg.setAttribute('viewBox', `${x} ${y} ${w} ${h}`);
    svg.setAttribute('width', w + 'px');
    svg.setAttribute('height', h + 'px');
    const style = (svg.getAttribute('style') || '').replace(/width:[^;]*;?/, '').replace(/height:[^;]*;?/, '');
    svg.setAttribute('style', `width:${w}px;height:${h}px;${style}`);
    // background: PlantUML relies on the style background; add a rect so it survives rasterisers
    const bg = (style.match(/background:([^;]+)/) || [])[1];
    if (bg && bg.trim() !== 'transparent') {
      const r = doc.createElementNS('http://www.w3.org/2000/svg', 'rect');
      r.setAttribute('x', x); r.setAttribute('y', y); r.setAttribute('width', w); r.setAttribute('height', h); r.setAttribute('fill', bg.trim());
      const firstG = els(svg).find((k) => k.tagName === 'g');
      svg.insertBefore(r, firstG || null);
    }
    report.scale = Math.round(scale * 100) / 100;
    report.renamed = lay.renamed;
    report.orphans = lay.orphans;
    // the serializer writes UTF-8 text, so the XML declaration must say so (old PlantUML says us-ascii)
    let out = new env.XMLSerializer().serializeToString(doc);
    out = out.replace(/^(<\?xml[^>]*?encoding=)(["'])[^"']*\2/, '$1$2UTF-8$2');
    return { svg: out, report };
  }

  U.applyLayoutToPlantumlSvg = applyLayoutToPlantumlSvg;
})(U);
