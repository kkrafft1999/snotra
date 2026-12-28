---
title: Einen neuen Arbeitsraum einrichten
description: Öffnest du einen Ordner zum ersten Mal, begrüßt dich Snotra mit dem, was dort schon geht, und mit Vorschlägen für diesen Ordner. Tritt mit dem ein, was passt, richte ihn ein wie einen anderen Arbeitsraum, oder leg einfach los.
sidebar:
  order: 10
---

[seit 1.42] Ein Ordner, den du zum ersten Mal öffnest, ist sofort ein Arbeitsraum: Alles, was [global](../workspace-page/) ist, geht dort ohne Einrichtung. Die Begrüßung in der Mitte sagt das und schlägt vor, was zu diesem Ordner zusätzlich passt. Ein Blick und ein Klick genügen. [seit 1.43]

![Die Begrüßung des Arbeitsraums gartenplaner in der Mitte des Fensters: sein Zeichen mit einem Stift zum Ändern, die Zeile „Neuer Arbeitsraum“ mit dem Pfad, der Titel „So würde Snotra gartenplaner einrichten“ und der Satz, dass die Schalter die von garten-2026 sind. Darunter zwei Zeilen: „Mit Word-Dateien arbeiten“, angehakt, mit dem Grund „Der Skill docx. 2 Word-Dateien im Ordner“, und „gartenfotos lesen“, nicht angehakt, weil AGENTS.md dorthin verweist und der Ordner außerhalb dieses Ordners liegt. Es folgen eine Zeile mit dem, was schon da ist, eine mit dem, was hier aus ist, Im Web suchen, das Feld „Fehlt noch etwas?“ mit dem Knopf „Alles ansehen“ und die Knöpfe „Mit einem Ding eintreten“, „Einfach loslegen“ und „Einrichten wie …“.](screenshots/workspace-welcome.webp)

## Schritte

1. Klick auf das Plus in der Leiste am linken Rand und wähl den Ordner.
2. Sieh dir die Zeilen an, höchstens drei. Jede sagt, wofür sie gut ist und was Snotra gesehen hat. Nimm den Haken weg, wo du etwas nicht willst.
3. Fehlt etwas, tipp in das Feld ***Fehlt noch etwas?***, was du brauchst — zum Beispiel *Termine* —, und drück `Return`. Es wird eine weitere Zeile mit Haken. Ein Ordner, ein Programm, ein Host oder eine Variable, die du mit *Hinzufügen …* ergänzt, gilt sofort. `Cmd+J` / `Strg+J` bringt dich in das Feld.
4. Klick auf ***Mit 3 Dingen eintreten***; der Knopf zählt deine Haken. Ist ein Ordner außerhalb dieses Ordners dabei, lässt dich das System ihn bestätigen.

Vor dem Eintreten ändert sich nichts, und nichts davon musst du tun. Mit *Einfach loslegen*, einer Datei im Baum oder einer Frage im Chat kommst du jederzeit an der Begrüßung vorbei; was fehlt, ergänzt du später.

Das Zeichen vor dem Titel gehört zum Arbeitsraum. Klick darauf, um ein anderes zu wählen: siehe [Ein anderes Zeichen wählen](../switch-workspace/#ein-anderes-zeichen-wählen).

## Womit ein neuer Arbeitsraum beginnt

[seit 1.43] Ein neuer Arbeitsraum beginnt mit den Schaltern des Raums, den du zuletzt benutzt hast: ob er das globale Gedächtnis, die globalen Regeln und Skills mitnutzt, welche Werkzeuge und MCP-Server an sind, mit welchem Anbieter er sucht. Die Begrüßung nennt ihn: *Die Schalter sind die von garten-2026.*

Drei Dinge kommen nicht mit, egal wie der letzte Raum eingestellt war:

- **Python und die Shell sind aus.** Snotra [fragt auf einer Karte danach](../workspace-page/#wenn-snotra-etwas-braucht-das-hier-aus-ist), wenn die Arbeit sie braucht.
- **Die Chats anderer Arbeitsräume sind aus**, genauso.
- **Die Sandbox ist an.** Ausschalten kannst du sie erst danach, in der Ausstattung.

## Anders überlegt?

Nach dem Eintreten führt eine Zeile oben in der Seitenleiste *Zurück zur Auswahl*. [seit 1.43] Dort stehen dieselben Zeilen mit denselben Haken. Setz oder entfern Haken und tritt noch einmal ein: Snotra ergänzt, was neu ist, und nimmt zurück, was keinen Haken mehr hat. *So lassen* ändert nichts.

Die Zeile bleibt bis zu deiner ersten Nachricht. Sie geht auch, wenn du einen anderen Ordner öffnest oder sie mit ihrem Kreuz schließt. Danach änderst du alles in der [Ausstattung](../workspace-page/).

Sagst du auf die Frage des Systems nein, trittst du ohne dieses eine Ding ein, alles andere kommt mit, und die Zeile sagt, was draußen geblieben ist.

## Was Snotra vorschlägt

| Snotra sieht | Es schlägt vor |
| ------------ | -------------- |
| Der Ordner liegt in einer geteilten OneDrive-Bibliothek | *Vor jedem Schritt fragen* — der Modus *Immer fragen*, weil andere jede Änderung sehen |
| Eine `.gitlab-ci.yml` und einen MCP-Server für GitLab, der eingerichtet, hier aber nicht an ist | Mit diesem Server arbeiten |
| Word-, Excel-, PowerPoint- oder PDF-Dateien und einen Skill von dir dafür, der aus ist | Mit diesen Dateien arbeiten — der Skill, hier eingeschaltet |
| `AGENTS.md` nennt einen Ordner außerhalb dieses Ordners | Diesen Ordner lesen — nie für dich angehakt |

Drei Vorschläge siehst du, in der Reihenfolge dieser Tabelle; von mehreren Dateiarten steht die mit den meisten Dateien vorn. Der Rest wartet hinter *2 weitere Vorschläge*, ohne Haken.

Die Vorschläge kommen aus festen Regeln, nicht vom Modell: Sie kosten nichts, und nichts über den Ordner verlässt deinen Computer. Snotra sieht sich die Namen der Dateien an und die Pfade in `AGENTS.md`, sonst nichts.

## Einrichten wie ein anderer Arbeitsraum

Hat ein anderer deiner Arbeitsräume etwas Eigenes, steht *Einrichten wie …* neben den Knöpfen der Begrüßung.

![Der Dialog „gartenplaner einrichten wie garten-2026?“. „Kommt mit · 3“: Befehle ausführen hier einschalten, wofür das System eigens nachfragt, Im Web suchen hier weglassen und „Immer fragen“ als Standardmodus, alle angehakt. „Zu gewähren · 3“, nichts angehakt: Verbindung zu api.open-meteo.com, Programm curl mit api.open-meteo.com, ein Pfad mit der Endung gartenfotos zum Lesen, außerhalb dieses Ordners. „Nicht kopiert · 1“: Sandbox aus, die du je Arbeitsraum selbst ausschaltest. Unten der Hinweis, dass es eine Kopie ist, und die Knöpfe „Abbrechen“ und „3 übernehmen“.](screenshots/set-up-like.webp)

1. Klick auf *Einrichten wie …* und wähl den Arbeitsraum.
2. Geh die Liste durch:
   - ***Kommt mit*** — was dieser Arbeitsraum für sich ein- oder ausgeschaltet hat, seine Einstellungen, *Immer fragen* und Regeln, die blockieren. Schon angehakt.
   - ***Zu gewähren*** — Verbindungen, Programme mit ihren Hosts und Ordner außerhalb. Nichts davon ist angehakt: Was ein Ordner darf, sagt nichts über den anderen, deshalb entscheidest du jedes für sich.
   - ***Nicht kopiert*** — die ausgeschaltete Sandbox, *Auto*, Regeln, die erlauben, Umgebungsvariablen, Hilfsskripte und was ein Programm über seine Hosts hinaus darf. Brauchst du es hier, richte es in der Ausstattung ein.
3. Klick auf ***übernehmen***. Der Systemdialog nennt jede Verbindung, jedes Programm und jeden Ordner, den du angehakt hast; bestätige ihn dort. Was du hier übernimmst, gilt sofort, noch bevor du eintrittst.

Es ist eine Kopie. Was du später in einem der beiden änderst, ändert den anderen nicht.

## Was passiert

- Was mitkommt, gilt nur in diesem Arbeitsraum, und du änderst es jederzeit unter *Dieser Raum* in der [Ausstattung](../workspace-page/#die-ausstattung-in-der-seitenleiste-nutzen). Jeder andere bleibt, wie er ist.
- Die Begrüßung kommt einmal je Ordner. Willst du sie noch einmal sehen, öffne die [Ausstattung](../workspace-page/#die-ausstattung-in-der-seitenleiste-nutzen) und klick an ihrem Fuß auf *Begrüßung zeigen* — die Vorschläge passen dann zu dem, was der Ordner inzwischen hat.
- Ein Ordner mit [Einrichtungsliste](../setup-list/) zeigt stattdessen die Liste. Ein Ordner, den du verschoben hast, kann [seine Einrichtung mitnehmen](../moved-folder/).

## Wenn es nicht klappt

- **Es kommt keine Begrüßung.** Der Ordner ist für Snotra nicht neu: Er stand in der Liste der letzten Ordner, hat Chats, oder es ist schon etwas für ihn eingerichtet. *Begrüßung zeigen* am Fuß der Ausstattung holt sie.
- **Es gibt kein *Einrichten wie …*.** Kein anderer Arbeitsraum hat bisher etwas Eigenes, oder sein Ordner ist nicht mehr da. Einen Ordner, den es nicht mehr gibt, kopierst du nicht, sondern [nimmst seine Einrichtung mit](../moved-folder/).
- **Ein Skill wird nicht vorgeschlagen.** Snotra geht nach dem Namen des Skills — `docx`, `firmen-word-vorlage` — und schlägt nur einen vor, der hier aus ist. Jeden anderen Skill findest du über das Feld *Fehlt noch etwas?*.
