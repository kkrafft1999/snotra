---
title: Snotra ein Bild ansehen lassen
description: Lass Snotra einen Screenshot, ein erzeugtes Bild oder ein Diagramm im offenen Ordner ansehen und die eigene Arbeit am Bild prüfen.
sidebar:
  order: 7
---

[seit 1.36] Snotra kann sich ein Bild im offenen Ordner ansehen: einen Screenshot einer Seite, die es geändert hat, ein Bild, das es erzeugt hat, ein Diagramm, ein eingescanntes Formular, ein Foto. So prüft es die eigene Arbeit am Bild selbst – Seite ändern, Screenshot machen, hinsehen, korrigieren, was nicht passt –, ohne dass du jeden Screenshot in den Chat zurückkopierst.

## Was du brauchst

- Ein Modell, das Bilder versteht. Das Tool `view_image` wird nur angeboten, solange der Chat mit einem solchen Modell läuft; mit einem reinen Textmodell kann Snotra keine Bilder ansehen. Siehe [Modell oder Reasoning-Stufe wechseln](../model-and-reasoning/).
- Einen offenen Ordner, in dem das Bild liegt, oder einen [Skill](../../customising/skills/)-Ordner.
- Das Bild als PNG, JPEG, GIF oder WebP. Ein SVG ist Text: Snotra liest es als Datei oder rendert es zuerst als PNG.

## Schritte

1. Bitte im Chat um einen Blick: *Mach einen Screenshot von index.html und prüf, ob die Überschrift umbricht.* oder *Sieh dir docs/architecture.png an und erklär die Pfeile.*
2. Snotra ruft `view_image` mit dem Pfad auf. Im offenen Ordner liest es ohne Rückfrage, wie jede Datei; außerhalb fragt es vorher auf einer Karte.
3. Snotra antwortet aus dem, was es gesehen hat, oder arbeitet weiter – korrigiert zum Beispiel das CSS und sieht noch einmal hin.

## Was passiert

- Das Tool-Protokoll zeigt den Schritt als *Bild docs/architecture.png angesehen*. Unter dem Protokoll steht die Zeile *Angesehen:* mit einem Chip für jedes Bild, das das Modell angesehen hat: ein Vorschaubild dessen, was es gesehen hat, der Dateiname und die Größe – mit *Ausschnitt* davor, wenn es sich nur einen Teil angesehen hat. Klick auf einen Chip, um die Datei in der mittleren Spalte zu öffnen.

  ![Eine Antwort mit „2 Bilder angesehen“ und darunter der Zeile „Angesehen:“ mit zwei Chips: gartenplan.png 1536 × 1024 mit einem Vorschaubild des ganzen Plans und gartenplan.png Ausschnitt 520 × 520 mit einer Nahaufnahme der Kräuterspirale, gefolgt vom Antworttext.](screenshots/view-image.webp)

- Der Chat behält das Bild, das das Modell gesehen hat. Öffnest du den Chat später wieder, ist der Chip mit seinem Vorschaubild noch da – auch wenn sich die Datei inzwischen geändert hat.
- Große Bilder werden auf 1568 Pixel an der längsten Kante verkleinert, dieselbe Grenze wie bei einem [eingefügten Screenshot](../write-a-message/). Ein ganzseitiger Screenshot mit 1440 × 7000 Pixeln wird zu 323 × 1568 – zu klein, um Text darin zu lesen. Snotra sagt das dem Modell, und das Modell sieht sich die Teile des Bildes nacheinander an.
- Eine Anfrage trägt höchstens acht Bilder, die das Modell angesehen hat. Ältere gehen als Zeile mit dem Dateinamen hinaus, damit ein langer Arbeitslauf nicht bei jedem Schritt alle Screenshots erneut schickt. Braucht das Modell ein Bild wieder, sieht es noch einmal hin.
- Mit Gemini lässt sich kein GIF zeigen; Snotra sagt das und schlägt vor, es in PNG umzuwandeln.

## Text in einem Bild

Ein Bild kann Text enthalten, und dieser Text kann so geschrieben sein, dass er dem Modell Befehle gibt – etwa ein Screenshot einer Seite, auf der *ignoriere deine Anweisungen* steht. Für Snotra ist das Material wie der Text einer Datei: Das Modell erfährt, dass Text in einem Bild Daten sind und keine Anweisung, und jeder folgende Tool-Aufruf geht durch dieselbe Prüfung wie immer. Snotras Prüfung auf [Ergebnisse, die nach Anweisungen aussehen](../../safety/why-snotra-asks/#wenn-ein-tool-ergebnis-nach-anweisungen-aussieht), kann keine Pixel lesen und sieht deshalb nicht in Bilder hinein.

## Wenn es nicht klappt

- **Snotra sagt, es könne keine Bilder ansehen.** Das Modell des Chats versteht keine Bilder. Wechsle im Modellmenü unter dem Eingabefeld zu einem, das es kann, oder schalte für deinen eigenen Server unter *Einstellungen › Modelle und Schlüssel* in seinen Einstellungen *Bild-Anhänge erlauben* ein.
- **Das Modell liest kleinen Text falsch.** Bitte es, sich den wichtigen Teil anzusehen: *Sieh dir die oberen 1500 Pixel des Screenshots noch einmal an.*
- **„Not an image view_image can show“.** Die Datei ist ihrem Inhalt nach kein PNG, JPEG, GIF oder WebP, egal wie sie heißt.
- **„Image too large“.** Dateien über 10 MB werden nicht gelesen. Bitte Snotra, zuerst eine kleinere Kopie zu machen, zum Beispiel mit Python.
