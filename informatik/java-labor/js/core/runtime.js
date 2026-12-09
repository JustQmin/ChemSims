/* ============================================================
 * Java-Labor – Laufzeitwerte
 * ------------------------------------------------------------
 * Darstellung der Java-Werte in JavaScript:
 *   int, long, short, byte, char, float, double -> JS-Zahl
 *   boolean -> JS-boolean, String -> JS-String, null -> null
 *   Objekte -> JObject, Arrays -> JArray, ArrayList -> JList, …
 * Ob eine Zahl als char oder double ausgegeben wird, entscheidet
 * der statische Typ (vom Checker ermittelt).
 * ============================================================ */
(function (JL) {
  'use strict';
  const T = JL.Types;

  let nextId = 1;
  const R = {};
  R.resetIds = () => { nextId = 1; };
  R.newId = () => nextId++;

  /** Objekt einer selbst geschriebenen (oder eingebauten Exception-)Klasse. */
  class JObject {
    constructor(cls) { this.cls = cls; this.fields = Object.create(null); this.id = nextId++; }
  }
  class JArray {
    constructor(elemType, data) { this.elemType = elemType; this.data = data; this.id = nextId++; }
  }
  /** ArrayList / List */
  class JList {
    constructor(elemType, data, immutable) { this.elemType = elemType || null; this.data = data || []; this.id = nextId++; this.immutable = !!immutable; this.kind = 'ArrayList'; }
  }
  /** HashMap mit Java-ähnlicher Iterationsreihenfolge (nach Hash-Buckets). */
  class JMap {
    constructor(keyType, valType) { this.keyType = keyType || null; this.valType = valType || null; this.entries = new Map(); this.id = nextId++; this.cap = 16; this.order = 0; }
    keyOf(k) { return (k && typeof k === 'object') ? k : (typeof k) + ':' + String(k); }
    get size() { return this.entries.size; }
    has(k) { return this.entries.has(this.keyOf(k)); }
    get(k) { const e = this.entries.get(this.keyOf(k)); return e ? e.value : undefined; }
    put(k, v) {
      const key = this.keyOf(k);
      const e = this.entries.get(key);
      if (e) { const old = e.value; e.value = v; return old; }
      this.entries.set(key, { key: k, value: v, n: this.order++ });
      while (this.entries.size > this.cap * 0.75) this.cap *= 2;
      return null;
    }
    remove(k) { const key = this.keyOf(k); const e = this.entries.get(key); if (!e) return null; this.entries.delete(key); return e.value; }
    clear() { this.entries.clear(); }
    /** Einträge in der Reihenfolge, in der Java sie ausgeben würde. */
    ordered() {
      const cap = this.cap;
      return [...this.entries.values()].map((e) => ({ e, b: (spread(R.hashCode(e.key)) & (cap - 1)) }))
        .sort((a, b) => a.b - b.b || a.e.n - b.e.n).map((x) => x.e);
    }
  }
  function spread(h) { return (h ^ (h >>> 16)) | 0; }
  /** HashSet – intern eine JMap */
  class JSet {
    constructor(elemType) { this.elemType = elemType || null; this.map = new JMap(elemType, null); this.id = nextId++; this.kind = 'HashSet'; }
    get data() { return this.viewData || this.map.ordered().map((e) => e.key); }
  }
  class JStringBuilder { constructor(s) { this.s = s || ''; this.id = nextId++; } }
  class JEntry { constructor(key, value, kt, vt, map) { this.key = key; this.value = value; this.keyType = kt; this.valType = vt; this.map = map; this.id = nextId++; } }
  class JScanner { constructor() { this.id = nextId++; this.buf = ''; this.last = null; this.closed = false; } }
  class JRandom { constructor(seed) { this.id = nextId++; this.setSeed(seed); } setSeed(s) { this.seed = (BigInt.asIntN(64, BigInt(s)) ^ 0x5DEECE66Dn) & ((1n << 48n) - 1n); } }
  /** Aufzählungskonstante (enum) */
  class JEnum extends JObject {
    constructor(cls, name, ordinal) { super(cls); this.name = name; this.ordinal = ordinal; }
  }

  /** Wird geworfen, wenn eine Java-Exception auftritt (obj ist ein JObject). */
  class JavaThrow {
    constructor(obj, loc, info) { this.obj = obj; this.loc = loc || null; this.info = info || null; }
  }

  Object.assign(R, { JObject, JArray, JList, JMap, JSet, JStringBuilder, JEntry, JScanner, JRandom, JEnum, JavaThrow });

  // ---------- Hashcodes wie in Java ----------
  R.stringHash = (s) => { let h = 0; for (let i = 0; i < s.length; i++) h = (Math.imul(31, h) + s.charCodeAt(i)) | 0; return h; };
  R.identityHash = (o) => (Math.imul(o.id, 0x9E3779B1) >>> 1) | 0;
  R.hashCode = (v) => {
    if (v === null || v === undefined) return 0;
    if (typeof v === 'string') return R.stringHash(v);
    if (typeof v === 'boolean') return v ? 1231 : 1237;
    if (typeof v === 'number') {
      if (Number.isInteger(v) && v >= -2147483648 && v <= 2147483647) return v | 0;
      const f = new Float64Array([v]); const u = new Int32Array(f.buffer); return (u[0] ^ u[1]) | 0;
    }
    return R.identityHash(v);
  };
  R.hexHash = (o) => (R.identityHash(o) >>> 0).toString(16);

  // ---------- Zahlen formatieren wie Java ----------
  R.formatDouble = (x) => {
    if (Number.isNaN(x)) return 'NaN';
    if (x === Infinity) return 'Infinity';
    if (x === -Infinity) return '-Infinity';
    if (x === 0) return (1 / x < 0) ? '-0.0' : '0.0';
    const a = Math.abs(x);
    if (a >= 1e-3 && a < 1e7) {
      let s = String(x);
      if (s.includes('e')) s = x.toFixed(20).replace(/0+$/, '');
      if (!s.includes('.')) s += '.0';
      return s;
    }
    let [m, e] = x.toExponential().split('e');
    if (!m.includes('.')) m += '.0';
    return m + 'E' + (e[0] === '+' ? e.slice(1) : e);
  };
  R.formatFloat = (x) => {
    if (!Number.isFinite(x) || x === 0) return R.formatDouble(x);
    // kürzeste Darstellung, die wieder denselben float ergibt
    let s = null;
    for (let p = 1; p <= 9; p++) {
      const c = Number(x.toPrecision(p));
      if (Math.fround(c) === x) { s = c; break; }
    }
    return R.formatDouble(s === null ? x : s);
  };

  /** Konvertiert einen Wert für die Anzeige (ohne toString()-Aufrufe eigener Klassen). */
  R.formatPrim = (v, t) => {
    if (v === null || v === undefined) return 'null';
    const p = t && T.unboxed(t);
    if (p) {
      switch (p.name) {
        case 'char': return String.fromCharCode(v);
        case 'double': return R.formatDouble(v);
        case 'float': return R.formatFloat(v);
        case 'boolean': return v ? 'true' : 'false';
        default: return String(v);
      }
    }
    if (typeof v === 'string') return v;
    if (typeof v === 'boolean') return String(v);
    if (typeof v === 'number') return Number.isInteger(v) ? String(v) : R.formatDouble(v);
    return null; // kein einfacher Wert
  };

  /** Java-typischer Name eines Array-Typs, z. B. [I für int[] */
  R.arrayTypeCode = (t) => {
    const codes = { int: 'I', double: 'D', boolean: 'Z', char: 'C', long: 'J', float: 'F', short: 'S', byte: 'B' };
    if (t.kind === 'array') return '[' + R.arrayTypeCode(t.elem);
    if (t.kind === 'prim') return codes[t.name];
    return 'L' + (t.name === 'String' ? 'java.lang.String' : t.name) + ';';
  };

  /** Statischer → Laufzeittyp eines Wertes (für Anzeige ohne Typinfo). */
  R.guessType = (v) => {
    if (typeof v === 'string') return T.STRING;
    if (typeof v === 'boolean') return T.BOOLEAN;
    if (typeof v === 'number') return Number.isInteger(v) ? T.INT : T.DOUBLE;
    return null;
  };

  // ---------- Zahlen-Umwandlungen ----------
  R.toInt = (x) => {
    if (Number.isNaN(x)) return 0;
    if (x >= 2147483647) return 2147483647;
    if (x <= -2147483648) return -2147483648;
    return Math.trunc(x) | 0;
  };
  R.toLong = (x) => {
    if (Number.isNaN(x)) return 0;
    if (x >= 9223372036854775807) return 9223372036854775807;
    if (x <= -9223372036854775808) return -9223372036854775808;
    return Math.trunc(x);
  };
  /** Primitive Umwandlung (Cast oder implizit) von beliebiger Zahl auf Zieltyp. */
  R.convertPrim = (v, from, to) => {
    if (from === to) return v;
    if (to === 'boolean' || from === 'boolean') return v;
    const isFloat = from === 'double' || from === 'float';
    switch (to) {
      case 'double': return v;
      case 'float': return Math.fround(v);
      case 'long': return isFloat ? R.toLong(v) : v;
      case 'int': return isFloat ? R.toInt(v) : (from === 'long' ? wrapLongToInt(v) : v | 0);
      case 'short': return ((isFloat ? R.toInt(v) : intOf(v, from)) << 16) >> 16;
      case 'byte': return ((isFloat ? R.toInt(v) : intOf(v, from)) << 24) >> 24;
      case 'char': return (isFloat ? R.toInt(v) : intOf(v, from)) & 0xFFFF;
    }
    return v;
  };
  function intOf(v, from) { return from === 'long' ? wrapLongToInt(v) : v | 0; }
  function wrapLongToInt(v) {
    if (Number.isSafeInteger(v)) return Number(BigInt.asIntN(32, BigInt(v)));
    return Number(BigInt.asIntN(32, BigInt(Math.trunc(v))));
  }
  R.wrapLong = (v) => {
    if (Number.isSafeInteger(v)) return v;
    if (!Number.isFinite(v)) return v;
    return Number(BigInt.asIntN(64, BigInt(Math.trunc(v))));
  };

  JL.Runtime = R;
})(typeof window !== 'undefined' ? (window.JL = window.JL || {}) : (globalThis.JL = globalThis.JL || {}));
