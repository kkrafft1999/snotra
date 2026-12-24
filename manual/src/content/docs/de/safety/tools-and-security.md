---
title: Sehen und ändern, was Snotra darf
description: Einstellungen › Alle Arbeitsräume › Autonomie zeigt für den geöffneten Ordner, welche Tools Snotra hat, wann es fragt und wo es handeln darf — und lässt dich das ändern.
sidebar:
  order: 4
---

Eine Seite in den Einstellungen zeigt alles, was im geöffneten Ordner über einen Tool-Aufruf entscheidet: welche Tools Snotra hat, ob es vorher fragt und wo oder was genau es anfassen darf. Sie wird aus denselben Regeln berechnet, die jeden Aufruf entscheiden, kann also nichts anderes zeigen als das, was passiert.

## Die Seite öffnen

Öffne die Einstellungen — auf macOS *Snotra Agent › Einstellungen…*, auf Windows und Linux *Ansicht › Einstellungen…*, oder mit `Cmd+,` / `Strg+,` — und wähle unter *Alle Arbeitsräume* den Bereich *Autonomie*. [seit 1.26] Bis 1.25 hieß diese Seite *Tools & Sicherheit*. Auch der Link unten im Modus-Menü des Chats führt dorthin.

[seit 1.42] Die Seite enthält, was in jedem Arbeitsraum gilt. Was ein Arbeitsraum für sich hat — seinen Standardmodus, seine Sandbox und die Regeln nur für ihn —, stellst du in seiner [Ausstattung](../../workspace/workspace-page/) ein. Die Sandbox, die Programme mit mehr Spielraum und die offen gehaltenen Hosts für alle Arbeitsräume haben daneben eine eigene Seite, *Einstellungen › Alle Arbeitsräume › Sicherheit*: siehe [Befehle in der Sandbox ausführen](../sandbox/#die-sandbox-einrichten).

![Einstellungen › Alle Arbeitsräume › Autonomie für den Ordner gartenplaner: oben eine Zusammenfassung — liest ohne Rückfrage, fragt vor jeder Dateiänderung, fragt vor jedem Befehl (in der Sandbox), fragt, bevor Web oder MCP genutzt werden —, eine Zeile, wie viele Tokens Kontext die eingeschalteten Tools ungefähr belegen, und die Zeile, dass sein Standardmodus, seine Sandbox und seine eigenen Regeln in der Ausstattung eingestellt werden, mit dem Knopf Ausstattung ändern. Darunter die Zeilen Lesen (Läuft), Sensible Daten lesen, Ändern und Überschreiben ohne Rückweg (jeweils Fragt).](screenshots/tools-and-security.webp)

## Was sie zeigt

- **Oben** den Ordner, für den sie gilt, und einen Satz, der zusammenfasst, was Snotra dort tut. [seit 1.42] Darunter sagt eine Zeile, dass der Standardmodus des Ordners, seine Sandbox und die Regeln nur für ihn in der Ausstattung eingestellt werden; *Ausstattung ändern* öffnet sie. Wie der Standardmodus funktioniert, steht unter [Einen Modus wählen](../choose-a-mode/#der-standardmodus-des-ordners).
- [seit 1.27.2] **Was die Tools kosten.** Unter diesem Satz steht in einer Zeile, wie viele Tokens Kontext die eingeschalteten Tools in jeder Anfrage ungefähr belegen. Jede Zeile nennt neben ihrer Zahl an Tools auch deren Summe, und jedes Tool zeigt seinen eigenen Wert neben seinem Schalter — auch wenn es aus ist, damit du siehst, was das Einschalten hinzufügen würde. Die Werte sind geschätzt aus der Länge von Beschreibung und Parametern; wie viele es genau sind, hängt vom Modell ab. Ein MCP-Tool, das nur dem Namen nach bekannt ist, zeigt *Tokens unbekannt*, bis sein Server verbunden war.
- **Sechs Zeilen**, eine pro Risikoklasse — *Lesen*, *Sensible Daten lesen*, *Ändern*, *Überschreiben ohne Rückweg*, *Ausführen*, *Externe Dienste*. Jede sagt, wie viele Tools sie hat, warum sie sich so verhält und ob ihre Aufrufe *Läuft*, *Fragt* oder *Aus* sind.
- **Eine aufgeklappte Zeile** beantwortet drei Fragen: Darf Snotra das (die Tools, jedes mit seinem Schalter)? Fragt es vorher (der Modus, deine Freigaben, gemerkte Befehle, Sitzungsfreigaben)? Und wo oder was genau (die Ordner, die sensiblen Muster, deine Sperren, was deinen Rechner verlässt)? [seit 1.26] In der Zeile *Ausführen* ist die dritte Frage eine Zeile mit dem Zustand der Sandbox im geöffneten Ordner — *In der Sandbox abgeschirmt* mit der Zahl der Programme und Hosts, die mehr Spielraum haben, oder *Nicht isoliert* in Bernstein. [seit 1.42] Ihr Knopf *Ausstattung ändern* führt dorthin, wo die Sandbox des Ordners eingestellt wird.
- [seit 1.42] **Was nur dieser Arbeitsraum hat.** Was nur im geöffneten Arbeitsraum gilt — eine Regel oder ein gemerkter Befehl —, steht ebenfalls in seiner Zeile, markiert mit *nur dieser Arbeitsraum*. Statt eines Papierkorbs hat es *Auf seiner Seite*, das die Ausstattung bei diesem Eintrag öffnet.
- **Unten** die *Sitzungsfreigaben*, die noch gelten, und *Alle Berechtigungen zurücksetzen*.

Alles auf dieser Seite wirkt sofort. Was den Schutz lockert, bestätigst du vorher in einem Dialog des Betriebssystems.

## Ein Tool ein- oder ausschalten

Klapp die Zeile auf und nutze den Schalter des Tools. Zwei Tools sind aus, bis du sie einschaltest, beide in der Zeile *Ausführen*: *Shell-Befehle erlauben* und *Python-Ausführung erlauben*. Lies vorher, was sie können: [Befehle in der Sandbox ausführen](../sandbox/).

Jedes eingeschaltete Tool schickt seine Beschreibung mit jeder Anfrage mit, ob das Modell es benutzt oder nicht. Willst du den Kontext klein halten — etwa für ein lokales Modell mit kleinem Kontextfenster —, schalte die Tools aus, die du nicht brauchst. [seit 1.27.2] Der Wert neben jedem Schalter zeigt, was du dabei sparst.

### Wie überall, nur hier, hier aus

[seit 1.41] Diese Schalter sind die Grundausstattung: Sie gelten in jedem Arbeitsraum. Ein einzelner Arbeitsraum kann in seiner [Ausstattung](../../workspace/workspace-page/#festlegen-was-nur-in-diesem-arbeitsraum-gilt) davon abweichen:

- ***Wie überall*** — der Schalter entscheidet, in diesem Arbeitsraum wie in jedem anderen.
- ***Nur hier*** — hier aus, aber für diesen einen Arbeitsraum eingeschaltet.
- ***Hier aus*** — hier an, aber in diesem einen Arbeitsraum weggelassen. Ein Aufruf wird dort abgewiesen. [seit 1.43] Snotra kann [dich auf einer Karte danach fragen](../../workspace/workspace-page/#wenn-snotra-etwas-braucht-das-hier-aus-ist); nur dein Klick schaltet es ein.
- [seit 1.43] ***Liest hier nur*** — ein MCP-Server, der in diesem einen Arbeitsraum nur seine lesenden Tools behält. Siehe [Einen MCP-Server hier nur lesen lassen](../../workspace/workspace-page/#einen-mcp-server-hier-nur-lesen-lassen).

Weicht der offene Arbeitsraum ab, sagt die Zeile des Tools das unter seinem Schalter — etwa *Hier aus in gartenplaner* oder *Nur hier in gartenplaner*. Der Schalter selbst zeigt weiter die Grundausstattung.

## Umgebungsvariablen für jeden Lauf setzen

[seit 1.41] Manche Projekte brauchen in jedem Befehl eine Variable – ein `LANG`, ein `GOFLAGS`, das `CACHE_DIR` eines Builds. Vor den Befehl geschrieben – `LANG=C make test` – macht sie die Zeile zu mehr als dem Programm, und ein [Programm mit mehr Spielraum](../sandbox/#einem-programm-mehr-spielraum-geben) verliert seine Freigabe. Setz sie stattdessen einmal, dann startet jeder Lauf von `shell_execute` und `run_python` damit.

- **Für einen Arbeitsraum:** in seiner [Ausstattung](../../workspace/workspace-page/#umgebungsvariablen-für-diesen-arbeitsraum-setzen), unter *Befehle › Umgebungsvariablen*.
- **Für alle Räume:** in *Einstellungen › Alle Arbeitsräume › Sicherheit* klickst du unter *Umgebungsvariablen* auf *Variable hinzufügen …*. Gib Name und Wert ein und klick auf *Speichern*; das Betriebssystem lässt dich bestätigen.

[seit 1.42] Die Einstellungen listen nur die Variablen für alle Arbeitsräume. Die eigenen eines Arbeitsraums stehen in seiner Ausstattung, wo auch die für alle Arbeitsräume stehen, markiert mit *Wie überall*.

Was ein Lauf bekommt, wenn derselbe Name an mehreren Stellen gesetzt ist:

1. eine [eigene Variable der Freigabe eines Programms](../sandbox/#ein-programm-auf-einen-pfad-lenken) oder ihre Zugangsdaten, für Läufe dieses Programms;
2. der eigene Wert des Arbeitsraums;
3. der Wert für alle Räume.

Ein Wert, der mit `./` beginnt, meint den Projektordner, und ein Ordner, den er nennt, wird vor dem Lauf angelegt – wie bei einer Freigabe. Nichts wird ersetzt: `$HOME` bleibt, wie es dasteht. Die Werte sind nicht geheim – sie stehen in den Einstellungen, in der Ausstattung und auf jeder Freigabekarte unter *Umgebung*. Ein Lauf nimmt sie für den Ordner, in dem er gestartet wurde; öffnest du einen anderen Ordner, während er wartet oder läuft, ändert das nichts daran.

Namen, die entscheiden, wie ein Programm startet – `PATH`, `HOME`, die Proxy-Einstellungen, `LD_…`, `DYLD_…` –, werden abgelehnt, wie bei einer Freigabe. Ebenso Namen, die Programme Code von dort laden lassen, wohin sie zeigen, oder ein Programm starten lassen, das sie nennen: Hier gesetzt, würden sie jedes Programm mit mehr Spielraum erreichen, samt seinem Token. Das betrifft `NODE_OPTIONS`, `EDITOR`, `PAGER` und `GH_PAGER`, dazu vier ganze Familien, in denen nur ein paar harmlose Namen offen bleiben:

| Familie | Weiter erlaubt |
| --- | --- |
| `PYTHON…` | `PYTHONUNBUFFERED`, `PYTHONIOENCODING`, `PYTHONUTF8`, `PYTHONDONTWRITEBYTECODE`, `PYTHONHASHSEED` |
| `npm_config_…` | `npm_config_cache`, `npm_config_loglevel`, `npm_config_fund`, `npm_config_update_notifier` |
| `XDG_…` | `XDG_CACHE_HOME` |
| `GIT_…` | `GIT_AUTHOR_NAME`, `GIT_AUTHOR_EMAIL`, `GIT_AUTHOR_DATE`, dieselben drei für `GIT_COMMITTER_…`, `GIT_TERMINAL_PROMPT`, `GIT_OPTIONAL_LOCKS` |

Setz eine solche Variable stattdessen an der Freigabe des einen Programms.

## Etwas sperren

1. Klapp die Zeile auf, zum Beispiel *Ändern*, und klick auf *Sperre anlegen…*. Das Formular öffnet sich an Ort und Stelle, mit der Risikoklasse schon ausgewählt.
2. Wähle, ob die Sperre ein *Einzelnes Tool* oder die ganze *Risikoklasse* erfasst. [seit 1.42] Eine Sperre, die du hier anlegst, gilt in jedem Arbeitsraum.
3. Gib ein *Pfadmuster* ein: `*` bleibt innerhalb eines Ordners, `**` geht auch durch Unterordner. `docs/**` erfasst alles unter `docs`.
4. Klick auf *Regel anlegen*.

Eine Sperre gewinnt immer, in jedem Modus, auch in *Auto*. Sie wieder zu löschen, bestätigst du in einem Systemdialog.

[seit 1.42] Eine Sperre oder Erlaubnis nur für einen Arbeitsraum legst du in seiner [Ausstattung](../../workspace/workspace-page/) an, dort unter *Einstellungen › Freigaben und Sperren*, mit *Regel hinzufügen …*, und entfernst sie dort mit *Entfernen* im ⋯-Menü der Zeile. Diese Seite listet sie in ihrer Zeile, markiert mit *nur dieser Arbeitsraum*, mit *Auf seiner Seite* statt eines Papierkorbs.

## Etwas dauerhaft erlauben

In den Zeilen *Lesen* und *Ändern* öffnet *Dauerhaft erlauben…* dasselbe Formular für eine Erlaubnis: Passende Aufrufe fragen dann in *Intelligent* nicht mehr nach — [seit 1.42] in jedem Arbeitsraum; eine für einen einzelnen Arbeitsraum legst du wie eine Sperre in seiner Ausstattung an. Das Betriebssystem lässt dich das mit *Erlaubnis anlegen* bestätigen. Alles andere — sensible Dateien, Überschreiben ohne Rückweg, Befehle, externe Dienste — lässt sich nur pro Aufruf erlauben oder, wo die Karte es anbietet, für eine Sitzung. Einen einzelnen Befehl merkst du dir stattdessen von seiner Karte aus: siehe [Auf eine Freigabe-Anfrage antworten](../approve-a-request/).

## Weitere Dateien als sensibel markieren

Die Zeile *Sensible Daten lesen* listet die eingebauten Muster — `.env*`, `*.pem`, `*.key`, `id_*`, `credentials*`, `secrets*`, `*.p12`, `*.pfx`, `.netrc`, `.npmrc`, `.pypirc` und die Ordner `.ssh/`, `.aws/`, `.gnupg/`, `.kube/`. Unter *Deine eigenen Muster* tippst du ein Muster wie `privat/**` in *Neues sensibles Pfadmuster* und klickst auf *Hinzufügen*. Eines deiner Muster zu entfernen, fragt in einem Systemdialog nach, weil die erfassten Dateien danach ohne Rückfrage beim Modell landen können.

## Eine Freigabe widerrufen oder zurücksetzen

- ***Sitzungsfreigaben*** listet jedes *Für diese Sitzung erlauben*, das noch gilt, nach Chat gruppiert, mit dem, was es umfasst, und wann du es gegeben hast. Widerruf sie einzeln oder mit *Alle widerrufen*.
- ***Offen gehaltene Hosts*** [seit 1.22] — jeder Host, den eine Verbindungskarte *Für diesen Arbeitsraum* offen gehalten hat — zählt die zugeklappte Zeile *Ausführen*. [seit 1.42] Aufgelistet und geschlossen werden sie in der Ausstattung des Ordners unter *Befehle*, ebenso die Programme, die mehr Spielraum haben: siehe [Befehle in der Sandbox ausführen](../sandbox/#einen-host-offen-halten).
- **Was ein Arbeitsraum für sich hat**, [seit 1.42] entfernst du in seiner [Ausstattung](../../workspace/workspace-page/#etwas-entfernen-oder-überall-verfügbar-machen): seine Regeln, Hosts und Programmfreigaben einzeln, mit *Entfernen* im ⋯-Menü der Zeile; seine Sandbox und seinen Standardmodus stellst du dort unter *Einstellungen* zurück. *Regeln dieses Arbeitsraums zurücksetzen* gibt es nicht mehr.
- ***Alle Berechtigungen zurücksetzen*** löscht jede Regel, deine eigenen sensiblen Muster, jede Freigabe pro Programm, jeden offen gehaltenen Host und jede Sitzungsfreigabe, schaltet die Sandbox überall wieder ein — auch für neue Arbeitsräume — und stellt *Intelligent* wieder her, auch als Standard jedes Ordners. Das fragt immer in einem Systemdialog nach, der aufzählt, welcher Schutz dabei wegfällt.

## Wenn es nicht klappt

- **Die Seite sagt *Kein Arbeitsraum offen*.** Sie zeigt dann, was in jedem Ordner gilt, bis du einen öffnest. Regeln für einen einzelnen Arbeitsraum legst du in seiner Ausstattung an, und die braucht einen geöffneten Ordner.
- **Eine Regel hat *Auf seiner Seite* statt eines Papierkorbs.** [seit 1.42] Sie gilt nur im geöffneten Arbeitsraum. Klick auf *Auf seiner Seite* und entferne sie dort.
- **Eine Zeile steht auf *Aus*.** Kein Tool dieser Art ist eingeschaltet, oder eine Sperre erfasst jeden Pfad.
- **Eine Variable, die du gesetzt hast, kommt bei einem Programm nicht an.** Eine Programmfreigabe setzt denselben Namen selbst und geht für dieses Programm vor, oder der Lauf wurde in einem anderen Arbeitsraum gestartet. Die Freigabekarte zeigt, womit der Lauf startet.
- **Der Dialog lehnt einen Variablennamen ab.** Er entscheidet, wie ein Programm startet, oder lässt es Code laden – siehe [Umgebungsvariablen für jeden Lauf setzen](#umgebungsvariablen-für-jeden-lauf-setzen).
- **Die Seite meldet, die Berechtigungsdatei sei beschädigt oder verändert.** Snotra läuft dann in *Intelligent*, oder in *Immer fragen*, wenn das eingestellt war; Erlaubnisse werden verworfen, Sperren bleiben in Kraft. Richte ein, was du brauchst, neu ein.
