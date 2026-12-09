'use strict';
const vscode = require('vscode');
const path = require('path');
const U = require('./media/vendor/umlcore.js');
const xmldom = require('./lib/xmldom');
const { renderStyled, expand, fileReader } = require('./lib/styled.js');

const VIEW_TYPE = 'umlgui.layoutEditor';
let channel = null;
const output = () => (channel = channel || vscode.window.createOutputChannel('UML GUI'));
const log = (msg) => output().appendLine(`[${new Date().toLocaleTimeString()}] ${msg}`);
const panels = new Map(); // document uri -> Set<WebviewPanel>
let activePanelDoc = null;

function activate(context) {
  context.subscriptions.push(
    vscode.window.registerCustomEditorProvider(VIEW_TYPE, new LayoutEditorProvider(context), {
      webviewOptions: { retainContextWhenHidden: true },
      supportsMultipleEditorsPerDocument: true,
    }),
    vscode.commands.registerCommand('umlgui.openToSide', async (uri) => {
      const target = uri instanceof vscode.Uri ? uri : currentUri();
      if (!target) return vscode.window.showWarningMessage('Open a .puml file first.');
      await vscode.commands.executeCommand('vscode.openWith', target, VIEW_TYPE, { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true });
    }),
    vscode.commands.registerCommand('umlgui.exportPlantuml', (uri) => withDoc(uri, (doc) => exportFlow(doc, 'plantuml'))),
    vscode.commands.registerCommand('umlgui.exportNative', (uri) => withDoc(uri, (doc) => exportFlow(doc, 'native'))),
    vscode.commands.registerCommand('umlgui.autoLayout', (uri) => withDoc(uri, (doc) => replaceText(doc, U.stripLayout(doc.getText())))),
  );
}

function currentUri() {
  const ed = vscode.window.activeTextEditor;
  if (ed) return ed.document.uri;
  return activePanelDoc ? activePanelDoc.uri : undefined;
}
async function withDoc(uri, fn) {
  const target = uri instanceof vscode.Uri ? uri : currentUri();
  if (!target) return vscode.window.showWarningMessage('Open a .puml file first.');
  return fn(await vscode.workspace.openTextDocument(target));
}

/** Apply new text as a minimal edit (common prefix/suffix kept) so cursors don't jump. */
async function replaceText(doc, next) {
  const cur = doc.getText();
  if (cur === next) return true;
  let a = 0;
  const max = Math.min(cur.length, next.length);
  while (a < max && cur.charCodeAt(a) === next.charCodeAt(a)) a++;
  let b = 0;
  while (b < max - a && cur.charCodeAt(cur.length - 1 - b) === next.charCodeAt(next.length - 1 - b)) b++;
  const edit = new vscode.WorkspaceEdit();
  edit.replace(doc.uri, new vscode.Range(doc.positionAt(a), doc.positionAt(cur.length - b)), next.slice(a, next.length - b));
  return vscode.workspace.applyEdit(edit);
}

/* PlantUML jars shipped inside installed PlantUML extensions (jebbs.plantuml bundles one, forks too).
 * jebbs first; within the same publisher, newer extension versions first. */
function bundledJars() {
  const fs = require('fs');
  const found = [];
  for (const ext of vscode.extensions.all) {
    if (ext.id === 'mertorian.uml-gui') continue;
    const conf = [].concat((ext.packageJSON.contributes || {}).configuration || []);
    const looksLikePlantuml = /plantuml/i.test(ext.id) || conf.some((c) => c && c.properties && c.properties['plantuml.jar']);
    if (!looksLikePlantuml) continue;
    const jar = path.join(ext.extensionPath, 'plantuml.jar');
    if (fs.existsSync(jar)) found.push({ id: ext.id, version: ext.packageJSON.version || '0', jar });
  }
  const rank = (x) => (x.id === 'jebbs.plantuml' ? 0 : 1);
  return found.sort((a, b) => rank(a) - rank(b) || b.version.localeCompare(a.version, undefined, { numeric: true }));
}

function plantumlOpts(doc) {
  const cfg = vscode.workspace.getConfiguration('umlgui', doc.uri);
  const pcfg = vscode.workspace.getConfiguration('plantuml', doc.uri);   // the PlantUML extension's settings
  const isFile = doc.uri.scheme === 'file';
  const folder = vscode.workspace.getWorkspaceFolder(doc.uri);
  const abs = (p) => (path.isAbsolute(p) || !folder ? p : path.join(folder.uri.fsPath, p));
  const includePaths = [...(cfg.get('includePaths') || []), ...(pcfg.get('includepaths') || [])].map(abs);
  // reuse the PlantUML extension's Java setup: java path, JVM args, jar args, custom jar
  const java = cfg.get('java') || pcfg.get('java') || 'java';
  const javaArgs = pcfg.get('commandArgs') || [];
  const jarArgs = pcfg.get('jarArgs') || [];
  const viaJava = (label, jar) => ({ label, jar, cmd: [java, ...javaArgs, '-jar', jar, ...jarArgs] });
  const preferred = pcfg.get('jar') ? [viaJava('PlantUML extension › Jar', abs(pcfg.get('jar')))] : [];
  const fallback = bundledJars().map((b) => viaJava(`plantuml.jar bundled with ${b.id}`, b.jar));
  // a server is only ever used when the user configured one (here, or the PlantUML extension's server mode)
  const server = cfg.get('plantumlServer') || (pcfg.get('render') === 'PlantUMLServer' ? pcfg.get('server') || '' : '');
  return {
    command: cfg.get('plantumlCommand') || '',
    jar: cfg.get('plantumlJar') ? abs(cfg.get('plantumlJar')) : '',
    java,
    preferred,
    fallback,
    server,
    cwd: isFile ? path.dirname(doc.uri.fsPath) : undefined,
    mainPath: isFile ? doc.uri.fsPath : undefined,
    includePaths,
    // included files that are open with unsaved edits: use the editor text
    overlay: (p) => { const d = vscode.workspace.textDocuments.find((x) => x.uri.scheme === 'file' && x.uri.fsPath === p); return d ? d.getText() : null; },
  };
}

async function styledSvg(doc) {
  return vscode.window.withProgress({ location: vscode.ProgressLocation.Window, title: 'UML GUI: running PlantUML…' }, () =>
    renderStyled(U, xmldom, doc.getText(), plantumlOpts(doc)));
}

async function nativeSvg(doc, theme = 'light') {
  const text = doc.getText();
  return U.renderNativeSvg(text, theme, await expand(U, text, plantumlOpts(doc)));
}

/** Rasterise via any open layout panel for this document (the webview has a canvas). */
function rasterize(doc, svg) {
  const set = panels.get(doc.uri.toString());
  const panel = set && [...set][0];
  if (!panel) return Promise.reject(new Error('PNG export needs the layout editor open for this file (it does the rasterising). SVG works without it.'));
  return new Promise((resolve, reject) => {
    const id = Math.random().toString(36).slice(2);
    const sub = panel.webview.onDidReceiveMessage((m) => {
      if (m.type !== 'rasterized' || m.id !== id) return;
      sub.dispose();
      if (m.error) reject(new Error(m.error)); else resolve(Buffer.from(m.base64, 'base64'));
    });
    panel.webview.postMessage({ type: 'rasterize', id, svg, scale: 2 });
  });
}

async function exportFlow(doc, engine) {
  const base = doc.uri.scheme === 'file' ? doc.uri.fsPath.replace(/\.[^./\\]+$/, '') : 'diagram';
  const target = await vscode.window.showSaveDialog({
    defaultUri: vscode.Uri.file(base + '.svg'),
    filters: { 'SVG image': ['svg'], 'PNG image': ['png'] },
    title: engine === 'plantuml' ? 'Export with PlantUML styling' : 'Export UML GUI rendering',
  });
  if (!target) return;
  try {
    let svg;
    if (engine === 'plantuml') {
      const r = await styledSvg(doc);
      svg = r.svg;
      log(`exported with ${r.report.via || 'PlantUML'}${r.report.format === 'legacy' ? ' (older SVG format)' : ''}`);
      if (r.report.error) vscode.window.showWarningMessage(`UML GUI: ${r.report.error}`);
      if (r.report.unmatched && r.report.unmatched.length) {
        vscode.window.showWarningMessage(`UML GUI: couldn't place ${r.report.unmatched.length} PlantUML element(s): ${r.report.unmatched.slice(0, 5).join(', ')}`);
      }
    } else svg = await nativeSvg(doc);
    const data = /\.png$/i.test(target.path) ? await rasterize(doc, svg) : Buffer.from(svg, 'utf8');
    await vscode.workspace.fs.writeFile(target, data);
    const pick = await vscode.window.showInformationMessage(`Exported ${path.basename(target.fsPath)}`, 'Open');
    if (pick === 'Open') vscode.commands.executeCommand('vscode.open', target);
  } catch (e) {
    log(e.message);
    const first = e.message.split('\n')[0];
    const pick = await vscode.window.showErrorMessage(`UML GUI export failed: ${first}`, ...(e.notFound ? ['Open Settings'] : []), 'Show Details');
    if (pick === 'Open Settings') vscode.commands.executeCommand('workbench.action.openSettings', '@ext:mertorian.uml-gui');
    if (pick === 'Show Details') output().show(true);
  }
}

class LayoutEditorProvider {
  constructor(context) { this.context = context; }

  resolveCustomTextEditor(doc, panel) {
    const key = doc.uri.toString();
    if (!panels.has(key)) panels.set(key, new Set());
    panels.get(key).add(panel);
    const media = vscode.Uri.joinPath(this.context.extensionUri, 'media');
    panel.webview.options = { enableScripts: true, localResourceRoots: [media] };
    panel.webview.html = html(panel.webview, media);

    const post = (m) => panel.webview.postMessage(m);
    let lastSelLine = -1;

    /* Send the document plus its include expansion. The built-in preprocessor is synchronous and
     * fast; if the file needs PlantUML's preprocessor (procedures, stdlib, …) we send the text first
     * (so drags write into current code) and the expansion when PlantUML is done. */
    let includeFiles = [], seq = 0, slowTimer = 0;
    const expansionNow = (type) => {
      const text = doc.getText();
      const mySeq = ++seq;
      clearTimeout(slowTimer);
      if (!U.needsPreprocess(text)) { includeFiles = []; post({ type, text, expanded: null }); return; }
      const opts = plantumlOpts(doc);
      const pre = U.preprocess(text, { read: fileReader(opts), mainPath: opts.mainPath });
      includeFiles = pre.files;
      if (!pre.needsPlantuml) { post({ type, text, expanded: pre }); return; }
      post(type === 'init' ? { type, text, expanded: pre } : { type, text, textOnly: true, busy: true });
      slowTimer = setTimeout(async () => {
        const exp = await expand(U, text, opts).catch(() => pre);
        if (mySeq === seq) { includeFiles = exp ? exp.files : []; post({ type: 'update', text, expanded: exp }); }
      }, type === 'init' ? 0 : 450);
    };
    const sendDoc = () => expansionNow('update');
    const touchesIncludes = (uri) => uri.scheme === 'file' && includeFiles.includes(uri.fsPath);
    const watcher = vscode.workspace.createFileSystemWatcher('**/*');

    const subs = [
      vscode.workspace.onDidChangeTextDocument((e) => {
        if (!e.contentChanges.length) return;
        if (e.document.uri.toString() === key || touchesIncludes(e.document.uri)) sendDoc();
      }),
      watcher,
      watcher.onDidChange((uri) => { if (touchesIncludes(uri)) sendDoc(); }),
      watcher.onDidCreate(() => { if (includeFiles.length || U.needsPreprocess(doc.getText())) sendDoc(); }),
      vscode.window.onDidChangeTextEditorSelection((e) => {
        if (e.textEditor.document.uri.toString() !== key) return;
        const ln = e.selections[0].active.line + 1;
        if (ln !== lastSelLine) { lastSelLine = ln; post({ type: 'cursor', line: ln }); }
      }),
      panel.onDidChangeViewState(() => { if (panel.active) activePanelDoc = doc; }),
      panel.webview.onDidReceiveMessage(async (m) => {
        switch (m.type) {
          case 'ready': post({ type: 'ui', state: this.context.workspaceState.get('umlgui.ui', {}) }); expansionNow('init'); break;
          case 'edit': await replaceText(doc, m.text); break;
          case 'select': {
            if (m.line < 1) break;
            lastSelLine = m.line;
            const ed = vscode.window.visibleTextEditors.find((x) => x.document.uri.toString() === key);
            if (ed) {
              const line = doc.lineAt(Math.min(m.line - 1, doc.lineCount - 1));
              ed.selection = new vscode.Selection(line.range.start, line.range.start);
              ed.revealRange(line.range, vscode.TextEditorRevealType.InCenterIfOutsideViewport);
            }
            break;
          }
          case 'reveal': {
            if (m.origin && m.origin.file && path.isAbsolute(m.origin.file)) {
              const other = await vscode.workspace.openTextDocument(vscode.Uri.file(m.origin.file));
              const ed = await vscode.window.showTextDocument(other, { viewColumn: findTextColumn(key) || vscode.ViewColumn.Beside, preserveFocus: false });
              const l = other.lineAt(Math.min(Math.max((m.origin.line || 1) - 1, 0), other.lineCount - 1));
              ed.selection = new vscode.Selection(l.range.start, l.range.end);
              ed.revealRange(l.range, vscode.TextEditorRevealType.InCenter);
              break;
            }
            if (m.line < 1) break;
            const line = doc.lineAt(Math.min(Math.max(m.line - 1, 0), doc.lineCount - 1));
            const ed = await vscode.window.showTextDocument(doc, { viewColumn: findTextColumn(key) || vscode.ViewColumn.Beside, preserveFocus: false });
            ed.selection = new vscode.Selection(line.range.start, line.range.end);
            ed.revealRange(line.range, vscode.TextEditorRevealType.InCenter);
            break;
          }
          case 'showSource': await vscode.window.showTextDocument(doc, { viewColumn: findTextColumn(key) || vscode.ViewColumn.Beside }); break;
          case 'export': {
            const pick = m.engine ? { engine: m.engine } : await vscode.window.showQuickPick([
              { label: 'PlantUML styling', description: 'real PlantUML render, your layout applied (needs PlantUML)', engine: 'plantuml' },
              { label: 'UML GUI rendering', description: 'exactly what the canvas shows', engine: 'native' },
            ], { title: 'Export diagram' });
            if (pick) await exportFlow(doc, pick.engine);
            break;
          }
          case 'styledPreview': {
            try {
              const r = await styledSvg(doc);
              post({ type: 'styled', svg: r.svg, report: r.report });
            } catch (e) { log(e.message); post({ type: 'styled', error: e.message, notFound: !!e.notFound }); }
            break;
          }
          case 'openSettings': vscode.commands.executeCommand('workbench.action.openSettings', '@ext:mertorian.uml-gui'); break;
          case 'uiState': this.context.workspaceState.update('umlgui.ui', m.state); break;
          default: break;
        }
      }),
    ];
    panel.onDidDispose(() => {
      subs.forEach((s) => s.dispose());
      panels.get(key).delete(panel);
      if (activePanelDoc === doc) activePanelDoc = null;
    });
  }
}

function findTextColumn(key) {
  const ed = vscode.window.visibleTextEditors.find((x) => x.document.uri.toString() === key);
  return ed && ed.viewColumn;
}

function html(webview, media) {
  const u = (...p) => webview.asWebviewUri(vscode.Uri.joinPath(media, ...p));
  const nonce = [...Array(24)].map(() => 'abcdefghijklmnopqrstuvwxyz0123456789'[Math.floor(Math.random() * 36)]).join('');
  return `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${webview.cspSource} data: blob:; style-src ${webview.cspSource} 'unsafe-inline'; font-src ${webview.cspSource}; script-src 'nonce-${nonce}';">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="${u('vendor', 'fonts.css')}">
<link rel="stylesheet" href="${u('canvas.css')}">
<link rel="stylesheet" href="${u('webview.css')}">
</head><body>
<div class="toolbar" role="toolbar">
  <button id="b-auto" title="Forget manual positions and auto-arrange">Auto-layout</button>
  <button id="b-snap" class="toggle" title="Snap to grid (hold Alt to move freely)">Snap</button>
  <button id="b-wheel" title="What the mouse wheel does (Ctrl+wheel always zooms)">Wheel: scroll</button>
  <span class="sep"></span>
  <button id="b-zout" class="icon" title="Zoom out">−</button>
  <button id="b-zoom" class="zl" title="Reset to 100%">100%</button>
  <button id="b-zin" class="icon" title="Zoom in">+</button>
  <button id="b-fit" title="Fit (F)">Fit</button>
  <span class="sep"></span>
  <button id="b-styled" class="toggle" title="Preview the export with real PlantUML styling (read-only)">PlantUML view</button>
  <span class="grow"></span>
  <button id="b-src" title="Show the PlantUML source beside">Source</button>
  <button id="b-export" class="primary" title="Export with PlantUML styling">Export…</button>
</div>
<div id="canvas" class="uml-canvas"><svg id="stage" class="uml-stage" tabindex="0" aria-label="Diagram canvas"></svg></div>
<div id="styled" hidden><div id="styled-inner"></div><div id="styled-msg"></div></div>
<div class="status"><span id="s-count"></span><span id="s-inc"></span><span id="s-layout"></span><span id="s-warn" class="warn"></span><span id="s-busy"></span><button id="s-fix" class="fix" hidden title="Rewrite into Chen syntax PlantUML accepts (keeps your layout)">Fix Chen syntax</button><span class="grow"></span><span class="hint">Right-drag or Space-drag to pan · wheel scrolls, Ctrl+wheel zooms · dbl-click a box to jump to code</span></div>
<script nonce="${nonce}" src="${u('vendor', 'umlcore.js')}"></script>
<script nonce="${nonce}" src="${u('canvas.js')}"></script>
<script nonce="${nonce}" src="${u('main.js')}"></script>
</body></html>`;
}

function deactivate() {}
module.exports = { activate, deactivate, _html: html, _plantumlOpts: plantumlOpts };
