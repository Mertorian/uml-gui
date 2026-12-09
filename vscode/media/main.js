/* VS Code webview host for the shared canvas. The TextDocument is the source of truth:
 * we render whatever VS Code sends, and send edits back (VS Code handles undo/save/git). */
(function () {
  'use strict';
  const vscode = acquireVsCodeApi();
  const $ = (s) => document.querySelector(s);
  const ui = Object.assign({ snap: true, wheel: 'scroll' }, vscode.getState() || {});
  const saveUi = () => { vscode.setState(ui); vscode.postMessage({ type: 'uiState', state: ui }); };

  const themeOf = () => (document.body.classList.contains('vscode-dark') || document.body.classList.contains('vscode-high-contrast')) && !document.body.classList.contains('vscode-high-contrast-light') ? 'dark' : 'light';
  let theme = themeOf();
  new MutationObserver(() => { const t = themeOf(); if (t !== theme) { theme = t; canvas.redraw(); } }).observe(document.body, { attributes: true, attributeFilter: ['class'] });

  const layoutNote = (s) => {
    let t = s.pinned ? `layout: ${s.pinned}/${s.total} pinned` : 'layout: auto';
    const tips = [];
    if (s.renamed && s.renamed.length) { t += ` · ${s.renamed.length} kept after rename`; tips.push(...s.renamed.map((r) => `"${r.from}" → "${r.to}": position carried over (saved on next drag)`)); }
    if (s.orphans && s.orphans.length) { t += ` · ${s.orphans.length} unused`; tips.push(...s.orphans.map((o) => `saved position for "${o}" matches nothing (dropped on next drag)`)); }
    return { text: t, tip: tips.join('\n') };
  };

  const canvas = U.createCanvas({
    wrap: $('#canvas'),
    stage: $('#stage'),
    theme: () => theme,
    onCommit(code) { vscode.postMessage({ type: 'edit', text: code }); },
    onSelectLine(line) { vscode.postMessage({ type: 'select', line }); },
    onReveal(line, origin) { vscode.postMessage({ type: 'reveal', line, origin }); },
    onZoom(k) { $('#b-zoom').textContent = Math.round(k * 100) + '%'; },
    onStatus(s) {
      $('#s-count').textContent = `${s.nodes} element${s.nodes === 1 ? '' : 's'} · ${s.edges} relations`;
      const ln = layoutNote(s);
      $('#s-layout').textContent = ln.text;
      $('#s-layout').title = ln.tip;
      $('#s-layout').classList.toggle('warn', !!(s.orphans && s.orphans.length));
      const base = (f) => String(f).split(/[\\/]/).pop();
      const where = (e) => (e.line != null ? `line ${e.line}` : e.origin && e.origin.file ? `${base(e.origin.file)}:${e.origin.line || '?'}` : 'generated');
      const inc = s.includes;
      const incWarn = inc ? inc.warnings : [];
      const w = $('#s-warn');
      const parts = [];
      if (s.errors.length) parts.push(`${s.errors.length} ignored line${s.errors.length === 1 ? '' : 's'}`);
      if (incWarn.length) parts.push(`${incWarn.length} include issue${incWarn.length === 1 ? '' : 's'}`);
      w.textContent = parts.join(' · ');
      w.title = [
        ...s.errors.map((e) => `${where(e)}: ${e.msg}`),
        ...incWarn.map((x) => `${x.file ? base(x.file) : 'this file'}${x.line ? ':' + x.line : ''}: ${x.msg}`),
      ].join('\n');
      const fixable = s.errors.filter((e) => e.fixable === 'chen').length;
      $('#s-fix').hidden = !fixable;
      $('#s-fix').textContent = `Fix ${fixable} Chen syntax issue${fixable === 1 ? '' : 's'}`;
      $('#s-inc').textContent = s.external ? `+${s.external} from ${inc && inc.files.length === 1 ? base(inc.files[0]) : `${inc ? inc.files.length : 0} includes`}${inc && inc.mode === 'plantuml' ? ' (via PlantUML)' : ''}` : '';
      $('#s-inc').title = inc ? inc.files.join('\n') : '';
      if (styledOn) refreshStyled();
    },
  });

  let pending = null, timer = 0, current = '';
  // m: { text, expanded?, textOnly? }
  function receive(m, fit) {
    current = m.text;
    $('#s-busy').textContent = m.busy ? 'expanding includes with PlantUML…' : '';
    if (m.textOnly) { canvas.setCode(m.text, { textOnly: true }); return; }
    const o = m.expanded === undefined ? {} : { expanded: m.expanded };  // undefined = keep the current expansion
    if (fit) { clearTimeout(timer); pending = null; canvas.setCode(m.text, { ...o, fit: true }); return; }
    pending = { text: m.text, o };
    clearTimeout(timer);
    timer = setTimeout(() => { const p = pending; pending = null; canvas.setCode(p.text, p.o); }, 90);
  }

  // ---------- PlantUML-styled preview ----------
  let styledOn = false, styledTimer = 0, styledSeq = 0;
  function refreshStyled() {
    clearTimeout(styledTimer);
    styledTimer = setTimeout(() => { $('#styled-msg').textContent = 'Running PlantUML…'; vscode.postMessage({ type: 'styledPreview', seq: ++styledSeq }); }, 400);
  }
  function setStyled(on) {
    styledOn = on;
    $('#b-styled').setAttribute('aria-pressed', on);
    $('#styled').hidden = !on;
    $('#canvas').hidden = on;
    if (on) refreshStyled();
  }

  window.addEventListener('message', async (ev) => {
    const m = ev.data;
    switch (m.type) {
      case 'ui':
        Object.assign(ui, m.state || {}, vscode.getState() || {});
        paintSnap();
        paintWheel();
        break;
      case 'init': receive(m, true); break;
      case 'update': receive(m, false); break;
      case 'cursor': if (!pending) canvas.selectLine(m.line); break;
      case 'styled': {
        const msg = $('#styled-msg');
        if (m.error) {
          msg.textContent = '';
          const box = document.createElement('div');
          box.className = 'styled-error';
          const lines = m.error.split('\n');
          const h = document.createElement('strong'); h.textContent = lines[0];
          const pre = document.createElement('div'); pre.className = 'tried'; pre.textContent = lines.slice(1).join('\n');
          const help = document.createElement('p');
          help.textContent = m.notFound
            ? 'Install the PlantUML extension (it bundles plantuml.jar) plus Java, or point UML GUI at PlantUML in the settings. A PlantUML server can be configured as a fallback.'
            : '';
          const btn = document.createElement('button'); btn.textContent = 'Open UML GUI settings'; btn.onclick = () => vscode.postMessage({ type: 'openSettings' });
          box.append(h, pre, help, btn);
          $('#styled-inner').replaceChildren(box);
          break;
        }
        const r = m.report || {};
        const notes = [];
        if (r.error) notes.push(r.error);
        if (r.unmatched && r.unmatched.length) notes.push(`Not placed: ${r.unmatched.join(', ')}`);
        if (r.via) notes.push(`Rendered with ${r.via}${r.format === 'legacy' ? ' (older SVG format)' : ''}`);
        msg.textContent = notes.join(' · ');
        const img = new Image();
        img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(m.svg);
        img.alt = 'PlantUML-styled preview';
        $('#styled-inner').replaceChildren(img);
        break;
      }
      case 'rasterize': {
        try {
          const blob = await rasterize(m.svg, m.scale || 2);
          const buf = new Uint8Array(await blob.arrayBuffer());
          let bin = '';
          for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
          vscode.postMessage({ type: 'rasterized', id: m.id, base64: btoa(bin) });
        } catch (e) { vscode.postMessage({ type: 'rasterized', id: m.id, error: e.message }); }
        break;
      }
      default: break;
    }
  });

  function rasterize(svg, scale) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
        const c = document.createElement('canvas');
        c.width = Math.ceil(w * scale); c.height = Math.ceil(h * scale);
        const g = c.getContext('2d'); g.scale(scale, scale); g.drawImage(img, 0, 0, w, h);
        c.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG encoding failed'))), 'image/png');
      };
      img.onerror = () => reject(new Error('SVG could not be rasterised'));
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    });
  }

  // ---------- toolbar ----------
  const paintSnap = () => { $('#b-snap').setAttribute('aria-pressed', ui.snap); canvas.setSnap(ui.snap); };
  $('#b-snap').onclick = () => { ui.snap = !ui.snap; paintSnap(); saveUi(); };
  const paintWheel = () => { $('#b-wheel').textContent = `Wheel: ${ui.wheel}`; canvas.setWheelMode(ui.wheel); };
  $('#b-wheel').onclick = () => { ui.wheel = ui.wheel === 'zoom' ? 'scroll' : 'zoom'; paintWheel(); saveUi(); };
  $('#b-auto').onclick = () => { const t = U.stripLayout(current); if (t !== current) { vscode.postMessage({ type: 'edit', text: t }); receive({ text: t }, true); } };
  $('#b-zin').onclick = () => canvas.zoomBy(1.2);
  $('#b-zout').onclick = () => canvas.zoomBy(1 / 1.2);
  $('#b-zoom').onclick = () => canvas.zoomReset();
  $('#b-fit').onclick = () => canvas.fit();
  $('#b-src').onclick = () => vscode.postMessage({ type: 'showSource' });
  $('#b-export').onclick = () => vscode.postMessage({ type: 'export' });
  $('#b-styled').onclick = () => setStyled(!styledOn);
  $('#s-fix').onclick = () => { const r = U.fixChenSyntax(current); if (r.fixed) { vscode.postMessage({ type: 'edit', text: r.code }); receive({ text: r.code }, false); } };
  paintSnap();
  paintWheel();

  vscode.postMessage({ type: 'ready' });
})();
