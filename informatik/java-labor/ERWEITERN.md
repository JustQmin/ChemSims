# Java-Labor – Aufbau & Erweitern

Java-Labor läuft komplett im Browser, ohne Server und ohne echte JVM. Ein eigener Compiler (in JavaScript) prüft den Code. Ein eigener Interpreter führt ihn aus. Deshalb lässt sich jeder Schritt anhalten, anzeigen und zurückspulen.

## Dateien

| Datei | Aufgabe |
|---|---|
| `js/core/types.js` | Typsystem (int, String, int[], ArrayList<Integer> …) |
| `js/core/lexer.js` | Quelltext → Tokens, Klammerprüfung |
| `js/core/parser.js` | Tokens → Syntaxbaum (AST). Meldet nur den **ersten** Syntaxfehler. |
| `js/core/world.js` | Alle Klassen (eingebaut + eigene), Vererbung, Zuweisungsregeln |
| `js/core/checker.js` | „Compiler“: Typprüfung, Initialisierung, return, Erreichbarkeit, Warnungen |
| `js/core/runtime.js` | Darstellung der Java-Werte (Objekte, Arrays, Listen, Maps) |
| `js/core/interpreter.js` | Führt das AST aus (Generatoren → anhaltbar) |
| `js/lib/stdlib.js` | Eingebaute Klassen: String, Math, ArrayList, HashMap, Scanner, Random … |
| `js/lib/fehler.js` | **Alle Fehlermeldungstexte** (deutsch, mit Tipps und Original-Meldung) |
| `js/processing/runtime.js` | Processing-Zeichenfläche: Stil, Formen, Transformationen, Maus/Tastatur, Rauschen |
| `js/processing/papplet.js` | Processing-Funktionen (`size`, `fill`, `rect`, `random`, `map` …) und `PVector` |
| `js/ui/sketch.js` | Zeichenfläche auf der Seite mit Koordinaten, Mausanzeige, Formmarkierung, Zoom |
| `js/ui/*.js` | Oberfläche: Editor, Ablaufsteuerung, Variablen, Darstellungen, Beispiele |
| `erweiterungen/*.js` | Eigene Erweiterungen (Beispiel: Balkendiagramm) |
| `tests/run-tests.js` | Automatische Tests (`node tests/run-tests.js`) |
| `build.js` | Baut `dist/java-labor.html` – eine einzige Datei, läuft offline per Doppelklick |

Es gibt keinen Build-Schritt. `index.html` öffnen (lokal oder über GitHub Pages) reicht. Alle Skripte hängen am gemeinsamen Objekt `JL`.

## Zwei Ansichten
- **Einfach (Standard):** nur Ausführen, Schritt und Zurück. Fehler erscheinen erst beim Start, und zwar direkt unter der betroffenen Zeile (nur der erste, Tipp zum Aufklappen). Variablen stehen als Name und Wert untereinander, Arrays und Listen werden direkt in ihrer Zeile gezeichnet.
- **Profi-Ansicht** (Menü „Mehr“): zusätzlich Überspringen/Heraus, Tempo, Datentypen, Objekt-Nummern, alle Fehler, Original-Meldungen und eigene Einstellungen.

Im Code fragt man Einstellungen immer über `JL.opt('name')` ab. Das liefert in der einfachen Ansicht feste, ruhige Werte (siehe `EINFACH` in `js/ui/app.js`). Elemente mit der CSS-Klasse `nur-profi` sind nur in der Profi-Ansicht sichtbar.

## Processing-Modus
Umschalten unter „Mehr → Sprache“. Jeder Modus speichert seinen eigenen Code und hat eigene Beispiele (`js/ui/beispiele-processing.js`).
- Der Sketch wird als Klasse `Sketch extends PApplet` übersetzt. Eigene Klassen sind innere Klassen und dürfen darum `width`, `fill()` usw. benutzen.
- Kommazahlen ohne Endung sind `float` (wie in Processing). `color` ist `int`, `#FF8800` ist eine Farbe, `int(x)`/`float(x)` sind Funktionen.
- Ohne `setup()`/`draw()` ist es der statische Modus: Alle Anweisungen landen in einem versteckten `setup()`.
- Ablauf: `setup()` einmal, dann vor jedem Bild ein `{kind:'frame'}`-Ereignis an den Runner, danach Maus-/Tasten-Funktionen und `draw()`. Eingaben werden pro Bild aufgezeichnet, deshalb funktioniert „Zurück“ auch hier.
- Neue Processing-Funktion: `JL.Lib.addMethod('PApplet', 'name', { params: ['float'], ret: 'void', fn: (c, sketch, args) => c.proc… })`.
- Eigene Overlay-Ebene über der Zeichenfläche: `JL.Sketch.addLayer((g, { proc, scale }) => { … })`.

## Typische Erweiterungen

### 1. Eine Fehlermeldung umformulieren
In `js/lib/fehler.js` den Eintrag suchen (z. B. `'semikolon-fehlt'`) und `titel`, `text` oder `tipp` ändern. `` `Backticks` `` werden als Code dargestellt.

### 2. Neue Methode für eine vorhandene Klasse
```js
// z. B. in erweiterungen/meine.js
JL.Lib.addMethod('String', 'umdrehen', {
  params: [], ret: 'String', info: 'Text rückwärts',
  fn: (ctx, self) => [...self].reverse().join(''),
});
```
`fn(ctx, self, args, call)` – `ctx.throw('IllegalArgumentException', 'Text')` wirft eine Java-Exception, `ctx.out(text)` gibt aus.

### 3. Neue Klasse (z. B. für den Unterricht)
```js
JL.Lib.def('Wuerfel', {
  pkg: 'java.lang',               // java.lang = ohne import nutzbar
  info: 'Ein Spielwürfel',
  ctors: [{ params: [], fn: (ctx) => ({ id: 0, augen: 1 }) }],
  methods: {
    werfen: [{ params: [], ret: 'int', info: 'Würfelt 1–6',
               fn: (ctx, w) => (w.augen = 1 + Math.floor(ctx.random() * 6)) }],
  },
});
```
Wichtig: `ctx.random()` statt `Math.random()` verwenden – sonst funktioniert „Schritt zurück“ nicht zuverlässig.

### 4. Neue Visualisierung
Siehe `erweiterungen/balkendiagramm.js`. Bilder erscheinen direkt in der Zeile der Variable. Kern:
```js
JL.Vis.register({ id, titel, an, passt(wert, typ), zeichne(ziel, info) });
```
`info.zugriffe` enthält die Array-Zugriffe des letzten Schritts (`{arr, i, w}` – w = schreibend). `info.indexVars` enthält Index-Variablen wie `i`, `j` oder `links`.

### 5. Auf Ereignisse reagieren
```js
JL.Events.on('compile', ({ result }) => { /* result.diags, result.program */ });
JL.Events.on('pause',   ({ interp, event }) => { /* interp.frames, event.loc.line */ });
JL.Events.on('finish',  ({ interp, result }) => { /* result.kind: ok | exception | exit */ });
```
Damit lassen sich später z. B. Aufgaben mit automatischen Tests, eine Trace-Tabelle oder ein Lehrkraft-Modus anbauen, ohne den Kern anzufassen.

### 6. Beispielprogramme
In `js/ui/beispiele.js` einfach `{ gruppe, titel, code }` ergänzen.

## Was (noch) fehlt
- Lambdas, Methodenreferenzen, Streams, Records, anonyme und innere (nicht-static) Klassen
- Checked Exceptions werden nicht erzwungen (fehlendes `throws` ist kein Fehler)
- `long` rechnet intern mit JavaScript-Zahlen (exakt bis ca. 9 Billiarden)
- Felder gleichen Namens in Ober- und Unterklasse teilen sich einen Speicherplatz
- `String ==` vergleicht hier den Inhalt (in echtem Java nicht immer) – dafür gibt es eine Warnung
- Formatierung (`printf`, `String.format`) nutzt den Punkt als Dezimaltrenner (wie Locale.US)

## Tests
```
node tests/run-tests.js
```
163 Testprogramme (davon 7 im Processing-Modus) (Ausgaben, Laufzeitfehler, Compilerfehler, Warnungen). Die Ausgaben wurden mit einem echten JDK 21 abgeglichen, auch die Reihenfolge in HashMaps und die Zahlen von `new Random(42)`.
