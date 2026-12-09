/* ============================================================
 * Java-Labor – Typsystem
 * ------------------------------------------------------------
 * Typen sind einfache Objekte:
 *   {kind:'prim',  name:'int'}                 primitive Typen
 *   {kind:'class', name:'String', args:[...]}  Klassen (args = Generics oder null)
 *   {kind:'array', elem:<Typ>}                 Arrays
 *   {kind:'typevar', name:'E'}                 Typparameter
 *   {kind:'null'} / {kind:'void'} / {kind:'unknown'}
 * 'unknown' entsteht nach einem Fehler und unterdrückt Folgefehler.
 * ============================================================ */
(function (JL) {
  'use strict';

  const PRIMS = ['boolean', 'byte', 'short', 'char', 'int', 'long', 'float', 'double'];
  const prim = {};
  for (const p of PRIMS) prim[p] = Object.freeze({ kind: 'prim', name: p });

  const T = {
    PRIMS,
    prim,
    VOID: Object.freeze({ kind: 'void', name: 'void' }),
    NULL: Object.freeze({ kind: 'null', name: 'null' }),
    UNKNOWN: Object.freeze({ kind: 'unknown', name: '?' }),
  };

  T.cls = (name, args) => ({ kind: 'class', name, args: args && args.length ? args : null });
  T.array = (elem, dims = 1) => {
    let t = elem;
    for (let i = 0; i < dims; i++) t = { kind: 'array', elem: t };
    return t;
  };
  T.typevar = (name) => ({ kind: 'typevar', name });

  T.STRING = T.cls('String');
  T.OBJECT = T.cls('Object');
  T.INT = prim.int;
  T.DOUBLE = prim.double;
  T.BOOLEAN = prim.boolean;
  T.CHAR = prim.char;
  T.LONG = prim.long;

  // Wrapper-Klassen (Autoboxing)
  T.BOX = { int: 'Integer', double: 'Double', boolean: 'Boolean', char: 'Character', long: 'Long', float: 'Float', short: 'Short', byte: 'Byte' };
  T.UNBOX = {};
  for (const k in T.BOX) T.UNBOX[T.BOX[k]] = k;

  T.isPrim = (t) => t && t.kind === 'prim';
  T.isUnknown = (t) => !t || t.kind === 'unknown';
  T.isRef = (t) => t && (t.kind === 'class' || t.kind === 'array' || t.kind === 'null' || t.kind === 'typevar');
  T.isString = (t) => t && t.kind === 'class' && t.name === 'String';
  T.isArray = (t) => t && t.kind === 'array';
  T.isVoid = (t) => t && t.kind === 'void';

  /** Liefert den primitiven Typ (auch für Wrapper wie Integer) oder null. */
  T.unboxed = (t) => {
    if (!t) return null;
    if (t.kind === 'prim') return t;
    if (t.kind === 'class' && T.UNBOX[t.name]) return prim[T.UNBOX[t.name]];
    return null;
  };
  T.boxed = (t) => (t.kind === 'prim' ? T.cls(T.BOX[t.name]) : t);

  const NUMERIC = new Set(['byte', 'short', 'char', 'int', 'long', 'float', 'double']);
  const INTEGRAL = new Set(['byte', 'short', 'char', 'int', 'long']);
  T.isNumeric = (t) => { const u = T.unboxed(t); return !!u && NUMERIC.has(u.name); };
  T.isIntegral = (t) => { const u = T.unboxed(t); return !!u && INTEGRAL.has(u.name); };
  T.isBoolean = (t) => { const u = T.unboxed(t); return !!u && u.name === 'boolean'; };

  /** Binäre numerische Typanpassung (JLS 5.6.2). */
  T.promoteBinary = (a, b) => {
    const x = T.unboxed(a).name, y = T.unboxed(b).name;
    if (x === 'double' || y === 'double') return prim.double;
    if (x === 'float' || y === 'float') return prim.float;
    if (x === 'long' || y === 'long') return prim.long;
    return prim.int;
  };
  /** Unäre numerische Typanpassung: byte/short/char -> int. */
  T.promoteUnary = (a) => {
    const x = T.unboxed(a).name;
    return (x === 'byte' || x === 'short' || x === 'char') ? prim.int : prim[x];
  };

  // Erweiternde primitive Umwandlungen (JLS 5.1.2)
  const WIDEN = {
    byte: ['short', 'int', 'long', 'float', 'double'],
    short: ['int', 'long', 'float', 'double'],
    char: ['int', 'long', 'float', 'double'],
    int: ['long', 'float', 'double'],
    long: ['float', 'double'],
    float: ['double'],
    double: [], boolean: [],
  };
  T.primWidens = (from, to) => from === to || WIDEN[from].includes(to);

  T.equals = (a, b) => {
    if (a === b) return true;
    if (!a || !b || a.kind !== b.kind) return false;
    switch (a.kind) {
      case 'prim': case 'typevar': return a.name === b.name;
      case 'array': return T.equals(a.elem, b.elem);
      case 'class':
        if (a.name !== b.name) return false;
        if (!a.args || !b.args) return true; // Raw-Types sind tolerant
        return a.args.length === b.args.length && a.args.every((x, i) => T.equals(x, b.args[i]));
      default: return true;
    }
  };

  T.toString = (t) => {
    if (!t) return '?';
    switch (t.kind) {
      case 'array': return T.toString(t.elem) + '[]';
      case 'class': return t.args ? `${t.name}<${t.args.map(T.toString).join(', ')}>` : t.name;
      default: return t.name;
    }
  };

  T.defaultValue = (t) => {
    if (t.kind !== 'prim') return null;
    return t.name === 'boolean' ? false : 0;
  };

  /** Ersetzt Typvariablen (z. B. E -> Integer). */
  T.subst = (t, map) => {
    if (!t || !map) return t;
    switch (t.kind) {
      case 'typevar': return map[t.name] || t;
      case 'array': return { kind: 'array', elem: T.subst(t.elem, map) };
      case 'class': return t.args ? T.cls(t.name, t.args.map((a) => T.subst(a, map))) : t;
      default: return t;
    }
  };

  /**
   * Parst Typ-Strings aus der Bibliothek, z. B. "ArrayList<E>", "int[]", "Map.Entry<K,V>", "*[]".
   * typeVars: Menge der Namen, die als Typvariablen gelten.
   */
  T.parse = (str, typeVars) => {
    let i = 0;
    const s = str.replace(/\s+/g, '');
    function name() {
      const m = /^[A-Za-z_*?]\w*(?:\.[A-Za-z_]\w*)*/.exec(s.slice(i));
      if (!m) throw new Error('Typ nicht lesbar: ' + str);
      i += m[0].length;
      return m[0];
    }
    function type() {
      const n = name();
      let t;
      if (prim[n]) t = prim[n];
      else if (n === 'void') t = T.VOID;
      else if (n === '*') t = { kind: 'anyarray' }; // Platzhalter: beliebiges Array
      else if (typeVars && typeVars.has(n)) t = T.typevar(n);
      else {
        let args = null;
        if (s[i] === '<') {
          i++; args = [type()];
          while (s[i] === ',') { i++; args.push(type()); }
          i++; // '>'
        }
        t = T.cls(n, args);
      }
      while (s.startsWith('[]', i)) { i += 2; t = t.kind === 'anyarray' ? t : T.array(t); }
      return t;
    }
    const t = type();
    if (s.startsWith('...', i)) return { type: T.array(t), varargs: true };
    return t;
  };

  JL.Types = T;
})(typeof window !== 'undefined' ? (window.JL = window.JL || {}) : (globalThis.JL = globalThis.JL || {}));
