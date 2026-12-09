/* Layered auto-layout used only for nodes that have no saved @pos. */
(function (U) {
  'use strict';

  const PARENTISH = new Set(['triangle', 'diamond', 'diamondFilled', 'square', 'circlePlus']);

  // which end of an edge should sit "above" the other
  const MANY = new Set(['zeroOrMany', 'oneOrMany', 'crow']);
  function orient(e) {
    const L = e.leftHead, R = e.rightHead;
    let top = e.from, bot = e.to;
    if (MANY.has(L) !== MANY.has(R)) { // crow's foot: the "one" side goes on top
      if (MANY.has(L)) [top, bot] = [e.to, e.from];
      if (e.dir === 'up') [top, bot] = [bot, top];
      return [top, bot];
    }
    if (PARENTISH.has(R) && !PARENTISH.has(L)) { top = e.to; bot = e.from; }
    else if (PARENTISH.has(L) && !PARENTISH.has(R)) { top = e.from; bot = e.to; }
    else if (L === 'arrow' && R !== 'arrow') { top = e.to; bot = e.from; }
    if (e.dir === 'up') [top, bot] = [bot, top];
    return [top, bot];
  }

  function topCluster(model, n) {
    let g = n.group;
    if (g == null) return 'n:' + n.id;
    for (;;) {
      const gg = model.groupById.get(g);
      if (!gg || gg.parent == null) return 'g:' + g;
      g = gg.parent;
    }
  }

  function layered(model, ids, sizes, lr, edges = model.edges) {
    const set = new Set(ids);
    const adj = new Map(ids.map((id) => [id, []]));
    const undirected = new Map(ids.map((id) => [id, new Set()]));
    for (const e of edges) {
      if (!set.has(e.from) || !set.has(e.to) || e.from === e.to) continue;
      undirected.get(e.from).add(e.to);
      undirected.get(e.to).add(e.from);
      if (e.dir === 'left' || e.dir === 'right' || e.noteLink) continue;
      const [a, b] = orient(e);
      adj.get(a).push(b);
    }
    // break cycles
    const state = new Map();
    const dag = [];
    const visit = (v) => {
      state.set(v, 1);
      for (const w of adj.get(v)) {
        if (state.get(w) === 1) continue;
        dag.push([v, w]);
        if (!state.get(w)) visit(w);
      }
      state.set(v, 2);
    };
    for (const id of ids) if (!state.get(id)) visit(id);

    const succ = new Map(ids.map((id) => [id, []]));
    const pred = new Map(ids.map((id) => [id, []]));
    for (const [a, b] of dag) { succ.get(a).push(b); pred.get(b).push(a); }

    // longest-path ranking
    const rank = new Map();
    const indeg = new Map(ids.map((id) => [id, pred.get(id).length]));
    const queue = ids.filter((id) => indeg.get(id) === 0);
    queue.forEach((id) => rank.set(id, 0));
    while (queue.length) {
      const v = queue.shift();
      for (const w of succ.get(v)) {
        rank.set(w, Math.max(rank.get(w) || 0, rank.get(v) + 1));
        indeg.set(w, indeg.get(w) - 1);
        if (indeg.get(w) === 0) queue.push(w);
      }
    }
    // pull sources down next to their children
    for (const id of ids) {
      if (pred.get(id).length === 0 && succ.get(id).length) {
        rank.set(id, Math.min(...succ.get(id).map((w) => rank.get(w))) - 1);
      }
    }
    // horizontal-hint edges: same rank
    for (const e of edges) {
      if ((e.dir === 'left' || e.dir === 'right') && set.has(e.from) && set.has(e.to) && pred.get(e.to).length === 0) rank.set(e.to, rank.get(e.from));
    }

    // long edges: a dummy node in every row they cross, so ordering reserves a lane for them
    // (sizes/ids are extended locally; dummies never leave this function except as chain points)
    sizes = new Map(sizes);
    ids = ids.slice();
    const chains = new Map();
    const dummyOwner = new Map();
    let dk = 0;
    for (const [a, b] of dag) {
      const ra = rank.get(a), rb = rank.get(b);
      if (rb - ra < 2) continue;
      undirected.get(a).delete(b); undirected.get(b).delete(a);
      let prev = a;
      const chain = [];
      for (let r = ra + 1; r < rb; r++) {
        const id = `\u0000d${dk++}`;
        rank.set(id, r);
        undirected.set(id, new Set([prev]));
        undirected.get(prev).add(id);
        sizes.set(id, { w: 18, h: 18 });
        ids.push(id);
        dummyOwner.set(id, a);
        chain.push(id);
        prev = id;
      }
      undirected.get(prev).add(b); undirected.get(b).add(prev);
      chains.set(a + '>' + b, chain);
    }

    const minR = Math.min(0, ...rank.values());
    const layers = [];
    for (const id of ids) {
      const r = rank.get(id) - minR;
      (layers[r] = layers[r] || []).push(id);
    }
    const L = layers.filter(Boolean);
    const order = new Map();
    const norm = () => L.forEach((layer) => layer.forEach((id, i) => order.set(id, (i + 0.5) / layer.length)));
    norm();
    const rk = new Map();
    L.forEach((layer, r) => layer.forEach((id) => rk.set(id, r)));

    for (let sweep = 0; sweep < 8; sweep++) {
      const down = sweep % 2 === 0;
      const seq = down ? L.map((_, i) => i) : L.map((_, i) => L.length - 1 - i);
      for (const r of seq) {
        const layer = L[r];
        const key = new Map();
        for (const id of layer) {
          const nb = [...undirected.get(id)].filter((w) => (down ? rk.get(w) < r : rk.get(w) > r));
          key.set(id, nb.length ? nb.reduce((s, w) => s + order.get(w), 0) / nb.length : order.get(id));
        }
        layer.sort((a, b) => key.get(a) - key.get(b));
        layer.forEach((id, i) => order.set(id, (i + 0.5) / layer.length));
      }
    }
    // keep packages together within each layer
    const cl = new Map(ids.map((id) => [id, topCluster(model, model.byId.get(dummyOwner.get(id) || id))]));
    const clAvg = new Map();
    for (const id of ids) { const c = cl.get(id); const a = clAvg.get(c) || [0, 0]; a[0] += order.get(id); a[1]++; clAvg.set(c, a); }
    for (const layer of L) {
      layer.sort((a, b) => {
        const ca = clAvg.get(cl.get(a)), cb = clAvg.get(cl.get(b));
        const d = ca[0] / ca[1] - cb[0] / cb[1];
        return Math.abs(d) > 1e-9 ? d : order.get(a) - order.get(b);
      });
    }

    // coordinates
    const along = lr ? 'h' : 'w';   // size along a layer
    const across = lr ? 'w' : 'h';  // size across layers
    const GAP = 48, CLGAP = 90, LAYERGAP = lr ? 110 : 80;
    const pos = new Map();
    let c = 0;
    for (const layer of L) {
      const thick = Math.max(...layer.map((id) => sizes.get(id)[across]));
      let x = 0;
      layer.forEach((id, i) => {
        const s = sizes.get(id)[along];
        if (i > 0) {
          const prev = layer[i - 1];
          x += sizes.get(prev)[along] / 2 + (cl.get(prev) === cl.get(id) ? GAP : CLGAP) + s / 2;
        }
        pos.set(id, { a: x, c: c + thick / 2 });
      });
      const mid = x / 2;
      layer.forEach((id) => (pos.get(id).a -= mid));
      c += thick + LAYERGAP;
    }
    // straighten: pull toward neighbours, keep order & spacing
    for (let it = 0; it < 12; it++) {
      for (const layer of L) {
        const want = layer.map((id) => {
          const nb = [...undirected.get(id)].filter((w) => rk.get(w) !== rk.get(id));
          return nb.length ? nb.reduce((s, w) => s + pos.get(w).a, 0) / nb.length : pos.get(id).a;
        });
        const cur = layer.map((id, i) => (pos.get(id).a + want[i]) / 2);
        const sep = (i) => sizes.get(layer[i - 1])[along] / 2 + (cl.get(layer[i - 1]) === cl.get(layer[i]) ? GAP : CLGAP) + sizes.get(layer[i])[along] / 2;
        const f = cur.slice();
        for (let i = 1; i < f.length; i++) f[i] = Math.max(f[i], f[i - 1] + sep(i));
        const b = cur.slice();
        for (let i = b.length - 2; i >= 0; i--) b[i] = Math.min(b[i], b[i + 1] - sep(i + 1));
        layer.forEach((id, i) => (pos.get(id).a = (f[i] + b[i]) / 2));
        // re-enforce spacing after averaging
        for (let i = 1; i < layer.length; i++) {
          const need = pos.get(layer[i - 1]).a + sep(i);
          if (pos.get(layer[i]).a < need) pos.get(layer[i]).a = need;
        }
      }
    }
    const out = new Map();
    const xy = (p) => (lr ? { x: p.c, y: p.a } : { x: p.a, y: p.c });
    for (const [id, p] of pos) if (!dummyOwner.has(id)) out.set(id, xy(p));
    // the lane each long edge got: "from>to" -> points, top to bottom
    out.chains = new Map([...chains].map(([k, ch]) => [k, ch.map((id) => xy(pos.get(id)))]));
    return out;
  }

  // push overlapping packages (and loose nodes) apart along the layer axis
  function separateClusters(model, sizes, pos, lr) {
    const members = new Map();
    for (const n of model.nodes) {
      if (!pos.has(n.id)) continue;
      const c = topCluster(model, n);
      if (!members.has(c)) members.set(c, []);
      members.get(c).push(n.id);
    }
    const keys = [...members.keys()];
    const box = (c) => {
      const pad = c.startsWith('g:') ? 50 : 12;
      const b = bboxOf(new Map(members.get(c).map((id) => [id, pos.get(id)])), sizes);
      return { x0: b.x0 - pad, y0: b.y0 - pad, x1: b.x1 + pad, y1: b.y1 + pad };
    };
    for (let it = 0; it < 40; it++) {
      let moved = false;
      for (let i = 0; i < keys.length; i++) {
        for (let j = i + 1; j < keys.length; j++) {
          const a = keys[i], b = keys[j];
          if (!a.startsWith('g:') && !b.startsWith('g:')) continue;
          const A = box(a), B = box(b);
          const ox = Math.min(A.x1, B.x1) - Math.max(A.x0, B.x0);
          const oy = Math.min(A.y1, B.y1) - Math.max(A.y0, B.y0);
          if (ox <= 0 || oy <= 0) continue;
          const ca = lr ? (A.y0 + A.y1) : (A.x0 + A.x1), cb = lr ? (B.y0 + B.y1) : (B.x0 + B.x1);
          const mover = cb >= ca ? b : a;
          const d = (lr ? oy : ox) / 2 + 1;
          const sign = mover === b ? 1 : -1;
          const other = mover === b ? a : b;
          for (const id of members.get(mover)) { const p = pos.get(id); if (lr) p.y += sign * d; else p.x += sign * d; }
          for (const id of members.get(other)) { const p = pos.get(id); if (lr) p.y -= sign * d; else p.x -= sign * d; }
          moved = true;
        }
      }
      if (!moved) break;
    }
  }

  function bboxOf(pos, sizes) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [id, p] of pos) {
      const s = sizes.get(id);
      if (!s) continue;
      x0 = Math.min(x0, p.x - s.w / 2); x1 = Math.max(x1, p.x + s.w / 2);
      y0 = Math.min(y0, p.y - s.h / 2); y1 = Math.max(y1, p.y + s.h / 2);
    }
    return isFinite(x0) ? { x0, y0, x1, y1 } : { x0: 0, y0: 0, x1: 0, y1: 0 };
  }

  function overlaps(pos, sizes, id, p, pad = 24) {
    const s = sizes.get(id);
    for (const [o, q] of pos) {
      if (o === id) continue;
      const t = sizes.get(o);
      if (Math.abs(p.x - q.x) < (s.w + t.w) / 2 + pad && Math.abs(p.y - q.y) < (s.h + t.h) / 2 + pad) return true;
    }
    return false;
  }

  function findFree(pos, sizes, id, start, step) {
    let p = { x: start.x, y: start.y };
    for (let k = 0; k < 200 && overlaps(pos, sizes, id, p); k++) {
      p = { x: start.x + step.x * (k + 1), y: start.y + step.y * (k + 1) };
    }
    return p;
  }

  // fills `pos` (Map id -> {x,y} centers) for nodes that don't have one
  /* ---------- Chen ER layout ----------
   * 1. "core" nodes (entities, relationships, specialisation circles) get a deterministic force
   *    layout; each one's radius includes room for its attribute cloud.
   * 2. attributes fan out around their owner into the widest free angular gap (away from the lines
   *    to its relationships); composite attributes fan their parts further out the same way. */
  const radiusOf = (s) => Math.hypot(s.w, s.h) / 2;

  function chenAttrs(model) {
    const kids = new Map();
    for (const n of model.nodes) if (n.kind === 'chen-attr' && n.owner) {
      if (!kids.has(n.owner)) kids.set(n.owner, []);
      kids.get(n.owner).push(n.id);
    }
    return kids;
  }
  // how far an attribute cloud reaches from its owner's centre (owner radius excluded)
  function cloudReach(id, kids, sizes) {
    const list = kids.get(id) || [];
    if (!list.length) return 0;
    let far = 0;
    for (const a of list) far = Math.max(far, sizes.get(a).w + cloudReach(a, kids, sizes) * 0.8);
    return 46 + far;
  }

  function chenCore(model, sizes, pos, kids) {
    const core = model.nodes.filter((n) => n.kind !== 'chen-attr' && n.kind !== 'note' && !pos.has(n.id));
    if (!core.length) return;
    const ids = core.map((n) => n.id);
    const set = new Set(ids);
    const R = new Map(ids.map((id) => [id, radiusOf(sizes.get(id)) + cloudReach(id, kids, sizes)]));
    const links = model.edges.filter((e) => !e.attrLink && !e.noteLink && e.from !== e.to && (set.has(e.from) || pos.has(e.from)) && (set.has(e.to) || pos.has(e.to)));
    // start: breadth-first rings from the best-connected node (deterministic)
    const deg = new Map(ids.map((id) => [id, 0]));
    for (const e of links) { if (deg.has(e.from)) deg.set(e.from, deg.get(e.from) + 1); if (deg.has(e.to)) deg.set(e.to, deg.get(e.to) + 1); }
    const order = [];
    const seen = new Set();
    const nb = (id) => links.filter((e) => e.from === id || e.to === id).map((e) => (e.from === id ? e.to : e.from));
    for (const start of ids.slice().sort((a, b) => deg.get(b) - deg.get(a))) {
      if (seen.has(start)) continue;
      const q = [start]; seen.add(start);
      while (q.length) { const v = q.shift(); order.push(v); for (const w of nb(v)) if (set.has(w) && !seen.has(w)) { seen.add(w); q.push(w); } }
    }
    const P = new Map();
    order.forEach((id, i) => {
      if (i === 0) { P.set(id, { x: 0, y: 0 }); return; }
      const anchor = nb(id).find((w) => P.has(w) || pos.has(w));
      const a = anchor ? (P.get(anchor) || pos.get(anchor)) : { x: 0, y: 0 };
      const ang = i * 2.399963; // golden angle: spreads siblings around
      const dist = (anchor ? R.get(anchor) || 80 : 260) + R.get(id) + 40;
      P.set(id, { x: a.x + Math.cos(ang) * dist, y: a.y + Math.sin(ang) * dist });
    });
    const get = (id) => P.get(id) || pos.get(id);
    const r0 = (id) => radiusOf(sizes.get(id));
    // springs pull to "short line" length; clouds only keep core nodes apart (they fan to the free side)
    const springLen = (a, b) => r0(a) + r0(b) + 95;
    const minGap = (a, b) => ((R.get(a) || r0(a) + cloudReach(a, kids, sizes)) + (R.get(b) || r0(b) + cloudReach(b, kids, sizes))) * 0.72;
    const pinnedCore = [...pos.keys()].filter((pid) => { const n = model.byId.get(pid); return n && n.kind !== 'chen-attr' && n.kind !== 'note'; });
    for (let it = 0, temp = 80; it < 600; it++, temp = Math.max(0.5, temp * 0.992)) {
      const F = new Map(ids.map((id) => [id, { x: 0, y: 0 }]));
      const push = (id, x, y) => { const f = F.get(id); if (f) { f.x += x; f.y += y; } };
      const others = ids.concat(pinnedCore);
      for (let i = 0; i < ids.length; i++) {
        for (let j = 0; j < others.length; j++) {
          const a = ids[i], b = others[j];
          if (a === b || (j < ids.length && j <= i)) continue;
          const pa = P.get(a), pb = get(b);
          let dx = pb.x - pa.x, dy = pb.y - pa.y;
          let d = Math.hypot(dx, dy);
          if (d < 0.01) { dx = 1; dy = 0.7; d = 1.2; }
          let f = d < 520 ? 1400 / d : 0;                // mild short-range repulsion
          const g = minGap(a, b);
          if (d < g) f += (g - d) * 0.8;                 // strong separation of overlapping clouds
          push(a, -(dx / d) * f, -(dy / d) * f);
          if (j < ids.length) push(b, (dx / d) * f, (dy / d) * f);
        }
      }
      for (const e of links) {
        const a = get(e.from), b = get(e.to);
        const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1;
        const f = (d - springLen(e.from, e.to)) * 0.18;
        push(e.from, (dx / d) * f, (dy / d) * f);
        push(e.to, -(dx / d) * f, -(dy / d) * f);
        // specialisation reads top-down: parent above circle above subclasses
        const toSpec = model.byId.get(e.to).kind === 'chen-spec';
        if (e.subset || toSpec) {
          const upper = toSpec ? e.from : e.superset;
          const lower = upper === e.from ? e.to : e.from;
          const pu = get(upper), pl = get(lower);
          const want = r0(upper) + r0(lower) + 50;
          const gap = pl.y - pu.y - want;
          if (gap < 0) { push(lower, 0, -gap * 0.3); push(upper, 0, gap * 0.3); }
          push(lower, (pu.x - pl.x) * 0.01, 0);
        }
      }
      // keep elements off lines they don't belong to (a line through a diamond reads as a connection)
      if (it > 150) {
        for (const id of ids) {
          const p = P.get(id), clear = r0(id) + 18;
          for (const e of links) {
            if (e.from === id || e.to === id) continue;
            const a = get(e.from), b = get(e.to);
            const vx = b.x - a.x, vy = b.y - a.y, L2 = vx * vx + vy * vy || 1;
            const t = Math.max(0.05, Math.min(0.95, ((p.x - a.x) * vx + (p.y - a.y) * vy) / L2));
            const cx = a.x + vx * t, cy = a.y + vy * t;
            let dx = p.x - cx, dy = p.y - cy;
            const d = Math.hypot(dx, dy);
            if (d >= clear) continue;
            if (d < 0.01) { dx = -vy; dy = vx; }
            const n = Math.hypot(dx, dy) || 1, f = (clear - d) * 0.5;
            push(id, (dx / n) * f, (dy / n) * f);
            push(e.from, -(dx / n) * f * 0.25, -(dy / n) * f * 0.25);
            push(e.to, -(dx / n) * f * 0.25, -(dy / n) * f * 0.25);
          }
        }
      }
      for (const id of ids) {
        const f = F.get(id), p = P.get(id);
        const L = Math.hypot(f.x, f.y);
        const k = L > temp ? temp / L : 1;
        p.x += f.x * k; p.y += f.y * k;
      }
    }
    if (model.opts.lr) for (const p of P.values()) { const t = p.x; p.x = p.y; p.y = t; }
    for (const [id, p] of P) pos.set(id, p);
  }

  function angleGapDirection(angles, fallback) {
    if (!angles.length) return { start: fallback - Math.PI, span: 2 * Math.PI };
    const a = angles.map((x) => (x + 2 * Math.PI) % (2 * Math.PI)).sort((p, q) => p - q);
    let best = { start: 0, span: -1 };
    for (let i = 0; i < a.length; i++) {
      const from = a[i], to = i + 1 < a.length ? a[i + 1] : a[0] + 2 * Math.PI;
      if (to - from > best.span) best = { start: from, span: to - from };
    }
    return best;
  }

  function chenAttributes(model, sizes, pos, kids) {
    const placeAround = (ownerId) => {
      const list = (kids.get(ownerId) || []).filter((a) => !pos.has(a));
      if (!list.length) { for (const a of kids.get(ownerId) || []) placeAround(a); return; }
      const o = pos.get(ownerId);
      const os = sizes.get(ownerId);
      // directions already taken: lines to non-attribute neighbours, the owner's own owner, placed attributes
      const taken = [];
      for (const e of model.edges) {
        if (e.from !== ownerId && e.to !== ownerId) continue;
        const other = e.from === ownerId ? e.to : e.from;
        const n = model.byId.get(other);
        if (!n || !pos.has(other)) continue;
        if (e.attrLink && n.owner === ownerId) continue; // our own attributes: placed below
        const q = pos.get(other);
        taken.push(Math.atan2(q.y - o.y, q.x - o.x));
      }
      for (const a of kids.get(ownerId) || []) if (pos.has(a)) { const q = pos.get(a); taken.push(Math.atan2(q.y - o.y, q.x - o.x)); }
      // anything else close by (other attributes, a neighbouring relationship): don't aim at it
      const mine = new Set();
      const collect = (id) => { mine.add(id); for (const k of kids.get(id) || []) collect(k); };
      collect(ownerId);
      const near = radiusOf(os) + 150;
      for (const [other, q] of pos) {
        if (mine.has(other) || other === model.byId.get(ownerId).owner) continue;
        const d = Math.hypot(q.x - o.x, q.y - o.y);
        if (d > 1 && d < near + radiusOf(sizes.get(other))) taken.push(Math.atan2(q.y - o.y, q.x - o.x));
      }
      const gap = angleGapDirection(taken, -Math.PI / 2);
      const margin = taken.length ? Math.min(0.5, gap.span * 0.12) : 0;
      const span = gap.span - 2 * margin;
      const n = list.length;
      const step = taken.length ? span / (n + 1) : (2 * Math.PI) / n;
      const maxW = Math.max(...list.map((a) => sizes.get(a).w));
      const maxH = Math.max(...list.map((a) => sizes.get(a).h));
      // radius so neighbouring ellipses don't touch (chord between neighbours >= their size)
      const need = Math.max(maxW, maxH * 2.2) + 12;
      const base = radiusOf(os) + maxH + 30;
      const oneRing = n > 1 ? need / (2 * Math.sin(Math.min(Math.PI / 2, step / 2))) : 0;
      // crowded: stagger on two rings (neighbours alternate inner/outer, so same-ring ones are 2 steps apart)
      const twoRings = n >= 3 && oneRing > base * 1.35;
      const r = twoRings ? Math.max(base, need / (2 * Math.sin(Math.min(Math.PI / 2, step)))) : Math.max(base, oneRing);
      const ring2 = twoRings ? maxH + 16 : 0;
      list.forEach((a, i) => {
        const ang = taken.length ? gap.start + margin + step * (i + 1) : -Math.PI / 2 + step * i;
        const s = sizes.get(a);
        // ellipses are wide: push sideways ones a bit further
        const rr = r + (i % 2 ? ring2 : 0) + Math.abs(Math.cos(ang)) * (s.w / 2 - s.h / 2);
        pos.set(a, { x: o.x + Math.cos(ang) * rr, y: o.y + Math.sin(ang) * rr });
      });
      for (const a of kids.get(ownerId) || []) placeAround(a);
    };
    const fresh = model.nodes.filter((n) => n.kind === 'chen-attr' && !pos.has(n.id)).map((n) => n.id);
    for (const n of model.nodes) if (n.kind !== 'chen-attr' && pos.has(n.id)) placeAround(n.id);
    resolveAttrOverlaps(model, sizes, pos, kids, new Set(fresh));
  }

  // push newly placed attributes that collide with anything outward from their owner,
  // taking their own sub-attributes along (pinned things never move)
  function resolveAttrOverlaps(model, sizes, pos, kids, movable) {
    const subtree = (id) => [id, ...(kids.get(id) || []).flatMap(subtree)];
    const foreignLines = model.edges.filter((e) => !e.attrLink && !e.noteLink && pos.has(e.from) && pos.has(e.to));
    const hits = (id) => {
      const p = pos.get(id), s = sizes.get(id);
      const mine = new Set(subtree(id));
      for (const [o, q] of pos) {
        if (mine.has(o)) continue;
        const t = sizes.get(o);
        if (t && Math.abs(p.x - q.x) < (s.w + t.w) / 2 + 6 && Math.abs(p.y - q.y) < (s.h + t.h) / 2 + 6) return true;
      }
      // a relationship line running through the attribute reads as if it belonged to it
      for (const e of foreignLines) {
        const a = pos.get(e.from), b = pos.get(e.to);
        for (let t = 0.04; t <= 0.96; t += 0.04) {
          const x = a.x + (b.x - a.x) * t, y = a.y + (b.y - a.y) * t;
          if (Math.abs(x - p.x) < s.w / 2 + 3 && Math.abs(y - p.y) < s.h / 2 + 3) return true;
        }
      }
      return false;
    };
    // does the line owner->attr pass through some other element?
    const ownLineBlocked = (id, p) => {
      const own = pos.get(model.byId.get(id).owner);
      const mine = new Set(subtree(id));
      for (const [o, q] of pos) {
        if (mine.has(o) || o === model.byId.get(id).owner) continue;
        const t = sizes.get(o);
        if (!t) continue;
        for (let k = 0.08; k <= 0.92; k += 0.06) {
          const x = own.x + (p.x - own.x) * k, y = own.y + (p.y - own.y) * k;
          if (Math.abs(x - q.x) < t.w / 2 && Math.abs(y - q.y) < t.h / 2) return true;
        }
      }
      return false;
    };
    const bad = (id) => hits(id) || ownLineBlocked(id, pos.get(id));
    const order = model.nodes.filter((n) => movable.has(n.id)).map((n) => n.id);
    for (let round = 0; round < 3; round++) {
      let changed = false;
      for (const id of order) {
        if (!bad(id)) continue;
        const own = pos.get(model.byId.get(id).owner);
        const p0 = pos.get(id);
        const r0 = Math.hypot(p0.x - own.x, p0.y - own.y), a0 = Math.atan2(p0.y - own.y, p0.x - own.x);
        // nearest free spot: rotate around the owner first, then a little further out
        let found = null;
        for (const dr of [0, 24, 48, 80]) {
          for (let k = 1; k <= 24 && !found; k++) {
            for (const sign of [1, -1]) {
              const a = a0 + sign * k * 0.12, r = r0 + dr;
              const cand = { x: own.x + Math.cos(a) * r, y: own.y + Math.sin(a) * r };
              const dx = cand.x - p0.x, dy = cand.y - p0.y;
              const sub = subtree(id).filter((m) => movable.has(m));
              const saved = sub.map((m) => [m, pos.get(m)]);
              for (const m of sub) { const q = pos.get(m); pos.set(m, { x: q.x + dx, y: q.y + dy }); }
              if (!bad(id)) { found = cand; break; }
              for (const [m, q] of saved) pos.set(m, q);
            }
          }
          if (found) break;
        }
        if (found) changed = true;
      }
      if (!changed) break;
    }
  }

  /* Textbook ER layout: entities in layered rows ("1" side above "N" side), each binary
   * relationship diamond exactly halfway between its two entities, specialisation circles between
   * parent and subclasses. Non-binary relationships are laid out like entities. */
  const ONE = /^(1|\(\s*[01]\s*,\s*1\s*\))$/;
  function chenStructured(model, sizes, pos, kids) {
    const kind = (id) => (model.byId.get(id) || {}).kind;
    const free = (id) => !pos.has(id);
    const rels = model.nodes.filter((n) => n.kind === 'chen-rel');
    const links = model.edges.filter((e) => !e.attrLink && !e.noteLink && e.from !== e.to);
    const linksOf = (id) => links.filter((e) => e.from === id || e.to === id);
    const other = (e, id) => (e.from === id ? e.to : e.from);
    const binary = new Map();  // relationship id -> [entityA, entityB]
    const graph = [];          // synthetic edges between "row" nodes, from = upper, to = lower
    for (const r of rels) {
      const ls = linksOf(r.id).filter((e) => kind(other(e, r.id)) !== 'chen-rel');
      const ents = [...new Set(ls.map((e) => other(e, r.id)))];
      if (ents.length === 2 && ls.length >= 2) {
        binary.set(r.id, ents);
        const card = (ent) => { const e = ls.find((x) => other(x, r.id) === ent); return (e && e.label) || ''; };
        let [a, b] = ents;
        if (!ONE.test(card(a)) && ONE.test(card(b))) [a, b] = [b, a];   // "1" side on top
        graph.push({ from: a, to: b });
      }
    }
    for (const e of links) {
      if (binary.has(e.from) || binary.has(e.to)) continue;
      const fk = kind(e.from), tk = kind(e.to);
      if (tk === 'chen-spec') continue;                                   // parent -> circle: handled below
      if (fk === 'chen-spec') {                                           // circle -> subclass: parent above
        const parent = links.find((x) => x.to === e.from && kind(x.from) !== 'chen-spec');
        if (parent) graph.push({ from: parent.from, to: e.to });
        continue;
      }
      if (e.subset) { graph.push({ from: e.superset, to: e.superset === e.to ? e.from : e.to }); continue; }
      graph.push({ from: e.from, to: e.to });                             // e.g. a non-binary relationship's lines
    }
    // nodes laid out in rows: entities + relationships that aren't binary (spec circles come later)
    let lanes = null;
    const rowNodes = model.nodes.filter((n) => (n.kind === 'chen-entity' || (n.kind === 'chen-rel' && !binary.has(n.id))) && free(n.id)).map((n) => n.id);
    if (rowNodes.length) {
      // inflate sizes so rows/columns leave room for attribute clouds and the diamonds in between
      const relW = Math.max(0, ...[...binary.keys()].map((r) => sizes.get(r).w));
      const relH = Math.max(0, ...[...binary.keys()].map((r) => sizes.get(r).h));
      const big = new Map();
      for (const id of rowNodes) {
        const s = sizes.get(id), reach = cloudReach(id, kids, sizes);
        big.set(id, { w: s.w + reach * 1.6 + 30, h: s.h + reach * 0.9 + relH + 40 });
      }
      const lay = layered(model, rowNodes, big, model.opts.lr, graph.filter((e) => big.has(e.from) && big.has(e.to)));
      for (const [id, p] of lay) pos.set(id, p);
      void relW;
      lanes = lay.chains;
    }
    for (const [r, [a, b]] of binary) {
      if (!free(r) || !pos.has(a) || !pos.has(b)) continue;
      const pa = pos.get(a), pb = pos.get(b);
      const lane = lanes && (lanes.get(a + '>' + b) || (lanes.get(b + '>' + a) || []).slice().reverse());
      if (lane && lane.length) pos.set(r, { ...lane[(lane.length - 1) >> 1] });
      else pos.set(r, { x: (pa.x + pb.x) / 2, y: (pa.y + pb.y) / 2 });
    }
    for (const n of model.nodes.filter((x) => x.kind === 'chen-spec' && free(x.id))) {
      const up = links.find((e) => e.to === n.id);
      const downs = links.filter((e) => e.from === n.id).map((e) => pos.get(e.to)).filter(Boolean);
      const pp = up && pos.get(up.from);
      if (!pp) continue;
      const cx = downs.length ? downs.reduce((s2, q) => s2 + q.x, 0) / downs.length : pp.x;
      const cy = downs.length ? Math.min(...downs.map((q) => q.y)) : pp.y + 160;
      pos.set(n.id, { x: (pp.x + cx) / 2, y: (pp.y + cy) / 2 });
    }
    // relationships with a single entity (recursive) or none: beside their entity
    for (const r of rels) {
      if (!free(r.id)) continue;
      const e = linksOf(r.id).map((x) => other(x, r.id)).find((x) => pos.has(x));
      const q = e ? pos.get(e) : { x: 0, y: 0 };
      pos.set(r.id, findFree(pos, sizes, r.id, { x: q.x + radiusOf(sizes.get(e || r.id)) + 120, y: q.y }, { x: 0, y: 40 }));
    }
    return binary;
  }

  /* Polish the structured layout: nudge elements off lines they don't belong to and apart where they
   * crowd, while a weak anchor keeps them near their rows. Binary relationship diamonds stay on the
   * midpoint of their two entities, plus a sideways offset that only grows when needed. */
  function chenPolish(model, sizes, pos, kids, movable, binary) {
    const kind = (id) => (model.byId.get(id) || {}).kind;
    const links = model.edges.filter((e) => !e.attrLink && !e.noteLink && e.from !== e.to && pos.has(e.from) && pos.has(e.to));
    const core = model.nodes.filter((n) => n.kind !== 'chen-attr' && n.kind !== 'note' && pos.has(n.id)).map((n) => n.id);
    const bodies = core.filter((id) => movable.has(id) && !binary.has(id) && kind(id) !== 'chen-spec');
    const anchor = new Map(bodies.map((id) => [id, { ...pos.get(id) }]));
    const linkedPair = new Set(links.map((e) => e.from + '\u0000' + e.to));
    for (const [r, [x, y]] of binary) { linkedPair.add(x + '\u0000' + y); }
    const off = new Map([...binary.keys()].filter((r) => movable.has(r)).map((r) => [r, { x: 0, y: 0 }]));
    // where each diamond sits relative to its two entities: fraction t along the line + sideways distance
    const rel = new Map();
    for (const r of off.keys()) {
      const [a, b] = binary.get(r), pa = pos.get(a), pb = pos.get(b), p = pos.get(r);
      const vx = pb.x - pa.x, vy = pb.y - pa.y, L2 = vx * vx + vy * vy || 1, L = Math.sqrt(L2);
      const t = ((p.x - pa.x) * vx + (p.y - pa.y) * vy) / L2;
      const side = ((p.x - pa.x) * -vy + (p.y - pa.y) * vx) / L;
      rel.set(r, { t: Math.max(0.15, Math.min(0.85, t)), side });
    }
    const r0 = (id) => radiusOf(sizes.get(id));
    const gapOf = (id) => r0(id) + (kind(id) === 'chen-spec' ? 0 : cloudReach(id, kids, sizes) * 0.55);
    const derive = () => {
      for (const [r, o] of off) {
        const [a, b] = binary.get(r), pa = pos.get(a), pb = pos.get(b), q = rel.get(r);
        const vx = pb.x - pa.x, vy = pb.y - pa.y, L = Math.hypot(vx, vy) || 1;
        pos.set(r, { x: pa.x + vx * q.t - (vy / L) * q.side + o.x, y: pa.y + vy * q.t + (vx / L) * q.side + o.y });
      }
      for (const n of model.nodes) {
        if (n.kind !== 'chen-spec' || !movable.has(n.id)) continue;
        const up = links.find((e) => e.to === n.id), downs = links.filter((e) => e.from === n.id).map((e) => pos.get(e.to));
        if (!up || !downs.length) continue;
        const pp = pos.get(up.from);
        const cx = downs.reduce((t, q) => t + q.x, 0) / downs.length, cy = Math.min(...downs.map((q) => q.y));
        pos.set(n.id, { x: (pp.x + cx) / 2, y: (pp.y + cy) / 2 });
      }
    };
    derive();
    for (let it = 0, temp = 18; it < 260; it++, temp = Math.max(0.4, temp * 0.985)) {
      const F = new Map([...bodies, ...off.keys()].map((id) => [id, { x: 0, y: 0 }]));
      const push = (id, x, y) => { const f = F.get(id); if (f) { f.x += x; f.y += y; } };
      // crowding (directly linked elements are meant to be close: only keep their boxes apart)
      for (let i = 0; i < core.length; i++) {
        for (let j = i + 1; j < core.length; j++) {
          const a = core[i], b = core[j], pa = pos.get(a), pb = pos.get(b);
          const linked = linkedPair.has(a + '\u0000' + b) || linkedPair.has(b + '\u0000' + a);
          let dx = pb.x - pa.x, dy = pb.y - pa.y, d = Math.hypot(dx, dy);
          if (d < 0.01) { dx = 1; dy = 0.3; d = 1.05; }
          const want = linked ? r0(a) + r0(b) + 12 : gapOf(a) + gapOf(b) + 16;
          if (d >= want) continue;
          const f = (want - d) * 0.35;
          push(a, -(dx / d) * f, -(dy / d) * f); push(b, (dx / d) * f, (dy / d) * f);
        }
      }
      // keep off foreign lines
      for (const id of core) {
        const p = pos.get(id), clear = r0(id) + 14;
        for (const e of links) {
          if (e.from === id || e.to === id) continue;
          const a = pos.get(e.from), b = pos.get(e.to);
          const vx = b.x - a.x, vy = b.y - a.y, L2 = vx * vx + vy * vy || 1;
          const t = Math.max(0.03, Math.min(0.97, ((p.x - a.x) * vx + (p.y - a.y) * vy) / L2));
          let dx = p.x - (a.x + vx * t), dy = p.y - (a.y + vy * t);
          const d = Math.hypot(dx, dy);
          if (d >= clear) continue;
          if (d < 0.01) { dx = -vy; dy = vx; }
          const n = Math.hypot(dx, dy) || 1, f = (clear - d) * 0.45;
          push(id, (dx / n) * f, (dy / n) * f);
          push(e.from, -(dx / n) * f * 0.3, -(dy / n) * f * 0.3);
          push(e.to, -(dx / n) * f * 0.3, -(dy / n) * f * 0.3);
        }
      }
      // anchors keep the rows; diamonds' offsets relax back toward the midpoint
      for (const id of bodies) { const p = pos.get(id), a = anchor.get(id); push(id, (a.x - p.x) * 0.04, (a.y - p.y) * 0.04); }
      for (const [r, o] of off) push(r, -o.x * 0.08, -o.y * 0.08);
      for (const [id, f] of F) {
        const L = Math.hypot(f.x, f.y), k = L > temp ? temp / L : 1;
        if (off.has(id)) { const o = off.get(id); o.x += f.x * k; o.y += f.y * k; }
        else { const p = pos.get(id); pos.set(id, { x: p.x + f.x * k, y: p.y + f.y * k }); }
      }
      derive();
    }
    // last resort for diamonds that still sit on something: slide sideways off their midpoint
    const boxHit = (id) => {
      const p = pos.get(id), s = sizes.get(id);
      return core.some((o) => o !== id && Math.abs(pos.get(o).x - p.x) < (sizes.get(o).w + s.w) / 2 + 4 && Math.abs(pos.get(o).y - p.y) < (sizes.get(o).h + s.h) / 2 + 4);
    };
    for (const [r, o] of off) {
      if (!boxHit(r)) continue;
      const [a, b] = binary.get(r), pa = pos.get(a), pb = pos.get(b);
      const L = Math.hypot(pb.x - pa.x, pb.y - pa.y) || 1, nx = -(pb.y - pa.y) / L, ny = (pb.x - pa.x) / L;
      const base = { ...o };
      for (let k = 1; k <= 20 && boxHit(r); k++) {
        for (const sign of [1, -1]) {
          o.x = base.x + nx * sign * k * 12; o.y = base.y + ny * sign * k * 12;
          derive();
          if (!boxHit(r)) break;
        }
      }
    }
  }

  function chenPlace(model, sizes, pos) {
    const kids = chenAttrs(model);
    const before = new Set(pos.keys());
    const binary = chenStructured(model, sizes, pos, kids);
    const movable = new Set(model.nodes.map((n) => n.id).filter((id) => !before.has(id)));
    chenPolish(model, sizes, pos, kids, movable, binary);
    chenCore(model, sizes, pos, kids);
    chenAttributes(model, sizes, pos, kids);
    // anything left (e.g. attributes of unknown owners): put to the side
    for (const n of model.nodes) {
      if (pos.has(n.id)) continue;
      const bb = bboxOf(pos, sizes);
      pos.set(n.id, findFree(pos, sizes, n.id, { x: bb.x1 + 60, y: bb.y0 }, { x: 0, y: 40 }));
    }
  }

  function place(model, sizes, pos) {
    const missing = model.nodes.filter((n) => !pos.has(n.id));
    if (!missing.length) return;
    if (model.type === 'chen') { chenPlace(model, sizes, pos); return; }
    const lr = model.opts.lr;
    const notes = missing.filter((n) => n.kind === 'note');
    const core = missing.filter((n) => n.kind !== 'note');

    const degree = new Map();
    for (const e of model.edges) {
      if (e.noteLink || e.from === e.to) continue;
      degree.set(e.from, (degree.get(e.from) || 0) + 1);
      degree.set(e.to, (degree.get(e.to) || 0) + 1);
    }

    if (pos.size === 0) {
      const connected = core.filter((n) => degree.get(n.id));
      const lonely = core.filter((n) => !degree.get(n.id));
      const lay = layered(model, connected.map((n) => n.id), sizes, lr);
      for (const [id, p] of lay) pos.set(id, p);
      separateClusters(model, sizes, pos, lr);
      // isolated nodes: grid below (or right of) the layered part
      if (lonely.length) {
        const bb = bboxOf(pos, sizes);
        const width = Math.max(600, bb.x1 - bb.x0);
        let x = pos.size ? bb.x0 : 0, y = pos.size ? bb.y1 + 80 : 0, rowH = 0;
        for (const n of lonely) {
          const s = sizes.get(n.id);
          if (x > (pos.size ? bb.x0 : 0) && x + s.w > (pos.size ? bb.x0 : 0) + width) { x = pos.size ? bb.x0 : 0; y += rowH + 50; rowH = 0; }
          pos.set(n.id, { x: x + s.w / 2, y: y + s.h / 2 });
          x += s.w + 50; rowH = Math.max(rowH, s.h);
        }
      }
    } else {
      // incremental: put new nodes next to a placed neighbour, else to the right
      const neighbours = (id) => model.edges.filter((e) => !e.noteLink && (e.from === id || e.to === id)).map((e) => (e.from === id ? e.to : e.from));
      let pending = core.slice();
      for (let pass = 0; pass < 3 && pending.length; pass++) {
        const next = [];
        for (const n of pending) {
          const nb = neighbours(n.id).filter((o) => pos.has(o));
          if (!nb.length) { next.push(n); continue; }
          const q = pos.get(nb[0]);
          const so = sizes.get(nb[0]), s = sizes.get(n.id);
          const start = lr ? { x: q.x + so.w / 2 + 90 + s.w / 2, y: q.y } : { x: q.x, y: q.y + so.h / 2 + 80 + s.h / 2 };
          pos.set(n.id, findFree(pos, sizes, n.id, start, lr ? { x: 0, y: 40 } : { x: 40, y: 0 }));
        }
        pending = next;
      }
      if (pending.length) {
        const bb = bboxOf(pos, sizes);
        let y = bb.y0;
        for (const n of pending) {
          const s = sizes.get(n.id);
          pos.set(n.id, findFree(pos, sizes, n.id, { x: bb.x1 + 90 + s.w / 2, y: y + s.h / 2 }, { x: 0, y: 30 }));
        }
      }
    }

    for (const n of notes) {
      const s = sizes.get(n.id);
      const tid = n.attach || (model.edges.find((e) => e.from === n.id || e.to === n.id) || {});
      const target = typeof tid === 'string' ? tid : tid.from === n.id ? tid.to : tid.from;
      const tp = target && pos.get(target);
      if (tp) {
        const ts = sizes.get(target) || { w: 100, h: 60 };
        const side = n.side || 'right';
        const d = { left: [-1, 0], right: [1, 0], top: [0, -1], bottom: [0, 1] }[side];
        const start = { x: tp.x + d[0] * (ts.w / 2 + 40 + s.w / 2), y: tp.y + d[1] * (ts.h / 2 + 40 + s.h / 2) };
        pos.set(n.id, findFree(pos, sizes, n.id, start, d[0] ? { x: 0, y: 30 } : { x: 30, y: 0 }));
      } else {
        const bb = bboxOf(pos, sizes);
        pos.set(n.id, findFree(pos, sizes, n.id, { x: bb.x1 + 60 + s.w / 2, y: bb.y0 + s.h / 2 }, { x: 0, y: 30 }));
      }
    }
  }

  /* Reads the saved layout, tolerating renames and reordering.
   *
   * A ' @pos key that matches no element is an "orphan"; an element without a ' @pos is a
   * "newcomer". After a rename (Customer -> Client) there is one of each. The layout block is
   * written in declaration order, so we align the two sequences: each orphan sits after some
   * still-matching element ("anchor") in the block, each newcomer after some anchor in the code.
   * Orphans and newcomers that share the same preceding anchor, in equal numbers, are paired in
   * order. As a last resort a single leftover orphan pairs with a single leftover newcomer.
   * Bend points follow: ' @path keys are looked up under the new key, the legacy "#n" key, and
   * both again with renamed endpoints.
   */
  function resolveLayout(model) {
    const L = model.layout;
    const ids = new Set(model.nodes.map((n) => n.id));
    const pos = new Map();
    for (const n of model.nodes) if (L.pos[n.id]) pos.set(n.id, { x: L.pos[n.id].x, y: L.pos[n.id].y });
    const order = L.posOrder || Object.keys(L.pos);
    const orphans = order.filter((k) => !ids.has(k));
    const renamed = new Map(); // newId -> oldKey

    if (orphans.length) {
      const anchorBefore = (seq, isAnchor) => {
        const out = new Map();
        let last = '^';
        for (const k of seq) { if (isAnchor(k)) last = k; else out.set(k, last); }
        return out;
      };
      const oGap = anchorBefore(order, (k) => ids.has(k));
      const newcomers = model.nodes.filter((n) => !pos.has(n.id)).map((n) => n.id);
      const nGap = anchorBefore(model.nodes.map((n) => n.id), (k) => pos.has(k));
      const byGap = (keys, gaps) => {
        const m = new Map();
        for (const k of keys) { const g = gaps.get(k); if (!m.has(g)) m.set(g, []); m.get(g).push(k); }
        return m;
      };
      const og = byGap(orphans, oGap), ng = byGap(newcomers, nGap);
      for (const [g, os] of og) {
        const ns = ng.get(g);
        if (ns && ns.length === os.length) os.forEach((o, i) => renamed.set(ns[i], o));
      }
      const leftO = orphans.filter((o) => ![...renamed.values()].includes(o));
      const leftN = newcomers.filter((n) => !renamed.has(n));
      if (leftO.length === 1 && leftN.length === 1) renamed.set(leftN[0], leftO[0]);
      for (const [nid, old] of renamed) pos.set(nid, { x: L.pos[old].x, y: L.pos[old].y });
    }

    const oldName = (id) => renamed.get(id) || id;
    const paths = new Map();
    const usedPathKeys = new Set();
    for (const e of model.edges) {
      const of = oldName(e.from), ot = oldName(e.to);
      const swap = (k) => k.replace(`${e.from}->${e.to}`, `${of}->${ot}`);
      for (const k of [e.key, e.legacyKey, swap(e.key), swap(e.legacyKey)]) {
        if (k && L.path[k] && L.path[k].length) {
          paths.set(e.key, L.path[k].map((p) => [p[0], p[1]]));
          usedPathKeys.add(k);
          break;
        }
      }
    }
    const used = new Set(renamed.values());
    return {
      pos,
      paths,
      renamed: [...renamed].map(([to, from]) => ({ from, to })),
      orphans: orphans.filter((o) => !used.has(o)),
      stalePaths: Object.keys(L.path).filter((k) => !usedPathKeys.has(k)),
    };
  }

  /* Everything a renderer needs: measured sizes, final positions (saved, recovered or auto-placed),
   * bend points, plus what was recovered/lost for status reporting. */
  function layoutFor(model) {
    const sizes = U.measure(model);
    const r = resolveLayout(model);
    const pinned = r.pos.size;
    place(model, sizes, r.pos);
    // whole pixels, like the file stores them: what you see is exactly what a save + reload shows
    for (const [id, p] of r.pos) if (!Number.isInteger(p.x) || !Number.isInteger(p.y)) r.pos.set(id, { x: Math.round(p.x), y: Math.round(p.y) });
    return { sizes, pos: r.pos, paths: r.paths, renamed: r.renamed, orphans: r.orphans, stalePaths: r.stalePaths, pinned };
  }

  U.resolveLayout = resolveLayout;
  U.layoutFor = layoutFor;
  U.renderNativeSvg = (source, theme = 'light', expanded = null) => {
    const m = U.parseDiagram(source, expanded);
    const l = layoutFor(m);
    return U.exportSvg(m, l.sizes, l.pos, l.paths, theme);
  };
  U.place = place;
  U.bboxOf = bboxOf;
})(U);
