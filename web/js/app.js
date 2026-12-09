/* Browser host: code editor + toolbar + files + history around the shared canvas. */
(function (U) {
  'use strict';
  const $ = (s) => document.querySelector(s);

  const store = {
    get(k, d) { try { const v = localStorage.getItem('umlgui.' + k); return v == null ? d : v; } catch (_) { return d; } },
    set(k, v) { try { localStorage.setItem('umlgui.' + k, v); } catch (_) { /* ignore */ } },
  };

  const H = { code: '', hist: [], fut: [], theme: 'light', fileHandle: null, fileName: 'diagram.puml' };

  // ---------- theme ----------
  const mq = window.matchMedia('(prefers-color-scheme: dark)');
  function applyTheme() {
    const pref = store.get('theme', 'auto');
    H.theme = pref === 'auto' ? (mq.matches ? 'dark' : 'light') : pref;
    document.documentElement.dataset.theme = H.theme;
    $('#btn-theme').title = `Theme: ${pref}`;
    if (canvas) canvas.redraw();
  }
  mq.addEventListener('change', applyTheme);

  const layoutNote = (s) => {
    let t = s.pinned ? `layout: ${s.pinned}/${s.total} pinned` : 'layout: auto';
    const tips = [];
    if (s.renamed && s.renamed.length) { t += ` · ${s.renamed.length} kept after rename`; tips.push(...s.renamed.map((r) => `"${r.from}" → "${r.to}": position carried over (saved on next drag)`)); }
    if (s.orphans && s.orphans.length) { t += ` · ${s.orphans.length} unused`; tips.push(...s.orphans.map((o) => `saved position for "${o}" matches nothing (dropped on next drag)`)); }
    return { text: t, tip: tips.join('\n') };
  };

  // ---------- canvas ----------
  let canvas = null;
  canvas = U.createCanvas({
    wrap: $('#canvas'),
    stage: $('#stage'),
    theme: () => H.theme,
    onCommit(code) { pushHistory(); setCode(code, false); },
    onSelectLine(ln) { editor.highlightLine(ln, true); },
    onReveal(ln) { jumpToLine(ln); },
    onZoom(k) { $('#zoom-label').textContent = Math.round(k * 100) + '%'; },
    onStatus(s) {
      editor.setErrors(s.errors.filter((e) => e.line != null));
      $('#st-count').textContent = `${s.nodes} element${s.nodes === 1 ? '' : 's'} · ${s.edges} relations`;
      const ln = layoutNote(s);
      $('#st-layout').textContent = ln.text;
      $('#st-layout').title = ln.tip;
      $('#st-layout').classList.toggle('attn', !!(s.orphans && s.orphans.length));
      const w = $('#st-warn');
      w.hidden = !s.errors.length;
      const incWarn = s.includes ? s.includes.warnings : [];
      w.hidden = !s.errors.length && !incWarn.length;
      w.textContent = [s.errors.length ? `${s.errors.length} ignored line${s.errors.length === 1 ? '' : 's'}` : '', incWarn.length ? `${incWarn.length} include issue${incWarn.length === 1 ? '' : 's'}` : ''].filter(Boolean).join(' · ');
      w.title = [...s.errors.map((e) => `line ${e.line}: ${e.msg}`), ...incWarn.map((x) => `line ${x.line}: ${x.msg}${x.unresolved ? ' (the web app can\'t read other files; use VS Code or the CLI)' : ''}`)].join('\n');
      w.onclick = () => { const first = s.errors[0] || incWarn[0]; if (first && first.line) jumpToLine(first.line); };
      $('#empty').hidden = s.total > 0;
      const fixable = s.errors.filter((e) => e.fixable === 'chen').length;
      $('#st-fix').hidden = !fixable;
      $('#st-fix').textContent = `Fix ${fixable} Chen syntax issue${fixable === 1 ? '' : 's'}`;
    },
  });

  // ---------- editor ----------
  let parseTimer = 0;
  const editor = new U.Editor($('#editor'), (v) => {
    H.code = v;
    store.set('code', v);
    clearTimeout(parseTimer);
    parseTimer = setTimeout(() => canvas.setCode(H.code, { expanded: expandInBrowser(H.code) }), 140);
  });
  const syncFromCursor = () => {
    const ln = editor.cursorLine();
    editor.highlightLine(canvas.selectLine(ln) ? ln : -1);
  };
  editor.ta.addEventListener('click', syncFromCursor);
  editor.ta.addEventListener('keyup', (e) => { if (/^(Arrow|Home|End|Page)/.test(e.key)) syncFromCursor(); });

  function setCode(code, render = true, fit = false) {
    H.code = code;
    editor.setValue(code);
    store.set('code', code);
    if (render) canvas.setCode(code, { fit, expanded: expandInBrowser(code) });
  }
  function jumpToLine(ln) {
    const ta = editor.ta;
    const lines = ta.value.split('\n');
    let off = 0;
    for (let i = 0; i < ln - 1 && i < lines.length; i++) off += lines[i].length + 1;
    editor.highlightLine(ln, true);
    ta.focus({ preventScroll: true });
    ta.setSelectionRange(off, off + (lines[ln - 1] || '').length);
  }

  // !define / !$vars work in the browser; !include can't (no file access) and shows as a warning
  function expandInBrowser(code) {
    return U.needsPreprocess(code) ? U.preprocess(code, { read: () => null }) : null;
  }

  // ---------- history (for canvas edits; the textarea keeps its own undo) ----------
  function pushHistory() {
    if (H.hist[H.hist.length - 1] !== H.code) H.hist.push(H.code);
    if (H.hist.length > 200) H.hist.shift();
    H.fut = [];
  }
  function undo() {
    if (!H.hist.length) return toast('Nothing to undo');
    H.fut.push(H.code);
    setCode(H.hist.pop());
  }
  function redo() {
    if (!H.fut.length) return;
    H.hist.push(H.code);
    setCode(H.fut.pop());
  }

  window.addEventListener('keydown', (ev) => {
    const mod = ev.ctrlKey || ev.metaKey;
    if (mod && ev.key.toLowerCase() === 's') { ev.preventDefault(); save(ev.shiftKey); return; }
    if (mod && ev.key.toLowerCase() === 'o') { ev.preventDefault(); $('#btn-open').click(); return; }
    if (document.activeElement === editor.ta || /^(SELECT|INPUT)$/.test(ev.target.tagName)) return;
    if (mod && ev.key.toLowerCase() === 'z') { ev.preventDefault(); if (ev.shiftKey) redo(); else undo(); return; }
    if (mod && ev.key.toLowerCase() === 'y') { ev.preventDefault(); redo(); }
  });

  // ---------- toolbar ----------
  $('#btn-fit').onclick = () => canvas.fit();
  $('#st-fix').onclick = () => { const r = U.fixChenSyntax(H.code); if (r.fixed) { pushHistory(); setCode(r.code); toast(`Fixed ${r.fixed} line${r.fixed === 1 ? '' : 's'}`); } };
  $('#btn-zin').onclick = () => canvas.zoomBy(1.2);
  $('#btn-zout').onclick = () => canvas.zoomBy(1 / 1.2);
  $('#zoom-label').onclick = () => canvas.zoomReset();
  $('#btn-undo').onclick = undo;
  $('#btn-redo').onclick = redo;
  const snapBtn = $('#btn-snap');
  let snap = store.get('snap', '1') === '1';
  const paintSnap = () => { snapBtn.setAttribute('aria-pressed', snap); canvas.setSnap(snap); };
  snapBtn.onclick = () => { snap = !snap; store.set('snap', snap ? '1' : '0'); paintSnap(); };
  paintSnap();
  let wheel = store.get('wheel', 'scroll');
  const paintWheel = () => { $('#btn-wheel').textContent = `Wheel: ${wheel}`; canvas.setWheelMode(wheel); };
  $('#btn-wheel').onclick = () => { wheel = wheel === 'zoom' ? 'scroll' : 'zoom'; store.set('wheel', wheel); paintWheel(); };
  paintWheel();
  $('#btn-auto').onclick = () => {
    pushHistory();
    setCode(U.stripLayout(H.code), true, true);
    toast('Auto-layout applied — drag anything to pin it again');
  };
  $('#btn-theme').onclick = () => {
    const order = ['auto', 'light', 'dark'];
    const cur = store.get('theme', 'auto');
    store.set('theme', order[(order.indexOf(cur) + 1) % 3]);
    applyTheme();
    toast('Theme: ' + store.get('theme', 'auto'));
  };

  const sel = $('#examples');
  for (const name of Object.keys(U.EXAMPLES)) { const o = document.createElement('option'); o.value = name; o.textContent = name; sel.appendChild(o); }
  sel.onchange = () => {
    if (!sel.value) return;
    pushHistory();
    H.fileHandle = null; H.fileName = 'diagram.puml'; paintFile();
    setCode(U.EXAMPLES[sel.value], true, true);
    sel.value = '';
  };

  // ---------- files ----------
  function paintFile() { $('#file-name').textContent = H.fileName; }
  async function openFile(file, handle) {
    const text = await file.text();
    pushHistory();
    H.fileHandle = handle || null; H.fileName = file.name; paintFile();
    setCode(text, true, true);
    toast('Opened ' + file.name);
  }
  $('#btn-open').onclick = async () => {
    if (window.showOpenFilePicker) {
      try {
        const [h] = await window.showOpenFilePicker({ types: [{ description: 'PlantUML', accept: { 'text/plain': ['.puml', '.plantuml', '.pu', '.uml', '.txt', '.wsd', '.iuml'] } }] });
        return openFile(await h.getFile(), h);
      } catch (e) { if (e.name === 'AbortError') return; }
    }
    $('#file-input').click();
  };
  $('#file-input').onchange = (e) => { const f = e.target.files[0]; if (f) openFile(f); e.target.value = ''; };
  async function save(asNew) {
    if (H.fileHandle && !asNew) {
      try {
        const w = await H.fileHandle.createWritable();
        await w.write(H.code); await w.close();
        return toast('Saved ' + H.fileName);
      } catch (e) { /* fall through */ }
    }
    if (window.showSaveFilePicker) {
      try {
        const h = await window.showSaveFilePicker({ suggestedName: H.fileName, types: [{ description: 'PlantUML', accept: { 'text/plain': ['.puml'] } }] });
        const w = await h.createWritable(); await w.write(H.code); await w.close();
        H.fileHandle = h; H.fileName = h.name; paintFile();
        return toast('Saved ' + H.fileName);
      } catch (e) { if (e.name === 'AbortError') return; }
    }
    download(H.fileName, new Blob([H.code], { type: 'text/plain' }));
  }
  $('#btn-save').onclick = () => save(false);
  function download(name, blob) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }
  const base = () => H.fileName.replace(/\.[^.]+$/, '') || 'diagram';
  $('#btn-svg').onclick = () => download(base() + '.svg', new Blob([canvas.exportSvg()], { type: 'image/svg+xml' }));
  $('#btn-png').onclick = () => canvas.exportPng().then((b) => download(base() + '.png', b), (e) => toast(e.message));
  $('#btn-copy').onclick = async () => {
    try { await navigator.clipboard.writeText(H.code); toast('PlantUML copied (layout comments included)'); }
    catch (_) { toast('Clipboard not available'); }
  };

  window.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); document.body.classList.add('dropping'); } });
  window.addEventListener('dragleave', (e) => { if (!e.relatedTarget) document.body.classList.remove('dropping'); });
  window.addEventListener('drop', (e) => {
    document.body.classList.remove('dropping');
    const f = e.dataTransfer.files[0];
    if (f) { e.preventDefault(); openFile(f); }
  });

  // ---------- splitter ----------
  const split = $('#splitter'), left = $('#left');
  const setW = (w) => { left.style.width = Math.max(240, Math.min(window.innerWidth - 300, w)) + 'px'; };
  setW(+store.get('split', Math.round(window.innerWidth * 0.36)));
  split.addEventListener('pointerdown', (e) => {
    split.setPointerCapture(e.pointerId);
    const move = (ev) => setW(ev.clientX);
    const up = () => { split.removeEventListener('pointermove', move); split.removeEventListener('pointerup', up); store.set('split', parseInt(left.style.width, 10)); };
    split.addEventListener('pointermove', move);
    split.addEventListener('pointerup', up);
  });

  let toastT = 0;
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg; t.classList.add('show');
    clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 1800);
  }

  // ---------- boot ----------
  applyTheme();
  const saved = store.get('code', null);
  (document.fonts ? document.fonts.ready : Promise.resolve()).then(() => {
    setCode(saved || U.EXAMPLES[Object.keys(U.EXAMPLES)[0]], true, true);
  });
})(window.U);
