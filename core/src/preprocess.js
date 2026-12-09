/* PlantUML preprocessor (the common subset), with a source map.
 *
 *   U.preprocess(mainText, { read(target, fromPath) -> {path, text} | null, mainPath })
 *     -> { text, map: [{file, line}], files: [path], warnings: [{file, line, msg}], needsPlantuml }
 *
 * Handles !include / !include_once / !include_many (with file!N / file!ID diagram selectors),
 * !includesub file!NAME with !startsub/!endsub, !define (plain and function-like), !definelong,
 * !undef, !$var = value, !ifdef / !ifndef / !else / !endif.
 *
 * Anything it can't evaluate (procedures, functions, loops, !if expressions, <stdlib> or URL
 * includes) sets needsPlantuml: hosts that have PlantUML then use `plantuml -preproc` instead
 * (see U.mapPreprocessed). `map[i]` says where expanded line i+1 came from: file null = main file.
 */
(function (U) {
  'use strict';

  const MAX_DEPTH = 24;

  // split a file into its @startuml…@enduml blocks (whole file if it has none)
  function diagramBlocks(text) {
    const lines = text.replace(/\r/g, '').split('\n');
    const blocks = [];
    let cur = null;
    lines.forEach((l, i) => {
      const t = l.trim();
      const m = t.match(/^@start\w+(?:\s*\(\s*id\s*=\s*([^)]+)\))?/i);
      if (m) { cur = { id: m[1] ? m[1].trim() : null, lines: [] }; return; }
      if (/^@end\w+/i.test(t)) { if (cur) blocks.push(cur); cur = null; return; }
      if (cur) cur.lines.push({ text: l, line: i + 1 });
    });
    if (!blocks.length) return [{ id: null, lines: lines.map((text, i) => ({ text, line: i + 1 })) }];
    return blocks;
  }

  function subBlock(text, name) {
    const lines = text.replace(/\r/g, '').split('\n');
    const out = [];
    let on = false;
    lines.forEach((l, i) => {
      const t = l.trim();
      const s = t.match(/^!startsub\s+(\S+)/i);
      if (s) { if (s[1] === name) on = true; return; }
      if (/^!endsub\b/i.test(t)) { on = false; return; }
      if (on) out.push({ text: l, line: i + 1 });
    });
    return out;
  }

  function splitArgs(s) {
    const out = [];
    let depth = 0, q = null, cur = '';
    for (const ch of s) {
      if (q) { cur += ch; if (ch === q) q = null; continue; }
      if (ch === '"' || ch === "'") { q = ch; cur += ch; continue; }
      if (ch === '(') depth++;
      if (ch === ')') depth--;
      if (ch === ',' && depth === 0) { out.push(cur.trim()); cur = ''; continue; }
      cur += ch;
    }
    if (cur.trim() || out.length) out.push(cur.trim());
    return out;
  }
  const unquote = (v) => { const t = v.trim(); return /^"(.*)"$/.test(t) || /^'(.*)'$/.test(t) ? t.slice(1, -1) : t; };
  const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  function preprocess(mainText, opts = {}) {
    const read = opts.read || (() => null);
    const out = [];
    const map = [];
    const files = [];
    const warnings = [];
    const included = new Set();
    const macros = new Map(); // name -> { params: [..] | null, body }
    const vars = new Map();   // $name -> value
    let needsPlantuml = false;
    const need = (file, line, msg) => { needsPlantuml = true; warnings.push({ file, line, msg }); };

    function substitute(line) {
      if (!macros.size && !vars.size) return line;
      let s = line;
      for (let pass = 0; pass < 8; pass++) {
        const before = s;
        for (const [name, m] of macros) {
          if (m.params) {
            const re = new RegExp(`\\b${escRe(name)}\\s*\\(`, 'g');
            let mm;
            while ((mm = re.exec(s))) {
              // find the matching ")"
              let depth = 1, i = mm.index + mm[0].length, q = null;
              for (; i < s.length && depth; i++) {
                const ch = s[i];
                if (q) { if (ch === q) q = null; continue; }
                if (ch === '"' || ch === "'") q = ch;
                else if (ch === '(') depth++;
                else if (ch === ')') depth--;
              }
              if (depth) break;
              const args = splitArgs(s.slice(mm.index + mm[0].length, i - 1));
              let body = m.body;
              m.params.forEach((p, k) => { body = body.replace(new RegExp(`\\b${escRe(p)}\\b`, 'g'), args[k] != null ? unquote(args[k]) : ''); });
              s = s.slice(0, mm.index) + body + s.slice(i);
              re.lastIndex = mm.index + body.length;
            }
          } else {
            s = s.replace(new RegExp(`\\b${escRe(name)}\\b`, 'g'), m.body);
          }
        }
        for (const [name, v] of vars) s = s.split(name).join(v);
        if (s === before) break;
      }
      return s;
    }

    // conditionals: stack of { active, taken }
    const cond = [];
    const active = () => cond.every((c) => c.active);

    function emit(text, file, line) { out.push(text); map.push({ file, line }); }

    function run(lines, file, depth) {
      for (let k = 0; k < lines.length; k++) {
        const { text, line } = lines[k];
        const t = text.trim();
        let m;

        // conditionals first (they decide whether anything else runs)
        if ((m = t.match(/^!(ifdef|ifndef)\s+(\$?\w+)/i))) {
          const def = macros.has(m[2]) || vars.has(m[2].startsWith('$') ? m[2] : '$' + m[2]);
          cond.push({ active: m[1].toLowerCase() === 'ifdef' ? def : !def });
          continue;
        }
        if (/^!if\b/i.test(t)) { need(file, line, '!if expression'); cond.push({ active: true, guess: true }); continue; }
        if (/^!elseif\b/i.test(t)) { if (cond.length) cond[cond.length - 1].active = false; continue; }
        if (/^!else\b/i.test(t)) { if (cond.length) { const c = cond[cond.length - 1]; c.active = c.guess ? false : !c.active; } continue; }
        if (/^!endif\b/i.test(t)) { cond.pop(); continue; }
        if (!active()) continue;

        // blocks we can't evaluate: skip the body
        if ((m = t.match(/^!(?:unquoted\s+)?(procedure|function)\b/i)) || /^!(foreach|while)\b/i.test(t)) {
          const kind = m ? m[1].toLowerCase() : t.match(/^!(\w+)/)[1].toLowerCase();
          const end = { procedure: /^!end\s*procedure\b/i, function: /^!end\s*function\b/i, foreach: /^!end\s*for\b/i, while: /^!end\s*while\b/i }[kind];
          need(file, line, `!${kind}`);
          while (k + 1 < lines.length && !end.test(lines[k + 1].text.trim())) k++;
          k++;
          continue;
        }
        if ((m = t.match(/^!definelong\s+(\w+)(?:\(([^)]*)\))?/i))) {
          const body = [];
          while (k + 1 < lines.length && !/^!enddefinelong\b/i.test(lines[k + 1].text.trim())) body.push(lines[++k].text);
          k++;
          macros.set(m[1], { params: m[2] != null ? splitArgs(m[2]) : null, body: body.join('\n') });
          continue;
        }
        if ((m = t.match(/^!define\s+(\w+)(?:\(([^)]*)\))?(?:\s+(.*))?$/i))) {
          macros.set(m[1], { params: m[2] != null ? splitArgs(m[2]) : null, body: m[3] || '' });
          continue;
        }
        if ((m = t.match(/^!undef\s+(\w+)/i))) { macros.delete(m[1]); continue; }
        if ((m = t.match(/^!(?:global\s+|local\s+)?(\$\w+)\s*(\?)?=\s*(.*)$/i))) {
          const v = m[3].trim();
          if (!/^("[^"]*"|'[^']*'|-?\d+(\.\d+)?|[\w.-]+)$/.test(v)) need(file, line, `expression in ${m[1]}`);
          if (!(m[2] && vars.has(m[1]))) vars.set(m[1], unquote(substitute(v)));
          continue;
        }

        // includes
        if ((m = t.match(/^!(include(?:_many|_once)?|includesub|includeurl)\s+(.+?)\s*$/i))) {
          const kind = m[1].toLowerCase();
          const arg = substitute(m[2]);
          if (kind === 'includeurl' || /^<.*>$/.test(arg) || /^https?:/i.test(arg)) {
            need(file, line, `${kind} ${arg}`);
            continue;
          }
          if (depth >= MAX_DEPTH) { warnings.push({ file, line, msg: 'includes nested too deeply' }); continue; }
          const bang = arg.lastIndexOf('!');
          const target = bang > 0 ? arg.slice(0, bang) : arg;
          const selector = bang > 0 ? arg.slice(bang + 1) : null;
          const got = read(target, file || opts.mainPath || null);
          if (!got) { warnings.push({ file, line, msg: `include not found: ${target}`, unresolved: true }); continue; }
          if (!files.includes(got.path)) files.push(got.path);
          let body;
          if (kind === 'includesub') {
            if (!selector) { warnings.push({ file, line, msg: '!includesub needs file!NAME' }); continue; }
            body = subBlock(got.text, selector);
          } else {
            // matches PlantUML 1.2026: !include and !include_many include every time; !include_once once
            if (kind === 'include_once' && included.has(got.path)) continue;
            included.add(got.path);
            // "file!N" (0-based index) or "file!ID" (@startuml(id=ID)) picks a diagram, as documented and as
            // PlantUML 1.2024 does. (1.2026.8 ignores selectors and always takes the first diagram.)
            const blocks = diagramBlocks(got.text);
            let b = blocks[0];
            if (selector != null) b = /^\d+$/.test(selector) ? blocks[+selector] : blocks.find((x) => x.id === selector);
            if (!b) { warnings.push({ file, line, msg: `no diagram "${selector}" in ${target}` }); continue; }
            body = b.lines;
          }
          run(body, got.path, depth + 1);
          continue;
        }
        if (/^!(startsub|endsub)\b/i.test(t)) continue;
        if (/^!(theme|pragma|assert|log|dump_memory|import|option)\b/i.test(t)) { emit(text, file, line); continue; }
        if (/^!\w/.test(t)) { need(file, line, t.split(/\s/)[0]); continue; }

        // a call to a procedure we skipped, e.g. "$svc(x)" or "Person(...)" from a stdlib
        const sub = substitute(text);
        for (const piece of sub.split('\n')) emit(piece, file, line);
      }
    }

    const lines = mainText.replace(/\r/g, '').split('\n').map((text, i) => ({ text, line: i + 1 }));
    run(lines, null, 0);
    return { text: out.join('\n'), map, files, warnings, needsPlantuml, mode: 'builtin' };
  }

  /* Source map for `plantuml -preproc` output. `ref` is either the main file's text or, better, the
   * built-in expansion ({text, map}): PlantUML's lines are matched in order against it, so lines
   * from includes and macro calls keep their file/line; unmatched lines are marked generated. */
  function mapPreprocessed(expandedText, ref) {
    const refLines = typeof ref === 'string' ? ref.replace(/\r/g, '').split('\n') : ref.text.split('\n');
    const refMap = typeof ref === 'string' ? refLines.map((_, i) => ({ file: null, line: i + 1 })) : ref.map;
    const norm = (t) => t.trim().replace(/\s+/g, ' ');
    const keys = refLines.map(norm);
    const map = [];
    let cursor = 0;
    for (const l of expandedText.replace(/\r/g, '').split('\n')) {
      const t = norm(l);
      let hit = -1;
      if (t) for (let i = cursor; i < keys.length; i++) if (keys[i] === t) { hit = i; break; }
      if (hit >= 0) { map.push(refMap[hit]); cursor = hit + 1; }
      else map.push({ file: '(generated)', line: null });
    }
    return map;
  }

  U.preprocess = preprocess;
  U.mapPreprocessed = mapPreprocessed;
  U.needsPreprocess = (text) => /^\s*!/m.test(text);
})(U);
