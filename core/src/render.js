/* Measures and renders the model to SVG markup. Diagram colours are literal
 * values (not CSS vars) so exported SVG/PNG look identical to the screen. */
(function (U) {
  'use strict';

  const SANS = "Inter, 'Segoe UI', system-ui, -apple-system, sans-serif";
  const MONO = "'JetBrains Mono', ui-monospace, 'SFMono-Regular', Menlo, monospace";

  const THEMES = {
    light: {
      bg: '#ffffff', ink: '#1c2128', sub: '#59636e', line: '#434b56',
      fill: '#ffffff', stroke: '#434b56', head: '#f3f5f8',
      groupFill: '#f6f8fa', groupStroke: '#a3acb7', groupHead: '#eaeef2',
      noteFill: '#fff6c9', noteStroke: '#c9a227', accent: '#2f6feb', accentSoft: 'rgba(47,111,235,0.12)',
      vis: { '+': '#2da44e', '-': '#cf222e', '#': '#bf8700', '~': '#2f6feb' },
      circle: { C: '#add1b2', A: '#a9dcdf', I: '#b4a7e5', E: '#eb937f', '@': '#e3664a', S: '#f2d16b', X: '#f29b9b', R: '#9fd3c7', P: '#c3b4f0' },
    },
    dark: {
      bg: '#16191d', ink: '#e6e9ed', sub: '#9aa4af', line: '#aab3bd',
      fill: '#1f242a', stroke: '#8a949f', head: '#272d34',
      groupFill: '#1b1f24', groupStroke: '#4b545e', groupHead: '#232930',
      noteFill: '#3b3418', noteStroke: '#a98b2c', accent: '#5b9bff', accentSoft: 'rgba(91,155,255,0.16)',
      vis: { '+': '#4ac26b', '-': '#ff6b6b', '#': '#e3b341', '~': '#5b9bff' },
      circle: { C: '#5f8f66', A: '#4f8f93', I: '#7a6bb8', E: '#b8634f', '@': '#b84a36', S: '#a68c37', X: '#a85959', R: '#4f8f84', P: '#7d6db3' },
    },
  };

  // Deterministic text measurement from the bundled font metrics (see scripts/gen-metrics.js).
  const M = U.METRICS;
  const CHAR_IDX = new Map([...M.chars].map((c, i) => [c, i]));
  function font(key, size, css) { return { key, size, css, toString() { return this.css; } }; }
  const tw = (s, f) => {
    const t = M.fonts[f.key];
    let w = 0;
    for (const ch of String(s)) { const i = CHAR_IDX.get(ch); w += i == null ? (ch.charCodeAt(0) > 0x2e80 ? 1 : t.avg) : t.widths[i]; }
    return w * f.size;
  };
  const F = {
    name: font('sans600', 13, `600 13px ${SANS}`), nameI: font('sans600i', 13, `italic 600 13px ${SANS}`),
    stereo: font('sans400i', 11, `italic 11px ${SANS}`), member: font('mono', 12, `12px ${MONO}`),
    label: font('sans400', 12, `12px ${SANS}`), small: font('sans400', 11, `11px ${SANS}`),
    note: font('sans400', 12.5, `12.5px ${SANS}`), group: font('sans600', 12.5, `600 12.5px ${SANS}`),
  };
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const r1 = (v) => Math.round(v * 10) / 10;

  const LINE = 18, PADX = 12;
  const CIRCLE_LETTER = { class: 'C', abstract: 'A', interface: 'I', enum: 'E', annotation: '@', entity: 'E', struct: 'S', exception: 'X', record: 'R', protocol: 'P' };

  function parseMember(raw) {
    let s = raw, isStatic = false, isAbstract = false;
    s = s.replace(/\{(static|classifier)\}/gi, () => { isStatic = true; return ''; })
      .replace(/\{abstract\}/gi, () => { isAbstract = true; return ''; })
      .replace(/\{(field|method)\}/gi, '').trim();
    let vis = null;
    if (/^[+\-#~]/.test(s) && s.length > 1) { vis = s[0]; s = s.slice(1).trim(); }
    return { vis, text: s, isStatic, isAbstract, method: /\(/.test(raw) };
  }

  function classSections(n, opts) {
    const isSep = (m) => /^(--|\.\.|==|__)(.*?)(--|\.\.|==|__)?$/.test(m) && /^[-.=_]{2}/.test(m);
    const explicit = n.members.some(isSep);
    let sections;
    if (explicit) {
      sections = [[]];
      for (const m of n.members) {
        if (isSep(m)) sections.push([]); else sections[sections.length - 1].push(parseMember(m));
      }
    } else {
      const ms = n.members.map(parseMember);
      if (n.kind === 'enum') sections = [ms.filter((x) => !x.method), ms.filter((x) => x.method)];
      else sections = [ms.filter((x) => !x.method), ms.filter((x) => x.method)];
      if (opts.hideEmptyFields && !sections[0].length) sections[0] = null;
      if (opts.hideEmptyMethods && !sections[1].length) sections[1] = null;
      sections = sections.filter(Boolean);
    }
    if (opts.hideMembers) sections = [];
    return sections;
  }

  function linesOf(s) { return String(s || '').split('\n'); }

  function measure(model) {
    const sizes = new Map();
    const o = model.opts;
    for (const n of model.nodes) {
      const k = n.kind;
      const stereo = n.stereo ? `«${n.stereo}»` : null;
      let s;
      if (U.CLASSLIKE.includes(k)) {
        const name = n.display + (n.generic ? `<${n.generic}>` : '');
        const nameW = tw(name, k === 'abstract' || k === 'interface' ? F.nameI : F.name);
        const stW = stereo ? tw(stereo, F.stereo) : 0;
        const headW = (o.hideCircle ? 0 : 30) + Math.max(nameW, stW) + PADX * 2;
        const headH = stereo ? 42 : 30;
        const sections = classSections(n, o);
        let w = Math.max(110, headW), h = headH;
        const secH = [];
        for (const sec of sections) {
          for (const m of sec) w = Math.max(w, (m.vis ? 16 : 0) + tw(m.text, F.member) + PADX * 2);
          const sh = sec.length ? sec.length * LINE + 10 : 10;
          secH.push(sh); h += sh;
        }
        s = { w: Math.ceil(w / 2) * 2, h, shape: 'rect', name, stereo, headH, sections, secH };
      } else if (k === 'actor' || k === 'person' || k === 'agent' && false) {
        const ls = linesOf(n.display);
        const lw = Math.max(...ls.map((l) => tw(l, F.label)));
        s = { w: Math.max(48, lw + 10), h: 62 + ls.length * 16, shape: 'rect', ls };
      } else if (k === 'usecase') {
        const ls = linesOf(n.display);
        const lw = Math.max(...ls.map((l) => tw(l, F.label)), stereo ? tw(stereo, F.stereo) : 0);
        s = { w: Math.max(90, lw * 1.25 + 34), h: ls.length * 16 + (stereo ? 14 : 0) + 28, shape: 'ellipse', ls, stereo };
      } else if (k === 'chen-entity') {
        const tw0 = tw(n.display, F.label);
        const pad = n.weak ? 8 : 0;
        s = { w: Math.max(80, tw0 + 30 + pad), h: 36 + pad, shape: 'rect', ls: [n.display] };
      } else if (k === 'chen-rel') {
        const tw0 = tw(n.display, F.label);
        const pad = n.identifying ? 10 : 0;
        s = { w: Math.max(90, tw0 * 1.5 + 44 + pad), h: 46 + pad, shape: 'diamond', ls: [n.display] };
      } else if (k === 'chen-attr') {
        const tw0 = tw(n.display, F.label);
        const pad = n.multi ? 6 : 0;
        s = { w: Math.max(56, tw0 + 30 + pad), h: 30 + pad, shape: 'ellipse', ls: [n.display] };
      } else if (k === 'chen-spec') {
        s = { w: 26, h: 26, shape: 'ellipse', ls: [n.spec || n.display] };
      } else if (k === 'note') {
        const ls = linesOf(n.display);
        const lw = Math.max(40, ...ls.map((l) => tw(l, F.note)));
        s = { w: lw + 30, h: ls.length * 17 + 18, shape: 'rect', ls };
      } else {
        const ls = linesOf(n.display);
        const tag = stereo || `«${k}»`;
        const lw = Math.max(...ls.map((l) => tw(l, F.name)), tw(tag, F.stereo));
        const extra = k === 'component' ? 30 : k === 'database' ? 10 : k === 'node' ? 10 : 0;
        let h = ls.length * 17 + 36 + (k === 'database' ? 16 : 0);
        s = { w: Math.max(100, lw + PADX * 2 + 16 + extra), h, shape: k === 'cloud' ? 'ellipse' : 'rect', ls, tag };
      }
      sizes.set(n.id, s);
    }
    return sizes;
  }

  // ---------- geometry ----------
  function groupBoxes(model, pos, sizes) {
    const boxes = new Map();
    const depth = (g) => { let d = 0; let p = g.parent; while (p != null) { d++; const pg = model.groupById.get(p); p = pg ? pg.parent : null; } return d; };
    const sorted = model.groups.slice().sort((a, b) => depth(b) - depth(a)); // innermost first
    for (const g of sorted) {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const n of model.nodes) if (n.group === g.id) {
        const p = pos.get(n.id), s = sizes.get(n.id);
        if (!p) continue;
        x0 = Math.min(x0, p.x - s.w / 2); x1 = Math.max(x1, p.x + s.w / 2);
        y0 = Math.min(y0, p.y - s.h / 2); y1 = Math.max(y1, p.y + s.h / 2);
      }
      for (const c of model.groups) if (c.parent === g.id && boxes.has(c.id)) {
        const b = boxes.get(c.id);
        x0 = Math.min(x0, b.x); x1 = Math.max(x1, b.x + b.w);
        y0 = Math.min(y0, b.y); y1 = Math.max(y1, b.y + b.h);
      }
      if (!isFinite(x0)) continue;
      const P = 20, head = 26;
      const minW = tw(g.display, F.group) + 40;
      let w = x1 - x0 + 2 * P;
      if (w < minW) { x0 -= (minW - w) / 2; w = minW; }
      boxes.set(g.id, { x: x0 - P, y: y0 - P - head, w, h: y1 - y0 + 2 * P + head, depth: depth(g), head });
    }
    return boxes;
  }

  function boxFor(id, pos, sizes, gboxes) {
    const p = pos.get(id);
    if (p) { const s = sizes.get(id); return { cx: p.x, cy: p.y, w: s.w, h: s.h, shape: s.shape }; }
    const g = gboxes.get(id);
    if (g) return { cx: g.x + g.w / 2, cy: g.y + g.h / 2, w: g.w, h: g.h, shape: 'rect' };
    return null;
  }

  function clip(b, tx, ty) {
    const dx = tx - b.cx, dy = ty - b.cy;
    if (!dx && !dy) return [b.cx, b.cy];
    let t;
    if (b.shape === 'ellipse') t = 1 / Math.sqrt((dx / (b.w / 2)) ** 2 + (dy / (b.h / 2)) ** 2);
    else if (b.shape === 'diamond') t = 1 / (Math.abs(dx) / (b.w / 2) + Math.abs(dy) / (b.h / 2));
    else t = Math.min(dx ? (b.w / 2) / Math.abs(dx) : Infinity, dy ? (b.h / 2) / Math.abs(dy) : Infinity);
    if (t >= 1) return [b.cx, b.cy]; // target inside the box
    return [b.cx + dx * t, b.cy + dy * t];
  }

  function edgeGeometry(e, pos, sizes, gboxes, paths, parallelIdx) {
    const A = boxFor(e.from, pos, sizes, gboxes), B = boxFor(e.to, pos, sizes, gboxes);
    if (!A || !B) return null;
    const wps = (paths.get(e.key) || []).map((p) => [p[0], p[1]]);
    if (e.from === e.to) {
      const x = A.cx + A.w / 2, y = A.cy - A.h / 2;
      const s = [x - 18, y], t = [x, y + 18];
      return { pts: [s, [x - 18, y - 36], [x + 36, y - 36], [x + 36, y + 18], t], self: true, wps: [] };
    }
    if (!wps.length && parallelIdx) {
      // parallel arrows between the same pair: keep both ends attached, bow the line outward
      const dx = B.cx - A.cx, dy = B.cy - A.cy, L = Math.hypot(dx, dy) || 1;
      const k = (parallelIdx % 2 ? 1 : -1) * Math.ceil(parallelIdx / 2) * 26;
      const mid = [(A.cx + B.cx) / 2 + (-dy / L) * k, (A.cy + B.cy) / 2 + (dx / L) * k];
      return { pts: [clip(A, mid[0], mid[1]), mid, clip(B, mid[0], mid[1])], wps: [] };
    }
    const first = wps.length ? wps[0] : [B.cx, B.cy];
    const last = wps.length ? wps[wps.length - 1] : [A.cx, A.cy];
    const s = clip(A, first[0], first[1]);
    const t = clip(B, last[0], last[1]);
    return { pts: [s, ...wps, t], wps };
  }

  function pointAtHalf(pts) {
    let L = 0;
    const seg = [];
    for (let i = 1; i < pts.length; i++) { const l = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); seg.push(l); L += l; }
    let h = L / 2;
    for (let i = 0; i < seg.length; i++) {
      if (h <= seg[i] || i === seg.length - 1) {
        const f = seg[i] ? h / seg[i] : 0;
        return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * f, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * f, pts[i], pts[i + 1]];
      }
      h -= seg[i];
    }
    return [pts[0][0], pts[0][1], pts[0], pts[0]];
  }

  // ---------- drawing ----------
  function head(type, tip, prev, T, color) {
    if (!type) return '';
    let ux = tip[0] - prev[0], uy = tip[1] - prev[1];
    const L = Math.hypot(ux, uy) || 1; ux /= L; uy /= L;
    const px = -uy, py = ux;
    const P = (a, b) => `${r1(tip[0] - ux * a + px * b)},${r1(tip[1] - uy * a + py * b)}`;
    const sw = 'stroke-linejoin="round"';
    switch (type) {
      case 'arrow': return `<path d="M${P(0, 0)} L${P(12, 5.5)} L${P(9, 0)} L${P(12, -5.5)} Z" fill="${color}" stroke="${color}" stroke-width="1" ${sw}/>`;
      case 'triangle': return `<path d="M${P(0, 0)} L${P(15, 8)} L${P(15, -8)} Z" fill="${T.bg}" stroke="${color}" stroke-width="1.3" ${sw}/>`;
      case 'diamond': return `<path d="M${P(0, 0)} L${P(9, 5.5)} L${P(18, 0)} L${P(9, -5.5)} Z" fill="${T.bg}" stroke="${color}" stroke-width="1.3" ${sw}/>`;
      case 'diamondFilled': return `<path d="M${P(0, 0)} L${P(9, 5.5)} L${P(18, 0)} L${P(9, -5.5)} Z" fill="${color}" stroke="${color}" stroke-width="1.3" ${sw}/>`;
      case 'square': return `<path d="M${P(0, 4)} L${P(8, 4)} L${P(8, -4)} L${P(0, -4)} Z" fill="${T.bg}" stroke="${color}" stroke-width="1.3"/>`;
      case 'cross': return `<path d="M${P(4, 5)} L${P(12, -5)} M${P(4, -5)} L${P(12, 5)}" stroke="${color}" stroke-width="1.4"/>`;
      case 'circlePlus': {
        const c = [tip[0] - ux * 7, tip[1] - uy * 7];
        return `<circle cx="${r1(c[0])}" cy="${r1(c[1])}" r="7" fill="${T.bg}" stroke="${color}" stroke-width="1.3"/><path d="M${P(0, 0)} L${P(14, 0)} M${P(7, 7)} L${P(7, -7)}" stroke="${color}" stroke-width="1.2"/>`;
      }
      case 'exactlyOne': return `<path d="M${P(7, 7)} L${P(7, -7)} M${P(12, 7)} L${P(12, -7)}" stroke="${color}" stroke-width="1.3" fill="none"/>`;
      case 'zeroOrOne': {
        const c = [tip[0] - ux * 17, tip[1] - uy * 17];
        return `<path d="M${P(7, 7)} L${P(7, -7)}" stroke="${color}" stroke-width="1.3" fill="none"/><circle cx="${r1(c[0])}" cy="${r1(c[1])}" r="4.5" fill="${T.bg}" stroke="${color}" stroke-width="1.3"/>`;
      }
      case 'oneOrMany': return `<path d="M${P(12, 0)} L${P(0, 7)} M${P(12, 0)} L${P(0, 0)} M${P(12, 0)} L${P(0, -7)} M${P(16, 7)} L${P(16, -7)}" stroke="${color}" stroke-width="1.3" fill="none"/>`;
      case 'zeroOrMany': {
        const c = [tip[0] - ux * 20, tip[1] - uy * 20];
        return `<path d="M${P(12, 0)} L${P(0, 7)} M${P(12, 0)} L${P(0, 0)} M${P(12, 0)} L${P(0, -7)}" stroke="${color}" stroke-width="1.3" fill="none"/><circle cx="${r1(c[0])}" cy="${r1(c[1])}" r="4.5" fill="${T.bg}" stroke="${color}" stroke-width="1.3"/>`;
      }
      case 'crow': return `<path d="M${P(12, 0)} L${P(0, 7)} M${P(12, 0)} L${P(0, 0)} M${P(12, 0)} L${P(0, -7)}" stroke="${color}" stroke-width="1.3" fill="none"/>`;
      default: return '';
    }
  }

  function textLines(ls, cx, y0, font, fill, lh, anchor = 'middle') {
    return ls.map((l, i) => `<text x="${r1(cx)}" y="${r1(y0 + i * lh)}" text-anchor="${anchor}" style="font:${font}" fill="${fill}">${esc(l)}</text>`).join('');
  }

  function visIcon(v, x, y, T, isMethod) {
    const c = T.vis[v];
    const fill = isMethod ? c : 'none';
    switch (v) {
      case '+': return `<circle cx="${x}" cy="${y}" r="3.6" fill="${fill}" stroke="${c}" stroke-width="1.3"/>`;
      case '-': return `<rect x="${x - 3.4}" y="${y - 3.4}" width="6.8" height="6.8" fill="${fill}" stroke="${c}" stroke-width="1.3"/>`;
      case '#': return `<path d="M${x} ${y - 4.3} L${x + 4.3} ${y} L${x} ${y + 4.3} L${x - 4.3} ${y} Z" fill="${fill}" stroke="${c}" stroke-width="1.3"/>`;
      case '~': return `<path d="M${x} ${y - 4} L${x + 4.3} ${y + 3.5} L${x - 4.3} ${y + 3.5} Z" fill="${fill}" stroke="${c}" stroke-width="1.3"/>`;
    }
    return '';
  }

  function nodeSvg(n, s, p, T, opts, selected) {
    const x = p.x - s.w / 2, y = p.y - s.h / 2, w = s.w, h = s.h;
    const fill = n.color && /^#[0-9a-f]{3,8}$/i.test(n.color) ? n.color : n.color ? n.color.replace(/^#/, '') : T.fill;
    const st = selected ? T.accent : T.stroke;
    const sw = selected ? 2 : 1.2;
    let out = '';
    const k = n.kind;
    if (U.CLASSLIKE.includes(k)) {
      out += `<rect x="${r1(x)}" y="${r1(y)}" width="${w}" height="${h}" rx="5" fill="${fill}" stroke="none"/>`;
      out += `<path d="M${r1(x)} ${r1(y + s.headH)} V${r1(y + 5)} Q${r1(x)} ${r1(y)} ${r1(x + 5)} ${r1(y)} H${r1(x + w - 5)} Q${r1(x + w)} ${r1(y)} ${r1(x + w)} ${r1(y + 5)} V${r1(y + s.headH)} Z" fill="${n.color ? fill : T.head}"/>`;
      const italic = k === 'abstract' || k === 'interface';
      const font = italic ? F.nameI : F.name;
      const nameW = tw(s.name, font), stW = s.stereo ? tw(s.stereo, F.stereo) : 0;
      const block = (opts.hideCircle ? 0 : 30) + Math.max(nameW, stW);
      const bx = p.x - block / 2;
      const tx = bx + (opts.hideCircle ? 0 : 30) + Math.max(nameW, stW) / 2;
      if (!opts.hideCircle) {
        const L = CIRCLE_LETTER[k] || 'C';
        const cy = y + s.headH / 2;
        out += `<circle cx="${r1(bx + 10)}" cy="${r1(cy)}" r="10" fill="${T.circle[L] || T.circle.C}" stroke="${T.stroke}" stroke-width="0.9"/>`;
        out += `<text x="${r1(bx + 10)}" y="${r1(cy + 4.3)}" text-anchor="middle" style="font:700 12px ${SANS}" fill="#1c2128">${esc(L)}</text>`;
      }
      if (s.stereo) {
        out += `<text x="${r1(tx)}" y="${r1(y + 16)}" text-anchor="middle" style="font:${F.stereo}" fill="${T.sub}">${esc(s.stereo)}</text>`;
        out += `<text x="${r1(tx)}" y="${r1(y + 32)}" text-anchor="middle" style="font:${font}" fill="${T.ink}">${esc(s.name)}</text>`;
      } else {
        out += `<text x="${r1(tx)}" y="${r1(y + 19.5)}" text-anchor="middle" style="font:${font}" fill="${T.ink}">${esc(s.name)}</text>`;
      }
      let cy = y + s.headH;
      s.sections.forEach((sec, si) => {
        out += `<line x1="${r1(x)}" y1="${r1(cy)}" x2="${r1(x + w)}" y2="${r1(cy)}" stroke="${st}" stroke-width="1"/>`;
        sec.forEach((m, i) => {
          const ly = cy + 5 + i * LINE + LINE / 2;
          let mx = x + PADX;
          if (m.vis) { out += visIcon(m.vis, r1(mx + 3.5), r1(ly), T, m.method); mx += 16; }
          const deco = m.isStatic ? ' text-decoration="underline"' : '';
          const f = m.isAbstract ? `italic ${F.member}` : F.member;
          out += `<text x="${r1(mx)}" y="${r1(ly + 4.2)}" style="font:${f}" fill="${T.ink}"${deco}>${esc(m.text)}</text>`;
        });
        cy += s.secH[si];
      });
      out += `<rect x="${r1(x)}" y="${r1(y)}" width="${w}" height="${h}" rx="5" fill="none" stroke="${st}" stroke-width="${sw}"/>`;
    } else if (k === 'actor' || k === 'person') {
      const cx = p.x, t = y + 2;
      const c = selected ? T.accent : T.stroke;
      out += `<rect x="${r1(x)}" y="${r1(y)}" width="${w}" height="${h}" fill="transparent"/>`;
      out += `<circle cx="${r1(cx)}" cy="${r1(t + 9)}" r="8.5" fill="${fill}" stroke="${c}" stroke-width="1.5"/>`;
      out += `<path d="M${r1(cx)} ${r1(t + 18)} V${r1(t + 38)} M${r1(cx - 14)} ${r1(t + 25)} H${r1(cx + 14)} M${r1(cx)} ${r1(t + 38)} L${r1(cx - 11)} ${r1(t + 54)} M${r1(cx)} ${r1(t + 38)} L${r1(cx + 11)} ${r1(t + 54)}" stroke="${c}" stroke-width="1.5" fill="none" stroke-linecap="round"/>`;
      out += textLines(s.ls, cx, t + 72, F.label, T.ink, 16);
    } else if (k === 'usecase') {
      out += `<ellipse cx="${r1(p.x)}" cy="${r1(p.y)}" rx="${r1(w / 2)}" ry="${r1(h / 2)}" fill="${fill}" stroke="${st}" stroke-width="${sw}"/>`;
      let ty = p.y - (s.ls.length - 1) * 8 + 4.5;
      if (s.stereo) { out += `<text x="${r1(p.x)}" y="${r1(ty - 7)}" text-anchor="middle" style="font:${F.stereo}" fill="${T.sub}">${esc(s.stereo)}</text>`; ty += 7; }
      out += textLines(s.ls, p.x, ty, F.label, T.ink, 16);
    } else if (k.startsWith('chen-')) {
      const st = selected ? T.accent : T.stroke, sw2 = selected ? 2 : 1.2;
      const cx = p.x, cy = p.y;
      const text = (y, deco = '', dash = false) => {
        const t0 = `<text x="${r1(cx)}" y="${r1(y)}" text-anchor="middle" style="font:${F.label}" fill="${T.ink}"${deco}>${esc(s.ls[0])}</text>`;
        if (!dash) return t0;
        // partial key: dashed underline
        const w2 = tw(s.ls[0], F.label) / 2;
        return t0 + `<line x1="${r1(cx - w2)}" x2="${r1(cx + w2)}" y1="${r1(y + 3)}" y2="${r1(y + 3)}" stroke="${T.ink}" stroke-width="1" stroke-dasharray="3 2"/>`;
      };
      if (k === 'chen-entity') {
        out += `<rect x="${r1(x)}" y="${r1(y)}" width="${w}" height="${h}" rx="2" fill="${fill}" stroke="${st}" stroke-width="${sw2}"/>`;
        if (n.weak) out += `<rect x="${r1(x + 4)}" y="${r1(y + 4)}" width="${w - 8}" height="${h - 8}" rx="1" fill="none" stroke="${st}" stroke-width="1"/>`;
        out += text(cy + 4.5);
      } else if (k === 'chen-rel') {
        const dia = (i) => `M${r1(cx)} ${r1(y + i)} L${r1(x + w - i * 1.8)} ${r1(cy)} L${r1(cx)} ${r1(y + h - i)} L${r1(x + i * 1.8)} ${r1(cy)} Z`;
        out += `<path d="${dia(0)}" fill="${fill}" stroke="${st}" stroke-width="${sw2}" stroke-linejoin="round"/>`;
        if (n.identifying) out += `<path d="${dia(5)}" fill="none" stroke="${st}" stroke-width="1" stroke-linejoin="round"/>`;
        out += text(cy + 4.5);
      } else if (k === 'chen-attr') {
        out += `<ellipse cx="${r1(cx)}" cy="${r1(cy)}" rx="${r1(w / 2)}" ry="${r1(h / 2)}" fill="${fill}" stroke="${st}" stroke-width="${sw2}"${n.derived ? ' stroke-dasharray="5 4"' : ''}/>`;
        if (n.multi) out += `<ellipse cx="${r1(cx)}" cy="${r1(cy)}" rx="${r1(w / 2 - 4)}" ry="${r1(h / 2 - 4)}" fill="none" stroke="${st}" stroke-width="1"/>`;
        out += text(cy + 4.5, n.key ? ' text-decoration="underline"' : '', n.partialKey);
      } else {
        out += `<circle cx="${r1(cx)}" cy="${r1(cy)}" r="${r1(w / 2)}" fill="${fill}" stroke="${st}" stroke-width="${sw2}"/>`;
        out += `<text x="${r1(cx)}" y="${r1(cy + 4.5)}" text-anchor="middle" style="font:${F.label}" fill="${T.ink}">${esc(s.ls[0])}</text>`;
      }
    } else if (k === 'note') {
      const nf = n.color && /^#[0-9a-f]{3,8}$/i.test(n.color) ? n.color : T.noteFill;
      const c = 10;
      out += `<path d="M${r1(x)} ${r1(y)} H${r1(x + w - c)} L${r1(x + w)} ${r1(y + c)} V${r1(y + h)} H${r1(x)} Z" fill="${nf}" stroke="${selected ? T.accent : T.noteStroke}" stroke-width="${sw}" stroke-linejoin="round"/>`;
      out += `<path d="M${r1(x + w - c)} ${r1(y)} V${r1(y + c)} H${r1(x + w)}" fill="none" stroke="${selected ? T.accent : T.noteStroke}" stroke-width="1"/>`;
      out += textLines(s.ls, x + 12, y + 21, F.note, T.ink, 17, 'start');
    } else {
      // generic element (component, database, node, cloud, rectangle, …)
      let ty = p.y - (s.ls.length - 1) * 8.5 + 10;
      if (k === 'database') {
        const e = 8;
        out += `<path d="M${r1(x)} ${r1(y + e)} A${w / 2} ${e} 0 0 1 ${r1(x + w)} ${r1(y + e)} V${r1(y + h - e)} A${w / 2} ${e} 0 0 1 ${r1(x)} ${r1(y + h - e)} Z" fill="${fill}" stroke="${st}" stroke-width="${sw}"/>`;
        out += `<path d="M${r1(x)} ${r1(y + e)} A${w / 2} ${e} 0 0 0 ${r1(x + w)} ${r1(y + e)}" fill="none" stroke="${st}" stroke-width="${sw}"/>`;
        ty += 6;
      } else if (k === 'node') {
        const d = 8;
        out += `<path d="M${r1(x)} ${r1(y + d)} L${r1(x + d)} ${r1(y)} H${r1(x + w)} V${r1(y + h - d)} L${r1(x + w - d)} ${r1(y + h)} M${r1(x + w - d)} ${r1(y + d)} L${r1(x + w)} ${r1(y)}" fill="${T.head}" stroke="${st}" stroke-width="${sw}" stroke-linejoin="round"/>`;
        out += `<rect x="${r1(x)}" y="${r1(y + d)}" width="${w - d}" height="${h - d}" fill="${fill}" stroke="${st}" stroke-width="${sw}"/>`;
        ty += 4;
      } else if (k === 'cloud') {
        out += `<rect x="${r1(x)}" y="${r1(y)}" width="${w}" height="${h}" rx="${r1(h / 2)}" fill="${fill}" stroke="${st}" stroke-width="${sw}"/>`;
      } else if (k === 'folder' || k === 'file' || k === 'artifact') {
        const c = 10;
        out += `<path d="M${r1(x)} ${r1(y)} H${r1(x + w - c)} L${r1(x + w)} ${r1(y + c)} V${r1(y + h)} H${r1(x)} Z" fill="${fill}" stroke="${st}" stroke-width="${sw}" stroke-linejoin="round"/>`;
      } else {
        const rx = k === 'queue' || k === 'storage' ? 14 : k === 'card' ? 2 : 5;
        out += `<rect x="${r1(x)}" y="${r1(y)}" width="${w}" height="${h}" rx="${rx}" fill="${fill}" stroke="${st}" stroke-width="${sw}"/>`;
      }
      if (k === 'component') {
        const ix = x + w - 22, iy = y + 8;
        out += `<rect x="${r1(ix)}" y="${r1(iy)}" width="14" height="16" rx="1.5" fill="${fill}" stroke="${st}" stroke-width="1"/>`;
        out += `<rect x="${r1(ix - 4)}" y="${r1(iy + 3)}" width="8" height="3.5" fill="${fill}" stroke="${st}" stroke-width="1"/>`;
        out += `<rect x="${r1(ix - 4)}" y="${r1(iy + 9.5)}" width="8" height="3.5" fill="${fill}" stroke="${st}" stroke-width="1"/>`;
      }
      out += `<text x="${r1(p.x)}" y="${r1(ty - 16)}" text-anchor="middle" style="font:${F.stereo}" fill="${T.sub}">${esc(s.tag)}</text>`;
      out += textLines(s.ls, p.x, ty, F.name, T.ink, 17);
    }
    return out;
  }

  function groupSvg(g, b, T, selected) {
    const st = selected ? T.accent : T.groupStroke;
    const nameW = tw(g.display, F.group);
    const fill = g.color && /^#[0-9a-f]{3,8}$/i.test(g.color) ? g.color : T.groupFill;
    let out = '';
    if (g.kind === 'package' || g.kind === 'namespace') {
      const tabW = nameW + 22, tabH = 22;
      out += `<path d="M${r1(b.x)} ${r1(b.y + tabH)} V${r1(b.y + 3)} Q${r1(b.x)} ${r1(b.y)} ${r1(b.x + 3)} ${r1(b.y)} H${r1(b.x + tabW - 3)} Q${r1(b.x + tabW)} ${r1(b.y)} ${r1(b.x + tabW)} ${r1(b.y + 3)} V${r1(b.y + tabH)}" fill="${T.groupHead}" stroke="${st}" stroke-width="1.2"/>`;
      out += `<rect x="${r1(b.x)}" y="${r1(b.y + tabH)}" width="${r1(b.w)}" height="${r1(b.h - tabH)}" rx="3" fill="${fill}" stroke="${st}" stroke-width="${selected ? 2 : 1.2}"/>`;
      out += `<text x="${r1(b.x + 11)}" y="${r1(b.y + 15.5)}" style="font:${F.group}" fill="${T.ink}">${esc(g.display)}</text>`;
    } else {
      const rx = g.kind === 'cloud' ? 22 : 6;
      out += `<rect x="${r1(b.x)}" y="${r1(b.y)}" width="${r1(b.w)}" height="${r1(b.h)}" rx="${rx}" fill="${fill}" stroke="${st}" stroke-width="${selected ? 2 : 1.2}" ${g.kind === 'frame' ? '' : ''}/>`;
      out += `<text x="${r1(b.x + 12)}" y="${r1(b.y + 18)}" style="font:${F.group}" fill="${T.ink}">${esc(g.display)}</text>`;
      out += `<text x="${r1(b.x + 18 + nameW)}" y="${r1(b.y + 18)}" style="font:${F.stereo}" fill="${T.sub}">«${esc(g.stereo || g.kind)}»</text>`;
    }
    return out;
  }

  /* ---------- per-element rendering ----------
   * The canvas keeps one persistent <g> per element and only re-renders what changed:
   * nodes are drawn at their own origin and positioned with transform="translate(x y)",
   * so moving a node never rebuilds its markup. */

  // parallel arrows between the same pair fan out; the index depends only on the model
  function parallelIndex(model) {
    const out = new Map(), count = new Map();
    for (const e of model.edges) {
      if (e.hidden) continue;
      const pk = [e.from, e.to].sort().join('\u0000');
      const pi = count.get(pk) || 0;
      count.set(pk, pi + 1);
      out.set(e.idx, pi);
    }
    return out;
  }

  function nodeHtml(n, s, T, opts, selected) {
    return nodeSvg(n, s, { x: 0, y: 0 }, T, opts, selected);
  }

  function groupHtml(g, box, T, selected) {
    return groupSvg(g, box, T, selected);
  }

  /* ctx: { pos, sizes, gboxes, paths, T }. Returns { html, handles } or null when not drawable. */
  function edgeHtml(e, ctx, pi, sel, exporting) {
    const T = ctx.T;
    const geo = edgeGeometry(e, ctx.pos, ctx.sizes, ctx.gboxes, ctx.paths, pi);
    if (!geo) return null;
    const pts = geo.pts;
    const color = sel ? T.accent : e.color && /^#[0-9a-f]{3,8}$/i.test(e.color) ? e.color : e.noteLink ? T.noteStroke : T.line;
    const d = geo.self
      ? `M${r1(pts[0][0])} ${r1(pts[0][1])} C${r1(pts[1][0])} ${r1(pts[1][1])} ${r1(pts[2][0])} ${r1(pts[2][1])} ${r1(pts[2][0])} ${r1(pts[2][1] + 18)} S${r1(pts[3][0])} ${r1(pts[3][1])} ${r1(pts[4][0])} ${r1(pts[4][1])}`
      : 'M' + pts.map((p) => `${r1(p[0])} ${r1(p[1])}`).join(' L');
    let g = '';
    if (!exporting) g += `<path d="${d}" class="hit" stroke="transparent" stroke-width="14" fill="none"/>`;
    g += `<path d="${d}" fill="none" stroke="${color}" stroke-width="${e.total ? 2.8 : e.bold ? 2.4 : sel ? 1.8 : 1.25}" ${e.dashed ? 'stroke-dasharray="6 4"' : ''} stroke-linejoin="round"/>`;
    if (e.subset && !geo.self) {
      // ∪ at the middle of the line, opening toward the superset
      const [mx, my, a, b] = pointAtHalf(pts);
      const toSuper = e.superset === e.to ? [b[0] - a[0], b[1] - a[1]] : [a[0] - b[0], a[1] - b[1]];
      const L = Math.hypot(toSuper[0], toSuper[1]) || 1;
      const ux = toSuper[0] / L, uy = toSuper[1] / L, px = -uy, py = ux, R = 7;
      const P = (s1, s2) => `${r1(mx + ux * s1 + px * s2)} ${r1(my + uy * s1 + py * s2)}`;
      g += `<path d="M${P(R, R)} L${P(0, R)} A${R} ${R} 0 0 0 ${P(0, -R)} L${P(R, -R)}" fill="none" stroke="${color}" stroke-width="1.6"/>`;
    }
    const n = pts.length;
    const prevEnd = geo.self ? [pts[4][0] + 10, pts[4][1] - 10] : pts[n - 2];
    const prevStart = geo.self ? [pts[0][0] - 10, pts[0][1] - 10] : pts[1];
    g += head(e.rightHead, pts[n - 1], prevEnd, T, color);
    g += head(e.leftHead, pts[0], prevStart, T, color);

    const halo = `paint-order="stroke" stroke="${T.bg}" stroke-width="4" stroke-linejoin="round"`;
    const mult = (txt, a, b) => {
      let ux = b[0] - a[0], uy = b[1] - a[1];
      const L = Math.hypot(ux, uy) || 1; ux /= L; uy /= L;
      const x = a[0] + ux * 20 - uy * 11, y = a[1] + uy * 20 + ux * 11 + 4;
      return `<text x="${r1(x)}" y="${r1(y)}" text-anchor="middle" style="font:${F.small}" fill="${T.sub}" ${halo}>${esc(txt)}</text>`;
    };
    if (e.fromMult) g += mult(e.fromMult, pts[0], pts[1]);
    if (e.toMult) g += mult(e.toMult, pts[n - 1], pts[n - 2]);
    if (e.label) {
      const [mx, my] = geo.self ? [pts[2][0] + 6, pts[2][1] - 6] : pointAtHalf(pts);
      const ls = linesOf(e.label);
      g += ls.map((l, i) => `<text x="${r1(mx)}" y="${r1(my - (ls.length - 1) * 7.5 + i * 15 + 4)}" text-anchor="middle" style="font:${F.label}" fill="${T.ink}" ${halo}>${esc(l)}</text>`).join('');
    }
    let hs = '';
    if (!exporting && !geo.self) {
      // bend-point handles + midpoint handles for adding new bends
      geo.wps.forEach((p, i) => { hs += `<circle class="wp${sel ? ' on' : ''}" data-e="${e.idx}" data-wp="${i}" cx="${r1(p[0])}" cy="${r1(p[1])}" r="5" fill="${T.bg}" stroke="${T.accent}" stroke-width="1.6"/>`; });
      if (sel) {
        for (let i = 1; i < pts.length; i++) {
          const mx = (pts[i - 1][0] + pts[i][0]) / 2, my = (pts[i - 1][1] + pts[i][1]) / 2;
          if (Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]) < 30) continue;
          hs += `<circle class="mid" data-e="${e.idx}" data-mid="${i - 1}" cx="${r1(mx)}" cy="${r1(my)}" r="4" fill="${T.accent}" fill-opacity="0.35" stroke="${T.accent}" stroke-width="1"/>`;
        }
      }
    }
    return { html: g, handles: hs };
  }

  /* Whole scene as keyed parts, in paint order.
   * opts: { theme, selNodes:Set, selGroup, selEdge, exporting } */
  function sceneParts(model, sizes, pos, paths, o) {
    const T = THEMES[o.theme] || THEMES.light;
    const gboxes = groupBoxes(model, pos, sizes);
    const ctx = { pos, sizes, gboxes, paths, T };
    const pidx = parallelIndex(model);
    const groups = model.groups.filter((g) => gboxes.has(g.id))
      .sort((a, b) => gboxes.get(a.id).depth - gboxes.get(b.id).depth)
      .map((g) => {
        const sel = !o.exporting && o.selGroup === g.id;
        return { key: g.id, idx: g.idx, sel, html: groupHtml(g, gboxes.get(g.id), T, sel) };
      });
    const edges = [];
    for (const e of model.edges) {
      if (e.hidden) continue;
      const sel = !o.exporting && o.selEdge === e.idx;
      const r = edgeHtml(e, ctx, pidx.get(e.idx), sel, o.exporting);
      if (r) edges.push({ key: e.key, idx: e.idx, sel, html: r.html, handles: r.handles });
    }
    const nodes = [];
    for (const n of model.nodes) {
      const p = pos.get(n.id), s = sizes.get(n.id);
      if (!p) continue;
      const sel = !o.exporting && !!(o.selNodes && o.selNodes.has(n.id));
      nodes.push({ key: n.id, idx: n.idx, sel, x: p.x, y: p.y, html: nodeHtml(n, s, T, model.opts, sel) });
    }
    return { T, gboxes, ctx, pidx, groups, edges, nodes };
  }

  // single-string rendering (export; also handy for tests)
  function renderScene(model, sizes, pos, paths, o) {
    const P = sceneParts(model, sizes, pos, paths, o);
    const ex = o.exporting;
    let svg = '';
    for (const g of P.groups) svg += ex ? `<g>${g.html}</g>` : `<g class="grp" data-g="${g.idx}">${g.html}</g>`;
    for (const e of P.edges) svg += ex ? `<g>${e.html}</g>` : `<g class="edge${e.sel ? ' sel' : ''}" data-e="${e.idx}">${e.html}</g>`;
    for (const n of P.nodes) svg += `<g ${ex ? '' : `class="node${n.sel ? ' sel' : ''}" data-n="${n.idx}" `}transform="translate(${r1(n.x)} ${r1(n.y)})">${n.html}</g>`;
    if (!ex) for (const e of P.edges) svg += e.handles;
    return { svg, gboxes: P.gboxes, T: P.T };
  }

  function sceneBounds(model, sizes, pos, paths, gboxes) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const add = (a, b, c, d) => { x0 = Math.min(x0, a); y0 = Math.min(y0, b); x1 = Math.max(x1, c); y1 = Math.max(y1, d); };
    for (const n of model.nodes) { const p = pos.get(n.id), s = sizes.get(n.id); if (p) add(p.x - s.w / 2, p.y - s.h / 2, p.x + s.w / 2, p.y + s.h / 2); }
    for (const b of gboxes.values()) add(b.x, b.y, b.x + b.w, b.y + b.h);
    for (const pts of paths.values()) for (const p of pts) add(p[0] - 10, p[1] - 10, p[0] + 10, p[1] + 10);
    for (const e of model.edges) if (e.from === e.to) { const p = pos.get(e.from), s = sizes.get(e.from); if (p) add(p.x, p.y - s.h / 2 - 40, p.x + s.w / 2 + 44, p.y); }
    if (!isFinite(x0)) return { x: 0, y: 0, w: 100, h: 100 };
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }

  function exportSvg(model, sizes, pos, paths, theme) {
    const r = renderScene(model, sizes, pos, paths, { theme, exporting: true });
    const b = sceneBounds(model, sizes, pos, paths, r.gboxes);
    const M = 24;
    const x = Math.floor(b.x - M), y = Math.floor(b.y - M), w = Math.ceil(b.w + 2 * M), h = Math.ceil(b.h + 2 * M);
    return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${x} ${y} ${w} ${h}"><rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${r.T.bg}"/>${r.svg}</svg>`;
  }

  U.THEMES = THEMES;
  U.measure = measure;
  U.renderScene = renderScene;
  U.sceneParts = sceneParts;
  U.edgeHtml = edgeHtml;
  U.groupHtml = groupHtml;
  U.nodeHtml = nodeHtml;
  U.parallelIndex = parallelIndex;
  U.r1 = r1;
  U.sceneBounds = sceneBounds;
  U.exportSvg = exportSvg;
  U.groupBoxes = groupBoxes;
  U.esc = esc;
  U.textWidth = tw;
  U.FONTS = F;
})(U);
