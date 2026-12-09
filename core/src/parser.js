/* PlantUML subset parser: class / component / use-case / deployment-ish diagrams.
 * Produces a model of nodes, groups (packages etc.), edges, and the GUI layout
 * stored in comment directives:  ' @pos <id> <x> <y>   and   ' @path <edgeKey> x,y x,y ...
 */
(function (U) {
  'use strict';

  const W = String.raw`[\w$À-￿]`;
  const NAME = String.raw`"[^"]+"|\([^)]+\)|:[^:]+:|[A-Za-z_$À-￿]${W}*(?:\.${W}+)*`;
  const ARROW = String.raw`(?:\|o|\|\||\}o|\}\||<\||[<*o#x+}^])?[-.=]+(?:\[[^\]]*\])?(?:[a-z]+[-.=]+)?(?:\[[^\]]*\])?[-.=]*(?:o\||\|\||o\{|\|\{|\|>|[>*o#x+{^])?`;

  const REL = new RegExp(String.raw`^(${NAME})\s*(?:"([^"]*)"\s*)?(${ARROW})\s*(?:"([^"]*)"\s*)?(${NAME})\s*(?::\s*(.*))?$`);

  const CLASSLIKE = ['class', 'abstract', 'interface', 'enum', 'annotation', 'entity', 'struct', 'protocol', 'exception', 'record'];
  const CONTAINERS = ['package', 'namespace', 'node', 'cloud', 'frame', 'folder', 'rectangle', 'database', 'component', 'card', 'storage', 'artifact', 'stack', 'hexagon'];
  const KW = String.raw`(abstract\s+class|abstract|class|interface|enum|annotation|entity|struct|protocol|exception|record|actor|usecase|component|database|node|cloud|frame|folder|rectangle|artifact|storage|queue|card|file|agent|person|boundary|control|collections|hexagon|stack|package|namespace)`;
  const DECL = new RegExp(String.raw`^${KW}\s+(${NAME})(?:\s*<(?!<)([^>]*)>)?(?:\s+as\s+(${NAME}))?\s*(<<.+?>>)?\s*(#\w+)?\s*(?:(extends|implements)\s+(.+?))?\s*(\{)?\s*(\})?\s*$`, 'i');
  const MEMBER = new RegExp(String.raw`^(${NAME})\s*:\s*(.+)$`);
  const NOTE_OF = new RegExp(String.raw`^note\s+(left|right|top|bottom)(?:\s+of\s+(${NAME}))?\s*(#\w+)?\s*(?::\s*(.*))?$`, 'i');
  const NOTE_FLOAT = /^note\s+"([^"]*)"\s+as\s+(\w+)\s*(#\w+)?\s*$/i;
  const NOTE_AS = /^note\s+as\s+(\w+)\s*(#\w+)?\s*$/i;
  const POS = /^'\s*@pos\s+("[^"]*"|\S+)\s+(-?[\d.]+)\s+(-?[\d.]+)/;
  const PATH = /^'\s*@path\s+("[^"]*"|\S+)\s+(.*)$/;

  const LEFT_HEAD = { '|o': 'zeroOrOne', '||': 'exactlyOne', '}o': 'zeroOrMany', '}|': 'oneOrMany', '<': 'arrow', '<|': 'triangle', '^': 'triangle', '*': 'diamondFilled', 'o': 'diamond', '#': 'square', 'x': 'cross', '+': 'circlePlus', '}': 'crow' };
  const RIGHT_HEAD = { 'o|': 'zeroOrOne', '||': 'exactlyOne', 'o{': 'zeroOrMany', '|{': 'oneOrMany', '>': 'arrow', '|>': 'triangle', '^': 'triangle', '*': 'diamondFilled', 'o': 'diamond', '#': 'square', 'x': 'cross', '+': 'circlePlus', '{': 'crow' };

  const unq = (s) => (s && s[0] === '"' ? s.slice(1, -1) : s);

  function parseArrow(raw) {
    const out = { color: null, hidden: false, bold: false, dashed: false, dir: null };
    let a = raw.replace(/\[([^\]]*)\]/g, (m, c) => {
      const cm = c.match(/#\w+/);
      if (cm) out.color = cm[0];
      if (/hidden/i.test(c)) out.hidden = true;
      if (/dashed|dotted/i.test(c)) out.dashed = true;
      if (/bold|thickness/i.test(c)) out.bold = true;
      return '';
    });
    const m = a.match(/^(\|o|\|\||\}o|\}\||<\||[<*o#x+}^])?(.*?)(o\||\|\||o\{|\|\{|\|>|[>*o#x+{^])?$/);
    const mid = m[2];
    const word = mid.match(/[a-z]+/i);
    if (word) {
      const w = word[0].toLowerCase()[0];
      out.dir = { u: 'up', d: 'down', l: 'left', r: 'right' }[w] || null;
    }
    if (mid.includes('.')) out.dashed = true;
    if (mid.includes('=')) out.bold = true;
    out.leftHead = m[1] ? LEFT_HEAD[m[1]] : null;
    out.rightHead = m[3] ? RIGHT_HEAD[m[3]] : null;
    // single dash/dot arrows (A -> B) are "short" in PlantUML: horizontal by default
    out.short = mid.replace(/[a-z]/gi, '').length === 1 && !out.dir;
    return out;
  }

  function keyInfo(raw) {
    if (raw[0] === '"') { const d = raw.slice(1, -1); return { key: d, display: d.replace(/\\n/g, '\n'), hint: null }; }
    if (raw[0] === '(') { const d = raw.slice(1, -1).trim(); return { key: '(' + d + ')', display: d.replace(/\\n/g, '\n'), hint: 'usecase' }; }
    if (raw[0] === ':') { const d = raw.slice(1, -1).trim(); return { key: ':' + d + ':', display: d.replace(/\\n/g, '\n'), hint: 'actor' }; }
    return { key: raw, display: raw, hint: null };
  }

  /* opts.map:          source map from U.preprocess (expanded line -> {file, line}); elements then get
   *                    .line = line in the main file (null if not from it) and .origin = {file, line}.
   * opts.layoutSource: the main file's text: the saved layout is read from there only. */
  function parse(src, opts = {}) {
    const lines = src.replace(/\r/g, '').split('\n');
    const model = {
      nodes: [], groups: [], edges: [], errors: [],
      layout: { pos: {}, path: {}, posOrder: [] },
      opts: { lr: false, hideEmptyFields: false, hideEmptyMethods: false, hideCircle: false },
      type: /^\s*@startchen\b/im.test(src) ? 'chen' : 'uml',
    };
    const chenStack = []; // owners of the attributes being read: entity / relationship / composite attribute
    const byId = new Map();
    const lookup = new Map();
    const groupById = new Map();
    const stack = []; // {type:'group', g} | {type:'class', node} | {type:'ignore'}
    let blockComment = false, note = null, skip = null, lastNode = null, noteN = 0;

    const curGroup = () => {
      for (let i = stack.length - 1; i >= 0; i--) if (stack[i].type === 'group') return stack[i].g.id;
      return null;
    };
    const register = (key, id) => { if (!lookup.has(key)) lookup.set(key, id); };

    // PlantUML rule: once an element has an alias ("as X"), only the alias refers to it;
    // using its display name elsewhere creates a separate element.
    function addNode(id, kind, display, line, aliased = false) {
      const n = { id, kind, display, stereo: null, color: null, generic: null, members: [], group: curGroup(), line, idx: model.nodes.length };
      model.nodes.push(n);
      byId.set(id, n);
      register(id, id);
      if (!aliased) {
        if (kind === 'usecase') register('(' + display + ')', id);
        if (kind === 'actor') register(':' + display + ':', id);
        register(display, id);
      }
      return n;
    }

    // resolve a name used in a relation (creates implicit nodes)
    function resolve(raw, line) {
      const k = keyInfo(raw);
      const id = lookup.get(k.key) || (k.hint ? null : null);
      if (id && byId.has(id)) return id;
      if (groupById.has(k.key)) return k.key;
      if (k.hint) {
        const alt = lookup.get(k.display);
        if (alt && byId.has(alt) && byId.get(alt).kind === k.hint) return alt;
      }
      // "(Login)" / ":User:" get the plain name as id (like a declared usecase/actor) unless taken
      const newId = k.hint && !lookup.has(k.display) && !byId.has(k.display) ? k.display : k.key;
      const n = addNode(newId, k.hint || 'class', k.display, line);
      n.implicit = true;
      return n.id;
    }

    function addEdge(e) {
      e.idx = model.edges.length;
      model.edges.push(e);
    }

    /* ---------- Chen ER (@startchen) ----------
     *   entity NAME [<<weak>>] {            relationship NAME [<<identifying>>] {
     *     Attr [: TYPE] [<<key|partial-key|derived|multi>>] [{ …composite… }]
     *   }
     *   R -1- E   R =N= E (total)   R -(0,N)- E     E ->- d { A, B }   E =>= U { … }   A -<- B (subset)
     * Ids follow PlantUML's own naming (attributes: OWNER/Attr/Sub, specialisation:
     * "PARENT/d A, B /center"), which lets the PlantUML engine match its SVG by name. */
    const CHEN_NAME = String.raw`"[^"]+"|[^\s"{}<>=()-][^\s"{}<>()]*?`;
    // braces are required by PlantUML; we also accept a bare declaration or "{}" and flag it as fixable
    const CHEN_DECL = new RegExp(String.raw`^(entity|relationship)\s+(${CHEN_NAME})(?:\s+as\s+(\S+))?\s*(?:<<\s*([\w-]+)\s*>>)?\s*(\{\s*\}|\{)?$`, 'i');
    // crow's-foot habits that PlantUML rejects in Chen bodies, but whose meaning is clear
    const fixable = (ln, msg) => model.errors.push({ line: ln, msg, fixable: 'chen' });
    const CHEN_ATTR = new RegExp(String.raw`^(${CHEN_NAME})(?:\s+as\s+(\S+))?(?:\s*:\s*([^<{]+?))?\s*(?:<<\s*([\w-]+)\s*>>)?\s*(\{)?$`);
    const CHEN_LINK = new RegExp(String.raw`^(${CHEN_NAME})\s*([-=])(\([^)]*\)|[^-=\s<>()]*)\2\s*(${CHEN_NAME})$`);
    const CHEN_SPEC = new RegExp(String.raw`^(${CHEN_NAME})\s*([-=])>\2\s*([dU])\s*\{\s*(.*?)\s*\}$`);
    const CHEN_SUBSET = new RegExp(String.raw`^(${CHEN_NAME})\s*([-=])([<>])\2\s*(${CHEN_NAME})$`);
    const chenId = (raw) => (raw[0] === '"' ? raw.slice(1, -1) : raw);
    function chenNode(id, kind, display, ln, extra) {
      let n = byId.get(id);
      if (!n) n = addNode(id, kind, display, ln);
      else { n.kind = kind; n.display = display; n.line = ln; n.implicit = false; }
      Object.assign(n, extra);
      return n;
    }
    function chenRef(raw, ln) {
      const id = lookup.get(chenId(raw)) || chenId(raw);
      if (!byId.has(id)) { const n = addNode(id, 'chen-entity', chenId(raw), ln); n.implicit = true; }
      return id;
    }
    function chenLine(t, ln) {
      t = t.trim();
      let m;
      const top = chenStack[chenStack.length - 1];
      if (t === '}') { if (chenStack.length) { chenStack.pop(); return true; } return false; }
      if (!top && (m = t.match(CHEN_DECL))) {
        const kind = m[1].toLowerCase() === 'entity' ? 'chen-entity' : 'chen-rel';
        const display = chenId(m[2]);
        const id = m[3] || display;
        const st = (m[4] || '').toLowerCase();
        const n = chenNode(id, kind, display, ln, { weak: kind === 'chen-entity' && st === 'weak', identifying: kind === 'chen-rel' && st === 'identifying' });
        if (m[3]) register(display, id);
        if (m[5] === '{') { chenStack.push(n); n.chenBlock = []; }
        else fixable(ln, `PlantUML needs braces here: "${t.replace(/\s*\{\s*\}\s*$/, '')} {" and "}" on its own line`);
        return true;
      }
      if (top && /^(--|==|\.\.|__)/.test(t)) {
        // crow's-foot convention: what's above the separator is the key
        for (const a of top.chenBlock || []) if (!a.derived && !a.multi && !a.partialKey) a.key = true;
        top.chenBlock = [];
        fixable(ln, 'Chen has no separators; mark keys with <<key>> instead (UML GUI shows the attributes above as keys)');
        return true;
      }
      if (top && /^\*\s*\S/.test(t)) {
        fixable(ln, 'PlantUML rejects "*" in Chen attributes; use <<key>> for keys');
        t = t.replace(/^\*\s*/, '');
      }
      if (top && (m = t.match(CHEN_ATTR))) {
        const display = chenId(m[1]) + (m[3] ? ` : ${m[3].trim()}` : '');
        const id = `${top.id}/${m[2] || chenId(m[1])}${m[3] && !m[2] ? ` : ${m[3].trim()}` : ''}`;
        const st = (m[4] || '').toLowerCase();
        const n = chenNode(id, 'chen-attr', display, ln, {
          owner: top.id, key: st === 'key', partialKey: st === 'partial-key', derived: st === 'derived', multi: st === 'multi',
        });
        addEdge({ from: id, to: top.id, attrLink: true, leftHead: null, rightHead: null, line: ln, label: null });
        if (top.chenBlock) top.chenBlock.push(n);
        if (m[5]) { chenStack.push(n); n.chenBlock = []; }
        return true;
      }
      if (top) { model.errors.push({ line: ln, msg: 'Not understood inside ' + top.display + ': ' + t.slice(0, 50) }); return true; }
      if ((m = t.match(CHEN_SPEC))) {
        const parent = chenRef(m[1], ln);
        const kids = m[4].split(',').map((x) => x.trim()).filter(Boolean);
        const id = `${parent}/${m[3]} ${kids.join(', ')} /center`;
        chenNode(id, 'chen-spec', m[3], ln, { spec: m[3] });
        addEdge({ from: parent, to: id, total: m[2] === '=', leftHead: null, rightHead: null, line: ln, label: null });
        for (const k of kids) addEdge({ from: id, to: chenRef(k, ln), subset: true, superset: id, leftHead: null, rightHead: null, line: ln, label: null });
        return true;
      }
      if ((m = t.match(CHEN_SUBSET))) {
        const a = chenRef(m[1], ln), b = chenRef(m[4], ln);
        // "A -<- B": A is a subset of B (the cup opens toward the superset)
        addEdge({ from: a, to: b, subset: true, superset: m[3] === '<' ? b : a, total: m[2] === '=', leftHead: null, rightHead: null, line: ln, label: null });
        return true;
      }
      if ((m = t.match(CHEN_LINK))) {
        const a = chenRef(m[1], ln), b = chenRef(m[4], ln);
        const card = m[3] ? m[3].replace(/^\((.*)\)$/, '($1)') : null;
        addEdge({ from: a, to: b, total: m[2] === '=', label: card || null, leftHead: null, rightHead: null, line: ln });
        return true;
      }
      return false;
    }

    for (let i = 0; i < lines.length; i++) {
      const rawLine = lines[i];
      const ln = i + 1;
      let t = rawLine.trim();

      // layout directives live in comments
      if (t.startsWith("'")) {
        let m;
        if ((m = t.match(POS))) { const k = unq(m[1]); if (!(k in model.layout.pos)) model.layout.posOrder.push(k); model.layout.pos[k] = { x: +m[2], y: +m[3] }; }
        else if ((m = t.match(PATH))) {
          const pts = m[2].trim().split(/\s+/).map((p) => p.split(',').map(Number)).filter((p) => p.length === 2 && p.every(isFinite));
          model.layout.path[unq(m[1])] = pts;
        }
        continue;
      }
      if (blockComment) { if (t.includes("'/")) blockComment = false; continue; }
      if (t.startsWith("/'")) { if (!t.includes("'/", 2)) blockComment = true; continue; }
      if (!t) continue;

      if (note) {
        if (/^end\s*note$/i.test(t)) { note.node.display = note.text.join('\n'); note = null; }
        else note.text.push(rawLine.replace(/^\s{0,4}/, ''));
        continue;
      }
      if (skip) {
        if (skip.re.test(t)) skip = null;
        else if (skip.brace) { /* count braces */ if (t.endsWith('{')) skip.depth++; if (t === '}') { if (--skip.depth === 0) skip = null; } }
        continue;
      }

      if (model.type === 'chen' && chenLine(t, ln)) continue;

      // inside class body
      const top = stack[stack.length - 1];
      if (top && top.type === 'class') {
        if (t === '}') { stack.pop(); continue; }
        top.node.members.push(t);
        continue;
      }

      if (/^@(start|end)\w*/i.test(t)) continue;
      if (t === '}') {
        if (stack.length) stack.pop();
        else model.errors.push({ line: ln, msg: 'Unmatched }' });
        continue;
      }
      if (/^left\s+to\s+right\s+direction$/i.test(t)) { model.opts.lr = true; continue; }
      if (/^top\s+to\s+bottom\s+direction$/i.test(t)) { model.opts.lr = false; continue; }
      if (/^hide\s+/i.test(t)) {
        if (/empty\s+(members|description)/i.test(t)) { model.opts.hideEmptyFields = model.opts.hideEmptyMethods = true; }
        if (/empty\s+(fields|attributes)/i.test(t)) model.opts.hideEmptyFields = true;
        if (/empty\s+methods/i.test(t)) model.opts.hideEmptyMethods = true;
        if (/circle/i.test(t)) model.opts.hideCircle = true;
        if (/^hide\s+members$/i.test(t)) model.opts.hideMembers = true;
        continue;
      }
      if (/^skinparam\b.*\{$/i.test(t)) { skip = { re: /^\}$/, brace: true, depth: 1 }; continue; }
      if (/^<style>/i.test(t)) { if (!/<\/style>/i.test(t)) skip = { re: /<\/style>/i }; continue; }
      if (/^legend\b/i.test(t)) { skip = { re: /^end\s*legend$/i }; continue; }
      if (/^(skinparam|show|remove|title|header|footer|caption|scale|set|allowmixing|allow_mixing|!|together\b(?!.*\{))/i.test(t)) continue;
      if (/^together\s*\{$/i.test(t)) { stack.push({ type: 'ignore' }); continue; }

      let m;

      // notes
      if ((m = t.match(NOTE_OF))) {
        const target = m[2] ? resolve(m[2], ln) : lastNode && lastNode.id;
        // stable id: tied to the element it annotates, not to how many notes come before it
        let id = target ? `note@${target}` : `note${++noteN}`;
        if (byId.has(id)) { let k = 2; while (byId.has(`${id}#${k}`)) k++; id = `${id}#${k}`; }
        const n = addNode(id, 'note', m[4] ? m[4].replace(/\\n/g, '\n') : '', ln);
        n.color = m[3] || null;
        n.side = m[1].toLowerCase();
        n.attach = target;
        if (target) addEdge({ from: id, to: target, leftHead: null, rightHead: null, dashed: true, noteLink: true, line: ln, label: null });
        if (!m[4]) note = { node: n, text: [] };
        continue;
      }
      if ((m = t.match(NOTE_FLOAT))) {
        const n = addNode(m[2], 'note', m[1].replace(/\\n/g, '\n'), ln);
        n.color = m[3] || null;
        continue;
      }
      if ((m = t.match(NOTE_AS))) {
        const n = addNode(m[1], 'note', '', ln);
        n.color = m[2] || null;
        note = { node: n, text: [] };
        continue;
      }
      if (/^note\b/i.test(t)) {
        model.errors.push({ line: ln, msg: 'Unsupported note form (try "note right of X : text")' });
        if (!/:/.test(t)) skip = { re: /^end\s*note$/i };
        continue;
      }

      // relations
      if ((m = t.match(REL))) {
        const a = parseArrow(m[3]);
        const from = resolve(m[1], ln);
        const to = resolve(m[5], ln);
        addEdge({
          from, to, fromMult: m[2] || null, toMult: m[4] || null,
          label: m[6] ? m[6].trim().replace(/\\n/g, '\n') : null,
          leftHead: a.leftHead, rightHead: a.rightHead, dashed: a.dashed, bold: a.bold,
          color: a.color, hidden: a.hidden, dir: a.dir, short: a.short, line: ln,
        });
        continue;
      }

      // declarations
      if ((m = t.match(DECL))) {
        let kw = m[1].toLowerCase().replace(/\s+/g, ' ');
        if (kw === 'abstract class') kw = 'abstract';
        let first = m[2], alias = m[4];
        const isContainer = !!m[9] && CONTAINERS.includes(kw) && !CLASSLIKE.includes(kw);
        // id = unquoted side when one side is quoted
        let idRaw = first, dispRaw = first;
        if (alias) {
          if (first[0] === '"' && alias[0] !== '"') { idRaw = alias; dispRaw = first; }
          else if (alias[0] === '"' && first[0] !== '"') { idRaw = first; dispRaw = alias; }
          else { idRaw = alias; dispRaw = first; }
        }
        const ki = keyInfo(idRaw);
        const kd = keyInfo(dispRaw);
        const id = ki.hint ? kd.display : ki.key;

        if (isContainer) {
          const g = { id, kind: kw, display: kd.display, parent: curGroup(), line: ln, color: m[6] || null, stereo: m[5] ? m[5].slice(2, -2) : null, idx: model.groups.length };
          if (!groupById.has(id)) { model.groups.push(g); groupById.set(id, g); }
          if (!m[10]) stack.push({ type: 'group', g: groupById.get(id) });
          continue;
        }

        let n = byId.get(lookup.get(id)) || (alias ? null : byId.get(lookup.get(kd.key)));
        if (n) {
          n.kind = kw; n.display = kd.display; n.line = ln; n.implicit = false;
          if (n.group == null) n.group = curGroup();
          if (alias) register(id, n.id);
        } else {
          n = addNode(id, kw, kd.display, ln, !!alias);
          if (!alias && kd.key !== id) register(kd.key, id);
        }
        if (m[3]) n.generic = m[3];
        if (m[5]) n.stereo = m[5].slice(2, -2).trim();
        if (m[6]) n.color = m[6];
        lastNode = n;
        if (m[7]) {
          const rest = m[8];
          const parts = rest.split(/\s+implements\s+/i);
          const ext = m[7].toLowerCase() === 'extends' ? parts[0] : null;
          const impl = m[7].toLowerCase() === 'implements' ? parts[0] : parts[1];
          const mk = (list, dashed) => list && list.split(',').map((s) => s.trim()).filter(Boolean).forEach((p) => {
            addEdge({ from: n.id, to: resolve(p, ln), leftHead: null, rightHead: 'triangle', dashed, line: ln, label: null });
          });
          mk(ext, false); mk(impl, true);
        }
        if (m[9] && !m[10]) {
          if (CLASSLIKE.includes(kw)) stack.push({ type: 'class', node: n });
          else stack.push({ type: 'ignore' });
        }
        continue;
      }

      // shorthand declarations: "(Use case)", ":Actor:", optionally "as Alias", stereotype, colour
      if ((m = t.match(/^(\([^)]+\)|:[^:]+:)(?:\s+as\s+([\w.$]+))?\s*(<<.+?>>)?\s*(#\w+)?$/))) {
        const ki = keyInfo(m[1]);
        let n = byId.get(lookup.get(m[2] || ki.key));
        if (!n) { n = addNode(m[2] || ki.display, ki.hint, ki.display, ln, !!m[2]); if (!m[2]) register(ki.key, n.id); }
        else { n.line = ln; n.implicit = false; if (n.group == null) n.group = curGroup(); }
        if (m[3]) n.stereo = m[3].slice(2, -2).trim();
        if (m[4]) n.color = m[4];
        lastNode = n;
        continue;
      }

      // "Foo : +bar()" member shorthand
      if ((m = t.match(MEMBER))) {
        const id = resolve(m[1], ln);
        const n = byId.get(id);
        if (n) n.members.push(m[2].trim());
        continue;
      }

      if (t.endsWith('{')) { stack.push({ type: 'ignore' }); }
      model.errors.push({ line: ln, msg: 'Not understood (ignored): ' + t.slice(0, 60) });
    }

    if (note) model.errors.push({ line: note.node.line, msg: 'note without "end note"' });
    assignEdgeKeys(model.edges);

    if (opts.map) {
      const where = (ln) => (ln != null && opts.map[ln - 1]) || { file: null, line: ln };
      const remap = (x) => {
        const o = where(x.line);
        x.origin = o.file ? { file: o.file, line: o.line } : null;
        x.line = o.file ? null : o.line;
      };
      model.nodes.forEach(remap);
      model.edges.forEach(remap);
      model.groups.forEach(remap);
      model.errors.forEach(remap);
    }
    if (opts.layoutSource != null) model.layout = readLayout(opts.layoutSource);
    // drop container stack items that never closed
    model.groupById = groupById;
    model.byId = byId;
    return model;
  }

  /* Edge keys identify an arrow's bend points in ' @path lines. They must survive reordering:
   *   A->B            the only arrow from A to B
   *   A->B[label]     one of several, told apart by its (unique) label
   *   A->B#2          last resort: position among the A->B arrows
   * e.legacyKey keeps the old always-numbered form (A->B#0) so older files still load. */
  const cleanLabel = (s) => String(s || '').replace(/[\[\]"\n\r]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);
  function assignEdgeKeys(edges) {
    const groups = new Map();
    for (const e of edges) {
      const k = `${e.from}->${e.to}`;
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(e);
    }
    for (const [k, list] of groups) {
      const labels = list.map((e) => cleanLabel(e.label));
      list.forEach((e, i) => {
        e.legacyKey = `${k}#${i}`;
        if (list.length === 1) e.key = k;
        else if (labels[i] && labels.filter((l) => l === labels[i]).length === 1) e.key = `${k}[${labels[i]}]`;
        else e.key = `${k}#${i}`;
      });
    }
  }

  function q(key) { return /^[^\s"]+$/.test(key) ? key : '"' + key + '"'; }

  const HEADER = "' ── layout (UML GUI · drag boxes in the GUI to update; PlantUML ignores these) ──";

  function writeLayout(code, model, pos, paths) {
    const lines = code.replace(/\r/g, '').split('\n').filter((l) => !/^\s*'\s*@(pos|path)\b/.test(l) && !/^\s*'\s*── layout/.test(l));
    let end = -1;
    for (let i = lines.length - 1; i >= 0; i--) if (/^\s*@enduml/i.test(lines[i])) { end = i; break; }
    if (end < 0) { end = lines.length; }
    while (end > 0 && lines[end - 1].trim() === '') { lines.splice(end - 1, 1); end--; }
    const block = ['', HEADER];
    for (const n of model.nodes) {
      const p = pos.get(n.id);
      if (p) block.push(`' @pos ${q(n.id)} ${Math.round(p.x)} ${Math.round(p.y)}`);
    }
    for (const e of model.edges) {
      const pts = paths.get(e.key);
      if (pts && pts.length) block.push(`' @path ${q(e.key)} ${pts.map((p) => Math.round(p[0]) + ',' + Math.round(p[1])).join(' ')}`);
    }
    lines.splice(end, 0, ...block);
    return lines.join('\n');
  }

  function stripLayout(code) {
    const lines = code.split('\n').filter((l) => !/^\s*'\s*@(pos|path)\b/.test(l) && !/^\s*'\s*── layout/.test(l));
    for (let i = lines.length - 1; i > 0; i--) {
      if (/^\s*@enduml/i.test(lines[i])) { while (i > 0 && lines[i - 1].trim() === '') { lines.splice(i - 1, 1); i--; } break; }
    }
    return lines.join('\n');
  }

  function readLayout(code) {
    const layout = { pos: {}, path: {}, posOrder: [] };
    for (const raw of code.replace(/\r/g, '').split('\n')) {
      const t = raw.trim();
      if (!t.startsWith("'")) continue;
      let m;
      if ((m = t.match(POS))) { const k = unq(m[1]); if (!(k in layout.pos)) layout.posOrder.push(k); layout.pos[k] = { x: +m[2], y: +m[3] }; }
      else if ((m = t.match(PATH))) layout.path[unq(m[1])] = m[2].trim().split(/\s+/).map((q) => q.split(',').map(Number)).filter((q) => q.length === 2 && q.every(isFinite));
    }
    return layout;
  }

  /* The one entry point hosts use: main file text + optional preprocessor result. */
  function parseDiagram(code, expanded) {
    if (!expanded) return parse(code);
    const m = parse(expanded.text, { map: expanded.map, layoutSource: code });
    m.includes = { files: expanded.files || [], warnings: expanded.warnings || [], mode: expanded.mode, needsPlantuml: !!expanded.needsPlantuml };
    return m;
  }

  /* Rewrite the Chen habits we tolerate into syntax PlantUML accepts:
   *   "*attr"                 -> "attr" (keys above a "--" become "attr <<key>>")
   *   "--" / "==" separators  -> removed
   *   "relationship R" / "entity E {}"  -> "relationship R {" + "}"
   * Element ids don't change, so saved positions survive. Returns { code, fixed }. */
  function fixChenSyntax(code) {
    const lines = code.replace(/\r/g, '').split('\n');
    const out = [];
    let inChen = false, fixed = 0;
    const isSep = (t) => /^(--|==|\.\.|__)/.test(t);
    for (let i = 0; i < lines.length;) {
      const raw = lines[i], t = raw.trim(), indent = raw.match(/^\s*/)[0];
      if (/^@startchen\b/i.test(t)) inChen = true;
      if (/^@endchen\b/i.test(t)) inChen = false;
      if (!inChen || t.startsWith("'")) { out.push(raw); i++; continue; }
      if (/^(entity|relationship)\b/i.test(t) && !/\{$/.test(t)) {          // bare or "{}" on one line
        out.push(indent + t.replace(/\s*\{\s*\}\s*$/, '') + ' {', indent + '}');
        fixed++; i++; continue;
      }
      if (/^(entity|relationship)\b.*\{$/i.test(t)) {
        out.push(raw); i++;
        const body = [];
        for (let depth = 1; i < lines.length; i++) {
          const tt = lines[i].trim();
          if (tt === '}' && --depth === 0) break;
          body.push({ raw: lines[i], t: tt, depth });
          if (tt.endsWith('{')) depth++;
        }
        const sep = body.findIndex((x) => x.depth === 1 && isSep(x.t));
        body.forEach((x, k) => {
          if (x.depth === 1 && isSep(x.t)) { fixed++; return; }
          let L = x.raw;
          if (/^\s*\*\s*\S/.test(L)) { L = L.replace(/^(\s*)\*\s*/, '$1'); fixed++; }
          const isAttr = L.trim() && L.trim() !== '}' && !L.trim().startsWith("'");
          if (sep >= 0 && k < sep && x.depth === 1 && isAttr && !/<<[^>]*>>/.test(L)) {
            L = L.replace(/\s*(\{)?\s*$/, (mm, b) => ` <<key>>${b ? ' {' : ''}`);
          }
          out.push(L);
        });
        if (i < lines.length) { out.push(lines[i]); i++; }
        continue;
      }
      out.push(raw); i++;
    }
    return { code: out.join('\n'), fixed };
  }

  U.fixChenSyntax = fixChenSyntax;
  U.parse = parse;
  U.parseDiagram = parseDiagram;
  U.readLayout = readLayout;
  U.writeLayout = writeLayout;
  U.stripLayout = stripLayout;
  U.CLASSLIKE = CLASSLIKE;
})(U);
