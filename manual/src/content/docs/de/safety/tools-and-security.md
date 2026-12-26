---
title: Sehen und ändern, was Snotra darf
description: Die Liste Autonomie & Sicherheit in der Ausstattung sagt, was Snotra in einem Arbeitsraum allein tut und wovor es fragt, und enthält deine Freigaben und Sperren. Die Tools schaltest du daneben.
sidebar:
  order: 4
---

Was ein Tool-Aufruf darf, hängt an drei Dingen: ob das Tool in diesem Arbeitsraum an ist, am [Modus](../choose-a-mode/) des Chats und an deinen Freigaben und Sperren. [seit 1.43] All das steht in der [Ausstattung](../../workspace/workspace-page/). Im Arbeitsraum schaltest du, unter *Global* pflegst du, was in jedem Arbeitsraum gilt.

## Die Liste öffnen

Klick in der Ausstattung auf *Autonomie & Sicherheit*. Auch der Link *Was hier läuft und was fragt* unten im Modus-Menü des Chats führt dorthin. Bis 1.42 war das die Seite *Autonomie* in den Einstellungen.

![Einstellungen › Alle Arbeitsräume › Autonomie für den Ordner gartenplaner: oben eine Zusammenfassung — liest ohne Rückfrage, fragt vor jeder Dateiänderung, fragt vor jedem Befehl (in der Sandbox), fragt, bevor Web oder MCP genutzt werden —, eine Zeile, wie viele Tokens Kontext die eingeschalteten Tools ungefähr belegen, und die Zeile, dass sein Standardmodus, seine Sandbox und seine eigenen Regeln in der Ausstattung eingestellt werden, mit dem Knopf Ausstattung ändern. Darunter die Zeilen Lesen (Läuft), Sensible Daten lesen, Ändern und Überschreiben ohne Rückweg (jeweils Fragt).](screenshots/tools-and-security.webp)

## Was sie zeigt

- ***Standardmodus*** — der Modus, mit dem neue Chats hier beginnen. Darunter sagt ein Satz, was Snotra allein tut und wovor es fragt. *Im Einzelnen* klappt eine Zeile für jede der sechs [Risikoklassen](../why-snotra-asks/#sechs-arten-von-risiko) auf: ob ihre Aufrufe laufen, fragen oder aus sind (*Läuft*, *Fragt*, *Aus*), warum, und was deine Freigaben und Sperren daran ändern. Sie kommt aus denselben Regeln, die jeden Aufruf entscheiden, kann also nichts anderes zeigen als das, was passiert.
- ***Standardmodell*** — das Modell, mit dem neue Chats hier beginnen.
- ***Sandbox*** — ob Befehle und Python isoliert laufen: siehe [Befehle in der Sandbox ausführen](../sandbox/).
- ***Globale Freigaben und Sperren gelten hier auch*** — eine Zeile mit einem Schloss, die sie zählt; *Ansehen* zeigt sie.
- ***Freigaben und Sperren dieses Raums*** — auch gemerkte Befehle stehen hier.
- ***Sitzungsfreigaben*** — was du für einen Chat erlaubt hast, solange es gilt.
- ***Was die Sandbox immer tut*** — was geschlossen bleibt, was offen bleibt und wie es auf diesem Computer um die Sandbox steht.

Jede Änderung wirkt sofort. Was den Schutz lockert, bestätigst du vorher in einem Dialog des Betriebssystems.

## Ein Tool ein- oder ausschalten

[seit 1.43] Ein Tool schaltest du für einen Arbeitsraum, in der Liste seines Fachs in der Ausstattung:

| Fach | Was du dort schaltest |
| --- | --- |
| *Dateien* | Die Tools, die Dateien lesen, ändern und durchsuchen, nach Gruppen, unter *Damit arbeitet Snotra an Dateien* |
| *Befehle* | *Shell* und *Python* |
| *Web* | *Im Web suchen* und *Webseiten lesen* |
| *MCP-Server* | Jeden Server, und ob er nur lesen darf |
| *Bilder* | *Bilder erzeugen* und *Bilder ansehen* |
| *Frühere Chats* | *Chats dieses Raums durchsuchen* und *Chats anderer Arbeitsräume lesen* |

Ein neuer Arbeitsraum startet mit den Schaltern des zuletzt genutzten. *Shell*, *Python* und *Chats anderer Arbeitsräume lesen* sind die Ausnahme: Sie sind immer aus, bis du sie einschaltest. Lies vorher, was Befehle können: [Befehle in der Sandbox ausführen](../sandbox/).

Braucht Snotra etwas, das hier aus ist, fragt es auf einer Karte im Chat: *Hier einschalten* oder *Weiter ohne*. Ohne eine Antwort wird nichts eingeschaltet.

Jedes eingeschaltete Tool schickt seine Beschreibung mit jeder Anfrage mit, ob das Modell es benutzt oder nicht. Willst du den Kontext klein halten — etwa für ein lokales Modell mit kleinem Kontextfenster —, schalte die Tools aus, die du nicht brauchst.

## Umgebungsvariablen für jeden Lauf setzen

[seit 1.41] Manche Projekte brauchen in jedem Befehl eine Variable – ein `LANG`, ein `GOFLAGS`, das `CACHE_DIR` eines Builds. Vor den Befehl geschrieben – `LANG=C make test` – macht sie die Zeile zu mehr als dem Programm, und ein [Programm mit eigener Freigabe](../sandbox/#einem-programm-mehr-spielraum-geben) verliert sie. Setz die Variable stattdessen einmal, dann startet jeder Lauf von `shell_execute` und `run_python` damit.

1. Klick unter *Umgebungsvariablen* auf *Variable hinzufügen* — in *Ausstattung › Befehle* für diesen Arbeitsraum, in *Ausstattung › Global › Befehle* für alle.
2. Gib Name und Wert ein und klick auf *Speichern*.
3. Das Betriebssystem lässt dich das bestätigen.

Was ein Lauf bekommt, wenn derselbe Name an mehreren Stellen gesetzt ist:

1. eine [eigene Variable der Freigabe eines Programms](../sandbox/#ein-programm-auf-einen-pfad-lenken) oder ihre Zugangsdaten, für Läufe dieses Programms;
2. der eigene Wert des Arbeitsraums;
3. der Wert für alle Arbeitsräume.

Ein Wert, der mit `./` beginnt, meint den Projektordner, und ein Ordner, den er nennt, wird vor dem Lauf angelegt – wie bei einer Freigabe. Nichts wird ersetzt: `$HOME` bleibt, wie es dasteht. Die Werte sind nicht geheim – sie stehen in der Ausstattung und auf jeder Freigabekarte unter *Umgebung*. Ein Lauf nimmt sie für den Ordner, in dem er gestartet wurde; öffnest du einen anderen Ordner, während er wartet oder läuft, ändert das nichts daran.

Namen, die entscheiden, wie ein Programm startet – `PATH`, `HOME`, die Proxy-Einstellungen, `LD_…`, `DYLD_…` –, werden abgelehnt, wie bei einer Freigabe. Ebenso Namen, die Programme Code von dort laden lassen, wohin sie zeigen, oder ein Programm starten lassen, das sie nennen: Hier gesetzt, würden sie jedes Programm mit mehr Spielraum erreichen, samt seinem Token. Das betrifft `NODE_OPTIONS`, `EDITOR`, `PAGER` und `GH_PAGER`, dazu vier ganze Familien, in denen nur ein paar harmlose Namen offen bleiben:

| Familie | Weiter erlaubt |
| --- | --- |
| `PYTHON…` | `PYTHONUNBUFFERED`, `PYTHONIOENCODING`, `PYTHONUTF8`, `PYTHONDONTWRITEBYTECODE`, `PYTHONHASHSEED` |
| `npm_config_…` | `npm_config_cache`, `npm_config_loglevel`, `npm_config_fund`, `npm_config_update_notifier` |
| `XDG_…` | `XDG_CACHE_HOME` |
| `GIT_…` | `GIT_AUTHOR_NAME`, `GIT_AUTHOR_EMAIL`, `GIT_AUTHOR_DATE`, dieselben drei für `GIT_COMMITTER_…`, `GIT_TERMINAL_PROMPT`, `GIT_OPTIONAL_LOCKS` |

Setz eine solche Variable stattdessen an der Freigabe des einen Programms.

## Etwas dauerhaft sperren oder erlauben

1. Klick in *Ausstattung › Autonomie & Sicherheit* auf *Regel hinzufügen*. Soll die Regel in jedem Arbeitsraum gelten, tu das in *Ausstattung › Global › Autonomie & Sicherheit*.
2. Wähle unter *Wirkung* *Sperren* oder *Erlauben*.
3. Wähle unter *Gegenstand* eine ganze *Risikoklasse* oder *Einzelnes Tool* und darunter, welche oder welches.
4. Sag unter *Pfadmuster*, wo sie gilt: `*` bleibt innerhalb eines Ordners, `**` geht auch durch Unterordner. `docs/**` erfasst alles unter `docs`; leer heißt: alle Pfade.
5. Klick auf *Regel anlegen*.

**Eine Sperre** gewinnt immer, in jedem Modus, auch in *Auto*.

**Eine Erlaubnis** gibt es nur für Lesen und Ändern: Passende Aufrufe fragen dann in *Intelligent* nicht mehr nach. Das Betriebssystem lässt dich das mit *Erlaubnis anlegen* bestätigen. Alles andere — sensible Dateien, Überschreiben ohne Rückweg, Befehle, externe Dienste — lässt sich nur pro Aufruf erlauben oder, wo die Karte es anbietet, für eine Sitzung. Einen einzelnen Befehl merkst du dir stattdessen von seiner Karte aus: siehe [Auf eine Freigabe-Anfrage antworten](../approve-a-request/).

Der Papierkorb in der Zeile einer Regel entfernt sie. Eine Sperre zu entfernen, bestätigst du in einem Systemdialog.

## Weitere Dateien schützen

[seit 1.43] *Ausstattung › Global › Dateien* listet unter *Geschützte Dateien*, was in jedem Arbeitsraum als sensibel gilt. Bevor Snotra eine davon liest, fragt es, außer in *Auto*. *Immer geschützt* sind `.env*`, `*.pem`, `*.key`, `id_*`, `credentials*`, `secrets*`, `*.p12`, `*.pfx`, `.netrc`, `.npmrc`, `.pypirc` und die Ordner `.ssh/`, `.aws/`, `.gnupg/`, `.kube/`.

Für eigene Dateien klick auf *Weitere Dateien schützen*, tipp ein Muster wie `privat/**` ein und klick auf *Hinzufügen*. Eines deiner Muster zu entfernen, fragt in einem Systemdialog nach, weil die erfassten Dateien danach ohne Rückfrage beim Modell landen können.

## Eine Freigabe widerrufen oder zurücksetzen

- ***Sitzungsfreigaben*** in *Ausstattung › Autonomie & Sicherheit* listet jedes *Für diese Sitzung erlauben*, das noch gilt, mit seinem Chat, dem, was es umfasst, und wann du es gegeben hast. *Widerrufen* beendet eine, *Alle widerrufen* alle.
- **Was du dauerhaft erlaubt hast**, nimmt der Papierkorb in seiner Zeile weg: Regeln unter *Autonomie & Sicherheit*, Programme und Hosts unter *Befehle*, Ordner unter *Dateien* — in der Ausstattung des Arbeitsraums oder unter *Global*.
- ***Alle Berechtigungen zurücksetzen*** in *Ausstattung › Global › Autonomie & Sicherheit* löscht jede Regel, deine eigenen geschützten Dateien, jede Freigabe pro Programm, jeden Host, jeden Ordner und jede Umgebungsvariable, die du eingerichtet hast, und jede Sitzungsfreigabe; es schaltet die Sandbox in jedem Arbeitsraum wieder ein und macht *Intelligent* wieder zum Standardmodus jedes Arbeitsraums. Das fragt immer in einem Systemdialog nach, der aufzählt, welcher Schutz dabei wegfällt.

## Wenn es nicht klappt

- **Eine Zeile unter *Im Einzelnen* steht auf *Aus*.** Kein Tool dieser Art ist hier an, oder eine Sperre erfasst jeden Pfad.
- **Es gibt keine Liste für den Arbeitsraum.** Es ist kein Ordner geöffnet. Die Ausstattung zeigt dann nur, was global ist.
- **Eine Variable, die du gesetzt hast, kommt bei einem Programm nicht an.** Eine Programmfreigabe setzt denselben Namen selbst und geht für dieses Programm vor, oder der Lauf wurde in einem anderen Arbeitsraum gestartet. Die Freigabekarte zeigt, womit der Lauf startet.
- **Der Dialog lehnt einen Variablennamen ab.** Er entscheidet, wie ein Programm startet, oder lässt es Code laden – siehe [Umgebungsvariablen für jeden Lauf setzen](#umgebungsvariablen-für-jeden-lauf-setzen).
- **Die Liste meldet, die Berechtigungsdatei sei beschädigt oder verändert.** Snotra läuft dann in *Intelligent*, oder in *Immer fragen*, wenn das eingestellt war; Erlaubnisse werden verworfen, Sperren bleiben in Kraft. Richte ein, was du brauchst, neu ein.
