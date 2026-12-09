/* ============================================================
 * Java-Labor – Interpreter
 * ------------------------------------------------------------
 * Führt das geprüfte AST aus. Alles ist als Generator geschrieben:
 * Vor jeder Anweisung "pausiert" der Interpreter mit
 *     yield {kind:'step', loc, node, depth}
 * Der Controller (ui/runner.js) entscheidet, ob weitergelaufen wird.
 * Weitere Pausen: {kind:'input'} (Scanner wartet), {kind:'sleep', ms}.
 *
 * Damit sind Schritt-für-Schritt, Haltepunkte, Tempo-Regler und
 * "Schritt zurück" (durch erneutes Abspielen) möglich.
 * ============================================================ */
(function (JL) {
  'use strict';
  const T = JL.Types;
  const R = JL.Runtime;
  const { JObject, JArray, JList, JMap, JSet, JStringBuilder, JEntry, JScanner, JRandom, JEnum, JavaThrow } = R;

  const BREAK = { k: 'break', label: null };
  const NO = Symbol('kein-schneller-Weg');
  const CONTINUE = { k: 'continue', label: null };

  class ExitSignal { constructor(code) { this.code = code; } }

  /**
   * Driver ("Trampolin"): Statt yield* tief zu verschachteln, geben die Generatoren
   * Unter-Generatoren mit yield heraus; der Driver verwaltet einen eigenen Stapel.
   * So bleibt der JavaScript-Stack flach (tiefe Rekursion möglich) und jeder
   * Schritt kostet gleich viel – egal wie tief verschachtelt.
   */
  class Driver {
    constructor(root) { this.stack = [root]; this.send = undefined; this.err = null; this.hasErr = false; this.done = false; }
    next() {
      const st = this.stack;
      for (;;) {
        const top = st[st.length - 1];
        if (!top) { this.done = true; return { done: true, value: this.send }; }
        let r;
        try {
          if (this.hasErr) { const e = this.err; this.hasErr = false; this.err = null; r = top.throw(e); }
          else { const v = this.send; this.send = undefined; r = top.next(v); }
        } catch (e) {
          st.pop();
          if (!st.length) throw e;
          this.hasErr = true; this.err = e;
          continue;
        }
        if (r.done) { st.pop(); this.send = r.value; continue; }
        const y = r.value;
        if (y && typeof y.next === 'function' && typeof y.throw === 'function') { st.push(y); continue; }
        return { done: false, value: y };
      }
    }
  }
  class Scope { constructor(parent) { this.parent = parent; this.vars = new Map(); } }

  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  class Interpreter {
    constructor(program, opts = {}) {
      this.p = program;
      this.world = program.world;
      this.src = program.src;
      this.inputs = (opts.inputs || []).slice();
      this.consumedInputs = [];
      this.nondetLog = opts.nondetLog || [];
      this.nondetIdx = 0;
      this.rng = mulberry32(opts.seed == null ? 12345 : opts.seed);
      this.output = [];
      this.frames = [];
      this.steps = 0;
      this.access = [];
      this.lastAccess = [];
      this.hints = [];
      this.hinted = new Set();
      this.statics = new Map();
      this.enumVals = new Map();
      this.maxDepth = opts.maxDepth || 9000;
      this.lastExpr = null;
      this.lastReturn = null;
      this.finished = null;
      this.objectToString = null;
      this.listeners = opts.listeners || [];
      this.proc = opts.proc || null;        // Processing-Zeichenfläche (nur im Processing-Modus)
      this.sketchObj = null;
    }

    // =============== Schnittstelle für die Bibliothek (ctx) ===============
    throw(name, msg, info) {
      const obj = this.makeException(name, msg);
      throw new JavaThrow(obj, this.errLoc(), info);
    }
    makeException(name, msg) {
      const ci = this.world.get(name) || this.world.get('RuntimeException');
      const o = new JObject(ci);
      o.fields.message = msg == null ? null : msg;
      o.stack = this.stackTrace();
      o.framesAtThrow = this.snapshotFrames();
      return o;
    }
    /** Kopie der Frames (mit aktuellem Gültigkeitsbereich) – für die Anzeige nach einem Fehler. */
    snapshotFrames() { return this.frames.map((f) => Object.assign({}, f)); }
    stackTrace() {
      const res = [];
      for (let i = this.frames.length - 1; i >= 0; i--) {
        const f = this.frames[i];
        res.push(`${f.cls ? f.cls.name : ''}.${f.mname}(Zeile ${f.loc ? f.loc.line : '?'})`);
      }
      return res;
    }
    errLoc() {
      const f = this.frames[this.frames.length - 1];
      if (this.lastExpr && f && f.loc && this.lastExpr.loc.line >= f.loc.line && this.lastExpr.loc.line <= f.loc.endLine) return this.lastExpr.loc;
      return f ? f.loc : null;
    }
    out(text, kind) { this.emit(text, kind === 'err' ? 'err' : 'out'); }
    emit(text, kind) {
      const last = this.output[this.output.length - 1];
      if (last && last.kind === kind) last.text += text;
      else this.output.push({ kind, text });
      this.outputLen = (this.outputLen || 0) + text.length;
    }
    random() { return this.rng(); }
    nondet(fn) {
      if (this.nondetIdx < this.nondetLog.length) return this.nondetLog[this.nondetIdx++];
      const v = fn();
      this.nondetLog.push(v);
      this.nondetIdx++;
      return v;
    }
    hint(code, params) { this.hints.push({ code, params, line: this.currentLine() }); }
    hintOnce(code, params) { if (this.hinted.has(code)) return; this.hinted.add(code); this.hint(code, params); }
    currentLine() { const f = this.frames[this.frames.length - 1]; return f && f.loc ? f.loc.line : 0; }
    *readLine() {
      while (this.inputs.length === 0) yield { kind: 'input' };
      const l = this.inputs.shift();
      this.consumedInputs.push(l);
      this.emit(l + '\n', 'in');
      return l;
    }
    *sleep(ms) { if (ms < 0) this.throw('IllegalArgumentException', 'timeout value is negative'); yield { kind: 'sleep', ms }; }
    exit(code) { throw new ExitSignal(code); }
    newList(elemType, data, immutable) { return new JList(elemType, data, immutable); }
    newArray(elemType, data) { return new JArray(elemType, data); }
    /** Neues Objekt einer eingebauten Klasse mit Feldern (z. B. PVector). */
    makeObject(name) { return new JObject(this.world.get(name)); }
    reseed(seed) { this.rng = mulberry32(seed | 0); }
    enumValues(ci) { return this.enumVals.get(ci) || []; }
    exceptionText(o) {
      const name = this.world.qualifiedName(o.cls);
      const msg = o.fields.message;
      return msg == null ? name : name + ': ' + msg;
    }
    *defaultToString(v) {
      if (v instanceof JObject && !(v instanceof JEnum)) {
        if (o_isThrowable(this, v)) return this.exceptionText(v);
        return v.cls.name + '@' + R.hexHash(v);
      }
      return yield this.str(v, null);
    }

    /** Text-Darstellung eines Wertes – ruft ggf. toString() eigener Klassen auf. */
    *str(v, t) {
      if (v === null || v === undefined) return 'null';
      if (typeof v !== 'object') return R.formatPrim(v, t || R.guessType(v));
      if (v instanceof JObject) {
        const m = this.findUserMethod(v.cls, 'toString', 0);
        if (!m && v.cls.builtin && v.cls.spec && v.cls.spec.methods.toString) { // z. B. PVector
          const bm = this.world.methodsNamed(v.cls, 'toString').find((x) => !x.params.length && x.fn);
          if (bm && bm.cls === v.cls) return bm.gen ? yield bm.fn(this, v, [], {}) : bm.fn(this, v, [], {});
        }
        if (m) { const r = yield this.invoke(m, v, [], null); return r === null ? 'null' : r; }
        if (v instanceof JEnum) return v.name;
        if (o_isThrowable(this, v)) return this.exceptionText(v);
        return v.cls.name + '@' + R.hexHash(v);
      }
      if (v instanceof JArray) return R.arrayTypeCode(T.array(v.elemType)) + '@' + R.hexHash(v);
      if (v instanceof JList) {
        const parts = [];
        for (const x of v.data) parts.push(x === v ? '(this Collection)' : yield this.str(x, v.elemType));
        return '[' + parts.join(', ') + ']';
      }
      if (v instanceof JSet) {
        const parts = [];
        for (const x of v.data) parts.push(yield this.str(x, x instanceof JEntry ? null : v.elemType));
        return '[' + parts.join(', ') + ']';
      }
      if (v instanceof JMap) {
        const parts = [];
        for (const e of v.ordered()) parts.push((yield this.str(e.key, v.keyType)) + '=' + (yield this.str(e.value, v.valType)));
        return '{' + parts.join(', ') + '}';
      }
      if (v instanceof JEntry) return (yield this.str(v.key, v.keyType)) + '=' + (yield this.str(v.value, v.valType));
      if (v instanceof JStringBuilder) return v.s;
      if (v instanceof JScanner) return 'java.util.Scanner@' + R.hexHash(v);
      if (v instanceof JRandom) return 'java.util.Random@' + R.hexHash(v);
      if (v.kind === 'out' || v.kind === 'err') return 'java.io.PrintStream@' + (v.kind === 'out' ? '1b6d3586' : '4554617c');
      if (v.kind === 'in') return 'java.io.BufferedInputStream@74a14482';
      return String(v);
    }
    *equals(a, b) {
      if (a === b) return true;
      if (a === null || b === null || a === undefined || b === undefined) return false;
      if (a instanceof JObject) {
        const m = this.findUserMethod(a.cls, 'equals', 1);
        if (m) return !!(yield this.invoke(m, a, [b], null));
        return false;
      }
      if (a instanceof JList && b instanceof JList) {
        if (a.data.length !== b.data.length) return false;
        for (let i = 0; i < a.data.length; i++) if (!(yield this.equals(a.data[i], b.data[i]))) return false;
        return true;
      }
      return false;
    }
    *compare(a, b, t) {
      if (a === null || b === null) this.throw('NullPointerException', null);
      if (typeof a === 'string' && typeof b === 'string') return JL.Lib.compareStrings(a, b);
      if (typeof a === 'number' && typeof b === 'number') return a < b ? -1 : a > b ? 1 : 0;
      if (typeof a === 'boolean' && typeof b === 'boolean') return a === b ? 0 : a ? 1 : -1;
      if (a instanceof JEnum && b instanceof JEnum) return a.ordinal - b.ordinal;
      if (a instanceof JObject) {
        const m = this.findUserMethod(a.cls, 'compareTo', 1);
        if (m) return yield this.invoke(m, a, [b], null);
        this.throw('ClassCastException', `class ${a.cls.name} cannot be cast to class java.lang.Comparable`, { kind: 'comparable', klasse: a.cls.name });
      }
      this.throw('ClassCastException', 'cannot be cast to class java.lang.Comparable');
    }
    /** Hat das Objekt (bzw. seine Klasse) diese Methode? (für innere Klassen im Processing-Modus) */
    findMethodIn(obj, m) { return obj instanceof JObject && this.world.isSubclass(obj.cls, m.cls); }
    findUserMethod(ci, name, nparams) {
      for (let c = ci; c && !c.builtin; c = c.superCls) {
        for (const m of c.methods.get(name) || []) if (m.decl && m.params.length === nparams && !m.isStatic && m.decl.body) return m;
      }
      // default-Methoden in Interfaces
      return null;
    }

    // =============== Programmstart ===============
    /** Startet das Programm. Liefert einen Driver mit next() -> {done, value: Pausen-Ereignis}. */
    run() { return new Driver(this.main()); }

    *main() {
      R.resetIds();
      try {
        yield this.initStatics();
        const main = this.p.main;
        if (main.processing) {
          yield this.processingMain();
          this.finished = { kind: 'ok' };
          return this.finished;
        }
        let self = null;
        if (main.needsInstance) self = yield this.construct(main.cls, main.cls.ctors.find((c) => c.params.length === 0) || main.cls.ctors[0], [], null);
        const args = main.method.params.length ? [new JArray(T.STRING, [])] : [];
        yield this.invoke(main.method, self, args, null);
        this.finished = { kind: 'ok' };
      } catch (e) {
        this.finished = this.classifyError(e);
      }
      this.frames.length = Math.max(0, this.frames.length);
      return this.finished;
    }
    /**
     * Processing: setup() einmal, dann draw() immer wieder.
     * Vor jedem Bild pausiert der Interpreter mit {kind:'frame'} – der Runner
     * entscheidet, wann das nächste Bild kommt (Bildrate). Maus und Tastatur
     * werden pro Bild als Momentaufnahme übernommen (über nondet -> zurückspulbar).
     */
    *processingMain() {
      const proc = this.proc || (this.proc = new JL.ProcessingRuntime());
      proc.reset();
      const main = this.p.main;
      const sk = yield this.construct(main.cls, main.cls.ctors.find((c) => !c.params.length) || main.cls.ctors[0], [], null);
      this.sketchObj = sk;
      const find = (n) => this.findUserMethod(main.cls, n, 0);
      const setup = find('setup');
      const draw = find('draw');
      const handlers = {};
      for (const h of ['mousePressed', 'mouseReleased', 'mouseClicked', 'mouseMoved', 'mouseDragged', 'keyPressed', 'keyReleased', 'keyTyped']) { const m = find(h); if (m) handlers[h] = m; }
      const hasHandlers = Object.keys(handlers).length > 0;
      if (setup) yield this.invoke(setup, sk, [], null);
      if (!draw && !hasHandlers) return;
      const f = sk.fields;
      for (;;) {
        yield { kind: 'frame', fps: proc.targetFps };
        const inp = this.nondet(() => proc.takeInput());
        f.pmouseX = f.mouseX; f.pmouseY = f.mouseY;
        for (const ev of inp.events) {
          if (ev.x !== undefined) { f.mouseX = Math.floor(ev.x); f.mouseY = Math.floor(ev.y); f.mouseButton = ev.button; }
          if (ev.type === 'mousePressed') f.mousePressed = true;
          if (ev.type === 'mouseReleased') f.mousePressed = false;
          if (ev.type.startsWith('key')) { f.key = ev.key; f.keyCode = ev.keyCode; f.keyPressed = ev.type !== 'keyReleased'; }
          const h = handlers[ev.type];
          if (h) yield this.invoke(h, sk, [], null);
        }
        f.mouseX = Math.floor(inp.mx); f.mouseY = Math.floor(inp.my);
        f.mousePressed = inp.pressed; f.keyPressed = inp.keyDown;
        f.frameRate = Math.fround(proc.targetFps);
        if (draw && (proc.looping || proc.redrawRequested || f.frameCount === 0)) {
          proc.redrawRequested = false;
          f.frameCount++;
          proc.beginFrame();
          yield this.invoke(draw, sk, [], null);
        } else if (!hasHandlers) return; // noLoop() ohne Maus-/Tastenfunktionen: fertig
      }
    }
    /** Startwerte der Processing-Variablen (width, mouseX …) im Sketch-Objekt */
    initSketchFields(o) {
      const p = this.proc;
      Object.assign(o.fields, { width: p ? p.width : 100, height: p ? p.height : 100, mouseX: 0, mouseY: 0, pmouseX: 0, pmouseY: 0, mousePressed: false,
        mouseButton: 0, key: 0, keyCode: 0, keyPressed: false, frameCount: 0, frameRate: 60, focused: true });
    }

    classifyError(e) {
      if (e instanceof JavaThrow) return { kind: 'exception', obj: e.obj, loc: e.loc, info: e.info, frames: e.obj.framesAtThrow || [] };
      if (e instanceof ExitSignal) return { kind: 'exit', code: e.code };
      if (e instanceof RangeError && /call stack/i.test(e.message)) {
        const obj = this.makeException('StackOverflowError', null);
        return { kind: 'exception', obj, loc: this.errLoc(), info: { kind: 'stackoverflow' }, frames: obj.framesAtThrow };
      }
      console.error(e);
      return { kind: 'internal', error: e };
    }

    staticStore(ci) {
      let s = this.statics.get(ci);
      if (!s) { s = Object.create(null); this.statics.set(ci, s); }
      return s;
    }

    *initStatics() {
      for (const ci of this.p.classes) {
        const store = this.staticStore(ci);
        for (const f of ci.fields.values()) if (f.isStatic && !f.enumConst) store[f.name] = T.defaultValue(f.type);
      }
      for (const ci of this.p.classes) {
        const frame = this.pushFrame({ name: '<clinit>', cls: ci }, null, `static-Initialisierung ${ci.name}`);
        frame.isInit = true;
        const store = this.staticStore(ci);
        if (ci.isEnum) {
          const vals = [];
          for (let i = 0; i < ci.enumConstants.length; i++) {
            const ec = ci.enumConstants[i];
            const o = new JEnum(ci, ec.name, i);
            this.initFields(ci, o);
            const args = [];
            for (const a of ec.args) args.push(yield this.ev(a));
            yield this.runCtor(ci, ec.$ctor || ci.ctors[0], o, args, ec);
            store[ec.name] = o;
            vals.push(o);
          }
          this.enumVals.set(ci, vals);
        }
        for (const it of ci.staticInits) {
          if (it.kind === 'field') {
            if (!it.init) continue;
            yield this.step(it.field.decl, frame);
            store[it.field.name] = yield this.initValue(it.init, it.field.type);
          } else {
            const r = yield this.execBlock(it.body.body, new Scope(null));
            if (r) break;
          }
        }
        this.popFrame();
      }
    }
    *initValue(init, type) {
      if (init.type === 'ArrayInit') return yield this.arrayInit(init, type);
      return yield this.ev(init);
    }

    // =============== Frames ===============
    pushFrame(m, self, title) {
      if (this.frames.length >= this.maxDepth) {
        this.throw('StackOverflowError', null, { kind: 'stackoverflow', methode: m.decl ? m.decl.name : m.name });
      }
      const f = { method: m, cls: m.cls, thisObj: self, scope: new Scope(null), loc: m.decl ? m.decl.loc : null, title, mname: m.decl ? m.decl.name : m.name, id: ++this.frameIds };
      this.frames.push(f);
      return f;
    }
    popFrame() { this.frames.pop(); }
    get frame() { return this.frames[this.frames.length - 1]; }

    /** Erzeugt ein Pausen-Ereignis vor einer Anweisung (wird mit yield an den Controller gegeben). */
    step(node, frame) {
      frame = frame || this.frame;
      frame.loc = node.loc;
      this.steps++;
      this.lastAccess = this.access;
      this.access = [];
      return { kind: 'step', loc: node.loc, node, depth: this.frames.length };
    }

    // =============== Methoden & Konstruktoren ===============
    /** Ruft eine Methode auf (eigene oder eingebaute). */
    *invoke(m, self, args, callNode) {
      if (m.fn) {
        const call = { type: callNode ? callNode.$t : null, argTypes: callNode ? callNode.$argTypes || [] : [], varargTypes: callNode ? callNode.$varargTypes || [] : [], node: callNode };
        if (m.gen) return yield m.fn(this, self, args, call);
        return m.fn(this, self, args, call);
      }
      if (!m.decl || !m.decl.body) this.throw('AbstractMethodError', m.name);
      // Titel im Aufrufstapel, z. B. fakultaet(5) oder Konto.abheben(30.0)
      const sig = m.decl.params.map((p, i) => argText(args[i], m.params[i])).join(', ');
      const own = m.cls.implicit || (this.p.main && m.cls === this.p.main.cls);
      const f = this.pushFrame(m, self, `${own ? '' : m.cls.name + '.'}${m.decl.name}(${sig})`);
      m.decl.params.forEach((p, i) => { f.scope.vars.set(p.name, { name: p.name, type: m.params[i], value: args[i], line: p.loc.line, param: true }); });
      if (callNode) f.callLoc = callNode.loc;
      let r;
      try {
        r = yield this.execBlock(m.decl.body.body, f.scope);
      } finally {
        if (this.frames.length === 1) this.finalFrame = f; // Endzustand von main merken
        this.popFrame();
      }
      const value = r && r.k === 'return' ? r.v : undefined;
      if (!T.isVoid(m.ret)) this.lastReturn = { name: m.decl.name, value, type: m.ret, step: this.steps };
      return value;
    }

    /** new Klasse(...) */
    *construct(ci, ctor, args, node) {
      if (ci.builtin && !ci.throwable) {
        const type = node ? node.$t : T.cls(ci.name);
        return ctor.fn(this, args, type);
      }
      const o = new JObject(ci);
      if (ci.throwable || this.world.isSubclass(ci, this.world.get('Throwable'))) { o.stack = this.stackTrace(); o.fields.message = null; }
      this.initFields(ci, o);
      if (this.p.main && this.p.main.processing && ci === this.p.main.cls) { this.initSketchFields(o); this.sketchObj = o; }
      yield this.runCtor(ci, ctor, o, args, node);
      return o;
    }
    initFields(ci, o) {
      for (let c = ci; c && !c.builtin; c = c.superCls) {
        for (const f of c.fields.values()) if (!f.isStatic && !(f.name in o.fields)) o.fields[f.name] = T.defaultValue(f.type);
      }
    }
    *runCtor(ci, ctor, o, args, node) {
      if (ci.builtin) {
        if (ctor && ctor.fn) ctor.fn(this, args, node ? node.$t : T.cls(ci.name), o);
        return;
      }
      const decl = ctor && ctor.decl;
      const title = `new ${ci.name}(${decl ? decl.params.map((p, i) => argText(args[i], ctor.params[i])).join(', ') : ''})`;
      const f = this.pushFrame(ctor || { name: '<init>', cls: ci }, o, title);
      f.isCtor = true;
      f.mname = '<init>';
      if (node) f.callLoc = node.loc;
      try {
        if (decl) decl.params.forEach((p, i) => { f.scope.vars.set(p.name, { name: p.name, type: ctor.params[i], value: args[i], line: p.loc.line, param: true }); });
        let body = decl ? decl.body.body : [];
        const explicit = ctor && ctor.explicitCall;
        if (explicit) {
          yield this.step(body[0]);
          const a = yield this.evalArgs(explicit);
          if (explicit.type === 'ThisCall') {
            yield this.runCtor(ci, explicit.$ctor, o, a, explicit);
            body = body.slice(1);
            yield this.runBody(body, f);
            return;
          }
          yield this.runCtor(explicit.$ctor.cls, explicit.$ctor, o, a, explicit);
          body = body.slice(1);
        } else if (ci.superCls && !ci.superCls.builtin) {
          const sc = ci.superCls;
          yield this.runCtor(sc, sc.ctors.find((c) => c.params.length === 0), o, [], null);
        } else if (ci.superCls && ci.superCls.builtin && ci.superCls.throwable) {
          o.fields.message = null;
        }
        // Feld-Initialisierer und Initialisierungsblöcke
        for (const it of ci.instanceInits) {
          if (it.kind === 'field') {
            if (!it.init) continue;
            yield this.step(it.field.decl, f);
            o.fields[it.field.name] = yield this.initValue(it.init, it.field.type);
          } else yield this.execBlock(it.body.body, new Scope(f.scope));
        }
        yield this.runBody(body, f);
      } finally {
        this.popFrame();
      }
    }
    *runBody(body, f) {
      if (body.length) yield this.execBlock(body, new Scope(f.scope));
    }

    *evalArgs(node) {
      const args = [];
      const va = node.$varargs;
      const n = va ? va.start : node.args.length;
      for (let i = 0; i < n; i++) args.push(yield this.ev(node.args[i]));
      if (va) {
        const rest = [];
        for (let i = n; i < node.args.length; i++) rest.push(yield this.ev(node.args[i]));
        args.push(new JArray(va.elemType, rest));
      }
      return args;
    }

    // =============== Anweisungen ===============
    *execBlock(list, scope) {
      const f = this.frame;
      const old = f.scope;
      f.scope = scope;
      try {
        for (let i = 0; i < list.length; i++) {
          const r = yield this.exec(list[i]);
          if (r) return r;
        }
      } finally { f.scope = old; }
      return undefined;
    }

    *exec(s) {
      switch (s.type) {
        case 'Block': return yield this.execBlock(s.body, new Scope(this.frame.scope));
        case 'Empty': return undefined;
        case 'LocalVar': {
          yield this.step(s);
          for (const d of s.declarators) {
            const slot = { name: d.name, type: d.$type, value: undefined, line: d.loc.line };
            if (d.init) slot.value = yield this.initValue(d.init, d.$type);
            this.frame.scope.vars.set(d.name, slot);
          }
          return undefined;
        }
        case 'ExprStmt':
          yield this.step(s);
          this.lastExpr = null;
          if (this.leaf(s.expr) === NO) yield this.ev(s.expr);
          return undefined;
        case 'If': {
          yield this.step(s.test);
          this.frame.loc = s.test.loc;
          let c = this.leaf(s.test); if (c === NO) c = yield this.ev(s.test);
          if (c) return yield this.execBranch(s.cons);
          if (s.alt) return yield this.execBranch(s.alt);
          return undefined;
        }
        case 'While': {
          const label = s.$label || null;
          for (;;) {
            yield this.step(s.test);
            { let c = this.leaf(s.test); if (c === NO) c = yield this.ev(s.test); if (!c) break; }
            const r = yield this.execBranch(s.body);
            if (r) {
              if (r.k === 'break' && (!r.label || r.label === label)) break;
              if (r.k === 'continue' && (!r.label || r.label === label)) continue;
              return r;
            }
          }
          return undefined;
        }
        case 'DoWhile': {
          const label = s.$label || null;
          for (;;) {
            const r = yield this.execBranch(s.body);
            if (r) {
              if (r.k === 'break' && (!r.label || r.label === label)) break;
              if (!(r.k === 'continue' && (!r.label || r.label === label))) return r;
            }
            yield this.step(s.test);
            { let c = this.leaf(s.test); if (c === NO) c = yield this.ev(s.test); if (!c) break; }
          }
          return undefined;
        }
        case 'For': {
          const label = s.$label || null;
          const f = this.frame;
          const old = f.scope;
          f.scope = new Scope(old);
          try {
            for (const i of s.init) {
              if (i.type === 'LocalVar') yield this.exec(i);
              else { yield this.step(i); yield this.ev(i.expr); }
            }
            for (;;) {
              if (s.test) {
                yield this.step(s.test);
                { let c = this.leaf(s.test); if (c === NO) c = yield this.ev(s.test); if (!c) break; }
              }
              const r = yield this.execBranch(s.body);
              if (r) {
                if (r.k === 'break' && (!r.label || r.label === label)) break;
                if (!(r.k === 'continue' && (!r.label || r.label === label))) return r;
              }
              for (const u of s.update) { yield this.step(u); if (this.leaf(u.expr) === NO) yield this.ev(u.expr); }
            }
          } finally { f.scope = old; }
          return undefined;
        }
        case 'ForEach': return yield this.forEach(s);
        case 'Labeled': {
          s.body.$label = s.label;
          const r = yield this.exec(s.body);
          if (r && r.k === 'break' && r.label === s.label) return undefined;
          return r;
        }
        case 'Switch': {
          yield this.step(s.disc);
          return yield this.switchExec(s, false);
        }
        case 'Return': {
          yield this.step(s);
          const v = s.arg ? yield this.ev(s.arg) : undefined;
          return { k: 'return', v };
        }
        case 'Break': yield this.step(s); return s.label ? { k: 'break', label: s.label } : BREAK;
        case 'Continue': yield this.step(s); return s.label ? { k: 'continue', label: s.label } : CONTINUE;
        case 'Throw': {
          yield this.step(s);
          let v = this.leaf(s.arg); if (v === NO) v = yield this.ev(s.arg);
          if (v === null) this.throw('NullPointerException', 'Cannot throw exception because the value is null');
          v.stack = this.stackTrace();
          v.framesAtThrow = this.snapshotFrames();
          throw new JavaThrow(v, s.loc);
        }
        case 'Try': return yield this.tryExec(s);
        case 'Yield': {
          if (!s.implicit) yield this.step(s);
          return { k: 'yield', v: yield this.ev(s.arg) };
        }
        default:
          throw new Error('Anweisung nicht implementiert: ' + s.type);
      }
    }
    *execBranch(s) {
      if (s.type === 'Block') return yield this.execBlock(s.body, new Scope(this.frame.scope));
      const f = this.frame;
      const old = f.scope;
      f.scope = new Scope(old);
      try { return yield this.exec(s); } finally { f.scope = old; }
    }

    *forEach(s) {
      const label = s.$label || null;
      yield this.step(s.iterable);
      let it = this.leaf(s.iterable); if (it === NO) it = yield this.ev(s.iterable);
      if (it === null) { this.lastExpr = s.iterable; this.throw('NullPointerException', `Cannot iterate because "${srcOf(this.src, s.iterable)}" is null`); }
      const f = this.frame;
      const old = f.scope;
      try {
        let i = 0;
        const isList = it instanceof JList;
        const data = it instanceof JArray ? it.data : isList ? it.data : it.data; // Set liefert Kopie
        const modOwner = isList ? it : (it.view || it);
        const startMod = modOwner.mod || 0;
        for (;;) {
          if (isList) { if (i === it.data.length) break; }
          else if (i >= data.length) break;
          if ((modOwner.mod || 0) !== startMod) { this.lastExpr = s.iterable; this.throw('ConcurrentModificationException', null, { kind: 'cme' }); }
          let v = isList ? it.data[i] : data[i];
          if (it instanceof JArray) this.access.push({ arr: it, i, w: false });
          i++;
          if (s.$varType && T.isPrim(s.$varType) && !T.isPrim(s.$elem)) {
            if (v === null) this.throw('NullPointerException', 'Cannot unbox null value');
          }
          f.scope = new Scope(old);
          f.scope.vars.set(s.name, { name: s.name, type: s.$varType, value: v, line: s.loc.line });
          yield this.step(s.iterable);
          const r = yield this.execBranch(s.body);
          if (r) {
            if (r.k === 'break' && (!r.label || r.label === label)) break;
            if (!(r.k === 'continue' && (!r.label || r.label === label))) return r;
          }
        }
      } finally { f.scope = old; }
      return undefined;
    }

    *switchExec(s, isExpr) {
      let v = yield this.ev(s.disc);
      if (v === null) { this.lastExpr = s.disc; this.throw('NullPointerException', `Cannot invoke switch on "${srcOf(this.src, s.disc)}" because it is null`); }
      let idx = -1, def = -1;
      for (let i = 0; i < s.cases.length && idx < 0; i++) {
        const c = s.cases[i];
        if (!c.tests) { def = i; continue; }
        for (const tn of c.tests) {
          if (s.$kind === 'enum' ? v.name === tn.$enumConst : v === tn.$const) { idx = i; break; }
        }
      }
      if (idx < 0) idx = def;
      if (idx < 0) {
        if (isExpr) this.throw('MatchException', null);
        return undefined;
      }
      const f = this.frame;
      const old = f.scope;
      f.scope = new Scope(old);
      try {
        if (s.arrow) {
          const r = yield this.execBlock(s.cases[idx].body, new Scope(f.scope));
          if (r && r.k === 'break' && !r.label && !isExpr) return undefined;
          return r;
        }
        for (let i = idx; i < s.cases.length; i++) {
          for (const st of s.cases[i].body) {
            const r = yield this.exec(st);
            if (r) {
              if (r.k === 'break' && !r.label && !isExpr) return undefined;
              return r;
            }
          }
        }
      } finally { f.scope = old; }
      return undefined;
    }

    *tryExec(s) {
      yield this.step(s.block.loc ? { loc: { line: s.loc.line, col: s.loc.col, endLine: s.loc.line, endCol: s.loc.col + 3 } } : s);
      const f = this.frame;
      const old = f.scope;
      f.scope = new Scope(old);
      let completion, pending = null;
      try {
        for (const r of s.resources) yield this.exec(r);
        try {
          completion = yield this.execBlock(s.block.body, new Scope(f.scope));
        } catch (e) {
          const catcher = e instanceof JavaThrow ? s.catches.find((c) => c.$types.some((t) => this.instanceOf(e.obj, t))) : null;
          if (catcher) {
            f.scope = new Scope(f.scope);
            f.scope.vars.set(catcher.name, { name: catcher.name, type: catcher.$types[0], value: e.obj, line: catcher.loc.line });
            try { completion = yield this.execBlock(catcher.body.body, new Scope(f.scope)); }
            catch (e2) { pending = e2; }
          } else pending = e;
        }
        // Ressourcen schließen
        for (const r of s.resources) for (const d of r.declarators) { const slot = lookup(f.scope, d.name); if (slot && slot.value instanceof JScanner) slot.value.closed = true; }
        if (s.finalizer && !(pending instanceof ExitSignal)) {
          f.scope = old;
          const fc = yield this.execBlock(s.finalizer.body, new Scope(old));
          if (fc) return fc;
        }
      } finally { f.scope = old; }
      if (pending) throw pending;
      return completion;
    }

    // =============== Ausdrücke ===============
    /**
     * Schneller Weg: einfache Ausdrücke (Literale, Variablen, Rechnungen, Array-Zugriffe,
     * Zuweisungen an lokale Variablen) werden direkt berechnet – ohne Generator.
     * Liefert NO, wenn der Ausdruck dafür zu komplex ist (z. B. Methodenaufruf).
     * Das Ergebnis "zu komplex" ist strukturell und wird am Knoten gemerkt ($nl).
     */
    leaf(n) {
      if (n.$nl) return NO;
      let v;
      switch (n.type) {
        case 'Literal': v = n.value; break;
        case 'Name': v = this.readName(n); break;
        case 'This': v = this.frame.thisObj; break;
        case 'Binary': {
          if (n.$op === 'String') { n.$nl = true; return NO; }
          const a = this.leaf(n.left);
          if (a === NO) { n.$nl = true; return NO; }
          if (n.op === '&&' || n.op === '||') {
            if (n.op === '&&' ? !a : a) { v = n.op === '||'; break; }
            const b = this.leaf(n.right);
            if (b === NO) { n.$nl = true; return NO; }
            v = !!b; break;
          }
          const b = this.leaf(n.right);
          if (b === NO) { n.$nl = true; return NO; }
          v = this.arith(n.op, a, b, n.$op, n);
          break;
        }
        case 'Index': {
          const a = this.leaf(n.array);
          if (a === NO) { n.$nl = true; return NO; }
          const i = this.leaf(n.index);
          if (i === NO) { n.$nl = true; return NO; }
          this.lastExpr = n;
          v = this.arrayGet(a, i, n);
          break;
        }
        case 'Unary': {
          const x = this.leaf(n.arg);
          if (x === NO) { n.$nl = true; return NO; }
          v = unarySync(n, x);
          break;
        }
        case 'FieldAccess': {
          const r = n.$ref;
          if (r.kind === 'field' && (r.static || r.f.isStatic)) { if (n.object.$t && n.object.$t.kind !== 'classref' && !n.isSuper) { n.$nl = true; return NO; } v = this.readField(r.f, null); break; }
          const o = n.isSuper ? this.frame.thisObj : this.leaf(n.object);
          if (o === NO) { n.$nl = true; return NO; }
          this.lastExpr = n;
          if (o === null) { n.$nl = true; return NO; } // Fehlermeldung über den normalen Weg
          v = r.kind === 'length' ? o.data.length : o.fields[n.name];
          break;
        }
        case 'Assign': {
          const t = n.target;
          if (t.type !== 'Name' || t.$ref.kind !== 'local' || n.$op === 'String' || n.value.type === 'ArrayInit') { n.$nl = true; return NO; }
          const rhs = this.leaf(n.value);
          if (rhs === NO) { n.$nl = true; return NO; }
          const slot = this.lookupSlot(t.name);
          if (n.op === '=') v = rhs;
          else {
            const old = slot.value;
            if (old === null || old === undefined) { n.$nl = true; return NO; }
            v = this.compound(n, old, rhs);
          }
          slot.value = v;
          break;
        }
        case 'Update': {
          const t = n.arg;
          if (t.type !== 'Name' || t.$ref.kind !== 'local') { n.$nl = true; return NO; }
          const slot = this.lookupSlot(t.name);
          const old = slot.value;
          if (old === null || old === undefined) { n.$nl = true; return NO; }
          const nv = wrapTo(old + (n.op === '++' ? 1 : -1), n.$op);
          slot.value = nv;
          v = n.prefix ? nv : old;
          break;
        }
        default: n.$nl = true; return NO;
      }
      if (n.$to) v = this.convert(v, n.$t, n.$to, n);
      return v;
    }

    *ev(n) {
      if (!n.$nl) { const q = this.leaf(n); if (q !== NO) return q; }
      let v;
      switch (n.type) {
        case 'Literal': v = n.value; break;
        case 'Name': v = this.readName(n); break;
        case 'This': v = this.frame.thisObj; break;
        case 'FieldAccess': v = yield this.fieldRead(n); break;
        case 'MethodCall': v = yield this.call(n); break;
        case 'New': {
          const args = yield this.evalArgs(n);
          this.lastExpr = n;
          v = yield this.construct(this.world.get(n.$t.name), n.$ctor, args, n);
          break;
        }
        case 'NewArray': v = yield this.newArrayExpr(n); break;
        case 'ArrayInit': v = yield this.arrayInit(n, n.$t); break;
        case 'Index': {
          let a = this.leaf(n.array); if (a === NO) a = yield this.ev(n.array);
          let i = this.leaf(n.index); if (i === NO) i = yield this.ev(n.index);
          this.lastExpr = n;
          v = this.arrayGet(a, i, n);
          break;
        }
        case 'Unary': v = yield this.unary(n); break;
        case 'Update': v = yield this.update(n); break;
        case 'Binary': v = yield this.binary(n); break;
        case 'Assign': v = yield this.assign(n); break;
        case 'Conditional': v = (yield this.ev(n.test)) ? yield this.ev(n.cons) : yield this.ev(n.alt); break;
        case 'Cast': v = yield this.cast(n); break;
        case 'InstanceOf': {
          let x = this.leaf(n.expr); if (x === NO) x = yield this.ev(n.expr);
          v = this.instanceOf(x, n.$test);
          if (n.bind) this.frame.scope.vars.set(n.bind, { name: n.bind, type: n.$test, value: v ? x : null, line: n.loc.line });
          break;
        }
        case 'SwitchExpr': {
          const r = yield this.switchExec(n, true);
          if (r && r.k === 'yield') v = r.v;
          else if (r) throw r.k === 'return' ? new Error('return in switch-Ausdruck') : new Error('Unerwartet: ' + r.k);
          break;
        }
        default: throw new Error('Ausdruck nicht implementiert: ' + n.type);
      }
      if (n.$to) v = this.convert(v, n.$t, n.$to, n);
      return v;
    }

    convert(v, from, to, node) {
      if (to.kind === 'prim') {
        if (from.kind !== 'prim') {
          if (v === null || v === undefined) {
            this.lastExpr = node;
            this.throw('NullPointerException', `Cannot invoke "java.lang.${from.name}.${T.UNBOX[from.name] || to.name}Value()" because "${srcOf(this.src, node)}" is null`, { kind: 'unboxing' });
          }
          const u = T.unboxed(from);
          return u ? R.convertPrim(v, u.name, to.name) : v;
        }
        return R.convertPrim(v, from.name, to.name);
      }
      return v;
    }

    lookupSlot(name) {
      for (let s = this.frame.scope; s; s = s.parent) { const v = s.vars.get(name); if (v) return v; }
      return null;
    }
    readName(n) {
      const r = n.$ref;
      if (r.kind === 'local') return this.lookupSlot(n.name).value;
      if (r.kind === 'field') return this.readField(r.f, r.outer ? this.sketchObj : this.frame.thisObj);
      throw new Error('Name ohne Wert: ' + n.name);
    }
    readField(f, obj) {
      if (f.isStatic) {
        if (f.builtin) return f.value;
        return this.staticStore(f.cls)[f.name];
      }
      return obj.fields[f.name];
    }
    *fieldRead(n) {
      const r = n.$ref;
      if (r.kind === 'field' && (r.static || r.f.isStatic)) {
        if (n.object.$t && n.object.$t.kind !== 'classref' && !n.isSuper) yield this.ev(n.object); // Ausdruck trotzdem auswerten
        return this.readField(r.f, null);
      }
      const o = n.isSuper ? this.frame.thisObj : yield this.ev(n.object);
      this.lastExpr = n;
      if (r.kind === 'length') {
        if (o === null) this.throw('NullPointerException', `Cannot read the array length because "${srcOf(this.src, n.object)}" is null`, { kind: 'npe', name: srcOf(this.src, n.object) });
        return o.data.length;
      }
      if (o === null) this.throw('NullPointerException', `Cannot read field "${n.name}" because "${srcOf(this.src, n.object)}" is null`, { kind: 'npe', name: srcOf(this.src, n.object) });
      return o.fields[n.name];
    }

    arrayGet(a, i, n) {
      if (a === null) this.throw('NullPointerException', `Cannot load from ${a === null && n.array.$t ? T.toString(n.array.$t.elem || n.array.$t) : ''} array because "${srcOf(this.src, n.array)}" is null`, { kind: 'npe', name: srcOf(this.src, n.array) });
      if (i < 0 || i >= a.data.length) this.throw('ArrayIndexOutOfBoundsException', `Index ${i} out of bounds for length ${a.data.length}`, { kind: 'aioobe', index: i, length: a.data.length, name: srcOf(this.src, n.array), indexExpr: srcOf(this.src, n.index) });
      this.access.push({ arr: a, i, w: false });
      return a.data[i];
    }
    arraySet(a, i, v, n) {
      if (a === null) this.throw('NullPointerException', `Cannot store to array because "${srcOf(this.src, n.array)}" is null`, { kind: 'npe', name: srcOf(this.src, n.array) });
      if (i < 0 || i >= a.data.length) this.throw('ArrayIndexOutOfBoundsException', `Index ${i} out of bounds for length ${a.data.length}`, { kind: 'aioobe', index: i, length: a.data.length, name: srcOf(this.src, n.array), indexExpr: srcOf(this.src, n.index) });
      if (v !== null && a.elemType.kind === 'class' && !this.instanceOf(v, a.elemType)) this.throw('ArrayStoreException', typeName(v));
      a.data[i] = v;
      this.access.push({ arr: a, i, w: true });
    }

    *newArrayExpr(n) {
      if (n.init) return yield this.arrayInit(n.init, n.$t);
      const sizes = [];
      for (const d of n.dimExprs) sizes.push(yield this.ev(d));
      this.lastExpr = n;
      for (const s of sizes) if (s < 0) this.throw('NegativeArraySizeException', String(s), { kind: 'negsize' });
      const build = (t, k) => {
        const len = sizes[k];
        const elem = t.elem;
        const data = new Array(len);
        for (let i = 0; i < len; i++) data[i] = k + 1 < sizes.length ? build(elem, k + 1) : T.defaultValue(elem);
        return new JArray(elem, data);
      };
      return build(n.$t, 0);
    }
    *arrayInit(n, t) {
      const data = [];
      for (const e of n.elements) data.push(e.type === 'ArrayInit' ? yield this.arrayInit(e, t.elem) : yield this.ev(e));
      return new JArray(t.elem, data);
    }

    *call(n) {
      const m = n.$m;
      if (n.$call === 'arrayClone') {
        let a = this.leaf(n.object); if (a === NO) a = yield this.ev(n.object);
        if (a === null) this.throw('NullPointerException', null);
        return new JArray(a.elemType, a.data.slice());
      }
      // Empfänger
      let self;
      if (m.isStatic) {
        if (n.object && n.object.$t && n.object.$t.kind !== 'classref') yield this.ev(n.object);
        self = undefined;
      } else if (!n.object || n.isSuper) self = n.$outerThis ? this.sketchObj : this.frame.thisObj;
      else self = yield this.ev(n.object);
      const args = yield this.evalArgs(n);
      this.lastExpr = n;
      if (m.isStatic) return yield this.invoke(m, undefined, args, n);
      if (self === null || self === undefined) {
        const owner = m.cls.builtin ? (m.cls.pkg === 'java.lang' ? m.cls.name : m.cls.name) : m.cls.name;
        this.throw('NullPointerException', `Cannot invoke "${owner}.${m.name}()" because "${srcOf(this.src, n.object)}" is null`, { kind: 'npe', name: srcOf(this.src, n.object), methode: m.name });
      }
      let target = m;
      if (n.$call !== 'super' && self instanceof JObject && !self.cls.builtin) target = this.world.findOverride(self.cls, m);
      if (target.isAbstract && !target.fn) this.throw('AbstractMethodError', m.name);
      return yield this.invoke(target, self, args, n);
    }

    // ---------- Operatoren ----------
    *unary(n) {
      let v = this.leaf(n.arg); if (v === NO) v = yield this.ev(n.arg);
      switch (n.op) {
        case '!': return !v;
        case '+': return v;
        case '-': return n.$op === 'int' ? (-v) | 0 : n.$op === 'long' ? R.wrapLong(-v) : -v;
        case '~': return n.$op === 'long' ? Number(~BigInt(v)) : ~v;
      }
    }
    *update(n) {
      const ref = yield this.ref(n.arg);
      const old = ref.get();
      if (old === null || old === undefined) this.throw('NullPointerException', null);
      const d = n.op === '++' ? 1 : -1;
      const nv = wrapTo(old + d, n.$op);
      ref.set(nv);
      return n.prefix ? nv : old;
    }
    *binary(n) {
      const op = n.op;
      if (op === '&&') return (yield this.ev(n.left)) ? !!(yield this.ev(n.right)) : false;
      if (op === '||') return (yield this.ev(n.left)) ? true : !!(yield this.ev(n.right));
      let a = this.leaf(n.left); if (a === NO) a = yield this.ev(n.left);
      let b = this.leaf(n.right); if (b === NO) b = yield this.ev(n.right);
      if (n.$op === 'String') {
        const sa = typeof a === 'string' ? a : yield this.str(a, n.left.$t);
        const sb = typeof b === 'string' ? b : yield this.str(b, n.right.$t);
        const r = sa + sb;
        if (r.length > 5e6) this.throw('OutOfMemoryError', 'Java heap space');
        return r;
      }
      return this.arith(op, a, b, n.$op, n);
    }
    arith(op, a, b, t, n) {
      switch (op) {
        case '+': return wrapTo(a + b, t);
        case '-': return wrapTo(a - b, t);
        case '*': return t === 'int' ? Math.imul(a, b) : t === 'long' ? mulLong(a, b) : wrapTo(a * b, t);
        case '/':
          if ((t === 'int' || t === 'long') && b === 0) { this.lastExpr = n; this.throw('ArithmeticException', '/ by zero', { kind: 'div0', ausdruck: n ? srcOf(this.src, n) : '' }); }
          return t === 'int' ? (a / b) | 0 : t === 'long' ? R.wrapLong(Math.trunc(a / b)) : wrapTo(a / b, t);
        case '%':
          if ((t === 'int' || t === 'long') && b === 0) { this.lastExpr = n; this.throw('ArithmeticException', '/ by zero', { kind: 'div0', ausdruck: n ? srcOf(this.src, n) : '' }); }
          return t === 'float' ? Math.fround(a % b) : a % b;
        case '<': return a < b;
        case '>': return a > b;
        case '<=': return a <= b;
        case '>=': return a >= b;
        case '==': return a === b || (t !== 'ref' && a == b && typeof a === typeof b);
        case '!=': return !(a === b || (t !== 'ref' && a == b && typeof a === typeof b));
        case '&': return t === 'boolean' ? (a && b) : t === 'long' ? Number(BigInt(a) & BigInt(b)) : a & b;
        case '|': return t === 'boolean' ? (a || b) : t === 'long' ? Number(BigInt(a) | BigInt(b)) : a | b;
        case '^': return t === 'boolean' ? a !== b : t === 'long' ? Number(BigInt(a) ^ BigInt(b)) : a ^ b;
        case '<<': return t === 'long' ? Number(BigInt.asIntN(64, BigInt(a) << BigInt(b & 63))) : a << b;
        case '>>': return t === 'long' ? Number(BigInt(a) >> BigInt(b & 63)) : a >> b;
        case '>>>': return t === 'long' ? Number(BigInt.asIntN(64, BigInt.asUintN(64, BigInt(a)) >> BigInt(b & 63))) : (a >>> b) | 0;
      }
      throw new Error('Operator ' + op);
    }

    /** Liefert eine Referenz auf eine Variable/Feld/Array-Zelle (get/set). */
    *ref(t) {
      switch (t.type) {
        case 'Name': {
          const r = t.$ref;
          if (r.kind === 'local') {
            const slot = this.lookupSlot(t.name);
            return { get: () => slot.value, set: (v) => { slot.value = v; } };
          }
          const f = r.f;
          if (f.isStatic) { const st = this.staticStore(f.cls); return { get: () => st[f.name], set: (v) => { st[f.name] = v; } }; }
          const o = r.outer ? this.sketchObj : this.frame.thisObj;
          return { get: () => o.fields[f.name], set: (v) => { o.fields[f.name] = v; } };
        }
        case 'FieldAccess': {
          const f = t.$ref.f;
          if (f.isStatic) {
            if (t.object.$t && t.object.$t.kind !== 'classref') yield this.ev(t.object);
            const st = this.staticStore(f.cls);
            return { get: () => st[f.name], set: (v) => { st[f.name] = v; } };
          }
          const o = t.isSuper ? this.frame.thisObj : yield this.ev(t.object);
          if (o === null) { this.lastExpr = t; this.throw('NullPointerException', `Cannot assign field "${t.name}" because "${srcOf(this.src, t.object)}" is null`, { kind: 'npe', name: srcOf(this.src, t.object) }); }
          return { get: () => o.fields[f.name], set: (v) => { o.fields[f.name] = v; } };
        }
        case 'Index': {
          let a = this.leaf(t.array); if (a === NO) a = yield this.ev(t.array);
          let i = this.leaf(t.index); if (i === NO) i = yield this.ev(t.index);
          this.lastExpr = t;
          return { get: () => this.arrayGet(a, i, t), set: (v) => this.arraySet(a, i, v, t) };
        }
      }
      throw new Error('Kein Ziel: ' + t.type);
    }

    *assign(n) {
      const t = n.target;
      if (n.op === '=') {
        // Schnellweg für lokale Variablen
        if (t.type === 'Name' && t.$ref.kind === 'local') {
          let v = this.leaf(n.value); if (v === NO) v = yield this.ev(n.value);
          let slot = this.lookupSlot(t.name);
          slot.value = v;
          return v;
        }
        if (t.type === 'Index') {
          let a = this.leaf(t.array); if (a === NO) a = yield this.ev(t.array);
          let i = this.leaf(t.index); if (i === NO) i = yield this.ev(t.index);
          let v = this.leaf(n.value); if (v === NO) v = yield this.ev(n.value);
          this.lastExpr = t;
          this.arraySet(a, i, v, t);
          return v;
        }
        const ref = yield this.ref(t);
        let v = this.leaf(n.value); if (v === NO) v = yield this.ev(n.value);
        ref.set(v);
        return v;
      }
      const ref = yield this.ref(t);
      const old = ref.get();
      let rhs = this.leaf(n.value); if (rhs === NO) rhs = yield this.ev(n.value);
      let nv;
      if (n.$op === 'String') {
        nv = (old === null ? 'null' : yield this.str(old, t.$t)) + (yield this.str(rhs, n.value.$t));
      } else {
        if (old === null || old === undefined) this.throw('NullPointerException', null);
        nv = this.compound(n, old, rhs);
      }
      ref.set(nv);
      return nv;
    }

    /** Rechnung für +=, -= … inklusive impliziter Rückumwandlung in den Zieltyp. */
    compound(n, old, rhs) {
      const tp = n.$targetPrim;
      const a = n.$op === tp ? old : R.convertPrim(old, tp, n.$op === 'boolean' ? 'boolean' : n.$op);
      const vType = T.unboxed(n.value.$t);
      const b = vType && vType.name !== n.$op && n.$op !== 'boolean' && !['<<', '>>', '>>>'].includes(n.op.slice(0, -1)) ? R.convertPrim(rhs, vType.name, n.$op) : rhs;
      const r = this.arith(n.op.slice(0, -1), a, b, n.$op, n);
      return n.$op === 'boolean' ? r : R.convertPrim(r, n.$op, tp);
    }

    *cast(n) {
      let v = this.leaf(n.expr); if (v === NO) v = yield this.ev(n.expr);
      const to = n.$t;
      const from = n.expr.$t;
      switch (n.$cast) {
        case 'prim': return R.convertPrim(v, from.name, to.name);
        case 'unbox': {
          if (v === null) { this.lastExpr = n; this.throw('NullPointerException', null); }
          const u = T.unboxed(from);
          if (!u) { // Object -> int
            if (typeof v !== 'number' && typeof v !== 'boolean') this.throw('ClassCastException', `class ${typeName(v)} cannot be cast to class java.lang.${T.BOX[to.name]}`);
            return v;
          }
          return R.convertPrim(v, u.name, to.name);
        }
        case 'box': return v;
        default:
          if (v !== null && !this.instanceOf(v, to)) {
            this.lastExpr = n;
            this.throw('ClassCastException', `class ${typeName(v)} cannot be cast to class ${T.toString(to)}`, { kind: 'cce', von: typeName(v), nach: T.toString(to) });
          }
          return v;
      }
    }

    instanceOf(v, t) {
      if (v === null || v === undefined) return false;
      if (t.kind === 'array') {
        if (!(v instanceof JArray)) return false;
        return this.world.assignable(T.array(v.elemType), t, true);
      }
      if (t.kind !== 'class') return true;
      if (t.name === 'Object') return true;
      const ci = this.world.get(t.name);
      if (!ci) return false;
      if (v instanceof JObject) return this.world.isSubclass(v.cls, ci);
      if (ci.builtin && ci.spec.instanceOf) return !!ci.spec.instanceOf(v);
      return false;
    }

    // =============== Zustand für die Anzeige ===============
    /** Alle sichtbaren Variablen eines Frames (innerste zuletzt). */
    frameVars(f) {
      const scopes = [];
      for (let s = f.scope; s; s = s.parent) scopes.unshift(s);
      const res = [];
      for (const s of scopes) for (const v of s.vars.values()) res.push(v);
      return res;
    }
  }

  // ---------- Hilfen ----------
  function wrapTo(v, t) {
    switch (t) {
      case 'int': return v | 0;
      case 'long': return R.wrapLong(v);
      case 'char': return v & 0xFFFF;
      case 'short': return (v << 16) >> 16;
      case 'byte': return (v << 24) >> 24;
      case 'float': return Math.fround(v);
      default: return v;
    }
  }
  function unarySync(n, v) {
    switch (n.op) {
      case '!': return !v;
      case '+': return v;
      case '-': return n.$op === 'int' ? (-v) | 0 : n.$op === 'long' ? R.wrapLong(-v) : -v;
      case '~': return n.$op === 'long' ? Number(~BigInt(v)) : ~v;
    }
  }
  function argText(v, t) {
    if (v === null || v === undefined) return 'null';
    if (typeof v === 'string') return '"' + (v.length > 12 ? v.slice(0, 12) + '…' : v) + '"';
    if (typeof v !== 'object') { const s = R.formatPrim(v, t); return t && T.unboxed(t) && T.unboxed(t).name === 'char' ? "'" + s + "'" : s; }
    if (v instanceof JArray && t && t.kind === 'array' && !v.data.length) return '…';
    if (v instanceof JEnum) return v.name;
    return '#' + v.id;
  }
  function mulLong(a, b) {
    const r = a * b;
    if (Number.isSafeInteger(r)) return r;
    return Number(BigInt.asIntN(64, BigInt(a) * BigInt(b)));
  }
  function lookup(scope, name) { for (let s = scope; s; s = s.parent) { const v = s.vars.get(name); if (v) return v; } return null; }
  function typeName(v) {
    if (v === null) return 'null';
    if (typeof v === 'string') return 'java.lang.String';
    if (typeof v === 'number') return Number.isInteger(v) ? 'java.lang.Integer' : 'java.lang.Double';
    if (typeof v === 'boolean') return 'java.lang.Boolean';
    if (v instanceof JObject) return v.cls.builtin ? v.cls.pkg + '.' + v.cls.name : v.cls.name;
    if (v instanceof JList) return 'java.util.ArrayList';
    if (v instanceof JMap) return 'java.util.HashMap';
    if (v instanceof JArray) return R.arrayTypeCode(T.array(v.elemType));
    return 'java.lang.Object';
  }
  function o_isThrowable(it, v) { return it.world.isSubclass(v.cls, it.world.get('Throwable')); }
  function srcOf(src, node) {
    if (!node || !node.loc || !src) return '';
    const lines = src.split('\n');
    const { line, col, endLine, endCol } = node.loc;
    if (line === endLine) return lines[line - 1].slice(col, endCol);
    return lines[line - 1].slice(col).trim() + ' …';
  }

  Interpreter.prototype.frameIds = 0;
  JL.Interpreter = Interpreter;
  JL.Interpreter.typeName = typeName;
  JL.Interpreter.Driver = Driver;
})(typeof window !== 'undefined' ? (window.JL = window.JL || {}) : (globalThis.JL = globalThis.JL || {}));
