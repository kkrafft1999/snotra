---
title: Einen Arbeitsraum aus seiner Einrichtungsliste einrichten
description: Ein Ordner kann eine Einrichtungsliste mitbringen, die sagt, was er braucht — Werkzeuge, MCP-Server, Hosts, Programme, Ordner außerhalb. Snotra legt sie dir beim Öffnen des Ordners vor; du gewährst, was du willst, und sonst passiert nichts.
sidebar:
  order: 12
---

[seit 1.42] Ein Ordner kann sagen, was er braucht, um mit Snotra zu arbeiten: in der Datei `.agents/workspace.json`, seiner *Einrichtungsliste*. Sie reist mit dem Ordner — über Git, ein geteiltes Laufwerk oder einen Download —, sodass eine Kollegin, die den Ordner nach dir öffnet, sieht, was du eingerichtet hast. Die Liste bittet nur. Nichts darin ist gewährt, bevor du es anhakst.

![Der Dialog gartenplaner einrichten? über dem Fenster, unter der Zeile Einrichtungsliste mit dem Namen ihrer Datei und dem Zitat Aussaatkalender mit dem Wetter vor Ort. Zu gewähren · 3: Verbindung zu api.open-meteo.com und Programm curl mit api.open-meteo.com, beide angehakt, jeweils mit dem Grund der Liste in Anführungszeichen und dem, was die Freigabe erlaubt; ../gartenfotos lesen, nicht angehakt, Außerhalb dieses Ordners, deshalb nicht angehakt. Braucht dich · 1: MCP-Server Wetterstation, Auf diesem Computer nicht eingerichtet, mit dem Knopf Einrichten …. Nicht übernommen · 1: Sandbox aus, Darum darf keine Liste bitten. Ausschalten kannst nur du. Darunter die Zeile 1 weiterer ist schon da; unten der Hinweis Was du nicht gewährst, erfragt Snotra im Chat, und die Knöpfe Später und 2 gewähren.](screenshots/setup-list.webp)

## Was du brauchst

Einen Ordner, in dem `.agents/workspace.json` liegt. Ein Ordner ohne diese Datei öffnet sich wie bisher.

## Schritte

1. Öffne den Ordner. Bittet seine Einrichtungsliste um etwas, das du noch nicht beantwortet hast, zeigt Snotra sie in einem Dialog über dem Fenster.
2. Lies die Liste von oben:
   - ***Zu gewähren*** — was ein Haken gibt: eine Verbindung für Befehle und Python, ein Programm mit den Hosts, die es erreichen darf, einen Ordner außerhalb zum Lesen oder Schreiben, ein Werkzeug, einen MCP-Server oder einen Skill, für diesen Arbeitsraum eingeschaltet, einen Standardmodus. Jede Zeile zeigt den Grund der Liste in Anführungszeichen und was die Freigabe erlaubt. Ordner außerhalb des offenen werden nie für dich angehakt.
   - ***Braucht dich*** — was kein Haken geben kann: ein Programm, das auf diesem Computer nicht installiert ist, ein MCP-Server, der hier nicht eingerichtet ist, ein Werkzeug, das einen Schlüssel braucht. *Einrichten …* öffnet die Stelle, an der du das tust, und schließt den Dialog.
   - ***Nicht übernommen*** — worum keine Liste bitten darf. Es steht da, damit nichts wortlos wegfällt.
   - ***… sind schon da*** — was der Arbeitsraum schon hat. Klick auf die Zeile, um es zu sehen.
3. Hake an, was dieser Arbeitsraum haben soll, und nimm den Haken weg, wo du es nicht willst.
4. Klick auf ***Gewähren***. Der Systemdialog nennt jeden Host, jedes Programm und jeden Ordner noch einmal; bestätige dort. Ist nichts angehakt, heißt der Knopf *Fertig*: Die Liste gilt dann als beantwortet, und nichts wird gewährt.

*Später* — oder `Esc` — schließt den Dialog ohne Antwort. Die Liste fragt beim nächsten Start von Snotra wieder.

## Was dann passiert

- Was du gewährt hast, gilt nur in diesem Arbeitsraum, ab sofort, in jedem Chat und Modus. Jeder andere Arbeitsraum fragt weiter.
- Was du nicht angehakt hast, erfragt die Liste nicht noch einmal. Eine Karte im Chat fragt, wenn ein Befehl es braucht — wie in jedem Ordner ohne Liste.
- Ändert sich die Liste — etwa nach einem `git pull` —, kommt der Dialog mit nur dem Neuen wieder: einem Eintrag, der dazukam, oder einem, der mehr will als vorher, etwa einen weiteren Host für ein Programm. Weniger als vorher fragt nichts.
- Die [Ausstattung](../workspace-page/) sagt, woraus und wann der Arbeitsraum eingerichtet wurde und wie viele Anfragen du nicht gewährt hast. *Liste zeigen …* öffnet den Dialog wieder mit jeder offenen Anfrage, sodass du eine noch gewähren kannst. Nach einer Änderung steht dort *Ansehen …*.
- Eine Freigabe entfernst du in der Ausstattung, wie jede andere: Hosts und Programme unter *Befehle*, Ordner unter *Dateien*.

## Eine Freigabe in die Liste aufnehmen

Was du auf einer Karte freigibst, kann auch in die Liste, damit wer den Ordner als Nächstes öffnet ebenfalls danach gefragt wird.

![Der untere Teil einer Freigabekarte vor dem Lesen einer Datei in gartenfotos, dem Ordner neben dem Projekt. Unter Freigeben für ist der Ordner gartenfotos gewählt und unter Wie lange Immer für diesen Arbeitsraum. Darunter ist das Kästchen Auch in die Einrichtungsliste aufnehmen angehakt, mit den Worten wer diesen Ordner öffnet, bekommt das ebenfalls zur Freigabe vorgelegt.](screenshots/setup-list-tick.webp)

1. Wähl auf einer Karte zu einer Verbindung, einem Programm, das einen Host erreicht, oder einem Ordner außerhalb dieses einen *Immer für diesen Arbeitsraum* oder *Für diesen Arbeitsraum*.
2. Hak *Auch in die Einrichtungsliste aufnehmen* an. Das Kästchen ist anfangs leer: etwas für dich freizugeben und alle anderen danach zu fragen, sind zwei Entscheidungen.
3. Gib frei und bestätige den Systemdialog.

Snotra nimmt die Freigabe in `.agents/workspace.json` auf — und legt die Datei mit einer `id` an, wenn es keine gibt — und lässt alles andere darin, wie es war. Die Karte sagt dann *In die Einrichtungsliste dieses Ordners aufgenommen*. Nach deinem eigenen Eintrag wirst du beim nächsten Öffnen nicht gefragt. Committe die Datei, dann bekommen die anderen sie mit ihrem nächsten `git pull`.

Eine Liste nennt Hosts, ein Programm mit seinem Namen und den Hosts, die es erreichen darf, und Ordner: neben dem Arbeitsraum relativ zu ihm (`../gartenfotos`), sonst in deinem Benutzerordner von dort aus (`~/Dokumente/…`). Ordner oder ein Hilfsskript eines Programms bleiben auf diesem Rechner, und eine einzelne Datei kann nicht in die Liste: Ist oben die Datei gewählt, wartet das Kästchen, bis du ihren Ordner wählst. Kann die Liste die Freigabe nicht aufnehmen — die Datei ist keine gültige Liste, oder sie ist voll —, sagt die Karte *Nicht in die Einrichtungsliste aufgenommen*; die Freigabe selbst gilt.

## Worum eine Liste nie bitten darf

Manches entscheidest du, was auch immer eine Liste sagt. Es steht unter *Nicht übernommen*:

- die [Sandbox](../../safety/sandbox/) ausschalten,
- *Auto* als Standardmodus,
- Umgebungsvariablen und Zugangsdaten,
- wie ein MCP-Server startet — sein Befehl, seine Argumente, seine Schlüssel,
- Ordner, Pfad, Skript oder Zertifikatsprüfung eines Programms,
- einen Ordner, den keine Freigabe öffnen darf, etwa `~/.ssh`.

Snotra führt nie etwas aus, um eine Liste zu lesen, und ein Chat kann sie nicht hinter deinem Rücken umschreiben: Eine Änderung an `.agents/workspace.json` fragt immer erst, auch in *Auto* — siehe [Eine Anfrage freigeben](../../safety/approve-a-request/#eine-datei-die-snotra-in-jedem-chat-liest).

## Die Datei

`.agents/workspace.json` ist schlichtes JSON. Jeder Schlüssel ist optional außer `version`:

```json
{
  "version": 1,
  "id": "ws_5b2e9d41c7a03f68",
  "name": "gartenplaner",
  "purpose": "Aussaatkalender mit dem Wetter vor Ort",
  "needs": {
    "tools": ["shell_execute"],
    "mcpServers": [{ "name": "Wetterstation", "reason": "Messwerte aus dem Gewächshaus" }],
    "skills": ["aussaat-tipps"],
    "hosts": [{ "host": "api.open-meteo.com", "reason": "Frostwarnungen für den Kalender" }],
    "programs": [{ "program": "curl", "hosts": ["api.open-meteo.com"], "reason": "Vorhersage abrufen" }],
    "folders": [{ "path": "../gartenfotos", "access": "read", "reason": "Fotos der Beete" }],
    "defaultMode": "smart"
  }
}
```

| Schlüssel | Was er enthält |
| --- | --- |
| `id` | `ws_` und Hex-Ziffern. Daran erkennt Snotra einen verschobenen Arbeitsraum |
| `name`, `purpose` | Stehen oben im Dialog |
| `needs.tools` | Namen eingebauter Werkzeuge |
| `needs.mcpServers` | MCP-Server unter dem Namen, den sie unter *Ausstattung › Global › MCP-Server* haben |
| `needs.skills` | Namen von Skills |
| `needs.hosts` | Hosts, die Befehle und Python erreichen dürfen, wie auf einer Verbindungskarte: `api.example.com`, `*.example.com`, mit oder ohne Port |
| `needs.programs` | Ein Programm über seinen Namen — auf jedem Computer gesucht, nie ein Pfad — und die Hosts, die es erreichen darf |
| `needs.folders` | Ein Ordner relativ zu diesem (`../shared`) oder in deinem Home-Ordner (`~/Vorlagen`), nie ein absoluter Pfad; `access` ist `read` oder `write` |
| `needs.defaultMode` | `ask-all` oder `smart` |

Ein `reason` ist überall optional; ihn zitiert der Dialog.

## Wenn es nicht klappt

- **Der Dialog sagt *Diese Einrichtungsliste ist nicht verwendbar*.** Die Datei ist kein gültiges JSON, ein Wert hat den falschen Typ, oder eine Liste ist zu lang. Der Dialog nennt das Feld. Nichts aus der Liste wird übernommen, bevor sie korrigiert ist.
- **Der Dialog kommt nicht wieder.** Du hast diese Fassung der Liste beantwortet. Öffne sie in der Ausstattung mit *Liste zeigen …*.
- ***Nichts gewährt: … verschlüsselten Speicher*.** Freigaben werden signiert gespeichert, und dieses System bietet keinen verschlüsselten Speicher für den Schlüssel — etwa ein Linux-Desktop ohne Schlüsselbund. Siehe [Dateien und Ordner](../../reference/files-and-folders/).
- ***Die Einrichtungsliste hat sich geändert, während du sie angesehen hast*.** Die Datei hat sich zwischen dem Öffnen des Dialogs und *Gewähren* geändert — ein `git pull` dazwischen. Der Dialog zeigt, worum sie jetzt bittet; gewähre noch einmal.
