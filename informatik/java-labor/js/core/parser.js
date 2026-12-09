/* ============================================================
 * Java-Labor – Parser (Tokens -> AST)
 * ------------------------------------------------------------
 * Rekursiver Abstieg. Bei einem Syntaxfehler wird abgebrochen und
 * genau EIN Fehler gemeldet – Folgefehler verwirren Anfänger nur.
 *
 * Wichtige Knotentypen (jeder Knoten hat .type und .loc):
 *  Program        {imports, classes, implicit}
 *  ClassDecl      {kind:'class'|'interface'|'enum', name, typeParams, superclass, interfaces, members, modifiers, enumConstants}
 *  FieldDecl      {modifiers, varType, declarators:[{name, dims, init, loc}]}
 *  MethodDecl     {modifiers, typeParams, returnType, name, params, body, isConstructor, annotations}
 *  Initializer    {isStatic, body}
 *  Type           {name, args, dims}           (args = [] bedeutet Diamond <>)
 *  Anweisungen:   Block, LocalVar, If, While, DoWhile, For, ForEach, Switch, Return, Break,
 *                 Continue, Throw, Try, ExprStmt, Empty, Labeled, Yield
 *  Ausdrücke:     Literal, Name, FieldAccess, MethodCall, New, NewArray, ArrayInit, Index, Unary,
 *                 Update, Binary, Assign, Conditional, Cast, InstanceOf, This, ThisCall, SuperCall, SwitchExpr
 * ============================================================ */
(function (JL) {
  'use strict';

  class ParseError extends Error {
    constructor(diag) { super(diag.code); this.diag = diag; }
  }

  const PRIM_KW = new Set(['boolean', 'byte', 'short', 'char', 'int', 'long', 'float', 'double']);
  const MODIFIERS = new Set(['public', 'private', 'protected', 'static', 'final', 'abstract', 'synchronized', 'native', 'transient', 'volatile', 'strictfp', 'default']);
  const ASSIGN_OPS = new Set(['=', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '<<=', '>>=', '>>>=']);
  const BIN_PREC = {
    '||': 1, '&&': 2, '|': 3, '^': 4, '&': 5, '==': 6, '!=': 6,
    '<': 7, '>': 7, '<=': 7, '>=': 7, 'instanceof': 7,
    '<<': 8, '>>': 8, '>>>': 8, '+': 9, '-': 9, '*': 10, '/': 10, '%': 10,
  };
  // Häufige großgeschriebene Schlüsselwörter (If, For, Int …)
  const CASE_KW = new Set(['if', 'else', 'for', 'while', 'do', 'return', 'switch', 'case', 'break', 'continue',
    'int', 'double', 'boolean', 'char', 'long', 'float', 'void', 'public', 'private', 'protected', 'static', 'class',
    'new', 'true', 'false', 'null', 'import', 'final', 'this', 'try', 'catch', 'throw', 'extends', 'implements']);

  class Parser {
    constructor(tokens, src, opts = {}) {
      this.processing = !!opts.processing;
      this.toks = tokens;
      this.src = src;
      this.p = 0;
      this.noLambda = false;
    }

    // ---------- Hilfsfunktionen ----------
    peek(k = 0) { return this.toks[Math.min(this.p + k, this.toks.length - 1)]; }
    get prev() { return this.toks[Math.max(0, this.p - 1)]; }
    next() { const t = this.toks[this.p]; if (t.type !== 'eof') this.p++; return t; }
    is(v, k = 0) { const t = this.peek(k); return (t.type === 'op' || t.type === 'keyword') && t.value === v; }
    isIdent(k = 0) { return this.peek(k).type === 'ident'; }
    isIdentVal(v, k = 0) { const t = this.peek(k); return t.type === 'ident' && t.value === v; }
    accept(v) { if (this.is(v)) return this.next(); return null; }

    loc(start) {
      const e = this.prev;
      return { line: start.line, col: start.col, endLine: e.endLine, endCol: e.endCol };
    }
    mk(type, start, props) { const n = Object.assign({ type }, props); n.loc = this.loc(start); return n; }

    describe(t) {
      if (t.type === 'eof') return 'das Dateiende';
      if (t.type === 'string') return 'einen Text ' + t.raw;
      return '„' + t.raw + '“';
    }

    error(code, params, t, atEndOfPrev) {
      t = t || this.peek();
      let d;
      if (atEndOfPrev) {
        const pv = this.prev;
        d = { code, params: params || {}, line: pv.endLine, col: pv.endCol, endLine: pv.endLine, endCol: pv.endCol + 1, severity: 'error' };
      } else {
        d = { code, params: params || {}, line: t.line, col: t.col, endLine: t.endLine, endCol: Math.max(t.endCol, t.col + 1), severity: 'error' };
      }
      throw new ParseError(d);
    }

    expect(v, ctx) {
      if (this.is(v)) return this.next();
      const t = this.peek();
      if (t.type === 'ident' && CASE_KW.has(t.value.toLowerCase()) && t.value !== t.value.toLowerCase()) {
        this.error('schluesselwort-gross', { wort: t.value, richtig: t.value.toLowerCase() }, t);
      }
      if (v === ';') this.error('semikolon-fehlt', { gefunden: this.describe(t) }, t, t.line !== this.prev.endLine || t.type === 'eof');
      if (v === ';' || v === ')' || v === ']') {
        // "=<" oder "=>" statt "<=" bzw. ">="
        if (t.type === 'op' && (t.value === '<' || t.value === '>') && this.prev.value === '=' && this.prev.end === t.pos) {
          this.error('operator-vertauscht', { falsch: '=' + t.value, richtig: t.value + '=' }, this.prev);
        }
      }
      this.error('erwartet', { erwartet: v, gefunden: this.describe(t), kontext: ctx || '' }, t);
    }
    expectIdent(ctx) {
      const t = this.peek();
      if (t.type === 'ident') return this.next();
      if (t.type === 'keyword') this.error('schluesselwort-als-name', { wort: t.value, kontext: ctx || '' }, t);
      this.error('name-erwartet', { gefunden: this.describe(t), kontext: ctx || '' }, t);
    }

    // ---------- Programm ----------
    parseProgram() {
      const start = this.peek();
      const imports = [];
      const classes = [];
      const topMembers = [];
      const staticStmts = [];
      if (this.is('package')) { this.next(); this.qualifiedName(); this.expect(';'); }
      while (this.is('import')) {
        const s = this.next();
        const isStatic = !!this.accept('static');
        let name = this.expectIdent('import').value;
        let star = false;
        while (this.accept('.')) {
          if (this.accept('*')) { star = true; break; }
          name += '.' + this.expectIdent('import').value;
        }
        this.expect(';');
        imports.push(this.mk('Import', s, { name, star, isStatic }));
      }
      while (this.peek().type !== 'eof') {
        if (this.accept(';')) continue;
        const t = this.peek();
        if (t.type === 'ident' && CASE_KW.has(t.value.toLowerCase()) && t.value !== t.value.toLowerCase()) {
          this.error('schluesselwort-gross', { wort: t.value, richtig: t.value.toLowerCase() }, t);
        }
        if (this.is('import')) this.error('import-position', {}, t);
        const mods = this.parseModifiers();
        if (this.is('class') || this.is('interface') || this.is('enum') || (this.isIdentVal('record') && this.isIdent(1))) {
          classes.push(this.parseClass(mods, classes));
        } else {
          // "Kompakte Quelldatei" (Java 25): Methoden und Felder ohne Klasse
          // Processing "statischer Modus": Anweisungen direkt im Sketch
          if (this.processing && !mods.list.length && this.looksLikeTopStatement()) staticStmts.push(this.parseStatement());
          else topMembers.push(this.parseMember(null, mods, classes, false));
        }
      }
      if (staticStmts.length) {
        const meth = topMembers.find((m) => m.type === 'MethodDecl');
        if (meth) {
          const st = staticStmts[0];
          throw new ParseError({ code: 'processing-gemischt', params: { methode: meth.name }, line: st.loc.line, col: st.loc.col, endLine: st.loc.line, endCol: st.loc.endLine === st.loc.line ? st.loc.endCol : st.loc.col + 1, severity: 'error' });
        }
        // Alles in ein verstecktes setup() packen (wie Processing)
        const first = staticStmts[0].loc, last = staticStmts[staticStmts.length - 1].loc;
        const loc = { line: first.line, col: first.col, endLine: last.endLine, endCol: last.endCol };
        topMembers.push({ type: 'MethodDecl', modifiers: { list: [], annotations: [], has: () => false }, typeParams: [], returnType: { type: 'Type', name: 'void', args: null, dims: 0, loc },
          name: 'setup', nameLoc: loc, params: [], body: { type: 'Block', body: staticStmts, loc }, isConstructor: false, throwsList: [], synthetic: true, loc });
      }
      let implicit = false;
      if (topMembers.length || this.processing) {
        implicit = true;
        const sk = this.processing;
        classes.unshift({ type: 'ClassDecl', kind: 'class', name: sk ? 'Sketch' : 'Main', implicit: true, sketch: sk, typeParams: [],
          superclass: sk ? { type: 'Type', name: 'PApplet', args: null, dims: 0, loc: { line: 1, col: 0, endLine: 1, endCol: 1 } } : null, interfaces: [],
          members: topMembers, modifiers: { list: [], annotations: [] }, loc: { line: start.line, col: start.col, endLine: start.line, endCol: start.col + 1 } });
      }
      return { type: 'Program', imports, classes, implicit };
    }

    /** Processing: Beginnt hier eine Anweisung (statt einer Deklaration)? */
    looksLikeTopStatement() {
      const t = this.peek();
      if (t.type === 'keyword') return ['if', 'for', 'while', 'do', 'switch', 'return', 'try', 'throw', 'break', 'continue', 'this', 'super', 'new'].includes(t.value);
      if (t.type === 'op') return t.value === '{' || t.value === '++' || t.value === '--' || t.value === '(';
      if (t.type !== 'ident') return true;
      const n = this.peek(1);
      if (n.type === 'ident') return false;                                  // Typ Name -> Deklaration
      if (n.type === 'op' && n.value === '[' && this.is(']', 2)) return false; // Typ[] Name
      if (n.type === 'op' && n.value === '<') return false;                 // ArrayList<…> Name
      if (n.type === 'op' && n.value === '(' && this.is(')', 2) && this.is('{', 3)) return false; // Methode ohne void -> Fehler dort
      return true;
    }

    qualifiedName() {
      let n = this.expectIdent().value;
      while (this.is('.') && this.isIdent(1)) { this.next(); n += '.' + this.next().value; }
      return n;
    }

    parseModifiers() {
      const list = [];
      const annotations = [];
      for (;;) {
        const t = this.peek();
        if (t.type === 'op' && t.value === '@' && !this.is('interface', 1)) {
          this.next();
          const name = this.qualifiedName();
          if (this.is('(')) this.skipParens();
          annotations.push({ name, line: t.line });
          continue;
        }
        if (t.type === 'keyword' && MODIFIERS.has(t.value)) {
          // "default" nur als Modifizierer, wenn kein ":" oder "->" folgt
          if (t.value === 'default' && (this.is(':', 1) || this.is('->', 1))) break;
          if (list.includes(t.value)) this.error('modifizierer-doppelt', { wort: t.value }, t);
          list.push(t.value); this.next(); continue;
        }
        if (t.type === 'ident' && (t.value === 'sealed' || t.value === 'non') && false) continue;
        break;
      }
      return { list, annotations, has(m) { return list.includes(m); } };
    }
    skipParens() {
      let depth = 0;
      do {
        const t = this.next();
        if (t.value === '(') depth++;
        else if (t.value === ')') depth--;
        if (t.type === 'eof') return;
      } while (depth > 0);
    }

    parseTypeParamsOpt() {
      const res = [];
      if (!this.is('<')) return res;
      this.next();
      do {
        const n = this.expectIdent('Typparameter');
        let bound = null;
        if (this.accept('extends')) { bound = this.parseType(); while (this.accept('&')) this.parseType(); }
        res.push({ name: n.value, bound });
      } while (this.accept(','));
      this.closeAngle();
      return res;
    }

    parseClass(mods, classes) {
      const start = this.peek();
      const kwTok = this.next();
      const kind = kwTok.value;
      if (kind === 'record') this.error('nicht-unterstuetzt', { was: 'Records (record)' }, kwTok);
      const nameTok = this.expectIdent('Klassenname');
      const typeParams = this.parseTypeParamsOpt();
      let superclass = null;
      const interfaces = [];
      if (this.accept('extends')) {
        if (kind === 'interface') { do interfaces.push(this.parseType()); while (this.accept(',')); }
        else superclass = this.parseType();
      }
      if (this.accept('implements')) { do interfaces.push(this.parseType()); while (this.accept(',')); }
      if (this.isIdentVal('permits')) { this.next(); do this.parseType(); while (this.accept(',')); }
      if (!this.is('{')) this.expect('{', 'Klassenrumpf');
      this.next();
      const decl = { type: 'ClassDecl', kind, name: nameTok.value, nameLoc: tokLoc(nameTok), typeParams, superclass, interfaces, members: [], modifiers: mods, enumConstants: [] };
      if (kind === 'enum') {
        while (this.isIdent()) {
          const ct = this.next();
          let args = [];
          if (this.is('(')) args = this.parseArgs();
          if (this.is('{')) this.error('nicht-unterstuetzt', { was: 'Enum-Konstanten mit eigenem Rumpf' });
          decl.enumConstants.push({ name: ct.value, args, loc: this.loc(ct) });
          if (!this.accept(',')) break;
        }
        if (!this.accept(';')) {
          if (!this.is('}')) this.expect(';');
        }
      }
      while (!this.is('}')) {
        if (this.peek().type === 'eof') this.expect('}');
        if (this.accept(';')) continue;
        decl.members.push(this.parseMember(nameTok.value, null, classes, kind === 'interface'));
      }
      this.next();
      decl.loc = this.loc(start);
      return decl;
    }

    parseMember(className, mods, classes, inInterface) {
      const start = this.peek();
      if (!mods) mods = this.parseModifiers();
      if (this.is('{')) {
        const body = this.parseBlock();
        return { type: 'Initializer', isStatic: mods.has('static'), body, loc: this.loc(start) };
      }
      if (this.is('class') || this.is('interface') || this.is('enum')) {
        const c = this.parseClass(mods, classes);
        c.nested = true;
        c.outer = className;
        classes.push(c);
        return { type: 'NestedClass', name: c.name, loc: c.loc };
      }
      const t = this.peek();
      if (t.type === 'keyword' && ['if', 'for', 'while', 'do', 'return', 'switch', 'try', 'throw', 'break', 'continue'].includes(t.value)) {
        this.error(className === null ? 'anweisung-ausserhalb-methode-kompakt' : 'anweisung-ausserhalb-methode', { wort: t.value }, t);
      }
      if (t.type === 'ident' && CASE_KW.has(t.value.toLowerCase()) && t.value !== t.value.toLowerCase()) {
        this.error('schluesselwort-gross', { wort: t.value, richtig: t.value.toLowerCase() }, t);
      }
      const typeParams = this.parseTypeParamsOpt();
      // Konstruktor oder Methode ohne Rückgabetyp?
      if (this.isIdent() && this.is('(', 1)) {
        const nameTok = this.next();
        if (nameTok.value !== className) {
          this.error(className === null ? 'konstruktor-ohne-klasse' : 'rueckgabetyp-fehlt', { name: nameTok.value, klasse: className }, nameTok);
        }
        return this.finishMethod(start, mods, typeParams, null, nameTok, true, inInterface);
      }
      let retType;
      if (this.is('void')) { const v = this.next(); retType = { type: 'Type', name: 'void', args: null, dims: 0, loc: tokLoc(v) }; }
      else {
        if (!(this.isIdent() || (this.peek().type === 'keyword' && PRIM_KW.has(this.peek().value)))) {
          this.error('member-erwartet', { gefunden: this.describe(this.peek()) });
        }
        retType = this.parseType();
      }
      if (!this.isIdent()) {
        const n = this.peek();
        if (n.type === 'op' && (n.value === '(' || n.value === '=' || n.value === '.' || n.value === '++' || n.value === '--' || n.value === '+=' || n.value === '-=')) {
          this.error(className === null ? 'anweisung-ausserhalb-methode-kompakt' : 'anweisung-ausserhalb-methode', { wort: retType.name }, start);
        }
        this.expectIdent('Name der Methode bzw. Variablen');
      }
      const nameTok = this.next();
      if (this.is('(')) {
        if (retType.name === 'void' && false) return null;
        return this.finishMethod(start, mods, typeParams, retType, nameTok, false, inInterface);
      }
      if (retType.name === 'void') this.error('void-variable', { name: nameTok.value }, retType);
      // Feld(er)
      const declarators = [this.parseDeclaratorRest(nameTok)];
      while (this.accept(',')) declarators.push(this.parseDeclaratorRest(this.expectIdent('Variablenname')));
      this.expect(';');
      return { type: 'FieldDecl', modifiers: mods, varType: retType, declarators, loc: this.loc(start) };
    }

    finishMethod(start, mods, typeParams, retType, nameTok, isCtor, inInterface) {
      const params = this.parseParams();
      while (this.is('[') && this.is(']', 1)) { this.next(); this.next(); if (retType) retType.dims++; }
      const throwsList = [];
      if (this.accept('throws')) { do throwsList.push(this.parseType()); while (this.accept(',')); }
      let body = null;
      if (this.is('{')) body = this.parseBlock();
      else if (!this.is(';')) {
        if (this.peek().line !== this.prev.endLine) this.error('methodenrumpf-fehlt', { name: nameTok.value }, this.prev, true);
        this.expect('{');
      } else this.next();
      return {
        type: 'MethodDecl', modifiers: mods, typeParams, returnType: retType, name: nameTok.value, nameLoc: tokLoc(nameTok),
        params, body, isConstructor: isCtor, throwsList, inInterface, loc: this.loc(start),
      };
    }

    parseParams() {
      this.expect('(');
      const params = [];
      if (!this.is(')')) {
        do {
          const s = this.peek();
          const mods = this.parseModifiers();
          if (this.is(')')) break;
          if (!(this.isIdent() || (this.peek().type === 'keyword' && PRIM_KW.has(this.peek().value)))) {
            this.error('parameter-typ-fehlt', { gefunden: this.describe(this.peek()) });
          }
          const type = this.parseType();
          let varargs = false;
          if (this.accept('...')) varargs = true;
          if (!this.isIdent() && (this.is(',') || this.is(')'))) this.error('parameter-name-fehlt', { typ: type.name }, this.peek());
          const n = this.expectIdent('Parametername');
          while (this.is('[') && this.is(']', 1)) { this.next(); this.next(); type.dims++; }
          params.push({ type, name: n.value, varargs, final: mods.has('final'), loc: this.loc(s) });
        } while (this.accept(','));
      }
      this.expect(')');
      return params;
    }

    parseDeclaratorRest(nameTok) {
      let dims = 0;
      while (this.is('[') && this.is(']', 1)) { this.next(); this.next(); dims++; }
      let init = null;
      if (this.is('=')) {
        this.next();
        init = this.is('{') ? this.parseArrayInit() : this.parseExpr();
      }
      return { name: nameTok.value, dims, init, loc: { line: nameTok.line, col: nameTok.col, endLine: this.prev.endLine, endCol: this.prev.endCol }, nameLoc: tokLoc(nameTok) };
    }

    // ---------- Typen ----------
    parseType() {
      const start = this.peek();
      let name, args = null;
      if (start.type === 'keyword' && PRIM_KW.has(start.value)) { this.next(); name = start.value; }
      else if (start.type === 'ident') {
        name = this.next().value;
        for (;;) {
          if (this.is('<')) { args = this.parseTypeArgs(); }
          if (this.is('.') && this.isIdent(1)) { this.next(); name += '.' + this.next().value; continue; }
          break;
        }
      } else if (start.type === 'keyword' && start.value === 'void') {
        this.error('void-falsch', {}, start);
      } else this.error('typ-erwartet', { gefunden: this.describe(start) }, start);
      let dims = 0;
      while (this.is('[') && this.is(']', 1)) { this.next(); this.next(); dims++; }
      return { type: 'Type', name, args, dims, loc: this.loc(start) };
    }
    parseTypeArgs() {
      this.expect('<');
      const args = [];
      if (this.is('>')) { this.next(); return args; } // Diamond
      do {
        if (this.is('?')) {
          const q = this.next();
          if (this.accept('extends') || this.accept('super')) { const b = this.parseType(); b.wildcard = true; args.push(b); }
          else args.push({ type: 'Type', name: 'Object', args: null, dims: 0, loc: tokLoc(q), wildcard: true });
        } else args.push(this.parseType());
      } while (this.accept(','));
      this.closeAngle();
      return args;
    }
    closeAngle() {
      const t = this.peek();
      if (t.type === 'op' && t.value.startsWith('>')) {
        if (t.value === '>') { this.next(); return; }
        // ">>" oder ">>>" aufspalten (List<List<Integer>>)
        const rest = t.value.slice(1);
        this.toks[this.p] = Object.assign({}, t, { value: rest, raw: rest, col: t.col + 1, pos: t.pos + 1 });
        return;
      }
      this.expect('>');
    }

    // ---------- Anweisungen ----------
    parseBlock() {
      const start = this.expect('{');
      const body = [];
      while (!this.is('}')) {
        if (this.peek().type === 'eof') this.expect('}');
        body.push(this.parseStatement());
      }
      this.next();
      return this.mk('Block', start, { body });
    }

    looksLikeDecl() {
      const t = this.peek();
      if (t.type === 'keyword' && PRIM_KW.has(t.value)) return true;
      if (t.type !== 'ident') return false;
      if (t.value === 'var' && this.isIdent(1)) return true;
      const save = this.p;
      try {
        this.parseType();
        return this.isIdent();
      } catch (e) {
        if (!(e instanceof ParseError)) throw e;
        return false;
      } finally { this.p = save; }
    }

    parseLocalVar(start, mods) {
      let varType;
      if (this.isIdentVal('var') && this.isIdent(1)) { const v = this.next(); varType = { type: 'Type', name: 'var', args: null, dims: 0, loc: tokLoc(v) }; }
      else varType = this.parseType();
      const declarators = [this.parseDeclaratorRest(this.expectIdent('Variablenname'))];
      while (this.accept(',')) {
        if (!this.isIdent()) this.error('deklaration-komma', { gefunden: this.describe(this.peek()) });
        declarators.push(this.parseDeclaratorRest(this.next()));
      }
      return this.mk('LocalVar', start, { modifiers: mods || { list: [], annotations: [], has() { return false; } }, varType, declarators });
    }

    parseStatement() {
      const t = this.peek();
      const start = t;
      if (t.type === 'op') {
        if (t.value === '{') return this.parseBlock();
        if (t.value === ';') { this.next(); return this.mk('Empty', start, {}); }
        if (t.value === '@') { const mods = this.parseModifiers(); const d = this.parseLocalVar(start, mods); this.expect(';'); return d; }
      }
      if (t.type === 'keyword') {
        switch (t.value) {
          case 'if': return this.parseIf();
          case 'while': {
            this.next();
            const test = this.parseCondition('while');
            const body = this.parseStatement();
            return this.mk('While', start, { test, body });
          }
          case 'do': {
            this.next();
            const body = this.parseStatement();
            if (!this.is('while')) this.expect('while', 'do-while');
            this.next();
            const test = this.parseCondition('while');
            this.expect(';');
            return this.mk('DoWhile', start, { body, test });
          }
          case 'for': return this.parseFor();
          case 'switch': {
            this.next();
            const sw = this.parseSwitchBody(start, false);
            return sw;
          }
          case 'return': {
            this.next();
            const arg = this.is(';') ? null : this.parseExpr();
            this.expect(';');
            return this.mk('Return', start, { arg });
          }
          case 'break': case 'continue': {
            this.next();
            const label = this.isIdent() ? this.next().value : null;
            this.expect(';');
            return this.mk(t.value === 'break' ? 'Break' : 'Continue', start, { label });
          }
          case 'throw': {
            this.next();
            const arg = this.parseExpr();
            this.expect(';');
            return this.mk('Throw', start, { arg });
          }
          case 'try': return this.parseTry();
          case 'else': this.error('else-ohne-if', {}, t);
          // falls through
          case 'case': case 'default': this.error('case-ausserhalb', { wort: t.value }, t);
          // falls through
          case 'public': case 'private': case 'protected': case 'static': case 'abstract': {
            // Häufig: vorherige Methode nicht mit } geschlossen
            const save = this.p;
            this.parseModifiers();
            let isMethod = false;
            try { if (this.is('void')) this.next(); else this.parseType(); isMethod = this.isIdent() && this.is('(', 1); } catch (e) { if (!(e instanceof ParseError)) throw e; }
            this.p = save;
            this.error(isMethod ? 'methode-in-methode' : 'modifizierer-in-methode', { wort: t.value }, t);
          }
          // falls through
          case 'final': {
            const mods = this.parseModifiers();
            const d = this.parseLocalVar(start, mods);
            this.expect(';');
            return d;
          }
          case 'class': case 'interface': case 'enum':
            this.error('nicht-unterstuetzt', { was: 'Klassen innerhalb von Methoden' }, t);
          // falls through
          case 'void':
            if (this.isIdent(1) && this.is('(', 2)) this.error('methode-in-methode', { wort: 'void' }, t);
            this.error('void-variable', { name: this.peek(1).value }, t);
          // falls through
          case 'import': this.error('import-position', {}, t);
        }
      }
      if (t.type === 'ident') {
        if (CASE_KW.has(t.value.toLowerCase()) && t.value !== t.value.toLowerCase() && !this.is('.', 1)) {
          this.error('schluesselwort-gross', { wort: t.value, richtig: t.value.toLowerCase() }, t);
        }
        if (t.value === 'yield' && !this.is('=', 1) && !this.is('.', 1) && !this.is('(', 1) && !this.is('[', 1) && !this.is('++', 1) && !this.is('--', 1)) {
          this.next();
          const arg = this.parseExpr();
          this.expect(';');
          return this.mk('Yield', start, { arg });
        }
        if (this.is(':', 1)) {
          const label = this.next().value; this.next();
          const body = this.parseStatement();
          return this.mk('Labeled', start, { label, body });
        }
      }
      if (this.looksLikeDecl()) {
        const d = this.parseLocalVar(start, null);
        this.expect(';');
        return d;
      }
      const expr = this.parseExpr();
      this.expect(';');
      return this.mk('ExprStmt', start, { expr });
    }

    parseCondition(kw) {
      if (!this.is('(')) this.error('bedingung-klammern', { wort: kw }, this.peek());
      this.next();
      const e = this.parseExpr();
      this.expect(')');
      return e;
    }

    parseIf() {
      const start = this.next();
      const test = this.parseCondition('if');
      const cons = this.parseStatement();
      let alt = null;
      if (this.is('else')) { this.next(); alt = this.parseStatement(); }
      return this.mk('If', start, { test, cons, alt });
    }

    parseFor() {
      const start = this.next();
      if (!this.is('(')) this.error('bedingung-klammern', { wort: 'for' }, this.peek());
      // Vorab-Check: Kommas statt Semikolons im for-Kopf?
      {
        let depth = 0, semis = 0, commas = 0, colon = false;
        for (let k = this.p; k < this.toks.length; k++) {
          const tk = this.toks[k];
          if (tk.type === 'eof') break;
          if (tk.value === '(' || tk.value === '[' || tk.value === '{') depth++;
          else if (tk.value === ')' || tk.value === ']' || tk.value === '}') { depth--; if (depth === 0) break; }
          else if (depth === 1 && tk.type === 'op') {
            if (tk.value === ';') semis++;
            else if (tk.value === ',') commas++;
            else if (tk.value === ':') colon = true;
          }
        }
        if (semis === 0 && commas >= 2 && !colon) this.error('for-kommas', {}, this.peek());
        if (semis === 1 && !colon) this.error('for-semikolon-fehlt', {}, this.peek());
      }
      this.next();
      let init = [];
      if (!this.is(';')) {
        const s = this.peek();
        let mods = null;
        if (this.is('final')) mods = this.parseModifiers();
        if (mods || this.looksLikeDecl()) {
          // for-each?
          const save = this.p;
          let vt;
          if (this.isIdentVal('var') && this.isIdent(1)) { const v = this.next(); vt = { type: 'Type', name: 'var', args: null, dims: 0, loc: tokLoc(v) }; }
          else vt = this.parseType();
          const nameTok = this.expectIdent('Variablenname');
          if (this.is(':')) {
            this.next();
            const iterable = this.parseExpr();
            this.expect(')');
            const body = this.parseStatement();
            return this.mk('ForEach', start, { varType: vt, name: nameTok.value, nameLoc: tokLoc(nameTok), iterable, body });
          }
          this.p = save;
          init = [this.parseLocalVar(s, mods)];
        } else {
          do { const es = this.peek(); const e = this.parseExpr(); init.push(this.mk('ExprStmt', es, { expr: e })); } while (this.accept(','));
        }
      }
      this.expect(';');
      const test = this.is(';') ? null : this.parseExpr();
      this.expect(';');
      const update = [];
      if (!this.is(')')) { do { const es = this.peek(); update.push(this.mk('ExprStmt', es, { expr: this.parseExpr() })); } while (this.accept(',')); }
      this.expect(')');
      const body = this.parseStatement();
      return this.mk('For', start, { init, test, update, body });
    }

    parseTry() {
      const start = this.next();
      const resources = [];
      if (this.is('(')) {
        this.next();
        while (!this.is(')')) {
          const s = this.peek();
          resources.push(this.parseLocalVar(s, null));
          if (!this.accept(';')) break;
        }
        this.expect(')');
      }
      const block = this.parseBlock();
      const catches = [];
      while (this.is('catch')) {
        const cs = this.next();
        this.expect('(');
        this.parseModifiers();
        const types = [this.parseType()];
        while (this.accept('|')) types.push(this.parseType());
        const n = this.expectIdent('Name der Exception-Variablen');
        this.expect(')');
        const body = this.parseBlock();
        catches.push({ types, name: n.value, body, loc: this.loc(cs) });
      }
      let finalizer = null;
      if (this.is('finally')) { this.next(); finalizer = this.parseBlock(); }
      if (!catches.length && !finalizer && !resources.length) this.error('try-ohne-catch', {}, start);
      return this.mk('Try', start, { resources, block, catches, finalizer });
    }

    /** switch-Anweisung oder -Ausdruck (nach dem Schlüsselwort). */
    parseSwitchBody(start, isExpr) {
      const disc = this.parseCondition('switch');
      this.expect('{');
      const cases = [];
      let arrowForm = null;
      while (!this.is('}')) {
        const cs = this.peek();
        let tests = null;
        if (this.is('case')) {
          this.next();
          tests = [];
          const old = this.noLambda; this.noLambda = true;
          do tests.push(this.parseTernary()); while (this.accept(','));
          this.noLambda = old;
        } else if (this.is('default')) {
          this.next();
        } else if (this.peek().type === 'eof') this.expect('}');
        else this.error('case-erwartet', { gefunden: this.describe(this.peek()) });
        let arrow;
        if (this.is('->')) { this.next(); arrow = true; }
        else if (this.is(':')) { this.next(); arrow = false; }
        else this.expect(':', 'case');
        if (arrowForm === null) arrowForm = arrow;
        else if (arrowForm !== arrow) this.error('switch-gemischt', {}, cs);
        let body;
        if (arrow) {
          if (this.is('{')) body = [this.parseBlock()];
          else if (this.is('throw')) body = [this.parseStatement()];
          else {
            const es = this.peek();
            const e = this.parseExpr();
            this.expect(';');
            body = [isExpr ? this.mk('Yield', es, { arg: e, implicit: true }) : this.mk('ExprStmt', es, { expr: e })];
          }
        } else {
          body = [];
          while (!this.is('case') && !this.is('default') && !this.is('}')) {
            if (this.peek().type === 'eof') this.expect('}');
            body.push(this.parseStatement());
          }
        }
        cases.push({ tests, body, arrow, loc: this.loc(cs) });
      }
      this.next();
      return this.mk(isExpr ? 'SwitchExpr' : 'Switch', start, { disc, cases, arrow: !!arrowForm });
    }

    // ---------- Ausdrücke ----------
    parseExpr() { return this.parseAssignment(); }

    parseAssignment() {
      const start = this.peek();
      const lhs = this.parseTernary();
      const t = this.peek();
      if (t.type === 'op' && ASSIGN_OPS.has(t.value)) {
        this.next();
        if (t.value === '=' && this.peek().type === 'op' && (this.peek().value === '<' || this.peek().value === '>') && this.peek().pos === t.end) {
          this.error('operator-vertauscht', { falsch: '=' + this.peek().value, richtig: this.peek().value + '=' }, t);
        }
        const value = this.is('{') ? this.parseArrayInit() : this.parseAssignment();
        return this.mk('Assign', start, { op: t.value, target: lhs, value, opLoc: tokLoc(t) });
      }
      return lhs;
    }

    parseTernary() {
      const start = this.peek();
      const test = this.parseBinary(1);
      if (this.is('?')) {
        this.next();
        const cons = this.parseTernary();
        this.expect(':', 'Bedingungsoperator ? :');
        const alt = this.parseTernary();
        return this.mk('Conditional', start, { test, cons, alt });
      }
      return test;
    }

    parseBinary(minPrec) {
      const start = this.peek();
      let left = this.parseUnary();
      for (;;) {
        const t = this.peek();
        if (!(t.type === 'op' || (t.type === 'keyword' && t.value === 'instanceof'))) break;
        const prec = BIN_PREC[t.value];
        if (!prec || prec < minPrec) break;
        this.next();
        if (t.value === 'instanceof') {
          this.accept('final');
          const testType = this.parseType();
          let bind = null;
          if (this.isIdent()) bind = this.next().value;
          left = this.mk('InstanceOf', start, { expr: left, testType, bind });
          continue;
        }
        const right = this.parseBinary(prec + 1);
        left = this.mk('Binary', start, { op: t.value, left, right, opLoc: tokLoc(t) });
      }
      return left;
    }

    parseUnary() {
      const t = this.peek();
      const start = t;
      if (t.type === 'op') {
        if (t.value === '-' && this.peek(1).type === 'int' && this.peek(1).value === 2147483648) {
          this.next(); this.next();
          return this.parsePostfix(this.mk('Literal', start, { litType: 'int', value: -2147483648 }));
        }
        if (t.value === '+' || t.value === '-' || t.value === '!' || t.value === '~') {
          this.next();
          const arg = this.parseUnary();
          return this.mk('Unary', start, { op: t.value, arg });
        }
        if (t.value === '++' || t.value === '--') {
          this.next();
          const arg = this.parseUnary();
          return this.mk('Update', start, { op: t.value, prefix: true, arg });
        }
        if (t.value === '(') {
          const cast = this.tryCast();
          if (cast) return cast;
        }
      }
      return this.parsePostfix(this.parsePrimary());
    }

    tryCast() {
      const start = this.peek();
      const t1 = this.peek(1);
      if (t1.type === 'keyword' && PRIM_KW.has(t1.value)) {
        let k = 2;
        while (this.is('[', k) && this.is(']', k + 1)) k += 2;
        if (this.is(')', k)) {
          this.next();
          const toType = this.parseType();
          this.expect(')');
          const expr = this.parseUnary();
          return this.mk('Cast', start, { toType, expr });
        }
        return null;
      }
      if (t1.type !== 'ident') return null;
      const save = this.p;
      try {
        this.next();
        const toType = this.parseType();
        if (!this.is(')')) { this.p = save; return null; }
        const after = this.peek(1);
        const ok = after.type === 'ident' || after.type === 'string' || after.type === 'char' || after.type === 'int' ||
          after.type === 'long' || after.type === 'double' || after.type === 'float' ||
          (after.type === 'keyword' && ['this', 'new', 'super', 'true', 'false', 'null', 'switch'].includes(after.value)) ||
          (after.type === 'op' && ['(', '!', '~'].includes(after.value));
        if (!ok) { this.p = save; return null; }
        this.next();
        const expr = this.parseUnary();
        return this.mk('Cast', start, { toType, expr });
      } catch (e) {
        if (!(e instanceof ParseError)) throw e;
        this.p = save;
        return null;
      }
    }

    parsePostfix(e) {
      for (;;) {
        const t = this.peek();
        if (t.type !== 'op') break;
        if (t.value === '.') {
          this.next();
          const n = this.peek();
          if (n.type === 'ident') {
            this.next();
            if (this.is('(')) {
              const args = this.parseArgs();
              e = this.mkFrom('MethodCall', e, { object: e, name: n.value, args, nameLoc: tokLoc(n) });
            } else e = this.mkFrom('FieldAccess', e, { object: e, name: n.value, nameLoc: tokLoc(n) });
            continue;
          }
          if (n.type === 'keyword' && n.value === 'class') this.error('nicht-unterstuetzt', { was: '.class-Ausdrücke' }, n);
          if (n.type === 'keyword' && n.value === 'new') this.error('nicht-unterstuetzt', { was: 'innere Klassen' }, n);
          if (n.type === 'op' && n.value === '<') this.error('nicht-unterstuetzt', { was: 'explizite Typargumente bei Methodenaufrufen' }, n);
          if (n.type === 'keyword' && n.value === 'length') { /* gibt es nicht */ }
          this.error('name-erwartet', { gefunden: this.describe(n), kontext: 'nach dem Punkt' }, n);
        }
        if (t.value === '[') {
          this.next();
          if (this.is(']')) this.error('index-fehlt', {}, this.peek());
          const index = this.parseExpr();
          this.expect(']');
          e = this.mkFrom('Index', e, { array: e, index });
          continue;
        }
        if (t.value === '++' || t.value === '--') {
          this.next();
          e = this.mkFrom('Update', e, { op: t.value, prefix: false, arg: e });
          continue;
        }
        if (t.value === '::') this.error('nicht-unterstuetzt', { was: 'Methodenreferenzen (::)' }, t);
        break;
      }
      return e;
    }
    mkFrom(type, startNode, props) {
      const n = Object.assign({ type }, props);
      n.loc = { line: startNode.loc.line, col: startNode.loc.col, endLine: this.prev.endLine, endCol: this.prev.endCol };
      return n;
    }

    parseArgs() {
      this.expect('(');
      const args = [];
      if (!this.is(')')) {
        do {
          if (this.is(')')) this.error('argument-fehlt', {}, this.peek());
          args.push(this.parseExpr());
        } while (this.accept(','));
      }
      if (!this.is(')')) {
        const t = this.peek();
        // Typische Fehler: fehlendes + zwischen Text und Variable
        if ((t.type === 'ident' || t.type === 'string' || t.type === 'int' || t.type === 'double' || t.type === 'char') && args.length) {
          this.error('operator-fehlt', { gefunden: this.describe(t) }, t);
        }
      }
      this.expect(')');
      return args;
    }

    parseArrayInit() {
      const start = this.expect('{');
      const elements = [];
      while (!this.is('}')) {
        elements.push(this.is('{') ? this.parseArrayInit() : this.parseExpr());
        if (!this.accept(',')) break;
      }
      this.expect('}');
      return this.mk('ArrayInit', start, { elements });
    }

    parsePrimary() {
      const t = this.peek();
      const start = t;
      switch (t.type) {
        case 'int': case 'long': case 'double': case 'float': case 'char': case 'string':
          this.next();
          if (t.type === 'int' && t.value === 2147483648) this.error('zahl-zu-gross', { zahl: t.raw }, t);
          return this.mk('Literal', start, { litType: t.type === 'string' ? 'String' : t.type, value: t.value });
        case 'ident': {
          if (this.is('->', 1) && !this.noLambda) this.error('nicht-unterstuetzt', { was: 'Lambda-Ausdrücke (->)' }, this.peek(1));
          this.next();
          if (this.is('(')) {
            const args = this.parseArgs();
            return this.mk('MethodCall', start, { object: null, name: t.value, args, nameLoc: tokLoc(t) });
          }
          return this.mk('Name', start, { name: t.value });
        }
        case 'keyword':
          switch (t.value) {
            case 'true': case 'false': this.next(); return this.mk('Literal', start, { litType: 'boolean', value: t.value === 'true' });
            case 'null': this.next(); return this.mk('Literal', start, { litType: 'null', value: null });
            case 'this':
              this.next();
              if (this.is('(')) return this.mk('ThisCall', start, { args: this.parseArgs() });
              return this.mk('This', start, {});
            case 'super': {
              this.next();
              if (this.is('(')) return this.mk('SuperCall', start, { args: this.parseArgs() });
              this.expect('.');
              const n = this.expectIdent('Name nach super.');
              if (this.is('(')) return this.mk('MethodCall', start, { object: null, isSuper: true, name: n.value, args: this.parseArgs(), nameLoc: tokLoc(n) });
              return this.mk('FieldAccess', start, { object: { type: 'This', loc: tokLoc(t), isSuper: true }, isSuper: true, name: n.value, nameLoc: tokLoc(n) });
            }
            case 'new': return this.parseNew();
            case 'switch': { this.next(); return this.parseSwitchBody(start, true); }
            default:
              // Processing: int(x), float(x) … sind Umwandlungsfunktionen
              if (this.processing && PRIM_KW.has(t.value) && this.is('(', 1)) {
                this.next();
                return this.mk('MethodCall', start, { object: null, name: t.value, args: this.parseArgs(), nameLoc: tokLoc(t) });
              }
              if (PRIM_KW.has(t.value)) this.error('typ-im-ausdruck', { typ: t.value }, t);
          }
          break;
        case 'op':
          if (t.value === '(') {
            // Lambda (a, b) -> ?
            let depth = 0, k = 0;
            for (; ; k++) {
              const x = this.peek(k);
              if (x.type === 'eof') break;
              if (x.value === '(') depth++;
              else if (x.value === ')') { depth--; if (depth === 0) break; }
            }
            if (this.is('->', k + 1)) this.error('nicht-unterstuetzt', { was: 'Lambda-Ausdrücke (->)' }, this.peek(k + 1));
            this.next();
            if (this.is(')')) this.error('ausdruck-erwartet', { gefunden: this.describe(this.peek()) });
            const e = this.parseExpr();
            this.expect(')');
            e.paren = true;
            return e;
          }
          if (t.value === '{') this.error('arrayinit-falsch', {}, t);
          break;
      }
      if (t.type === 'eof') this.error('ausdruck-erwartet', { gefunden: this.describe(t) }, this.prev, true);
      this.error('ausdruck-erwartet', { gefunden: this.describe(t) }, t);
    }

    parseNew() {
      const start = this.next();
      const ts = this.peek();
      let base;
      if (ts.type === 'keyword' && PRIM_KW.has(ts.value)) { this.next(); base = { type: 'Type', name: ts.value, args: null, dims: 0, loc: tokLoc(ts) }; }
      else if (ts.type === 'ident') {
        let name = this.next().value, args = null;
        for (;;) {
          if (this.is('<')) args = this.parseTypeArgs();
          if (this.is('.') && this.isIdent(1)) { this.next(); name += '.' + this.next().value; continue; }
          break;
        }
        base = { type: 'Type', name, args, dims: 0, loc: this.loc(ts) };
      } else this.error('typ-erwartet', { gefunden: this.describe(ts) }, ts);
      if (this.is('[')) {
        const dimExprs = [];
        let dims = 0;
        while (this.is('[')) {
          this.next();
          if (this.is(']')) { this.next(); dims++; continue; }
          if (dims > dimExprs.length) this.error('array-dimension', {}, this.peek());
          dimExprs.push(this.parseExpr());
          this.expect(']');
          dims++;
        }
        let init = null;
        if (!dimExprs.length) {
          if (!this.is('{')) this.error('array-groesse-fehlt', {}, this.peek());
          init = this.parseArrayInit();
        } else if (this.is('{')) this.error('array-groesse-und-init', {}, this.peek());
        return this.mk('NewArray', start, { elemType: base, dimExprs, dims, init });
      }
      if (this.is('(')) {
        const args = this.parseArgs();
        if (this.is('{')) this.error('nicht-unterstuetzt', { was: 'anonyme Klassen' }, this.peek());
        return this.mk('New', start, { cls: base, args });
      }
      if (PRIM_KW.has(base.name)) this.expect('[');
      this.error('new-klammern', { klasse: base.name }, this.peek(), true);
    }
  }

  function tokLoc(t) { return { line: t.line, col: t.col, endLine: t.endLine, endCol: t.endCol }; }

  /** Gesamter Parse-Vorgang: liefert {ast, diags}. */
  function parse(src, opts = {}) {
    const { tokens, diags } = JL.Lexer.tokenize(src, opts);
    if (diags.length) return { ast: null, diags: [diags[0]], tokens };
    const br = JL.Lexer.checkBrackets(tokens, src);
    const parser = new Parser(tokens, src, opts);
    try {
      const ast = parser.parseProgram();
      if (br.length) return { ast: null, diags: br, tokens };
      return { ast, diags: [], tokens };
    } catch (e) {
      if (!(e instanceof ParseError)) throw e;
      // Klammerfehler sind meist die eigentliche Ursache und verständlicher
      return { ast: null, diags: br.length ? br : [e.diag], tokens };
    }
  }

  JL.Parser = { parse, Parser, ParseError };
})(typeof window !== 'undefined' ? (window.JL = window.JL || {}) : (globalThis.JL = globalThis.JL || {}));
