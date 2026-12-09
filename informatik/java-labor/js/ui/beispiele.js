/* ============================================================
 * Java-Labor – Beispielprogramme
 * Neue Beispiele einfach hinten anfügen: {titel, gruppe, code}
 * ============================================================ */
(function (JL) {
  'use strict';
  JL.Beispiele = [
    { gruppe: 'Start', titel: 'Feature-Tour', code: `import java.util.ArrayList;
import java.util.HashMap;
import java.util.Scanner;

// FEATURE-TOUR
// Starte mit "Schritt" (F11) und beobachte rechts die Variablen.
// Klick auf eine Zeilennummer = Haltepunkt. "Zurück" spult einen Schritt zurück.
// Unter "Mehr > Profi-Ansicht" gibt es weitere Werkzeuge, z. B. Arrays als Balken.

class Punkt {
    int x, y;

    Punkt(int x, int y) {
        this.x = x;
        this.y = y;
    }

    void verschieben(int dx, int dy) {
        x += dx;
        y += dy;
    }

    @Override
    public String toString() {
        return "(" + x + "|" + y + ")";
    }
}

public class Main {

    // Rekursion: Beim Schritt-für-Schritt-Ablauf wächst oben der Aufrufstapel
    static int fakultaet(int n) {
        if (n <= 1) {
            return 1;
        }
        return n * fakultaet(n - 1);
    }

    public static void main(String[] args) {
        // 1) Eingabe direkt in der Konsole
        Scanner sc = new Scanner(System.in);
        System.out.print("Wie heißt du? ");
        String name = sc.nextLine();
        System.out.printf("Hallo %s, dein Name hat %d Buchstaben.%n", name.toUpperCase(), name.length());

        // 2) Array sortieren (Selection Sort) – die Zeiger i, j und min wandern mit
        int[] zahlen = {7, 3, 9, 1, 5};
        for (int i = 0; i < zahlen.length - 1; i++) {
            int min = i;
            for (int j = i + 1; j < zahlen.length; j++) {
                if (zahlen[j] < zahlen[min]) {
                    min = j;
                }
            }
            int tmp = zahlen[i];
            zahlen[i] = zahlen[min];
            zahlen[min] = tmp;
        }

        // 3) 2D-Array als Tabelle
        int[][] einmaleins = new int[3][4];
        for (int zeile = 0; zeile < 3; zeile++) {
            for (int spalte = 0; spalte < 4; spalte++) {
                einmaleins[zeile][spalte] = (zeile + 1) * (spalte + 1);
            }
        }

        // 4) Liste und Map
        ArrayList<String> tiere = new ArrayList<>();
        tiere.add("Igel");
        tiere.add("Fuchs");
        tiere.add(0, "Dachs");
        HashMap<Character, Integer> buchstaben = new HashMap<>();
        for (char c : name.toLowerCase().toCharArray()) {
            buchstaben.put(c, buchstaben.getOrDefault(c, 0) + 1);
        }

        // 5) Objekte: a und b zeigen auf DASSELBE Objekt (gleiche #-Marke!)
        Punkt a = new Punkt(1, 2);
        Punkt b = a;
        Punkt c = new Punkt(1, 2);
        b.verschieben(3, 0);
        System.out.println("a = " + a + ", c = " + c);

        // 6) Methode mit Rekursion – mit "Schritt" hinein, mit "Heraus" zurück
        int f = fakultaet(4);
        System.out.println("4! = " + f);

        // 7) Ein Laufzeitfehler, der abgefangen wird
        try {
            System.out.println(zahlen[zahlen.length]);
        } catch (ArrayIndexOutOfBoundsException e) {
            System.out.println("Gefangen: " + e.getMessage());
        }

        // 8) Zum Ausprobieren: Lösche oben ein Semikolon, schreibe "string" statt "String"
        //    oder entferne try/catch – und lies, was das Labor dazu sagt.
        System.out.println("Fertig!");
    }
}
` },
    { gruppe: 'Grundlagen', titel: 'Hallo Welt', code: `public class Main {
    public static void main(String[] args) {
        System.out.println("Hallo Welt!");
        String name = "Java";
        int jahr = 1995;
        System.out.println(name + " gibt es seit " + jahr + ".");
    }
}
` },
    { gruppe: 'Grundlagen', titel: 'Eingabe mit Scanner', code: `import java.util.Scanner;

public class Main {
    public static void main(String[] args) {
        Scanner scanner = new Scanner(System.in);
        System.out.print("Wie heißt du? ");
        String name = scanner.nextLine();
        System.out.print("Wie alt bist du? ");
        int alter = scanner.nextInt();
        System.out.println("Hallo " + name + "! In 10 Jahren bist du " + (alter + 10) + ".");
    }
}
` },
    { gruppe: 'Grundlagen', titel: 'Verzweigung: Notenrechner', code: `public class Main {
    public static void main(String[] args) {
        int punkte = 37;
        int maximum = 50;
        double prozent = punkte * 100.0 / maximum;
        System.out.println("Prozent: " + prozent);

        if (prozent >= 85) {
            System.out.println("Note 1");
        } else if (prozent >= 70) {
            System.out.println("Note 2");
        } else if (prozent >= 55) {
            System.out.println("Note 3");
        } else if (prozent >= 40) {
            System.out.println("Note 4");
        } else {
            System.out.println("Note 5 oder 6");
        }
    }
}
` },
    { gruppe: 'Grundlagen', titel: 'Schleifen: Einmaleins', code: `public class Main {
    public static void main(String[] args) {
        for (int zeile = 1; zeile <= 5; zeile++) {
            for (int spalte = 1; spalte <= 5; spalte++) {
                System.out.print(zeile * spalte + "\\t");
            }
            System.out.println();
        }

        int summe = 0;
        int i = 1;
        while (summe < 50) {
            summe = summe + i;
            i++;
        }
        System.out.println("Summe " + summe + " nach " + (i - 1) + " Zahlen");
    }
}
` },
    { gruppe: 'Arrays', titel: 'Bubblesort', code: `public class Main {
    public static void main(String[] args) {
        int[] zahlen = {5, 2, 8, 1, 9, 3};

        for (int runde = 0; runde < zahlen.length - 1; runde++) {
            for (int i = 0; i < zahlen.length - 1 - runde; i++) {
                if (zahlen[i] > zahlen[i + 1]) {
                    int tmp = zahlen[i];
                    zahlen[i] = zahlen[i + 1];
                    zahlen[i + 1] = tmp;
                }
            }
        }

        for (int z : zahlen) {
            System.out.print(z + " ");
        }
        System.out.println();
    }
}
` },
    { gruppe: 'Arrays', titel: 'Maximum suchen', code: `public class Main {
    public static void main(String[] args) {
        int[] temperaturen = {12, 17, 9, 21, 15, 19, 11};
        int maxIndex = 0;

        for (int i = 1; i < temperaturen.length; i++) {
            if (temperaturen[i] > temperaturen[maxIndex]) {
                maxIndex = i;
            }
        }
        System.out.println("Wärmster Tag: " + (maxIndex + 1) + " mit " + temperaturen[maxIndex] + " °C");
    }
}
` },
    { gruppe: 'Arrays', titel: 'Binäre Suche', code: `public class Main {
    public static void main(String[] args) {
        int[] a = {2, 5, 8, 12, 16, 23, 38, 56, 72, 91};
        int gesucht = 23;
        int links = 0;
        int rechts = a.length - 1;
        int gefunden = -1;

        while (links <= rechts) {
            int mitte = (links + rechts) / 2;
            if (a[mitte] == gesucht) {
                gefunden = mitte;
                break;
            } else if (a[mitte] < gesucht) {
                links = mitte + 1;
            } else {
                rechts = mitte - 1;
            }
        }
        System.out.println(gesucht + " steht an Position " + gefunden);
    }
}
` },
    { gruppe: 'Arrays', titel: '2D-Array: Spielfeld', code: `public class Main {
    public static void main(String[] args) {
        char[][] feld = new char[3][3];
        for (int zeile = 0; zeile < 3; zeile++) {
            for (int spalte = 0; spalte < 3; spalte++) {
                feld[zeile][spalte] = '.';
            }
        }
        feld[1][1] = 'X';
        feld[0][2] = 'O';
        feld[2][0] = 'X';

        for (char[] reihe : feld) {
            System.out.println(new String(reihe));
        }
    }
}
` },
    { gruppe: 'Methoden', titel: 'Methoden & Rückgabewerte', code: `public class Main {
    static double kreisflaeche(double radius) {
        return Math.PI * radius * radius;
    }

    static boolean istGerade(int zahl) {
        return zahl % 2 == 0;
    }

    public static void main(String[] args) {
        double f = kreisflaeche(2.5);
        System.out.printf("Fläche: %.2f%n", f);
        for (int i = 1; i <= 4; i++) {
            System.out.println(i + " gerade? " + istGerade(i));
        }
    }
}
` },
    { gruppe: 'Methoden', titel: 'Rekursion: Fakultät', code: `public class Main {
    static int fakultaet(int n) {
        if (n <= 1) {
            return 1;
        }
        return n * fakultaet(n - 1);
    }

    public static void main(String[] args) {
        int ergebnis = fakultaet(5);
        System.out.println("5! = " + ergebnis);
    }
}
` },
    { gruppe: 'Objekte', titel: 'Klasse: Bankkonto', code: `class Konto {
    private String inhaber;
    private double kontostand;

    Konto(String inhaber, double start) {
        this.inhaber = inhaber;
        this.kontostand = start;
    }

    void einzahlen(double betrag) {
        if (betrag > 0) {
            kontostand += betrag;
        }
    }

    boolean abheben(double betrag) {
        if (betrag <= kontostand) {
            kontostand -= betrag;
            return true;
        }
        return false;
    }

    double getKontostand() {
        return kontostand;
    }

    @Override
    public String toString() {
        return inhaber + ": " + kontostand + " Euro";
    }
}

public class Main {
    public static void main(String[] args) {
        Konto a = new Konto("Ada", 100);
        Konto b = new Konto("Bob", 20);
        a.einzahlen(50);
        boolean ok = b.abheben(30);
        System.out.println("Abheben bei Bob geklappt? " + ok);
        Konto c = a;          // c zeigt auf DASSELBE Objekt wie a
        c.abheben(70);
        System.out.println(a);
        System.out.println(b);
    }
}
` },
    { gruppe: 'Objekte', titel: 'Vererbung: Tiere', code: `abstract class Tier {
    protected String name;

    Tier(String name) {
        this.name = name;
    }

    abstract String laut();

    void vorstellen() {
        System.out.println(name + " macht " + laut());
    }
}

class Hund extends Tier {
    Hund(String name) { super(name); }
    String laut() { return "Wuff"; }
}

class Katze extends Tier {
    Katze(String name) { super(name); }
    String laut() { return "Miau"; }
}

public class Main {
    public static void main(String[] args) {
        Tier[] tiere = { new Hund("Bello"), new Katze("Minka"), new Hund("Rex") };
        for (Tier t : tiere) {
            t.vorstellen();
        }
    }
}
` },
    { gruppe: 'Objekte', titel: 'ArrayList: Einkaufsliste', code: `import java.util.ArrayList;

public class Main {
    public static void main(String[] args) {
        ArrayList<String> liste = new ArrayList<>();
        liste.add("Milch");
        liste.add("Brot");
        liste.add("Äpfel");
        liste.add(1, "Butter");
        liste.remove("Brot");

        System.out.println(liste);
        System.out.println("Anzahl: " + liste.size());
        for (int i = 0; i < liste.size(); i++) {
            System.out.println((i + 1) + ". " + liste.get(i));
        }
    }
}
` },
    { gruppe: 'Objekte', titel: 'HashMap: Wörter zählen', code: `import java.util.HashMap;

public class Main {
    public static void main(String[] args) {
        String text = "der hund und der ball und der garten";
        HashMap<String, Integer> anzahl = new HashMap<>();
        for (String wort : text.split(" ")) {
            anzahl.put(wort, anzahl.getOrDefault(wort, 0) + 1);
        }
        System.out.println(anzahl);
    }
}
` },
    { gruppe: 'Fehler finden', titel: 'Fehlersuche (Compiler)', code: `public class Main {
    public static void main(String[] args) {
        int summe = 0
        for (int i = 1; i <= 10; i++) {
            summe = summe + i;
        }
        System.out.println("Summe: " + summe);
    }
}
` },
    { gruppe: 'Fehler finden', titel: 'Fehlersuche (Laufzeit)', code: `public class Main {
    public static void main(String[] args) {
        int[] noten = {2, 3, 1, 4, 2};
        int summe = 0;
        for (int i = 0; i <= noten.length; i++) {
            summe += noten[i];
        }
        System.out.println("Schnitt: " + summe / noten.length);
    }
}
` },
    { gruppe: 'Fehler finden', titel: 'Fehlersuche (Logik)', code: `public class Main {
    public static void main(String[] args) {
        int a = 7;
        int b = 2;
        double schnitt = (a + b) / 2;
        System.out.println("Durchschnitt: " + schnitt);

        String eingabe = "ja";
        if (eingabe == "ja") {
            System.out.println("Bestätigt");
        }
    }
}
` },
    { gruppe: 'Modernes Java', titel: 'Kompakte Datei (Java 25)', code: `void main() {
    String name = IO.readln("Wie heißt du? ");
    IO.println("Hallo " + name + "!");
    for (int i = 3; i > 0; i--) {
        IO.println(i + " …");
    }
    IO.println("Los!");
}
` },
  ];
})(typeof window !== 'undefined' ? (window.JL = window.JL || {}) : (globalThis.JL = globalThis.JL || {}));
