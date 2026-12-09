/* ============================================================
 * Java-Labor – Standardbibliothek
 * ------------------------------------------------------------
 * Hier sind alle eingebauten Java-Klassen definiert (String, Math,
 * ArrayList, Scanner …). Neue Klassen/Methoden lassen sich mit
 * JL.Lib.def(...) bzw. JL.Lib.addMethod(...) ergänzen – siehe ERWEITERN.md.
 *
 * Methoden-Implementierung: fn(ctx, self, args, call)
 *   ctx  – Schnittstelle zum Interpreter (Ausgabe, Exceptions, Eingabe …)
 *   self – das Objekt (bei statischen Methoden undefined)
 *   args – Argumentwerte
 *   call – {type: Ergebnistyp, argTypes: statische Typen der Argumente}
 * Braucht eine Methode Benutzercode (toString, equals, compareTo) oder
 * Eingaben, wird sie als Generator geschrieben und mit gen:true markiert.
 * ============================================================ */
(function (JL) {
  'use strict';
  const T = JL.Types;
  const R = JL.Runtime;

  const Lib = { classes: new Map() };

  /** Definiert eine eingebaute Klasse. */
  Lib.def = (name, spec) => {
    spec.name = name;
    spec.pkg = spec.pkg || 'java.lang';
    spec.methods = spec.methods || {};
    spec.fields = spec.fields || {};
    spec.ctors = spec.ctors || null;
    Lib.classes.set(name, spec);
    return spec;
  };
  /** Ergänzt eine Methode (Überladung) an einer vorhandenen Klasse. */
  Lib.addMethod = (cls, name, overload) => {
    const spec = Lib.classes.get(cls);
    (spec.methods[name] = spec.methods[name] || []).push(overload);
  };

  // Kurzschreibweise für Überladungen
  function m(params, ret, fn, info, extra) { return Object.assign({ params, ret, fn, info: info || '' }, extra || {}); }
  function sm(params, ret, fn, info, extra) { return m(params, ret, fn, info, Object.assign({ static: true }, extra || {})); }
  function gm(params, ret, fn, info, extra) { return m(params, ret, fn, info, Object.assign({ gen: true }, extra || {})); }
  function gsm(params, ret, fn, info, extra) { return m(params, ret, fn, info, Object.assign({ gen: true, static: true }, extra || {})); }

  // ---------- Hilfen ----------
  const idx = (ctx, i, len, ex) => { if (i < 0 || i >= len) ctx.throw(ex || 'IndexOutOfBoundsException', `Index ${i} out of bounds for length ${len}`); };
  const nn = (ctx, v, what) => { if (v === null || v === undefined) ctx.throw('NullPointerException', what || null); return v; };
  const jcmpStr = (a, b) => {
    const n = Math.min(a.length, b.length);
    for (let i = 0; i < n; i++) { const d = a.charCodeAt(i) - b.charCodeAt(i); if (d) return d; }
    return a.length - b.length;
  };
  Lib.compareStrings = jcmpStr;

  /** Java-Regex -> JS-Regex (weitgehend kompatibel für Schulzwecke). */
  function toRegex(ctx, r, flags) {
    try { return new RegExp(r.replace(/\\p\{Alpha\}/g, '[A-Za-z]').replace(/\\p\{Punct\}/g, '[!-/:-@[-`{-~]'), flags || ''); }
    catch (e) { ctx.throw('PatternSyntaxException', e.message); }
  }
  function javaSplit(ctx, s, regex, limit) {
    const parts = [];
    if (s.length === 0) return [''];
    const re = toRegex(ctx, regex, 'g');
    let last = 0, mm;
    while ((mm = re.exec(s)) !== null) {
      if (mm[0].length === 0) { re.lastIndex++; if (mm.index === 0 || mm.index >= s.length) continue; }
      if (mm.index === 0 && mm[0].length === 0) continue;
      if (limit > 0 && parts.length === limit - 1) break;
      if (!(mm.index === 0 && mm[0].length > 0 && last === 0 && parts.length === 0 && false)) parts.push(s.slice(last, mm.index));
      last = mm.index + mm[0].length;
    }
    parts.push(s.slice(last));
    if (!limit) while (parts.length > 1 && parts[parts.length - 1] === '') parts.pop();
    if (!limit && parts.length === 1 && parts[0] === '' ) return parts;
    return parts;
  }

  // ---------- String.format / printf ----------
  function* javaFormat(ctx, fmt, args, argTypes) {
    nn(ctx, fmt);
    let out = '';
    let ai = 0;
    const re = /%(\d+\$)?([-#+ 0,(<]*)?(\d+)?(\.\d+)?([a-zA-Z%])/g;
    let last = 0, mm;
    while ((mm = re.exec(fmt)) !== null) {
      out += fmt.slice(last, mm.index);
      last = re.lastIndex;
      const [spec, pos, flags = '', width, prec, conv] = mm;
      if (conv === 'n') { out += '\n'; continue; }
      if (conv === '%') { out += pad('%', width, flags); continue; }
      let i = pos ? parseInt(pos) - 1 : ai++;
      if (i >= args.length) ctx.throw('MissingFormatArgumentException', `Format specifier '${spec}'`);
      const v = args[i];
      const t = argTypes[i] || R.guessType(v);
      const p = t && T.unboxed(t);
      const typeName = p ? 'java.lang.' + T.BOX[p.name] : (t ? T.toString(t) : 'Object');
      const badConv = () => ctx.throw('IllegalFormatConversionException', `${conv} != ${typeName}`);
      let s;
      switch (conv.toLowerCase()) {
        case 'd': {
          if (v === null) { s = 'null'; break; }
          if (!p || !['int', 'long', 'short', 'byte'].includes(p.name)) badConv();
          s = String(Math.abs(v));
          if (flags.includes(',')) s = s.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
          s = sign(v < 0, s, flags);
          break;
        }
        case 'f': case 'e': {
          if (v === null) { s = 'null'; break; }
          if (!p || !['double', 'float'].includes(p.name)) badConv();
          const pr = prec ? parseInt(prec.slice(1)) : 6;
          if (!Number.isFinite(v)) { s = Number.isNaN(v) ? 'NaN' : (v > 0 ? 'Infinity' : '-Infinity'); break; }
          if (conv.toLowerCase() === 'f') {
            s = roundHalfUp(Math.abs(v), pr);
            if (flags.includes(',')) { const [a, b] = s.split('.'); s = a.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (b !== undefined ? '.' + b : ''); }
          } else {
            s = Math.abs(v).toExponential(pr).replace(/e([+-])(\d)$/, 'e$10$2');
          }
          s = sign(v < 0 || Object.is(v, -0), s, flags);
          break;
        }
        case 's': s = yield* ctx.str(v, t); if (prec) s = s.slice(0, parseInt(prec.slice(1))); break;
        case 'c':
          if (v === null) { s = 'null'; break; }
          if (!p || !['char', 'int', 'byte', 'short'].includes(p.name)) badConv();
          s = String.fromCharCode(v); break;
        case 'b': s = v === null ? 'false' : (typeof v === 'boolean' ? String(v) : 'true'); break;
        case 'x': if (!p || !['int', 'long', 'short', 'byte'].includes(p.name)) badConv(); s = (v < 0 ? (v >>> 0) : v).toString(16); break;
        case 'o': if (!p || !['int', 'long'].includes(p.name)) badConv(); s = (v < 0 ? (v >>> 0) : v).toString(8); break;
        default: ctx.throw('UnknownFormatConversionException', `Conversion = '${conv}'`);
      }
      if (conv !== conv.toLowerCase()) s = s.toUpperCase();
      out += pad(s, width, flags);
    }
    out += fmt.slice(last);
    return out;
    function sign(neg, s, flags) {
      if (neg) return flags.includes('(') ? '(' + s + ')' : '-' + s;
      if (flags.includes('+')) return '+' + s;
      if (flags.includes(' ')) return ' ' + s;
      return s;
    }
    function pad(s, width, flags) {
      const w = width ? parseInt(width) : 0;
      if (s.length >= w) return s;
      if (flags.includes('-')) return s + ' '.repeat(w - s.length);
      if (flags.includes('0')) { const neg = /^[-+ (]/.test(s); return neg ? s[0] + '0'.repeat(w - s.length) + s.slice(1) : '0'.repeat(w - s.length) + s; }
      return ' '.repeat(w - s.length) + s;
    }
  }
  /** Java rundet bei %f "HALF_UP" auf Basis der exakten Dezimaldarstellung. */
  function roundHalfUp(x, pr) {
    const s = x.toFixed(Math.min(pr + 3, 100));
    const str = String(x);
    // Für kurze Dezimaldarstellungen (z. B. 2.5, 0.125) die String-Ziffern nutzen
    if (!/e/.test(str)) {
      const [a, b = ''] = str.split('.');
      if (b.length <= pr) return pr ? a + '.' + b.padEnd(pr, '0') : a;
      const digits = (a + b.slice(0, pr)).split('').map(Number);
      if (Number(b[pr]) >= 5) {
        let k = digits.length - 1;
        while (k >= 0) { if (digits[k] === 9) { digits[k] = 0; k--; } else { digits[k]++; break; } }
        if (k < 0) digits.unshift(1);
      }
      const ds = digits.join('');
      const intLen = ds.length - pr;
      return pr ? ds.slice(0, intLen) + '.' + ds.slice(intLen) : ds;
    }
    return Number(s).toFixed(pr);
  }
  Lib.javaFormat = javaFormat;

  // ---------- Hilfen für Typprüfungen zur Laufzeit ----------
  const isStr = (v) => typeof v === 'string';

  // =================================================================
  // java.lang
  // =================================================================
  Lib.def('Object', {
    info: 'Oberklasse aller Klassen',
    ctors: [{ params: [], fn: () => null }],
    instanceOf: () => true,
    methods: {
      toString: [gm([], 'String', function* (ctx, self) { return yield* ctx.defaultToString(self); }, 'Text-Darstellung des Objekts')],
      equals: [m(['Object'], 'boolean', (ctx, self, [o]) => self === o, 'Vergleicht zwei Objekte')],
      hashCode: [m([], 'int', (ctx, self) => R.hashCode(self), 'Hashwert des Objekts')],
    },
  });

  Lib.def('Comparable', { typeParams: ['T'], isInterface: true, info: 'Vergleichbare Objekte',
    instanceOf: (v) => typeof v === 'string' || typeof v === 'number',
    methods: { compareTo: [m(['T'], 'int', null, 'Vergleicht mit einem anderen Objekt', { abstract: true })] } });
  Lib.def('CharSequence', { isInterface: true, instanceOf: isStr });
  Lib.def('Iterable', { typeParams: ['T'], isInterface: true, iterable: 'T' });

  Lib.def('String', {
    info: 'Zeichenkette (Text)',
    interfaces: ['Comparable<String>', 'CharSequence'],
    instanceOf: isStr,
    ctors: [
      { params: [], fn: () => '' },
      { params: ['String'], fn: (ctx, [s]) => nn(ctx, s) },
      { params: ['char[]'], fn: (ctx, [a]) => String.fromCharCode(...nn(ctx, a).data) },
    ],
    methods: {
      length: [m([], 'int', (c, s) => s.length, 'Anzahl der Zeichen')],
      charAt: [m(['int'], 'char', (c, s, [i]) => { idx(c, i, s.length, 'StringIndexOutOfBoundsException'); return s.charCodeAt(i); }, 'Zeichen an Position i (ab 0)')],
      substring: [
        m(['int'], 'String', (c, s, [a]) => { if (a < 0 || a > s.length) c.throw('StringIndexOutOfBoundsException', `begin ${a}, end ${s.length}, length ${s.length}`); return s.substring(a); }, 'Teiltext ab Position a'),
        m(['int', 'int'], 'String', (c, s, [a, b]) => { if (a < 0 || b > s.length || a > b) c.throw('StringIndexOutOfBoundsException', `begin ${a}, end ${b}, length ${s.length}`); return s.substring(a, b); }, 'Teiltext von a bis b (ohne b)'),
      ],
      indexOf: [
        m(['String'], 'int', (c, s, [t]) => s.indexOf(nn(c, t)), 'Erste Position von t (oder -1)'),
        m(['int'], 'int', (c, s, [ch]) => s.indexOf(String.fromCharCode(ch)), 'Erste Position des Zeichens (oder -1)'),
        m(['String', 'int'], 'int', (c, s, [t, f]) => s.indexOf(nn(c, t), Math.max(0, f)), 'Position von t ab Index f'),
        m(['int', 'int'], 'int', (c, s, [ch, f]) => s.indexOf(String.fromCharCode(ch), Math.max(0, f)), 'Position des Zeichens ab Index f'),
      ],
      lastIndexOf: [
        m(['String'], 'int', (c, s, [t]) => s.lastIndexOf(nn(c, t)), 'Letzte Position von t (oder -1)'),
        m(['int'], 'int', (c, s, [ch]) => s.lastIndexOf(String.fromCharCode(ch)), 'Letzte Position des Zeichens'),
      ],
      contains: [m(['String'], 'boolean', (c, s, [t]) => s.includes(nn(c, t)), 'Enthält der Text t?')],
      equals: [m(['Object'], 'boolean', (c, s, [o]) => s === o, 'Gleicher Inhalt? (Texte immer so vergleichen!)')],
      equalsIgnoreCase: [m(['String'], 'boolean', (c, s, [o]) => o !== null && s.toLowerCase() === o.toLowerCase(), 'Gleich ohne Groß-/Kleinschreibung?')],
      compareTo: [m(['String'], 'int', (c, s, [o]) => jcmpStr(s, nn(c, o)), 'Alphabetischer Vergleich (<0, 0, >0)')],
      compareToIgnoreCase: [m(['String'], 'int', (c, s, [o]) => jcmpStr(s.toLowerCase(), nn(c, o).toLowerCase()), 'Vergleich ohne Groß-/Kleinschreibung')],
      toUpperCase: [m([], 'String', (c, s) => s.toUpperCase(), 'In Großbuchstaben (neuer Text!)')],
      toLowerCase: [m([], 'String', (c, s) => s.toLowerCase(), 'In Kleinbuchstaben (neuer Text!)')],
      trim: [m([], 'String', (c, s) => s.replace(/^[\x00-\x20]+|[\x00-\x20]+$/g, ''), 'Leerzeichen am Rand entfernen')],
      strip: [m([], 'String', (c, s) => s.trim(), 'Leerraum am Rand entfernen')],
      isEmpty: [m([], 'boolean', (c, s) => s.length === 0, 'Ist der Text leer ("")?')],
      isBlank: [m([], 'boolean', (c, s) => s.trim().length === 0, 'Besteht der Text nur aus Leerzeichen?')],
      startsWith: [m(['String'], 'boolean', (c, s, [t]) => s.startsWith(nn(c, t)), 'Beginnt der Text mit t?')],
      endsWith: [m(['String'], 'boolean', (c, s, [t]) => s.endsWith(nn(c, t)), 'Endet der Text mit t?')],
      replace: [
        m(['char', 'char'], 'String', (c, s, [a, b]) => s.split(String.fromCharCode(a)).join(String.fromCharCode(b)), 'Ersetzt alle Zeichen a durch b'),
        m(['String', 'String'], 'String', (c, s, [a, b]) => s.split(nn(c, a)).join(nn(c, b)), 'Ersetzt alle Vorkommen von a durch b'),
      ],
      replaceAll: [m(['String', 'String'], 'String', (c, s, [r, b]) => s.replace(toRegex(c, r, 'g'), b), 'Ersetzt alle Treffer eines regulären Ausdrucks')],
      split: [
        m(['String'], 'String[]', (c, s, [r]) => c.newArray(T.STRING, javaSplit(c, s, nn(c, r), 0)), 'Zerlegt den Text an jedem Trenner'),
        m(['String', 'int'], 'String[]', (c, s, [r, l]) => c.newArray(T.STRING, javaSplit(c, s, nn(c, r), l)), 'Zerlegt in höchstens l Teile'),
      ],
      toCharArray: [m([], 'char[]', (c, s) => c.newArray(T.CHAR, [...s].map((ch) => ch.charCodeAt(0))), 'Zeichen als char-Array')],
      repeat: [m(['int'], 'String', (c, s, [n]) => { if (n < 0) c.throw('IllegalArgumentException', 'count is negative: ' + n); return s.repeat(n); }, 'Text n-mal wiederholen')],
      concat: [m(['String'], 'String', (c, s, [t]) => s + nn(c, t), 'Hängt t an')],
      matches: [m(['String'], 'boolean', (c, s, [r]) => toRegex(c, '^(?:' + r + ')$').test(s), 'Passt der Text zum regulären Ausdruck?')],
      hashCode: [m([], 'int', (c, s) => R.stringHash(s), 'Hashwert')],
      toString: [m([], 'String', (c, s) => s, 'Der Text selbst')],
      chars: [],
      valueOf: [
        sm(['char[]'], 'String', (c, _, [a]) => String.fromCharCode(...nn(c, a).data)),
        sm(['char'], 'String', (c, _, [v]) => String.fromCharCode(v), 'Zeichen als Text'),
        sm(['int'], 'String', (c, _, [v]) => String(v), 'Zahl als Text'),
        sm(['long'], 'String', (c, _, [v]) => String(v)),
        sm(['double'], 'String', (c, _, [v]) => R.formatDouble(v), 'Kommazahl als Text'),
        sm(['boolean'], 'String', (c, _, [v]) => String(v)),
        gsm(['Object'], 'String', function* (c, _, [v], call) { return yield* c.str(v, call.argTypes[0]); }, 'Objekt als Text'),
      ],
      format: [gsm(['String', 'Object...'], 'String', function* (c, _, [f, a], call) { return yield* javaFormat(c, f, a.data, call.varargTypes); }, 'Formatierter Text, z. B. String.format("%.2f", x)')],
      join: [
        sm(['String', 'String...'], 'String', (c, _, [d, a]) => a.data.map((x) => x === null ? 'null' : x).join(d), 'Texte mit Trenner verbinden'),
        sm(['String', 'List<String>'], 'String', (c, _, [d, l]) => l.data.map((x) => x === null ? 'null' : x).join(d)),
      ],
    },
  });
  delete Lib.classes.get('String').methods.chars;

  // ---------- System, PrintStream, IO ----------
  function printOverloads(kind, nl) {
    const end = nl ? '\n' : '';
    const pr = (fmt) => (c, self, args) => { c.out(fmt(args[0]) + end, self.kind); };
    const list = [
      m(['boolean'], 'void', pr(String)), m(['char'], 'void', pr((v) => String.fromCharCode(v))),
      m(['int'], 'void', pr(String)), m(['long'], 'void', pr(String)),
      m(['float'], 'void', pr(R.formatFloat)), m(['double'], 'void', pr(R.formatDouble)),
      m(['char[]'], 'void', (c, self, [a]) => c.out(String.fromCharCode(...nn(c, a).data) + end, self.kind)),
      m(['String'], 'void', pr((v) => v === null ? 'null' : v)),
      gm(['Object'], 'void', function* (c, self, [v], call) { c.out((yield* c.str(v, call.argTypes[0])) + end, self.kind); }),
    ];
    if (nl) list.unshift(m([], 'void', (c, self) => c.out('\n', self.kind)));
    list.forEach((o) => { o.info = nl ? 'Ausgabe mit Zeilenumbruch' : 'Ausgabe ohne Zeilenumbruch'; });
    return list;
  }
  Lib.def('PrintStream', {
    pkg: 'java.io', info: 'Ausgabestrom (System.out)',
    methods: {
      println: printOverloads('out', true),
      print: printOverloads('out', false),
      printf: [gm(['String', 'Object...'], 'PrintStream', function* (c, self, [f, a], call) { c.out(yield* javaFormat(c, f, a.data, call.varargTypes), self.kind); return self; }, 'Formatierte Ausgabe, z. B. printf("%.2f%n", x)')],
      format: [gm(['String', 'Object...'], 'PrintStream', function* (c, self, [f, a], call) { c.out(yield* javaFormat(c, f, a.data, call.varargTypes), self.kind); return self; }, 'wie printf')],
      flush: [m([], 'void', () => {})],
    },
  });
  Lib.def('InputStream', { pkg: 'java.io', info: 'Eingabestrom (System.in)' });
  const OUT = { kind: 'out', id: -1 }, ERR = { kind: 'err', id: -2 }, IN = { kind: 'in', id: -3 };
  Lib.def('System', {
    info: 'Systemfunktionen',
    fields: {
      out: { type: 'PrintStream', static: true, value: OUT, info: 'Standardausgabe (Konsole)' },
      err: { type: 'PrintStream', static: true, value: ERR, info: 'Fehlerausgabe (rot)' },
      in: { type: 'InputStream', static: true, value: IN, info: 'Standardeingabe (für Scanner)' },
    },
    methods: {
      currentTimeMillis: [sm([], 'long', (c) => c.nondet(() => Date.now()), 'Aktuelle Zeit in Millisekunden')],
      nanoTime: [sm([], 'long', (c) => c.nondet(() => Math.round(performance.now() * 1e6)), 'Zeitmessung in Nanosekunden')],
      exit: [sm(['int'], 'void', (c, _, [code]) => c.exit(code), 'Beendet das Programm')],
    },
  });
  Lib.def('IO', {
    info: 'Einfache Ein-/Ausgabe (Java 25)',
    methods: {
      println: [sm([], 'void', (c) => c.out('\n')), gsm(['Object'], 'void', function* (c, _, [v], call) { c.out((yield* c.str(v, call.argTypes[0])) + '\n'); }, 'Ausgabe mit Zeilenumbruch')],
      print: [gsm(['Object'], 'void', function* (c, _, [v], call) { c.out(yield* c.str(v, call.argTypes[0])); }, 'Ausgabe ohne Zeilenumbruch')],
      readln: [
        gsm([], 'String', function* (c) { return yield* c.readLine(); }, 'Liest eine Zeile ein'),
        gsm(['String'], 'String', function* (c, _, [p]) { c.out(p === null ? 'null' : p); return yield* c.readLine(); }, 'Zeigt eine Frage und liest eine Zeile ein'),
      ],
    },
  });

  // ---------- Math ----------
  const num1 = (f, info) => [sm(['double'], 'double', (c, _, [x]) => f(x), info)];
  Lib.def('Math', {
    info: 'Mathematische Funktionen',
    fields: {
      PI: { type: 'double', static: true, value: Math.PI, info: 'Kreiszahl π' },
      E: { type: 'double', static: true, value: Math.E, info: 'Eulersche Zahl e' },
    },
    methods: {
      abs: [sm(['int'], 'int', (c, _, [x]) => x === -2147483648 ? x : Math.abs(x), 'Betrag'), sm(['long'], 'long', (c, _, [x]) => Math.abs(x)), sm(['float'], 'float', (c, _, [x]) => Math.abs(x)), sm(['double'], 'double', (c, _, [x]) => Math.abs(x), 'Betrag')],
      max: [sm(['int', 'int'], 'int', (c, _, [a, b]) => Math.max(a, b), 'Größere Zahl'), sm(['long', 'long'], 'long', (c, _, [a, b]) => Math.max(a, b)), sm(['float', 'float'], 'float', (c, _, [a, b]) => Math.max(a, b)), sm(['double', 'double'], 'double', (c, _, [a, b]) => Math.max(a, b), 'Größere Zahl')],
      min: [sm(['int', 'int'], 'int', (c, _, [a, b]) => Math.min(a, b), 'Kleinere Zahl'), sm(['long', 'long'], 'long', (c, _, [a, b]) => Math.min(a, b)), sm(['float', 'float'], 'float', (c, _, [a, b]) => Math.min(a, b)), sm(['double', 'double'], 'double', (c, _, [a, b]) => Math.min(a, b), 'Kleinere Zahl')],
      pow: [sm(['double', 'double'], 'double', (c, _, [a, b]) => Math.pow(a, b), 'Potenz a^b (Ergebnis double!)')],
      sqrt: num1(Math.sqrt, 'Quadratwurzel'),
      cbrt: num1(Math.cbrt, 'Kubikwurzel'),
      floor: num1(Math.floor, 'Abrunden (Ergebnis double)'),
      ceil: num1(Math.ceil, 'Aufrunden (Ergebnis double)'),
      rint: num1((x) => { const r = Math.round(x); return (Math.abs(x % 1) === 0.5 && r % 2 !== 0) ? r - 1 : r; }),
      round: [sm(['double'], 'long', (c, _, [x]) => Number.isNaN(x) ? 0 : R.toLong(Math.floor(x + 0.5)), 'Runden (Ergebnis long!)'), sm(['float'], 'int', (c, _, [x]) => Number.isNaN(x) ? 0 : R.toInt(Math.floor(x + 0.5)), 'Runden (Ergebnis int)')],
      random: [sm([], 'double', (c) => c.random(), 'Zufallszahl von 0.0 (inkl.) bis 1.0 (exkl.)')],
      sin: num1(Math.sin, 'Sinus (Bogenmaß)'), cos: num1(Math.cos, 'Kosinus (Bogenmaß)'), tan: num1(Math.tan, 'Tangens (Bogenmaß)'),
      asin: num1(Math.asin), acos: num1(Math.acos), atan: num1(Math.atan),
      atan2: [sm(['double', 'double'], 'double', (c, _, [y, x]) => Math.atan2(y, x))],
      hypot: [sm(['double', 'double'], 'double', (c, _, [x, y]) => Math.hypot(x, y), 'Wurzel aus x²+y²')],
      toRadians: num1((d) => d / 180 * Math.PI, 'Grad -> Bogenmaß'),
      toDegrees: num1((r) => r * 180 / Math.PI, 'Bogenmaß -> Grad'),
      log: num1(Math.log, 'Natürlicher Logarithmus'), log10: num1(Math.log10, 'Zehnerlogarithmus'), exp: num1(Math.exp, 'e^x'),
      signum: num1(Math.sign, 'Vorzeichen (-1.0, 0.0, 1.0)'),
      floorDiv: [sm(['int', 'int'], 'int', (c, _, [a, b]) => { if (b === 0) c.throw('ArithmeticException', '/ by zero'); return Math.floor(a / b) | 0; })],
      floorMod: [sm(['int', 'int'], 'int', (c, _, [a, b]) => { if (b === 0) c.throw('ArithmeticException', '/ by zero'); return ((a % b) + b) % b; })],
    },
  });

  // ---------- Wrapper-Klassen ----------
  function parseIntJava(c, s, radix = 10) {
    if (s === null) c.throw('NumberFormatException', 'Cannot parse null string: null');
    const ok = radix === 10 ? /^[+-]?\d+$/.test(s) : new RegExp('^[+-]?[0-9a-z]+$', 'i').test(s);
    const v = parseInt(s, radix);
    if (!ok || Number.isNaN(v) || v > 2147483647 || v < -2147483648) c.throw('NumberFormatException', `For input string: "${s}"` + (radix !== 10 ? ` under radix ${radix}` : ''));
    return v;
  }
  function parseDoubleJava(c, s) {
    if (s === null) c.throw('NullPointerException', null);
    const t = s.trim();
    if (!/^[+-]?(NaN|Infinity|((\d+\.?\d*|\.\d+)([eE][+-]?\d+)?)[fFdD]?)$/.test(t)) c.throw('NumberFormatException', t === '' ? 'empty String' : `For input string: "${s}"`);
    return Number(t.replace(/[fFdD]$/, ''));
  }
  Lib.parseIntJava = parseIntJava;
  Lib.parseDoubleJava = parseDoubleJava;
  const numInst = (prim) => ({
    intValue: [m([], 'int', (c, v) => R.convertPrim(v, prim, 'int'), 'als int')],
    doubleValue: [m([], 'double', (c, v) => v, 'als double')],
    longValue: [m([], 'long', (c, v) => R.convertPrim(v, prim, 'long'))],
    compareTo: [m([T.BOX[prim]], 'int', (c, v, [o]) => (v < nn(c, o) ? -1 : v > o ? 1 : 0), 'Vergleich (<0, 0, >0)')],
    equals: [m(['Object'], 'boolean', (c, v, [o], call) => o === v && (!call.argTypes[0] || !T.unboxed(call.argTypes[0]) || T.unboxed(call.argTypes[0]).name === prim), 'Gleicher Wert?')],
    hashCode: [m([], 'int', (c, v) => R.hashCode(v))],
    toString: [m([], 'String', (c, v) => R.formatPrim(v, T.prim[prim]))],
  });
  Lib.def('Number', { isAbstract: true });
  Lib.def('Integer', {
    info: 'Ganzzahl als Objekt (int)', superclass: 'Number', interfaces: ['Comparable<Integer>'],
    instanceOf: (v) => typeof v === 'number',
    fields: { MAX_VALUE: { type: 'int', static: true, value: 2147483647, info: 'Größter int-Wert' }, MIN_VALUE: { type: 'int', static: true, value: -2147483648, info: 'Kleinster int-Wert' } },
    methods: Object.assign(numInst('int'), {
      parseInt: [sm(['String'], 'int', (c, _, [s]) => parseIntJava(c, s), 'Text -> int, z. B. "42" -> 42'), sm(['String', 'int'], 'int', (c, _, [s, r]) => parseIntJava(c, s, r))],
      valueOf: [sm(['int'], 'Integer', (c, _, [v]) => v), sm(['String'], 'Integer', (c, _, [s]) => parseIntJava(c, s))],
      toString: [m([], 'String', (c, v) => String(v)), sm(['int'], 'String', (c, _, [v]) => String(v), 'int -> Text'), sm(['int', 'int'], 'String', (c, _, [v, r]) => v.toString(r))],
      toBinaryString: [sm(['int'], 'String', (c, _, [v]) => (v >>> 0).toString(2), 'Binärdarstellung')],
      toHexString: [sm(['int'], 'String', (c, _, [v]) => (v >>> 0).toString(16), 'Hexadezimaldarstellung')],
      compare: [sm(['int', 'int'], 'int', (c, _, [a, b]) => (a < b ? -1 : a > b ? 1 : 0))],
      sum: [sm(['int', 'int'], 'int', (c, _, [a, b]) => (a + b) | 0)],
      max: [sm(['int', 'int'], 'int', (c, _, [a, b]) => Math.max(a, b))],
      min: [sm(['int', 'int'], 'int', (c, _, [a, b]) => Math.min(a, b))],
      signum: [sm(['int'], 'int', (c, _, [a]) => Math.sign(a))],
    }),
  });
  Lib.def('Long', {
    superclass: 'Number', interfaces: ['Comparable<Long>'], instanceOf: (v) => typeof v === 'number',
    fields: { MAX_VALUE: { type: 'long', static: true, value: 9223372036854775807 }, MIN_VALUE: { type: 'long', static: true, value: -9223372036854775808 } },
    methods: Object.assign(numInst('long'), {
      parseLong: [sm(['String'], 'long', (c, _, [s]) => { if (s === null || !/^[+-]?\d+$/.test(s)) c.throw('NumberFormatException', `For input string: "${s}"`); return Number(s); })],
      valueOf: [sm(['long'], 'Long', (c, _, [v]) => v)],
      toString: [m([], 'String', (c, v) => String(v)), sm(['long'], 'String', (c, _, [v]) => String(v))],
    }),
  });
  Lib.def('Short', { superclass: 'Number', instanceOf: (v) => typeof v === 'number', fields: { MAX_VALUE: { type: 'short', static: true, value: 32767 }, MIN_VALUE: { type: 'short', static: true, value: -32768 } }, methods: numInst('short') });
  Lib.def('Byte', { superclass: 'Number', instanceOf: (v) => typeof v === 'number', fields: { MAX_VALUE: { type: 'byte', static: true, value: 127 }, MIN_VALUE: { type: 'byte', static: true, value: -128 } }, methods: numInst('byte') });
  Lib.def('Float', { superclass: 'Number', instanceOf: (v) => typeof v === 'number', methods: Object.assign(numInst('float'), {
    parseFloat: [sm(['String'], 'float', (c, _, [s]) => Math.fround(parseDoubleJava(c, s)))],
  }) });
  Lib.def('Double', {
    info: 'Kommazahl als Objekt (double)', superclass: 'Number', interfaces: ['Comparable<Double>'],
    instanceOf: (v) => typeof v === 'number',
    fields: {
      MAX_VALUE: { type: 'double', static: true, value: Number.MAX_VALUE }, MIN_VALUE: { type: 'double', static: true, value: Number.MIN_VALUE },
      POSITIVE_INFINITY: { type: 'double', static: true, value: Infinity }, NEGATIVE_INFINITY: { type: 'double', static: true, value: -Infinity },
      NaN: { type: 'double', static: true, value: NaN },
    },
    methods: Object.assign(numInst('double'), {
      parseDouble: [sm(['String'], 'double', (c, _, [s]) => parseDoubleJava(c, s), 'Text -> double, z. B. "3.5" -> 3.5')],
      valueOf: [sm(['double'], 'Double', (c, _, [v]) => v), sm(['String'], 'Double', (c, _, [s]) => parseDoubleJava(c, s))],
      toString: [m([], 'String', (c, v) => R.formatDouble(v)), sm(['double'], 'String', (c, _, [v]) => R.formatDouble(v))],
      isNaN: [sm(['double'], 'boolean', (c, _, [v]) => Number.isNaN(v)), m([], 'boolean', (c, v) => Number.isNaN(v))],
      isInfinite: [sm(['double'], 'boolean', (c, _, [v]) => Math.abs(v) === Infinity)],
      compare: [sm(['double', 'double'], 'int', (c, _, [a, b]) => (a < b ? -1 : a > b ? 1 : 0))],
      max: [sm(['double', 'double'], 'double', (c, _, [a, b]) => Math.max(a, b))],
      min: [sm(['double', 'double'], 'double', (c, _, [a, b]) => Math.min(a, b))],
      sum: [sm(['double', 'double'], 'double', (c, _, [a, b]) => a + b)],
    }),
  });
  Lib.def('Boolean', {
    interfaces: ['Comparable<Boolean>'], instanceOf: (v) => typeof v === 'boolean',
    fields: { TRUE: { type: 'Boolean', static: true, value: true }, FALSE: { type: 'Boolean', static: true, value: false } },
    methods: {
      parseBoolean: [sm(['String'], 'boolean', (c, _, [s]) => s !== null && s.toLowerCase() === 'true', 'Text -> boolean')],
      valueOf: [sm(['boolean'], 'Boolean', (c, _, [v]) => v)],
      booleanValue: [m([], 'boolean', (c, v) => v)],
      toString: [m([], 'String', (c, v) => String(v)), sm(['boolean'], 'String', (c, _, [v]) => String(v))],
      equals: [m(['Object'], 'boolean', (c, v, [o]) => v === o)],
      compareTo: [m(['Boolean'], 'int', (c, v, [o]) => (v === o ? 0 : v ? 1 : -1))],
      hashCode: [m([], 'int', (c, v) => (v ? 1231 : 1237))],
      logicalAnd: [sm(['boolean', 'boolean'], 'boolean', (c, _, [a, b]) => a && b)],
      logicalOr: [sm(['boolean', 'boolean'], 'boolean', (c, _, [a, b]) => a || b)],
      logicalXor: [sm(['boolean', 'boolean'], 'boolean', (c, _, [a, b]) => a !== b)],
    },
  });
  const ch1 = (f, info) => [sm(['char'], 'boolean', (c, _, [x]) => f(String.fromCharCode(x)), info)];
  Lib.def('Character', {
    info: 'Zeichen als Objekt (char)', interfaces: ['Comparable<Character>'], instanceOf: (v) => typeof v === 'number',
    fields: { MAX_VALUE: { type: 'char', static: true, value: 0xFFFF }, MIN_VALUE: { type: 'char', static: true, value: 0 } },
    methods: {
      isDigit: ch1((s) => /\p{Nd}/u.test(s), 'Ist es eine Ziffer 0–9?'),
      isLetter: ch1((s) => /\p{L}/u.test(s), 'Ist es ein Buchstabe?'),
      isLetterOrDigit: ch1((s) => /[\p{L}\p{Nd}]/u.test(s), 'Buchstabe oder Ziffer?'),
      isAlphabetic: ch1((s) => /\p{Alphabetic}/u.test(s)),
      isUpperCase: ch1((s) => /\p{Lu}/u.test(s), 'Großbuchstabe?'),
      isLowerCase: ch1((s) => /\p{Ll}/u.test(s), 'Kleinbuchstabe?'),
      isWhitespace: ch1((s) => /[\s]/.test(s) && s !== ' ', 'Leerraum (Leerzeichen, Tab, Zeilenumbruch)?'),
      toUpperCase: [sm(['char'], 'char', (c, _, [x]) => { const u = String.fromCharCode(x).toUpperCase(); return u.length === 1 ? u.charCodeAt(0) : x; }, 'In Großbuchstaben')],
      toLowerCase: [sm(['char'], 'char', (c, _, [x]) => String.fromCharCode(x).toLowerCase().charCodeAt(0), 'In Kleinbuchstaben')],
      getNumericValue: [sm(['char'], 'int', (c, _, [x]) => { const s = String.fromCharCode(x); if (/\d/.test(s)) return x - 48; if (/[a-z]/i.test(s)) return s.toLowerCase().charCodeAt(0) - 87; return -1; }, 'Zahlenwert einer Ziffer, z. B. \'7\' -> 7')],
      toString: [sm(['char'], 'String', (c, _, [x]) => String.fromCharCode(x), 'Zeichen -> Text'), m([], 'String', (c, v) => String.fromCharCode(v))],
      valueOf: [sm(['char'], 'Character', (c, _, [x]) => x)],
      charValue: [m([], 'char', (c, v) => v)],
      compareTo: [m(['Character'], 'int', (c, v, [o]) => v - nn(c, o))],
      equals: [m(['Object'], 'boolean', (c, v, [o]) => v === o)],
      hashCode: [m([], 'int', (c, v) => v)],
    },
  });

  // ---------- StringBuilder ----------
  const sbAppend = (ps, fmt) => m(ps, 'StringBuilder', (c, sb, [v]) => { sb.s += fmt(v); return sb; }, 'Hängt etwas an');
  Lib.def('StringBuilder', {
    info: 'Veränderbarer Text', interfaces: ['CharSequence'], instanceOf: (v) => v instanceof R.JStringBuilder,
    ctors: [{ params: [], fn: () => new R.JStringBuilder('') }, { params: ['String'], fn: (c, [s]) => new R.JStringBuilder(nn(c, s)) }, { params: ['int'], fn: () => new R.JStringBuilder('') }],
    methods: {
      append: [
        sbAppend(['String'], (v) => (v === null ? 'null' : v)), sbAppend(['char'], (v) => String.fromCharCode(v)),
        sbAppend(['int'], String), sbAppend(['long'], String), sbAppend(['double'], R.formatDouble), sbAppend(['float'], R.formatFloat),
        sbAppend(['boolean'], String), sbAppend(['char[]'], (a) => String.fromCharCode(...a.data)),
        gm(['Object'], 'StringBuilder', function* (c, sb, [v], call) { sb.s += yield* c.str(v, call.argTypes[0]); return sb; }),
      ],
      toString: [m([], 'String', (c, sb) => sb.s, 'Fertigen Text holen')],
      length: [m([], 'int', (c, sb) => sb.s.length, 'Anzahl der Zeichen')],
      charAt: [m(['int'], 'char', (c, sb, [i]) => { idx(c, i, sb.s.length, 'StringIndexOutOfBoundsException'); return sb.s.charCodeAt(i); })],
      reverse: [m([], 'StringBuilder', (c, sb) => { sb.s = [...sb.s].reverse().join(''); return sb; }, 'Text umdrehen')],
      insert: [
        m(['int', 'String'], 'StringBuilder', (c, sb, [i, s]) => { if (i < 0 || i > sb.s.length) c.throw('StringIndexOutOfBoundsException', `offset ${i}, length ${sb.s.length}`); sb.s = sb.s.slice(0, i) + s + sb.s.slice(i); return sb; }, 'An Position i einfügen'),
        m(['int', 'char'], 'StringBuilder', (c, sb, [i, ch]) => { if (i < 0 || i > sb.s.length) c.throw('StringIndexOutOfBoundsException', `offset ${i}, length ${sb.s.length}`); sb.s = sb.s.slice(0, i) + String.fromCharCode(ch) + sb.s.slice(i); return sb; }),
        m(['int', 'int'], 'StringBuilder', (c, sb, [i, v]) => { sb.s = sb.s.slice(0, i) + v + sb.s.slice(i); return sb; }),
      ],
      setCharAt: [m(['int', 'char'], 'void', (c, sb, [i, ch]) => { idx(c, i, sb.s.length, 'StringIndexOutOfBoundsException'); sb.s = sb.s.slice(0, i) + String.fromCharCode(ch) + sb.s.slice(i + 1); }, 'Zeichen an Position i ersetzen')],
      deleteCharAt: [m(['int'], 'StringBuilder', (c, sb, [i]) => { idx(c, i, sb.s.length, 'StringIndexOutOfBoundsException'); sb.s = sb.s.slice(0, i) + sb.s.slice(i + 1); return sb; }, 'Zeichen an Position i löschen')],
      delete: [m(['int', 'int'], 'StringBuilder', (c, sb, [a, b]) => { sb.s = sb.s.slice(0, a) + sb.s.slice(Math.min(b, sb.s.length)); return sb; })],
      indexOf: [m(['String'], 'int', (c, sb, [t]) => sb.s.indexOf(t))],
      setLength: [m(['int'], 'void', (c, sb, [n]) => { sb.s = n <= sb.s.length ? sb.s.slice(0, n) : sb.s + '\0'.repeat(n - sb.s.length); })],
      isEmpty: [m([], 'boolean', (c, sb) => sb.s.length === 0)],
    },
  });

  // ---------- Thread ----------
  Lib.def('Thread', {
    info: 'Programmfaden',
    methods: { sleep: [gsm(['long'], 'void', function* (c, _, [ms]) { yield* c.sleep(ms); }, 'Programm für ms Millisekunden anhalten')] },
  });

  // ---------- Exceptions ----------
  const EXC = [
    ['Throwable', 'Object', 'java.lang'], ['Exception', 'Throwable', 'java.lang'], ['Error', 'Throwable', 'java.lang'],
    ['RuntimeException', 'Exception', 'java.lang'], ['ArithmeticException', 'RuntimeException', 'java.lang'],
    ['IndexOutOfBoundsException', 'RuntimeException', 'java.lang'], ['ArrayIndexOutOfBoundsException', 'IndexOutOfBoundsException', 'java.lang'],
    ['StringIndexOutOfBoundsException', 'IndexOutOfBoundsException', 'java.lang'], ['NullPointerException', 'RuntimeException', 'java.lang'],
    ['IllegalArgumentException', 'RuntimeException', 'java.lang'], ['NumberFormatException', 'IllegalArgumentException', 'java.lang'],
    ['IllegalStateException', 'RuntimeException', 'java.lang'], ['ClassCastException', 'RuntimeException', 'java.lang'],
    ['UnsupportedOperationException', 'RuntimeException', 'java.lang'], ['NegativeArraySizeException', 'RuntimeException', 'java.lang'],
    ['StackOverflowError', 'Error', 'java.lang'], ['OutOfMemoryError', 'Error', 'java.lang'], ['InterruptedException', 'Exception', 'java.lang'],
    ['CloneNotSupportedException', 'Exception', 'java.lang'],
    ['NoSuchElementException', 'RuntimeException', 'java.util'], ['InputMismatchException', 'NoSuchElementException', 'java.util'],
    ['ConcurrentModificationException', 'RuntimeException', 'java.util'],
    ['IllegalFormatException', 'IllegalArgumentException', 'java.util'], ['IllegalFormatConversionException', 'IllegalFormatException', 'java.util'],
    ['MissingFormatArgumentException', 'IllegalFormatException', 'java.util'], ['UnknownFormatConversionException', 'IllegalFormatException', 'java.util'],
    ['PatternSyntaxException', 'IllegalArgumentException', 'java.util.regex'], ['IOException', 'Exception', 'java.io'],
  ];
  for (const [name, sup, pkg] of EXC) {
    const spec = { pkg, superclass: sup, throwable: true, info: name === 'Exception' ? 'Ausnahme (Fehler zur Laufzeit)' : 'Ausnahme' };
    spec.ctors = [
      { params: [], fn: (c, args, type, obj) => { obj.fields.message = null; } },
      { params: ['String'], fn: (c, [msg], type, obj) => { obj.fields.message = msg; } },
      { params: ['String', 'Throwable'], fn: (c, [msg, cause], type, obj) => { obj.fields.message = msg; obj.fields.cause = cause; } },
    ];
    if (name === 'Throwable') {
      spec.methods = {
        getMessage: [m([], 'String', (c, o) => o.fields.message, 'Fehlermeldung der Ausnahme')],
        getCause: [m([], 'Throwable', (c, o) => o.fields.cause || null)],
        toString: [m([], 'String', (c, o) => c.exceptionText(o), 'Name und Meldung')],
        printStackTrace: [gm([], 'void', function* (c, o) { c.out((yield* c.str(o, null)) + '\n' + (o.stack || []).map((s) => `\tat ${s}\n`).join(''), 'err'); }, 'Fehlerbericht ausgeben')],
      };
    }
    Lib.def(name, spec);
  }

  // =================================================================
  // java.util
  // =================================================================
  const listInstanceOf = (v) => v instanceof R.JList;
  function checkMod(c, l) { if (l.immutable) c.throw('UnsupportedOperationException', null); l.mod = (l.mod || 0) + 1; }
  function* indexOfEq(c, l, o) { for (let i = 0; i < l.data.length; i++) if (yield* c.equals(o, l.data[i])) return i; return -1; }

  Lib.def('Collection', { pkg: 'java.util', typeParams: ['E'], isInterface: true, interfaces: ['Iterable<E>'], iterable: 'E' });
  const LIST_METHODS = {
    add: [
      m(['E'], 'boolean', (c, l, [v]) => { checkMod(c, l); l.data.push(v); return true; }, 'Hängt ein Element hinten an'),
      m(['int', 'E'], 'void', (c, l, [i, v]) => { checkMod(c, l); if (i < 0 || i > l.data.length) c.throw('IndexOutOfBoundsException', `Index: ${i}, Size: ${l.data.length}`); l.data.splice(i, 0, v); }, 'Fügt an Position i ein'),
    ],
    get: [m(['int'], 'E', (c, l, [i]) => { idx(c, i, l.data.length); return l.data[i]; }, 'Element an Position i (ab 0)')],
    set: [m(['int', 'E'], 'E', (c, l, [i, v]) => { if (l.immutable) c.throw('UnsupportedOperationException', null); idx(c, i, l.data.length); const o = l.data[i]; l.data[i] = v; return o; }, 'Ersetzt das Element an Position i')],
    remove: [
      m(['int'], 'E', (c, l, [i]) => { checkMod(c, l); idx(c, i, l.data.length); return l.data.splice(i, 1)[0]; }, 'Entfernt das Element an Position i'),
      gm(['Object'], 'boolean', function* (c, l, [o]) { const i = yield* indexOfEq(c, l, o); if (i < 0) return false; checkMod(c, l); l.data.splice(i, 1); return true; }, 'Entfernt das erste passende Element'),
    ],
    size: [m([], 'int', (c, l) => l.data.length, 'Anzahl der Elemente')],
    isEmpty: [m([], 'boolean', (c, l) => l.data.length === 0, 'Ist die Liste leer?')],
    contains: [gm(['Object'], 'boolean', function* (c, l, [o]) { return (yield* indexOfEq(c, l, o)) >= 0; }, 'Ist das Element enthalten?')],
    indexOf: [gm(['Object'], 'int', function* (c, l, [o]) { return yield* indexOfEq(c, l, o); }, 'Position des Elements (oder -1)')],
    lastIndexOf: [gm(['Object'], 'int', function* (c, l, [o]) { for (let i = l.data.length - 1; i >= 0; i--) if (yield* c.equals(o, l.data[i])) return i; return -1; })],
    clear: [m([], 'void', (c, l) => { checkMod(c, l); l.data.length = 0; }, 'Alle Elemente entfernen')],
    addAll: [m(['Collection<E>'], 'boolean', (c, l, [o]) => { checkMod(c, l); const d = nn(c, o).data; l.data.push(...d); return d.length > 0; }, 'Alle Elemente einer anderen Sammlung anhängen')],
    toString: [gm([], 'String', function* (c, l) { return yield* c.str(l, null); })],
    equals: [gm(['Object'], 'boolean', function* (c, l, [o]) { if (!(o instanceof R.JList) || o.data.length !== l.data.length) return false; for (let i = 0; i < l.data.length; i++) if (!(yield* c.equals(l.data[i], o.data[i]))) return false; return true; })],
    hashCode: [m([], 'int', (c, l) => l.data.reduce((h, x) => (Math.imul(31, h) + R.hashCode(x)) | 0, 1))],
    getFirst: [m([], 'E', (c, l) => { if (!l.data.length) c.throw('NoSuchElementException', null); return l.data[0]; })],
    getLast: [m([], 'E', (c, l) => { if (!l.data.length) c.throw('NoSuchElementException', null); return l.data[l.data.length - 1]; })],
    of: [sm(['E...'], 'List<E>', (c, _, [a], call) => c.newList(call.type && call.type.args ? call.type.args[0] : null, a.data.slice(), true), 'Unveränderliche Liste', { typeParams: ['E'] })],
  };
  Lib.def('List', { pkg: 'java.util', typeParams: ['E'], isInterface: true, interfaces: ['Collection<E>'], iterable: 'E', instanceOf: listInstanceOf, info: 'Liste (Schnittstelle)', methods: LIST_METHODS });
  Lib.def('ArrayList', {
    pkg: 'java.util', typeParams: ['E'], interfaces: ['List<E>'], iterable: 'E', instanceOf: listInstanceOf,
    info: 'Dynamische Liste – wächst automatisch',
    ctors: [
      { params: [], fn: (c, args, type) => c.newList(type.args ? type.args[0] : null, []) },
      { params: ['int'], fn: (c, [n], type) => { if (n < 0) c.throw('IllegalArgumentException', 'Illegal Capacity: ' + n); return c.newList(type.args ? type.args[0] : null, []); } },
      { params: ['Collection<E>'], fn: (c, [o], type) => c.newList(type.args ? type.args[0] : null, nn(c, o).data.slice()) },
    ],
    methods: Object.assign({}, LIST_METHODS, { of: undefined }),
  });
  delete Lib.classes.get('ArrayList').methods.of;

  const setInstanceOf = (v) => v instanceof R.JSet;
  const SET_METHODS = {
    add: [m(['E'], 'boolean', (c, s, [v]) => { if (s.map.has(v)) return false; s.map.put(v, true); s.mod = (s.mod || 0) + 1; return true; }, 'Fügt ein Element hinzu (falls noch nicht enthalten)')],
    contains: [m(['Object'], 'boolean', (c, s, [v]) => s.map.has(v), 'Ist das Element enthalten?')],
    remove: [m(['Object'], 'boolean', (c, s, [v]) => { const had = s.map.has(v); s.map.remove(v); s.mod = (s.mod || 0) + 1; return had; }, 'Entfernt ein Element')],
    size: [m([], 'int', (c, s) => s.map.size, 'Anzahl der Elemente')],
    isEmpty: [m([], 'boolean', (c, s) => s.map.size === 0)],
    clear: [m([], 'void', (c, s) => s.map.clear())],
    addAll: [m(['Collection<E>'], 'boolean', (c, s, [o]) => { let ch = false; for (const v of nn(c, o).data) if (!s.map.has(v)) { s.map.put(v, true); ch = true; } return ch; })],
    toString: [gm([], 'String', function* (c, s) { return yield* c.str(s, null); })],
  };
  Lib.def('Set', { pkg: 'java.util', typeParams: ['E'], isInterface: true, interfaces: ['Collection<E>'], iterable: 'E', instanceOf: setInstanceOf, methods: SET_METHODS, info: 'Menge (Schnittstelle)' });
  Lib.def('HashSet', {
    pkg: 'java.util', typeParams: ['E'], interfaces: ['Set<E>'], iterable: 'E', instanceOf: setInstanceOf, info: 'Menge ohne Duplikate',
    ctors: [{ params: [], fn: (c, a, type) => new R.JSet(type.args ? type.args[0] : null) }],
    methods: SET_METHODS,
  });

  const mapInstanceOf = (v) => v instanceof R.JMap;
  const MAP_METHODS = {
    put: [m(['K', 'V'], 'V', (c, mp, [k, v]) => { mp.mod = (mp.mod || 0) + 1; return mp.put(k, v); }, 'Speichert Wert v unter Schlüssel k')],
    get: [m(['Object'], 'V', (c, mp, [k]) => { const v = mp.get(k); return v === undefined ? null : v; }, 'Wert zum Schlüssel (oder null)')],
    getOrDefault: [m(['Object', 'V'], 'V', (c, mp, [k, d]) => { const v = mp.get(k); return v === undefined ? d : v; }, 'Wert zum Schlüssel oder Standardwert')],
    containsKey: [m(['Object'], 'boolean', (c, mp, [k]) => mp.has(k), 'Gibt es den Schlüssel?')],
    containsValue: [m(['Object'], 'boolean', (c, mp, [v]) => [...mp.entries.values()].some((e) => e.value === v), 'Gibt es den Wert?')],
    remove: [m(['Object'], 'V', (c, mp, [k]) => { mp.mod = (mp.mod || 0) + 1; return mp.remove(k); }, 'Entfernt den Eintrag')],
    size: [m([], 'int', (c, mp) => mp.size, 'Anzahl der Einträge')],
    isEmpty: [m([], 'boolean', (c, mp) => mp.size === 0)],
    clear: [m([], 'void', (c, mp) => mp.clear())],
    keySet: [m([], 'Set<K>', (c, mp) => { const s = new R.JSet(mp.keyType); const ord = mp.ordered(); for (const e of ord) s.map.put(e.key, true); s.viewData = ord.map((e) => e.key); s.view = mp; return s; }, 'Alle Schlüssel')],
    values: [m([], 'Collection<V>', (c, mp) => c.newList(mp.valType, mp.ordered().map((e) => e.value)), 'Alle Werte')],
    entrySet: [m([], 'Set<Map.Entry<K,V>>', (c, mp) => { const s = new R.JSet(null); const es = mp.ordered().map((e) => new R.JEntry(e.key, e.value, mp.keyType, mp.valType, mp)); for (const e of es) s.map.put(e, true); s.viewData = es; s.view = mp; return s; }, 'Alle Einträge (Schlüssel + Wert)')],
    toString: [gm([], 'String', function* (c, mp) { return yield* c.str(mp, null); })],
  };
  Lib.def('Map', { pkg: 'java.util', typeParams: ['K', 'V'], isInterface: true, instanceOf: mapInstanceOf, methods: MAP_METHODS, info: 'Zuordnung Schlüssel -> Wert' });
  Lib.def('HashMap', {
    pkg: 'java.util', typeParams: ['K', 'V'], interfaces: ['Map<K,V>'], instanceOf: mapInstanceOf, info: 'Zuordnung Schlüssel -> Wert',
    ctors: [{ params: [], fn: (c, a, type) => new R.JMap(type.args ? type.args[0] : null, type.args ? type.args[1] : null) }],
    methods: MAP_METHODS,
  });
  Lib.def('Map.Entry', {
    pkg: 'java.util', typeParams: ['K', 'V'], isInterface: true, instanceOf: (v) => v instanceof R.JEntry,
    methods: {
      getKey: [m([], 'K', (c, e) => e.key, 'Schlüssel')],
      getValue: [m([], 'V', (c, e) => e.value, 'Wert')],
      setValue: [m(['V'], 'V', (c, e, [v]) => { const o = e.value; e.value = v; if (e.map) e.map.put(e.key, v); return o; })],
      toString: [gm([], 'String', function* (c, e) { return (yield* c.str(e.key, e.keyType)) + '=' + (yield* c.str(e.value, e.valType)); })],
    },
  });

  // ---------- Arrays & Collections ----------
  function* sortValues(c, arr, elemType) {
    const p = elemType && elemType.kind === 'prim';
    if (p) return arr.sort((a, b) => (a < b ? -1 : a > b ? 1 : (Object.is(a, -0) && b === 0 ? -1 : 0)));
    // Mergesort mit compareTo (auch für eigene Klassen)
    if (arr.length < 2) return arr;
    const mid = arr.length >> 1;
    const l = yield* sortValues(c, arr.slice(0, mid), elemType);
    const r = yield* sortValues(c, arr.slice(mid), elemType);
    let i = 0, j = 0, k = 0;
    while (i < l.length && j < r.length) arr[k++] = (yield* c.compare(r[j], l[i], elemType)) < 0 ? r[j++] : l[i++];
    while (i < l.length) arr[k++] = l[i++];
    while (j < r.length) arr[k++] = r[j++];
    return arr;
  }
  function* arrToString(c, a) {
    if (a === null) return 'null';
    const parts = [];
    for (const v of a.data) parts.push(yield* c.str(v, a.elemType));
    return '[' + parts.join(', ') + ']';
  }
  function* deepToString(c, a) {
    if (a === null) return 'null';
    const parts = [];
    for (const v of a.data) parts.push(v instanceof R.JArray ? yield* deepToString(c, v) : yield* c.str(v, a.elemType));
    return '[' + parts.join(', ') + ']';
  }
  const PRIM_ARR = ['int', 'double', 'char', 'boolean', 'long', 'float', 'short', 'byte'];
  Lib.def('Arrays', {
    pkg: 'java.util', info: 'Hilfsfunktionen für Arrays',
    methods: {
      toString: [gsm(['*[]'], 'String', function* (c, _, [a]) { return yield* arrToString(c, a); }, 'Array als Text, z. B. [1, 2, 3]')],
      deepToString: [gsm(['Object[]'], 'String', function* (c, _, [a]) { return yield* deepToString(c, a); }, 'Mehrdimensionales Array als Text')],
      sort: [
        gsm(['*[]'], 'void', function* (c, _, [a]) { nn(c, a); a.data = yield* sortValues(c, a.data.slice(), a.elemType); }, 'Sortiert das Array aufsteigend'),
        gsm(['*[]', 'int', 'int'], 'void', function* (c, _, [a, from, to]) { nn(c, a); const part = yield* sortValues(c, a.data.slice(from, to), a.elemType); a.data.splice(from, part.length, ...part); }, 'Sortiert den Bereich from..to-1'),
      ],
      fill: PRIM_ARR.map((p) => sm([p + '[]', p], 'void', (c, _, [a, v]) => { nn(c, a).data.fill(v); }, 'Füllt das ganze Array mit einem Wert'))
        .concat([sm(['Object[]', 'Object'], 'void', (c, _, [a, v]) => { nn(c, a).data.fill(v); })]),
      copyOf: PRIM_ARR.map((p) => sm([p + '[]', 'int'], p + '[]', (c, _, [a, n]) => copyOf(c, a, n), 'Kopie mit neuer Länge'))
        .concat([sm(['T[]', 'int'], 'T[]', (c, _, [a, n]) => copyOf(c, a, n), 'Kopie mit neuer Länge', { typeParams: ['T'] })]),
      copyOfRange: PRIM_ARR.map((p) => sm([p + '[]', 'int', 'int'], p + '[]', (c, _, [a, f, t]) => c.newArray(a.elemType, a.data.slice(f, t).concat(Array(Math.max(0, t - a.data.length)).fill(T.defaultValue(a.elemType)))), 'Kopie eines Bereichs'))
        .concat([sm(['T[]', 'int', 'int'], 'T[]', (c, _, [a, f, t]) => c.newArray(a.elemType, a.data.slice(f, t)), '', { typeParams: ['T'] })]),
      equals: [gsm(['*[]', '*[]'], 'boolean', function* (c, _, [a, b]) {
        if (a === b) return true; if (a === null || b === null || a.data.length !== b.data.length) return false;
        for (let i = 0; i < a.data.length; i++) if (!(yield* c.equals(a.data[i], b.data[i]))) return false; return true;
      }, 'Gleicher Inhalt?')],
      asList: [sm(['T...'], 'List<T>', (c, _, [a], call) => c.newList(call.type && call.type.args ? call.type.args[0] : null, a.data.slice()), 'Array -> Liste', { typeParams: ['T'] })],
      binarySearch: [sm(['int[]', 'int'], 'int', (c, _, [a, k]) => { let lo = 0, hi = a.data.length - 1; while (lo <= hi) { const mid = (lo + hi) >>> 1; if (a.data[mid] < k) lo = mid + 1; else if (a.data[mid] > k) hi = mid - 1; else return mid; } return -(lo + 1); }, 'Binäre Suche (Array muss sortiert sein)')],
    },
  });
  function copyOf(c, a, n) {
    if (n < 0) c.throw('NegativeArraySizeException', String(n));
    const d = a.data.slice(0, n);
    while (d.length < n) d.push(T.defaultValue(a.elemType));
    return c.newArray(a.elemType, d);
  }
  Lib.def('Collections', {
    pkg: 'java.util', info: 'Hilfsfunktionen für Listen',
    methods: {
      sort: [gsm(['List<T>'], 'void', function* (c, _, [l]) { checkMod(c, l); l.data = yield* sortValues(c, l.data.slice(), l.elemType); }, 'Sortiert die Liste aufsteigend', { typeParams: ['T'] })],
      reverse: [sm(['List<T>'], 'void', (c, _, [l]) => { checkMod(c, l); l.data.reverse(); }, 'Kehrt die Reihenfolge um', { typeParams: ['T'] })],
      shuffle: [sm(['List<T>'], 'void', (c, _, [l]) => { checkMod(c, l); for (let i = l.data.length - 1; i > 0; i--) { const j = Math.floor(c.random() * (i + 1)); [l.data[i], l.data[j]] = [l.data[j], l.data[i]]; } }, 'Mischt die Liste zufällig', { typeParams: ['T'] })],
      swap: [sm(['List<T>', 'int', 'int'], 'void', (c, _, [l, i, j]) => { idx(c, i, l.data.length); idx(c, j, l.data.length); [l.data[i], l.data[j]] = [l.data[j], l.data[i]]; }, 'Tauscht zwei Elemente', { typeParams: ['T'] })],
      max: [gsm(['Collection<T>'], 'T', function* (c, _, [l]) { if (!l.data.length) c.throw('NoSuchElementException', null); let b = l.data[0]; for (const v of l.data) if ((yield* c.compare(v, b, l.elemType)) > 0) b = v; return b; }, 'Größtes Element', { typeParams: ['T'] })],
      min: [gsm(['Collection<T>'], 'T', function* (c, _, [l]) { if (!l.data.length) c.throw('NoSuchElementException', null); let b = l.data[0]; for (const v of l.data) if ((yield* c.compare(v, b, l.elemType)) < 0) b = v; return b; }, 'Kleinstes Element', { typeParams: ['T'] })],
      frequency: [gsm(['Collection<T>', 'Object'], 'int', function* (c, _, [l, o]) { let n = 0; for (const v of l.data) if (yield* c.equals(o, v)) n++; return n; }, 'Wie oft kommt o vor?', { typeParams: ['T'] })],
    },
  });

  // ---------- Scanner ----------
  function* fillToken(c, sc) {
    while (!/\S/.test(sc.buf)) {
      const line = yield* c.readLine();
      if (line === null) c.throw('NoSuchElementException', null);
      sc.buf += line + '\n';
    }
  }
  function peekToken(sc) { const mm = /^\s*(\S+)/.exec(sc.buf); return mm ? mm[1] : null; }
  function takeToken(sc) { const mm = /^\s*(\S+)/.exec(sc.buf); sc.buf = sc.buf.slice(mm[0].length); return mm[1]; }
  function scanNum(kind) {
    return function* (c, sc) {
      if (sc.closed) c.throw('IllegalStateException', 'Scanner closed');
      yield* fillToken(c, sc);
      const tok = peekToken(sc);
      const okInt = /^[+-]?\d+$/.test(tok) && (kind !== 'int' || Math.abs(Number(tok)) <= 2147483648) && !(kind === 'int' && Number(tok) === 2147483648);
      const okDbl = /^[+-]?(\d+([.,]\d*)?|[.,]\d+)([eE][+-]?\d+)?$/.test(tok);
      if ((kind === 'double' && !okDbl) || (kind !== 'double' && !okInt)) {
        c.hintOnce('scanner-falscher-typ', { eingabe: tok, art: kind });
        c.throw('InputMismatchException', `For input string: "${tok}"`);
      }
      takeToken(sc);
      sc.last = 'token';
      return kind === 'double' ? Number(tok.replace(',', '.')) : Number(tok);
    };
  }
  Lib.def('Scanner', {
    pkg: 'java.util', info: 'Liest Eingaben von der Tastatur',
    ctors: [{ params: ['InputStream'], fn: () => new R.JScanner() }, { params: ['String'], fn: (c, [s]) => { const sc = new R.JScanner(); sc.buf = s; sc.fixed = true; return sc; } }],
    methods: {
      nextInt: [gm([], 'int', scanNum('int'), 'Liest eine ganze Zahl')],
      nextLong: [gm([], 'long', scanNum('long'))],
      nextDouble: [gm([], 'double', scanNum('double'), 'Liest eine Kommazahl')],
      next: [gm([], 'String', function* (c, sc) { yield* fillToken(c, sc); sc.last = 'token'; return takeToken(sc); }, 'Liest ein Wort (bis zum Leerzeichen)')],
      nextBoolean: [gm([], 'boolean', function* (c, sc) { yield* fillToken(c, sc); const t = peekToken(sc); if (!/^(true|false)$/i.test(t)) c.throw('InputMismatchException', `For input string: "${t}"`); takeToken(sc); sc.last = 'token'; return t.toLowerCase() === 'true'; })],
      nextLine: [gm([], 'String', function* (c, sc) {
        if (sc.closed) c.throw('IllegalStateException', 'Scanner closed');
        if (sc.buf.length === 0) {
          if (sc.fixed) c.throw('NoSuchElementException', 'No line found');
          const line = yield* c.readLine();
          if (line === null) c.throw('NoSuchElementException', 'No line found');
          sc.buf += line + '\n';
        }
        const k = sc.buf.indexOf('\n');
        const res = k < 0 ? sc.buf : sc.buf.slice(0, k);
        sc.buf = k < 0 ? '' : sc.buf.slice(k + 1);
        if (res === '' && sc.last === 'token') c.hint('nextline-nach-nextint', {});
        sc.last = 'line';
        return res;
      }, 'Liest eine ganze Zeile')],
      hasNextInt: [gm([], 'boolean', function* (c, sc) { yield* fillToken(c, sc); return /^[+-]?\d+$/.test(peekToken(sc)); }, 'Kommt als Nächstes eine ganze Zahl?')],
      hasNextDouble: [gm([], 'boolean', function* (c, sc) { yield* fillToken(c, sc); return /^[+-]?(\d+([.,]\d*)?|[.,]\d+)$/.test(peekToken(sc)); })],
      hasNext: [gm([], 'boolean', function* (c, sc) { if (sc.fixed) return /\S/.test(sc.buf); yield* fillToken(c, sc); return true; }, 'Gibt es noch ein Wort?')],
      hasNextLine: [gm([], 'boolean', function* (c, sc) { if (sc.fixed) return sc.buf.length > 0; return true; })],
      close: [m([], 'void', (c, sc) => { sc.closed = true; }, 'Scanner schließen')],
    },
  });

  // ---------- Random (wie java.util.Random) ----------
  const MASK48 = (1n << 48n) - 1n;
  function nextBits(r, bits) {
    r.seed = (r.seed * 0x5DEECE66Dn + 0xBn) & MASK48;
    return Number(BigInt.asIntN(32, r.seed >> BigInt(48 - bits)));
  }
  function nextIntBound(c, r, bound) {
    if (bound <= 0) c.throw('IllegalArgumentException', 'bound must be positive');
    let rr = nextBits(r, 31);
    const mm = bound - 1;
    if ((bound & mm) === 0) return Number((BigInt(bound) * BigInt(rr)) >> 31n);
    for (let u = rr; u - (rr = u % bound) + mm > 2147483647 || u - rr + mm < 0; u = nextBits(r, 31));
    return rr;
  }
  Lib.def('Random', {
    pkg: 'java.util', info: 'Zufallszahlen-Generator',
    ctors: [
      { params: [], fn: (c) => new R.JRandom(Math.floor(c.random() * 2 ** 48)) },
      { params: ['long'], fn: (c, [s]) => new R.JRandom(s) },
    ],
    methods: {
      nextInt: [
        m([], 'int', (c, r) => nextBits(r, 32), 'Beliebige int-Zufallszahl'),
        m(['int'], 'int', (c, r, [b]) => nextIntBound(c, r, b), 'Zufallszahl von 0 bis b-1'),
        m(['int', 'int'], 'int', (c, r, [a, b]) => { if (a >= b) c.throw('IllegalArgumentException', 'bound must be greater than origin'); return a + nextIntBound(c, r, b - a); }, 'Zufallszahl von a bis b-1'),
      ],
      nextDouble: [m([], 'double', (c, r) => (nextBits(r, 26) * 134217728 + (nextBits(r, 27) >>> 0)) / 9007199254740992, 'Zufallszahl von 0.0 bis unter 1.0')],
      nextBoolean: [m([], 'boolean', (c, r) => nextBits(r, 1) !== 0, 'Zufällig true oder false')],
      setSeed: [m(['long'], 'void', (c, r, [s]) => r.setSeed(s))],
    },
  });

  JL.Lib = Lib;
})(typeof window !== 'undefined' ? (window.JL = window.JL || {}) : (globalThis.JL = globalThis.JL || {}));
