/* Interactive diagram canvas, shared by the web app and the VS Code webview.
 *
 *   const cv = U.createCanvas({ wrap, stage, theme: () => 'light'|'dark',
 *                               onCommit(code), onSelectLine(line), onStatus(info), onZoom(k) });
 *   cv.setCode(code)   cv.fit()   cv.zoomBy(f)   cv.zoomReset()   cv.setSnap(bool)
 *   cv.exportSvg()     cv.exportPng() -> Promise<Blob>   cv.selectLine(n)   cv.redraw()
 *
 * The canvas never owns the source of truth: it renders whatever code it is given and,
 * when the user drags something, hands back new code (with updated ' @pos lines) via onCommit.
 */
(function (U) {
  'use strict';

  U.createCanvas = function (opt) {
    const { wrap, stage } = opt;
    const NS = 'http://www.w3.org/2000/svg';
    const vp = document.createElementNS(NS, 'g');
    const scene = document.createElementNS(NS, 'g');
    const overlay = document.createElementNS(NS, 'g');
    vp.append(scene, overlay);
    // one persistent layer per paint level; one keyed <g> per element inside
    const L = { g: el('g'), e: el('g'), n: el('g'), h: el('g') };
    scene.append(L.g, L.e, L.n, L.h);
    const dom = { g: new Map(), e: new Map(), n: new Map(), h: new Map() };
    function el(tag) { return document.createElementNS(NS, tag); }
    stage.appendChild(vp);

    const S = {
      code: null, expanded: null, model: null, sizes: new Map(), pos: new Map(), paths: new Map(), gboxes: new Map(),
      view: { x: 0, y: 0, k: 1 }, sel: new Set(), selGroup: null, selEdge: -1,
      snap: true, drag: null, needFit: true, touched: false, wheel: 'scroll', lastMove: null,
    };
    const theme = () => (opt.theme ? opt.theme() : 'light');

    // ---------- model -> screen ----------
    function rebuild() {
      const m = U.parseDiagram(S.code, S.expanded);
      S.model = m;
      const lay = U.layoutFor(m);
      S.sizes = lay.sizes;
      S.pos = lay.pos;
      S.paths = lay.paths;
      for (const id of [...S.sel]) if (!m.byId.has(id)) S.sel.delete(id);
      if (S.selEdge >= m.edges.length) S.selEdge = -1;
      S.satellites = new Map();
      for (const n of m.nodes) if (n.owner) { if (!S.satellites.has(n.owner)) S.satellites.set(n.owner, []); S.satellites.get(n.owner).push(n.id); }
      S.adj = new Map();
      for (const e of m.edges) for (const id of [e.from, e.to]) { if (!S.adj.has(id)) S.adj.set(id, []); S.adj.get(id).push(e.idx); }
      draw();
      status(lay);
      if ((S.needFit || !S.touched) && m.nodes.length) fit();
    }

    function status(lay) {
      const m = S.model;
      if (!opt.onStatus || !m) return;
      opt.onStatus({
        nodes: m.nodes.filter((n) => n.kind !== 'note').length,
        edges: m.edges.filter((e) => !e.noteLink).length,
        pinned: lay.pinned,
        renamed: lay.renamed,
        orphans: lay.orphans,
        total: m.nodes.length,
        errors: m.errors,
        external: m.nodes.filter((n) => n.origin).length,
        includes: m.includes || null,
      });
    }

    // ---------- keyed DOM ----------
    function setAttrs(node, attrs) {
      for (const k in attrs) {
        const v = attrs[k];
        if (v == null) { if (node.hasAttribute(k)) node.removeAttribute(k); } else if (node.getAttribute(k) !== v) node.setAttribute(k, v);
      }
    }
    function setHtml(node, html) { if (node.__html !== html) { node.innerHTML = html; node.__html = html; } }
    // make `layer` contain exactly `items` (in order), reusing elements by key
    function reconcile(layer, map, items, spec) {
      const kids = layer.children;
      let same = kids.length === items.length;
      for (let i = 0; same && i < items.length; i++) same = kids[i].__key === items[i].key;
      if (same) { for (const it of items) spec(map.get(it.key), it); return; }
      const next = new Map();
      const frag = document.createDocumentFragment();
      for (const it of items) {
        let node = map.get(it.key);
        if (!node) { node = el('g'); node.__key = it.key; }
        spec(node, it);
        next.set(it.key, node);
        frag.appendChild(node);
      }
      layer.replaceChildren(frag);
      map.clear();
      for (const [k, v] of next) map.set(k, v);
    }
    const tf = (x, y) => `translate(${U.r1(x)} ${U.r1(y)})`;
    const specNode = (node, it) => { setAttrs(node, { class: it.sel ? 'node sel' : 'node', 'data-n': String(it.idx), transform: tf(it.x, it.y) }); node.__sel = it.sel; setHtml(node, it.html); };
    const specEdge = (node, it) => { setAttrs(node, { class: it.sel ? 'edge sel' : 'edge', 'data-e': String(it.idx) }); node.__sel = it.sel; setHtml(node, it.html); };
    const specHandles = (node, it) => setHtml(node, it.handles);
    const specGroup = (node, it) => { setAttrs(node, { class: 'grp', 'data-g': String(it.idx) }); node.__sel = it.sel; setHtml(node, it.html); };

    // full render: rebuilds markup strings, touches only DOM that changed
    let ctx = null, pidx = null;
    function draw() {
      if (!S.model) return;
      cancelFrame();
      const P = U.sceneParts(S.model, S.sizes, S.pos, S.paths, { theme: theme(), selNodes: S.sel, selGroup: S.selGroup, selEdge: S.selEdge });
      S.gboxes = P.gboxes; ctx = P.ctx; pidx = P.pidx;
      reconcile(L.g, dom.g, P.groups, specGroup);
      reconcile(L.e, dom.e, P.edges, specEdge);
      reconcile(L.n, dom.n, P.nodes, specNode);
      reconcile(L.h, dom.h, P.edges, specHandles);
      applyView();
    }

    // re-render one element in place
    function renderNode(id) {
      const n = S.model.byId.get(id), node = dom.n.get(id), p = S.pos.get(id);
      if (!n || !node || !p) return;
      const sel = S.sel.has(id);
      specNode(node, { idx: n.idx, sel, x: p.x, y: p.y, html: U.nodeHtml(n, S.sizes.get(id), ctx.T, S.model.opts, sel) });
    }
    function renderEdge(i) {
      const e = S.model.edges[i];
      if (!e || e.hidden || !dom.e.has(e.key)) return;
      const sel = S.selEdge === i;
      const r = U.edgeHtml(e, ctx, pidx.get(i), sel, false);
      if (!r) return;
      specEdge(dom.e.get(e.key), { idx: i, sel, html: r.html });
      setHtml(dom.h.get(e.key), r.handles);
    }
    function renderGroup(id) {
      const g = S.model.groupById.get(id), node = dom.g.get(id), b = S.gboxes.get(id);
      if (g && node && b) specGroup(node, { idx: g.idx, sel: S.selGroup === id, html: U.groupHtml(g, b, ctx.T, S.selGroup === id) });
    }

    // selection changed: re-render only elements whose selected state differs from what's shown
    function refreshSelection() {
      if (!S.model || !ctx) return;
      for (const [id, node] of dom.n) if (node.__sel !== S.sel.has(id)) renderNode(id);
      for (const [key, node] of dom.e) {
        const i = +node.getAttribute('data-e');
        if (node.__sel !== (S.selEdge === i)) renderEdge(i);
      }
      for (const [id, node] of dom.g) if (node.__sel !== (S.selGroup === id)) renderGroup(id);
    }

    // geometry changed during a drag: batch to one update per animation frame
    let pending = null, raf = 0;
    function invalidate(nodeIds, edgeIdxs) {
      if (!pending) pending = { n: new Set(), e: new Set() };
      if (nodeIds) for (const id of nodeIds) pending.n.add(id);
      if (edgeIdxs) for (const i of edgeIdxs) pending.e.add(i);
      if (!raf) raf = requestAnimationFrame(flushFrame);
    }
    function cancelFrame() { if (raf) cancelAnimationFrame(raf); raf = 0; pending = null; }
    function flushFrame() {
      raf = 0;
      const P = pending;
      pending = null;
      if (!P || !S.model || !ctx) return;
      for (const id of P.n) { const node = dom.n.get(id), p = S.pos.get(id); if (node && p) setAttrs(node, { transform: tf(p.x, p.y) }); }
      // containers around moved nodes resize
      const gb = U.groupBoxes(S.model, S.pos, S.sizes);
      const changed = [];
      for (const [id, b] of gb) { const o = S.gboxes.get(id); if (!o || o.x !== b.x || o.y !== b.y || o.w !== b.w || o.h !== b.h) changed.push(id); }
      S.gboxes = gb; ctx.gboxes = gb;
      for (const id of changed) renderGroup(id);
      // arrows touching anything that moved
      const E = new Set(P.e);
      for (const id of P.n) for (const i of S.adj.get(id) || []) E.add(i);
      for (const id of changed) for (const i of S.adj.get(id) || []) E.add(i);
      for (const i of E) renderEdge(i);
    }

    function applyView() {
      const v = S.view;
      const t = `translate(${v.x} ${v.y}) scale(${v.k})`;
      if (vp.getAttribute('transform') !== t) vp.setAttribute('transform', t);
      const g = 20 * v.k;
      wrap.style.backgroundSize = `${g}px ${g}px, ${g * 5}px ${g * 5}px`;
      wrap.style.backgroundPosition = `${v.x}px ${v.y}px, ${v.x}px ${v.y}px`;
      if (opt.onZoom) opt.onZoom(v.k);
      drawMinimap();
    }

    function fit() {
      if (!S.model || !S.model.nodes.length) return;
      const W = wrap.clientWidth, H = wrap.clientHeight, M = 48;
      if (W < 50 || H < 50) { S.needFit = true; return; }
      S.needFit = false;
      const b = U.sceneBounds(S.model, S.sizes, S.pos, S.paths, S.gboxes);
      const k = Math.max(0.15, Math.min(1.4, (W - 2 * M) / b.w, (H - 2 * M) / b.h));
      S.view = { k, x: W / 2 - (b.x + b.w / 2) * k, y: H / 2 - (b.y + b.h / 2) * k };
      applyView();
    }

    function zoomAt(f, cx, cy) {
      S.touched = true;
      const v = S.view;
      const k = Math.min(4, Math.max(0.15, v.k * f));
      v.x = cx - (cx - v.x) * (k / v.k);
      v.y = cy - (cy - v.y) * (k / v.k);
      v.k = k;
      applyView();
    }

    const toWorld = (ev) => {
      const r = stage.getBoundingClientRect();
      return { x: (ev.clientX - r.left - S.view.x) / S.view.k, y: (ev.clientY - r.top - S.view.y) / S.view.k };
    };

    /* Save the current arrangement into the code. The canvas already shows it, so instead of
     * re-parsing we only write the text and update the model's saved-layout records to match.
     * redraw=true for edits the drag path didn't render (removing bends). */
    function commit(redraw = false) {
      const m = S.model;
      // the file stores integers: round now so the screen matches what a reload would show
      const moved = [];
      for (const [id, p] of S.pos) {
        const x = Math.round(p.x), y = Math.round(p.y);
        if (x !== p.x || y !== p.y) { S.pos.set(id, { x, y }); moved.push(id); }
      }
      for (const [k, pts] of S.paths) S.paths.set(k, pts.map((q) => [Math.round(q[0]), Math.round(q[1])]));
      const code = U.writeLayout(S.code, m, S.pos, S.paths);
      S.code = code;
      const keys = new Set(m.edges.map((e) => e.key));
      m.layout = {
        pos: Object.fromEntries(m.nodes.filter((n) => S.pos.has(n.id)).map((n) => [n.id, { ...S.pos.get(n.id) }])),
        path: Object.fromEntries([...S.paths].filter(([k, v]) => keys.has(k) && v.length).map(([k, v]) => [k, v.map((q) => q.slice())])),
        posOrder: m.nodes.filter((n) => S.pos.has(n.id)).map((n) => n.id),
      };
      if (redraw) draw();
      else if (moved.length || pending) { invalidate(moved); flushFrame(); }
      drawMinimap();
      status({ pinned: m.layout.posOrder.length, renamed: [], orphans: [] });
      opt.onCommit && opt.onCommit(code);
    }

    // ---------- selection ----------
    function descendantsOf(gid) {
      const ids = new Set([gid]);
      let grew = true;
      while (grew) { grew = false; for (const g of S.model.groups) if (g.parent != null && ids.has(g.parent) && !ids.has(g.id)) { ids.add(g.id); grew = true; } }
      return S.model.nodes.filter((n) => n.group != null && ids.has(n.group)).map((n) => n.id);
    }
    function announce() {
      let ln = -1;
      if (S.sel.size === 1) ln = S.model.byId.get([...S.sel][0]).line;
      else if (S.selEdge >= 0) ln = S.model.edges[S.selEdge].line;
      else if (S.selGroup) ln = S.model.groupById.get(S.selGroup).line;
      opt.onSelectLine && opt.onSelectLine(ln == null ? -1 : ln, selectedOrigin());
    }
    function selectedOrigin() {
      let x = null;
      if (S.sel.size === 1) x = S.model.byId.get([...S.sel][0]);
      else if (S.selEdge >= 0) x = S.model.edges[S.selEdge];
      else if (S.selGroup) x = S.model.groupById.get(S.selGroup);
      return (x && x.origin) || null;
    }
    function clearSel() { S.sel.clear(); S.selEdge = -1; S.selGroup = null; }

    // ---------- pointer interaction ----------
    const GRID = 10;
    const snapv = (v) => Math.round(v / GRID) * GRID;
    let spaceDown = false;

    function startPan(ev) {
      S.touched = true;
      S.drag = { type: 'pan', sx: ev.clientX, sy: ev.clientY, ox: S.view.x, oy: S.view.y };
      try { stage.setPointerCapture(ev.pointerId); } catch (_) { /* synthetic events */ }
      wrap.classList.add('panning');
    }

    stage.addEventListener('pointerdown', (ev) => {
      if (!S.model) return;
      S.touched = true;
      if (ev.button === 1 || ev.button === 2 || (ev.button === 0 && spaceDown)) { ev.preventDefault(); startPan(ev); return; }
      if (ev.button !== 0) return;
      stage.focus({ preventScroll: true });
      const w = toWorld(ev);
      const t = ev.target;
      const wpEl = t.closest('[data-wp]'), midEl = t.closest('[data-mid]');
      const nodeEl = t.closest('[data-n]'), edgeEl = t.closest('.edge'), grpEl = t.closest('[data-g]');

      if (wpEl || midEl) {
        const e = S.model.edges[+(wpEl || midEl).dataset.e];
        let pts = S.paths.get(e.key) || [];
        let i;
        if (midEl) { i = +midEl.dataset.mid; pts = pts.slice(); pts.splice(i, 0, [w.x, w.y]); S.paths.set(e.key, pts); }
        else i = +wpEl.dataset.wp;
        clearSel(); S.selEdge = e.idx;
        S.drag = { type: 'wp', key: e.key, idx: e.idx, i, start: w, orig: pts[i].slice(), moved: !!midEl };
        try { stage.setPointerCapture(ev.pointerId); } catch (_) { /* synthetic */ }
        refreshSelection();
        renderEdge(e.idx);
        return;
      }

      if (nodeEl || grpEl) {
        if (nodeEl) {
          const n = S.model.nodes[+nodeEl.dataset.n];
          if (ev.shiftKey || ev.ctrlKey || ev.metaKey) {
            if (S.sel.has(n.id)) S.sel.delete(n.id); else S.sel.add(n.id);
            S.selEdge = -1; S.selGroup = null;
            announce(); refreshSelection();
            if (!S.sel.has(n.id)) return;
          } else if (!S.sel.has(n.id)) { clearSel(); S.sel.add(n.id); }
        } else {
          const g = S.model.groups[+grpEl.dataset.g];
          if (!(ev.shiftKey || ev.ctrlKey)) { S.selGroup = g.id; S.selEdge = -1; }
          S.sel = new Set(descendantsOf(g.id));
        }
        // Chen: an entity/relationship carries its attributes (and theirs) along
        const ids = [...S.sel];
        const idset = new Set(ids);
        for (let i = 0; i < ids.length; i++) for (const a of S.satellites.get(ids[i]) || []) if (!idset.has(a)) { idset.add(a); ids.push(a); }
        const wps = [];
        for (const e of S.model.edges) if (idset.has(e.from) && idset.has(e.to) && S.paths.has(e.key)) wps.push([e.key, S.paths.get(e.key).map((p) => p.slice())]);
        S.drag = {
          type: 'nodes', ids, start: w, moved: false, primary: nodeEl ? S.model.nodes[+nodeEl.dataset.n].id : ids[0],
          orig: new Map(ids.map((id) => [id, { ...S.pos.get(id) }])), wps,
        };
        try { stage.setPointerCapture(ev.pointerId); } catch (_) { /* synthetic */ }
        announce(); refreshSelection();
        return;
      }

      if (edgeEl) {
        const e = S.model.edges[+edgeEl.dataset.e];
        clearSel(); S.selEdge = e.idx;
        announce(); refreshSelection();
        S.drag = { type: 'edge-pending', e, start: w, pts: S.paths.get(e.key) || [] };
        try { stage.setPointerCapture(ev.pointerId); } catch (_) { /* synthetic */ }
        return;
      }

      if (ev.shiftKey) {
        S.drag = { type: 'marquee', start: w, base: new Set(S.sel) };
        try { stage.setPointerCapture(ev.pointerId); } catch (_) { /* synthetic */ }
      } else {
        clearSel();
        opt.onSelectLine && opt.onSelectLine(-1);
        refreshSelection();
        startPan(ev);
      }
    });

    function guidesFor(id, p) {
      const s = S.sizes.get(id);
      const th = 6 / S.view.k;
      const moving = new Set(S.drag.ids);
      let bx = null, by = null;
      const my = { x: [p.x - s.w / 2, p.x, p.x + s.w / 2], y: [p.y - s.h / 2, p.y, p.y + s.h / 2] };
      for (const n of S.model.nodes) {
        if (moving.has(n.id)) continue;
        const q = S.pos.get(n.id), t = S.sizes.get(n.id);
        if (!q) continue;
        const ot = { x: [q.x - t.w / 2, q.x, q.x + t.w / 2], y: [q.y - t.h / 2, q.y, q.y + t.h / 2] };
        for (let i = 0; i < 3; i++) {
          const dx = ot.x[i] - my.x[i];
          if (Math.abs(dx) < th && (!bx || Math.abs(dx) < Math.abs(bx.d))) bx = { d: dx, v: ot.x[i], q };
          const dy = ot.y[i] - my.y[i];
          if (Math.abs(dy) < th && (!by || Math.abs(dy) < Math.abs(by.d))) by = { d: dy, v: ot.y[i], q };
        }
      }
      return { bx, by };
    }

    function centerOf(id) {
      const p = S.pos.get(id);
      if (p) return p;
      const b = S.gboxes.get(id);
      return b ? { x: b.x + b.w / 2, y: b.y + b.h / 2 } : { x: 0, y: 0 };
    }
    function segDist(p, a, b) {
      const dx = b[0] - a[0], dy = b[1] - a[1];
      const L = dx * dx + dy * dy || 1;
      const t = Math.max(0, Math.min(1, ((p.x - a[0]) * dx + (p.y - a[1]) * dy) / L));
      return Math.hypot(p.x - (a[0] + t * dx), p.y - (a[1] + t * dy));
    }

    stage.addEventListener('pointermove', (ev) => {
      S.lastMove = { clientX: ev.clientX, clientY: ev.clientY, altKey: ev.altKey };
      onMove(ev);
      if (S.drag && S.drag.type !== 'pan') startAutoScroll();
    });

    function onMove(ev) {
      const d = S.drag;
      if (!d) return;
      if (d.type === 'pan') {
        S.view.x = d.ox + ev.clientX - d.sx; S.view.y = d.oy + ev.clientY - d.sy;
        applyView();
        return;
      }
      const w = toWorld(ev);
      const free = ev.altKey;
      if (d.type === 'nodes') {
        let dx = w.x - d.start.x, dy = w.y - d.start.y;
        if (!d.moved && Math.hypot(dx, dy) * S.view.k < 3) return;
        d.moved = true;
        const o = d.orig.get(d.primary);
        const np = { x: o.x + dx, y: o.y + dy };
        let guide = '';
        const gd = free ? { bx: null, by: null } : guidesFor(d.primary, np);
        if (gd.bx) { np.x += gd.bx.d; guide += `<line x1="${gd.bx.v}" x2="${gd.bx.v}" y1="${Math.min(np.y, gd.bx.q.y) - 400}" y2="${Math.max(np.y, gd.bx.q.y) + 400}"/>`; }
        else if (S.snap && !free) np.x = snapv(np.x);
        if (gd.by) { np.y += gd.by.d; guide += `<line y1="${gd.by.v}" y2="${gd.by.v}" x1="${Math.min(np.x, gd.by.q.x) - 400}" x2="${Math.max(np.x, gd.by.q.x) + 400}"/>`; }
        else if (S.snap && !free) np.y = snapv(np.y);
        dx = np.x - o.x; dy = np.y - o.y;
        for (const id of d.ids) { const p = d.orig.get(id); S.pos.set(id, { x: p.x + dx, y: p.y + dy }); }
        for (const [key, pts] of d.wps) S.paths.set(key, pts.map((p) => [p[0] + dx, p[1] + dy]));
        invalidate(d.ids);
        overlay.innerHTML = `<g class="guides">${guide}</g>`;
      } else if (d.type === 'edge-pending') {
        if (Math.hypot(w.x - d.start.x, w.y - d.start.y) * S.view.k < 4) return;
        const e = d.e;
        const A = centerOf(e.from), B = centerOf(e.to);
        const chain = [[A.x, A.y], ...d.pts, [B.x, B.y]];
        let best = 0, bd = Infinity;
        for (let i = 1; i < chain.length; i++) { const dd = segDist(d.start, chain[i - 1], chain[i]); if (dd < bd) { bd = dd; best = i - 1; } }
        const pts = d.pts.map((p) => p.slice());
        pts.splice(best, 0, [d.start.x, d.start.y]);
        S.paths.set(e.key, pts);
        S.drag = { type: 'wp', key: e.key, idx: e.idx, i: best, start: d.start, orig: [d.start.x, d.start.y], moved: true };
        invalidate(null, [e.idx]);
      } else if (d.type === 'wp') {
        if (!d.moved && Math.hypot(w.x - d.start.x, w.y - d.start.y) * S.view.k < 3) return;
        d.moved = true;
        let x = d.orig[0] + w.x - d.start.x, y = d.orig[1] + w.y - d.start.y;
        if (S.snap && !free) { x = snapv(x); y = snapv(y); }
        S.paths.get(d.key)[d.i] = [x, y];
        invalidate(null, [d.idx]);
      } else if (d.type === 'marquee') {
        const x0 = Math.min(d.start.x, w.x), y0 = Math.min(d.start.y, w.y), x1 = Math.max(d.start.x, w.x), y1 = Math.max(d.start.y, w.y);
        S.sel = new Set(d.base);
        for (const n of S.model.nodes) {
          const p = S.pos.get(n.id), s = S.sizes.get(n.id);
          if (p.x + s.w / 2 > x0 && p.x - s.w / 2 < x1 && p.y + s.h / 2 > y0 && p.y - s.h / 2 < y1) S.sel.add(n.id);
        }
        refreshSelection();
        overlay.innerHTML = `<rect class="marquee" x="${x0}" y="${y0}" width="${x1 - x0}" height="${y1 - y0}"/>`;
      }
    }

    // while dragging something near the panel edge, scroll the view along with it
    let autoRaf = 0;
    function startAutoScroll() {
      if (autoRaf) return;
      const tick = () => {
        autoRaf = 0;
        const d = S.drag, m = S.lastMove;
        if (!d || d.type === 'pan' || !m) return;
        const r = stage.getBoundingClientRect();
        const EDGE = 36, MAX = 14;
        const speed = (dist) => (dist < EDGE ? Math.ceil(((EDGE - Math.max(dist, 0)) / EDGE) * MAX) : 0);
        const vx = speed(m.clientX - r.left) - speed(r.right - m.clientX);
        const vy = speed(m.clientY - r.top) - speed(r.bottom - m.clientY);
        if (!vx && !vy) return;
        S.view.x += vx; S.view.y += vy;
        applyView();
        onMove(m);
        autoRaf = requestAnimationFrame(tick);
      };
      autoRaf = requestAnimationFrame(tick);
    }

    const endDrag = () => {
      const d = S.drag;
      S.drag = null;
      if (autoRaf) { cancelAnimationFrame(autoRaf); autoRaf = 0; }
      wrap.classList.remove('panning');
      overlay.innerHTML = '';
      if (!d) return;
      if ((d.type === 'nodes' || d.type === 'wp') && d.moved) commit();
      else if (d.type === 'marquee') announce();
    };
    stage.addEventListener('pointerup', endDrag);
    stage.addEventListener('pointercancel', endDrag);

    stage.addEventListener('dblclick', (ev) => {
      if (!S.model) return;
      const target = document.elementFromPoint(ev.clientX, ev.clientY) || ev.target;
      const wpEl = target.closest('[data-wp]');
      if (wpEl) {
        const e = S.model.edges[+wpEl.dataset.e];
        const pts = S.paths.get(e.key).slice();
        pts.splice(+wpEl.dataset.wp, 1);
        if (pts.length) S.paths.set(e.key, pts); else S.paths.delete(e.key);
        commit(true);
        return;
      }
      const nodeEl = target.closest('[data-n]');
      const edgeEl = target.closest('.edge');
      const item = nodeEl ? S.model.nodes[+nodeEl.dataset.n] : edgeEl ? S.model.edges[+edgeEl.dataset.e] : null;
      if (!item || !opt.onReveal) return;
      if (item.line > 0) opt.onReveal(item.line, null);
      else if (item.origin) opt.onReveal(-1, item.origin);   // lives in an included file
    });

    stage.addEventListener('wheel', (ev) => {
      ev.preventDefault();
      const r = stage.getBoundingClientRect();
      const unit = ev.deltaMode === 1 ? 16 : ev.deltaMode === 2 ? r.height : 1;
      const zoom = ev.ctrlKey || ev.metaKey || (S.wheel === 'zoom' && !ev.shiftKey);
      if (zoom) {
        // pinch/ctrl deltas are small and many; mouse notches are ~100 — clamp so one notch ≈ 1.3×
        const dz = Math.max(-45, Math.min(45, ev.deltaY * unit));
        zoomAt(Math.exp(-dz * (ev.ctrlKey ? 0.006 : 0.0025)), ev.clientX - r.left, ev.clientY - r.top);
      } else {
        S.touched = true;
        // shift+wheel scrolls sideways (mice without horizontal wheel)
        const dx = ev.shiftKey && !ev.deltaX ? ev.deltaY : ev.deltaX, dy = ev.shiftKey && !ev.deltaX ? 0 : ev.deltaY;
        S.view.x -= dx * unit; S.view.y -= dy * unit;
        applyView();
      }
    }, { passive: false });
    stage.addEventListener('contextmenu', (ev) => ev.preventDefault());

    // ---------- minimap ----------
    const mini = document.createElement('div');
    mini.className = 'uml-minimap';
    mini.hidden = true;
    mini.innerHTML = `<svg xmlns="${NS}"><g class="mm-scene"></g><rect class="mm-view"/></svg>`;
    wrap.appendChild(mini);
    const mmSvg = mini.firstChild, mmScene = mmSvg.firstChild, mmView = mmSvg.lastChild;
    let mmMap = null, mmSceneKey = '';
    function drawMinimap() {
      if (!S.model || !S.model.nodes.length) { mini.hidden = true; return; }
      const W = wrap.clientWidth, H = wrap.clientHeight, v = S.view;
      const b = U.sceneBounds(S.model, S.sizes, S.pos, S.paths, S.gboxes);
      const view = { x: -v.x / v.k, y: -v.y / v.k, w: W / v.k, h: H / v.k };
      const fits = b.x >= view.x && b.y >= view.y && b.x + b.w <= view.x + view.w && b.y + b.h <= view.y + view.h;
      if (fits || W < 260 || H < 200) { mini.hidden = true; return; }
      mini.hidden = false;
      const MW = Math.min(180, Math.round(W * 0.3)), MH = Math.round(MW * 0.7), P = 6;
      const s = Math.min((MW - 2 * P) / b.w, (MH - 2 * P) / b.h);
      const ox = P + ((MW - 2 * P) - b.w * s) / 2 - b.x * s, oy = P + ((MH - 2 * P) - b.h * s) / 2 - b.y * s;
      mmMap = { s, ox, oy };
      mmSvg.setAttribute('width', MW); mmSvg.setAttribute('height', MH);
      const key = [MW, ...S.model.nodes.map((n) => { const p = S.pos.get(n.id); return p ? `${p.x},${p.y}` : ''; })].join('|');
      if (key !== mmSceneKey || mmScene.childNodes.length === 0) {
        mmSceneKey = key;
        let h = '';
        for (const g of S.gboxes.values()) h += `<rect class="mm-grp" x="${g.x * s + ox}" y="${g.y * s + oy}" width="${g.w * s}" height="${g.h * s}"/>`;
        for (const n of S.model.nodes) {
          const p = S.pos.get(n.id), z = S.sizes.get(n.id);
          if (p) h += `<rect class="mm-node" x="${(p.x - z.w / 2) * s + ox}" y="${(p.y - z.h / 2) * s + oy}" width="${Math.max(2, z.w * s)}" height="${Math.max(2, z.h * s)}"/>`;
        }
        mmScene.innerHTML = h;
      }
      mmView.setAttribute('x', view.x * s + ox); mmView.setAttribute('y', view.y * s + oy);
      mmView.setAttribute('width', view.w * s); mmView.setAttribute('height', view.h * s);
    }
    function minimapJump(ev) {
      if (!mmMap) return;
      const r = mmSvg.getBoundingClientRect();
      const wx = (ev.clientX - r.left - mmMap.ox) / mmMap.s, wy = (ev.clientY - r.top - mmMap.oy) / mmMap.s;
      S.touched = true;
      S.view.x = wrap.clientWidth / 2 - wx * S.view.k;
      S.view.y = wrap.clientHeight / 2 - wy * S.view.k;
      applyView();
    }
    mini.addEventListener('pointerdown', (ev) => {
      ev.preventDefault(); ev.stopPropagation();
      minimapJump(ev);
      try { mini.setPointerCapture(ev.pointerId); } catch (_) { /* synthetic events */ }
      mini.classList.add('dragging');
      const move = (e) => minimapJump(e);
      const up = () => { mini.classList.remove('dragging'); mini.removeEventListener('pointermove', move); mini.removeEventListener('pointerup', up); };
      mini.addEventListener('pointermove', move);
      mini.addEventListener('pointerup', up);
    });
    mini.addEventListener('wheel', (ev) => ev.preventDefault(), { passive: false });

    // ---------- keyboard (when the canvas has focus) ----------
    let nudgeTimer = 0;
    stage.addEventListener('keydown', (ev) => {
      if (!S.model) return;
      const mod = ev.ctrlKey || ev.metaKey;
      if (ev.key === ' ') { spaceDown = true; wrap.classList.add('grab'); ev.preventDefault(); return; }
      if (mod && ev.key.toLowerCase() === 'a') { ev.preventDefault(); S.sel = new Set(S.model.nodes.map((n) => n.id)); refreshSelection(); return; }
      if (mod) return;
      if (ev.key === 'f' || ev.key === 'F') { fit(); return; }
      if (ev.key === 'Escape') { clearSel(); opt.onSelectLine && opt.onSelectLine(-1); refreshSelection(); return; }
      if ((ev.key === 'Delete' || ev.key === 'Backspace') && S.selEdge >= 0) {
        const e = S.model.edges[S.selEdge];
        if (S.paths.has(e.key)) { S.paths.delete(e.key); commit(true); }
        return;
      }
      if (ev.key.startsWith('Arrow') && S.sel.size) {
        ev.preventDefault();
        const step = ev.shiftKey ? 10 : 1;
        const dx = ev.key === 'ArrowLeft' ? -step : ev.key === 'ArrowRight' ? step : 0;
        const dy = ev.key === 'ArrowUp' ? -step : ev.key === 'ArrowDown' ? step : 0;
        for (const id of S.sel) { const p = S.pos.get(id); S.pos.set(id, { x: p.x + dx, y: p.y + dy }); }
        invalidate(S.sel);
        clearTimeout(nudgeTimer);
        nudgeTimer = setTimeout(commit, 400);
      }
    });
    stage.addEventListener('keyup', (ev) => { if (ev.key === ' ') { spaceDown = false; wrap.classList.remove('grab'); } });

    new ResizeObserver(() => { if (S.needFit || !S.touched) fit(); else drawMinimap(); }).observe(wrap);

    // ---------- export ----------
    const exportSvg = () => U.exportSvg(S.model, S.sizes, S.pos, S.paths, theme());
    const exportPng = (scale = 2) => new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const c = document.createElement('canvas');
        c.width = img.width * scale; c.height = img.height * scale;
        const g = c.getContext('2d'); g.scale(scale, scale); g.drawImage(img, 0, 0);
        c.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG encoding failed'))), 'image/png');
      };
      img.onerror = () => reject(new Error('SVG could not be rasterised'));
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(exportSvg());
    });

    return {
      /* o.expanded: preprocessor result for this code (null = none); omit to keep the previous one.
       * o.textOnly: update the code we write layout into, but keep the current picture (the host is
       *             still expanding includes and will call again with o.expanded). */
      setCode(code, o = {}) {
        if (o.fit) { S.needFit = true; S.touched = false; clearSel(); }
        if (o.textOnly) { S.code = code; return; }
        const exp = 'expanded' in o ? o.expanded : S.expanded;
        const same = code === S.code && (exp === S.expanded || (exp && S.expanded && exp.text === S.expanded.text));
        if (same && !o.force) return;
        S.code = code;
        S.expanded = exp || null;
        rebuild();
      },
      redraw: draw,
      fit,
      zoomBy: (f) => zoomAt(f, wrap.clientWidth / 2, wrap.clientHeight / 2),
      zoomReset: () => zoomAt(1 / S.view.k, wrap.clientWidth / 2, wrap.clientHeight / 2),
      setSnap(b) { S.snap = !!b; },
      setWheelMode(m) { S.wheel = m === 'zoom' ? 'zoom' : 'scroll'; },
      selectLine(ln) {
        if (!S.model) return;
        const n = S.model.nodes.find((x) => x.line === ln);
        const e = !n && S.model.edges.find((x) => x.line === ln && !x.noteLink);
        const g = !n && !e && S.model.groups.find((x) => x.line === ln);
        clearSel();
        if (n) S.sel.add(n.id); else if (e) S.selEdge = e.idx; else if (g) S.selGroup = g.id;
        refreshSelection();
        return !!(n || e || g);
      },
      exportSvg,
      exportPng,
      // run a pending animation-frame update synchronously (tests/benchmarks)
      _flush() { if (raf) { cancelAnimationFrame(raf); flushFrame(); } },
      get model() { return S.model; },
      get code() { return S.code; },
    };
  };
})(window.U = window.U || {});
