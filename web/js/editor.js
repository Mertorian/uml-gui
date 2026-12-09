/* Lightweight code editor: textarea + highlighted <pre> overlay + gutter. */
(function (U) {
  'use strict';
  const KW = /\b(abstract|class|interface|enum|annotation|entity|struct|protocol|exception|record|relationship|package|namespace|actor|usecase|component|database|node|cloud|frame|folder|rectangle|artifact|storage|queue|card|file|agent|person|boundary|control|collections|hexagon|stack|note|end|endnote|of|left|right|top|bottom|as|extends|implements|skinparam|hide|show|title|direction|to|together|empty|members|methods|fields|circle)\b/;
  const TOKEN = new RegExp([
    String.raw`(@start\w+|@end\w+)`,
    String.raw`("[^"]*")`,
    String.raw`(<<[^>]*>>)`,
    String.raw`((?:\|o|\|\||\}o|\}\||<\||[<*#}+])?[-.=]{2,}(?:\[[^\]]*\])?(?:[a-z]+[-.=]+)?(?:o\||\|\||o\{|\|\{|\|>|[>*#{+])?|(?:<\||<)[-.]|[-.](?:\|>|>))`,
    String.raw`(\{(?:static|abstract|classifier|field|method)\}|[{}])`,
    String.raw`(#[0-9A-Fa-f]{3,8}\b|#[A-Za-z]+)`,
    KW.source,
    String.raw`(\([^)]*\)|:[^:\s][^:]*:)`,
  ].join('|'), 'g');
  const CLS = ['kw2', 'str', 'stereo', 'arrow', 'brace', 'color', 'kw', 'ref'];

  function hlLine(line) {
    const t = line.trim();
    if (t.startsWith("'")) {
      const cls = /^'\s*(@pos|@path|── layout)/.test(t) ? 'layout' : 'comment';
      return `<span class="${cls}">${U.esc(line)}</span>`;
    }
    let out = '', last = 0, m;
    TOKEN.lastIndex = 0;
    while ((m = TOKEN.exec(line))) {
      if (m.index === TOKEN.lastIndex) TOKEN.lastIndex++;
      let gi = 1;
      while (gi < m.length && m[gi] === undefined) gi++;
      out += U.esc(line.slice(last, m.index)) + `<span class="${CLS[gi - 1] || ''}">${U.esc(m[0])}</span>`;
      last = m.index + m[0].length;
    }
    return out + U.esc(line.slice(last));
  }

  function Editor(root, onChange) {
    this.ta = root.querySelector('textarea');
    this.pre = root.querySelector('pre');
    this.gutter = root.querySelector('.gutter');
    this.onChange = onChange;
    this.errors = new Map();
    this.hl = -1;
    const ta = this.ta;
    ta.addEventListener('input', () => { this.paint(); this.onChange(ta.value); });
    ta.addEventListener('scroll', () => this.sync());
    ta.addEventListener('keydown', (e) => {
      if (e.key === 'Tab' && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        const s = ta.selectionStart, en = ta.selectionEnd;
        ta.setRangeText('  ', s, en, 'end');
        ta.dispatchEvent(new Event('input'));
      } else if (e.key === 'Enter') {
        // keep indentation
        const s = ta.selectionStart;
        const lineStart = ta.value.lastIndexOf('\n', s - 1) + 1;
        const indent = ta.value.slice(lineStart, s).match(/^\s*/)[0];
        const extra = /\{\s*$/.test(ta.value.slice(lineStart, s)) ? '  ' : '';
        if (indent || extra) {
          e.preventDefault();
          ta.setRangeText('\n' + indent + extra, s, ta.selectionEnd, 'end');
          ta.dispatchEvent(new Event('input'));
        }
      }
    });
  }

  Editor.prototype.paint = function () {
    const lines = this.ta.value.split('\n');
    let html = '', gut = '';
    for (let i = 0; i < lines.length; i++) {
      const ln = i + 1;
      const err = this.errors.get(ln);
      const cls = (err ? ' err' : '') + (ln === this.hl ? ' hl' : '');
      html += `<div class="l${cls}">${hlLine(lines[i]) || ' '}</div>`;
      gut += `<div class="${cls}"${err ? ` title="${U.esc(err)}"` : ''}>${ln}</div>`;
    }
    this.pre.innerHTML = html + '<div class="l"> </div><div class="l"> </div><div class="l"> </div>';
    this.gutter.firstElementChild.innerHTML = gut;
    this.sync();
  };

  Editor.prototype.sync = function () {
    this.pre.scrollTop = this.ta.scrollTop;
    this.pre.scrollLeft = this.ta.scrollLeft;
    this.gutter.firstElementChild.style.transform = `translateY(${-this.ta.scrollTop}px)`;
  };

  Editor.prototype.setValue = function (v) {
    const ta = this.ta;
    if (ta.value === v) return;
    const s = ta.selectionStart, e = ta.selectionEnd, st = ta.scrollTop;
    ta.value = v;
    ta.selectionStart = Math.min(s, v.length);
    ta.selectionEnd = Math.min(e, v.length);
    ta.scrollTop = st;
    this.paint();
  };

  Editor.prototype.setErrors = function (errs) {
    this.errors = new Map(errs.map((e) => [e.line, e.msg]));
    this.paint();
  };

  Editor.prototype.highlightLine = function (ln, reveal) {
    if (this.hl === ln) return;
    this.hl = ln;
    this.paint();
    if (reveal && ln > 0) {
      const lh = 20, top = (ln - 1) * lh, ta = this.ta;
      if (top < ta.scrollTop + 20 || top > ta.scrollTop + ta.clientHeight - 60) {
        ta.scrollTop = Math.max(0, top - ta.clientHeight / 3);
        this.sync();
      }
    }
  };

  Editor.prototype.cursorLine = function () {
    return this.ta.value.slice(0, this.ta.selectionStart).split('\n').length;
  };

  U.Editor = Editor;
})(window.U);
