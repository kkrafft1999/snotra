---
title: Einen neuen Arbeitsraum einrichten
description: Öffnest du einen Ordner zum ersten Mal, begrüßt dich Snotra mit dem, was dort schon geht, und mit Vorschlägen für diesen Ordner. Übernimm, was passt, oder leg einfach los.
sidebar:
  order: 9
---

[seit 1.42] Ein Ordner, den du zum ersten Mal öffnest, ist sofort ein Arbeitsraum: Alles, was du in jedem Ordner nutzt — deine *Grundausstattung* —, geht dort ohne Einrichtung. Die Begrüßung in der Mitte zeigt das und schlägt vor, was zu diesem Ordner zusätzlich passt.

![Die Begrüßung des Arbeitsraums gartenplaner in der Mitte des Fensters, unter der Zeile „Neuer Arbeitsraum“. „Schon da“: Dateien, Befehle, Python und AGENTS.md. „Vorschläge für diesen Ordner · 2“: den Skill docx hier einschalten, angehakt, mit dem Grund „2 Word-Dateien im Ordner“; einen Pfad mit der Endung gartenfotos lesen, nicht angehakt, weil AGENTS.md dorthin verweist und er außerhalb dieses Ordners liegt. Darunter die Knöpfe „1 übernehmen“, „Einfach loslegen“ und „Raumseite“.](screenshots/workspace-welcome.webp)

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

## Was passiert

- Was du übernimmst, gilt nur in diesem Arbeitsraum. Jeder andere bleibt, wie er ist.
- Die Begrüßung kommt einmal je Ordner. Willst du sie noch einmal sehen, öffne die [Raumseite](../workspace-page/) und klick auf *Begrüßung zeigen* — die Vorschläge passen dann zu dem, was der Ordner inzwischen hat.
- Ein Ordner mit [Einrichtungsliste](../setup-list/) zeigt stattdessen die Liste. Ein Ordner, den du verschoben hast, kann [seine Einrichtung mitnehmen](../moved-folder/).

## Wenn es nicht klappt

- **Es kommt keine Begrüßung.** Der Ordner ist für Snotra nicht neu: Er stand in der Liste der letzten Ordner, hat Chats, oder es ist schon etwas für ihn eingerichtet. *Begrüßung zeigen* auf der Raumseite holt sie.
- **Ein Skill wird nicht vorgeschlagen.** Snotra geht nach dem Namen des Skills — `docx`, `firmen-word-vorlage` — und schlägt nur einen vor, der hier aus ist. Jeden anderen Skill schaltest du auf der Raumseite ein.
