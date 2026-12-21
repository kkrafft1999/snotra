---
title: Sehen, was ein Arbeitsraum hat
description: Die Raumseite listet alles, was Snotra im offenen Ordner nutzen kann — Daten, Werkzeuge, Wissen, Verbindungen und Arbeitsweise —, sagt, was fehlt, legt fest, was nur in diesem Arbeitsraum gilt, und führt zu der Einstellung, die den Rest ändert.
sidebar:
  order: 9
---

[seit 1.41] Ein Arbeitsraum ist der offene Ordner mit allem, was Snotra darin nutzen darf. Die Raumseite zeigt das alles an einer Stelle. [seit 1.42] Sie öffnet sich als Dialog über dem Fenster, und die Datei, die du gerade angesehen hast, bleibt, wo sie war.

![Die Raumseite des Demoprojekts in ihrem Dialog: in der Kopfzeile Name und Pfad des Ordners und der Knopf zum Schließen; oben die Zeile, dass glab auf diesem Computer nicht installiert ist, darunter ein Chip je Bereich, dann die Bereiche Daten und Werkzeuge. Werkzeuge ist aufgeklappt: die eingebauten Gruppen Lesen & Suchen, Schreiben, Ausführen, Web und Weitere als Überall markiert, die Gruppe Bilder als Hier aus und aus; jede Gruppenzeile hat am Ende einen ⋯-Knopf und einen Pfeil. Unten der Knopf Schließen.](screenshots/workspace-page.webp)

## Was du brauchst

Einen offenen Ordner. Ohne ihn gibt es keinen Arbeitsraum, und weder der Menüeintrag noch die Pille ist zu sehen.

## Schritte

1. Öffne die Seite auf einem von zwei Wegen:
   - Klick oben im Dateibaum auf den Namen des Ordners und wähle *Raumseite*.
   - Klick im Eingabefeld des Chats auf die Pille mit dem Namen des Ordners, neben Modell und Modus.
2. Lies zuerst oben. Dort steht eine Zeile für alles, was eingerichtet ist, aber nicht funktioniert — ein Programm mit mehr Spielraum, das auf diesem Computer nicht mehr installiert ist, ein MCP-Server, der nicht erreichbar war. *Einstellung öffnen* führt dorthin, wo du es behebst. Fehlt nichts, sagt die Seite das.
3. Klick auf die Überschrift eines Bereichs, um ihn aufzuklappen, oder auf den Chip mit seinem Namen, um ihn aufzuklappen und hinzuspringen. *Werkzeuge* ist zu Beginn aufgeklappt; zugeklappt fasst sich jeder Bereich in einer Zeile zusammen.
4. Um eine Zeile zu ändern, klick auf den Pfeil an ihrem Ende: Er öffnet die Einstellungsseite, die sie ändert, am richtigen Abschnitt, über der Seite. Schließt du die Einstellungen, zeigt die Seite, was du geändert hast.
5. Schließ die Seite mit *Schließen*, mit `Esc` oder mit × oben rechts. Die Tastatur kehrt dorthin zurück, wo du sie geöffnet hast.

## Festlegen, was nur in diesem Arbeitsraum gilt

[seit 1.41] Eine eingebaute Tool-Gruppe, ein MCP-Server, einer deiner eigenen oder der System-Skills, die Regeln, das Gedächtnis und die `AGENTS.md` des Ordners und das Lesen der Chats anderer Arbeitsräume können in diesem Arbeitsraum anders sein als in allen anderen. Die Einstellungen bleiben die Grundausstattung — das, womit jeder Arbeitsraum beginnt —, und die Raumseite ändert diesen einen Raum. Wo er abweicht, sagen die Einstellungen es unter dem Schalter, etwa *Hier aus in kundenportal*.

1. Klapp den Bereich auf und such die Zeile: *Werkzeuge*, *Wissen* (die Zeilen *Regeln dieses Ordners*, `AGENTS.md` und *Gedächtnis dieses Ordners*) oder *Verbindungen* (*Chats anderer Arbeitsräume lesen*).
2. Klick auf ⋯ am Ende der Zeile. Das Menü bietet an, was sie ändert:
   - ***Hier aus*** — überall an, aber in diesem Arbeitsraum weggelassen. Ein Aufruf wird hier abgewiesen, auch wenn das Modell danach fragt oder eine Chat-Karte es einschalten will.
   - ***Nur hier an*** — in den Einstellungen aus, für diesen Arbeitsraum allein eingeschaltet.
   - ***Wie überall*** — zurück zur Grundausstattung: Was du weggelassen hast, ist wieder an, was du dazugenommen hast, wieder aus.
3. Wähl eines aus. Der Chip der Zeile ändert sich sofort, und die Tastatur bleibt auf dem ⋯-Knopf.

![Das Menü der Zeile Web auf der Raumseite, offen unter ihrem ⋯-Knopf: Hier aus, Lass alle Werkzeuge der Gruppe in diesem Arbeitsraum weg. Darüber die Gruppen Lesen & Suchen, Schreiben und Ausführen als Überall markiert; das Menü verdeckt einen Teil der Zeile darunter, der Gruppe Bilder, die aus ist.](screenshots/workspace-row-menu.webp)

Eine Gruppenzeile gilt für alle Tools ihrer Gruppe. *Hier aus* lässt jedes Tool der Gruppe weg; *Wie überall* setzt alle auf die Grundausstattung zurück. Eine Gruppe, die zum Teil an ist — *1 von 2 an* —, kann beides anbieten: *Nur hier an* für die Tools, die aus sind, und *Hier aus*.

*Shell-Befehle erlauben* oder *Python-Ausführung erlauben* für einen Arbeitsraum einzuschalten, fragt vorher nach, im selben Dialog wie der Schalter in den Einstellungen. Lehnst du ab, ändert sich nichts, und die Zeile sagt das.

*Regeln dieses Ordners* schaltet alle Regeldateien in `.agents/rules/` des Ordners auf einmal; eine einzelne Regeldatei schaltest du weiter unter *Einstellungen › Wissen › Regeln*. Der Schalter für `AGENTS.md` gilt für jede `AGENTS.md`, die Snotra in diesem Arbeitsraum mitschicken würde, auch für deine im Home-Ordner.

Das Lesen der Chats anderer Arbeitsräume ist in der Grundausstattung aus [seit 1.41]. Soll das Modell sie von diesem Arbeitsraum aus lesen, wähl in der Zeile *Chats anderer Arbeitsräume lesen* den Punkt *Nur hier an*; jeder andere Arbeitsraum bleibt zu.

Was bleibt, wo es ist: Die Programme mit mehr Spielraum, die Hosts und die Ordner haben in den Einstellungen ihre eigene Wahl *dieser Arbeitsraum* / *alle Arbeitsräume*, und die Skills im Ordner gehören ohnehin zu ihm. Ihre Zeilen haben nur den Pfeil.

## Hier einen anderen Python-Interpreter nutzen

[seit 1.41] Ein Projekt mit eigener virtueller Umgebung kann Python mit ihr ausführen, während jeder andere Arbeitsraum den Interpreter aus *Einstellungen › Tools › Einrichtung › Python-Interpreter* behält.

1. Klapp *Werkzeuge* auf und klick in der Zeile *Python-Interpreter* auf ⋯.
2. Wähl *Hier einen anderen Interpreter nutzen …*.
3. Gib den Pfad ein. Beginn mit `./` für einen in diesem Ordner — etwa `./.venv/bin/python`. Ein voller Pfad oder ein Programmname wie `python3.12` geht auch.
4. Klick auf *Speichern*.

![Der Dialog Python-Interpreter für gartenplaner über der Raumseite: der Satz, dass Python in diesem Arbeitsraum mit diesem Interpreter läuft und jeder andere Arbeitsraum seinen behält, das Feld Interpreter mit ./.venv/bin/python, der Hinweis, mit ./ für einen im Ordner zu beginnen, und die Knöpfe Abbrechen und Speichern.](screenshots/workspace-interpreter.webp)

Die Zeile zeigt den Pfad so, wie du ihn eingegeben hast, markiert mit *Nur hier*, und Snotra prüft ihn sofort: *bereit*, wenn er startet, *nicht gefunden*, wenn nicht. Ein Pfad mit `./` darf nicht aus dem Ordner herausführen; der Dialog sagt das unter dem Feld und bleibt offen. Zurück zum Interpreter aller Arbeitsräume kommst du mit *Wie überall* im selben Menü.

## Umgebungsvariablen für diesen Arbeitsraum setzen

[seit 1.41] Eine Variable, die jeder Befehl und jeder Python-Lauf in diesem Arbeitsraum braucht – ein `LANG`, ein `GOFLAGS`, ein Build-Cache –, setzt du am Ende von *Werkzeuge*, unter *Umgebungsvariablen*. Die Befehle bleiben einfach, und ein Programm mit mehr Spielraum behält seine Freigabe.

1. Klapp *Werkzeuge* auf und klick unter *Umgebungsvariablen* auf *Variable hinzufügen …*.
2. Gib den Namen ein, etwa `CACHE_DIR`, und den Wert, etwa `./.cache/build`. Ein Wert, der mit `./` beginnt, meint diesen Ordner; ein Ordner, den er nennt, wird vor dem Lauf angelegt.
3. Klick auf *Speichern* und bestätige im Dialog des Systems, der die Variable mit ihrem Wert nennt.

![Der Dialog Umgebungsvariable hinzufügen über der Raumseite: die Zeile, dass sie für jeden Befehl und jeden Python-Lauf in garden-planner gilt und andere Arbeitsräume ihre behalten, das Feld Name mit CACHE_DIR, das Feld Wert mit ./.cache/build, der Hinweis, dass ./ den Projektordner meint und nichts ersetzt wird, und die Knöpfe Abbrechen und Speichern.](screenshots/workspace-environment.webp)

![Die Gruppe Umgebungsvariablen am Ende von Werkzeuge: CACHE_DIR mit ./.cache/build und LANG mit de_DE.UTF-8, beide Nur hier, LANG mit ersetzt Überall; darunter LANG mit en_US.UTF-8, markiert mit Überall und hier ersetzt, und NO_COLOR mit 1, markiert mit Überall und gesetzt. Die Zeilen dieses Arbeitsraums enden mit ⋯, die anderen mit einem Pfeil; unten der Knopf Variable hinzufügen ….](screenshots/workspace-environment-rows.webp)

Die Zeile zeigt den Namen, den Wert, wie du ihn eingegeben hast, und *Nur hier*. Ihr ⋯-Menü bietet *Bearbeiten …*, um Name oder Wert zu ändern, und *Entfernen*. Variablen für alle Räume stehen in derselben Gruppe, markiert mit *Überall*, mit dem Pfeil zu *Einstellungen › Tools › Sicherheit*, wo du sie änderst. Setzt dieser Arbeitsraum denselben Namen, sagt seine Zeile *ersetzt Überall* und die andere *hier ersetzt*: Der Lauf bekommt den Wert dieses Arbeitsraums. Eine Variable an einer [Programmfreigabe](../../safety/sandbox/#ein-programm-auf-einen-pfad-lenken) geht für Läufe dieses Programms weiter beiden vor.

Jede Freigabekarte für einen Befehl oder Python nennt die Variablen unter *Umgebung*. Was abgelehnt wird und warum, steht unter [Umgebungsvariablen für jeden Lauf setzen](../../safety/tools-and-security/#umgebungsvariablen-für-jeden-lauf-setzen).

## Das Startmodell neuer Chats festlegen

[seit 1.41] Unter *Arbeitsweise* zeigt die Zeile *Standardmodell*, womit ein neuer Chat in diesem Arbeitsraum beginnt. Ohne eigene Wahl ist es das Modell, das du zuletzt gewählt hast, wie in jedem Arbeitsraum.

1. Klick in der Zeile *Standardmodell* auf ⋯.
2. Wähl eines der Modelle, die du eingerichtet hast. Das hier gewählte ist abgehakt.

![Der Bereich Arbeitsweise aufgeklappt: Standardmodus, Standardmodell als Nur hier markiert mit gpt-5, und Sandbox. Darüber das offene Menü der Zeile Standardmodell: gpt-5-mini und gpt-5 von OpenAI, gpt-5 abgehakt und fokussiert, qwen3-coder von LM Studio und Wie überall — neue Chats nehmen das zuletzt gewählte Modell.](screenshots/workspace-default-model.webp)

Ein neuer Chat in diesem Arbeitsraum beginnt jetzt damit; ein Modell, das du im Chat wählst, geht weiter vor. *Wie überall* führt zurück zum zuletzt gewählten Modell. Wird das Modell später entfernt oder ist nicht mehr eingerichtet, sagt die Zeile *nicht verfügbar*, und neue Chats nehmen das zuletzt gewählte Modell.

Mit der Tastatur: `Tab` bis ⋯, `Enter` oder `↓` öffnet das Menü, die Pfeiltasten, `Pos1` und `Ende` bewegen dich darin, `Enter` wählt aus, `Esc` schließt es und führt zurück zum Knopf.

## Was passiert

Die Seite zeigt fünf Bereiche:

| Bereich | Was er auflistet |
| --- | --- |
| **Daten** | Den Ordner selbst und Ordner außerhalb, die Snotra ohne Rückfrage lesen oder schreiben darf. |
| **Werkzeuge** | Die eingebauten Tools nach Gruppen, den Python-Interpreter, die [MCP-Server](../../customising/mcp-servers/), die Programme mit mehr Spielraum in der [Sandbox](../../safety/sandbox/) und [seit 1.41] die Umgebungsvariablen. |
| **Wissen** | [Skills](../../customising/skills/), [Regeln](../../customising/rules/), [`AGENTS.md`](../../customising/project-instructions/) und das [Gedächtnis](../../customising/memory/). |
| **Verbindungen** | Die Hosts, die Befehle ohne Rückfrage erreichen, und ob Snotra die Chats anderer Arbeitsräume lesen darf. |
| **Arbeitsweise** | Den [Modus](../../safety/choose-a-mode/) und [seit 1.41] das [Modell](../../chatting/model-and-reasoning/), mit denen neue Chats in diesem Raum beginnen, und ob die Sandbox an ist. |

Jede Zeile sagt, wo sie gilt und in welchem Zustand sie ist:

- ***Überall*** — gilt in jedem Arbeitsraum: ein Tool, geschaltet unter *Einstellungen › Tools › Autonomie*, ein MCP-Server, ein Programm oder Host, den du für alle Arbeitsräume erlaubt hast, deine eigenen Skills und Regeln.
- ***Nur hier*** — gehört zu diesem Arbeitsraum: was du *für diesen Arbeitsraum* erlaubt hast, ein Tool, Server oder Skill, den du *Nur hier an* geschaltet hast, die Einstellung der Sandbox, der Standardmodus und die Skills, Regeln, das Gedächtnis und die `AGENTS.md` im Ordner.
- [seit 1.41] ***Hier aus*** — in jedem anderen Arbeitsraum an, in diesem weggelassen. Der Chip hat einen gestrichelten Rand und eine durchgestrichene Stecknadel.
- **Der Zustand** — *an*, *aus*, *bereit*, *nicht installiert*, *Schlüssel fehlt*, *verbunden* und Ähnliches. *1 von 2 an* heißt, dass ein Teil der Tools einer Gruppe ausgeschaltet ist.

Das Ordner-Menü oben im Dateibaum zählt dieselben Zeilen oben für jeden Ordner, den du geöffnet hast: *bereit*, wenn es keine gibt, *1 fehlt*, wenn es eine gibt — siehe [Einen Ordner öffnen](../../getting-started/open-a-folder/).

Abgesehen vom ⋯-Menü und *Variable hinzufügen …* zeigt die Seite nur. Sie liest die Einstellungen neu, wenn du den Ordner wechselst, wenn sich eine Berechtigung oder ein Skill ändert und wenn du die Sprache umstellst. [seit 1.42] Solange sie offen ist, warten Chat und Dateien dahinter; Name und Pfad des Ordners bleiben oben im Dialog stehen, während du die Seite scrollst.

## Wenn es nicht klappt

- **Im Menü steht keine *Raumseite*.** Es ist kein Ordner offen. Öffne zuerst einen.
- **Ein Programm steht auf *nicht installiert*, obwohl es da ist.** Die Freigabe nennt das Programm über seine Datei. Wurde es an anderer Stelle neu installiert — ein anderes Homebrew-Präfix, ein neuer Versionsordner —, erlaube es unter *Einstellungen › Tools › Sicherheit* noch einmal.
- **Eine Zeile hat kein ⋯.** Nur eingebaute Tool-Gruppen, MCP-Server, deine eigenen und die System-Skills, Regeln, Gedächtnis und `AGENTS.md` des Ordners, das Lesen der Chats anderer Arbeitsräume, der Python-Interpreter, das Standardmodell und die eigenen Umgebungsvariablen dieses Arbeitsraums können je Arbeitsraum anders sein. Eine Variable mit *Überall* änderst du unter *Einstellungen › Tools › Sicherheit*. Für ein Programm, einen Host oder einen Ordner wählst du *Dieser Arbeitsraum*, wo du es in den Einstellungen erlaubst; eine einzelne Regeldatei schaltest du unter *Einstellungen › Wissen › Regeln*.
- **Die Python-Zeile sagt *nicht gefunden*, nachdem du hier einen Interpreter gesetzt hast.** Der Pfad startet nicht. Prüf ihn im Terminal — `./.venv/bin/python` aus dem Ordner heraus — oder wähl *Interpreter hier ändern …* und korrigier ihn.
- **Das Modell will die Chats anderer Arbeitsräume lesen und bekommt zu hören, dass das ausgeschaltet ist.** Das Lesen ist aus, solange dieser Arbeitsraum in der Zeile *Chats anderer Arbeitsräume lesen* nicht *Nur hier an* hat oder du es nicht unter *Einstellungen › Tools › Autonomie* für alle Arbeitsräume eingeschaltet hast.
- **Die Zeile sagt *Für … hat sich nichts geändert: Das Einschalten wurde nicht bestätigt*.** Du hast den Dialog für Shell-Befehle oder Python abgelehnt. Wähl noch einmal *Nur hier an* und bestätige ihn.
- **Eine Zeile sagt *Ein Teil davon ließ sich nicht lesen*.** Eine der Einstellungen ließ sich gerade nicht lesen. Öffne die Seite noch einmal; bleibt es so, sagt die Einstellungsseite mehr, zu der die Zeilen führen.
