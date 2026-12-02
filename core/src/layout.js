/* Layered auto-layout used only for nodes that have no saved @pos. */
(function (U) {
  'use strict';

  const PARENTISH = new Set(['triangle', 'diamond', 'diamondFilled', 'square', 'circlePlus']);

  // which end of an edge should sit "above" the other
  function orient(e) {
    const L = e.leftHead, R = e.rightHead;
    let top = e.from, bot = e.to;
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

  function layered(model, ids, sizes, lr) {
    const set = new Set(ids);
    const adj = new Map(ids.map((id) => [id, []]));
    const undirected = new Map(ids.map((id) => [id, new Set()]));
    for (const e of model.edges) {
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
    for (const e of model.edges) {
      if ((e.dir === 'left' || e.dir === 'right') && set.has(e.from) && set.has(e.to) && pred.get(e.to).length === 0) rank.set(e.to, rank.get(e.from));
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
    const cl = new Map(ids.map((id) => [id, topCluster(model, model.byId.get(id))]));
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
    for (const [id, p] of pos) out.set(id, lr ? { x: p.c, y: p.a } : { x: p.a, y: p.c });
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
  function place(model, sizes, pos) {
    const missing = model.nodes.filter((n) => !pos.has(n.id));
    if (!missing.length) return;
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
