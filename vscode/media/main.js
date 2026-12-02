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
    onReveal(line) { vscode.postMessage({ type: 'reveal', line }); },
    onZoom(k) { $('#b-zoom').textContent = Math.round(k * 100) + '%'; },
    onStatus(s) {
      $('#s-count').textContent = `${s.nodes} element${s.nodes === 1 ? '' : 's'} · ${s.edges} relations`;
      const ln = layoutNote(s);
      $('#s-layout').textContent = ln.text;
      $('#s-layout').title = ln.tip;
      $('#s-layout').classList.toggle('warn', !!(s.orphans && s.orphans.length));
      const w = $('#s-warn');
      w.textContent = s.errors.length ? `${s.errors.length} ignored line${s.errors.length === 1 ? '' : 's'}` : '';
      w.title = s.errors.map((e) => `line ${e.line}: ${e.msg}`).join('\n');
      if (styledOn) refreshStyled();
    },
  });

  let pending = null, timer = 0, current = '';
  function receive(text, fit) {
    current = text;
    if (fit) { canvas.setCode(text, { fit: true }); return; }
    pending = text;
    clearTimeout(timer);
    timer = setTimeout(() => { canvas.setCode(pending); pending = null; }, 90);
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
      case 'init':
        Object.assign(ui, m.state || {}, vscode.getState() || {});
        paintSnap();
        paintWheel();
        receive(m.text, true);
        break;
      case 'update': if (m.text !== current) receive(m.text, false); break;
      case 'cursor': if (!pending) canvas.selectLine(m.line); break;
      case 'styled': {
        const msg = $('#styled-msg');
        if (m.error) { msg.textContent = m.error; break; }
        msg.textContent = m.report && m.report.unmatched && m.report.unmatched.length ? `Not placed: ${m.report.unmatched.join(', ')}` : '';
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
  $('#b-auto').onclick = () => { const t = U.stripLayout(current); if (t !== current) { vscode.postMessage({ type: 'edit', text: t }); receive(t, true); } };
  $('#b-zin').onclick = () => canvas.zoomBy(1.2);
  $('#b-zout').onclick = () => canvas.zoomBy(1 / 1.2);
  $('#b-zoom').onclick = () => canvas.zoomReset();
  $('#b-fit').onclick = () => canvas.fit();
  $('#b-src').onclick = () => vscode.postMessage({ type: 'showSource' });
  $('#b-export').onclick = () => vscode.postMessage({ type: 'export' });
  $('#b-styled').onclick = () => setStyled(!styledOn);
  paintSnap();
  paintWheel();

  vscode.postMessage({ type: 'ready' });
})();
