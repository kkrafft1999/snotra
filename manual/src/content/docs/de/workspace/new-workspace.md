---
title: Einen neuen Arbeitsraum einrichten
description: Öffnest du einen Ordner zum ersten Mal, begrüßt dich Snotra mit dem, was dort schon geht, und mit Vorschlägen für diesen Ordner. Übernimm, was passt, richte ihn ein wie einen anderen Arbeitsraum, oder leg einfach los.
sidebar:
  order: 10
---

[seit 1.42] Ein Ordner, den du zum ersten Mal öffnest, ist sofort ein Arbeitsraum: Alles, was du in jedem Ordner nutzt — deine *Grundausstattung* —, geht dort ohne Einrichtung. Die Begrüßung in der Mitte zeigt das und schlägt vor, was zu diesem Ordner zusätzlich passt.

![Die Begrüßung des Arbeitsraums gartenplaner in der Mitte des Fensters, unter der Zeile „Neuer Arbeitsraum“. „Schon da“: Dateien, Befehle, Python und AGENTS.md. „Vorschläge für diesen Ordner · 2“: den Skill docx hier einschalten, angehakt, mit dem Grund „2 Word-Dateien im Ordner“; einen Pfad mit der Endung gartenfotos lesen, nicht angehakt, weil AGENTS.md dorthin verweist und er außerhalb dieses Ordners liegt. Darunter die Knöpfe „1 übernehmen“, „Einfach loslegen“ und „Raumseite“ und die Zeile „Einrichten wie“ mit dem Arbeitsraum garten-2026 und dem Knopf „Auswählen …“.](screenshots/workspace-welcome.webp)

## Schritte

1. Öffne den Ordner: Klick auf den Namen des Ordners über dem Dateibaum, dann auf *Ordner öffnen …*.
2. Sieh dir ***Vorschläge für diesen Ordner*** an. Jede Zeile sagt, was Snotra gesehen hat. Hak an, was du willst, und nimm den Haken weg, wo nicht.
3. Klick auf ***übernehmen***. Ist ein Ordner außerhalb dieses Ordners dabei, lässt dich das System ihn bestätigen.
4. Klick auf ***Einfach loslegen***. Die Mitte zeigt die `README.md` des Ordners, wenn er eine hat.

Nichts davon musst du tun. Mit *Einfach loslegen*, einer Datei im Baum oder einer Frage im Chat kommst du jederzeit an der Begrüßung vorbei; was fehlt, ergänzt du später.

## Was Snotra vorschlägt

| Snotra sieht | Es schlägt vor |
| ------------ | -------------- |
| Word-, Excel-, PowerPoint- oder PDF-Dateien und einen Skill von dir dafür, der aus ist | Den Skill hier einschalten |
| Eine `.gitlab-ci.yml` und einen MCP-Server für GitLab, der eingerichtet, hier aber nicht an ist | Den Server hier einschalten |
| Der Ordner liegt in einer geteilten OneDrive-Bibliothek | *Immer fragen* als Standardmodus, weil andere jede Änderung sehen |
| `AGENTS.md` nennt einen Ordner außerhalb dieses Ordners | Diesen Ordner lesen — nie für dich angehakt |

Die Vorschläge kommen aus festen Regeln, nicht vom Modell: Sie kosten nichts, und nichts über den Ordner verlässt deinen Computer. Snotra sieht sich die Namen der Dateien an und die Pfade in `AGENTS.md`, sonst nichts.

## Einrichten wie ein anderer Arbeitsraum

Hat ein anderer deiner Arbeitsräume etwas Eigenes, endet die Begrüßung mit *Einrichten wie*.

![Der Dialog „gartenplaner einrichten wie garten-2026?“. „Kommt mit · 2“: web_search hier weglassen und „Immer fragen“ als Standardmodus, beide angehakt. „Zu gewähren · 3“, nichts angehakt: Verbindung zu api.open-meteo.com, Programm curl mit api.open-meteo.com, ein Pfad mit der Endung gartenfotos zum Lesen, außerhalb dieses Ordners. „Nicht kopiert · 1“: Sandbox aus, die du je Arbeitsraum selbst ausschaltest. Unten der Hinweis, dass es eine Kopie ist, und die Knöpfe „Abbrechen“ und „2 übernehmen“.](screenshots/set-up-like.webp)

1. Wähl den Arbeitsraum und klick auf *Auswählen …*.
2. Geh die Liste durch:
   - ***Kommt mit*** — was dieser Arbeitsraum für sich ein- oder ausgeschaltet hat, seine Einstellungen, *Immer fragen* und Regeln, die blockieren. Schon angehakt.
   - ***Zu gewähren*** — Verbindungen, Programme mit ihren Hosts und Ordner außerhalb. Nichts davon ist angehakt: Was ein Ordner darf, sagt nichts über den anderen, deshalb entscheidest du jedes für sich.
   - ***Nicht kopiert*** — die ausgeschaltete Sandbox, *Auto*, Regeln, die erlauben, Umgebungsvariablen, Hilfsskripte und was ein Programm über seine Hosts hinaus darf. Brauchst du es hier, richte es auf der Raumseite ein.
3. Klick auf ***übernehmen***. Der Systemdialog nennt jede Verbindung, jedes Programm und jeden Ordner, den du angehakt hast; bestätige ihn dort.

Es ist eine Kopie. Was du später in einem der beiden änderst, ändert den anderen nicht.

## Was passiert

- Was du übernimmst, gilt nur in diesem Arbeitsraum. Jeder andere bleibt, wie er ist.
- Die Begrüßung kommt einmal je Ordner. Willst du sie noch einmal sehen, öffne die [Raumseite](../workspace-page/) und klick auf *Begrüßung zeigen* — die Vorschläge passen dann zu dem, was der Ordner inzwischen hat.
- Ein Ordner mit [Einrichtungsliste](../setup-list/) zeigt stattdessen die Liste. Ein Ordner, den du verschoben hast, kann [seine Einrichtung mitnehmen](../moved-folder/).

## Wenn es nicht klappt

- **Es kommt keine Begrüßung.** Der Ordner ist für Snotra nicht neu: Er stand in der Liste der letzten Ordner, hat Chats, oder es ist schon etwas für ihn eingerichtet. *Begrüßung zeigen* auf der Raumseite holt sie.
- **Es gibt kein *Einrichten wie*.** Kein anderer Arbeitsraum hat bisher etwas Eigenes, oder sein Ordner ist nicht mehr da. Einen Ordner, den es nicht mehr gibt, kopierst du nicht, sondern [nimmst seine Einrichtung mit](../moved-folder/).
- **Ein Skill wird nicht vorgeschlagen.** Snotra geht nach dem Namen des Skills — `docx`, `firmen-word-vorlage` — und schlägt nur einen vor, der hier aus ist. Jeden anderen Skill schaltest du auf der Raumseite ein.
