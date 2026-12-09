/* ============================================================
 * Java-Labor – Code automatisch formatieren
 * ------------------------------------------------------------
 *   JL.Format.format(src, {processing}) -> {ok, code} | {ok:false, grund}
 *
 * Arbeitet auf den Tokens des Lexers, d. h. Zeichenketten und Kommentare
 * bleiben unverändert. Was passiert:
 *   - Einrückung nach Blöcken { }, case-Marken und Rümpfen ohne Klammern
 *     (Java: 4 Leerzeichen, Processing: 2 wie in der Processing-IDE)
 *   - nach {  ;  }  und case …: beginnt eine neue Zeile
 *   - Leerzeichen um Operatoren, nach Kommas, vor { usw.
 *   - höchstens eine Leerzeile am Stück
 * Sicherheitsnetz: Ergibt das Ergebnis andere Tokens als vorher, wird
 * nichts verändert.
 * ============================================================ */
(function (JL) {
  'use strict';

  const CONTROL = new Set(['if', 'for', 'while', 'switch', 'catch', 'synchronized', 'try']);
  const SPACE_BEFORE_PAREN = new Set(['if', 'for', 'while', 'switch', 'catch', 'synchronized', 'return', 'throw', 'case', 'assert', 'else', 'do', 'try', 'finally', 'yield']);
  const BINARY = new Set(['=', '==', '!=', '<', '>', '<=', '>=', '+', '-', '*', '/', '%', '&&', '||', '&', '|', '^',
    '<<', '>>', '>>>', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '<<=', '>>=', '>>>=', '?', ':', '->', 'instanceof']);
  const word = (t) => t && (t.type !== 'op');
  // Wert eines Operators/Schlüsselworts; Literale (auch der String "(") zählen nie als Operator
  const ov = (t) => (t.type === 'op' || t.type === 'keyword' ? t.value : '\u0000' + t.type);

  function format(src, opts = {}) {
    const unit = opts.processing ? '  ' : '    ';
    const lex = JL.Lexer.tokenize(src, opts);
    if (lex.diags && lex.diags.some((d) => d.code === 'kommentar-offen' || /-offen$/.test(d.code))) {
      return { ok: false, grund: 'Erst die Fehler bei Zeichenketten oder Kommentaren beheben.' };
    }
    const toks = lex.tokens.filter((t) => t.type !== 'eof');
    const txt = (t) => src.slice(t.pos, t.end);
    if (JL.Lexer.checkBrackets) {
      const b = JL.Lexer.checkBrackets(lex.tokens, src);
      if (b && b.length) return { ok: false, grund: 'Erst die Klammern in Ordnung bringen – irgendwo fehlt oder ist zu viel eine Klammer.' };
    }

    // --- Vorab: Generics erkennen (List<String>, new ArrayList<>())
    const generic = new Set();
    for (let i = 0; i < toks.length; i++) {
      const t = toks[i];
      if (ov(t) !== '<') continue;
      const p = toks[i - 1];
      if (!p || !(p.type === 'ident' && /^[A-Z]/.test(p.value) || ov(p) === '.')) continue;
      let d = 0, j = i;
      const idx = [];
      for (; j < toks.length; j++) {
        const v = ov(toks[j]), ty = toks[j].type;
        if (v === '<') { d++; idx.push(j); } else if (v === '>') { d--; idx.push(j); } else if (v === '>>') { d -= 2; idx.push(j); } else if (v === '>>>') { d -= 3; idx.push(j); } else if (!(ty === 'ident' || v === ',' || v === '.' || v === '?' || v === '[' || v === ']' || v === 'extends' || v === 'super' || (ty === 'keyword' && /^(int|double|float|long|char|boolean|byte|short)$/.test(v)))) break;
        if (d <= 0) break;
      }
      if (d === 0 && j < toks.length) idx.forEach((k) => generic.add(k));
    }

    // --- Ausgabe aufbauen
    const lines = [];
    let cur = '';            // aktuelle Zeile (ohne Einrückung)
    let curIndent = 0;
    let atLineStart = true;
    let needBreak = false;   // nach { ; } muss eine neue Zeile kommen
    let blank = false;       // vor der nächsten Zeile eine Leerzeile

    const braces = [];       // {init, sw, caseOpen}
    let paren = 0;           // Tiefe von ( und [
    const parenStack = [];   // je ( : Schlüsselwort davor (für if/for/while-Köpfe)
    let bodies = [];         // offene Rümpfe ohne { : Blocktiefe
    let caseColon = false;   // nächster ':' beendet eine case-Marke
    let awaitHeader = null;  // if/for/while: wartet auf (
    let prevT = null;
    let tern = 0;            // offene ?-Operatoren (für : )

    const depth = () => braces.length;
    const inInit = () => braces.length && braces[braces.length - 1].init;
    function indentNow(t) {
      let lvl = 0;
      for (const b of braces) { lvl++; if (b.sw && b.caseOpen) lvl++; }
      if (t && ov(t) === '}' && !inInit()) {
        const top = braces[braces.length - 1];
        lvl -= 1 + (top && top.sw && top.caseOpen ? 1 : 0);
      }
      if (t && (ov(t) === 'case' || ov(t) === 'default') && braces.length && braces[braces.length - 1].sw && braces[braces.length - 1].caseOpen) lvl--;
      let b = bodies.length;
      if (t && ov(t) === '{' && b && bodies[bodies.length - 1] === depth()) b--; // { gehört zur Kopfzeile
      lvl += b;
      if (paren > 0) lvl += 2;
      return Math.max(0, lvl);
    }
    function newline() {
      if (!atLineStart || cur) { lines.push(curIndent < 0 ? cur : unit.repeat(curIndent) + cur); }
      cur = ''; atLineStart = true; needBreak = false;
    }
    function emitBlank() { if (lines.length && lines[lines.length - 1] !== '') lines.push(''); }
    function startLine(t) {
      if (blank) { emitBlank(); blank = false; }
      curIndent = indentNow(t);
      atLineStart = false;
    }
    function pushComment(c, ownLine, pad) {
      if (ownLine) {
        if (!atLineStart) newline();
        if (blank) { emitBlank(); blank = false; }
        const ind = unit.repeat(indentNow(nextTok));
        const parts = c.split('\n');
        parts.forEach((ln, k) => {
          const s = ln.trim();
          lines.push(k === 0 ? ind + s : ind + (s.startsWith('*') ? ' ' + s : '   ' + s));
        });
        cur = ''; atLineStart = true;
      } else {
        cur += (cur ? (pad || ' ') : '') + c.replace(/\n[ \t]*/g, '\n');
        if (c.startsWith('//')) needBreak = true;
      }
    }
    let nextTok = null;

    // Leerzeichen zwischen p und t (gleiche Zeile)?
    function space(p, t, i) {
      const pv = ov(p), tv = ov(t), pi = i - 1;
      if (generic.has(i)) return false;                       // vor < bzw. > eines Generics
      if (generic.has(pi)) return pv !== '<' && (word(t) || tv === '?' || tv === '{') && pv !== '<'; // List<String> x
      if (tv === ';' || tv === ',' || tv === ')' || tv === ']' || tv === '.' || tv === '::' || pv === '.' || pv === '::' || pv === '@') return false;
      if (pv === '(' || pv === '[') return false;
      if (tv === ':') return !caseColon && (tern > 0 || paren > 0); // Sprungmarke: kein Leerzeichen
      if (tv === '(') {
        if (p.type === 'keyword') return SPACE_BEFORE_PAREN.has(pv);
        if (p.type === 'ident' || pv === ']' || pv === ')' && false) return false;
        return pv !== '(' && !(unaryAt(pi)) && pv !== '!' && pv !== '~';
      }
      if (tv === '[') return false;
      if (tv === '++' || tv === '--') return !postfixAt(i) && !(pv === '(' || pv === '[' || unaryAt(pi));
      if (pv === '++' || pv === '--') return !(postfixAt(pi)) ? false : !(tv === ')' || tv === ';');
      if (pv === '!' || pv === '~') return false;
      if (unaryAt(pi)) return false;
      if (tv === '{') return pv !== '(' && !(inInit() && (pv === '{' || pv === ','  && false));
      if (pv === '{') return !inInitOpen;
      if (tv === '}') return !inInit() ? true : false;
      if (pv === ',' || pv === ';') return true;
      if (BINARY.has(tv) || BINARY.has(pv)) return true;
      if (pv === ')') return word(t) || tv === '{' || tv === '-' || tv === '+' || tv === '!';
      return true;
    }
    let inInitOpen = false;
    function unaryAt(k) {
      const t = toks[k];
      if (!t || t.type !== 'op' || !(ov(t) === "-" || ov(t) === "+")) return false;
      const p = toks[k - 1];
      if (!p) return true;
      if (word(p) && !(p.type === 'keyword' && /^(return|case|throw|yield|assert)$/.test(ov(p)))) return false;
      if (ov(p) === ')' || ov(p) === ']' || ov(p) === '}' || (ov(p) === '++' || ov(p) === '--') && postfixAt(k - 1)) return false;
      return true;
    }
    function postfixAt(k) {
      const p = toks[k - 1];
      return !!p && (p.type === 'ident' || ov(p) === ')' || ov(p) === ']');
    }

    for (let i = 0; i < toks.length; i++) {
      const t = toks[i];
      nextTok = t;
      const v = ov(t);
      const isOp = t.type === 'op';
      // --- Lücke vor dem Token: Zeilenumbrüche und Kommentare
      const gap = src.slice(prevT ? prevT.end : 0, t.pos);
      let k = 0, nl = 0;
      while (k < gap.length) {
        const c = gap[k];
        if (c === '\n') { nl++; k++; continue; }
        if (c === ' ' || c === '\t' || c === '\r' || c === '\f') { k++; continue; }
        if (gap.startsWith('//', k)) {
          let e = gap.indexOf('\n', k); if (e < 0) e = gap.length;
          const own = nl > 0 || !prevT;
          if (own && nl > 1 && prevT) blank = true;
          const pad = (/[ \t]*$/.exec(gap.slice(0, k))[0].replace(/\t/g, '    ') || ' ');
          if (!own && needBreak) { cur += pad + gap.slice(k, e).trimEnd(); }
          else pushComment(gap.slice(k, e).trimEnd(), own, pad);
          if (!own) { newline(); }
          nl = 0; k = e; continue;
        }
        if (gap.startsWith('/*', k)) {
          let e = gap.indexOf('*/', k + 2); e = e < 0 ? gap.length : e + 2;
          const own = nl > 0 || !prevT;
          if (own && nl > 1 && prevT) blank = true;
          if (own && needBreak) newline();
          pushComment(gap.slice(k, e), own);
          nl = 0; k = e; continue;
        }
        k++;
      }
      if (nl > 0 && prevT) {
        if (nl > 1) blank = true;
        newline();
      } else if (needBreak) {
        // Ausnahmen: } else / } catch / } while(...); / }) / }; / },
        const keep = prevT && ov(prevT) === '}' && (/^(else|catch|finally|while)$/.test(v) || v === ';' || v === ',' || v === ')' || v === '.');
        const emptyBlock = prevT && ov(prevT) === '{' && v === '}' && !/\n/.test(gap);
        if (!keep && !emptyBlock) newline(); else needBreak = false;
      }
      // Vor einem schließenden Block-} immer neue Zeile (außer leerer Block)
      if (v === '}' && !inInit() && !atLineStart && !(prevT && ov(prevT) === '{')) newline();

      // --- Token ausgeben
      if (atLineStart) { startLine(t); cur = txt(t); }
      else cur += (space(prevT, t, i) ? ' ' : '') + txt(t);

      // --- Zustand aktualisieren
      if (v === '{' && isOp) {
        const p = prevT;
        const init = !!p && (ov(p) === '=' || ov(p) === ']' || (inInit() && (ov(p) === '{' || ov(p) === ',')));
        const sw = !!p && ov(p) === ')' && lastSwitchParen;
        braces.push({ init, sw, caseOpen: false, bodies });
        bodies = [];
        lastSwitchParen = false;
        inInitOpen = init;
        if (!init) needBreak = true;
      } else if (v === '}' && isOp) {
        const b = braces.pop();
        inInitOpen = false;
        if (b) {
          bodies = b.bodies;
          if (!b.init) {
            // Ende eines Blocks beendet offene Rümpfe auf dieser Ebene
            while (bodies.length && bodies[bodies.length - 1] === depth()) bodies.pop();
            needBreak = true;
          }
        }
      } else if ((v === '(' || v === '[') && isOp) {
        paren++;
        parenStack.push(v === '(' ? awaitHeader : null);
        awaitHeader = null;
      } else if ((v === ')' || v === ']') && isOp) {
        paren = Math.max(0, paren - 1);
        const kw = parenStack.pop();
        if (kw === 'switch') lastSwitchParen = true;
        else if (kw && paren === 0) headerDone(i);
      } else if (v === ';' && isOp && paren === 0) {
        if (!inInit()) {
          while (bodies.length && bodies[bodies.length - 1] === depth()) bodies.pop();
          needBreak = true;
        }
      } else if (t.type === 'keyword' && CONTROL.has(v)) {
        awaitHeader = v === 'try' ? null : v;
      } else if (t.type === 'keyword' && (v === 'else' || v === 'do')) {
        const n = toks[i + 1];
        if (!(n && (ov(n) === 'if' || ov(n) === '{'))) bodies.push(depth());
      } else if (t.type === 'keyword' && (v === 'case' || v === 'default') && paren === 0) {
        const top = braces[braces.length - 1];
        const n = toks[i + 1];
        if (top && top.sw && !(v === 'default' && n && ov(n) !== ':' && ov(n) !== '->')) caseColon = true;
      } else if (v === ':' && isOp && caseColon) {
        caseColon = false;
        const top = braces[braces.length - 1];
        if (top) top.caseOpen = true;
        needBreak = true;
      } else if (v === '->' && caseColon) {
        caseColon = false;
      }
      if (v === '?' && isOp && !generic.has(i)) tern++;
      else if (v === ':' && isOp && tern > 0) tern--;
      prevT = t;
    }
    var lastSwitchParen;
    function headerDone(i) {
      const n = toks[i + 1];
      if (n && ov(n) !== '{' && ov(n) !== ';') bodies.push(depth());
    }
    // Rest (Kommentare am Ende)
    const tail = src.slice(prevT ? prevT.end : 0);
    const tc = tail.match(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g);
    if (tc) {
      let rest = tail;
      for (const c of tc) {
        const before = rest.slice(0, rest.indexOf(c));
        const own = /\n/.test(before) || !prevT;
        if (own && /\n[ \t]*\n/.test(before)) blank = true;
        nextTok = null;
        pushComment(c.trimEnd(), own);
        if (!own) newline();
        rest = rest.slice(rest.indexOf(c) + c.length);
      }
    }
    newline();
    while (lines.length && lines[lines.length - 1] === '') lines.pop();
    const code = lines.map((l) => l.replace(/[ \t]+$/, '')).join('\n') + '\n';

    // Sicherheitsnetz: gleiche Tokens wie vorher?
    const a = toks.map(txt);
    const lex2 = JL.Lexer.tokenize(code, opts).tokens.filter((x) => x.type !== 'eof');
    const b = lex2.map((x) => code.slice(x.pos, x.end));
    if (a.length !== b.length || a.some((x, i) => x !== b[i])) return { ok: false, grund: 'Formatieren hätte den Code verändert – lieber nichts getan.' };
    return { ok: true, code, changed: code !== src };
  }

  JL.Format = { format };
})(typeof window !== 'undefined' ? (window.JL = window.JL || {}) : (globalThis.JL = globalThis.JL || {}));
