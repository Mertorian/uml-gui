'use strict';
const vscode = require('vscode');
const path = require('path');
const U = require('./media/vendor/umlcore.js');
const xmldom = require('./lib/xmldom');
const { renderStyled } = require('./lib/styled.js');

const VIEW_TYPE = 'umlgui.layoutEditor';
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

function plantumlOpts(doc) {
  const cfg = vscode.workspace.getConfiguration('umlgui', doc.uri);
  return { command: cfg.get('plantumlCommand') || '', jar: cfg.get('plantumlJar') || '', cwd: doc.uri.scheme === 'file' ? path.dirname(doc.uri.fsPath) : undefined };
}

async function styledSvg(doc) {
  return vscode.window.withProgress({ location: vscode.ProgressLocation.Window, title: 'UML GUI: running PlantUML…' }, () =>
    renderStyled(U, xmldom, doc.getText(), plantumlOpts(doc)));
}

function nativeSvg(doc, theme = 'light') {
  return U.renderNativeSvg(doc.getText(), theme);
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
      if (r.report.unmatched && r.report.unmatched.length) {
        vscode.window.showWarningMessage(`UML GUI: couldn't place ${r.report.unmatched.length} PlantUML element(s): ${r.report.unmatched.slice(0, 5).join(', ')}`);
      }
    } else svg = nativeSvg(doc);
    const data = /\.png$/i.test(target.path) ? await rasterize(doc, svg) : Buffer.from(svg, 'utf8');
    await vscode.workspace.fs.writeFile(target, data);
    const pick = await vscode.window.showInformationMessage(`Exported ${path.basename(target.fsPath)}`, 'Open');
    if (pick === 'Open') vscode.commands.executeCommand('vscode.open', target);
  } catch (e) {
    vscode.window.showErrorMessage('UML GUI export failed: ' + e.message);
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
    const sendDoc = () => post({ type: 'update', text: doc.getText() });
    let lastSelLine = -1;

    const subs = [
      vscode.workspace.onDidChangeTextDocument((e) => { if (e.document.uri.toString() === key && e.contentChanges.length) sendDoc(); }),
      vscode.window.onDidChangeTextEditorSelection((e) => {
        if (e.textEditor.document.uri.toString() !== key) return;
        const ln = e.selections[0].active.line + 1;
        if (ln !== lastSelLine) { lastSelLine = ln; post({ type: 'cursor', line: ln }); }
      }),
      panel.onDidChangeViewState(() => { if (panel.active) activePanelDoc = doc; }),
      panel.webview.onDidReceiveMessage(async (m) => {
        switch (m.type) {
          case 'ready': post({ type: 'init', text: doc.getText(), state: this.context.workspaceState.get('umlgui.ui', {}) }); break;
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
            } catch (e) { post({ type: 'styled', error: e.message }); }
            break;
          }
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
<div class="status"><span id="s-count"></span><span id="s-layout"></span><span id="s-warn" class="warn"></span><span class="grow"></span><span class="hint">Right-drag or Space-drag to pan · wheel scrolls, Ctrl+wheel zooms · dbl-click a box to jump to code</span></div>
<script nonce="${nonce}" src="${u('vendor', 'umlcore.js')}"></script>
<script nonce="${nonce}" src="${u('canvas.js')}"></script>
<script nonce="${nonce}" src="${u('main.js')}"></script>
</body></html>`;
}

function deactivate() {}
module.exports = { activate, deactivate, _html: html };
