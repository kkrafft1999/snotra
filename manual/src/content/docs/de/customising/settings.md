---
title: Dich in den Einstellungen zurechtfinden
description: Die Bereiche der Einstellungen, die Übersicht aller Arbeitsräume, was sofort wirkt und was erst mit Übernehmen, und was im Bereich Allgemein steht.
sidebar:
  order: 1
---

Alles, was du für Snotra als Ganzes einrichtest, steht an einer Stelle: in den Einstellungen. Sie öffnen sich über dem Fenster und lassen deinen Chat, wo er ist. Was ein Arbeitsraum für sich hat — seinen Standardmodus, seine Sandbox, die Tools, Programme, Hosts und Regeln nur für ihn —, stellst du in seiner [Ausstattung](../../workspace/workspace-page/) ein.

## Die Einstellungen öffnen

*Snotra Agent › Einstellungen…* auf macOS, *Ansicht › Einstellungen…* auf Windows und Linux, oder `Cmd+,` / `Strg+,`. [seit 1.25] Oder klick auf das Zahnrad unten in der Seitenleiste, neben dem Knopf für [Feedback](../../troubleshooting/send-feedback/). Menü und Tastenkürzel bleiben, wenn du die Seitenleiste ausblendest.

## Die Bereiche

| Bereich | Was darin steht |
| --- | --- |
| *Modelle* | Die Modelle, die Snotra im Chat anbietet, mit ihrem Zugang. Siehe [Deine Modelle verwalten](../models/). |
| *Alle Arbeitsräume › Übersicht* | [seit 1.42] Jeder Arbeitsraum neben der Grundausstattung: welche Skills, Werkzeuge und MCP-Server wo gelten. Siehe [Alle Arbeitsräume auf einen Blick](#alle-arbeitsräume-auf-einen-blick). |
| *Alle Arbeitsräume › Autonomie* | Wie selbstständig Snotra handelt, und mit welchen Tools, in jedem Arbeitsraum. Siehe [Sehen und ändern, was Snotra darf](../../safety/tools-and-security/). |
| *Alle Arbeitsräume › Sicherheit* | [seit 1.26] Die Sandbox jedes Arbeitsraums: was in allen offen ist, und der Standard für neue. Siehe [Befehle in der Sandbox ausführen](../../safety/sandbox/#die-sandbox-einrichten). |
| *Alle Arbeitsräume › Wissen* | [seit 1.30] Was Snotra in jedem Chat liest: *Fakten* (das Gedächtnis), *Regeln*, *Abläufe* (die Skills), *AGENTS.md* und *Letzte Änderungen* — die von Snotra und die aus einem Hinweis — mit ihrem Rückgängig. Siehe [Skills nutzen](../skills/), [Snotra Regeln geben](../rules/#regeln-sehen-und-ausschalten), [Snotra etwas merken lassen](../memory/) und [Einem Projekt seine Anweisungen geben](../project-instructions/). |
| *Einrichtung* | Die Schlüssel und Verbindungen, die jeder Arbeitsraum nutzt: der Python-Interpreter, der Schlüssel für die Websuche, das Bildmodell und die MCP-Server. Siehe [Die eingebauten Tools einrichten](../built-in-tools/) und [Einen MCP-Server anbinden](../mcp-servers/). |
| *Allgemein* | Anweisungen für jeden Chat, das Aussehen, die Sprache — siehe unten. |

[seit 1.42] *Übersicht*, *Autonomie*, *Sicherheit* und *Wissen* stehen zusammen unter der Überschrift *Alle Arbeitsräume*: Was darin steht, ist die **Grundausstattung**, mit der jeder Arbeitsraum beginnt. Ein Arbeitsraum kann auf seiner Seite etwas dazunehmen oder weglassen; die Übersicht zeigt, wo er das tut. *Einrichtung* steht für sich. Bis 1.41 standen *Autonomie*, *Sicherheit* und *Einrichtung* unter einer Überschrift *Tools*, und *Autonomie* und *Sicherheit* hielten auch den eigenen Standardmodus, die Sandbox und die Regeln des geöffneten Arbeitsraums.

[seit 1.19] Das `?` oben neben dem Namen des Bereichs und neben vielen Überschriften darin öffnet dieses Handbuch auf der Seite und an dem Abschnitt, um die es dort geht — in dem Fenster, das [Das Handbuch in Snotra](../../#das-handbuch-in-snotra) beschreibt.

## Alle Arbeitsräume auf einen Blick

[seit 1.42] *Einstellungen › Alle Arbeitsräume › Übersicht* stellt jeden Arbeitsraum, den du geöffnet hast, neben die Grundausstattung. So siehst du in einer Tabelle, wo ein Skill, ein Werkzeug oder ein MCP-Server gilt — und schaltest es dort um.

![Einstellungen › Alle Arbeitsräume › Übersicht: eine Tabelle, deren Zeilen nach Fächern geordnet sind, jedes mit seinem Symbol — Skills unter Abläufe, Lesen & Suchen, Schreiben und Weitere Werkzeuge unter Dateien, Python ausführen unter Befehle; die graue Spalte Grundausstattung und die Arbeitsräume garden-planner und invoice-tool als Spalten, mit Zellen wie an, nur hier und hier aus.](screenshots/settings-workspaces-overview.webp)

### Was du brauchst

Mindestens einen Ordner, den du in Snotra geöffnet hast. Jeder Ordner, den du geöffnet hast, ist eine Spalte, auch die, die gerade nicht offen sind.

### Schritte

1. Öffne *Einstellungen › Alle Arbeitsräume › Übersicht*.
2. Lies eine Zeile von links nach rechts: Die graue Spalte *Grundausstattung* sagt, ob der Eintrag in jedem Arbeitsraum an ist; jede Arbeitsraum-Spalte sagt, was dort gilt.
3. Klick auf eine Zelle, um sie umzuschalten. In einer Arbeitsraum-Spalte nimmst du den Eintrag dort dazu oder lässt ihn dort weg; in der grauen Spalte schaltest du die Grundausstattung um, und jeder Arbeitsraum, der es nicht anders festgelegt hat, folgt ihr.
4. Um einen Arbeitsraum ganz einzurichten, klick oben in seiner Spalte auf seinen Namen: Die Einstellungen schließen sich, und seine [Ausstattung](../../workspace/workspace-page/) öffnet sich.

### Was dann passiert

Eine Zelle sagt in Worten, was gilt:

| Zelle | Bedeutet |
| --- | --- |
| *an* | An, wie in der Grundausstattung. |
| *nur hier* | In der Grundausstattung aus, für diesen Arbeitsraum dazugenommen. |
| *hier aus* | In der Grundausstattung an, in diesem Arbeitsraum weggelassen. |
| *liest nur* | [seit 1.43] Ein MCP-Server, der in diesem Arbeitsraum nur seine lesenden Tools behält. Ein Klick lässt ihn weg, noch einer holt ihn genauso zurück. Geändert wird das in der [Ausstattung](../../workspace/workspace-page/#einen-mcp-server-hier-nur-lesen-lassen). |
| *aus* | Aus, wie in der Grundausstattung. |
| *2 von 3* | Eine Tool-Gruppe, in der nur ein Teil der Tools an ist. Ein Klick schaltet alle an. |

[seit 1.43] Die Zeilen sind nach den Fächern der [Ausstattung](../../workspace/workspace-page/#was-die-ansicht-zeigt) geordnet, in ihrer Reihenfolge: deine eigenen Skills und die eingebauten unter *Abläufe*, die Werkzeuge für Dateien unter *Dateien*, Befehle, Python und jeder Host, der für sie offen gehalten wird, unter *Befehle*, dann *Web*, deine *MCP-Server*, *Bilder* und *Frühere Chats*. Die eigenen Skills eines Ordners aus seinem Ordner `.agents/skills` gehören nur ihm und stehen nicht in der Liste.

Eine Änderung wirkt sofort, wie in der Ausstattung. Was einen Schutz lockert — *Ausführen* einschalten, einen Host offen halten —, bestätigst du zuerst in einem Systemdialog; brichst du ihn ab, bleibt die Zelle, wie sie war.

Ein Host, der für jeden Arbeitsraum offen ist, ist in allen offen: Seine Zellen in den Arbeitsraum-Spalten sagen *an* und lassen sich für einen einzelnen Arbeitsraum nicht ausschalten. Schließ ihn in der grauen Spalte, oder halte ihn nur dort offen, wo er gebraucht wird.

Die Tastatur bewegt sich durch die Tabelle wie durch eine Tabellenkalkulation: `Tab` erreicht sie, die Pfeiltasten gehen von Zelle zu Zelle, `Pos1` und `Ende` an Anfang und Ende einer Zeile, `Leertaste` oder `Enter` schalten die Zelle um.

### Wenn es nicht klappt

- **Die Spalte eines Arbeitsraums sagt *Ordner fehlt*.** Der Ordner wurde verschoben oder gelöscht; seine Einstellungen sind noch gespeichert, und seine Zellen lassen sich nicht umschalten. Klick unter seinem Namen auf *Einstellungen entfernen*, wenn du sie nicht mehr brauchst, oder [nimm sie an seinen neuen Ort mit](../../workspace/moved-folder/).
- **Eine Zelle ändert sich nicht.** Der Systemdialog wurde abgebrochen, oder Snotra hat die Änderung abgelehnt; die Zeile über der Tabelle sagt, warum.
- **Ein Tool fehlt in seiner Gruppe.** Ein Tool, das noch nicht eingerichtet ist — die Websuche ohne Schlüssel etwa —, richtest du zuerst unter *Einstellungen › Einrichtung* ein.

## Wann eine Änderung wirkt

Die Zeile unten in jedem Bereich sagt es, weil es sich unterscheidet:

- *Modelle* und die Häkchen unter *Alle Arbeitsräume › Wissen › Abläufe* wirken, wenn du auf *Übernehmen* klickst. *Schließen* ohne *Übernehmen* lässt sie, wie sie waren.
- *Alle Arbeitsräume › Übersicht*, *Autonomie*, *Sicherheit* und der Rest von *Wissen* wirken sofort.
- Unter *Einrichtung* wird ein Schlüssel mit seinem eigenen Knopf gespeichert und ein MCP-Server sofort; Interpreter und Bildmodell warten auf *Übernehmen*.
- Unter *Allgemein* wirken Schalter, Erscheinungsbild und Sprache sofort; die Textfelder warten auf *Übernehmen*.

## Der Bereich Allgemein

![Einstellungen › Allgemein: ein Textfeld für den System-Prompt, der Schalter „Umgebungsinformationen mitschicken“ und die Wahl zwischen Hell, Dunkel und System.](screenshots/settings-general.webp)

- ***System-Prompt*** — deine eigenen Anweisungen für jedes Gespräch: eine Rolle, ein Ton, feste Regeln. Geht unverändert an das Modell. Standardmäßig leer; Snotra setzt hier nichts Eigenes.
- ***Name für Kommentare*** — [seit 1.32] der Name, mit dem jeder Kommentar in einer PDF- oder Markdown-Datei unterschrieben wird, neben dem Datum. Standardmäßig leer: Dann nimmt Snotra den vollen Namen deines Benutzerkontos, den das Feld grau anzeigt. Siehe [Eine Markdown-Datei kommentieren](../../workspace/comment-on-markdown/).
- ***Umgebungsinformationen mitschicken*** — nennt dem Modell den vollständigen Pfad des geöffneten Ordners (der deinen Benutzernamen enthält), ob es ein Git-Repository ist, deine Plattform, die Shell und das heutige Datum. Ohne das rät das Modell die Plattform für Befehle und datiert „letzte Woche“ nach seinem Trainingsstand. Standardmäßig an.
- ***Nach jeder Antwort einen Satz schreiben lassen*** — [seit 1.43] das Modell, das geantwortet hat, schreibt einen Satz dazu für die [Liste der Arbeitsräume](../../workspace/switch-workspace/#der-satz-dazu-wo-du-aufgehört-hast). Es bekommt deine letzte Frage und die Antwort, eine lange nur mit Anfang und Ende; die Anfrage zählt zu den Kosten des Chats. Ausgeschaltet wird nichts zusätzlich geschickt, und die Liste zeigt deine letzte Frage. Standardmäßig an.
- ***Erscheinungsbild*** — *Hell*, *Dunkel* oder [seit 1.26] *System*: Snotra folgt dann der hellen oder dunklen Einstellung von macOS, Windows oder Linux und wechselt mit, während es offen ist. Voreingestellt ist *Hell*. Diese Wahl bleibt auf diesem Rechner.
- ***Sprache der Oberfläche*** — Englisch oder Deutsch, sofort umgestellt. Sie gilt für Fenster und Menüleiste; was an das Modell geht, bleibt Englisch.
- ***Benachrichtigen, wenn Snotra auf deine Freigabe wartet*** — [seit 1.18] eine Systembenachrichtigung, wenn eine Freigabekarte wartet, während Snotra im Hintergrund ist oder die Karte in einem anderen Chat steht. Sie nennt den Chat und was wartet; ein Klick holt Snotra mit diesem Chat nach vorn. Standardmäßig an.
- ***Beim Start nach Updates suchen*** — [seit 1.24] fragt ein paar Sekunden nach jedem Start bei GitHub nach einer neueren Version und öffnet den Update-Dialog, wenn es eine gibt. Ausgeschaltet sucht Snotra nur, wenn du selbst nachfragst; siehe [Snotra Agent aktualisieren](../../updating/update-snotra/). Standardmäßig an.
- ***Max. Tool-Runden*** — wie oft das Modell nacheinander Tools aufrufen darf, bevor der Chat anhält. Ein Schutz gegen Endlosschleifen; standardmäßig 14, höchstens 500.

## Wo die Einstellungen liegen

In deinem Profilordner, außerhalb der App und außerhalb deiner Projekte: `~/Library/Application Support/Snotra AI` auf macOS, `%APPDATA%\Snotra AI` auf Windows, `~/.config/Snotra AI` auf Linux. Schlüssel liegen dort verschlüsselt. Die Dateien musst du nicht anfassen; alles wird in der App eingestellt.

## Wenn es nicht klappt

- **Eine Änderung wirkt nicht.** Bei *Modelle*, *Alle Arbeitsräume › Wissen › Abläufe* und den Textfeldern unter *Allgemein* auf *Übernehmen* klicken.
- ***Einstellungen konnten nicht geladen werden.*** Schließ die Einstellungen und öffne sie noch einmal. Bleibt es dabei, nennt die Meldung die Datei, die sich nicht lesen ließ.
- **Es erscheint keine Benachrichtigung.** Prüf den Schalter oben und die Mitteilungseinstellungen des Systems für Snotra Agent (unter macOS *Systemeinstellungen › Mitteilungen*). Die Zeile des Chats im Verlauf zeigt *Wartet auf deine Freigabe* ohnehin.
- ***System* bleibt hell (oder dunkel).** Snotra folgt dem, was das System als Vorliebe meldet: unter macOS *Systemeinstellungen › Erscheinungsbild*, unter Windows *Einstellungen › Personalisierung › Farben › Modus auswählen*, unter Linux dem hellen oder dunklen Stil der Arbeitsumgebung (in GNOME *Einstellungen › Darstellung*). Gibt eine Linux-Arbeitsumgebung den Stil nicht an Programme weiter, bleibt Snotra hell; wähl dort *Hell* oder *Dunkel*.
