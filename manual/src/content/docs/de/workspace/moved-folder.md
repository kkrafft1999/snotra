---
title: Die Einrichtung eines verschobenen Ordners mitnehmen
description: Verschiebst du einen Ordner oder benennst ihn um, bietet Snotra an, seine Einrichtung an den neuen Ort mitzunehmen — was du dort gewährt hast, eigene Werkzeuge und Einstellungen und die Chats. Es fragt immer zuerst.
sidebar:
  order: 13
---

[seit 1.42] Was du für einen Arbeitsraum einrichtest, bleibt auf diesem Computer und hängt am Pfad des Ordners. Verschiebst du den Ordner oder benennst ihn um, kann die Einrichtung mitziehen: die Hosts, Programme und Ordner, die du gewährt hast, die Sandbox-Einstellung, Standardmodus und Regeln, Umgebungsvariablen, eigene Werkzeuge, Skills und Einstellungen des Arbeitsraums und seine Chats.

![Der Dialog „Einrichtung von gartenplaner mitnehmen?“ über dem Fenster, unter der Zeile „Verschobener Arbeitsraum“. Er sagt, dass dieser Ordner die ID des Arbeitsraums unter einem Pfad mit der Endung garten-2026 trägt und es den Ordner dort nicht mehr gibt. „Kommt mit · 5“: Verbindung zu api.open-meteo.com; Programm curl mit api.open-meteo.com; ein Pfad mit der Endung gartenfotos zum Lesen; „Immer fragen“ als Standardmodus; dazu eigene Werkzeuge, Skills und Einstellungen, hier die Shell. Unten der Hinweis, dass eine Kopie eines Ordners dieselbe ID trägt, und die Knöpfe „Nicht jetzt“ und „Mitnehmen“.](screenshots/workspace-moved.webp)

## Was du brauchst

Den Ordner an seinem neuen Ort, und am alten Ort nichts mehr. Die Einrichtung eines Ordners, der noch da ist, nimmt Snotra nie.

## Schritte

**Der Ordner hat eine [Einrichtungsliste](../setup-list/).** Öffne ihn am neuen Ort. Die Liste trägt eine ID, und daran erkennt Snotra den Arbeitsraum.

1. Lies, was unter *Kommt mit* steht.
2. Klick auf ***Mitnehmen*** und bestätige den Systemdialog. Er nennt jeden Host, jedes Programm und jeden Ordner noch einmal.

**Der Ordner hat keine Einrichtungsliste**, oder du willst vom alten Eintrag ausgehen:

1. Klick auf die vier Quadrate oben in der Leiste am linken Rand. Der alte Eintrag zeigt *Ordner fehlt*.
2. Klick auf den Eintrag — *Suchen …* — und wähl den Ordner dort aus, wo er jetzt liegt. Snotra öffnet ihn und bietet die Einrichtung des alten im selben Dialog an.

## Was passiert

- Die Einrichtung gehört ab jetzt zum neuen Pfad. Für den alten bleibt nichts gespeichert, und sein Eintrag verschwindet aus der Liste der Ordner.
- [seit 1.43] Der Arbeitsraum behält sein [Zeichen](../switch-workspace/#ein-anderes-zeichen-wählen).
- Was der Ordner am neuen Ort schon hatte, bleibt; das Mitgenommene kommt dazu.
- Was du in der Einrichtungsliste schon beantwortet hast, wird nicht noch einmal gefragt.
- Waren Befehle oder Python nur für diesen Arbeitsraum eingeschaltet, fragt das System dafür eigens nach.

*Nicht jetzt* — oder `Esc` — ändert nichts. Beim nächsten Start bietet Snotra es wieder an.

## Warum Snotra fragt

Die ID ist eine Zeile in einer Datei, und eine Datei wird mit ihrem Ordner kopiert. Eine Kopie, der Klon einer Kollegin oder ein Download kann die ID eines deiner Arbeitsräume tragen. Deshalb bekommt der Ordner durch das Wiedererkennen nichts, sondern erst durch deine Bestätigung. Nimm die Einrichtung nur mit, wenn dieser Ordner dieser Arbeitsraum ist.

## Wenn es nicht klappt

- **Snotra bietet nichts an.** Vielleicht ist der alte Ordner noch da — dann ist der neue eine Kopie und beginnt ohne Freigaben. Oder er lag auf einem Laufwerk, das nicht verbunden ist, und Snotra kann es nicht wissen. Oder der Ordner hat keine Einrichtungsliste, oder du hast sie am alten Ort nie beantwortet: Nimm *Suchen …*.
- **Der Dialog sagt, der Ordner trage eine andere ID.** Du hast einen Ordner mit der Einrichtungsliste eines anderen Arbeitsraums gewählt. Prüf, ob es der richtige ist, bevor du etwas mitnimmst.
- **Der alte Eintrag steht nicht mehr in der Liste.** Du hast ihn herausgenommen, oder er war der älteste von mehr als 100. Richte den Ordner in seiner [Ausstattung](../workspace-page/) neu ein.
