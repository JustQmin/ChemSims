/* ============================================================
 * Java-Labor – Fehlermeldungen (für Schülerinnen und Schüler)
 * ------------------------------------------------------------
 * Jede Meldung hat:
 *   titel     – kurze Überschrift
 *   text(p)   – Erklärung, was passiert ist
 *   tipp(p)   – (optional) wie man es behebt
 *   original(p) – (optional) was der echte Java-Compiler sagen würde
 * p enthält die Parameter aus Lexer/Parser/Checker/Interpreter.
 * `Backticks` werden als Code dargestellt.
 * Hier kann man jede Formulierung anpassen, ohne den Rest anzufassen.
 * ============================================================ */
(function (JL) {
  'use strict';

  const K = {};
  const def = (code, titel, text, tipp, original) => { K[code] = { titel, text, tipp, original }; };
  const q = (s) => '`' + s + '`';

  // ======================= Lexer =======================
  def('escape-ungueltig', 'Ungültiges Sonderzeichen', (p) => `${q(p.zeichen)} ist kein gültiges Sonderzeichen in einem Text.`,
    () => `Gültig sind z. B. ${q('\\n')} (neue Zeile), ${q('\\t')} (Tab), ${q('\\"')} und ${q('\\\\')} (Backslash).`, () => 'illegal escape character');
  def('kommentar-offen', 'Kommentar nicht geschlossen', () => `Ein Kommentar mit ${q('/*')} wurde nicht mit ${q('*/')} beendet.`, () => `Setze ${q('*/')} an das Ende des Kommentars.`, () => 'unclosed comment');
  def('zahl-zu-gross', 'Zahl zu groß', (p) => `Die Zahl ${q(p.zahl)} passt nicht in ein ${q('int')} (höchstens 2147483647).`,
    () => `Für größere Zahlen nimm ${q('long')} und hänge ein ${q('L')} an, z. B. ${q('3000000000L')}.`, () => 'integer number too large');
  def('string-offen', 'Text nicht geschlossen', () => 'Ein Text wurde mit " begonnen, aber in derselben Zeile nicht mit " beendet.',
    () => 'Setze das schließende Anführungszeichen ". Ein Text darf nicht über mehrere Zeilen gehen.', () => 'unclosed string literal');
  def('char-offen', 'Zeichen nicht geschlossen', () => `Ein Zeichen wurde mit ${q("'")} begonnen, aber nicht beendet.`, () => `Ein einzelnes Zeichen schreibt man so: ${q("'a'")}.`, () => 'unclosed character literal');
  def('char-leer', 'Leeres Zeichen', () => `${q("''")} enthält kein Zeichen.`, () => `Ein char braucht genau ein Zeichen, z. B. ${q("' '")} für ein Leerzeichen.`, () => 'empty character literal');
  def('char-zu-lang', 'Zu viele Zeichen in einfachen Anführungszeichen', (p) => `In ${q("'" + p.inhalt + "'")} stehen mehrere Zeichen. Einfache Anführungszeichen ${q("' '")} sind nur für EIN Zeichen (char).`,
    (p) => `Für Text nimm doppelte Anführungszeichen: ${q('"' + p.inhalt + '"')}.`, () => 'unclosed character literal');
  def('typografische-anfuehrung', 'Falsche Anführungszeichen', (p) => `Das Zeichen ${q(p.zeichen)} ist ein „typografisches“ Anführungszeichen (z. B. aus Word kopiert). Java kennt nur ${q('"')} und ${q("'")}.`,
    () => 'Ersetze es durch das normale Anführungszeichen " (Umschalt + 2).', (p) => `illegal character: '${p.zeichen}'`);
  def('zeichen-unbekannt', 'Unbekanntes Zeichen', (p) => `Das Zeichen ${q(p.zeichen)} darf hier nicht stehen.`, () => 'Lösche es oder setze es in einen Text "…".', (p) => `illegal character: '${p.zeichen}'`);

  // ======================= Klammern =======================
  def('klammer-offen', 'Klammer nicht geschlossen', (p) => `Die Klammer ${q(p.offen)} wurde geöffnet, aber nie mit ${q(p.zu)} geschlossen.`,
    (p) => p.vermutlich ? `Vermutlich fehlt die ${q(p.zu)} vor Zeile ${p.vermutlich}. Achte auf saubere Einrückung – dann sieht man, welche Klammern zusammengehören.` : `Ergänze die fehlende ${q(p.zu)}. Tipp: Zu jeder öffnenden Klammer gehört genau eine schließende.`,
    () => 'reached end of file while parsing');
  def('klammer-zu-viel', 'Klammer zu viel', (p) => `Zu dieser ${q(p.zu)} gibt es keine passende öffnende ${q(p.auf)}.`,
    () => 'Lösche die überzählige Klammer – oder prüfe, ob weiter oben eine öffnende Klammer fehlt.', () => 'class, interface, enum, or record expected');
  def('klammer-nicht-geschlossen', 'Klammer nicht geschlossen', (p) => `Die Klammer ${q(p.offen)} wurde nicht mit ${q(p.zu)} geschlossen, bevor in Zeile ${p.zeileGefunden} ${q(p.gefunden)} kam.`,
    (p) => `Setze ${q(p.zu)} an die richtige Stelle.`, (p) => `'${p.zu}' expected`);

  // ======================= Parser =======================
  def('semikolon-fehlt', 'Semikolon fehlt', () => `Am Ende dieser Anweisung fehlt ein Semikolon ${q(';')}.`,
    () => 'In Java endet (fast) jede Anweisung mit einem Semikolon – wie ein Punkt am Satzende.', () => "';' expected");
  def('erwartet', 'Hier fehlt etwas', (p) => `Java hat hier ${q(p.erwartet)} erwartet, aber ${p.gefunden} gefunden.`, () => null, (p) => `'${p.erwartet}' expected`);
  def('schluesselwort-gross', 'Groß-/Kleinschreibung', (p) => `${q(p.wort)} ist falsch geschrieben. Java unterscheidet zwischen Groß- und Kleinschreibung.`,
    (p) => `Schreibe ${q(p.richtig)} – alle Schlüsselwörter werden kleingeschrieben.`, () => 'not a statement');
  def('operator-vertauscht', 'Vergleichsoperator verdreht', (p) => `${q(p.falsch)} gibt es in Java nicht.`, (p) => `Meintest du ${q(p.richtig)}? Das Gleichheitszeichen steht immer hinten.`, () => 'illegal start of expression');
  def('schluesselwort-als-name', 'Reserviertes Wort als Name', (p) => `${q(p.wort)} ist ein Schlüsselwort von Java und kann nicht als Name verwendet werden.`, () => 'Wähle einen anderen Namen.', () => '<identifier> expected');
  def('name-erwartet', 'Name erwartet', (p) => `Hier wurde ein Name erwartet${p.kontext ? ' (' + p.kontext + ')' : ''}, aber ${p.gefunden} gefunden.`, () => null, () => '<identifier> expected');
  def('import-position', 'import an falscher Stelle', () => `${q('import')}-Zeilen müssen ganz oben in der Datei stehen, vor der Klasse.`, () => 'Verschiebe die import-Zeile nach oben.', () => 'class, interface, enum, or record expected');
  def('modifizierer-doppelt', 'Doppelter Modifizierer', (p) => `${q(p.wort)} steht hier zweimal.`, () => 'Lösche eines davon.', (p) => `repeated modifier`);
  def('nicht-unterstuetzt', 'Noch nicht unterstützt', (p) => `${p.was} kann das Java-Labor (noch) nicht ausführen.`, () => 'Das ist echtes Java, aber hier nicht eingebaut. Versuche es ohne diese Sprachfunktion.', null);
  def('anweisung-ausserhalb-methode', 'Anweisung außerhalb einer Methode', () => 'Diese Anweisung steht direkt in der Klasse. Anweisungen müssen aber in einer Methode stehen (z. B. in main).',
    () => `Verschiebe die Anweisung in eine Methode, z. B. zwischen die Klammern von ${q('public static void main(String[] args) { … }')}. Oder fehlt weiter oben eine öffnende ${q('{')}?`, () => '<identifier> expected');
  def('anweisung-ausserhalb-methode-kompakt', 'Anweisung außerhalb einer Methode', () => 'Diese Anweisung steht nicht in einer Methode.',
    () => `Schreibe sie in ${q('void main() { … }')}.`, () => 'class, interface, enum, or record expected');
  def('konstruktor-ohne-klasse', 'Rückgabetyp fehlt', (p) => `Bei der Methode ${q(p.name)} fehlt der Rückgabetyp.`, () => `Schreibe z. B. ${q('void')} davor, wenn sie nichts zurückgibt.`, () => 'invalid method declaration; return type required');
  def('rueckgabetyp-fehlt', 'Rückgabetyp fehlt', (p) => `Bei der Methode ${q(p.name)} fehlt der Rückgabetyp. (Nur Konstruktoren haben keinen – und die heißen genau wie die Klasse ${q(p.klasse)}.)`,
    () => `Schreibe den Typ vor den Namen, z. B. ${q('void')} (gibt nichts zurück) oder ${q('int')} (gibt eine Zahl zurück).`, () => 'invalid method declaration; return type required');
  def('member-erwartet', 'Hier erwartet Java eine Methode oder ein Attribut', (p) => `In einer Klasse dürfen nur Attribute, Konstruktoren und Methoden stehen – gefunden: ${p.gefunden}.`, () => null, () => 'illegal start of type');
  def('void-variable', 'void ist kein Variablentyp', (p) => `${q('void')} bedeutet „gibt nichts zurück“ und ist nur bei Methoden erlaubt${p.name ? ' – nicht für die Variable ' + q(p.name) : ''}.`, () => `Nimm einen echten Typ, z. B. ${q('int')} oder ${q('String')}. Oder fehlt bei einer Methode die Klammer ${q('()')}?`, () => "'(' expected");
  def('methodenrumpf-fehlt', 'Methodenrumpf fehlt', (p) => `Die Methode ${q(p.name)} hat keinen Rumpf ${q('{ … }')}.`, () => `Ergänze ${q('{ }')} nach der Parameterliste – und achte darauf, dass dort kein ${q(';')} steht.`, () => 'missing method body, or declare abstract');
  def('parameter-typ-fehlt', 'Parametertyp fehlt', (p) => `Jeder Parameter braucht einen Typ und einen Namen – gefunden: ${p.gefunden}.`, () => `Beispiel: ${q('int zahl, String text')}.`, () => '<identifier> expected');
  def('parameter-name-fehlt', 'Parametername fehlt', (p) => `Nach dem Typ ${q(p.typ)} fehlt der Name des Parameters.`, () => `Beispiel: ${q(p.typ + ' wert')}.`, () => '<identifier> expected');
  def('void-falsch', 'void an falscher Stelle', () => `${q('void')} darf nur als Rückgabetyp einer Methode stehen.`, () => null, () => 'illegal start of expression');
  def('typ-erwartet', 'Typ erwartet', (p) => `Hier muss ein Datentyp stehen (z. B. ${q('int')} oder ${q('String')}), gefunden: ${p.gefunden}.`, () => null, () => '<identifier> expected');
  def('deklaration-komma', 'Komma in Deklaration', (p) => `Nach dem Komma wird ein weiterer Variablenname erwartet, gefunden: ${p.gefunden}.`, () => `Mehrere Variablen deklariert man so: ${q('int a = 1, b = 2;')}. Sonst ersetze das Komma durch ${q(';')}.`, () => '<identifier> expected');
  def('else-ohne-if', 'else ohne if', () => `Zu diesem ${q('else')} gibt es kein passendes ${q('if')}.`,
    () => `Häufige Ursachen: ein Semikolon direkt nach ${q('if (…)')} oder fehlende geschweifte Klammern ${q('{ }')} um mehrere Anweisungen im if-Teil.`, () => "'else' without 'if'");
  def('case-ausserhalb', 'case außerhalb von switch', (p) => `${q(p.wort)} darf nur in einem ${q('switch')} stehen.`, () => null, () => 'orphaned ' + 'case');
  def('methode-in-methode', 'Methode in einer Methode', () => 'Hier beginnt eine neue Methode – aber die vorherige Methode ist noch nicht zu Ende.',
    () => `Vermutlich fehlt weiter oben eine schließende ${q('}')}. Jede Methode muss mit ${q('}')} beendet werden, bevor die nächste beginnt.`, () => 'illegal start of expression');
  def('modifizierer-in-methode', 'Modifizierer in einer Methode', (p) => `${q(p.wort)} darf nicht innerhalb einer Methode stehen.`, () => `Lokale Variablen haben kein ${q('public')}/${q('private')}/${q('static')}. Lösche das Wort – oder fehlt weiter oben eine ${q('}')}?`, () => 'illegal start of expression');
  def('bedingung-klammern', 'Klammern um die Bedingung fehlen', (p) => `Nach ${q(p.wort)} muss die Bedingung in runden Klammern stehen.`, (p) => `Schreibe ${q(p.wort + ' (x > 5)')} statt ${q(p.wort + ' x > 5')}.`, () => "'(' expected");
  def('for-kommas', 'Kommas statt Semikolons in for', () => `Im Kopf der for-Schleife werden die drei Teile mit Semikolons getrennt, nicht mit Kommas.`,
    () => `Richtig: ${q('for (int i = 0; i < 10; i++)')}.`, () => "';' expected");
  def('for-semikolon-fehlt', 'Teil fehlt in for', () => 'Der Kopf der for-Schleife braucht drei Teile, getrennt durch zwei Semikolons.', () => `Richtig: ${q('for (Start; Bedingung; Schritt)')}, z. B. ${q('for (int i = 0; i < 10; i++)')}.`, () => "';' expected");
  def('try-ohne-catch', 'try ohne catch', () => `Ein ${q('try')}-Block braucht mindestens einen ${q('catch')}- oder ${q('finally')}-Block.`, () => null, () => "'try' without 'catch', 'finally' or resource declarations");
  def('case-erwartet', 'case erwartet', (p) => `In einem switch muss jeder Abschnitt mit ${q('case')} oder ${q('default')} beginnen, gefunden: ${p.gefunden}.`, () => null, () => "orphaned statement");
  def('switch-gemischt', 'switch-Formen gemischt', () => `In einem switch darfst du ${q('case …:')} und ${q('case … ->')} nicht mischen.`, () => 'Entscheide dich für eine Form.', () => 'different case kinds used in the switch');
  def('index-fehlt', 'Index fehlt', () => `In den eckigen Klammern ${q('[ ]')} fehlt der Index.`, () => `Beispiel: ${q('zahlen[0]')}.`, () => 'illegal start of expression');
  def('argument-fehlt', 'Argument fehlt', () => 'Nach dem Komma fehlt ein Argument.', () => null, () => 'illegal start of expression');
  def('operator-fehlt', 'Operator fehlt', (p) => `Zwischen zwei Werten fehlt ein Operator (gefunden: ${p.gefunden}).`, () => `Willst du Text und Variable verbinden? Dann brauchst du ein ${q('+')}: ${q('"Ergebnis: " + x')}.`, () => "')' expected");
  def('typ-im-ausdruck', 'Typ an falscher Stelle', (p) => `${q(p.typ)} ist ein Datentyp und kein Wert.`, () => 'Typen schreibt man nur bei der Deklaration einer Variablen, nicht bei ihrer Verwendung.', () => "'.class' expected");
  def('ausdruck-erwartet', 'Ausdruck erwartet', (p) => `Hier wird ein Wert oder Ausdruck erwartet, gefunden: ${p.gefunden}.`, () => null, () => 'illegal start of expression');
  def('arrayinit-falsch', 'Array-Werte an falscher Stelle', () => `${q('{1, 2, 3}')} darf nur direkt bei der Deklaration stehen.`, () => `Schreibe sonst ${q('new int[] {1, 2, 3}')}.`, () => 'illegal start of expression');
  def('array-dimension', 'Array-Größen falsch', () => 'Die Größen eines mehrdimensionalen Arrays müssen von links nach rechts angegeben werden.', () => `Beispiel: ${q('new int[3][]')} oder ${q('new int[3][4]')}.`, () => "']' expected");
  def('array-groesse-fehlt', 'Array-Größe fehlt', () => 'Beim Erzeugen eines Arrays muss die Größe angegeben werden.', () => `Beispiel: ${q('new int[10]')} oder mit Werten ${q('new int[] {1, 2, 3}')}.`, () => 'array dimension missing');
  def('array-groesse-und-init', 'Größe und Werte gleichzeitig', () => 'Gib entweder die Größe oder die Werte an – nicht beides.', () => `${q('new int[] {1, 2, 3}')} – die Größe ergibt sich aus den Werten.`, () => "';' expected");
  def('new-klammern', 'Klammern nach new fehlen', (p) => `Nach ${q('new ' + p.klasse)} fehlen die runden Klammern.`, (p) => `Schreibe ${q('new ' + p.klasse + '()')}.`, () => "'(' or '[' expected");

  // ======================= Processing =======================
  def('processing-gemischt', 'Statischer und aktiver Modus gemischt', (p) => `Hier steht eine Anweisung außerhalb einer Funktion, aber es gibt auch Funktionen wie ${q(p.methode + '()')}.`,
    () => `Entweder schreibst du alles ohne Funktionen untereinander – oder alle Anweisungen kommen in ${q('setup()')} bzw. ${q('draw()')}. Globale Variablen (z. B. ${q('float x = 0;')}) dürfen oben stehen.`,
    () => 'It looks like you’re mixing "active" and "static" modes.');

  // ======================= Klassen & Struktur =======================
  def('import-static', 'Statischer Import', () => 'Statische Imports werden ignoriert.', () => null, null);
  def('import-nicht-unterstuetzt', 'Klasse nicht verfügbar', (p) => `Die Klasse ${q(p.name)} gibt es in Java, aber das Java-Labor kennt sie (noch) nicht.`, () => null, null);
  def('import-unbekannt', 'Unbekannter import', (p) => `${q(p.name)} gibt es nicht.`, () => `Prüfe die Schreibweise, z. B. ${q('import java.util.Scanner;')}.`, (p) => `package ${p.name.slice(0, p.name.lastIndexOf('.'))} does not exist`);
  def('import-fehlt', 'import fehlt', (p) => `Die Klasse ${q(p.klasse)} liegt im Paket ${q(p.paket)} und muss importiert werden.`,
    (p) => `Schreibe ganz oben in die Datei: ${q('import ' + p.paket + '.' + p.klasse + ';')}`, (p) => `cannot find symbol\n  symbol: class ${p.klasse}`);
  def('klasse-doppelt', 'Klasse doppelt', (p) => `Es gibt schon eine Klasse ${q(p.name)}.`, () => 'Jeder Klassenname darf nur einmal vorkommen.', (p) => `duplicate class: ${p.name}`);
  def('extends-interface', 'extends mit Interface', (p) => `${q(p.name)} ist ein Interface. Von Interfaces erbt man nicht mit ${q('extends')}.`, (p) => `Schreibe ${q('implements ' + p.name)}.`, () => 'no interface expected here');
  def('extends-final', 'Erben nicht möglich', (p) => `Von ${q(p.name)} kann man nicht erben (die Klasse ist final).`, () => null, (p) => `cannot inherit from final ${p.name}`);
  def('implements-klasse', 'implements mit Klasse', (p) => `${q(p.name)} ist eine Klasse, kein Interface.`, (p) => `Von Klassen erbt man mit ${q('extends ' + p.name)}.`, () => 'interface expected here');
  def('interface-extends-klasse', 'Interface erbt von Klasse', (p) => `Ein Interface kann nur von anderen Interfaces erben, ${q(p.name)} ist eine Klasse.`, () => null, () => 'interface expected here');
  def('vererbung-zyklus', 'Vererbung im Kreis', (p) => `Die Klasse ${q(p.name)} erbt (über Umwege) von sich selbst.`, () => 'Prüfe die extends-Angaben.', () => 'cyclic inheritance');
  def('feld-doppelt', 'Attribut doppelt', (p) => `Das Attribut ${q(p.name)} gibt es in dieser Klasse schon.`, () => 'Jeder Attributname darf nur einmal vorkommen.', (p) => `variable ${p.name} is already defined`);
  def('varargs-position', 'Varargs nicht am Ende', () => `${q('...')} ist nur beim letzten Parameter erlaubt.`, () => null, () => 'varargs parameter must be the last parameter');
  def('abstrakt-in-konkreter-klasse', 'Abstrakte Methode in normaler Klasse', (p) => `Die Methode ${q(p.name)} ist abstract, aber die Klasse ${q(p.klasse)} nicht.`, (p) => `Schreibe ${q('abstract class ' + p.klasse)} – oder gib der Methode einen Rumpf.`, () => 'class is not abstract');
  def('abstrakt-mit-rumpf', 'Abstrakte Methode mit Rumpf', (p) => `Die abstrakte Methode ${q(p.name)} darf keinen Rumpf haben.`, () => `Ersetze ${q('{ … }')} durch ${q(';')} oder lösche ${q('abstract')}.`, () => 'abstract methods cannot have a body');
  def('konstruktor-interface', 'Konstruktor im Interface', () => 'Interfaces haben keine Konstruktoren.', () => null, () => 'interface expected');
  def('konstruktor-doppelt', 'Konstruktor doppelt', (p) => `Einen Konstruktor mit genau diesen Parametertypen gibt es in ${q(p.klasse)} schon.`, () => 'Überladene Konstruktoren müssen sich in den Parametertypen unterscheiden.', () => 'constructor is already defined');
  def('methode-doppelt', 'Methode doppelt', (p) => `Die Methode ${q(p.name + '(' + p.params + ')')} gibt es schon.`, () => 'Gleichnamige Methoden müssen sich in den Parametertypen unterscheiden (nicht nur im Rückgabetyp).', (p) => `method ${p.name}(${p.params}) is already defined`);
  def('methode-wie-klasse', 'Konstruktor mit Rückgabetyp?', (p) => `Die Methode ${q(p.name)} heißt wie die Klasse. Wolltest du einen Konstruktor schreiben?`, () => `Konstruktoren haben KEINEN Rückgabetyp – lösche ${q('void')}.`, null);
  def('override-falsch', '@Override ohne Überschreiben', (p) => `${q(p.name)} überschreibt keine Methode einer Oberklasse.`, (p) => p.vorschlag ? `Meintest du ${q(p.vorschlag)}? Name und Parameter müssen genau übereinstimmen.` : 'Name und Parametertypen müssen genau wie in der Oberklasse sein.', () => 'method does not override or implement a method from a supertype');
  def('zugriff-schwaecher', 'Sichtbarkeit verringert', (p) => `${q(p.name)} ist in ${q(p.klasse)} ${p.war}, hier aber ${p.ist}. Beim Überschreiben darf man die Sichtbarkeit nicht verringern.`, () => `Schreibe ${q('public')} vor die Methode.`, (p) => `attempting to assign weaker access privileges; was ${p.war}`);
  def('override-static', 'static beim Überschreiben', (p) => `${q(p.name)}: Eine static-Methode kann keine normale Methode überschreiben (und umgekehrt).`, () => null, () => 'overriding method is static');
  def('override-rueckgabe', 'Falscher Rückgabetyp beim Überschreiben', (p) => `${q(p.name)} muss ${q(p.war)} zurückgeben (wie in der Oberklasse), nicht ${q(p.ist)}.`, () => null, () => 'return type is not compatible');
  def('abstrakte-methode-fehlt', 'Methode fehlt', (p) => `Die Klasse ${q(p.klasse)} muss die Methode ${q(p.methode)} aus ${q(p.von)} implementieren.`,
    (p) => `Ergänze ${q('public … ' + p.methode + ' { … }')} – oder mache die Klasse ${q('abstract')}.`, (p) => `${p.klasse} is not abstract and does not override abstract method ${p.methode} in ${p.von}`);
  def('generics-primitiv', 'Primitiver Typ in <>', (p) => `In spitzen Klammern dürfen keine primitiven Typen wie ${q(p.typ)} stehen.`, (p) => `Nimm die Wrapper-Klasse: ${q(p.wrapper)}, z. B. ${q('ArrayList<' + p.wrapper + '>')}.`, () => 'unexpected type\n  required: reference\n  found: ' + 'primitive');
  def('generics-anzahl', 'Falsche Anzahl Typparameter', (p) => `${q(p.klasse)} braucht ${p.anzahl} Typ(en) in den spitzen Klammern.`, () => null, () => 'wrong number of type arguments');
  def('typ-unbekannt', 'Unbekannter Typ', (p) => `Den Typ ${q(p.name)} kennt Java nicht.`, (p) => p.vorschlag ? `Meintest du ${q(p.vorschlag)}? Achte auf Groß-/Kleinschreibung.` : 'Prüfe die Schreibweise. Ist es eine eigene Klasse? Dann muss sie auch definiert sein.', (p) => `cannot find symbol\n  symbol: class ${p.name}`);
  def('typ-unbekannt-folge', 'Unbekannter Typ', (p) => `Auch hier: ${q(p.name)} ist unbekannt.`, () => null, (p) => `cannot find symbol\n  symbol: class ${p.name}`);
  def('final-feld-ohne-wert', 'final ohne Wert', (p) => `Das final-Attribut ${q(p.name)} bekommt nie einen Wert.`, () => 'Gib ihm direkt einen Wert oder setze ihn im Konstruktor.', (p) => `variable ${p.name} not initialized in the default constructor`);
  def('super-konstruktor-fehlt', 'Konstruktor der Oberklasse fehlt', (p) => `${q(p.ober)} hat keinen Konstruktor ohne Parameter. Deshalb muss ${q(p.klasse)} ausdrücklich einen Konstruktor der Oberklasse aufrufen.`,
    () => `Schreibe als erste Zeile im Konstruktor ${q('super(…);')} mit den passenden Werten.`, (p) => `constructor ${p.ober} in class ${p.ober} cannot be applied to given types`);
  def('main-fehlt', 'main-Methode fehlt', () => 'Das Programm hat keine main-Methode – Java weiß nicht, wo es starten soll.',
    () => `Ergänze in der Klasse: ${q('public static void main(String[] args) { … }')}`, () => 'error: no main method found');
  def('main-falsch', 'main-Methode falsch', () => 'Es gibt eine Methode main, aber sie hat nicht die richtige Form.', () => `Richtig: ${q('public static void main(String[] args)')} – genau so geschrieben (main klein).`, () => 'error: no main method found');

  // ======================= Variablen & Namen =======================
  def('symbol-unbekannt', 'Unbekannter Name', (p) => `${q(p.name)} kennt Java an dieser Stelle nicht.`,
    (p) => {
      if (p.vorschlag) return `Meintest du ${q(p.vorschlag)}? Achte auf Groß-/Kleinschreibung und Tippfehler.`;
      if (p.spaeter && !p.anderer) return `${q(p.name)} wird erst in Zeile ${p.spaeter} deklariert. Eine Variable muss vor ihrer Verwendung deklariert werden.`;
      if (p.spaeter && p.anderer) return `${q(p.name)} wurde in Zeile ${p.spaeter} deklariert – aber in einem anderen Block ${q('{ }')}. Eine Variable gilt nur in dem Block, in dem sie deklariert wurde.`;
      return `Hast du die Variable deklariert (z. B. ${q('int ' + p.name + ' = 0;')})? Oder soll es ein Text sein? Dann gehört er in Anführungszeichen: ${q('"' + p.name + '"')}.`;
    }, (p) => `cannot find symbol\n  symbol: variable ${p.name}`);
  def('symbol-unbekannt-folge', 'Unbekannter Name', (p) => `Auch hier: ${q(p.name)} ist unbekannt.`, () => null, (p) => `cannot find symbol\n  symbol: variable ${p.name}`);
  def('variable-doppelt', 'Variable doppelt deklariert', (p) => `Es gibt schon eine Variable ${q(p.name)} (Zeile ${p.zeile}).`,
    (p) => `Wenn du den Wert ändern willst, lass den Typ weg: ${q(p.name + ' = …;')}. Sonst wähle einen anderen Namen.`, (p) => `variable ${p.name} is already defined in method`);
  def('parameter-doppelt', 'Parameter doppelt', (p) => `Der Parameter ${q(p.name)} kommt mehrfach vor.`, () => null, (p) => `variable ${p.name} is already defined`);
  def('nicht-initialisiert', 'Variable hat keinen Wert', (p) => `Die Variable ${q(p.name)} wird gelesen, bevor sie sicher einen Wert bekommen hat.`,
    (p) => `Gib ihr bei der Deklaration einen Startwert, z. B. ${q(p.name + ' = 0')}. Achtung: Ein Wert, der nur in einem if-Zweig oder in einer Schleife gesetzt wird, reicht Java nicht.`, (p) => `variable ${p.name} might not have been initialized`);
  def('statischer-kontext-feld', 'Attribut im static-Bereich', (p) => `${q(p.name)} ist ein Objekt-Attribut, aber ${q(p.methode)} ist ${q('static')}. Eine static-Methode gehört zur Klasse, nicht zu einem Objekt.`,
    (p) => `Entweder ${q(p.name)} auch ${q('static')} machen – oder ein Objekt erzeugen: ${q(p.klasse + ' obj = new ' + p.klasse + '();')} und dann ${q('obj.' + p.name)}.`, (p) => `non-static variable ${p.name} cannot be referenced from a static context`);
  def('klasse-als-wert', 'Klasse statt Wert', (p) => `${q(p.name)} ist eine Klasse und kein Wert.`, () => 'Meintest du eine Variable oder ein Objekt dieser Klasse?', (p) => `cannot find symbol\n  symbol: variable ${p.name}`);
  def('this-statisch', 'this in static-Methode', () => `${q('this')} gibt es in static-Methoden nicht – es gibt dort kein „aktuelles Objekt“.`, () => null, () => 'non-static variable this cannot be referenced from a static context');
  def('privat-feld', 'Privates Attribut', (p) => `${q(p.name)} ist in ${q(p.klasse)} ${q('private')} – von außen kommt man nicht heran (Datenkapselung).`,
    (p) => `Nutze eine get-Methode, z. B. ${q('get' + cap(p.name) + '()')}, oder greife innerhalb der Klasse ${q(p.klasse)} darauf zu.`, (p) => `${p.name} has private access in ${p.klasse}`);
  def('privat-methode', 'Private Methode', (p) => `${q(p.name)} ist in ${q(p.klasse)} ${q('private')} und von außen nicht aufrufbar.`, () => null, (p) => `${p.name} has private access in ${p.klasse}`);
  def('final-zuweisung', 'Wert ist final', (p) => `${q(p.name)} ist ${q('final')} (konstant) und darf nicht verändert werden.`, () => `Entferne ${q('final')}, wenn sich der Wert ändern soll.`, (p) => `cannot assign a value to final variable ${p.name}`);

  // ======================= Felder & Methoden =======================
  def('feld-unbekannt', 'Unbekanntes Attribut', (p) => `Der Typ ${q(p.typ)} hat kein Attribut ${q(p.name)}.`, (p) => p.vorschlag ? `Meintest du ${q(p.vorschlag)}?` : null, (p) => `cannot find symbol\n  symbol: variable ${p.name}`);
  def('feld-unbekannt-klasse', 'Unbekanntes Attribut', (p) => `Die Klasse ${q(p.klasse)} hat kein Attribut ${q(p.name)}.`, (p) => p.vorschlag ? `Meintest du ${q(p.vorschlag)}?` : null, (p) => `cannot find symbol\n  symbol: variable ${p.name}`);
  def('methode-ohne-klammern', 'Klammern fehlen', (p) => `${q(p.name)} ist eine Methode. Methoden ruft man mit runden Klammern auf.`, (p) => `Schreibe ${q(p.name + '()')}.`, (p) => `cannot find symbol\n  symbol: variable ${p.name}`);
  def('feld-mit-klammern', 'Klammern zu viel', (p) => `${q(p.name)} ist ein Attribut, keine Methode.`, (p) => `Schreibe ${q(p.name)} ohne Klammern.`, (p) => `cannot find symbol\n  symbol: method ${p.name}()`);
  def('instanzfeld-statisch', 'Attribut über Klassennamen', (p) => `${q(p.name)} gehört zu einzelnen Objekten von ${q(p.klasse)}, nicht zur Klasse selbst.`, () => `Greife über ein Objekt darauf zu, z. B. ${q('obj.' + 'name')}.`, (p) => `non-static variable ${p.name} cannot be referenced from a static context`);
  def('array-kein-feld', 'Arrays haben nur length', (p) => `Arrays haben kein Attribut ${q(p.name)}. Das einzige Attribut eines Arrays ist ${q('length')}.`, () => null, (p) => `cannot find symbol\n  symbol: variable ${p.name}`);
  def('array-size', 'size bei Arrays', () => `Bei Arrays heißt es ${q('length')} (ohne Klammern). ${q('size()')} gibt es nur bei Listen wie ArrayList.`, () => `Schreibe ${q('meinArray.length')}.`, () => 'cannot find symbol\n  symbol: method size()');
  def('array-length-klammern', 'length bei Arrays ohne Klammern', () => `Bei Arrays ist ${q('length')} ein Attribut, keine Methode – also ohne Klammern.`,
    () => `Schreibe ${q('meinArray.length')}. (Bei Strings ist es dagegen die Methode ${q('text.length()')}, bei Listen ${q('liste.size()')}.)`, () => 'cannot find symbol\n  symbol: method length()');
  def('array-methode', 'Methode bei Array', (p) => `Arrays haben keine Methode ${q(p.name)}.`, () => `Für Hilfsfunktionen gibt es die Klasse ${q('Arrays')}, z. B. ${q('Arrays.toString(a)')} oder ${q('Arrays.sort(a)')}.`, (p) => `cannot find symbol\n  symbol: method ${p.name}`);
  def('primitiv-punkt', 'Punkt bei primitivem Typ', (p) => `${q(p.ausdruck)} ist vom Typ ${q(p.typ)} – primitive Typen haben keine Methoden oder Attribute (${q(p.name)}).`,
    (p) => p.typ === 'char' ? `Für Zeichen gibt es Hilfsmethoden in ${q('Character')}, z. B. ${q('Character.isDigit(c)')}.` : (p.typ === 'int' || p.typ === 'double') ? `Willst du die Zahl als Text? ${q('String.valueOf(' + p.ausdruck + ')')}.` : null, (p) => `${p.typ} cannot be dereferenced`);
  def('primitiv-equals', 'equals bei primitivem Typ', (p) => `${q(p.ausdruck)} ist ein ${q(p.typ)}. Primitive Werte haben keine Methode ${q('equals')}.`, () => `Vergleiche primitive Werte mit ${q('==')}.`, (p) => `${p.typ} cannot be dereferenced`);
  def('null-punkt', 'Punkt nach null', () => `Auf ${q('null')} kann man keine Methoden aufrufen.`, () => null, () => '<null> cannot be dereferenced');
  def('void-punkt', 'Methode liefert nichts', (p) => `${q(p.methode)} liefert nichts zurück (void) – darauf kann man keine weitere Methode aufrufen.`, () => null, () => 'void cannot be dereferenced');
  def('methode-unbekannt', 'Unbekannte Methode', (p) => `${q(p.typ)} hat keine Methode ${q(p.name)}.`, (p) => p.vorschlag ? `Meintest du ${q(p.vorschlag)}?` : 'Prüfe die Schreibweise (Groß-/Kleinschreibung!).', (p) => `cannot find symbol\n  symbol: method ${p.name}`);
  def('methode-unbekannt-hier', 'Unbekannte Methode', (p) => `Eine Methode ${q(p.name)} gibt es${p.klasse ? ' in der Klasse ' + q(p.klasse) : ''} nicht.`,
    (p) => p.tipp === 'system-out' ? `Ausgaben schreibt man mit ${q('System.out.' + p.name + '(…)')}.` : p.tipp === 'scanner' ? `${q(p.name)} gehört zu einem Scanner-Objekt: ${q('scanner.' + p.name + '()')}.` : p.tipp === 'math' ? `Mathematische Funktionen stehen in Math: ${q('Math.' + p.name + '(…)')}.` : p.vorschlag ? `Meintest du ${q(p.vorschlag)}?` : 'Prüfe die Schreibweise oder schreibe die Methode selbst.',
    (p) => `cannot find symbol\n  symbol: method ${p.name}`);
  def('statischer-kontext-methode', 'Methodenaufruf aus static-Methode', (p) => `${q(p.name + '()')} ist eine Objekt-Methode (ohne ${q('static')}), wird aber aus der static-Methode ${q(p.methode)} aufgerufen.`,
    (p) => `Mache ${q(p.name)} ebenfalls ${q('static')} – oder erzeuge ein Objekt und rufe sie darauf auf: ${q('new ' + p.klasse + '().' + p.name + '(…)')}.`, (p) => `non-static method ${p.name}() cannot be referenced from a static context`);
  def('instanzmethode-statisch', 'Objekt-Methode über Klassennamen', (p) => `${q(p.name)} ist keine static-Methode – man braucht ein Objekt von ${q(p.klasse)}, um sie aufzurufen.`,
    (p) => `Erzeuge zuerst ein Objekt: ${q(p.klasse + ' obj = new ' + p.klasse + '(…);')} und rufe dann ${q('obj.' + p.name + '(…)')} auf.`, (p) => `non-static method ${p.name}() cannot be referenced from a static context`);
  def('super-abstrakt', 'super ruft abstrakte Methode', (p) => `${q('super.' + p.name)} ist abstrakt und hat keinen Code.`, () => null, () => 'abstract method cannot be accessed directly');
  def('argumente-anzahl', 'Falsche Anzahl an Argumenten', (p) => `${q(p.name)} wird mit ${p.anzahl === 0 ? 'keinem Argument' : p.anzahl === 1 ? '1 Argument' : p.anzahl + ' Argumenten'} aufgerufen${p.anzahl ? ' (' + p.gegeben + ')' : ''}, passt aber nicht zu: ${p.varianten.map(q).join(', ')}.`,
    () => 'Anzahl und Reihenfolge der Argumente müssen zu den Parametern passen.', (p) => `method ${p.name} cannot be applied to given types;\n  required: …\n  found: ${p.gegeben}`);
  def('konstruktor-argumente-anzahl', 'Konstruktor passt nicht', (p) => `Den Konstruktor ${q(p.name)} gibt es nicht mit ${p.anzahl === 0 ? 'keinem Argument' : p.anzahl + ' Argument(en)'}. Vorhanden: ${p.varianten.map(q).join(', ')}.`,
    () => 'Übergib genau die Werte, die ein Konstruktor erwartet – oder schreibe einen passenden Konstruktor.', (p) => `constructor ${p.name} in class ${p.name} cannot be applied to given types;\n  found: ${p.gegeben}`);
  def('argument-typ', 'Argument hat falschen Typ', (p) => `Das ${p.pos}. Argument von ${q(p.name)} hat den Typ ${q(p.typ)}, erwartet wird ${q(p.erwartet)}.`,
    (p) => p.tipp === 'parse' ? `Text in Zahl umwandeln: ${q('Integer.parseInt(text)')} bzw. ${q('Double.parseDouble(text)')}.` : p.tipp === 'string' ? `Zahl in Text umwandeln: ${q('String.valueOf(x)')} oder ${q('"" + x')}.` : p.tipp === 'cast' ? `Umwandeln mit einem Cast, z. B. ${q('(' + p.erwartet + ') wert')} – dabei können Nachkommastellen verloren gehen.` : null,
    (p) => `incompatible types: ${p.typ} cannot be converted to ${p.erwartet}`);
  def('konstruktor-argument-typ', 'Argument hat falschen Typ', (p) => `Das ${p.pos}. Argument für ${q('new ' + p.name + '(…)')} hat den Typ ${q(p.typ)}, erwartet wird ${q(p.erwartet)}.`, () => null, (p) => `incompatible types: ${p.typ} cannot be converted to ${p.erwartet}`);
  def('argumente-typ', 'Argumente passen nicht', (p) => `Die Argumente (${p.gegeben}) passen zu keiner Variante von ${q(p.name)}: ${p.varianten.map(q).join(', ')}.`, () => null, (p) => `no suitable method found for ${p.name}(${p.gegeben})`);
  def('konstruktor-argumente-typ', 'Argumente passen nicht', (p) => `Die Argumente (${p.gegeben}) passen zu keinem Konstruktor von ${q(p.name)}: ${p.varianten.map(q).join(', ')}.`, () => null, (p) => `no suitable constructor found for ${p.name}(${p.gegeben})`);

  // ======================= Objekte =======================
  def('new-primitiv', 'new bei primitivem Typ', (p) => `Von ${q(p.typ)} kann man mit new kein Objekt erzeugen.`, () => null, () => "'[' expected");
  def('interface-instanz', 'Objekt von Interface', (p) => `${q(p.name)} ist ein Interface – davon kann man keine Objekte erzeugen.`, (p) => p.vorschlag ? `Nimm eine Klasse, die es implementiert: ${q('new ' + p.vorschlag + '<>()')}.` : 'Nimm eine Klasse, die das Interface implementiert.', (p) => `${p.name} is abstract; cannot be instantiated`);
  def('abstrakt-instanz', 'Objekt von abstrakter Klasse', (p) => `${q(p.name)} ist abstrakt – davon kann man keine Objekte erzeugen.`, () => 'Erzeuge ein Objekt einer (nicht abstrakten) Unterklasse.', (p) => `${p.name} is abstract; cannot be instantiated`);
  def('enum-instanz', 'Objekt von enum', (p) => `Von einem enum wie ${q(p.name)} kann man mit new keine Objekte erzeugen.`, (p) => `Nutze die Konstanten, z. B. ${q(p.name + '.KONSTANTE')}.`, () => 'enum classes may not be instantiated');
  def('kein-konstruktor', 'Keine Objekte möglich', (p) => `Von ${q(p.name)} erzeugt man keine Objekte – die Methoden ruft man direkt über den Klassennamen auf.`, (p) => `Beispiel: ${q(p.name + '.methode(…)')}.`, (p) => `${p.name}() has private access`);
  def('konstruktoraufruf-position', 'this(…)/super(…) an falscher Stelle', (p) => `${q(p.wort + '(…)')} darf nur als allererste Anweisung in einem Konstruktor stehen.`, () => null, () => `call to ${'this/super'} must be first statement in constructor`);

  // ======================= Arrays =======================
  def('array-groesse-typ', 'Array-Größe muss int sein', (p) => `Die Größe eines Arrays muss eine ganze Zahl (int) sein, nicht ${q(p.typ)}.`, () => null, (p) => `incompatible types: ${p.typ} cannot be converted to int`);
  def('generisches-array', 'Array mit Generics', () => `Arrays mit Typparametern (z. B. ${q('new ArrayList<Integer>[5]')}) sind nicht erlaubt.`, () => null, () => 'generic array creation');
  def('index-typ', 'Index muss int sein', (p) => `Ein Array-Index muss eine ganze Zahl sein, nicht ${q(p.typ)}.`, () => `Bei Kommazahlen umwandeln: ${q('(int) wert')}.`, (p) => `incompatible types: ${p.typ} cannot be converted to int`);
  def('string-index', 'Eckige Klammern bei String', (p) => `${q(p.name)} ist ein String. Auf einzelne Zeichen greift man nicht mit ${q('[ ]')} zu.`, (p) => `Schreibe ${q(p.name + '.charAt(' + p.index + ')')}.`, () => 'array required, but String found');
  def('liste-index', 'Eckige Klammern bei Liste', (p) => `${q(p.name)} ist eine Liste. Auf Elemente greift man nicht mit ${q('[ ]')} zu.`, (p) => `Schreibe ${q(p.name + '.get(' + p.index + ')')}.`, () => 'array required, but ArrayList found');
  def('kein-array', 'Kein Array', (p) => `Der Wert hat den Typ ${q(p.typ)} – eckige Klammern ${q('[ ]')} gehen nur bei Arrays.`, () => null, (p) => `array required, but ${p.typ} found`);
  def('arrayinit-kein-array', 'Array-Werte für Nicht-Array', (p) => `${q('{ … }')} kann nur für Arrays verwendet werden, nicht für ${q(p.typ)}.`, () => null, () => 'illegal initializer');

  // ======================= Typen =======================
  def('typ-inkompatibel', 'Typen passen nicht', (p) => `Ein Wert vom Typ ${q(p.von)} kann nicht als ${q(p.nach)} gespeichert werden.`, () => null, (p) => `incompatible types: ${p.von} cannot be converted to ${p.nach}`);
  def('verlust-umwandlung', 'Möglicher Genauigkeitsverlust', (p) => `${q(p.von)} passt nicht verlustfrei in ${q(p.nach)}${p.von === 'double' || p.von === 'float' ? ' – die Nachkommastellen würden verloren gehen' : ' – der Wertebereich ist zu klein'}.`,
    (p) => p.processing && p.nach === 'int' && (p.von === 'float' || p.von === 'double') ? `Wandle um mit ${q('int(' + (p.ausdruck || 'wert') + ')')} – die Nachkommastellen werden abgeschnitten. Oder nimm für die Variable ${q('float')}.`
      : `Wenn das Absicht ist, wandle ausdrücklich um (Cast): ${q('(' + p.nach + ') ' + (p.ausdruck || 'wert'))}. ${p.von === 'double' ? `Oder ändere den Typ der Variablen auf ${q('double')}.` : ''}`, (p) => `incompatible types: possible lossy conversion from ${p.von} to ${p.nach}`);
  def('verlust-round', 'Math.round liefert long', () => `${q('Math.round(double)')} liefert eine ${q('long')}-Zahl, keine ${q('int')}-Zahl.`, () => `Schreibe ${q('(int) Math.round(x)')}.`, (p) => `incompatible types: possible lossy conversion from long to ${p.nach}`);
  def('string-zu-zahl', 'Text ist keine Zahl', (p) => `Ein Text (String) kann nicht direkt als ${q(p.nach)} gespeichert werden – auch wenn er Ziffern enthält.`, (p) => `Wandle um mit ${q(p.parse + '(text)')}.`, (p) => `incompatible types: String cannot be converted to ${p.nach}`);
  def('string-zu-char', 'String statt char', () => `Ein String (doppelte Anführungszeichen) ist kein einzelnes Zeichen (char).`, () => `Für ein Zeichen nimm einfache Anführungszeichen: ${q("'a'")} – oder ${q('text.charAt(0)')}.`, () => 'incompatible types: String cannot be converted to char');
  def('char-zu-string', 'char statt String', () => `Ein einzelnes Zeichen (char) ist kein String.`, () => `Schreibe ${q('"a"')} (doppelte Anführungszeichen) oder wandle um: ${q('String.valueOf(c)')}.`, () => 'incompatible types: char cannot be converted to String');
  def('zahl-zu-string', 'Zahl statt Text', (p) => `Eine Zahl (${q(p.von)}) ist kein Text (String).`, () => `Wandle um mit ${q('String.valueOf(zahl)')} oder ${q('"" + zahl')}.`, (p) => `incompatible types: ${p.von} cannot be converted to String`);
  def('typ-zu-boolean', 'Kein Wahrheitswert', (p) => `Ein ${q(p.von)} ist kein Wahrheitswert (boolean). In Java ist 0 nicht false und 1 nicht true.`, () => `Formuliere einen Vergleich, z. B. ${q('x != 0')}.`, (p) => `incompatible types: ${p.von} cannot be converted to boolean`);
  def('null-primitiv', 'null bei primitivem Typ', (p) => `${q(p.nach)} ist ein primitiver Typ und kann nicht ${q('null')} sein.`, () => null, (p) => `incompatible types: <null> cannot be converted to ${p.nach}`);
  def('array-zu-wert', 'Array statt Einzelwert', (p) => `${q(p.von)} ist ein ganzes Array, erwartet wird ein einzelner Wert ${q(p.nach)}.`, () => `Greife auf ein Element zu, z. B. ${q('a[0]')}.`, (p) => `incompatible types: ${p.von} cannot be converted to ${p.nach}`);
  def('wert-zu-array', 'Einzelwert statt Array', (p) => `Erwartet wird ein Array ${q(p.nach)}, gegeben ist ${q(p.von)}.`, () => `Ein Array erzeugt man z. B. mit ${q('new int[5]')} oder ${q('{1, 2, 3}')}.`, (p) => `incompatible types: ${p.von} cannot be converted to ${p.nach}`);
  def('boxing-falsch', 'Wrapper-Typ passt nicht', (p) => `${q(p.von)} kann nicht automatisch zu ${q(p.nach)} werden.`, (p) => `Schreibe den Wert passend zu ${q(p.richtig)}, z. B. ${p.richtig === 'double' ? q('5.0') : p.richtig === 'long' ? q('5L') : q('(' + p.richtig + ') wert')}.`, (p) => `incompatible types: ${p.von} cannot be converted to ${p.nach}`);
  def('generics-inkompatibel', 'Typparameter passen nicht', (p) => `${q(p.von)} und ${q(p.nach)} passen nicht zusammen – die Typen in ${q('<>')} müssen gleich sein.`, () => null, (p) => `incompatible types: ${p.von} cannot be converted to ${p.nach}`);
  def('oberklasse-zu-unterklasse', 'Oberklasse zu Unterklasse', (p) => `Nicht jedes ${q(p.von)}-Objekt ist auch ein ${q(p.nach)}.`, (p) => `Wenn du sicher bist, dass es ein ${q(p.nach)} ist, caste: ${q('(' + p.nach + ') wert')}.`, (p) => `incompatible types: ${p.von} cannot be converted to ${p.nach}`);
  def('void-wert', 'Methode liefert nichts', (p) => `${p.methode ? q(p.methode) : 'Diese Methode'} ist ${q('void')} und liefert keinen Wert, mit dem man weiterarbeiten kann.`, () => `Soll die Methode etwas zurückgeben, braucht sie einen Rückgabetyp und ${q('return')}.`, () => "'void' type not allowed here");
  def('var-ohne-wert', 'var braucht einen Wert', (p) => `Bei ${q('var ' + p.name)} muss direkt ein Wert zugewiesen werden, damit Java den Typ erkennt.`, () => null, () => "cannot infer type for local variable");
  def('var-arrayinit', 'var mit { }', () => `${q('var')} funktioniert nicht mit ${q('{ … }')}.`, () => `Schreibe den Typ aus, z. B. ${q('int[] a = {1, 2};')}.`, () => 'cannot infer type for local variable');
  def('var-null', 'var mit null', () => `Aus ${q('null')} kann Java keinen Typ ableiten.`, () => null, () => 'cannot infer type for local variable');

  // ======================= Operatoren =======================
  def('operator-typen', 'Operator passt nicht zu den Typen', (p) => `${q(p.op)} kann man nicht auf ${q(p.links)} und ${q(p.rechts)} anwenden.`, () => null, (p) => `bad operand types for binary operator '${p.op}'`);
  def('operator-string', 'Rechnen mit Text', (p) => `Mit Texten (String) kann man nicht ${q(p.op)} rechnen.`, () => `Steht die Zahl in einem String? Wandle sie mit ${q('Integer.parseInt(text)')} um.`, (p) => `bad operand types for binary operator '${p.op}'`);
  def('operator-typ-einzeln', 'Operator passt nicht', (p) => `${q(p.op)} kann man nicht auf ${q(p.typ)} anwenden.`, () => null, (p) => `bad operand type ${p.typ} for unary operator '${p.op}'`);
  def('operator-logisch', 'Logischer Operator braucht Wahrheitswerte', (p) => `${q(p.op)} verknüpft zwei Wahrheitswerte (boolean), hier stehen ${q(p.links)} und ${q(p.rechts)}.`,
    () => `Jede Seite braucht einen vollständigen Vergleich: ${q('x > 0 && x < 10')} statt ${q('x > 0 && < 10')}.`, (p) => `bad operand types for binary operator '${p.op}'`);
  def('vergleich-string', 'Texte mit < oder > vergleichen', () => `Texte kann man nicht mit ${q('<')} oder ${q('>')} vergleichen.`, () => `Für alphabetischen Vergleich: ${q('a.compareTo(b) < 0')}.`, () => "bad operand types for binary operator '<'");
  def('vergleich-char-string', 'char mit String vergleichen', () => `Ein Zeichen (char) und ein Text (String) können nicht mit ${q('==')} verglichen werden.`, () => `Schreibe das Zeichen mit einfachen Anführungszeichen: ${q("c == 'a'")}.`, () => 'incomparable types: char and String');
  def('vergleich-typen', 'Vergleich nicht möglich', (p) => `${q(p.links)} und ${q(p.rechts)} kann man nicht miteinander vergleichen.`, () => null, (p) => `incomparable types: ${p.links} and ${p.rechts}`);
  def('zuweisung-statt-vergleich', '= statt ==', () => `In der Bedingung steht ein einfaches ${q('=')}. Das ist eine Zuweisung, kein Vergleich!`, () => `Für einen Vergleich schreibe ${q('==')}.`, () => 'incompatible types: int cannot be converted to boolean');
  def('bedingung-kein-boolean', 'Bedingung ist kein Wahrheitswert', (p) => `Die Bedingung bei ${q(p.wort)} hat den Typ ${q(p.typ)}, muss aber ${q('true')} oder ${q('false')} ergeben.`, () => `Formuliere einen Vergleich, z. B. ${q('x > 0')} oder ${q('x == 5')}.`, (p) => `incompatible types: ${p.typ} cannot be converted to boolean`);
  def('zuweisung-ziel', 'Zuweisung nicht möglich', (p) => `Links vom ${q('=')} muss eine Variable stehen – ${q(p.ausdruck)} ist keine.`, () => `Die Variable, die den Wert bekommt, steht links: ${q('x = 5;')} (nicht ${q('5 = x;')}).`, () => 'unexpected type\n  required: variable\n  found: value');
  def('update-ziel', '++/-- nicht möglich', (p) => `${q('++')} und ${q('--')} funktionieren nur bei Variablen, nicht bei ${q(p.ausdruck)}.`, () => null, () => 'unexpected type\n  required: variable\n  found: value');
  def('zuweisung-methode', 'Zuweisung an Methodenaufruf', (p) => `Einem Methodenaufruf (${q(p.name + '(…)')}) kann man nichts zuweisen.`, () => `Für Listen: ${q('liste.set(index, wert)')}. Sonst gibt es oft eine set-Methode.`, () => 'unexpected type\n  required: variable\n  found: value');
  def('length-zuweisung', 'length ist fest', () => 'Die Länge eines Arrays kann nicht geändert werden.', () => `Erzeuge ein neues, größeres Array (z. B. mit ${q('Arrays.copyOf')}) – oder nimm eine ArrayList.`, () => 'cannot assign a value to final variable length');
  def('cast-string-zahl', 'Text in Zahl casten', (p) => `Einen String kann man nicht mit einem Cast in ${q(p.nach)} umwandeln.`, (p) => `Nimm ${q(p.parse + '(text)')}.`, (p) => `incompatible types: String cannot be converted to ${p.nach}`);
  def('cast-zahl-string', 'Zahl in Text casten', () => 'Eine Zahl kann man nicht mit einem Cast in einen String umwandeln.', () => `Nimm ${q('String.valueOf(zahl)')} oder ${q('"" + zahl')}.`, (p) => `incompatible types: ${p.von} cannot be converted to String`);
  def('cast-unmoeglich', 'Cast nicht möglich', (p) => `${q(p.von)} kann nicht in ${q(p.nach)} umgewandelt werden.`, () => null, (p) => `incompatible types: ${p.von} cannot be converted to ${p.nach}`);
  def('instanceof-primitiv', 'instanceof bei primitivem Typ', (p) => `${q('instanceof')} funktioniert nur mit Objekten, nicht mit ${q(p.typ)}.`, () => null, () => 'unexpected type');
  def('instanceof-unmoeglich', 'instanceof immer false', (p) => `Ein ${q(p.von)} kann nie ein ${q(p.nach)} sein.`, () => null, (p) => `incompatible types: ${p.von} cannot be converted to ${p.nach}`);

  // ======================= Anweisungen =======================
  def('kein-statement', 'Keine Anweisung', () => 'Dieser Ausdruck berechnet nur einen Wert, macht aber nichts damit.', () => `Willst du ihn speichern (${q('x = …;')}) oder ausgeben (${q('System.out.println(…);')})?`, () => 'not a statement');
  def('kein-statement-vergleich', 'Vergleich statt Zuweisung', () => `${q('==')} vergleicht nur – das Ergebnis wird hier nicht verwendet.`, () => `Wolltest du einen Wert zuweisen? Dann schreibe ein einfaches ${q('=')}.`, () => 'not a statement');
  def('kein-statement-name', 'Keine Anweisung', (p) => `${p.name ? q(p.name) : 'Ein Name'} allein ist keine Anweisung.`, () => `Fehlen Klammern für einen Methodenaufruf, z. B. ${q('name();')}? Oder fehlt eine Zuweisung?`, () => 'not a statement');
  def('kein-statement-text', 'Text allein', () => 'Ein Text allein bewirkt nichts.', () => `Zum Ausgeben: ${q('System.out.println("…");')}`, () => 'not a statement');
  def('unerreichbar', 'Unerreichbarer Code', () => `Diese Anweisung kann nie ausgeführt werden, weil vorher ${q('return')}, ${q('break')}, ${q('continue')} oder ${q('throw')} steht (oder eine Endlosschleife).`,
    () => 'Lösche die Zeile oder verschiebe sie vor das return/break.', () => 'unreachable statement');
  def('return-fehlt', 'return fehlt', (p) => `Die Methode ${q(p.name)} soll einen ${q(p.typ)}-Wert zurückgeben, aber nicht jeder Weg endet mit ${q('return')}.`,
    () => `Achte darauf, dass auch nach if/else oder nach einer Schleife ein ${q('return …;')} kommt.`, () => 'missing return statement');
  def('return-wert-void', 'return mit Wert in void-Methode', (p) => `${q(p.name)} ist ${q('void')} und darf keinen Wert zurückgeben.`, (p) => `Soll ${q(p.name)} etwas zurückgeben, ersetze ${q('void')} durch den passenden Typ (z. B. ${q('int')}).`, () => 'incompatible types: unexpected return value');
  def('return-wert-konstruktor', 'return mit Wert im Konstruktor', () => 'Ein Konstruktor gibt nichts zurück.', () => null, () => 'incompatible types: unexpected return value');
  def('return-ohne-wert', 'return ohne Wert', (p) => `${q(p.name)} muss einen ${q(p.typ)}-Wert zurückgeben.`, () => `Schreibe ${q('return wert;')}.`, () => 'missing return value');
  def('return-in-initialisierer', 'return im Initialisierer', () => 'Hier ist kein return erlaubt.', () => null, () => 'return outside method');
  def('break-ausserhalb', 'break außerhalb einer Schleife', () => `${q('break')} geht nur in Schleifen oder in switch.`, () => null, () => 'break outside switch or loop');
  def('continue-ausserhalb', 'continue außerhalb einer Schleife', () => `${q('continue')} geht nur in Schleifen.`, () => null, () => 'continue outside of loop');
  def('label-unbekannt', 'Unbekannte Sprungmarke', (p) => `Die Marke ${q(p.label)} gibt es hier nicht.`, () => null, (p) => `undefined label: ${p.label}`);
  def('throw-typ', 'throw braucht eine Exception', (p) => `Mit throw kann man nur Exception-Objekte werfen, nicht ${q(p.typ)}.`, () => `Beispiel: ${q('throw new IllegalArgumentException("Fehler");')}`, (p) => `incompatible types: ${p.typ} cannot be converted to Throwable`);
  def('catch-typ', 'catch braucht eine Exception-Klasse', (p) => `${q(p.typ)} ist keine Exception.`, () => null, (p) => `incompatible types: ${p.typ} cannot be converted to Throwable`);
  def('yield-ausserhalb', 'yield außerhalb von switch', () => `${q('yield')} gibt es nur in switch-Ausdrücken.`, () => null, () => 'yield outside of switch expression');
  def('deklaration-als-zweig', 'Deklaration ohne Block', () => `Eine Variablendeklaration als einzige Anweisung nach if/else/while ergibt keinen Sinn – die Variable wäre sofort wieder weg.`, () => `Setze geschweifte Klammern ${q('{ }')} oder deklariere die Variable vorher.`, () => 'variable declaration not allowed here');
  def('foreach-string', 'for-each über String', () => 'Über einen String kann man nicht direkt mit for-each laufen.', () => `Nimm ${q('for (char c : text.toCharArray())')}.`, () => 'for-each not applicable to expression type');
  def('foreach-map', 'for-each über Map', () => 'Über eine Map kann man nicht direkt mit for-each laufen.', () => `Nimm ${q('map.keySet()')}, ${q('map.values()')} oder ${q('map.entrySet()')}.`, () => 'for-each not applicable to expression type');
  def('foreach-typ', 'for-each nicht möglich', (p) => `Über ${q(p.typ)} kann man nicht mit for-each laufen – nur über Arrays und Listen.`, () => null, () => 'for-each not applicable to expression type');
  def('foreach-elementtyp', 'Typ in for-each passt nicht', (p) => `Die Elemente haben den Typ ${q(p.elem)}, die Schleifenvariable aber ${q(p.typ)}.`, (p) => `Schreibe ${q('for (' + p.elem + ' x : …)')}.`, (p) => `incompatible types: ${p.elem} cannot be converted to ${p.typ}`);
  def('switch-typ', 'switch mit diesem Typ nicht möglich', (p) => `switch funktioniert nicht mit ${q(p.typ)}.`, () => `Erlaubt sind ${q('int')}, ${q('char')}, ${q('String')} und enums. Für Kommazahlen nimm if/else.`, (p) => `patterns in switch statements are a preview feature`);
  def('default-doppelt', 'default doppelt', () => 'Es gibt mehr als einen default-Fall.', () => null, () => 'duplicate default label');
  def('case-enum', 'Unbekannte enum-Konstante', (p) => `${q(p.name)} ist keine Konstante von ${q(p.enum)}.`, () => `Bei enums schreibt man im case nur den Namen der Konstante (ohne Klassennamen).`, () => 'an enum switch case label must be the unqualified name of an enumeration constant');
  def('case-nicht-konstant', 'case braucht einen festen Wert', () => 'Hinter case muss ein fester Wert stehen (z. B. eine Zahl oder ein Text), keine Variable.', () => 'Für Bedingungen mit Variablen nimm if/else.', () => 'constant expression required');
  def('case-typ', 'case-Wert passt nicht', (p) => `Der Wert hat den Typ ${q(p.typ)}, der switch prüft aber ${q(p.erwartet)}.`, () => null, (p) => `incompatible types: ${p.typ} cannot be converted to ${p.erwartet}`);
  def('case-doppelt', 'case doppelt', (p) => `Den Fall ${q(p.wert)} gibt es zweimal.`, () => null, () => 'duplicate case label');
  def('switch-ausdruck-default', 'default fehlt', () => 'Ein switch-Ausdruck muss für jeden Wert ein Ergebnis liefern.', () => `Ergänze ${q('default -> …;')}.`, () => 'the switch expression does not cover all possible input values');

  // ======================= Warnungen =======================
  def('leere-anweisung', 'Semikolon nach Bedingung?', (p) => `Direkt nach ${q(p.wort + ' (…)')} steht ein Semikolon. Damit ist der ${p.wort === 'if' ? 'if-Teil' : 'Schleifenrumpf'} leer${p.wort === 'if' ? '' : ' – das kann eine Endlosschleife sein'}!`,
    () => `Lösche das ${q(';')} hinter der runden Klammer.`, null);
  def('ergebnis-ungenutzt-string', 'Ergebnis wird nicht verwendet', (p) => `${q(p.methode + '()')} verändert den String nicht – Strings sind unveränderlich. Die Methode liefert einen NEUEN String, der hier verloren geht.`,
    (p) => `Speichere das Ergebnis: ${q(p.variable + ' = ' + p.variable + '.' + p.methode + '(…);')}`, null);
  def('ergebnis-ungenutzt', 'Ergebnis wird nicht verwendet', (p) => `${q(p.methode + '(…)')} berechnet einen Wert (${p.typ}), der hier nicht verwendet wird.`, () => `Speichere ihn in einer Variablen oder gib ihn aus.`, null);
  def('ganzzahldivision', 'Ganzzahldivision', (p) => `${q(p.links + ' / ' + p.rechts)} teilt zwei ganze Zahlen – das Ergebnis wird abgeschnitten (z. B. ${q('7 / 2')} ergibt ${q('3')}), bevor es in die Kommazahl kommt.`,
    (p) => `Für ein genaues Ergebnis: ${q('(double) ' + p.links + ' / ' + p.rechts)} oder ${q(p.links + ' / 2.0')}.`, null);
  def('division-null', 'Division durch 0', () => 'Hier wird durch 0 geteilt. Bei ganzen Zahlen stürzt das Programm dabei ab (ArithmeticException).', () => null, null);
  def('string-gleich', 'Strings mit == vergleichen', (p) => `${q('==')} prüft bei Strings, ob es dasselbe Objekt ist – nicht, ob der Text gleich ist. Das kann in echtem Java falsch ausgehen!`,
    (p) => `Schreibe ${q(p.nicht + p.links + '.equals(' + p.rechts + ')')}.`, null);
  def('wrapper-gleich', 'Wrapper-Objekte mit == vergleichen', () => `Bei Integer/Double-Objekten prüft ${q('==')} die Objekte, nicht die Werte (klappt nur bei kleinen Zahlen zufällig).`, (p) => `Schreibe ${q(p.links + '.equals(' + p.rechts + ')')}.`, null);
  def('fallthrough', 'break vergessen?', () => `Der vorige case endet ohne ${q('break')}. Das Programm läuft dann einfach in diesen case weiter.`, () => `Wenn das nicht gewollt ist, ergänze ${q('break;')} am Ende des vorigen case.`, null);
  def('selbstzuweisung', 'Zuweisung an sich selbst', (p) => `${q(p.name + ' = ' + p.name)} ändert nichts.`, () => null, null);
  def('selbstzuweisung-feld', 'this vergessen?', (p) => `${q(p.name + ' = ' + p.name)} weist den Parameter sich selbst zu – das Attribut ${q(p.name)} bleibt unverändert.`,
    (p) => `Mit ${q('this.' + p.name + ' = ' + p.name + ';')} meinst du das Attribut des Objekts.`, null);

  // ======================= Laufzeitfehler (Exceptions) =======================
  // Schlüssel = Name der Exception-Klasse; p = {info, message, …}
  const RT = {};
  const rt = (name, titel, text, tipp) => { RT[name] = { titel, text, tipp }; };
  rt('ArithmeticException', 'Division durch 0', (p) => `Das Programm hat eine ganze Zahl durch 0 geteilt${p.info && p.info.ausdruck ? ' (' + q(p.info.ausdruck) + ')' : ''}. Das ist mathematisch nicht definiert.`,
    () => `Prüfe vorher mit ${q('if (b != 0)')}. (Bei double-Werten gäbe es stattdessen Infinity.)`);
  rt('ArrayIndexOutOfBoundsException', 'Index außerhalb des Arrays', (p) => {
    const i = p.info || {};
    if (i.index === undefined) return 'Es wurde auf eine Stelle zugegriffen, die es im Array nicht gibt.';
    return `${q((i.name || 'array') + '[' + (i.indexExpr || i.index) + ']')}: Der Index ist ${q(i.index)}, das Array hat aber nur ${i.length} Element${i.length === 1 ? '' : 'e'} (gültige Indizes: ${i.length ? '0 bis ' + (i.length - 1) : 'keine'}).`;
  }, (p) => {
    const i = p.info || {};
    if (i.index === i.length) return `Der letzte Index ist immer ${q('length - 1')}. Steht in einer Schleife ${q('i <= ' + (i.name || 'a') + '.length')}? Richtig ist ${q('i < ' + (i.name || 'a') + '.length')}.`;
    if (i.index < 0) return 'Ein Index ist nie negativ – der erste Index ist 0.';
    return 'Prüfe, wie der Index berechnet wird.';
  });
  rt('StringIndexOutOfBoundsException', 'Position außerhalb des Textes', (p) => `Es wurde auf eine Position im Text zugegriffen, die es nicht gibt (${p.message}).`, () => `Die Positionen gehen von 0 bis ${q('text.length() - 1')}.`);
  rt('IndexOutOfBoundsException', 'Index außerhalb der Liste', (p) => `Es wurde auf eine Position in der Liste zugegriffen, die es nicht gibt (${p.message}).`, () => `Die Positionen gehen von 0 bis ${q('liste.size() - 1')}.`);
  rt('NullPointerException', 'Zugriff auf null', (p) => {
    const i = p.info || {};
    if (i.kind === 'unboxing') return 'Ein Wrapper-Objekt (z. B. Integer) war null und sollte als Zahl verwendet werden.';
    if (i.name) return `${q(i.name)} ist ${q('null')} – es gibt also gar kein Objekt, ${i.methode ? 'auf dem man ' + q(i.methode + '()') + ' aufrufen könnte' : 'auf das man zugreifen könnte'}.`;
    return 'Es wurde auf ein Objekt zugegriffen, das gar nicht existiert (null).';
  }, () => `Wurde das Objekt mit ${q('new')} erzeugt bzw. hat die Variable einen Wert bekommen? Bei Arrays von Objekten sind alle Elemente zuerst null.`);
  rt('NumberFormatException', 'Text ist keine Zahl', (p) => `Der Text konnte nicht in eine Zahl umgewandelt werden (${p.message}).`, () => 'Prüfe, ob der Text nur Ziffern enthält (keine Leerzeichen, kein Komma bei int).');
  rt('InputMismatchException', 'Falsche Eingabe', (p) => `Die Eingabe passt nicht zum erwarteten Typ (${p.message}).`, () => `${q('nextInt()')} erwartet eine ganze Zahl, ${q('nextDouble()')} eine Kommazahl. Mit ${q('hasNextInt()')} kann man vorher prüfen.`);
  rt('NoSuchElementException', 'Keine Eingabe mehr', () => 'Es sollte etwas gelesen werden, aber es ist nichts (mehr) vorhanden.', () => null);
  rt('StackOverflowError', 'Endlose Rekursion', () => 'Eine Methode ruft sich immer wieder selbst auf, ohne aufzuhören – der Speicher für Methodenaufrufe ist voll.',
    () => 'Prüfe die Abbruchbedingung (Basisfall) der Rekursion: Wird sie irgendwann erreicht?');
  rt('ClassCastException', 'Umwandlung nicht möglich', (p) => p.info && p.info.kind === 'comparable' ? `Objekte der Klasse ${q(p.info.klasse)} können nicht sortiert/verglichen werden.` : `Das Objekt hat nicht den Typ, in den es umgewandelt werden sollte (${p.message}).`,
    (p) => p.info && p.info.kind === 'comparable' ? `Lass die Klasse ${q('Comparable<' + p.info.klasse + '>')} implementieren und schreibe eine Methode ${q('compareTo')}.` : `Prüfe vorher mit ${q('instanceof')}.`);
  rt('NegativeArraySizeException', 'Negative Array-Größe', (p) => `Ein Array soll mit der Größe ${p.message} erzeugt werden.`, () => 'Die Größe eines Arrays muss mindestens 0 sein.');
  rt('ConcurrentModificationException', 'Liste beim Durchlaufen verändert', () => 'Die Liste wurde verändert, während eine for-each-Schleife über sie läuft.', () => `Zum Entfernen nimm eine normale for-Schleife (rückwärts) oder ${q('removeIf')}.`);
  rt('IllegalFormatConversionException', 'Formatangabe passt nicht', (p) => `Die Formatangabe passt nicht zum Wert (${p.message}).`, () => `${q('%d')} ist für ganze Zahlen, ${q('%f')} für Kommazahlen, ${q('%s')} für Texte.`);
  rt('MissingFormatArgumentException', 'Wert für Formatangabe fehlt', (p) => `Für ${p.message.replace('Format specifier ', '')} wurde kein Wert übergeben.`, () => 'Jedes % braucht einen passenden Wert nach dem Text.');
  rt('UnsupportedOperationException', 'Nicht veränderbar', () => 'Diese Sammlung kann nicht verändert werden (z. B. mit List.of erzeugt).', () => `Nimm ${q('new ArrayList<>(List.of(…))')}.`);
  rt('IllegalArgumentException', 'Ungültiges Argument', (p) => `Einer Methode wurde ein ungültiger Wert übergeben${p.message ? ': ' + p.message : ''}.`, () => null);
  rt('IllegalStateException', 'Ungültiger Zustand', (p) => `Die Aktion ist im aktuellen Zustand nicht möglich${p.message ? ': ' + p.message : ''}.`, () => null);
  rt('OutOfMemoryError', 'Speicher voll', () => 'Das Programm hat zu viel Speicher verbraucht (oft durch eine Endlosschleife, die immer mehr Daten erzeugt).', () => null);
  RT._default = { titel: 'Ausnahme', text: (p) => `Das Programm wurde durch eine ${q(p.name)} beendet${p.message ? ': ' + p.message : ''}.`, tipp: () => `Mit ${q('try { … } catch (' + 'Exception e) { … }')} kann man Ausnahmen abfangen.` };

  // ======================= Laufzeit-Hinweise =======================
  const HINTS = {
    'nextline-nach-nextint': { titel: 'nextLine() lieferte einen leeren Text', text: () => `Nach ${q('nextInt()')} (oder nextDouble/next) bleibt der Zeilenumbruch im Scanner stehen. Das folgende ${q('nextLine()')} liest nur diesen Rest – einen leeren Text.`, tipp: () => `Rufe nach ${q('nextInt()')} einmal ${q('scanner.nextLine();')} auf, um den Rest der Zeile zu verwerfen.` },
    'scanner-falscher-typ': { titel: 'Eingabe passt nicht', text: (p) => `Erwartet wurde ${p.art === 'double' ? 'eine Kommazahl' : 'eine ganze Zahl'}, eingegeben wurde ${q(p.eingabe)}.`, tipp: () => null },
    'endlosschleife': { titel: 'Läuft das Programm endlos?', text: (p) => `Das Programm hat schon ${p.schritte} Schritte ausgeführt.`, tipp: () => 'Prüfe, ob sich die Bedingung der Schleife irgendwann ändert (z. B. ob die Zählvariable erhöht wird).' },
  };

  function cap(s) { return s ? s[0].toUpperCase() + s.slice(1) : s; }

  /** Baut aus einer Diagnose die Texte für die Anzeige. */
  function render(d) {
    const e = K[d.code];
    if (!e) return { titel: d.code, text: JSON.stringify(d.params || {}), tipp: null, original: null };
    const p = d.params || {};
    return { titel: e.titel, text: e.text(p), tipp: e.tipp ? e.tipp(p) : null, original: e.original ? e.original(p) : null };
  }
  function renderException(name, message, info, world) {
    let e = RT[name];
    // Eigene Exceptions erben die Erklärung der Oberklasse nicht – sie haben eine eigene Meldung
    const p = { name, message, info };
    if (!e) e = RT._default;
    return { titel: e.titel, text: e.text(p), tipp: e.tipp ? e.tipp(p) : null };
  }
  function renderHint(h) {
    const e = HINTS[h.code];
    if (!e) return { titel: h.code, text: '', tipp: null };
    return { titel: e.titel, text: e.text(h.params || {}), tipp: e.tipp ? e.tipp(h.params || {}) : null };
  }

  def('intern', 'Interner Fehler', (p) => `Im Java-Labor ist ein Fehler aufgetreten: ${p.was}`, () => 'Das liegt nicht an deinem Code. Bitte der Lehrkraft Bescheid geben.', null);

  JL.Fehler = { katalog: K, laufzeit: RT, hinweise: HINTS, render, renderException, renderHint };
})(typeof window !== 'undefined' ? (window.JL = window.JL || {}) : (globalThis.JL = globalThis.JL || {}));
