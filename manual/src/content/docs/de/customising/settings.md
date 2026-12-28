---
title: Dich in den Einstellungen zurechtfinden
description: Die Bereiche der Einstellungen, was sofort wirkt und was erst mit Übernehmen, was im Bereich Allgemein steht und wo die Einstellungen früherer Versionen jetzt sind.
sidebar:
  order: 1
---

In den Einstellungen geht es um die App selbst: mit welchen Modellen und Schlüsseln sie arbeitet, wie sie aussieht, spricht und sich meldet. Sie öffnen sich über dem Fenster und lassen deinen Chat, wo er ist.

[seit 1.43] Was Snotra weiß und darf, steht nicht hier, sondern in der [Ausstattung](../../workspace/workspace-page/) über dem Dateibaum: für einen Arbeitsraum unter *Dieser Raum*, für alle unter *Global*.

## Die Einstellungen öffnen

*Snotra Agent › Einstellungen…* auf macOS, *Ansicht › Einstellungen…* auf Windows und Linux, oder `Cmd+,` / `Strg+,`. [seit 1.25] Oder klick auf das Zahnrad unten in der Arbeitsraum-Leiste links, beim Knopf für [Feedback](../../troubleshooting/send-feedback/); ohne die Leiste steht es unten in der Seitenleiste.

## Die Bereiche

| Bereich | Was darin steht |
| --- | --- |
| *Allgemein* | Das Aussehen, die Sprache und wie Snotra sich meldet — siehe [unten](#der-bereich-allgemein). |
| *Modelle* | Die [Modelle](../models/), die Snotra im Chat anbietet, jedes mit seinem Schlüssel, das Modell für [delegierte Aufgaben](../../chatting/delegate-tasks/#das-modell-für-aufgaben-wählen), deine eigenen [Preise](../../chatting/chat-cost/#eigene-preise) und das [Bildmodell](../built-in-tools/#bilderzeugung). |
| *Schlüssel* | [seit 1.43] Die Schlüssel für Dienste, die Snotra neben den Modellen nutzt: die für die [Websuche](../built-in-tools/#websuche). |

[seit 1.19] Das `?` oben neben dem Namen des Bereichs öffnet dieses Handbuch auf der Seite, um die es dort geht — in dem Fenster, das [Das Handbuch in Snotra](../../#das-handbuch-in-snotra) beschreibt. Die Listen der Ausstattung haben ebenfalls eines.

## Wann eine Änderung wirkt

- In *Allgemein* wirken Schalter, Erscheinungsbild und Sprache sofort, alles andere mit *Übernehmen*.
- In *Modelle* wirkt ein eigener Preis, sobald du ihn speicherst. Alles andere wirkt, wenn du auf *Übernehmen* klickst; *Schließen* ohne *Übernehmen* lässt es, wie es war.
- In *Schlüssel* gilt ein Schlüssel, sobald du auf *Schlüssel speichern* klickst. Einen, den du eingetippt und nicht gespeichert hast, behält *Übernehmen*.

## Der Bereich Allgemein

![Einstellungen › Allgemein: das Feld Name für Kommentare, die Schalter „Umgebungsinformationen mitschicken“ und „Nach jeder Antwort einen Satz schreiben lassen“, die Wahl zwischen Hell, Dunkel und System und die Sprache der Oberfläche.](screenshots/settings-general.webp)

- ***Name für Kommentare*** — [seit 1.32] der Name, mit dem jeder Kommentar in einer PDF- oder Markdown-Datei unterschrieben wird, neben dem Datum. Standardmäßig leer: Dann nimmt Snotra den vollen Namen deines Benutzerkontos, den das Feld grau anzeigt. Siehe [Eine Markdown-Datei kommentieren](../../workspace/comment-on-markdown/).
- ***Umgebungsinformationen mitschicken*** — nennt dem Modell den vollständigen Pfad des geöffneten Ordners (der deinen Benutzernamen enthält), ob es ein Git-Repository ist, deine Plattform, die Shell und das heutige Datum. Ohne das rät das Modell die Plattform für Befehle und datiert „letzte Woche“ nach seinem Trainingsstand. Standardmäßig an.
- ***Nach jeder Antwort einen Satz schreiben lassen*** — [seit 1.43] das Modell, das geantwortet hat, schreibt einen Satz dazu für die [Liste der Arbeitsräume](../../workspace/switch-workspace/#der-satz-dazu-wo-du-aufgehört-hast). Es bekommt deine letzte Frage und die Antwort, eine lange nur mit Anfang und Ende; die Anfrage zählt zu den Kosten des Chats. Ausgeschaltet wird nichts zusätzlich geschickt, und die Liste zeigt deine letzte Frage. Standardmäßig an.
- ***Erscheinungsbild*** — *Hell*, *Dunkel* oder [seit 1.26] *System*: Snotra folgt dann der hellen oder dunklen Einstellung von macOS, Windows oder Linux und wechselt mit, während es offen ist. Voreingestellt ist *Hell*. Diese Wahl bleibt auf diesem Rechner.
- ***Sprache der Oberfläche*** — Englisch oder Deutsch, sofort umgestellt. Sie gilt für Fenster und Menüleiste; was an das Modell geht, bleibt Englisch.
- ***Benachrichtigen, wenn Snotra auf deine Freigabe wartet*** — [seit 1.18] eine Systembenachrichtigung, wenn eine Freigabekarte wartet, während Snotra im Hintergrund ist oder die Karte in einem anderen Chat steht. Sie nennt den Chat und was wartet; ein Klick holt Snotra mit diesem Chat nach vorn. Standardmäßig an.
- ***Beim Start nach Updates suchen*** — [seit 1.24] fragt ein paar Sekunden nach jedem Start bei GitHub nach einer neueren Version und öffnet den Update-Dialog, wenn es eine gibt. Ausgeschaltet sucht Snotra nur, wenn du selbst nachfragst; siehe [Snotra Agent aktualisieren](../../updating/update-snotra/). Standardmäßig an.
- ***Skill-Vorschläge im Chat*** — wie Snotra den Skill findet, den es dir vorschlägt, wenn du `/` tippst; siehe [Dir einen Skill vorschlagen lassen](../skills/#dir-einen-skill-vorschlagen-lassen).
- ***Max. Tool-Runden*** — wie oft das Modell nacheinander Tools aufrufen darf, bevor der Chat anhält. Ein Schutz gegen Endlosschleifen; standardmäßig 14, höchstens 500.

## Wo die alten Einstellungen jetzt sind

[seit 1.43] Bis 1.42 stand in den Einstellungen auch, was in den Arbeitsräumen gilt. Das ist in die [Ausstattung](../../workspace/workspace-page/) gezogen:

| Bis 1.42 in den Einstellungen | Jetzt |
| --- | --- |
| *Alle Arbeitsräume › Übersicht* | Jeder Arbeitsraum hat seine Schalter in seiner eigenen Ausstattung. Die [Liste der Arbeitsräume](../../workspace/switch-workspace/) zeigt, was in jedem anders ist. |
| *Alle Arbeitsräume › Autonomie* | *Ausstattung › Autonomie & Sicherheit*; der Schalter eines Tools steht in seinem Fach, etwa *Ausstattung › Web*. Die geschützten Dateien stehen unter *Ausstattung › Global › Dateien*. |
| *Alle Arbeitsräume › Sicherheit* | Die Sandbox unter *Ausstattung › Autonomie & Sicherheit*; Ordner, Programme, Hosts und Variablen unter *Dateien* und *Befehle*, für diesen Raum und unter *Global*. |
| *Alle Arbeitsräume › Wissen* | *Ausstattung › Gedächtnis*, *Regeln* (mit `AGENTS.md`) und *Skills*, für diesen Raum und unter *Global*. |
| *Einrichtung* | MCP-Server unter *Ausstattung › Global › MCP-Server*, der Python-Interpreter unter *Ausstattung › Global › Befehle*. Die Schlüssel für die Websuche stehen in den Einstellungen unter *Schlüssel*, das Bildmodell unter *Modelle*. |
| *Allgemein › System-Prompt* | Die globale `AGENTS.md`, unter *Ausstattung › Global › Regeln*. Siehe [Was aus dem System-Prompt geworden ist](../project-instructions/#was-aus-dem-system-prompt-geworden-ist). |

**Was an war, bleibt an.** Jeder Arbeitsraum, den du schon geöffnet hattest, behält genau das, was dort an war. Was für alle aus war, ist jetzt in jedem von ihnen aus. Ein globaler Skill, den du ausgeschaltet hattest, steht unter *Ausstattung › Global › Skills* im Teil *Nicht benutzt*.

Die Einstellung, mit der neue Arbeitsräume ohne Sandbox begannen, gibt es nicht mehr: In einem neuen Arbeitsraum ist die Sandbox immer an.

## Wo die Einstellungen liegen

In deinem Profilordner, außerhalb der App und außerhalb deiner Projekte: `~/Library/Application Support/Snotra AI` auf macOS, `%APPDATA%\Snotra AI` auf Windows, `~/.config/Snotra AI` auf Linux. Schlüssel liegen dort verschlüsselt. Die Dateien musst du nicht anfassen; alles wird in der App eingestellt.

## Wenn es nicht klappt

- **Eine Einstellung ist nicht mehr da, wo sie war.** Siehe [Wo die alten Einstellungen jetzt sind](#wo-die-alten-einstellungen-jetzt-sind).
- **Eine Änderung wirkt nicht.** Was weder Schalter noch Erscheinungsbild, Sprache oder Suchschlüssel ist, braucht *Übernehmen*.
- ***Einstellungen konnten nicht geladen werden.*** Schließ die Einstellungen und öffne sie noch einmal. Bleibt es dabei, nennt die Meldung die Datei, die sich nicht lesen ließ.
- **Es erscheint keine Benachrichtigung.** Prüf den Schalter oben und die Mitteilungseinstellungen des Systems für Snotra Agent (unter macOS *Systemeinstellungen › Mitteilungen*). Die Zeile des Chats im Verlauf zeigt *Wartet auf deine Freigabe* ohnehin.
- ***System* bleibt hell (oder dunkel).** Snotra folgt dem, was das System als Vorliebe meldet: unter macOS *Systemeinstellungen › Erscheinungsbild*, unter Windows *Einstellungen › Personalisierung › Farben › Modus auswählen*, unter Linux dem hellen oder dunklen Stil der Arbeitsumgebung (in GNOME *Einstellungen › Darstellung*). Gibt eine Linux-Arbeitsumgebung den Stil nicht an Programme weiter, bleibt Snotra hell; wähl dort *Hell* oder *Dunkel*.
