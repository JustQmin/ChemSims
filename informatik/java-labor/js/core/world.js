/* ============================================================
 * Java-Labor – "Welt" aller Klassen (eingebaut + selbst geschrieben)
 * ------------------------------------------------------------
 * ClassInfo-Felder:
 *   name, builtin, spec|decl, pkg, typeParams[], isInterface, isAbstract, isEnum,
 *   superType (Typ), superCls (ClassInfo), interfaces [Typ],
 *   fields  Map name -> FieldInfo {name, type, isStatic, isFinal, isPrivate, cls, value?, decl?}
 *   methods Map name -> [MethodInfo]
 *   ctors   [MethodInfo]
 * MethodInfo: {name, cls, params[Typ], paramNames[], ret, isStatic, isAbstract,
 *   varargs, typeParams[], fn?, gen?, decl?, info, access}
 * ============================================================ */
(function (JL) {
  'use strict';
  const T = JL.Types;

  class World {
    constructor(opts = {}) {
      this.classes = new Map();
      this.processing = !!opts.processing;
      for (const [name, spec] of JL.Lib.classes) {
        if (spec.processing && !this.processing) continue; // Processing-Klassen nur im Processing-Modus
        this.classes.set(name, this.fromSpec(spec));
      }
      for (const ci of this.classes.values()) this.linkSuper(ci);
    }

    fromSpec(spec) {
      const ci = {
        name: spec.name, builtin: true, spec, pkg: spec.pkg, typeParams: spec.typeParams || [],
        isInterface: !!spec.isInterface, isAbstract: !!spec.isAbstract || !!spec.isInterface, isEnum: false,
        throwable: !!spec.throwable, info: spec.info || '',
        fields: new Map(), methods: new Map(), ctors: [], _specParsed: false,
      };
      const tv = new Set(ci.typeParams);
      ci.superType = spec.superclass ? T.parse(spec.superclass, tv) : (spec.name !== 'Object' && !spec.isInterface ? T.OBJECT : null);
      ci.interfaces = (spec.interfaces || []).map((s) => T.parse(s, tv));
      return ci;
    }
    /** Mitglieder eingebauter Klassen werden erst bei Bedarf eingelesen. */
    ensureMembers(ci) {
      if (!ci.builtin || ci._specParsed) return;
      ci._specParsed = true;
      const spec = ci.spec;
      const tv = new Set(ci.typeParams);
      for (const [name, f] of Object.entries(spec.fields)) {
        ci.fields.set(name, { name, type: T.parse(f.type, tv), isStatic: !!f.static, isFinal: f.final === undefined ? true : !!f.final, cls: ci, value: f.value, info: f.info || '', builtin: true, access: 'public' });
      }
      for (const [name, list] of Object.entries(spec.methods)) {
        if (!list) continue;
        ci.methods.set(name, list.map((o) => this.methodFromSpec(ci, name, o, tv)));
      }
      if (spec.ctors) ci.ctors = spec.ctors.map((o) => this.methodFromSpec(ci, '<init>', Object.assign({ ret: 'void' }, o), tv));
    }
    methodFromSpec(ci, name, o, classTv) {
      const tv = new Set([...classTv, ...(o.typeParams || [])]);
      let varargs = false;
      const params = o.params.map((p) => {
        const r = T.parse(p, tv);
        if (r && r.varargs) { varargs = true; return r.type; }
        return r;
      });
      return {
        name, cls: ci, params, paramNames: o.paramNames || params.map((_, i) => 'arg' + i), ret: T.parse(o.ret || 'void', tv),
        isStatic: !!o.static, isAbstract: !!o.abstract, varargs, typeParams: o.typeParams || [], fn: o.fn, gen: !!o.gen, info: o.info || '',
        access: 'public', builtin: true,
      };
    }
    linkSuper(ci) {
      ci.superCls = ci.superType ? this.classes.get(ci.superType.name) || null : null;
    }

    get(name) { return this.classes.get(name) || null; }
    classOf(t) { return t && t.kind === 'class' ? this.get(t.name) : null; }

    /** Alle direkten Obertypen (Klasse + Interfaces) als Typen. */
    directSupers(ci) {
      const res = [];
      if (ci.superType) res.push(ci.superType);
      for (const i of ci.interfaces) res.push(i);
      if (ci.isInterface && !ci.interfaces.length && ci.name !== 'Object') res.push(T.OBJECT);
      return res;
    }

    isSubclass(a, b) {
      if (!a || !b) return false;
      if (a === b || b.name === 'Object') return true;
      const seen = new Set();
      const stack = [a];
      while (stack.length) {
        const c = stack.pop();
        if (c === b) return true;
        if (seen.has(c)) continue;
        seen.add(c);
        for (const s of this.directSupers(c)) { const sc = this.get(s.name); if (sc) stack.push(sc); }
      }
      return false;
    }

    /** Sieht einen Typ als Obertyp targetName an, z. B. ArrayList<Integer> als List<Integer>. */
    asSuper(t, targetName) {
      if (!t || t.kind !== 'class') return null;
      if (t.name === targetName) return t;
      const ci = this.get(t.name);
      if (!ci) return null;
      const map = {};
      if (t.args) ci.typeParams.forEach((p, i) => { map[p] = t.args[i]; });
      for (const s of this.directSupers(ci)) {
        const r = this.asSuper(t.args ? T.subst(s, map) : stripArgs(s, ci), targetName);
        if (r) return r;
      }
      return null;
    }

    // ---------- Zuweisungskompatibilität ----------
    /** strict = ohne Boxing/Unboxing (Phase 1 der Überladungsauflösung). */
    assignable(from, to, strict) {
      if (!from || !to) return true;
      if (from.kind === 'unknown' || to.kind === 'unknown') return true;
      if (from.kind === 'void' || to.kind === 'void') return false;
      if (T.equals(from, to)) return true;
      if (to.kind === 'anyarray') return from.kind === 'array' || from.kind === 'null';
      if (from.kind === 'typevar' || to.kind === 'typevar') return from.kind !== 'prim' || !strict;
      if (from.kind === 'null') return to.kind !== 'prim';
      if (from.kind === 'prim') {
        if (to.kind === 'prim') return T.primWidens(from.name, to.name);
        if (strict) return false;
        return this.assignable(T.boxed(from), to, true);
      }
      if (to.kind === 'prim') {
        if (strict) return false;
        const u = T.unboxed(from);
        return !!u && T.primWidens(u.name, to.name);
      }
      if (from.kind === 'array') {
        if (to.kind === 'array') {
          if (from.elem.kind === 'prim' || to.elem.kind === 'prim') return T.equals(from.elem, to.elem);
          return this.assignable(from.elem, to.elem, true);
        }
        return to.kind === 'class' && (to.name === 'Object' || to.name === 'Cloneable');
      }
      if (from.kind === 'class' && to.kind === 'class') {
        const fc = this.get(from.name), tc = this.get(to.name);
        if (!fc || !tc) return false;
        if (fc.isEnum && to.name === 'Comparable') return true;
        if (!this.isSubclass(fc, tc)) return false;
        if (!to.args) return true;
        const sup = this.asSuper(from, to.name);
        if (!sup || !sup.args) return true; // Raw-Type
        return to.args.every((a, i) => a.wildcard || T.equals(a, sup.args[i]) || sup.args[i].kind === 'typevar' || a.kind === 'typevar' || (sup.args[i].wildcard && false));
      }
      return false;
    }

    /** Ist ein Cast von from nach to grundsätzlich möglich? */
    castable(from, to) {
      if (T.isUnknown(from) || T.isUnknown(to)) return true;
      if (from.kind === 'prim' && to.kind === 'prim') return (from.name === 'boolean') === (to.name === 'boolean');
      if (from.kind === 'prim') return this.assignable(from, to, false);
      if (to.kind === 'prim') {
        if (from.kind === 'class' && (from.name === 'Object' || from.name === 'Number' || from.name === 'Comparable')) return true;
        return this.assignable(from, to, false);
      }
      if (from.kind === 'null') return true;
      if (this.assignable(from, to, true) || this.assignable(to, from, true)) return true;
      if (from.kind === 'class' && to.kind === 'class') {
        const fc = this.get(from.name), tc = this.get(to.name);
        if (fc && tc && (fc.isInterface || tc.isInterface)) return true;
      }
      return false;
    }

    // ---------- Mitglieder suchen ----------
    lookupField(ci, name) {
      const seen = new Set();
      const walk = (c) => {
        if (!c || seen.has(c)) return null;
        seen.add(c);
        this.ensureMembers(c);
        if (c.fields.has(name)) return c.fields.get(name);
        for (const s of this.directSupers(c)) { const r = walk(this.get(s.name)); if (r) return r; }
        return null;
      };
      return walk(ci);
    }

    /** Alle Methoden mit diesem Namen, die in ci sichtbar sind (überschriebene nur einmal). */
    methodsNamed(ci, name) {
      const res = [];
      const sigs = new Set();
      const seen = new Set();
      const walk = (c) => {
        if (!c || seen.has(c)) return;
        seen.add(c);
        this.ensureMembers(c);
        for (const m of c.methods.get(name) || []) {
          const sig = m.params.map(T.toString).join(',');
          if (sigs.has(sig)) continue;
          sigs.add(sig);
          res.push(m);
        }
        for (const s of this.directSupers(c)) walk(this.get(s.name));
      };
      walk(ci);
      return res;
    }

    /** Alle Methoden (für Autovervollständigung). */
    allMethods(ci) {
      const res = new Map();
      const seen = new Set();
      const walk = (c) => {
        if (!c || seen.has(c)) return;
        seen.add(c);
        this.ensureMembers(c);
        for (const [n, list] of c.methods) for (const m of list) {
          const key = n + '(' + m.params.map(T.toString).join(',') + ')';
          if (!res.has(key)) res.set(key, m);
        }
        for (const s of this.directSupers(c)) walk(this.get(s.name));
      };
      walk(ci);
      return [...res.values()];
    }
    allFields(ci) {
      const res = new Map();
      let c = ci;
      const seen = new Set();
      const walk = (k) => {
        if (!k || seen.has(k)) return;
        seen.add(k);
        this.ensureMembers(k);
        for (const [n, f] of k.fields) if (!res.has(n)) res.set(n, f);
        for (const s of this.directSupers(k)) walk(this.get(s.name));
      };
      walk(c);
      return [...res.values()];
    }

    /** Findet zur Laufzeit die passende (überschreibende) Methode – dynamische Bindung. */
    findOverride(ci, m) {
      const key = m.name + '(' + m.params.map((p) => erasure(p)).join(',') + ')';
      if (!ci._vtable) ci._vtable = new Map();
      if (ci._vtable.has(key)) return ci._vtable.get(key);
      let found = null;
      for (let c = ci; c && !found; c = c.superCls) {
        this.ensureMembers(c);
        for (const cand of c.methods.get(m.name) || []) {
          if (!cand.isAbstract && cand.params.length === m.params.length && cand.params.every((p, i) => erasure(p) === erasure(m.params[i]) || erasure(m.params[i]) === 'Object')) { found = cand; break; }
        }
      }
      // default-Methoden aus Interfaces
      if (!found) {
        const ms = this.methodsNamed(ci, m.name).filter((x) => !x.isAbstract && x.params.length === m.params.length);
        found = ms.find((x) => x.params.every((p, i) => erasure(p) === erasure(m.params[i]))) || null;
      }
      ci._vtable.set(key, found || m);
      return found || m;
    }

    /** Ist die Klasse von java.lang.Throwable abgeleitet? */
    isThrowable(t) {
      const ci = this.classOf(t);
      return !!ci && this.isSubclass(ci, this.get('Throwable'));
    }
    qualifiedName(ci) {
      if (!ci.builtin) return ci.name;
      return ci.pkg + '.' + ci.name;
    }
  }

  function stripArgs(t) { return t.kind === 'class' && t.args ? T.cls(t.name, null) : t; }
  function erasure(t) {
    if (!t) return '?';
    if (t.kind === 'typevar') return 'Object';
    if (t.kind === 'array') return erasure(t.elem) + '[]';
    return t.name;
  }
  World.erasure = erasure;

  JL.World = World;
})(typeof window !== 'undefined' ? (window.JL = window.JL || {}) : (globalThis.JL = globalThis.JL || {}));
