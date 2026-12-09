/* ============================================================
 * Java-Labor – Editor (CodeMirror 5) mit Autovervollständigung,
 * Fehlermarkierungen, Haltepunkten und Zeilen-Hervorhebung
 * ============================================================ */
(function (JL) {
  'use strict';
  const T = JL.Types;

  const KEYWORDS = ['public', 'private', 'protected', 'static', 'final', 'abstract', 'class', 'interface', 'enum', 'extends', 'implements',
    'void', 'int', 'double', 'boolean', 'char', 'long', 'float', 'byte', 'short', 'String', 'new', 'return', 'if', 'else', 'for', 'while', 'do',
    'switch', 'case', 'default', 'break', 'continue', 'try', 'catch', 'finally', 'throw', 'throws', 'this', 'super', 'null', 'true', 'false',
    'import', 'instanceof', 'var'];

  // Vorlagen: | markiert die Cursorposition
  const SNIPPETS = [
    { kurz: 'sout', text: 'System.out.println(|);', info: 'Ausgabe mit Zeilenumbruch' },
    { kurz: 'main', text: 'public static void main(String[] args) {\n    |\n}', info: 'main-Methode' },
    { kurz: 'for', text: 'for (int i = 0; i < |; i++) {\n    \n}', info: 'Zählschleife' },
    { kurz: 'foreach', text: 'for (int x : |) {\n    \n}', info: 'Schleife über alle Elemente' },
    { kurz: 'while', text: 'while (|) {\n    \n}', info: 'Solange-Schleife' },
    { kurz: 'if', text: 'if (|) {\n    \n}', info: 'Verzweigung' },
    { kurz: 'ifelse', text: 'if (|) {\n    \n} else {\n    \n}', info: 'Verzweigung mit else' },
    { kurz: 'class', text: 'class |Name {\n    \n}', info: 'neue Klasse' },
    { kurz: 'scanner', text: 'Scanner scanner = new Scanner(System.in);|', info: 'Eingabe von der Tastatur (import java.util.Scanner;)' },
    { kurz: 'array', text: 'int[] zahlen = new int[|];', info: 'neues int-Array' },
    { kurz: 'trycatch', text: 'try {\n    |\n} catch (Exception e) {\n    System.out.println(e.getMessage());\n}', info: 'Ausnahme abfangen' },
  ];

  const PROC_SNIPPETS = [
    { kurz: 'setup', text: 'void setup() {\n  size(400, 400);\n  |\n}', info: 'Wird einmal am Anfang ausgeführt' },
    { kurz: 'draw', text: 'void draw() {\n  background(255);\n  |\n}', info: 'Wird immer wieder ausgeführt (Animation)' },
    { kurz: 'mousePressed', text: 'void mousePressed() {\n  |\n}', info: 'Wird bei jedem Mausklick ausgeführt' },
    { kurz: 'keyPressed', text: 'void keyPressed() {\n  |\n}', info: 'Wird bei jedem Tastendruck ausgeführt' },
    { kurz: 'for', text: 'for (int i = 0; i < |; i++) {\n  \n}', info: 'Zählschleife' },
    { kurz: 'if', text: 'if (|) {\n  \n}', info: 'Verzweigung' },
    { kurz: 'class', text: 'class |Name {\n  \n}', info: 'neue Klasse' },
  ];

  class Editor {
    constructor(textarea, opts) {
      this.opts = opts;
      const cm = this.cm = CodeMirror.fromTextArea(textarea, {
        mode: 'text/x-java', lineNumbers: true, indentUnit: 4, tabSize: 4, indentWithTabs: false,
        matchBrackets: true, autoCloseBrackets: { pairs: '()[]\'\'""', explode: '' }, styleActiveLine: false, electricChars: false,
        gutters: ['bp-gutter', 'CodeMirror-linenumbers'],
        extraKeys: {
          'Ctrl-Space': () => this.complete(true),
          'Cmd-Space': () => this.complete(true),
          Tab: (c) => { if (c.somethingSelected()) c.indentSelection('add'); else c.replaceSelection(' '.repeat(c.getOption('indentUnit'))); },
          'Shift-Tab': (c) => c.indentSelection('subtract'),
          // Enter: neue Zeile ohne automatische Einrückung (einstellbar in der Profi-Ansicht)
          Enter: (c) => {
            if (!JL.opt('einruecken')) {
              // gleiche Einrückung wie die aktuelle Zeile (höchstens bis zum Cursor)
              const cur = c.getCursor('from');
              const ind = /^[ \t]*/.exec(c.getLine(cur.line))[0].slice(0, cur.ch);
              return c.replaceSelection('\n' + ind);
            }
            const cur = c.getCursor(), line = c.getLine(cur.line);
            if (!c.somethingSelected() && line[cur.ch - 1] === '{' && line[cur.ch] === '}') {
              c.execCommand('newlineAndIndent'); c.execCommand('newlineAndIndent');
              c.execCommand('goLineUp'); c.execCommand('indentAuto'); c.execCommand('goLineEnd');
              return;
            }
            c.execCommand('newlineAndIndent');
          },
          'Shift-Ctrl-F': () => opts.onFormat && opts.onFormat(),
          'Shift-Alt-F': () => opts.onFormat && opts.onFormat(),
          // } in einer sonst leeren Zeile rückt eine Stufe aus
          "'}'": (c) => {
            const cur = c.getCursor();
            const before = c.getLine(cur.line).slice(0, cur.ch);
            if (!c.somethingSelected() && !JL.opt('einruecken') && /^ +$/.test(before)) {
              const n = Math.min(before.length, c.getOption('indentUnit'));
              c.replaceRange('}', { line: cur.line, ch: cur.ch - n }, cur);
            } else return CodeMirror.Pass;
          },
          'Ctrl-Enter': () => opts.onRun && opts.onRun(),
          'Cmd-Enter': () => opts.onRun && opts.onRun(),
          F10: () => opts.onStepOver && opts.onStepOver(),
          F11: () => opts.onStepInto && opts.onStepInto(),
        },
      });
      this.marks = [];
      this.syncIndent();
      this.runMarks = [];
      this.symbols = [];
      this.program = null;
      cm.on('gutterClick', (c, line, gutter) => {
        if (gutter === 'CodeMirror-linenumbers' || gutter === 'bp-gutter') this.toggleBreakpoint(line);
      });
      cm.on('change', () => opts.onChange && opts.onChange());
      cm.on('inputRead', (c, ch) => {
        const t = ch.text.join('');
        // Nach einem Punkt immer Vorschläge; beim Tippen von Namen nur, wenn eingeschaltet
        if (t === '.') setTimeout(() => this.complete(false), 30);
        else if (JL.opt('autocomplete') && /^[A-Za-z_]$/.test(t)) {
          const cur = c.getCursor();
          const word = /[A-Za-z_]\w*$/.exec(c.getLine(cur.line).slice(0, cur.ch));
          if (word && word[0].length >= 2) this.complete(false);
        }
      });
      this.breakpoints = new Set();
    }

    get value() { return this.cm.getValue(); }
    set value(v) { this.cm.setValue(v); this.cm.clearHistory(); }
    focus() { this.cm.focus(); }
    refresh() { this.cm.refresh(); }
    setFontSize(px) { this.cm.getWrapperElement().style.fontSize = px + 'px'; this.cm.refresh(); }
    setReadOnly(ro) { this.cm.setOption('readOnly', ro ? true : false); this.cm.getWrapperElement().classList.toggle('ro', !!ro); }

    // ---------- Haltepunkte ----------
    toggleBreakpoint(line) {
      const ln = line + 1;
      if (this.breakpoints.has(ln)) { this.breakpoints.delete(ln); this.cm.setGutterMarker(line, 'bp-gutter', null); }
      else {
        this.breakpoints.add(ln);
        const m = document.createElement('div');
        m.className = 'bp';
        m.title = 'Haltepunkt – hier hält das Programm an';
        this.cm.setGutterMarker(line, 'bp-gutter', m);
      }
      if (this.opts.onBreakpoints) this.opts.onBreakpoints(this.breakpoints);
    }

    // ---------- Fehlermarkierungen ----------
    /** Code formatieren (rückgängig mit Strg+Z). Liefert das Ergebnis von JL.Format.format. */
    format(processing) {
      const cm = this.cm, src = cm.getValue();
      const r = JL.Format.format(src, { processing });
      if (!r.ok || !r.changed) return r;
      // Cursor: gleiche Anzahl Nicht-Leerzeichen davor (Formatieren ändert nur Leerraum)
      const before = src.slice(0, cm.indexFromPos(cm.getCursor())).replace(/\s/g, '').length;
      let n = 0, pos = 0;
      while (pos < r.code.length && n < before) { if (!/\s/.test(r.code[pos])) n++; pos++; }
      const top = cm.getScrollInfo().top;
      cm.operation(() => {
        cm.replaceRange(r.code, { line: 0, ch: 0 }, { line: cm.lastLine(), ch: cm.getLine(cm.lastLine()).length });
        cm.setCursor(cm.posFromIndex(pos));
        cm.scrollTo(null, top);
      });
      return r;
    }

    /** Einrückungsbreite: Java 4, Processing 2 Leerzeichen (wie die jeweilige IDE). */
    setIndentUnit(n) { this.cm.setOption('indentUnit', n); }

    /** Ohne automatisches Einrücken werden auch { } nicht automatisch geschlossen. */
    syncIndent() {
      const on = JL.opt('einruecken');
      this.cm.setOption('autoCloseBrackets', { pairs: on ? '()[]{}\'\'""' : '()[]\'\'""', explode: '' });
      this.cm.setOption('electricChars', !!on);
    }

    showDiagnostics(diags) {
      this.clearDiagnostics();
      const cm = this.cm;
      for (const d of diags) {
        const line = Math.max(0, d.line - 1);
        if (line >= cm.lineCount()) continue;
        const from = { line, ch: d.col };
        let to = { line: Math.max(0, d.endLine - 1), ch: d.endCol };
        if (to.line === from.line && to.ch <= from.ch) to = { line, ch: from.ch + 1 };
        const len = cm.getLine(line).length;
        if (from.ch >= len) { from.ch = Math.max(0, len - 1); to = { line, ch: len }; }
        this.marks.push(cm.markText(from, to, { className: d.severity === 'error' ? 'cm-err' : 'cm-warn', title: JL.Fehler.render(d).titel }));
      }
    }
    clearDiagnostics() {
      for (const m of this.marks) m.clear();
      this.marks = [];
    }

    // ---------- Meldungen direkt unter der Codezeile ----------
    /** list: [{line, html}] – ersetzt alle bisherigen Meldungs-Widgets. */
    showWidgets(list) {
      const cm = this.cm;
      const key = list.map((w) => w.line + ':' + w.html).join('|');
      if (key === this.widgetKey) return; // nichts geändert – kein Flackern
      this.widgetKey = key;
      cm.operation(() => {
        for (const w of this.widgets || []) w.clear();
        this.widgets = [];
        for (const w of list) {
          const line = Math.min(Math.max(0, w.line - 1), cm.lineCount() - 1);
          const el = document.createElement('div');
          el.className = 'lw-wrap';
          el.innerHTML = w.html;
          // Einrückung der Codezeile übernehmen, damit die Meldung "unter" dem Code steht
          const indent = /^\s*/.exec(cm.getLine(line))[0].replace(/\t/g, '    ').length;
          el.style.setProperty('--ind', Math.min(indent, 24) + 'ch');
          const lw = cm.addLineWidget(line, el, { coverGutter: false, noHScroll: true });
          el.addEventListener('toggle', () => lw.changed(), true); // "Tipp anzeigen" aufgeklappt
          this.widgets.push(lw);
        }
      });
    }

    // ---------- Ausführung hervorheben ----------
    showRun(frames, ev, selectedId) {
      this.clearRun();
      const cm = this.cm;
      const top = frames[frames.length - 1];
      for (const f of frames.slice(-40)) {
        if (!f.loc || f.isInit && f !== top) continue;
        const isTop = f === top;
        const line = f.loc.line - 1;
        if (line < 0 || line >= cm.lineCount()) continue;
        const cls = isTop ? 'ln-aktiv' : 'ln-aufruf';
        cm.addLineClass(line, 'background', cls);
        this.runMarks.push({ line, cls, where: 'background' });
        if (isTop && ev && ev.loc) {
          const l = ev.loc;
          const m = cm.markText({ line: l.line - 1, ch: l.col }, { line: l.endLine - 1, ch: l.endCol }, { className: 'cm-aktiv' });
          this.runMarks.push({ mark: m });
        }
        if (selectedId != null && f.id === selectedId && !isTop) {
          cm.addLineClass(line, 'background', 'ln-gewaehlt');
          this.runMarks.push({ line, cls: 'ln-gewaehlt', where: 'background' });
        }
      }
      if (top && top.loc) {
        const line = top.loc.line - 1;
        cm.scrollIntoView({ line, ch: 0 }, 60); // scrollt nur, wenn die Zeile nicht sichtbar ist
      }
    }
    showErrorLine(loc) {
      if (!loc) return;
      const line = loc.line - 1;
      this.cm.addLineClass(line, 'background', 'ln-fehler');
      this.runMarks.push({ line, cls: 'ln-fehler', where: 'background' });
      this.cm.scrollIntoView({ line, ch: 0 }, 80);
    }
    clearRun() {
      for (const m of this.runMarks) {
        if (m.mark) m.mark.clear();
        else this.cm.removeLineClass(m.line, m.where, m.cls);
      }
      this.runMarks = [];
    }
    gotoLine(line, col) {
      this.cm.focus();
      this.cm.setCursor({ line: line - 1, ch: col || 0 });
      this.cm.scrollIntoView({ line: line - 1, ch: 0 }, 100);
    }

    // ---------- Autovervollständigung ----------
    setProgram(program) { if (program) this.program = program; }

    complete(manual) {
      const cm = this.cm;
      cm.showHint({ hint: (c) => this.hints(c, manual), completeSingle: false, closeCharacters: /[\s()[\]{};:>,=]/, alignWithWord: true });
    }

    hints(cm, manual) {
      const cur = cm.getCursor();
      const lineText = cm.getLine(cur.line).slice(0, cur.ch);
      // Innerhalb von Text oder Kommentar nichts vorschlagen
      const tok = cm.getTokenAt(cur);
      if (tok.type === 'string' || tok.type === 'comment') return null;
      const member = /([A-Za-z_][\w]*(?:\s*\.\s*[A-Za-z_]\w*)*)\s*\.\s*(\w*)$/.exec(lineText);
      let list = [];
      let from, prefix;
      if (member) {
        prefix = member[2];
        from = { line: cur.line, ch: cur.ch - prefix.length };
        list = this.memberHints(member[1].replace(/\s+/g, ''), cur.line + 1);
      } else {
        const w = /[A-Za-z_]\w*$/.exec(lineText);
        prefix = w ? w[0] : '';
        if (!prefix && !manual) return null;
        from = { line: cur.line, ch: cur.ch - prefix.length };
        list = this.scopeHints(cur.line + 1);
      }
      const lower = prefix.toLowerCase();
      let items = list.filter((h) => h.match.toLowerCase().startsWith(lower));
      if (!manual && items.length === 1 && items[0].match === prefix) return null;
      items.sort((a, b) => (a.prio || 5) - (b.prio || 5) || a.match.localeCompare(b.match));
      items = items.slice(0, 60);
      if (!items.length) return null;
      return { list: items.map((h) => this.toCm(h)), from, to: cur };
    }

    toCm(h) {
      return {
        text: h.text, displayText: h.display || h.text,
        render: (el) => {
          el.innerHTML = `<span class="h-main">${JL.Show.esc(h.display || h.text)}</span>${h.typ ? `<span class="h-typ">${JL.Show.esc(h.typ)}</span>` : ''}${h.info ? `<span class="h-info">${JL.Show.esc(h.info)}</span>` : ''}`;
          el.classList.add('h-' + (h.kind || 'x'));
        },
        hint: (cm, data) => {
          // mehrzeilige Vorlagen bekommen die Einrückung der aktuellen Zeile
          const indent = /^\s*/.exec(cm.getLine(data.from.line))[0];
          let text = h.text.split('\n').map((l, i) => (i ? indent + l : l)).join('\n');
          const at = text.indexOf('|');
          text = text.replace('|', '');
          const start = cm.indexFromPos(data.from);
          cm.replaceRange(text, data.from, data.to);
          if (at >= 0) cm.setCursor(cm.posFromIndex(start + at));
        },
      };
    }

    worldAndSymbols() {
      const p = this.program;
      return { world: p ? p.world : new JL.World(), symbols: p ? p.symbols : [], classes: p ? p.classes : [] };
    }

    scopeHints(line) {
      const { world, symbols, classes } = this.worldAndSymbols();
      const res = [];
      const seen = new Set();
      const push = (h) => { const k = h.kind + h.match + (h.display || ''); if (!seen.has(k)) { seen.add(k); res.push(h); } };
      for (const s of symbols) if (s.line <= line && s.endLine >= line) push({ text: s.name, match: s.name, typ: T.toString(s.type), kind: 'var', prio: 1, info: s.kind === 'param' ? 'Parameter' : 'lokale Variable' });
      // Felder und Methoden der umgebenden Klasse
      const ci = classes.find((c) => c.decl && c.decl.loc && c.decl.loc.line <= line && c.decl.loc.endLine >= line) || classes[0];
      if (ci) {
        for (const f of world.allFields(ci)) if (!f.builtin) push({ text: f.name, match: f.name, typ: T.toString(f.type), kind: 'field', prio: 2, info: f.isStatic ? 'Klassenvariable' : 'Attribut' });
        for (const m of world.allMethods(ci)) if (!m.builtin && m.name !== '<init>') push(methodHint(m, 2));
      }
      // Processing: alle Funktionen und Variablen von PApplet (fill, rect, mouseX …)
      const pa = world.get('PApplet');
      if (pa) {
        const sk = classes.find((c) => c.decl && c.decl.sketch);
        if (sk && ci !== sk) { for (const f of world.allFields(sk)) if (!f.builtin) push({ text: f.name, match: f.name, typ: T.toString(f.type), kind: 'field', prio: 2, info: 'globale Variable' }); for (const m of world.allMethods(sk)) if (!m.builtin) push(methodHint(m, 2)); }
        for (const f of world.allFields(pa)) push({ text: f.name, match: f.name, typ: T.toString(f.type), kind: 'field', prio: 3, info: f.info || '' });
        for (const m of world.allMethods(pa)) if (!['int', 'float', 'char', 'boolean'].includes(m.name)) push(methodHint(m, 3));
        for (const s of PROC_SNIPPETS) push({ text: s.text, match: s.kurz, display: s.kurz + ' – Vorlage', info: s.info, kind: 'snip', prio: 2 });
      } else for (const s of SNIPPETS) push({ text: s.text, match: s.kurz, display: s.kurz + ' – Vorlage', info: s.info, kind: 'snip', prio: 3 });
      for (const c of classes) push({ text: c.name, match: c.name, kind: 'class', prio: 3, info: 'eigene Klasse' });
      for (const [name, spec] of JL.Lib.classes) if (world.get(name) && name !== 'PApplet' && (!name.includes('.') && !spec.throwable || ['Exception', 'RuntimeException', 'IllegalArgumentException'].includes(name))) push({ text: name, match: name, kind: 'class', prio: 4, info: spec.info || '' });
      for (const k of KEYWORDS) push({ text: k, match: k, kind: 'kw', prio: 5 });
      return res;
    }

    memberHints(recv, line) {
      const { world, symbols, classes } = this.worldAndSymbols();
      let type = null, isStatic = false;
      if (recv === 'System.out' || recv === 'System.err') type = T.cls('PrintStream');
      else if (recv === 'this') { const ci = classes.find((c) => c.decl.loc.line <= line && c.decl.loc.endLine >= line); if (ci) type = T.cls(ci.name); }
      else if (!recv.includes('.')) {
        const vars = symbols.filter((s) => s.name === recv && s.line <= line && s.endLine >= line);
        if (vars.length) type = vars[vars.length - 1].type;
        else {
          // Feld?
          for (const c of classes) { const f = world.lookupField(c, recv); if (f) { type = f.type; break; } }
          if (!type && world.get(recv)) { type = T.cls(recv); isStatic = true; }
        }
      } else {
        // a.b.c – nur Felder auflösen
        const parts = recv.split('.');
        let t = null;
        const vars = symbols.filter((s) => s.name === parts[0] && s.line <= line && s.endLine >= line);
        if (vars.length) t = vars[vars.length - 1].type;
        else if (world.get(parts[0])) { t = { kind: 'classref', name: parts[0] }; }
        for (const p of parts.slice(1)) {
          if (!t) break;
          const ci = world.get(t.name);
          const f = ci && world.lookupField(ci, p);
          t = f ? f.type : null;
        }
        type = t && t.kind === 'classref' ? null : t;
      }
      if (!type) return [];
      const res = [];
      if (type.kind === 'array') return [{ text: 'length', match: 'length', typ: 'int', kind: 'field', info: 'Anzahl der Elemente (ohne Klammern!)' }];
      if (type.kind !== 'class') return [];
      const ci = world.get(type.name);
      if (!ci) return [];
      const seen = new Set();
      for (const f of world.allFields(ci)) {
        if (isStatic !== !!f.isStatic) continue;
        if (f.access === 'private' && !line) continue;
        res.push({ text: f.name, match: f.name, typ: T.toString(f.type), kind: 'field', prio: 1, info: f.info || (f.isStatic ? 'Konstante' : 'Attribut') });
      }
      for (const m of world.allMethods(ci)) {
        if (m.name === '<init>' || (isStatic && !m.isStatic) || (!isStatic && m.isStatic && ci.builtin)) continue;
        const h = methodHint(m, m.cls === ci ? 1 : 2, type, world);
        const key = h.display;
        if (seen.has(key)) continue;
        seen.add(key);
        res.push(h);
      }
      return res;
    }
  }

  function methodHint(m, prio, recvType, world) {
    let params = m.params;
    let ret = m.ret;
    if (recvType && recvType.args && m.cls.typeParams.length && world) {
      const sup = world.asSuper(recvType, m.cls.name);
      if (sup && sup.args) { const map = {}; m.cls.typeParams.forEach((p, i) => { map[p] = sup.args[i]; }); params = params.map((p) => T.subst(p, map)); ret = T.subst(ret, map); }
    }
    const names = m.paramNames || [];
    const sig = params.map((p, i) => T.toString(p) + (m.varargs && i === params.length - 1 ? '...' : '') + (names[i] && !/^arg\d+$/.test(names[i]) ? ' ' + names[i] : '')).join(', ');
    return { text: m.name + (params.length ? '(|)' : '()|'), match: m.name, display: `${m.name}(${sig})`, typ: T.toString(ret), kind: 'method', prio, info: m.info || '' };
  }

  JL.Editor = Editor;
  JL.Editor.SNIPPETS = SNIPPETS;
})(typeof window !== 'undefined' ? (window.JL = window.JL || {}) : (globalThis.JL = globalThis.JL || {}));
