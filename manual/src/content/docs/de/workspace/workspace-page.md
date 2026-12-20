---
title: Sehen, was ein Arbeitsraum hat
description: Die Raumseite listet alles, was Snotra im offenen Ordner nutzen kann — Daten, Werkzeuge, Wissen, Verbindungen und Arbeitsweise —, sagt, was fehlt, legt fest, wo Tools, MCP-Server und Skills gelten, und führt zu der Einstellung, die den Rest ändert.
sidebar:
  order: 9
---

[seit 1.41] Ein Arbeitsraum ist der offene Ordner mit allem, was Snotra darin nutzen darf. Die Raumseite zeigt das alles an einer Stelle, in der mittleren Spalte, mit dem Chat daneben — so kannst du fragen, während du schaust („Was fehlt diesem Raum noch?“).

![Die Raumseite des Demoprojekts: oben die Zeile, dass glab auf diesem Computer nicht installiert ist, darunter ein Chip je Bereich, dann die Bereiche Daten und Werkzeuge. Werkzeuge ist aufgeklappt: die eingebauten Gruppen Lesen & Suchen, Schreiben, Ausführen, Web und Weitere als Überall markiert, die Gruppe Bilder als Hier aus und aus; jede Gruppenzeile hat am Ende einen ⋯-Knopf und einen Pfeil.](screenshots/workspace-page.webp)

## Was du brauchst

Einen offenen Ordner. Ohne ihn gibt es keinen Arbeitsraum, und weder der Menüeintrag noch die Pille ist zu sehen.

## Schritte

1. Öffne die Seite auf einem von zwei Wegen:
   - Klick oben im Dateibaum auf den Namen des Ordners und wähle *Raumseite*.
   - Klick im Eingabefeld des Chats auf die Pille mit dem Namen des Ordners, neben Modell und Modus.
2. Lies zuerst oben. Dort steht eine Zeile für alles, was eingerichtet ist, aber nicht funktioniert — ein Programm mit mehr Spielraum, das auf diesem Computer nicht mehr installiert ist, ein MCP-Server, der nicht erreichbar war. *Einstellung öffnen* führt dorthin, wo du es behebst. Fehlt nichts, sagt die Seite das.
3. Klick auf die Überschrift eines Bereichs, um ihn aufzuklappen, oder auf den Chip mit seinem Namen, um ihn aufzuklappen und hinzuspringen. *Werkzeuge* ist zu Beginn aufgeklappt; zugeklappt fasst sich jeder Bereich in einer Zeile zusammen.
4. Um eine Zeile zu ändern, klick auf den Pfeil an ihrem Ende: Er öffnet die Einstellungsseite, die sie ändert, am richtigen Abschnitt.

## Festlegen, was nur in diesem Arbeitsraum gilt

[seit 1.41] Eine eingebaute Tool-Gruppe, ein MCP-Server oder einer deiner eigenen oder der System-Skills kann in diesem Arbeitsraum anders sein als in allen anderen. Die Einstellungen bleiben die Grundausstattung — das, womit jeder Arbeitsraum beginnt —, und die Raumseite ändert diesen einen Raum.

1. Klapp *Werkzeuge* oder *Wissen* auf und such die Zeile.
2. Klick auf ⋯ am Ende der Zeile. Das Menü bietet an, was sie ändert:
   - ***Hier aus*** — überall an, aber in diesem Arbeitsraum weggelassen. Ein Aufruf wird hier abgewiesen, auch wenn das Modell danach fragt oder eine Chat-Karte es einschalten will.
   - ***Nur hier an*** — in den Einstellungen aus, für diesen Arbeitsraum allein eingeschaltet.
   - ***Wie überall*** — zurück zur Grundausstattung: Was du weggelassen hast, ist wieder an, was du dazugenommen hast, wieder aus.
3. Wähl eines aus. Der Chip der Zeile ändert sich sofort, und die Tastatur bleibt auf dem ⋯-Knopf.

![Das Menü der Zeile Web auf der Raumseite, offen unter ihrem ⋯-Knopf: Hier aus, Lass alle Werkzeuge der Gruppe in diesem Arbeitsraum weg. Darüber die Gruppen Lesen & Suchen, Schreiben und Ausführen als Überall markiert; das Menü verdeckt einen Teil der Zeile darunter, der Gruppe Bilder, die aus ist.](screenshots/workspace-row-menu.webp)

Eine Gruppenzeile gilt für alle Tools ihrer Gruppe. *Hier aus* lässt jedes Tool der Gruppe weg; *Wie überall* setzt alle auf die Grundausstattung zurück. Eine Gruppe, die zum Teil an ist — *1 von 2 an* —, kann beides anbieten: *Nur hier an* für die Tools, die aus sind, und *Hier aus*.

*Shell-Befehle erlauben* oder *Python-Ausführung erlauben* für einen Arbeitsraum einzuschalten, fragt vorher nach, im selben Dialog wie der Schalter in den Einstellungen. Lehnst du ab, ändert sich nichts, und die Zeile sagt das.

Was bleibt, wo es ist: Die Programme mit mehr Spielraum, die Hosts und die Ordner haben in den Einstellungen ihre eigene Wahl *dieser Arbeitsraum* / *alle Arbeitsräume*, und die Skills im Ordner gehören ohnehin zu ihm. Ihre Zeilen haben nur den Pfeil.

Mit der Tastatur: `Tab` bis ⋯, `Enter` oder `↓` öffnet das Menü, die Pfeiltasten, `Pos1` und `Ende` bewegen dich darin, `Enter` wählt aus, `Esc` schließt es und führt zurück zum Knopf.

## Was passiert

Die Seite zeigt fünf Bereiche:

| Bereich | Was er auflistet |
| --- | --- |
| **Daten** | Den Ordner selbst und Ordner außerhalb, die Snotra ohne Rückfrage lesen oder schreiben darf. |
| **Werkzeuge** | Die eingebauten Tools nach Gruppen, den Python-Interpreter, die [MCP-Server](../../customising/mcp-servers/) und die Programme mit mehr Spielraum in der [Sandbox](../../safety/sandbox/). |
| **Wissen** | [Skills](../../customising/skills/), [Regeln](../../customising/rules/), [`AGENTS.md`](../../customising/project-instructions/) und das [Gedächtnis](../../customising/memory/). |
| **Verbindungen** | Die Hosts, die Befehle ohne Rückfrage erreichen, und ob Snotra die Chats anderer Arbeitsräume lesen darf. |
| **Arbeitsweise** | Den [Modus](../../safety/choose-a-mode/), mit dem neue Chats in diesem Raum beginnen, und ob die Sandbox an ist. |

Jede Zeile sagt, wo sie gilt und in welchem Zustand sie ist:

- ***Überall*** — gilt in jedem Arbeitsraum: ein Tool, geschaltet unter *Einstellungen › Tools › Autonomie*, ein MCP-Server, ein Programm oder Host, den du für alle Arbeitsräume erlaubt hast, deine eigenen Skills und Regeln.
- ***Nur hier*** — gehört zu diesem Arbeitsraum: was du *für diesen Arbeitsraum* erlaubt hast, ein Tool, Server oder Skill, den du *Nur hier an* geschaltet hast, die Einstellung der Sandbox, der Standardmodus und die Skills, Regeln, das Gedächtnis und die `AGENTS.md` im Ordner.
- [seit 1.41] ***Hier aus*** — in jedem anderen Arbeitsraum an, in diesem weggelassen. Der Chip hat einen gestrichelten Rand und eine durchgestrichene Stecknadel.
- **Der Zustand** — *an*, *aus*, *bereit*, *nicht installiert*, *Schlüssel fehlt*, *verbunden* und Ähnliches. *1 von 2 an* heißt, dass ein Teil der Tools einer Gruppe ausgeschaltet ist.

Das Ordner-Menü oben im Dateibaum zählt dieselben Zeilen oben für jeden Ordner, den du geöffnet hast: *bereit*, wenn es keine gibt, *1 fehlt*, wenn es eine gibt — siehe [Einen Ordner öffnen](../../getting-started/open-a-folder/).

Abgesehen vom ⋯-Menü zeigt die Seite nur. Sie liest die Einstellungen neu, wenn du den Ordner wechselst, wenn sich eine Berechtigung oder ein Skill ändert und wenn du die Sprache umstellst. Öffnest du eine Datei im Baum, nimmt sie ihren Platz ein, und `‹` in der Kopfzeile führt zurück zu der Datei, die die Seite ersetzt hat.

## Wenn es nicht klappt

- **Im Menü steht keine *Raumseite*.** Es ist kein Ordner offen. Öffne zuerst einen.
- **Ein Programm steht auf *nicht installiert*, obwohl es da ist.** Die Freigabe nennt das Programm über seine Datei. Wurde es an anderer Stelle neu installiert — ein anderes Homebrew-Präfix, ein neuer Versionsordner —, erlaube es unter *Einstellungen › Tools › Sicherheit* noch einmal.
- **Eine Zeile hat kein ⋯.** Nur eingebaute Tool-Gruppen, MCP-Server und deine eigenen und die System-Skills können je Arbeitsraum anders sein. Für ein Programm, einen Host oder einen Ordner wählst du *Dieser Arbeitsraum*, wo du es in den Einstellungen erlaubst.
- **Die Zeile sagt *Für … hat sich nichts geändert: Das Einschalten wurde nicht bestätigt*.** Du hast den Dialog für Shell-Befehle oder Python abgelehnt. Wähl noch einmal *Nur hier an* und bestätige ihn.
- **Eine Zeile sagt *Ein Teil davon ließ sich nicht lesen*.** Eine der Einstellungen ließ sich gerade nicht lesen. Öffne die Seite noch einmal; bleibt es so, sagt die Einstellungsseite mehr, zu der die Zeilen führen.
