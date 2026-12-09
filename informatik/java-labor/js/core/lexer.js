/* ============================================================
 * Java-Labor – Lexer (Quelltext -> Tokens)
 * ------------------------------------------------------------
 * Token: {type, value, raw, line, col, endLine, endCol, pos, end}
 *   type: 'ident' | 'keyword' | 'int' | 'long' | 'double' | 'float'
 *         | 'char' | 'string' | 'op' | 'eof'
 * line ist 1-basiert, col 0-basiert (passend zu CodeMirror).
 * Fehler werden als Diagnosen gesammelt (siehe fehler.js).
 * ============================================================ */
(function (JL) {
  'use strict';

  const KEYWORDS = new Set(('abstract assert boolean break byte case catch char class const continue default do double ' +
    'else enum extends final finally float for goto if implements import instanceof int interface long native new ' +
    'package private protected public return short static strictfp super switch synchronized this throw throws ' +
    'transient try void volatile while true false null var yield record').split(' '));
  // Kontext-Schlüsselwörter, die auch als Bezeichner erlaubt sind
  const SOFT = new Set(['var', 'yield', 'record']);

  const OPS = ['>>>=', '<<=', '>>=', '>>>', '...', '->', '::', '++', '--', '&&', '||', '==', '!=', '<=', '>=',
    '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '<<', '>>',
    '(', ')', '{', '}', '[', ']', ';', ',', '.', '@', '=', '>', '<', '!', '~', '?', ':',
    '+', '-', '*', '/', '&', '|', '^', '%'];

  /** opts.processing: Kommazahlen ohne Endung sind float, #RRGGBB ist eine Farbe (int). */
  function tokenize(src, opts = {}) {
    const tokens = [];
    const diags = [];
    let i = 0, line = 1, col = 0;
    const n = src.length;

    function adv(k = 1) {
      for (let j = 0; j < k; j++) {
        if (src[i] === '\n') { line++; col = 0; } else col++;
        i++;
      }
    }
    function tok(type, value, raw, sl, sc, sp) {
      tokens.push({ type, value, raw, line: sl, col: sc, endLine: line, endCol: col, pos: sp, end: i });
    }
    function err(code, params, sl, sc, el, ec) {
      diags.push({ code, params: params || {}, line: sl, col: sc, endLine: el || sl, endCol: ec == null ? sc + 1 : ec, severity: 'error' });
    }

    function readEscape(sl, sc) {
      // src[i] === '\\'
      const c = src[i + 1];
      const map = { n: '\n', t: '\t', r: '\r', b: '\b', f: '\f', s: ' ', '0': '\0', '\\': '\\', "'": "'", '"': '"' };
      if (c === 'u') {
        let k = i + 1;
        while (src[k] === 'u') k++;
        const hex = src.substr(k, 4);
        if (/^[0-9a-fA-F]{4}$/.test(hex)) { adv(k - i + 4); return String.fromCharCode(parseInt(hex, 16)); }
      }
      if (c >= '0' && c <= '7') {
        const m = /^[0-7]{1,3}/.exec(src.substr(i + 1, 3));
        adv(1 + m[0].length);
        return String.fromCharCode(parseInt(m[0], 8));
      }
      if (c in map) { adv(2); return map[c]; }
      err('escape-ungueltig', { zeichen: '\\' + (c || '') }, line, col, line, col + 2);
      adv(c ? 2 : 1);
      return c || '';
    }

    while (i < n) {
      const c = src[i];
      // Leerraum
      if (c === ' ' || c === '\t' || c === '\r' || c === '\n' || c === '\f') { adv(); continue; }
      // Kommentare
      if (c === '/' && src[i + 1] === '/') { while (i < n && src[i] !== '\n') adv(); continue; }
      if (c === '/' && src[i + 1] === '*') {
        const sl = line, sc = col;
        adv(2);
        while (i < n && !(src[i] === '*' && src[i + 1] === '/')) adv();
        if (i >= n) err('kommentar-offen', {}, sl, sc, sl, sc + 2);
        else adv(2);
        continue;
      }
      const sl = line, sc = col, sp = i;
      // Bezeichner / Schlüsselwörter
      if (/[A-Za-z_$À-ɏ]/.test(c)) {
        let j = i;
        while (j < n && /[\w$À-ɏ]/.test(src[j])) j++;
        const word = src.slice(i, j);
        adv(j - i);
        if (KEYWORDS.has(word) && !SOFT.has(word)) tok('keyword', word, word, sl, sc, sp);
        else tok('ident', word, word, sl, sc, sp);
        continue;
      }
      // Zahlen
      if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(src[i + 1] || ''))) {
        let m;
        const rest = src.slice(i);
        if ((m = /^0[xX][0-9a-fA-F_]+[lL]?/.exec(rest)) || (m = /^0[bB][01_]+[lL]?/.exec(rest))) {
          const raw = m[0];
          adv(raw.length);
          const isLong = /[lL]$/.test(raw);
          const digits = raw.replace(/[lL]$/, '').replace(/_/g, '');
          const val = Number(digits.toLowerCase());
          let v = val;
          if (!isLong && val > 0xFFFFFFFF) err('zahl-zu-gross', { zahl: raw }, sl, sc, line, col);
          if (!isLong && val > 0x7FFFFFFF) v = val | 0; // Zweierkomplement wie in Java
          tok(isLong ? 'long' : 'int', v, raw, sl, sc, sp);
          continue;
        }
        m = /^(?:[0-9][0-9_]*)?(?:\.[0-9_]*)?(?:[eE][+-]?[0-9]+)?[fFdDlL]?/.exec(rest);
        let raw = m[0];
        // "1." gefolgt von Bezeichner (z. B. Methodenaufruf) nicht als Dezimalpunkt lesen
        if (/\.$/.test(raw) && /[A-Za-z_]/.test(src[i + raw.length] || '')) raw = raw.slice(0, -1);
        adv(raw.length);
        const clean = raw.replace(/_/g, '');
        const suf = /[fFdDlL]$/.test(clean) ? clean.slice(-1).toLowerCase() : '';
        const body = suf ? clean.slice(0, -1) : clean;
        const isFloat = /[.eE]/.test(body) || suf === 'f' || suf === 'd';
        if (suf === 'l') {
          tok('long', Number(body), raw, sl, sc, sp);
        } else if (isFloat) {
          const v = Number(body);
          const asFloat = suf === 'f' || (opts.processing && suf !== 'd');
          tok(asFloat ? 'float' : 'double', asFloat ? Math.fround(v) : v, raw, sl, sc, sp);
        } else {
          let v = Number(body);
          if (body.length > 1 && body[0] === '0' && /^[0-7]+$/.test(body)) v = parseInt(body, 8);
          if (v > 2147483648) err('zahl-zu-gross', { zahl: raw }, sl, sc, line, col);
          tok('int', v, raw, sl, sc, sp); // 2147483648 nur mit Minus gültig – prüft der Parser
        }
        continue;
      }
      // Textblöcke """ ... """
      if (c === '"' && src.startsWith('"""', i)) {
        adv(3);
        while (i < n && src[i] !== '\n') adv();
        adv();
        let text = '';
        let closed = false;
        while (i < n) {
          if (src.startsWith('"""', i)) { adv(3); closed = true; break; }
          if (src[i] === '\\') { text += readEscape(); continue; }
          text += src[i]; adv();
        }
        if (!closed) err('string-offen', {}, sl, sc, sl, sc + 3);
        // gemeinsame Einrückung entfernen
        const lines = text.split('\n');
        const ind = Math.min(...lines.filter((l) => l.trim()).map((l) => /^\s*/.exec(l)[0].length).concat([/^\s*/.exec(lines[lines.length - 1])[0].length]));
        const value = lines.map((l) => l.slice(ind).replace(/\s+$/, '')).join('\n');
        tok('string', value, src.slice(sp, i), sl, sc, sp);
        continue;
      }
      // Strings
      if (c === '"') {
        adv();
        let s = '';
        let closed = false;
        while (i < n && src[i] !== '\n') {
          if (src[i] === '"') { adv(); closed = true; break; }
          if (src[i] === '\\') { s += readEscape(sl, sc); continue; }
          s += src[i]; adv();
        }
        if (!closed) err('string-offen', {}, sl, sc, line, col);
        tok('string', s, src.slice(sp, i), sl, sc, sp);
        continue;
      }
      // Zeichen
      if (c === "'") {
        adv();
        let s = '';
        let closed = false;
        while (i < n && src[i] !== '\n') {
          if (src[i] === "'") { adv(); closed = true; break; }
          if (src[i] === '\\') { s += readEscape(sl, sc); continue; }
          s += src[i]; adv();
        }
        if (!closed) err('char-offen', {}, sl, sc, line, col);
        else if (s.length === 0) err('char-leer', {}, sl, sc, line, col);
        else if (s.length > 1) err('char-zu-lang', { inhalt: s }, sl, sc, line, col);
        tok('char', s.length ? s.charCodeAt(0) : 0, src.slice(sp, i), sl, sc, sp);
        continue;
      }
      // Processing: Farbe als #RRGGBB
      if (opts.processing && c === '#' && /^[0-9a-fA-F]{6}/.test(src.slice(i + 1, i + 7)) && !/[0-9a-zA-Z_]/.test(src[i + 7] || '')) {
        const hex = src.slice(i + 1, i + 7);
        adv(7);
        tok('int', (0xFF000000 | parseInt(hex, 16)) | 0, '#' + hex, sl, sc, sp);
        continue;
      }
      // Operatoren
      let op = null;
      for (const o of OPS) if (src.startsWith(o, i)) { op = o; break; }
      if (op) { adv(op.length); tok('op', op, op, sl, sc, sp); continue; }
      // Unbekanntes Zeichen
      const special = { '„': 'anfuehrung', '“': 'anfuehrung', '”': 'anfuehrung', '‘': 'anfuehrung', '’': 'anfuehrung', '´': 'anfuehrung', '`': 'anfuehrung' };
      err(special[c] ? 'typografische-anfuehrung' : 'zeichen-unbekannt', { zeichen: c }, sl, sc, sl, sc + 1);
      adv();
    }
    tokens.push({ type: 'eof', value: '', raw: '', line, col, endLine: line, endCol: col, pos: n, end: n });
    return { tokens, diags };
  }

  /**
   * Prüft, ob alle Klammern ( [ { korrekt geschlossen sind.
   * Liefert für Anfänger viel verständlichere Meldungen als der Parser.
   */
  function checkBrackets(tokens, src) {
    const pairs = { '(': ')', '[': ']', '{': '}' };
    const closers = { ')': '(', ']': '[', '}': '{' };
    const stack = [];
    const lines = src.split('\n');
    const indent = (l) => { const s = lines[l - 1] || ''; return /^\s*/.exec(s)[0].replace(/\t/g, '    ').length; };
    for (const t of tokens) {
      if (t.type !== 'op') continue;
      if (pairs[t.value]) stack.push(t);
      else if (closers[t.value]) {
        const top = stack[stack.length - 1];
        if (top && pairs[top.value] === t.value) { stack.pop(); continue; }
        // Passt nicht: steckt das passende Gegenstück tiefer im Stapel?
        const idx = findLastIndex(stack, (s) => pairs[s.value] === t.value);
        if (idx >= 0 && top) {
          return [mk('klammer-nicht-geschlossen', { offen: top.value, zu: pairs[top.value], gefunden: t.value, zeileGefunden: t.line }, top)];
        }
        return [mk('klammer-zu-viel', { zu: t.value, auf: closers[t.value] }, t)];
      }
    }
    if (stack.length) {
      // Bei { versuchen wir zu schätzen, wo die } fehlt (über die Einrückung).
      const top = stack[stack.length - 1];
      const p = { offen: top.value, zu: pairs[top.value] };
      if (top.value === '{') {
        const base = indent(top.line);
        for (let l = top.line + 1; l <= lines.length; l++) {
          const s = lines[l - 1];
          if (!s.trim() || /^\s*(\/\/|\*|\/\*)/.test(s)) continue;
          if (indent(l) <= base && !/^\s*}/.test(s)) { p.vermutlich = l; break; }
          if (indent(l) <= base) break;
        }
      }
      return [mk('klammer-offen', p, top)];
    }
    return [];

    function mk(code, params, t) {
      return { code, params, line: t.line, col: t.col, endLine: t.endLine, endCol: t.endCol, severity: 'error' };
    }
  }
  function findLastIndex(a, f) { for (let i = a.length - 1; i >= 0; i--) if (f(a[i])) return i; return -1; }

  JL.Lexer = { tokenize, checkBrackets, KEYWORDS };
})(typeof window !== 'undefined' ? (window.JL = window.JL || {}) : (globalThis.JL = globalThis.JL || {}));
