# Java-Labor

Java im Browser für den Informatikunterricht. Die einfache Standard-Ansicht zeigt nur das Nötigste: Ausführen, Schritt und Zurück, die Variablen und Fehler direkt unter der Codezeile. Alles Weitere steckt unter „Mehr → Profi-Ansicht“.

Unter „Mehr → Sprache“ lässt sich auf **Processing** umschalten. Dann gibt es `setup()`/`draw()`, die üblichen Zeichenfunktionen und rechts eine Zeichenfläche mit Koordinatensystem, Mausposition, Markierung der zuletzt gezeichneten Form, Zoom und „Nächstes Bild“.

Funktionen:
- verständliche deutsche Fehlermeldungen mit Tipps und auf Wunsch der Original-Meldung von Java
- Schritt für Schritt ausführen: Schritt, Überspringen, Heraus und **Zurück**
- aktuelle Zeile und Ausdruck werden markiert, Variablen erscheinen live und geänderte Werte leuchten auf
- Aufrufstapel bei Methoden und Rekursion, Objekte zum Aufklappen, gleiche Objekte erkennt man an gleichfarbigen #-Marken
- Arrays, 2D-Arrays, Listen und Maps als Bild, mit Lese- und Schreibzugriffen und Index-Zeigern
- Autovervollständigung mit Methodenbeschreibungen auf Deutsch, dazu Vorlagen (`sout`, `for`, `main` …)
- Knopf „Formatieren“ (Strg+Shift+F): rückt den Code ein und setzt Leerzeichen, rückgängig mit Strg+Z
- Haltepunkte (Klick auf die Zeilennummer) und ein Tempo-Regler für Animationen
- Eingaben über `Scanner` und `IO.readln` direkt in der Konsole
- Hinweise auf typische Fallen (`==` bei Strings, Ganzzahldivision, `;` nach `if`, vergessenes `break` …)

## Benutzen
- **Online:** Ordner in ein GitHub-Repo legen und GitHub Pages aktivieren. Dann `…/index.html` aufrufen.
- **Offline:** `dist/java-labor.html` per Doppelklick öffnen. Das ist eine einzige Datei, sie braucht kein Internet.
- Tastenkürzel: F8 bzw. Strg+Enter = Start/Pause, F11 = Schritt, F10 = Überspringen, Strg+Leertaste = Vorschläge

Der Code wird im Browser gespeichert. Mit „Öffnen“ und „Speichern“ arbeitet man mit `.java`-Dateien.

Wie man das Labor erweitert, steht in `ERWEITERN.md`.

Lizenz der mitgelieferten Editor-Komponente CodeMirror: MIT (siehe `vendor/codemirror/LICENSE`).
