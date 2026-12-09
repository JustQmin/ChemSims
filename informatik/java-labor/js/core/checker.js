/* ============================================================
 * Java-Labor – Typprüfung ("Compiler")
 * ------------------------------------------------------------
 * Prüft das AST wie javac: Namen, Typen, Initialisierung,
 * Erreichbarkeit, fehlende returns usw. und ergänzt das AST um
 * Informationen für den Interpreter:
 *   node.$t     statischer Typ eines Ausdrucks
 *   node.$to    Zieltyp einer impliziten Umwandlung
 *   node.$op    Rechenart bei Operatoren ('int', 'double', 'String', 'ref' …)
 *   node.$ref   worauf ein Name verweist (lokal, Feld, Klasse)
 *   node.$m     aufgerufene Methode, node.$ctor Konstruktor
 * Diagnosen: {code, params, line, col, endLine, endCol, severity}
 * ============================================================ */
(function (JL) {
  'use strict';
  const T = JL.Types;

  // Klassen aus java.lang sind immer sichtbar
  const isAlwaysVisible = (ci) => !ci.builtin || ci.pkg === 'java.lang' || ci.pkg === 'java.io' && ci.name !== 'IOException';
  // Methoden dieser Klassen verändern nichts – ein ignoriertes Ergebnis ist verdächtig
  const PURE_CLASSES = new Set(['String', 'Math', 'Integer', 'Double', 'Character', 'Boolean', 'Long']);
  const SIMILAR = {
    length: ['size'], size: ['length'], get: ['charAt'], charAt: ['get'], push: ['add'], append: ['add'],
    println: ['System.out.println'], equal: ['equals'], tostring: ['toString'], lenght: ['length'], lengh: ['length'],
  };

  let varIdCounter = 0;

  class Checker {
    constructor(ast, src, opts = {}) {
      this.opts = opts;
      this.ast = ast;
      this.src = src;
      this.diags = [];
      this.world = new JL.World({ processing: !!opts.processing });
      this.symbols = []; // für Autovervollständigung: {name, type, line, endLine, kind}
      this.reportedUnknown = new Set();
      this.imported = new Set();
      this.starPkgs = new Set(['java.lang']);
    }

    // ---------- Diagnosen ----------
    err(code, params, loc, severity = 'error') {
      if (!loc) loc = { line: 1, col: 0, endLine: 1, endCol: 1 };
      // gleiche Meldung an gleicher Stelle nur einmal
      if (this.diags.some((d) => d.code === code && d.line === loc.line && d.col === loc.col)) return;
      this.diags.push({ code, params: params || {}, line: loc.line, col: loc.col, endLine: loc.endLine, endCol: loc.endCol, severity });
    }
    warn(code, params, loc) { this.err(code, params, loc, 'warning'); }

    // ---------- Hauptablauf ----------
    run() {
      const ast = this.ast;
      if (ast.implicit) for (const ci of JL.Lib.classes.values()) this.imported.add(ci.name);
      this.checkImports(ast.imports);
      this.declareClasses(ast.classes);
      for (const ci of this.userClasses) this.resolveSupers(ci);
      for (const ci of this.userClasses) this.declareMembers(ci);
      for (const ci of this.userClasses) this.checkClassStructure(ci);
      for (const ci of this.userClasses) this.checkBodies(ci);
      const main = this.findMain();
      return { world: this.world, classes: this.userClasses, main, diags: this.diags, symbols: this.symbols };
    }

    checkImports(imports) {
      for (const imp of imports) {
        if (imp.isStatic) { this.warn('import-static', { name: imp.name }, imp.loc); continue; }
        if (imp.star) {
          this.starPkgs.add(imp.name);
          continue;
        }
        const k = imp.name.lastIndexOf('.');
        const pkg = imp.name.slice(0, k), cls = imp.name.slice(k + 1);
        let spec = JL.Lib.classes.get(cls);
        if (!spec && JL.Lib.classes.get(pkg.slice(pkg.lastIndexOf('.') + 1) + '.' + cls)) spec = JL.Lib.classes.get(pkg.slice(pkg.lastIndexOf('.') + 1) + '.' + cls);
        if (!spec || (spec.pkg !== pkg && !(spec.name.includes('.') && pkg.endsWith(spec.name.split('.')[0])))) {
          const known = ['java.util', 'java.lang', 'java.io', 'java.math', 'java.time', 'java.awt', 'javax.swing', 'java.util.function', 'java.util.stream'].some((p) => pkg === p);
          this.err(known ? 'import-nicht-unterstuetzt' : 'import-unbekannt', { name: imp.name, klasse: cls }, imp.loc, known ? 'warning' : 'error');
          continue;
        }
        this.imported.add(spec.name);
      }
    }

    isVisible(ci) {
      if (isAlwaysVisible(ci) || this.imported.has(ci.name)) return true;
      if (this.starPkgs.has(ci.pkg)) return true;
      if (ci.name.includes('.') && this.imported.has(ci.name.split('.')[0])) return true;
      return false;
    }

    declareClasses(decls) {
      this.userClasses = [];
      for (const d of decls) {
        if (this.userClasses.some((c) => c.name === d.name)) { this.err('klasse-doppelt', { name: d.name }, d.nameLoc || d.loc); continue; }
        const mods = d.modifiers;
        const ci = {
          name: d.name, builtin: false, decl: d, pkg: '', typeParams: (d.typeParams || []).map((p) => p.name),
          isInterface: d.kind === 'interface', isEnum: d.kind === 'enum',
          isAbstract: d.kind === 'interface' || (mods && mods.list.includes('abstract')),
          isFinal: mods && mods.list.includes('final'),
          fields: new Map(), methods: new Map(), ctors: [], outer: d.outer || (this.opts.processing && !d.implicit ? 'Sketch' : null), implicit: !!d.implicit,
          // Processing: alle Klassen sind innere Klassen des Sketches (Zugriff auf width, fill() …)
          innerOfSketch: !!this.opts.processing && !d.implicit,
          staticInits: [], instanceInits: [], enumConstants: d.enumConstants || [],
        };
        this.userClasses.push(ci);
        this.world.classes.set(ci.name, ci);
      }
    }

    topOf(ci) { while (ci && ci.outer) ci = this.world.get(ci.outer); return ci; }

    resolveSupers(ci) {
      const d = ci.decl;
      const tv = new Set(ci.typeParams);
      ci.superType = null;
      ci.interfaces = [];
      if (ci.isEnum) ci.superType = T.OBJECT;
      else if (d.superclass) {
        const st = this.resolveType(d.superclass, { typeVars: tv });
        const sc = this.world.classOf(st);
        if (sc && sc.isInterface) this.err('extends-interface', { klasse: ci.name, name: sc.name }, d.superclass.loc);
        else if (sc && sc.isFinal) this.err('extends-final', { name: sc.name }, d.superclass.loc);
        else if (sc && (sc.name === 'String' || sc.name === 'Integer' || sc.name === 'Math' || sc.name === 'System')) this.err('extends-final', { name: sc.name }, d.superclass.loc);
        else if (st.kind === 'class') ci.superType = st;
      } else if (!ci.isInterface) ci.superType = T.OBJECT;
      for (const it of d.interfaces || []) {
        const t = this.resolveType(it, { typeVars: tv });
        const ic = this.world.classOf(t);
        if (ic && !ic.isInterface) this.err(ci.isInterface ? 'interface-extends-klasse' : 'implements-klasse', { name: ic.name }, it.loc);
        else if (t.kind === 'class') ci.interfaces.push(t);
      }
      ci.superCls = ci.superType ? this.world.get(ci.superType.name) : null;
      // Zyklen?
      const seen = new Set([ci]);
      for (let c = ci.superCls; c; c = c.superCls) {
        if (seen.has(c)) { this.err('vererbung-zyklus', { name: ci.name }, d.nameLoc || d.loc); ci.superCls = this.world.get('Object'); ci.superType = T.OBJECT; break; }
        seen.add(c);
        if (!c.superType && c.builtin) break;
      }
    }

    declareMembers(ci) {
      const d = ci.decl;
      const tv = new Set(ci.typeParams);
      if (ci.isEnum) {
        const et = T.cls(ci.name);
        d.enumConstants.forEach((ec, i) => {
          if (ci.fields.has(ec.name)) this.err('feld-doppelt', { name: ec.name }, ec.loc);
          ci.fields.set(ec.name, { name: ec.name, type: et, isStatic: true, isFinal: true, cls: ci, enumConst: ec, ordinal: i, access: 'public' });
        });
        this.addEnumMethods(ci);
      }
      for (const mem of d.members) {
        const mods = mem.modifiers || { list: [], has: () => false };
        const ml = mods.list || [];
        const access = ml.includes('private') ? 'private' : ml.includes('public') ? 'public' : ml.includes('protected') ? 'protected' : 'package';
        if (mem.type === 'FieldDecl') {
          const baseT = this.resolveType(mem.varType, { typeVars: tv });
          for (const dec of mem.declarators) {
            if (ci.fields.has(dec.name)) { this.err('feld-doppelt', { name: dec.name }, dec.nameLoc); continue; }
            const f = {
              name: dec.name, type: dec.dims ? T.array(baseT, dec.dims) : baseT, isStatic: ml.includes('static') || ci.isInterface,
              isFinal: ml.includes('final') || ci.isInterface, cls: ci, decl: dec, access, line: dec.loc.line,
            };
            ci.fields.set(dec.name, f);
            (f.isStatic ? ci.staticInits : ci.instanceInits).push({ kind: 'field', field: f, init: dec.init });
          }
        } else if (mem.type === 'MethodDecl') {
          const mtv = new Set([...tv, ...(mem.typeParams || []).map((p) => p.name)]);
          const ctxT = { typeVars: mtv };
          const params = mem.params.map((p) => {
            let t = this.resolveType(p.type, ctxT);
            if (p.varargs) t = T.array(t);
            return t;
          });
          if (mem.params.some((p, i) => p.varargs && i !== mem.params.length - 1)) this.err('varargs-position', {}, mem.nameLoc);
          const isStatic = ml.includes('static');
          const mi = {
            name: mem.isConstructor ? '<init>' : mem.name, cls: ci, params, paramNames: mem.params.map((p) => p.name),
            ret: mem.isConstructor ? T.VOID : (mem.returnType.name === 'void' && !mem.returnType.dims ? T.VOID : this.resolveType(mem.returnType, ctxT)),
            isStatic, isAbstract: !mem.body && (ci.isInterface ? !isStatic && !ml.includes('default') : true),
            varargs: mem.params.length > 0 && mem.params[mem.params.length - 1].varargs, typeParams: (mem.typeParams || []).map((p) => p.name),
            decl: mem, access: ci.isInterface ? 'public' : access, line: mem.loc.line,
          };
          // Nicht-statische Methoden in Klassen ohne Modifizierer: Methodenrumpf?
          if (!mem.body && !ci.isInterface && !ml.includes('abstract') && !ml.includes('native')) this.err('methodenrumpf-fehlt', { name: mem.name }, mem.nameLoc);
          if (!mem.body && ml.includes('abstract') && !ci.isAbstract) this.err('abstrakt-in-konkreter-klasse', { name: mem.name, klasse: ci.name }, mem.nameLoc);
          if (mem.body && ml.includes('abstract')) this.err('abstrakt-mit-rumpf', { name: mem.name }, mem.nameLoc);
          if (mem.isConstructor) {
            if (ci.isInterface) { this.err('konstruktor-interface', {}, mem.nameLoc); continue; }
            if (ci.ctors.some((c) => sameSig(c.params, params))) this.err('konstruktor-doppelt', { klasse: ci.name }, mem.nameLoc);
            ci.ctors.push(mi);
          } else {
            const list = ci.methods.get(mem.name) || [];
            if (list.some((o) => sameSig(o.params, params))) this.err('methode-doppelt', { name: mem.name, params: params.map(T.toString).join(', ') }, mem.nameLoc);
            list.push(mi);
            ci.methods.set(mem.name, list);
            if (mem.name === ci.name && !ci.implicit) this.warn('methode-wie-klasse', { name: mem.name }, mem.nameLoc);
          }
        } else if (mem.type === 'Initializer') {
          (mem.isStatic ? ci.staticInits : ci.instanceInits).push({ kind: 'block', body: mem.body, isStatic: mem.isStatic });
        }
      }
      if (!ci.ctors.length && !ci.isInterface) {
        ci.ctors.push({ name: '<init>', cls: ci, params: [], paramNames: [], ret: T.VOID, isStatic: false, isDefault: true, access: 'public', varargs: false, typeParams: [] });
      }
    }

    addEnumMethods(ci) {
      const et = T.cls(ci.name);
      const add = (name, params, ret, isStatic, fn, info) => {
        const list = ci.methods.get(name) || [];
        list.push({ name, cls: ci, params, paramNames: params.map((_, i) => 'arg' + i), ret, isStatic, fn, info, access: 'public', varargs: false, typeParams: [], builtin: true });
        ci.methods.set(name, list);
      };
      add('values', [], T.array(et), true, (c) => c.newArray(et, c.enumValues(ci).slice()), 'Alle Konstanten als Array');
      add('valueOf', [T.STRING], et, true, (c, _, [s]) => {
        const v = c.enumValues(ci).find((e) => e.name === s);
        if (!v) c.throw('IllegalArgumentException', `No enum constant ${ci.name}.${s}`);
        return v;
      }, 'Konstante zu einem Namen');
      add('ordinal', [], T.INT, false, (c, e) => e.ordinal, 'Position der Konstante (ab 0)');
      add('name', [], T.STRING, false, (c, e) => e.name, 'Name der Konstante');
      add('compareTo', [et], T.INT, false, (c, e, [o]) => e.ordinal - o.ordinal, 'Vergleich nach Position');
    }

    /** Prüft Vererbung: abstrakte Methoden, @Override, Sichtbarkeit beim Überschreiben. */
    checkClassStructure(ci) {
      const d = ci.decl;
      // @Override und Sichtbarkeit
      for (const [name, list] of ci.methods) {
        for (const m of list) {
          if (!m.decl) continue;
          const overridden = this.findOverridden(ci, m);
          const hasOverride = m.decl.modifiers && m.decl.modifiers.annotations && m.decl.modifiers.annotations.some((a) => a.name === 'Override');
          if (hasOverride && !overridden) {
            const all = new Set();
            for (const s of this.world.directSupers(ci)) for (const x of this.world.allMethods(this.world.get(s.name))) all.add(x.name);
            const sugg = suggest(name, [...all]);
            this.err('override-falsch', { name, vorschlag: sugg[0] || '' }, m.decl.nameLoc);
          }
          if (overridden && rank(m.access) < rank(overridden.access)) {
            this.err('zugriff-schwaecher', { name, war: overridden.access === 'package' ? 'paket-sichtbar' : overridden.access, ist: m.access === 'package' ? 'ohne Modifizierer' : m.access, klasse: overridden.cls.name }, m.decl.nameLoc);
          }
          if (overridden && overridden.isStatic !== m.isStatic && !overridden.builtin) {
            this.err('override-static', { name }, m.decl.nameLoc);
          }
          if (overridden && !T.isUnknown(m.ret) && !T.isUnknown(overridden.ret) && overridden.ret.kind !== 'typevar') {
            const ok = T.isVoid(overridden.ret) ? T.isVoid(m.ret) : (T.isPrim(overridden.ret) ? T.equals(m.ret, overridden.ret) : this.world.assignable(m.ret, overridden.ret, true));
            if (!ok) this.err('override-rueckgabe', { name, war: T.toString(overridden.ret), ist: T.toString(m.ret) }, m.decl.nameLoc);
          }
        }
      }
      // Fehlende Implementierungen abstrakter Methoden
      if (!ci.isAbstract) {
        const missing = this.missingAbstract(ci);
        if (missing.length) {
          const mm = missing[0];
          this.err('abstrakte-methode-fehlt', { klasse: ci.name, methode: `${mm.name}(${mm.params.map((p) => T.toString(p)).join(', ')})`, von: mm.cls.name }, d.nameLoc || d.loc);
        }
      }
    }
    findOverridden(ci, m) {
      for (const s of this.world.directSupers(ci)) {
        const sc = this.world.get(s.name);
        if (!sc) continue;
        const map = {};
        if (s.args) sc.typeParams.forEach((p, i) => { map[p] = s.args[i]; });
        for (const cand of this.world.methodsNamed(sc, m.name)) {
          if (cand.params.length !== m.params.length) continue;
          if (cand.params.every((p, i) => { const ps = T.subst(p, map); return T.equals(ps, m.params[i]) || ps.kind === 'typevar' || (!s.args && ps.kind === 'class' && ps.name === 'Object' && cand.cls.name === 'Comparable'); })) return cand;
        }
      }
      return null;
    }
    missingAbstract(ci) {
      const missing = [];
      const seen = new Set();
      const visit = (c, map) => {
        if (!c || seen.has(c)) return;
        seen.add(c);
        this.world.ensureMembers(c);
        for (const [, list] of c.methods) {
          for (const am of list) {
            if (!am.isAbstract) continue;
            const params = am.params.map((p) => T.subst(p, map));
            const impl = this.findImpl(ci, am.name, params);
            if (!impl) missing.push(Object.assign({}, am, { params }));
          }
        }
        for (const s of this.world.directSupers(c)) {
          const sc = this.world.get(s.name);
          if (!sc) continue;
          const m2 = {};
          if (s.args) sc.typeParams.forEach((p, i) => { m2[p] = T.subst(s.args[i], map); });
          visit(sc, m2);
        }
      };
      visit(ci, {});
      return missing;
    }
    findImpl(ci, name, params) {
      const seen = new Set();
      const visit = (c) => {
        if (!c || seen.has(c)) return null;
        seen.add(c);
        this.world.ensureMembers(c);
        for (const m of c.methods.get(name) || []) {
          if (m.isAbstract || m.params.length !== params.length) continue;
          if (m.params.every((p, i) => T.equals(p, params[i]) || params[i].kind === 'typevar' || p.kind === 'typevar' || (params[i].kind === 'class' && params[i].name === 'Object' && !params[i].args && false))) return m;
        }
        for (const s of this.world.directSupers(c)) { const r = visit(this.world.get(s.name)); if (r) return r; }
        return null;
      };
      return visit(ci);
    }

    // ---------- Typen auflösen ----------
    resolveType(tn, ctx) {
      if (!tn) return T.UNKNOWN;
      let base;
      const name = tn.name;
      if (T.prim[name]) base = T.prim[name];
      else if (this.opts.processing && name === 'color' && !this.world.get('color')) base = T.INT; // Processing: color = int
      else if (ctx && ctx.typeVars && ctx.typeVars.has(name)) base = T.typevar(name);
      else {
        let ci = this.world.get(name);
        let shortName = name;
        if (!ci && name.includes('.')) {
          // voll qualifiziert, z. B. java.util.Scanner
          const parts = name.split('.');
          const last = parts[parts.length - 1];
          const two = parts.slice(-2).join('.');
          const c2 = this.world.get(two);
          const c1 = this.world.get(last);
          if (c2 && c2.builtin) { ci = c2; shortName = two; }
          else if (c1 && c1.builtin && parts.slice(0, -1).join('.') === c1.pkg) { ci = c1; shortName = last; tn.qualified = true; }
          else if (c1 && !c1.builtin) { ci = c1; shortName = last; }
        }
        if (!ci && name === 'Entry' && this.imported.has('Map')) { ci = this.world.get('Map.Entry'); shortName = 'Map.Entry'; }
        if (!ci) {
          this.unknownType(tn);
          return T.UNKNOWN;
        }
        if (ci.builtin && !tn.qualified && !this.isVisible(ci)) {
          this.err('import-fehlt', { klasse: ci.name.split('.')[0], paket: ci.pkg }, tn.loc);
        }
        let args = null;
        if (tn.args) {
          if (tn.args.length === 0) args = []; // Diamond – wird später ergänzt
          else {
            args = tn.args.map((a) => {
              const t = this.resolveType(a, ctx);
              if (t.kind === 'prim') { this.err('generics-primitiv', { typ: t.name, wrapper: T.BOX[t.name] }, a.loc); return T.boxed(t); }
              if (a.wildcard) return Object.assign({}, t, { wildcard: true });
              return t;
            });
            if (ci.typeParams.length && args.length !== ci.typeParams.length) this.err('generics-anzahl', { klasse: ci.name, anzahl: ci.typeParams.length }, tn.loc);
          }
        }
        base = { kind: 'class', name: shortName, args: args && args.length ? args : null };
        if (args && !args.length) base.diamond = true;
      }
      return tn.dims ? T.array(base, tn.dims) : base;
    }

    unknownType(tn) {
      const name = tn.name;
      if (this.reportedUnknown.has('T:' + name)) { this.err('typ-unbekannt-folge', { name }, tn.loc); return; }
      this.reportedUnknown.add('T:' + name);
      const lower = name.toLowerCase();
      const special = { string: 'String', integer: 'int', int: 'int', bool: 'boolean', boolean: 'boolean', double: 'double', char: 'char', character: 'char', float: 'double', system: 'System', scanner: 'Scanner', arraylist: 'ArrayList', math: 'Math', long: 'long', void: 'void', str: 'String', text: 'String', zahl: 'int' };
      let vorschlag = special[lower] && special[lower] !== name ? special[lower] : null;
      if (!vorschlag) {
        const names = [...this.userClasses.map((c) => c.name), ...[...JL.Lib.classes.keys()], ...T.PRIMS];
        vorschlag = suggest(name, names)[0] || null;
      }
      this.err('typ-unbekannt', { name, vorschlag }, tn.loc);
    }

    // ---------- Methodenrümpfe ----------
    checkBodies(ci) {
      const d = ci.decl;
      // Feld-Initialisierer und Initialisierungsblöcke
      for (const isStatic of [true, false]) {
        const ctx = this.newCtx(ci, null, isStatic);
        ctx.inInit = true;
        for (const it of isStatic ? ci.staticInits : ci.instanceInits) {
          if (it.kind === 'field') {
            if (it.init) {
              if (it.init.type === 'ArrayInit') this.checkArrayInit(it.init, it.field.type, ctx);
              else {
                const t = this.expr(it.init, ctx, it.field.type);
                this.coerce(it.init, t, it.field.type, ctx);
              }
            }
          } else this.block(it.body, ctx);
        }
      }
      for (const ec of ci.enumConstants || []) {
        const ctx = this.newCtx(ci, null, true);
        const argTypes = ec.args.map((a) => this.expr(a, ctx));
        const sel = this.selectOverload(ci.ctors, argTypes, ec.args, ctx);
        if (sel.method) { ec.$ctor = sel.method; this.applyArgs(ec, ec.args, argTypes, sel, ctx); }
        else this.overloadError(sel, ci.name, ec.args, argTypes, ec.loc, true);
      }
      for (const [, list] of ci.methods) for (const m of list) if (m.decl && m.decl.body) this.checkMethod(ci, m);
      for (const c of ci.ctors) if (c.decl && c.decl.body) this.checkMethod(ci, c);
      // final-Felder ohne Wert?
      for (const f of ci.fields.values()) {
        if (f.isFinal && !f.enumConst && f.decl && !f.decl.init && !ci.isInterface) {
          const assigned = f.isStatic ? ci.staticInits.some((i) => i.kind === 'block' && assignsField(i.body, f.name))
            : (ci.ctors.every((c) => c.decl && c.decl.body && (assignsField(c.decl.body, f.name) || startsWithThisCall(c.decl.body))) || ci.instanceInits.some((i) => i.kind === 'block' && assignsField(i.body, f.name)));
          if (!assigned) this.err('final-feld-ohne-wert', { name: f.name }, f.decl.nameLoc);
        }
      }
    }

    newCtx(ci, method, isStatic) {
      return {
        cls: ci, method, isStatic, retType: method ? method.ret : T.VOID,
        scopes: [], targets: [], da: new Set(), typeVars: new Set([...ci.typeParams, ...(method ? method.typeParams : [])]),
        isCtor: !!method && method.name === '<init>', yields: null,
      };
    }

    checkMethod(ci, m) {
      const ctx = this.newCtx(ci, m, m.isStatic);
      const body = m.decl.body;
      this.pushScope(ctx, body.loc.endLine);
      m.decl.params.forEach((p, i) => {
        this.declareVar(ctx, p.name, m.params[i], p.loc, true, p.final, 'param');
      });
      // Konstruktor: this(...)/super(...) nur als erste Anweisung
      let stmts = body.body;
      if (ctx.isCtor) {
        const first = stmts[0];
        const isCall = first && first.type === 'ExprStmt' && (first.expr.type === 'ThisCall' || first.expr.type === 'SuperCall');
        if (isCall) {
          this.ctorCall(first.expr, ctx);
          m.explicitCall = first.expr;
          stmts = stmts.slice(1);
        } else {
          // implizites super(): braucht Oberklasse einen parameterlosen Konstruktor?
          const sc = ci.superCls;
          if (sc && !ci.isEnum) {
            this.world.ensureMembers(sc);
            const ctors = sc.ctors.length ? sc.ctors : [{ params: [] }];
            if (!ctors.some((c) => c.params.length === 0)) this.err('super-konstruktor-fehlt', { klasse: ci.name, ober: sc.name }, m.decl.nameLoc);
          }
        }
      }
      const completes = this.stmtList(stmts, ctx);
      this.popScope(ctx);
      if (completes && !T.isVoid(m.ret) && !T.isUnknown(m.ret)) {
        this.err('return-fehlt', { name: m.decl.name, typ: T.toString(m.ret) }, { line: body.loc.endLine, col: body.loc.endCol - 1, endLine: body.loc.endLine, endCol: body.loc.endCol });
      }
    }

    // ---------- Gültigkeitsbereiche ----------
    pushScope(ctx, endLine) { ctx.scopes.push({ vars: new Map(), endLine }); }
    popScope(ctx) { ctx.scopes.pop(); }
    lookupVar(ctx, name) {
      for (let i = ctx.scopes.length - 1; i >= 0; i--) { const v = ctx.scopes[i].vars.get(name); if (v) return v; }
      return null;
    }
    declareVar(ctx, name, type, loc, assigned, isFinal, kind) {
      const existing = this.lookupVar(ctx, name);
      if (existing) this.err(kind === 'param' ? 'parameter-doppelt' : 'variable-doppelt', { name, zeile: existing.line }, loc);
      const v = { name, type, line: loc.line, final: !!isFinal, kind: kind || 'local', id: ++varIdCounter };
      ctx.scopes[ctx.scopes.length - 1].vars.set(name, v);
      if (assigned) ctx.da.add(v);
      const sc = ctx.scopes[ctx.scopes.length - 1];
      this.symbols.push({ name, type, line: loc.line, endLine: sc.endLine || loc.line + 1000, kind: kind || 'local' });
      return v;
    }

    // ---------- Anweisungen ----------
    block(b, ctx) {
      this.pushScope(ctx, b.loc.endLine);
      const c = this.stmtList(b.body, ctx);
      this.popScope(ctx);
      return c;
    }
    stmtList(list, ctx) {
      let completes = true;
      for (const s of list) {
        if (!completes) {
          this.err('unerreichbar', {}, s.loc);
          completes = true; // nur einmal melden
        }
        completes = this.stmt(s, ctx);
      }
      return completes;
    }

    /** Liefert, ob die Anweisung "normal enden" kann (für Erreichbarkeit/return). */
    stmt(s, ctx) {
      switch (s.type) {
        case 'Block': return this.block(s, ctx);
        case 'Empty': return true;
        case 'LocalVar': this.localVar(s, ctx); return true;
        case 'ExprStmt': this.exprStmt(s, ctx); return true;
        case 'If': {
          this.condition(s.test, ctx, 'if');
          if (s.cons.type === 'Empty') this.warn('leere-anweisung', { wort: 'if' }, s.cons.loc);
          const before = new Set(ctx.da);
          const c1 = this.branch(s.cons, ctx);
          const daCons = ctx.da;
          ctx.da = new Set(before);
          let c2 = true;
          if (s.alt) c2 = this.branch(s.alt, ctx);
          const daAlt = ctx.da;
          if (!c1 && c2) ctx.da = daAlt;
          else if (c1 && !c2) ctx.da = daCons;
          else ctx.da = intersect(daCons, daAlt);
          return c1 || c2;
        }
        case 'While': {
          this.condition(s.test, ctx, 'while');
          if (s.body.type === 'Empty') this.warn('leere-anweisung', { wort: 'while' }, s.body.loc);
          const before = new Set(ctx.da);
          const tgt = this.pushTarget(ctx, 'loop', s);
          this.branch(s.body, ctx);
          ctx.targets.pop();
          const infinite = isConstTrue(s.test);
          ctx.da = infinite ? intersectAll(tgt.breakDA, before) : before;
          return !infinite || tgt.hasBreak;
        }
        case 'DoWhile': {
          const tgt = this.pushTarget(ctx, 'loop', s);
          this.branch(s.body, ctx);
          ctx.targets.pop();
          this.condition(s.test, ctx, 'while');
          const infinite = isConstTrue(s.test);
          if (infinite) ctx.da = intersectAll(tgt.breakDA, ctx.da);
          return !infinite || tgt.hasBreak;
        }
        case 'For': {
          this.pushScope(ctx, s.loc.endLine);
          for (const i of s.init) this.stmt(i, ctx);
          if (s.test) this.condition(s.test, ctx, 'for');
          if (s.body.type === 'Empty') this.warn('leere-anweisung', { wort: 'for' }, s.body.loc);
          const before = new Set(ctx.da);
          const tgt = this.pushTarget(ctx, 'loop', s);
          this.branch(s.body, ctx);
          for (const u of s.update) this.exprStmt(u, ctx);
          ctx.targets.pop();
          this.popScope(ctx);
          const infinite = !s.test || isConstTrue(s.test);
          ctx.da = infinite ? intersectAll(tgt.breakDA, before) : before;
          return !infinite || tgt.hasBreak;
        }
        case 'ForEach': return this.forEach(s, ctx);
        case 'Labeled': {
          ctx.pendingLabel = s.label;
          const isLoop = ['While', 'DoWhile', 'For', 'ForEach'].includes(s.body.type);
          if (!isLoop) {
            const tgt = this.pushTarget(ctx, 'label', s);
            const c = this.stmt(s.body, ctx);
            ctx.targets.pop();
            return c || tgt.hasBreak;
          }
          return this.stmt(s.body, ctx);
        }
        case 'Switch': return this.switchStmt(s, ctx, false);
        case 'Return': this.returnStmt(s, ctx); return false;
        case 'Break': {
          const tgt = this.findTarget(ctx, s.label, false);
          if (!tgt) this.err(s.label ? 'label-unbekannt' : 'break-ausserhalb', { label: s.label }, s.loc);
          else { tgt.hasBreak = true; tgt.breakDA.push(new Set(ctx.da)); }
          return false;
        }
        case 'Continue': {
          const tgt = this.findTarget(ctx, s.label, true);
          if (!tgt) this.err(s.label ? 'label-unbekannt' : 'continue-ausserhalb', { label: s.label }, s.loc);
          return false;
        }
        case 'Throw': {
          const t = this.expr(s.arg, ctx);
          if (!T.isUnknown(t) && t.kind !== 'null' && !this.world.isThrowable(t)) this.err('throw-typ', { typ: T.toString(t) }, s.arg.loc);
          return false;
        }
        case 'Try': return this.tryStmt(s, ctx);
        case 'Yield': {
          if (!ctx.yields) { this.err('yield-ausserhalb', {}, s.loc); return false; }
          const t = this.expr(s.arg, ctx);
          ctx.yields.push({ node: s.arg, type: t });
          return false;
        }
        case 'ClassDecl': return true;
        default:
          this.err('intern', { was: 'Unbekannte Anweisung ' + s.type }, s.loc);
          return true;
      }
    }

    branch(s, ctx) {
      // Einzelne Anweisung als Zweig: eigener Gültigkeitsbereich
      if (s.type === 'LocalVar') { this.err('deklaration-als-zweig', {}, s.loc); }
      this.pushScope(ctx, s.loc.endLine);
      const c = this.stmt(s, ctx);
      this.popScope(ctx);
      return c;
    }

    pushTarget(ctx, kind, node) {
      const t = { kind, node, label: ctx.pendingLabel || null, hasBreak: false, breakDA: [] };
      if (kind === 'label') t.label = node.label;
      ctx.pendingLabel = null;
      ctx.targets.push(t);
      return t;
    }
    findTarget(ctx, label, isContinue) {
      for (let i = ctx.targets.length - 1; i >= 0; i--) {
        const t = ctx.targets[i];
        if (label) { if (t.label === label) return (isContinue && t.kind !== 'loop') ? null : t; continue; }
        if (isContinue ? t.kind === 'loop' : (t.kind === 'loop' || t.kind === 'switch')) return t;
      }
      return null;
    }

    condition(e, ctx, wort) {
      const t = this.expr(e, ctx, T.BOOLEAN);
      if (T.isUnknown(t) || T.isBoolean(t)) { if (!T.isPrim(t) && !T.isUnknown(t)) e.$to = T.BOOLEAN; return; }
      if (e.type === 'Assign' && e.op === '=') this.err('zuweisung-statt-vergleich', { wort }, e.opLoc || e.loc);
      else this.err('bedingung-kein-boolean', { typ: T.toString(t), wort }, e.loc);
    }

    localVar(s, ctx) {
      const isVar = s.varType.name === 'var';
      const base = isVar ? null : this.resolveType(s.varType, ctx);
      for (const d of s.declarators) {
        let type;
        if (isVar) {
          if (!d.init) { this.err('var-ohne-wert', { name: d.name }, d.nameLoc); type = T.UNKNOWN; }
          else if (d.init.type === 'ArrayInit') { this.err('var-arrayinit', { name: d.name }, d.init.loc); type = T.UNKNOWN; }
          else {
            type = this.expr(d.init, ctx);
            if (type.kind === 'null') { this.err('var-null', { name: d.name }, d.init.loc); type = T.UNKNOWN; }
            if (T.isVoid(type)) { this.err('void-wert', { methode: methodName(d.init) }, d.init.loc); type = T.UNKNOWN; }
          }
          d.$type = type;
          this.declareVar(ctx, d.name, type, d.nameLoc, !!d.init, s.modifiers.has('final'));
          continue;
        }
        type = d.dims ? T.array(base, d.dims) : base;
        d.$type = type;
        const v = this.declareVar(ctx, d.name, type, d.nameLoc, false, s.modifiers.has('final'));
        if (d.init) {
          if (d.init.type === 'ArrayInit') this.checkArrayInit(d.init, type, ctx);
          else {
            const t = this.expr(d.init, ctx, type);
            this.coerce(d.init, t, type, ctx, d.name);
          }
          ctx.da.add(v);
        }
      }
    }

    exprStmt(s, ctx) {
      const e = s.expr;
      const ok = ['Assign', 'Update', 'MethodCall', 'New', 'ThisCall', 'SuperCall'].includes(e.type);
      if (e.type === 'ThisCall' || e.type === 'SuperCall') { this.err('konstruktoraufruf-position', { wort: e.type === 'ThisCall' ? 'this' : 'super' }, e.loc); return; }
      if (!ok) {
        let tipp = 'kein-statement';
        if (e.type === 'Binary' && e.op === '==') tipp = 'kein-statement-vergleich';
        else if (e.type === 'Name' || e.type === 'FieldAccess') tipp = 'kein-statement-name';
        else if (e.type === 'Literal' && e.litType === 'String') tipp = 'kein-statement-text';
        this.expr(e, ctx);
        this.err(tipp, { name: e.name || '' }, e.loc);
        return;
      }
      const t = this.expr(e, ctx);
      if (e.type === 'MethodCall' && e.$m && e.$m.builtin && !T.isVoid(t) && PURE_CLASSES.has(e.$m.cls.name)) {
        const recv = e.object && e.object.type === 'Name' ? e.object.name : null;
        this.warn(e.$m.cls.name === 'String' && recv && !e.$m.isStatic ? 'ergebnis-ungenutzt-string' : 'ergebnis-ungenutzt', { methode: e.name, variable: recv || 'x', typ: T.toString(t) }, e.loc);
      }
    }

    returnStmt(s, ctx) {
      if (ctx.inInit && !ctx.method) { this.err('return-in-initialisierer', {}, s.loc); return; }
      const rt = ctx.retType;
      if (s.arg) {
        if (T.isVoid(rt)) {
          this.expr(s.arg, ctx);
          this.err(ctx.isCtor ? 'return-wert-konstruktor' : 'return-wert-void', { name: ctx.method ? ctx.method.decl.name : '' }, s.arg.loc);
          return;
        }
        const t = this.expr(s.arg, ctx, rt);
        this.coerce(s.arg, t, rt, ctx, null, 'rueckgabe');
      } else if (!T.isVoid(rt) && !T.isUnknown(rt)) {
        this.err('return-ohne-wert', { typ: T.toString(rt), name: ctx.method.decl.name }, s.loc);
      }
    }

    forEach(s, ctx) {
      const it = this.expr(s.iterable, ctx);
      let elem = T.UNKNOWN;
      if (it.kind === 'array') elem = it.elem;
      else if (it.kind === 'class') {
        const sup = this.world.asSuper(it, 'Iterable') || this.world.asSuper(it, 'Collection') || this.world.asSuper(it, 'List') || this.world.asSuper(it, 'Set');
        if (sup) elem = sup.args ? sup.args[0] : T.OBJECT;
        else if (it.name === 'String') this.err('foreach-string', {}, s.iterable.loc);
        else if (this.world.asSuper(it, 'Map')) this.err('foreach-map', {}, s.iterable.loc);
        else this.err('foreach-typ', { typ: T.toString(it) }, s.iterable.loc);
      } else if (!T.isUnknown(it)) this.err('foreach-typ', { typ: T.toString(it) }, s.iterable.loc);
      s.$kind = it.kind === 'array' ? 'array' : 'iterable';
      this.pushScope(ctx, s.loc.endLine);
      let vt;
      if (s.varType.name === 'var') vt = elem;
      else {
        vt = this.resolveType(s.varType, ctx);
        if (!T.isUnknown(elem) && !this.world.assignable(elem, vt, false)) this.err('foreach-elementtyp', { elem: T.toString(elem), typ: T.toString(vt) }, s.varType.loc);
      }
      s.$elem = elem;
      s.$varType = vt;
      this.declareVar(ctx, s.name, vt, s.nameLoc, true, false);
      const before = new Set(ctx.da);
      this.pushTarget(ctx, 'loop', s);
      this.branch(s.body, ctx);
      ctx.targets.pop();
      ctx.da = before;
      this.popScope(ctx);
      return true;
    }

    switchStmt(s, ctx, isExpr) {
      const dt = this.expr(s.disc, ctx);
      const u = T.unboxed(dt);
      let kind = null;
      const dc = this.world.classOf(dt);
      if (u && ['int', 'char', 'short', 'byte'].includes(u.name)) kind = 'int';
      else if (T.isString(dt)) kind = 'string';
      else if (dc && dc.isEnum) kind = 'enum';
      else if (!T.isUnknown(dt)) this.err('switch-typ', { typ: T.toString(dt) }, s.disc.loc);
      s.$kind = kind;
      if (u && !T.isPrim(dt)) s.disc.$to = u;
      const seen = new Set();
      let hasDefault = false;
      const tgt = isExpr ? null : this.pushTarget(ctx, 'switch', s);
      const before = new Set(ctx.da);
      const endDA = [];
      if (!s.arrow) this.pushScope(ctx, s.loc.endLine);
      let fallsInto = false;
      s.cases.forEach((c, ci) => {
        if (!c.tests) { if (hasDefault) this.err('default-doppelt', {}, c.loc); hasDefault = true; }
        else for (const tnode of c.tests) {
          let key;
          if (kind === 'enum') {
            if (tnode.type !== 'Name' || !dc.fields.has(tnode.name) || !dc.fields.get(tnode.name).enumConst) {
              this.err('case-enum', { enum: dc.name, name: tnode.name || '?' }, tnode.loc);
              continue;
            }
            tnode.$enumConst = tnode.name; tnode.$t = dt; key = tnode.name;
          } else {
            const tt = this.expr(tnode, ctx);
            const cv = this.constValue(tnode);
            if (cv === undefined) { if (!T.isUnknown(tt)) this.err('case-nicht-konstant', {}, tnode.loc); continue; }
            if (kind === 'int' && !(T.isIntegral(tt) && T.isPrim(tt))) { this.err('case-typ', { typ: T.toString(tt), erwartet: T.toString(dt) }, tnode.loc); continue; }
            if (kind === 'string' && !T.isString(tt)) { this.err('case-typ', { typ: T.toString(tt), erwartet: 'String' }, tnode.loc); continue; }
            tnode.$const = cv;
            key = cv;
          }
          if (seen.has(key)) this.err('case-doppelt', { wert: String(key) }, tnode.loc);
          seen.add(key);
        }
        if (s.arrow) {
          ctx.da = new Set(before);
          this.pushScope(ctx, c.loc.endLine);
          const comp = this.stmtList(c.body, ctx);
          this.popScope(ctx);
          if (comp) endDA.push(ctx.da);
        } else {
          if (!fallsInto) ctx.da = new Set(before);
          else ctx.da = intersect(ctx.da, before);
          const comp = this.stmtList(c.body, ctx);
          fallsInto = comp;
          if (comp && c.body.length && ci < s.cases.length - 1) this.warn('fallthrough', {}, s.cases[ci + 1].loc);
          if (comp && ci === s.cases.length - 1) endDA.push(ctx.da);
        }
      });
      if (!s.arrow) this.popScope(ctx);
      if (tgt) ctx.targets.pop();
      if (isExpr && !hasDefault && kind !== 'enum') this.err('switch-ausdruck-default', {}, s.loc);
      const exits = endDA.concat(tgt ? tgt.breakDA : []);
      if (!hasDefault) exits.push(before);
      ctx.da = exits.length ? intersectAll(exits, before) : before;
      if (!s.cases.length) return true;
      return exits.length > 0 || !hasDefault;
    }

    tryStmt(s, ctx) {
      this.pushScope(ctx, s.loc.endLine);
      for (const r of s.resources) this.localVar(r, ctx);
      const before = new Set(ctx.da);
      let completes = this.block(s.block, ctx);
      const afters = completes ? [ctx.da] : [];
      for (const c of s.catches) {
        ctx.da = new Set(before);
        const types = c.types.map((tn) => {
          const t = this.resolveType(tn, ctx);
          if (!T.isUnknown(t) && !this.world.isThrowable(t)) this.err('catch-typ', { typ: T.toString(t) }, tn.loc);
          return t;
        });
        c.$types = types;
        this.pushScope(ctx, c.loc.endLine);
        this.declareVar(ctx, c.name, types.length === 1 ? types[0] : T.cls('Exception'), c.loc, true, false);
        const cc = this.block(c.body, ctx);
        this.popScope(ctx);
        if (cc) afters.push(ctx.da);
        completes = completes || cc;
      }
      ctx.da = afters.length ? intersectAll(afters, before) : before;
      this.popScope(ctx);
      if (s.finalizer) {
        const fc = this.block(s.finalizer, ctx);
        if (!fc) return false;
      }
      return completes;
    }

    checkArrayInit(node, type, ctx) {
      node.$t = type;
      if (type.kind !== 'array') {
        if (!T.isUnknown(type)) this.err('arrayinit-kein-array', { typ: T.toString(type) }, node.loc);
        return;
      }
      for (const el of node.elements) {
        if (el.type === 'ArrayInit') this.checkArrayInit(el, type.elem, ctx);
        else {
          const t = this.expr(el, ctx, type.elem);
          this.coerce(el, t, type.elem, ctx);
        }
      }
    }

    /** Prüft, ob ein Wert vom Typ from an to übergeben werden darf (Zuweisung, Argument, Rückgabe). */
    coerce(node, from, to, ctx, varName, art) {
      if (T.isUnknown(from) || T.isUnknown(to)) return true;
      if (T.isVoid(from)) { this.err('void-wert', { methode: methodName(node) }, node.loc); return false; }
      const assignable = this.world.assignable(from, to, false);
      let ok = assignable;
      if (!ok && T.isPrim(to) && ['byte', 'short', 'char'].includes(to.name) && T.isPrim(from) && ['int', 'short', 'char', 'byte'].includes(from.name)) {
        const cv = this.constValue(node);
        if (typeof cv === 'number' && fitsIn(cv, to.name)) ok = true;
      }
      if (!ok && to.kind === 'class' && ['Byte', 'Short', 'Character'].includes(to.name) && T.isPrim(from) && from.name === 'int') {
        const cv = this.constValue(node);
        if (typeof cv === 'number' && fitsIn(cv, T.UNBOX[to.name])) ok = true;
      }
      if (ok) {
        if (!T.equals(from, to)) node.$to = to;
        // Ganzzahldivision in Kommazahl-Variable?
        if (T.isPrim(to) && (to.name === 'double' || to.name === 'float') && node.type === 'Binary' && node.op === '/' && (node.$op === 'int' || node.$op === 'long') && !(this.opts.processing && art === 'argument')) {
          this.warn('ganzzahldivision', { links: srcOf(this.src, node.left), rechts: srcOf(this.src, node.right) }, node.loc);
        }
        return true;
      }
      this.typeMismatch(node, from, to, art);
      return false;
    }

    typeMismatch(node, from, to, art) {
      const fu = T.unboxed(from), tu = T.unboxed(to);
      const p = { von: T.toString(from), nach: T.toString(to), art: art || '', processing: this.opts.processing ? 1 : 0 };
      if (fu && tu && T.isNumeric(from) && T.isNumeric(to)) {
        p.ausdruck = srcOf(this.src, node);
        if (fu.name === 'long' && node.type === 'MethodCall' && node.name === 'round') return this.err('verlust-round', p, node.loc);
        return this.err('verlust-umwandlung', p, node.loc);
      }
      if (T.isString(from) && tu && T.isNumeric(to)) {
        if (tu.name === 'char') return this.err('string-zu-char', p, node.loc);
        return this.err('string-zu-zahl', Object.assign(p, { parse: tu.name === 'double' ? 'Double.parseDouble' : 'Integer.parseInt' }), node.loc);
      }
      if (T.isString(to) && fu) {
        if (fu.name === 'char') return this.err('char-zu-string', p, node.loc);
        return this.err('zahl-zu-string', p, node.loc);
      }
      if (tu && tu.name === 'boolean' && fu && fu.name !== 'boolean') return this.err('typ-zu-boolean', p, node.loc);
      if (from.kind === 'null' && to.kind === 'prim') return this.err('null-primitiv', p, node.loc);
      if (from.kind === 'array' && to.kind !== 'array') return this.err('array-zu-wert', p, node.loc);
      if (to.kind === 'array' && from.kind !== 'array') return this.err('wert-zu-array', p, node.loc);
      if (fu && to.kind === 'class' && T.UNBOX[to.name]) return this.err('boxing-falsch', Object.assign(p, { richtig: T.UNBOX[to.name] }), node.loc);
      if (from.kind === 'class' && to.kind === 'class' && from.args && to.args && from.name !== to.name ? false : (from.kind === 'class' && to.kind === 'class' && from.args && to.args)) return this.err('generics-inkompatibel', p, node.loc);
      if (from.kind === 'class' && to.kind === 'class' && this.world.classOf(to) && this.world.classOf(from) && this.world.isSubclass(this.world.classOf(to), this.world.classOf(from))) return this.err('oberklasse-zu-unterklasse', p, node.loc);
      this.err('typ-inkompatibel', p, node.loc);
    }

    // ---------- Ausdrücke ----------
    expr(e, ctx, expected) {
      const t = this.expr0(e, ctx, expected);
      e.$t = t;
      return t;
    }

    expr0(e, ctx, expected) {
      switch (e.type) {
        case 'Literal':
          switch (e.litType) {
            case 'int': return T.INT; case 'long': return T.LONG; case 'double': return T.DOUBLE; case 'float': return T.prim.float;
            case 'char': return T.CHAR; case 'boolean': return T.BOOLEAN; case 'String': return T.STRING; case 'null': return T.NULL;
          }
          return T.UNKNOWN;
        case 'Name': return this.nameExpr(e, ctx, false);
        case 'This':
          if (ctx.isStatic) { this.err('this-statisch', {}, e.loc); return T.UNKNOWN; }
          return classType(ctx.cls);
        case 'FieldAccess': return this.fieldAccess(e, ctx, false);
        case 'MethodCall': return this.methodCall(e, ctx, expected);
        case 'New': return this.newExpr(e, ctx, expected);
        case 'NewArray': return this.newArray(e, ctx);
        case 'ArrayInit':
          if (expected && expected.kind === 'array') { this.checkArrayInit(e, expected, ctx); return expected; }
          this.err('arrayinit-falsch', {}, e.loc);
          return T.UNKNOWN;
        case 'Index': return this.indexExpr(e, ctx);
        case 'Unary': return this.unary(e, ctx);
        case 'Update': return this.update(e, ctx);
        case 'Binary': return this.binary(e, ctx);
        case 'Assign': return this.assign(e, ctx);
        case 'Conditional': return this.conditional(e, ctx, expected);
        case 'Cast': return this.cast(e, ctx);
        case 'InstanceOf': return this.instanceOf(e, ctx);
        case 'SwitchExpr': return this.switchExpr(e, ctx, expected);
        case 'ThisCall': case 'SuperCall':
          this.err('konstruktoraufruf-position', { wort: e.type === 'ThisCall' ? 'this' : 'super' }, e.loc);
          return T.VOID;
        default:
          this.err('intern', { was: 'Unbekannter Ausdruck ' + e.type }, e.loc);
          return T.UNKNOWN;
      }
    }

    /** Name: lokale Variable, Feld oder Klasse. allowClass: für Qualifizierungen wie Math.PI */
    nameExpr(e, ctx, allowClass) {
      const name = e.name;
      const v = this.lookupVar(ctx, name);
      if (v) {
        e.$ref = { kind: 'local', v };
        if (!ctx.da.has(v) && !ctx.assigning) this.err('nicht-initialisiert', { name }, e.loc);
        return v.type;
      }
      let f = this.world.lookupField(ctx.cls, name);
      let outer = false;
      if (!f) { f = this.outerField(ctx.cls, name); outer = !!f && !f.isStatic; }
      if (f) {
        if (outer) { // Feld des Sketches aus einer inneren Klasse
          this.checkAccess(f, ctx, e.loc, 'feld');
          e.$ref = { kind: 'field', f, outer: true };
          return f.type;
        }
        if (!f.isStatic && ctx.isStatic) {
          this.err('statischer-kontext-feld', { name, methode: ctx.method ? ctx.method.decl.name : 'main', klasse: ctx.cls.name }, e.loc);
          return f.type;
        }
        this.checkAccess(f, ctx, e.loc, 'feld');
        e.$ref = { kind: 'field', f, implicitThis: !f.isStatic };
        if (f.isFinal && f.isStatic && !f.builtin && f.decl && f.decl.init) e.$constField = f;
        return f.type;
      }
      const ci = this.world.get(name);
      if (ci) {
        if (ci.builtin && !this.isVisible(ci)) this.err('import-fehlt', { klasse: name, paket: ci.pkg }, e.loc);
        e.$ref = { kind: 'class', ci };
        if (!allowClass) { this.err('klasse-als-wert', { name }, e.loc); return T.UNKNOWN; }
        return { kind: 'classref', ci, name };
      }
      this.unknownName(e, ctx);
      return T.UNKNOWN;
    }
    outerField(ci, name) {
      for (let c = ci.outer ? this.world.get(ci.outer) : null; c; c = c.outer ? this.world.get(c.outer) : null) {
        const f = this.world.lookupField(c, name);
        if (f && (f.isStatic || ci.innerOfSketch)) return f;
      }
      return null;
    }

    unknownName(e, ctx) {
      const name = e.name;
      const key = 'N:' + name + ':' + (ctx.method ? ctx.method.line : 0);
      if (this.reportedUnknown.has(key)) { this.err('symbol-unbekannt-folge', { name }, e.loc); return; }
      this.reportedUnknown.add(key);
      const cands = [];
      for (const sc of ctx.scopes) for (const n of sc.vars.keys()) cands.push(n);
      for (const f of this.world.allFields(ctx.cls)) cands.push(f.name);
      for (const c of this.userClasses) cands.push(c.name);
      for (const c of JL.Lib.classes.keys()) if (!c.includes('.')) cands.push(c);
      let vorschlag = suggest(name, cands)[0] || null;
      const special = { system: 'System', math: 'Math', string: 'String', integer: 'Integer', true: 'true', false: 'false', null: 'null', TRUE: 'true', FALSE: 'false', True: 'true', False: 'false' };
      if (special[name] && special[name] !== name) vorschlag = special[name];
      else if (special[name.toLowerCase()] && special[name.toLowerCase()] !== name) vorschlag = special[name.toLowerCase()];
      // Wurde die Variable später oder in einem anderen Block deklariert?
      const decl = this.findDeclLater(ctx, name, e.loc.line);
      this.err('symbol-unbekannt', { name, vorschlag, spaeter: decl ? decl.line : null, anderer: decl && decl.other ? 1 : null }, e.loc);
    }
    findDeclLater(ctx, name, line) {
      if (!ctx.method || !ctx.method.decl) return null;
      let found = null;
      walk(ctx.method.decl.body, (n) => {
        if (found) return;
        if (n.type === 'LocalVar') for (const d of n.declarators) if (d.name === name) found = { line: d.loc.line, other: d.loc.line < line };
        if (n.type === 'For' || n.type === 'ForEach') { if (n.name === name) found = { line: n.loc.line, other: n.loc.line < line }; }
      });
      return found;
    }

    checkAccess(member, ctx, loc, what) {
      if (member.access !== 'private') return;
      if (this.topOf(member.cls) === this.topOf(ctx.cls)) return;
      this.err(what === 'feld' ? 'privat-feld' : 'privat-methode', { name: member.name === '<init>' ? member.cls.name : member.name, klasse: member.cls.name }, loc);
    }

    /** Ausdruck links vom Punkt: darf auch ein Klassenname sein. */
    qualifier(e, ctx) {
      // voll qualifizierter Klassenname, z. B. java.util.Arrays
      const dotted = dottedName(e);
      if (dotted && dotted.includes('.') && !this.lookupVar(ctx, dotted.split('.')[0]) && !this.world.lookupField(ctx.cls, dotted.split('.')[0]) && !this.world.get(dotted.split('.')[0])) {
        const last = dotted.slice(dotted.lastIndexOf('.') + 1);
        const ci = this.world.get(last);
        if (ci && ci.builtin && ci.pkg + '.' + ci.name === dotted) {
          const t = { kind: 'classref', ci, name: ci.name };
          e.$ref = { kind: 'class', ci };
          e.$t = t;
          return t;
        }
      }
      if (e.type === 'Name') { const t = this.nameExpr(e, ctx, true); e.$t = t; return t; }
      if (e.type === 'FieldAccess') { const t = this.fieldAccess(e, ctx, true); e.$t = t; return t; }
      return this.expr(e, ctx);
    }

    fieldAccess(e, ctx, allowClass) {
      if (e.isSuper) {
        if (ctx.isStatic) { this.err('this-statisch', {}, e.loc); return T.UNKNOWN; }
        const f = ctx.cls.superCls ? this.world.lookupField(ctx.cls.superCls, e.name) : null;
        if (!f) { this.err('feld-unbekannt', { name: e.name, typ: ctx.cls.superCls ? ctx.cls.superCls.name : 'Object' }, e.nameLoc); return T.UNKNOWN; }
        this.checkAccess(f, ctx, e.nameLoc, 'feld');
        e.$ref = { kind: 'field', f };
        e.object.$t = classType(ctx.cls);
        return f.type;
      }
      // Paketname wie java.util.Arrays?
      const ot = this.qualifier(e.object, ctx);
      if (T.isUnknown(ot)) return T.UNKNOWN;
      if (ot.kind === 'classref') {
        const ci = ot.ci;
        const f = this.world.lookupField(ci, e.name);
        if (!f) {
          if (this.world.methodsNamed(ci, e.name).length) { this.err('methode-ohne-klammern', { name: e.name }, e.nameLoc); return T.UNKNOWN; }
          const nested = this.world.get(ci.name + '.' + e.name);
          if (nested && allowClass) { e.$ref = { kind: 'class', ci: nested }; return { kind: 'classref', ci: nested, name: nested.name }; }
          this.err('feld-unbekannt-klasse', { name: e.name, klasse: ci.name, vorschlag: suggest(e.name, this.world.allFields(ci).map((x) => x.name))[0] || null }, e.nameLoc);
          return T.UNKNOWN;
        }
        if (!f.isStatic) { this.err('instanzfeld-statisch', { name: e.name, klasse: ci.name }, e.nameLoc); return f.type; }
        this.checkAccess(f, ctx, e.nameLoc, 'feld');
        e.$ref = { kind: 'field', f, static: true };
        return f.type;
      }
      if (ot.kind === 'array') {
        if (e.name === 'length') { e.$ref = { kind: 'length' }; return T.INT; }
        if (e.name === 'size') this.err('array-size', { name: e.name }, e.nameLoc);
        else this.err('array-kein-feld', { name: e.name }, e.nameLoc);
        return T.UNKNOWN;
      }
      if (ot.kind === 'prim') { this.err('primitiv-punkt', { typ: ot.name, name: e.name, ausdruck: srcOf(this.src, e.object) }, e.nameLoc); return T.UNKNOWN; }
      if (ot.kind === 'null') { this.err('null-punkt', {}, e.loc); return T.UNKNOWN; }
      const ci = this.world.classOf(ot) || (ot.kind === 'typevar' ? this.world.get('Object') : null);
      if (!ci) return T.UNKNOWN;
      const f = this.world.lookupField(ci, e.name);
      if (!f) {
        const meth = this.world.methodsNamed(ci, e.name);
        if (meth.length) { this.err('methode-ohne-klammern', { name: e.name }, e.nameLoc); return T.UNKNOWN; }
        const sim = (SIMILAR[e.name] || []).filter((n) => this.world.methodsNamed(ci, n).length);
        const vorschlag = sim[0] ? sim[0] + '()' : suggest(e.name, this.world.allFields(ci).map((x) => x.name))[0] || null;
        this.err('feld-unbekannt', { name: e.name, typ: T.toString(ot), vorschlag }, e.nameLoc);
        return T.UNKNOWN;
      }
      this.checkAccess(f, ctx, e.nameLoc, 'feld');
      e.$ref = { kind: 'field', f, static: f.isStatic };
      return this.memberType(f.type, ot, f.cls);
    }

    /** Ersetzt Typparameter der Klasse anhand des Empfängertyps. */
    memberType(t, recvType, declCls) {
      if (!recvType || recvType.kind !== 'class' || !declCls.typeParams.length) return t;
      const sup = this.world.asSuper(recvType, declCls.name);
      if (!sup || !sup.args) return eraseTypeVars(t, declCls.typeParams);
      const map = {};
      declCls.typeParams.forEach((p, i) => { map[p] = sup.args[i]; });
      return T.subst(t, map);
    }

    methodCall(e, ctx, expected) {
      const argTypes = e.args.map((a) => this.expr(a, ctx));
      let cands, recvType = null, kind, recvCls;
      let ownerName;
      if (e.isSuper) {
        if (ctx.isStatic) { this.err('this-statisch', {}, e.loc); return T.UNKNOWN; }
        recvCls = ctx.cls.superCls || this.world.get('Object');
        cands = this.world.methodsNamed(recvCls, e.name);
        if (!cands.length) for (const it of ctx.cls.interfaces) cands.push(...this.world.methodsNamed(this.world.get(it.name), e.name));
        kind = 'super';
        ownerName = recvCls.name;
        recvType = ctx.cls.superType;
      } else if (!e.object) {
        recvCls = ctx.cls;
        cands = this.world.methodsNamed(ctx.cls, e.name);
        for (let c = ctx.cls.outer ? this.world.get(ctx.cls.outer) : null; !cands.length && c; c = c.outer ? this.world.get(c.outer) : null) {
          cands = this.world.methodsNamed(c, e.name).filter((x) => x.isStatic || ctx.cls.innerOfSketch);
          if (cands.length) { recvCls = c; e.$outerThis = cands.some((x) => !x.isStatic); }
        }
        kind = 'implicit';
        ownerName = recvCls.name;
        recvType = classType(ctx.cls);
        if (!cands.length) {
          const all = this.world.allMethods(ctx.cls).map((x) => x.name);
          let vorschlag = suggest(e.name, all)[0] || null;
          let tipp = null;
          if (['println', 'print', 'printf'].includes(e.name)) tipp = 'system-out';
          else if (['nextInt', 'nextLine', 'nextDouble', 'next'].includes(e.name)) tipp = 'scanner';
          else if (['sqrt', 'pow', 'abs', 'random', 'max', 'min', 'round'].includes(e.name)) tipp = 'math';
          this.err('methode-unbekannt-hier', { name: e.name, klasse: ctx.cls.implicit ? null : ctx.cls.name, vorschlag, tipp }, e.nameLoc);
          return T.UNKNOWN;
        }
      } else {
        const ot = this.qualifier(e.object, ctx);
        if (T.isUnknown(ot)) return T.UNKNOWN;
        if (ot.kind === 'classref') {
          recvCls = ot.ci;
          cands = this.world.methodsNamed(recvCls, e.name);
          kind = 'static';
          ownerName = recvCls.name;
        } else if (ot.kind === 'array') {
          if (e.name === 'length') { this.err('array-length-klammern', {}, e.nameLoc); return T.INT; }
          if (e.name === 'size') { this.err('array-size', { name: 'size()' }, e.nameLoc); return T.INT; }
          if (e.name === 'clone' && !e.args.length) { e.$call = 'arrayClone'; return ot; }
          recvCls = this.world.get('Object');
          cands = this.world.methodsNamed(recvCls, e.name);
          if (!cands.length) { this.err('array-methode', { name: e.name }, e.nameLoc); return T.UNKNOWN; }
          kind = 'virtual';
          recvType = T.OBJECT;
          ownerName = T.toString(ot);
        } else if (ot.kind === 'prim') {
          this.err(e.name === 'equals' ? 'primitiv-equals' : 'primitiv-punkt', { typ: ot.name, name: e.name + '()', ausdruck: srcOf(this.src, e.object), wrapper: T.BOX[ot.name] }, e.nameLoc);
          return T.UNKNOWN;
        } else if (ot.kind === 'null') { this.err('null-punkt', {}, e.loc); return T.UNKNOWN; }
        else if (T.isVoid(ot)) { this.err('void-punkt', { methode: methodName(e.object) }, e.nameLoc); return T.UNKNOWN; }
        else {
          recvCls = this.world.classOf(ot) || this.world.get('Object');
          recvType = ot.kind === 'typevar' ? T.OBJECT : ot;
          cands = this.world.methodsNamed(recvCls, e.name);
          if (recvCls.isInterface) cands = cands.concat(this.world.methodsNamed(this.world.get('Object'), e.name).filter((c) => !cands.some((x) => x.name === c.name && sameSig(x.params, c.params))));
          kind = 'virtual';
          ownerName = T.toString(ot);
        }
        if (!cands.length) {
          const allM = this.world.allMethods(recvCls).filter((x) => kind !== 'static' || x.isStatic);
          const sim = (SIMILAR[e.name] || []).filter((n) => allM.some((x) => x.name === n));
          const f = this.world.lookupField(recvCls, e.name);
          let vorschlag = sim[0] || suggest(e.name, allM.map((x) => x.name))[0] || null;
          if (f && !f.isStatic === (kind !== 'static')) { this.err('feld-mit-klammern', { name: e.name }, e.nameLoc); return T.UNKNOWN; }
          this.err('methode-unbekannt', { name: e.name, typ: ownerName, vorschlag }, e.nameLoc);
          return T.UNKNOWN;
        }
      }
      const sel = this.selectOverload(cands, argTypes, e.args, ctx, recvType);
      if (!sel.method) {
        this.overloadError(sel, e.name, e.args, argTypes, e.nameLoc, false, ownerName);
        return T.UNKNOWN;
      }
      const m = sel.method;
      // statischer Kontext?
      if (kind === 'implicit' && !m.isStatic && ctx.isStatic && !e.$outerThis) {
        this.err('statischer-kontext-methode', { name: e.name, methode: ctx.method ? ctx.method.decl.name : 'main', klasse: ctx.cls.name }, e.nameLoc);
      }
      if (kind === 'static' && !m.isStatic) {
        this.err('instanzmethode-statisch', { name: e.name, klasse: recvCls.name }, e.nameLoc);
      }
      if (kind === 'super' && m.isAbstract) this.err('super-abstrakt', { name: e.name }, e.nameLoc);
      this.checkAccess(m, ctx, e.nameLoc, 'methode');
      e.$m = m;
      e.$call = m.isStatic ? 'static' : (kind === 'super' ? 'super' : 'virtual');
      if (kind === 'implicit' && !m.isStatic) e.$implicitThis = true;
      this.applyArgs(e, e.args, argTypes, sel, ctx);
      let rt = this.memberType(m.ret, recvType, m.cls);
      if (sel.typeMap) rt = T.subst(rt, sel.typeMap);
      if (m.typeParams.length) rt = eraseTypeVars(rt, m.typeParams, expected);
      // Spezielle Generics-Rückgaben (List.of, Arrays.asList) anhand der Erwartung
      return rt;
    }

    /** Wendet die gewählte Überladung an: Umwandlungen und Varargs. */
    applyArgs(node, args, argTypes, sel, ctx) {
      const m = sel.method;
      const params = sel.params;
      node.$argTypes = argTypes;
      if (sel.phase === 3) {
        const n = params.length - 1;
        const elemT = params[n].elem;
        node.$varargs = { start: n, elemType: elemT };
        node.$varargTypes = argTypes.slice(n);
        args.forEach((a, i) => this.coerce(a, argTypes[i], i < n ? params[i] : elemT, ctx, null, 'argument'));
      } else {
        args.forEach((a, i) => this.coerce(a, argTypes[i], params[i], ctx, null, 'argument'));
        if (m.varargs && args.length === params.length && argTypes[args.length - 1] && argTypes[args.length - 1].kind === 'array') {
          node.$varargTypes = null;
        }
      }
    }

    /**
     * Überladungsauflösung wie in Java: Phase 1 ohne Boxing, Phase 2 mit Boxing, Phase 3 Varargs.
     * Liefert {method, params, phase, typeMap} oder {error, cands}.
     */
    selectOverload(cands, argTypes, argNodes, ctx, recvType) {
      if (argTypes.some((t) => T.isUnknown(t))) {
        // Fehler im Argument – trotzdem versuchen, eine Methode zuzuordnen (für Folgeinfos)
        const same = cands.filter((c) => c.params.length === argTypes.length || c.varargs);
        if (same.length >= 1) return { method: same[0], params: this.instParams(same[0], recvType, argTypes).params, phase: 1, typeMap: null };
      }
      const prepared = cands.map((m) => Object.assign({ m }, this.instParams(m, recvType, argTypes)));
      for (const phase of [1, 2, 3]) {
        const ok = [];
        for (const p of prepared) {
          const ps = p.params;
          if (phase < 3) {
            if (ps.length !== argTypes.length) continue;
            if (argTypes.every((a, i) => this.argOk(a, ps[i], phase === 1, argNodes[i]))) ok.push(p);
          } else {
            if (!p.m.varargs || argTypes.length < ps.length - 1) continue;
            const n = ps.length - 1;
            const elemT = ps[n].elem;
            if (argTypes.every((a, i) => this.argOk(a, i < n ? ps[i] : elemT, false, argNodes[i]))) ok.push(p);
          }
        }
        if (ok.length) {
          // spezifischste Methode
          let best = ok[0];
          for (const o of ok.slice(1)) {
            const oMore = o.params.every((pt, i) => this.world.assignable(pt, best.params[i] || pt, true));
            if (oMore) best = o;
          }
          return { method: best.m, params: best.params, phase, typeMap: best.typeMap };
        }
      }
      const arity = cands.filter((m) => m.params.length === argTypes.length || (m.varargs && argTypes.length >= m.params.length - 1));
      return { error: arity.length ? 'types' : 'arity', cands, arity, prepared };
    }
    argOk(a, p, strict, node) {
      if (this.world.assignable(a, p, strict)) return true;
      // int-Konstante an byte/short/char-Parameter ist in Java NICHT erlaubt (anders als bei Zuweisung)
      return false;
    }
    /** Parameter mit eingesetzten Typargumenten (Empfänger + Typinferenz). */
    instParams(m, recvType, argTypes) {
      let params = m.params.map((p) => this.memberType(p, recvType, m.cls));
      let typeMap = null;
      if (m.typeParams && m.typeParams.length) {
        typeMap = {};
        const n = params.length;
        params.forEach((p, i) => {
          if (m.varargs && i === n - 1 && argTypes.length !== n) {
            for (let k = i; k < argTypes.length; k++) this.unify(p.elem, argTypes[k], typeMap, m.typeParams);
          } else if (argTypes[i]) this.unify(p, argTypes[i], typeMap, m.typeParams);
        });
        params = params.map((p) => T.subst(p, typeMap));
        if (m.varargs && argTypes.length !== n) {
          // falls nichts gebunden: Object
          params = params.map((p) => eraseTypeVars(p, m.typeParams));
        }
      }
      return { params, typeMap };
    }
    unify(p, a, map, tps) {
      if (!p || !a || T.isUnknown(a)) return;
      if (p.kind === 'typevar' && tps.includes(p.name)) {
        if (!map[p.name] && a.kind !== 'null') map[p.name] = a.kind === 'prim' ? T.boxed(a) : a;
        return;
      }
      if (p.kind === 'array' && a.kind === 'array') { if (a.elem.kind !== 'prim') this.unify(p.elem, a.elem, map, tps); return; }
      if (p.kind === 'class' && p.args && a.kind === 'class') {
        const sup = this.world.asSuper(a, p.name);
        if (sup && sup.args) p.args.forEach((pa, i) => this.unify(pa, sup.args[i], map, tps));
      }
    }

    overloadError(sel, name, args, argTypes, loc, isCtor, owner) {
      const sig = (m) => `${isCtor ? name : m.name}(${m.params.map((p, i) => T.toString(p) + (m.varargs && i === m.params.length - 1 ? '...' : '')).join(', ')})`;
      const gegeben = argTypes.map(T.toString).join(', ');
      if (sel.error === 'arity') {
        this.err(isCtor ? 'konstruktor-argumente-anzahl' : 'argumente-anzahl', {
          name, klasse: owner, varianten: sel.cands.slice(0, 4).map(sig), gegeben: gegeben || 'keine', anzahl: args.length,
          erwartet: sel.cands.length === 1 ? sel.cands[0].params.length : null,
        }, loc);
        return;
      }
      // Ersten unpassenden Parameter finden (bei genau einer Kandidatin)
      const p = sel.prepared.find((x) => x.params.length === args.length) || sel.prepared[0];
      let pos = -1;
      if (p) for (let i = 0; i < args.length; i++) if (!this.world.assignable(argTypes[i], p.params[i] || T.UNKNOWN, false)) { pos = i; break; }
      const params = { name, varianten: sel.arity.slice(0, 4).map(sig), gegeben };
      if (pos >= 0 && sel.arity.length === 1) {
        Object.assign(params, { pos: pos + 1, erwartet: T.toString(p.params[pos]), typ: T.toString(argTypes[pos]) });
        const from = argTypes[pos], to = p.params[pos];
        if (T.isString(from) && T.isNumeric(to)) params.tipp = 'parse';
        else if (T.isNumeric(from) && T.isString(to)) params.tipp = 'string';
        else if (T.isNumeric(from) && T.isNumeric(to)) params.tipp = 'cast';
        this.err(isCtor ? 'konstruktor-argument-typ' : 'argument-typ', params, args[pos].loc);
      } else this.err(isCtor ? 'konstruktor-argumente-typ' : 'argumente-typ', params, loc);
    }

    newExpr(e, ctx, expected) {
      let t = this.resolveType(e.cls, ctx);
      const argTypes = e.args.map((a) => this.expr(a, ctx));
      if (T.isUnknown(t)) return T.UNKNOWN;
      if (t.kind !== 'class') { this.err('new-primitiv', { typ: T.toString(t) }, e.cls.loc); return T.UNKNOWN; }
      const ci = this.world.get(t.name);
      this.world.ensureMembers(ci);
      if (ci.isInterface) { this.err('interface-instanz', { name: ci.name, vorschlag: ci.name === 'List' ? 'ArrayList' : ci.name === 'Map' ? 'HashMap' : ci.name === 'Set' ? 'HashSet' : null }, e.cls.loc); return t; }
      if (ci.isAbstract) { this.err('abstrakt-instanz', { name: ci.name }, e.cls.loc); return t; }
      if (ci.isEnum) { this.err('enum-instanz', { name: ci.name }, e.cls.loc); return t; }
      // Diamond <> ergänzen
      if (t.diamond) {
        let args = null;
        if (expected && expected.kind === 'class' && expected.args) {
          // expected z. B. List<Integer>, t = ArrayList<> -> ArrayList<Integer>
          const probe = T.cls(t.name, ci.typeParams.map((p) => T.typevar(p)));
          const sup = this.world.asSuper(probe, expected.name);
          if (sup && sup.args) {
            const map = {};
            sup.args.forEach((a, i) => { if (a.kind === 'typevar') map[a.name] = expected.args[i]; });
            args = ci.typeParams.map((p) => map[p] || T.OBJECT);
          }
        }
        t = T.cls(t.name, args);
        if (!args) e.$rawDiamond = true;
      }
      if (!ci.ctors.length) { this.err('kein-konstruktor', { name: ci.name }, e.cls.loc); return t; }
      const sel = this.selectOverload(ci.ctors, argTypes, e.args, ctx, t);
      if (!sel.method) { this.overloadError(sel, ci.name, e.args, argTypes, e.loc, true); return t; }
      this.checkAccess(sel.method, ctx, e.loc, 'methode');
      e.$ctor = sel.method;
      this.applyArgs(e, e.args, argTypes, sel, ctx);
      return t;
    }

    ctorCall(e, ctx) {
      const argTypes = e.args.map((a) => this.expr(a, ctx));
      let target;
      if (e.type === 'ThisCall') target = ctx.cls;
      else {
        target = ctx.cls.superCls;
        if (!target) return;
        this.world.ensureMembers(target);
      }
      const ctors = target.ctors.length ? target.ctors : [{ name: '<init>', cls: target, params: [], paramNames: [], ret: T.VOID, isDefault: true, varargs: false, typeParams: [] }];
      const superT = e.type === 'SuperCall' ? ctx.cls.superType : classType(ctx.cls);
      const sel = this.selectOverload(ctors, argTypes, e.args, ctx, superT);
      if (!sel.method) { this.overloadError(sel, target.name, e.args, argTypes, e.loc, true); return; }
      this.checkAccess(sel.method, ctx, e.loc, 'methode');
      e.$ctor = sel.method;
      e.$t = T.VOID;
      this.applyArgs(e, e.args, argTypes, sel, ctx);
    }

    newArray(e, ctx) {
      const base = this.resolveType(e.elemType, ctx);
      for (const d of e.dimExprs) {
        const t = this.expr(d, ctx);
        if (T.isUnknown(t)) continue;
        if (!T.isIntegral(t) || T.unboxed(t).name === 'long') this.err('array-groesse-typ', { typ: T.toString(t) }, d.loc);
        else if (!T.isPrim(t)) d.$to = T.INT;
      }
      if (base.kind === 'class' && base.args) this.err('generisches-array', {}, e.elemType.loc);
      const t = T.array(base, e.dims);
      if (e.init) this.checkArrayInit(e.init, t, ctx);
      return t;
    }

    indexExpr(e, ctx) {
      const at = this.expr(e.array, ctx);
      const it = this.expr(e.index, ctx);
      if (!T.isUnknown(it)) {
        if (!T.isIntegral(it) || T.unboxed(it).name === 'long') this.err('index-typ', { typ: T.toString(it) }, e.index.loc);
        else if (!T.isPrim(it)) e.index.$to = T.INT;
      }
      if (T.isUnknown(at)) return T.UNKNOWN;
      if (at.kind === 'array') return at.elem;
      if (T.isString(at)) this.err('string-index', { name: srcOf(this.src, e.array), index: srcOf(this.src, e.index) }, e.loc);
      else if (at.kind === 'class' && this.world.asSuper(at, 'List')) this.err('liste-index', { name: srcOf(this.src, e.array), index: srcOf(this.src, e.index) }, e.loc);
      else this.err('kein-array', { typ: T.toString(at) }, e.array.loc);
      return T.UNKNOWN;
    }

    unary(e, ctx) {
      const t = this.expr(e.arg, ctx);
      if (T.isUnknown(t)) return T.UNKNOWN;
      if (e.op === '!') {
        if (!T.isBoolean(t)) { this.err('operator-typ-einzeln', { op: '!', typ: T.toString(t) }, e.loc); return T.UNKNOWN; }
        if (!T.isPrim(t)) e.arg.$to = T.BOOLEAN;
        return T.BOOLEAN;
      }
      if (e.op === '~') {
        if (!T.isIntegral(t)) { this.err('operator-typ-einzeln', { op: '~', typ: T.toString(t) }, e.loc); return T.UNKNOWN; }
        const r = T.promoteUnary(t); e.$op = r.name; return r;
      }
      if (!T.isNumeric(t)) { this.err('operator-typ-einzeln', { op: e.op, typ: T.toString(t) }, e.loc); return T.UNKNOWN; }
      const r = T.promoteUnary(t);
      e.$op = r.name;
      if (!T.isPrim(t)) e.arg.$to = T.unboxed(t);
      return r;
    }

    /** Prüft, ob ein Ausdruck eine Variable ist, der man etwas zuweisen kann. */
    lvalue(target, ctx, isUpdate) {
      if (target.paren) { /* (x) = 5 ist erlaubt */ }
      let t;
      switch (target.type) {
        case 'Name': {
          ctx.assigning = !isUpdate;
          t = this.nameExpr(target, ctx, false);
          ctx.assigning = false;
          target.$t = t;
          const r = target.$ref;
          if (r && r.kind === 'local' && r.v.final && (ctx.da.has(r.v) || isUpdate)) this.err('final-zuweisung', { name: target.name }, target.loc);
          if (r && r.kind === 'field') this.checkFinalField(r.f, ctx, target.loc);
          return t;
        }
        case 'FieldAccess': {
          t = this.expr(target, ctx);
          const r = target.$ref;
          if (r && r.kind === 'length') { this.err('length-zuweisung', {}, target.loc); return T.UNKNOWN; }
          if (r && r.kind === 'field') this.checkFinalField(r.f, ctx, target.loc);
          return t;
        }
        case 'Index': return this.expr(target, ctx);
        case 'MethodCall': this.expr(target, ctx); this.err('zuweisung-methode', { name: target.name }, target.loc); return T.UNKNOWN;
        default:
          this.expr(target, ctx);
          this.err(isUpdate ? 'update-ziel' : 'zuweisung-ziel', { ausdruck: srcOf(this.src, target) }, target.loc);
          return T.UNKNOWN;
      }
    }
    checkFinalField(f, ctx, loc) {
      if (!f.isFinal) return;
      const inInit = (ctx.isCtor || ctx.inInit) && f.cls === ctx.cls && f.isStatic === !!ctx.isStatic;
      if (!inInit || f.builtin) this.err('final-zuweisung', { name: f.name }, loc);
    }

    update(e, ctx) {
      const t = this.lvalue(e.arg, ctx, true);
      if (T.isUnknown(t)) return T.UNKNOWN;
      if (!T.isNumeric(t)) { this.err('operator-typ-einzeln', { op: e.op, typ: T.toString(t) }, e.loc); return T.UNKNOWN; }
      e.$op = T.unboxed(t).name;
      return t;
    }

    binary(e, ctx) {
      const lt = this.expr(e.left, ctx);
      const rt = this.expr(e.right, ctx);
      if (T.isUnknown(lt) || T.isUnknown(rt)) return T.UNKNOWN;
      const op = e.op;
      const bad = (code) => { this.err(code || 'operator-typen', { op, links: T.toString(lt), rechts: T.toString(rt) }, e.opLoc || e.loc); return T.UNKNOWN; };
      if (T.isVoid(lt) || T.isVoid(rt)) { this.err('void-wert', { methode: methodName(T.isVoid(lt) ? e.left : e.right) }, (T.isVoid(lt) ? e.left : e.right).loc); return T.UNKNOWN; }
      const unbox = (node, t) => { if (!T.isPrim(t)) node.$to = T.unboxed(t); };
      switch (op) {
        case '+':
          if (T.isString(lt) || T.isString(rt)) { e.$op = 'String'; return T.STRING; }
          if (T.isNumeric(lt) && T.isNumeric(rt)) { const r = T.promoteBinary(lt, rt); e.$op = r.name; unbox(e.left, lt); unbox(e.right, rt); return r; }
          if (T.isPrim(lt) && lt.name === 'char' && T.isPrim(rt)) return bad();
          return bad();
        case '-': case '*': case '/': case '%': {
          if (!T.isNumeric(lt) || !T.isNumeric(rt)) return bad(T.isString(lt) || T.isString(rt) ? 'operator-string' : null);
          const r = T.promoteBinary(lt, rt); e.$op = r.name; unbox(e.left, lt); unbox(e.right, rt);
          if ((op === '/' || op === '%') && (r.name === 'int' || r.name === 'long') && this.constValue(e.right) === 0) this.warn('division-null', {}, e.loc);
          return r;
        }
        case '<<': case '>>': case '>>>':
          if (!T.isIntegral(lt) || !T.isIntegral(rt)) return bad();
          unbox(e.left, lt); unbox(e.right, rt);
          e.$op = T.promoteUnary(lt).name; return T.promoteUnary(lt);
        case '<': case '>': case '<=': case '>=':
          if (!T.isNumeric(lt) || !T.isNumeric(rt)) return bad(T.isString(lt) && T.isString(rt) ? 'vergleich-string' : null);
          e.$op = T.promoteBinary(lt, rt).name; unbox(e.left, lt); unbox(e.right, rt);
          return T.BOOLEAN;
        case '==': case '!=': {
          if (T.isNumeric(lt) && T.isNumeric(rt) && (T.isPrim(lt) || T.isPrim(rt))) { e.$op = T.promoteBinary(lt, rt).name; unbox(e.left, lt); unbox(e.right, rt); return T.BOOLEAN; }
          if (T.isBoolean(lt) && T.isBoolean(rt) && (T.isPrim(lt) || T.isPrim(rt))) { e.$op = 'boolean'; unbox(e.left, lt); unbox(e.right, rt); return T.BOOLEAN; }
          if (T.isPrim(lt) || T.isPrim(rt)) {
            if ((T.isPrim(lt) && lt.name === 'char' && T.isString(rt)) || (T.isPrim(rt) && rt.name === 'char' && T.isString(lt))) return bad('vergleich-char-string');
            return bad('vergleich-typen');
          }
          if (!this.world.castable(lt, rt)) return bad('vergleich-typen');
          e.$op = 'ref';
          if (T.isString(lt) && T.isString(rt)) this.warn('string-gleich', { links: srcOf(this.src, e.left), rechts: srcOf(this.src, e.right), nicht: op === '!=' ? '!' : '' }, e.loc);
          else if (lt.kind === 'class' && rt.kind === 'class' && T.UNBOX[lt.name] && T.UNBOX[rt.name]) this.warn('wrapper-gleich', { links: srcOf(this.src, e.left), rechts: srcOf(this.src, e.right) }, e.loc);
          return T.BOOLEAN;
        }
        case '&&': case '||':
          if (!T.isBoolean(lt) || !T.isBoolean(rt)) return bad('operator-logisch');
          unbox(e.left, lt); unbox(e.right, rt);
          return T.BOOLEAN;
        case '&': case '|': case '^':
          if (T.isBoolean(lt) && T.isBoolean(rt)) { e.$op = 'boolean'; unbox(e.left, lt); unbox(e.right, rt); return T.BOOLEAN; }
          if (T.isIntegral(lt) && T.isIntegral(rt)) { const r = T.promoteBinary(lt, rt); e.$op = r.name; unbox(e.left, lt); unbox(e.right, rt); return r; }
          return bad();
      }
      return bad();
    }

    assign(e, ctx) {
      const tt = this.lvalue(e.target, ctx, false);
      if (e.op === '=') {
        let vt;
        if (e.value.type === 'ArrayInit') { this.checkArrayInit(e.value, tt, ctx); vt = tt; }
        else { vt = this.expr(e.value, ctx, tt); this.coerce(e.value, vt, tt, ctx); }
        // Selbstzuweisung x = x;
        if (e.target.type === 'Name' && e.value.type === 'Name' && e.target.name === e.value.name) {
          const r = e.target.$ref;
          const hasField = r && r.kind === 'local' && this.world.lookupField(ctx.cls, e.target.name);
          this.warn(hasField ? 'selbstzuweisung-feld' : 'selbstzuweisung', { name: e.target.name }, e.loc);
        }
        if (e.target.type === 'Name' && e.target.$ref && e.target.$ref.kind === 'local') ctx.da.add(e.target.$ref.v);
        return tt;
      }
      // zusammengesetzte Zuweisung: +=, -= …
      if (e.target.type === 'Name' && e.target.$ref && e.target.$ref.kind === 'local' && !ctx.da.has(e.target.$ref.v)) this.err('nicht-initialisiert', { name: e.target.name }, e.target.loc);
      const vt = this.expr(e.value, ctx);
      if (T.isUnknown(tt) || T.isUnknown(vt)) return tt;
      const bop = e.op.slice(0, -1);
      if (bop === '+' && T.isString(tt)) { e.$op = 'String'; return tt; }
      let ok = false;
      if (['+', '-', '*', '/', '%'].includes(bop)) ok = T.isNumeric(tt) && T.isNumeric(vt);
      else if (['&', '|', '^'].includes(bop)) ok = (T.isBoolean(tt) && T.isBoolean(vt)) || (T.isIntegral(tt) && T.isIntegral(vt));
      else ok = T.isIntegral(tt) && T.isIntegral(vt);
      if (!ok) { this.err('operator-typen', { op: e.op, links: T.toString(tt), rechts: T.toString(vt) }, e.opLoc || e.loc); return tt; }
      if (T.isBoolean(tt)) e.$op = 'boolean';
      else if (['<<', '>>', '>>>'].includes(bop)) e.$op = T.promoteUnary(tt).name;
      else e.$op = T.promoteBinary(tt, vt).name;
      if (!T.isPrim(vt)) e.value.$to = T.unboxed(vt);
      e.$targetPrim = T.unboxed(tt).name;
      return tt;
    }

    conditional(e, ctx, expected) {
      this.condition(e.test, ctx, '?:');
      const before = new Set(ctx.da);
      const a = this.expr(e.cons, ctx, expected);
      ctx.da = new Set(before);
      const b = this.expr(e.alt, ctx, expected);
      ctx.da = before;
      if (T.isUnknown(a) || T.isUnknown(b)) return T.isUnknown(a) ? b : a;
      if (T.equals(a, b)) return a;
      if (T.isNumeric(a) && T.isNumeric(b)) {
        const r = T.promoteBinary(a, b);
        if (!T.equals(a, r)) e.cons.$to = r;
        if (!T.equals(b, r)) e.alt.$to = r;
        return r;
      }
      if (a.kind === 'null' && b.kind !== 'prim') return b;
      if (b.kind === 'null' && a.kind !== 'prim') return a;
      if (a.kind === 'null') return T.boxed(b);
      if (b.kind === 'null') return T.boxed(a);
      if (T.isBoolean(a) && T.isBoolean(b)) return T.BOOLEAN;
      const ab = T.boxed(a), bb = T.boxed(b);
      if (this.world.assignable(ab, bb, true)) return bb;
      if (this.world.assignable(bb, ab, true)) return ab;
      if (expected && this.world.assignable(ab, expected, false) && this.world.assignable(bb, expected, false)) return expected;
      return T.OBJECT;
    }

    cast(e, ctx) {
      const to = this.resolveType(e.toType, ctx);
      const from = this.expr(e.expr, ctx);
      if (T.isUnknown(to) || T.isUnknown(from)) return to;
      if (T.isVoid(from)) { this.err('void-wert', { methode: methodName(e.expr) }, e.expr.loc); return to; }
      if (!this.world.castable(from, to)) {
        if (T.isString(from) && T.isNumeric(to)) this.err('cast-string-zahl', { nach: T.toString(to), parse: T.unboxed(to).name === 'double' ? 'Double.parseDouble' : 'Integer.parseInt' }, e.loc);
        else if (T.isNumeric(from) && T.isString(to)) this.err('cast-zahl-string', { von: T.toString(from) }, e.loc);
        else this.err('cast-unmoeglich', { von: T.toString(from), nach: T.toString(to) }, e.loc);
        return to;
      }
      if (from.kind === 'prim' && to.kind === 'prim') e.$cast = 'prim';
      else if (to.kind === 'prim') e.$cast = 'unbox';
      else if (from.kind === 'prim') { e.$cast = 'box'; e.expr.$to = T.unboxed(to); }
      else e.$cast = 'ref';
      return to;
    }

    instanceOf(e, ctx) {
      const t = this.expr(e.expr, ctx);
      const tt = this.resolveType(e.testType, ctx);
      e.$test = tt;
      if (!T.isUnknown(t) && !T.isUnknown(tt)) {
        if (t.kind === 'prim') this.err('instanceof-primitiv', { typ: t.name }, e.expr.loc);
        else if (!this.world.castable(t, tt)) this.err('instanceof-unmoeglich', { von: T.toString(t), nach: T.toString(tt) }, e.loc);
      }
      if (e.bind) {
        const v = this.declareVar(ctx, e.bind, tt, e.testType.loc, true, false);
        e.$bindVar = v;
      }
      return T.BOOLEAN;
    }

    switchExpr(e, ctx, expected) {
      const old = ctx.yields;
      ctx.yields = [];
      this.switchStmt(e, ctx, true);
      const ys = ctx.yields;
      ctx.yields = old;
      if (!ys.length) return T.UNKNOWN;
      let rt = ys[0].type;
      for (const y of ys.slice(1)) {
        if (T.isUnknown(y.type)) continue;
        if (T.isNumeric(rt) && T.isNumeric(y.type)) rt = T.promoteBinary(rt, y.type);
        else if (!T.equals(rt, y.type)) rt = expected || (T.isString(rt) && T.isString(y.type) ? T.STRING : T.OBJECT);
      }
      if (expected && !T.isUnknown(expected)) rt = this.world.assignable(rt, expected, false) ? rt : rt;
      for (const y of ys) if (!T.equals(y.type, rt)) this.coerce(y.node, y.type, rt, ctx);
      return rt;
    }

    // ---------- Konstanten ----------
    constValue(e) {
      if (!e) return undefined;
      switch (e.type) {
        case 'Literal': return e.litType === 'null' ? undefined : e.value;
        case 'Unary': {
          const v = this.constValue(e.arg);
          if (typeof v !== 'number') return e.op === '!' && typeof v === 'boolean' ? !v : undefined;
          return e.op === '-' ? -v : e.op === '+' ? v : e.op === '~' ? ~v : undefined;
        }
        case 'Binary': {
          const a = this.constValue(e.left), b = this.constValue(e.right);
          if (typeof a !== 'number' || typeof b !== 'number') {
            if (e.op === '+' && a !== undefined && b !== undefined && (typeof a === 'string' || typeof b === 'string')) return String(a) + String(b);
            return undefined;
          }
          const isInt = e.$op === 'int';
          switch (e.op) {
            case '+': return isInt ? (a + b) | 0 : a + b;
            case '-': return isInt ? (a - b) | 0 : a - b;
            case '*': return isInt ? Math.imul(a, b) : a * b;
            case '/': if (b === 0 && isInt) return undefined; return isInt ? (a / b) | 0 : a / b;
            case '%': if (b === 0 && isInt) return undefined; return a % b;
          }
          return undefined;
        }
        case 'Cast': {
          const v = this.constValue(e.expr);
          if (typeof v === 'number' && e.$t && e.$t.kind === 'prim') return JL.Runtime.convertPrim(v, e.expr.$t ? T.unboxed(e.expr.$t).name : 'int', e.$t.name);
          return undefined;
        }
        case 'Name':
          if (e.$constField && e.$constField.decl.init) return this.constValue(e.$constField.decl.init);
          return undefined;
        default: return undefined;
      }
    }

    // ---------- main finden ----------
    findMain() {
      if (this.opts.processing) {
        const sk = this.userClasses.find((c) => c.decl.sketch);
        return { cls: sk, method: null, processing: true, needsInstance: true };
      }
      const cands = [];
      for (const ci of this.userClasses) {
        for (const m of ci.methods.get('main') || []) {
          if (!T.isVoid(m.ret)) continue;
          const strArr = m.params.length === 1 && m.params[0].kind === 'array' && T.isString(m.params[0].elem);
          if (m.params.length === 0 || strArr) cands.push({ cls: ci, method: m, prio: (m.isStatic ? 0 : 2) + (strArr ? 0 : 1) + (ci.decl.modifiers && ci.decl.modifiers.list && ci.decl.modifiers.list.includes('public') ? 0 : 0.5) });
        }
      }
      if (!cands.length) {
        const hasErr = this.diags.some((d) => d.severity === 'error');
        if (!hasErr) {
          const ci = this.userClasses[0];
          const wrongMain = this.userClasses.some((c) => c.methods.has('main') || c.methods.has('Main'));
          this.err(wrongMain ? 'main-falsch' : 'main-fehlt', { klasse: ci ? ci.name : '' }, ci ? (ci.decl.nameLoc || ci.decl.loc) : null);
        }
        return null;
      }
      cands.sort((a, b) => a.prio - b.prio);
      const c = cands[0];
      return { cls: c.cls, method: c.method, needsInstance: !c.method.isStatic };
    }
  }

  // ---------- Hilfsfunktionen ----------
  function classType(ci) { return ci.typeParams.length ? T.cls(ci.name, ci.typeParams.map((p) => T.typevar(p))) : T.cls(ci.name); }
  function sameSig(a, b) { return a.length === b.length && a.every((t, i) => JL.World.erasure(t) === JL.World.erasure(b[i])); }
  function rank(a) { return { private: 0, package: 1, protected: 2, public: 3 }[a] || 0; }
  function intersect(a, b) { const r = new Set(); for (const x of a) if (b.has(x)) r.add(x); return r; }
  function intersectAll(list, fallback) {
    if (!list.length) return new Set(fallback);
    let r = list[0];
    for (const s of list.slice(1)) r = intersect(r, s);
    return new Set(r);
  }
  function isConstTrue(e) { return e && e.type === 'Literal' && e.value === true; }
  function fitsIn(v, prim) {
    if (prim === 'byte') return v >= -128 && v <= 127;
    if (prim === 'short') return v >= -32768 && v <= 32767;
    if (prim === 'char') return v >= 0 && v <= 65535;
    return true;
  }
  function eraseTypeVars(t, names, expected) {
    if (!t) return t;
    if (t.kind === 'typevar' && names.includes(t.name)) return expected && expected.kind === 'class' ? T.OBJECT : T.OBJECT;
    if (t.kind === 'array') return T.array(eraseTypeVars(t.elem, names));
    if (t.kind === 'class' && t.args) return T.cls(t.name, t.args.map((a) => (a.kind === 'typevar' && names.includes(a.name) ? T.OBJECT : eraseTypeVars(a, names))));
    return t;
  }
  function dottedName(e) {
    if (e.type === 'Name') return e.name;
    if (e.type === 'FieldAccess' && !e.isSuper) { const o = dottedName(e.object); return o ? o + '.' + e.name : null; }
    return null;
  }
  function methodName(n) { return n && n.type === 'MethodCall' ? n.name + '()' : ''; }
  function srcOf(src, node) {
    if (!node || !node.loc || !src) return '';
    const lines = src.split('\n');
    const { line, col, endLine, endCol } = node.loc;
    if (line === endLine) return lines[line - 1].slice(col, endCol);
    return (lines[line - 1].slice(col) + ' …').trim();
  }
  function walk(n, f) {
    if (!n || typeof n !== 'object') return;
    if (Array.isArray(n)) { n.forEach((x) => walk(x, f)); return; }
    if (n.type) f(n);
    for (const k in n) if (k !== 'loc' && k[0] !== '$' && n[k] && typeof n[k] === 'object') walk(n[k], f);
  }
  function assignsField(body, name) {
    let found = false;
    walk(body, (n) => {
      if (n.type === 'Assign' && ((n.target.type === 'Name' && n.target.name === name) || (n.target.type === 'FieldAccess' && n.target.name === name && n.target.object.type === 'This'))) found = true;
    });
    return found;
  }
  function startsWithThisCall(body) { const f = body.body[0]; return f && f.type === 'ExprStmt' && f.expr.type === 'ThisCall'; }

  /** Ähnliche Namen finden ("Meintest du …?") */
  function suggest(name, cands) {
    const lower = name.toLowerCase();
    const uniq = [...new Set(cands)].filter((c) => c !== name);
    const exactCase = uniq.filter((c) => c.toLowerCase() === lower);
    if (exactCase.length) return exactCase;
    const scored = uniq.map((c) => ({ c, d: lev(lower, c.toLowerCase()) }))
      .filter((x) => x.d <= (name.length <= 3 ? 1 : name.length <= 6 ? 2 : 3))
      .sort((a, b) => a.d - b.d);
    return scored.map((x) => x.c);
  }
  function lev(a, b) {
    const m = a.length, n = b.length;
    if (Math.abs(m - n) > 3) return 99;
    const dp = Array.from({ length: m + 1 }, (_, i) => [i]);
    for (let j = 1; j <= n; j++) dp[0][j] = j;
    for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++) {
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) dp[i][j] = Math.min(dp[i][j], dp[i - 2][j - 2] + 1);
    }
    return dp[m][n];
  }

  /** Kompletter Compile-Vorgang: Quelltext -> {program, diags} */
  /** opts.processing: Processing-Sketch statt normalem Java */
  function compile(src, opts = {}) {
    const parsed = JL.Parser.parse(src, opts);
    if (!parsed.ast) return { ok: false, diags: parsed.diags, tokens: parsed.tokens };
    const checker = new Checker(parsed.ast, src, opts);
    let res;
    try { res = checker.run(); }
    catch (e) {
      console.error(e);
      return { ok: false, diags: [{ code: 'intern', params: { was: String(e && e.message || e) }, line: 1, col: 0, endLine: 1, endCol: 1, severity: 'error' }], tokens: parsed.tokens };
    }
    const errors = res.diags.filter((d) => d.severity === 'error');
    res.diags.sort((a, b) => (a.severity === b.severity ? 0 : a.severity === 'error' ? -1 : 1) || a.line - b.line || a.col - b.col);
    return { ok: errors.length === 0 && !!res.main, diags: res.diags, program: Object.assign({ ast: parsed.ast, src }, res), tokens: parsed.tokens };
  }

  JL.Checker = { Checker, compile, suggest };
})(typeof window !== 'undefined' ? (window.JL = window.JL || {}) : (globalThis.JL = globalThis.JL || {}));
