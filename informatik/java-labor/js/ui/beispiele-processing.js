/* ============================================================
 * Java-Labor – Beispiele für den Processing-Modus
 * ============================================================ */
(function (JL) {
  'use strict';
  const P = (gruppe, titel, code) => JL.Beispiele.push({ modus: 'processing', gruppe, titel, code });

  P('Start', 'Erste Formen', `// Ohne setup() und draw(): alles wird einmal gezeichnet.
// Tipp: Schalte rechts "Koordinaten" ein und gehe mit "Schritt" durch.
size(400, 300);
background(240);

fill(255, 200, 0);
stroke(0);
strokeWeight(3);
rect(40, 40, 120, 80);

fill(80, 160, 255);
noStroke();
ellipse(260, 90, 100, 100);

stroke(200, 0, 0);
strokeWeight(5);
line(40, 200, 360, 260);

fill(0);
textSize(20);
text("Hallo Processing!", 40, 180);
`);

  P('Start', 'Animation: Ball', `float x = 50;
float y = 150;
float vx = 3;
float vy = 2;

void setup() {
  size(400, 300);
}

void draw() {
  background(30);
  x = x + vx;
  y = y + vy;

  // An den Rändern abprallen
  if (x < 20 || x > width - 20) {
    vx = -vx;
  }
  if (y < 20 || y > height - 20) {
    vy = -vy;
  }

  fill(255, 120, 0);
  noStroke();
  circle(x, y, 40);
}
`);

  P('Start', 'Maus: Malen', `void setup() {
  size(400, 300);
  background(255);
}

void draw() {
  if (mousePressed) {
    stroke(0, 120, 255);
    strokeWeight(6);
    line(pmouseX, pmouseY, mouseX, mouseY);
  }
}

void keyPressed() {
  // Taste drücken (vorher in die Fläche klicken) = Bild löschen
  background(255);
}
`);

  P('Schleifen', 'Muster mit Schleifen', `size(400, 400);
background(255);
noStroke();

for (int zeile = 0; zeile < 8; zeile++) {
  for (int spalte = 0; spalte < 8; spalte++) {
    if ((zeile + spalte) % 2 == 0) {
      fill(30);
    } else {
      fill(220, 60, 60);
    }
    rect(spalte * 50, zeile * 50, 50, 50);
  }
}
`);

  P('Schleifen', 'Zufall und Farben', `void setup() {
  size(400, 300);
  background(0);
  noStroke();
}

void draw() {
  float d = random(5, 40);
  fill(random(255), random(255), 255, 150);
  circle(random(width), random(height), d);

  if (frameCount == 200) {
    noLoop();   // nach 200 Bildern anhalten
  }
}
`);

  P('Objekte', 'Klasse: viele Bälle', `ArrayList<Ball> baelle = new ArrayList<Ball>();

void setup() {
  size(400, 300);
  for (int i = 0; i < 5; i++) {
    baelle.add(new Ball(random(width), random(height)));
  }
}

void draw() {
  background(250);
  for (Ball b : baelle) {
    b.bewegen();
    b.zeigen();
  }
}

void mousePressed() {
  baelle.add(new Ball(mouseX, mouseY));
}

class Ball {
  float x, y, vx, vy;
  color farbe;

  Ball(float x, float y) {
    this.x = x;
    this.y = y;
    vx = random(-3, 3);
    vy = random(-3, 3);
    farbe = color(random(255), 100, 200);
  }

  void bewegen() {
    x += vx;
    y += vy;
    if (x < 0 || x > width) vx = -vx;
    if (y < 0 || y > height) vy = -vy;
  }

  void zeigen() {
    fill(farbe);
    noStroke();
    circle(x, y, 24);
  }
}
`);

  P('Objekte', 'Tastatur: Spielfigur', `float x = 200;
float y = 150;

void setup() {
  size(400, 300);
}

void draw() {
  background(220, 240, 255);
  // Pfeiltasten gedrückt halten (vorher in die Fläche klicken)
  if (keyPressed) {
    if (keyCode == LEFT)  x -= 4;
    if (keyCode == RIGHT) x += 4;
    if (keyCode == UP)    y -= 4;
    if (keyCode == DOWN)  y += 4;
  }
  x = constrain(x, 15, width - 15);
  y = constrain(y, 15, height - 15);
  fill(0, 150, 80);
  rect(x - 15, y - 15, 30, 30);
}
`);

  P('Transformationen', 'Drehen: Uhr', `void setup() {
  size(300, 300);
}

void draw() {
  background(255);
  translate(width / 2, height / 2);   // Ursprung in die Mitte

  // Ziffernblatt
  stroke(0);
  for (int i = 0; i < 12; i++) {
    pushMatrix();
    rotate(radians(i * 30));
    strokeWeight(4);
    line(0, -120, 0, -105);
    popMatrix();
  }

  // Sekundenzeiger
  float winkel = map(second(), 0, 60, 0, TWO_PI);
  rotate(winkel);
  stroke(220, 0, 0);
  strokeWeight(2);
  line(0, 10, 0, -100);
}
`);
})(typeof window !== 'undefined' ? (window.JL = window.JL || {}) : (globalThis.JL = globalThis.JL || {}));
