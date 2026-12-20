---
title: Sehen, was ein Arbeitsraum hat
description: Die Raumseite listet alles, was Snotra im offenen Ordner nutzen kann — Daten, Werkzeuge, Wissen, Verbindungen und Arbeitsweise —, sagt, was fehlt, und führt zu der Einstellung, die jeden Teil ändert.
sidebar:
  order: 9
---

[seit 1.41] Ein Arbeitsraum ist der offene Ordner mit allem, was Snotra darin nutzen darf. Die Raumseite zeigt das alles an einer Stelle, in der mittleren Spalte, mit dem Chat daneben — so kannst du fragen, während du schaust („Was fehlt diesem Raum noch?“).

![Die Raumseite des Demoprojekts: oben die Zeile, dass glab auf diesem Computer nicht installiert ist, darunter ein Chip je Bereich, dann die fünf Bereiche Daten, Werkzeuge, Wissen, Verbindungen und Arbeitsweise; Verbindungen ist aufgeklappt, mit einem Host, der als Nur hier markiert ist, und dem Lesen der Chats anderer Arbeitsräume, markiert als Überall.](screenshots/workspace-page.webp)

## Was du brauchst

Einen offenen Ordner. Ohne ihn gibt es keinen Arbeitsraum, und weder der Menüeintrag noch die Pille ist zu sehen.

## Schritte

1. Öffne die Seite auf einem von zwei Wegen:
   - Klick oben im Dateibaum auf den Namen des Ordners und wähle *Raumseite*.
   - Klick im Eingabefeld des Chats auf die Pille mit dem Namen des Ordners, neben Modell und Modus.
2. Lies zuerst oben. Dort steht eine Zeile für alles, was eingerichtet ist, aber nicht funktioniert — ein Programm mit mehr Spielraum, das auf diesem Computer nicht mehr installiert ist, ein MCP-Server, der nicht erreichbar war. *Einstellung öffnen* führt dorthin, wo du es behebst. Fehlt nichts, sagt die Seite das.
3. Klick auf die Überschrift eines Bereichs, um ihn aufzuklappen, oder auf den Chip mit seinem Namen, um ihn aufzuklappen und hinzuspringen. *Werkzeuge* ist zu Beginn aufgeklappt; zugeklappt fasst sich jeder Bereich in einer Zeile zusammen.
4. Um eine Zeile zu ändern, klick auf den Pfeil an ihrem Ende: Er öffnet die Einstellungsseite, die sie heute ändert, am richtigen Abschnitt.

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
- ***Nur hier*** — gehört zu diesem Arbeitsraum: was du *für diesen Arbeitsraum* erlaubt hast, die Einstellung der Sandbox, der Standardmodus und die Skills, Regeln, das Gedächtnis und die `AGENTS.md` im Ordner.
- **Der Zustand** — *an*, *aus*, *bereit*, *nicht installiert*, *Schlüssel fehlt*, *verbunden* und Ähnliches. *1 von 2 an* heißt, dass ein Teil der Tools einer Gruppe ausgeschaltet ist.

Das Ordner-Menü oben im Dateibaum zählt dieselben Zeilen oben für jeden Ordner, den du geöffnet hast: *bereit*, wenn es keine gibt, *1 fehlt*, wenn es eine gibt — siehe [Einen Ordner öffnen](../../getting-started/open-a-folder/).

Die Seite zeigt nur; sie ändert nichts. Sie liest die Einstellungen neu, wenn du den Ordner wechselst, wenn sich eine Berechtigung oder ein Skill ändert und wenn du die Sprache umstellst. Öffnest du eine Datei im Baum, nimmt sie ihren Platz ein, und `‹` in der Kopfzeile führt zurück zu der Datei, die die Seite ersetzt hat.

## Wenn es nicht klappt

- **Im Menü steht keine *Raumseite*.** Es ist kein Ordner offen. Öffne zuerst einen.
- **Ein Programm steht auf *nicht installiert*, obwohl es da ist.** Die Freigabe nennt das Programm über seine Datei. Wurde es an anderer Stelle neu installiert — ein anderes Homebrew-Präfix, ein neuer Versionsordner —, erlaube es unter *Einstellungen › Tools › Sicherheit* noch einmal.
- **Eine Zeile sagt *Ein Teil davon ließ sich nicht lesen*.** Eine der Einstellungen ließ sich gerade nicht lesen. Öffne die Seite noch einmal; bleibt es so, sagt die Einstellungsseite mehr, zu der die Zeilen führen.
