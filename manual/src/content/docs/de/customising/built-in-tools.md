---
title: Die eingebauten Tools einrichten
description: Die Tools, die Snotra mitbringt, welche davon eingerichtet werden müssen und wo — Python, Websuche und Bilderzeugung.
sidebar:
  order: 8
---

Snotra bringt eigene Tools zum Lesen, Ändern, Ausführen und Suchen mit. Die meisten funktionieren sofort; drei brauchen vorher etwas von dir.

## Die eingebauten Tools

| Risikoklasse | Tools | Bereit? |
| --- | --- | --- |
| *Lesen* | `list_directory`, `read_file_text`, `read_file_lines`, `view_image` ([seit 1.36] zeigt dem Modell ein Bild aus dem Ordner, solange das Modell des Chats Bilder versteht – siehe [Snotra ein Bild ansehen lassen](../../chatting/look-at-images/)), `list_directory_tree`, `find_files`, `search_in_files`, `stat_path`, `outline_file`, `extract_document_text` (PDF, Word, Excel, PowerPoint), `load_skill` (die Anleitung eines eingeschalteten Skills), `load_rule` ([seit 1.30] eine [Regeldatei](../rules/), die bei diesem Schritt greift), `load_tools` (die vollständige Beschreibung eines MCP-Tools, sobald mehr als 14 eingeschaltet sind), `get_configuration` (welche Skills und Tools dieser Chat hat), `search_manual` und `read_manual_page` (dieses Handbuch), `list_release_notes` (was die Versionen von Snotra geändert haben), `search_chats` (die früheren Chats des geöffneten Ordners), `read_chats` ([seit 1.38.1] die Chats aller Ordner, nach Datum – fragt vor jedem Aufruf; aus, bis du es für einen Arbeitsraum einschaltest, unter *Ausstattung › Frühere Chats*), `propose_config_change` (schlägt vor, eines für diesen Chat ein- oder auszuschalten, [seit 1.43] oder in einem Arbeitsraum ein, in dem es aus ist – du entscheidest auf einer Karte), `delegate_task` ([seit 1.36] gibt eine breite Aufgabe an einen Sub-Agenten ab, siehe [Snotra Arbeit an einen Sub-Agenten abgeben lassen](../../chatting/delegate-tasks/)) | ja |
| *Ändern* | `write_file_text`, `edit_file`, `apply_patch`, `remember`, `generate_image` | ja — `generate_image` braucht einen OpenAI-Schlüssel |
| *Ausführen* | `shell_execute`, `run_python` | aus, bis du sie für einen Arbeitsraum einschaltest |
| *Externe Dienste* | `fetch_url`, `web_search` | `web_search` braucht einen Schlüssel für Tavily oder Perplexity |

[seit 1.43] Geschaltet werden sie in der [Ausstattung](../../workspace/workspace-page/) eines Arbeitsraums, jedes in seinem Fach: *Befehle*, *Web*, *Bilder* und *Frühere Chats* haben je Tool einen Schalter, und unter der Liste von *Dateien* schaltest du eine Gruppe von Datei-Tools mit *Hier ausschalten* aus. Die Schalter gelten nur für diesen Raum. Was die Klassen bedeuten, steht unter [Warum Snotra fragt, bevor es handelt](../../safety/why-snotra-asks/).

**Fragen zu Snotra selbst.** [seit 1.22] Fragst du, wie etwas in Snotra geht, wo eine Einstellung liegt oder warum etwas nicht klappt, schlägt das Modell in diesem Handbuch nach: Es sucht mit `search_manual`, liest die Seite mit `read_manual_page` – in der Sprache der App – und verlinkt die Seite, auf die es sich stützt; der Link öffnet sich im Hilfefenster. Beide lesen nur das Handbuch, das mit deiner Version ausgeliefert wird: keine deiner Dateien, nichts aus dem Internet, deshalb fragen sie nie vorher.

**Fragen zu Versionen.** [seit 1.27.2] Fragst du, was sich seit einer Version geändert hat oder was in der installierten neu ist, liest das Modell die Hinweise der Releases mit `list_release_notes` und antwortet daraus, gegliedert und mit den Versionsnummern. Dafür fragt es bei GitHub die öffentliche Liste der Releases ab – dieselbe Anfrage wie die Update-Prüfung, ohne etwas aus deinen Dateien oder dem Gespräch – und fragt deshalb ebenfalls nie vorher. Siehe [Die Release Notes lesen](../../updating/release-notes/#snotra-nach-versionen-fragen).

**Fragen zu früheren Chats.** [seit 1.30] Fragst du, was ihr in einem früheren Gespräch entschieden oder wie ihr etwas gelöst habt, durchsucht das Modell die früheren Chats des geöffneten Ordners mit `search_chats` und liest den passenden. Es sieht nur die Chats dieses Ordners, nie den, in dem du gerade bist, und einen Chat, der nur mit lokalen Modellen lief, nur aus einem lokalen Chat. Es liest nur und fragt deshalb nie vorher. Siehe [Nach früheren Chats fragen](../../chatting/chat-history/#nach-früheren-chats-fragen).

**Chats über alle Ordner.** [seit 1.38.1] Bittest du um etwas, das über deine Ordner hinausgeht — „Fass zusammen, woran ich diese Woche gearbeitet habe“, „Welche Ordner habe ich seit Montag benutzt?“ —, liest das Modell die Chats aller Ordner mit `read_chats`, eingegrenzt nach Datum und Uhrzeit. Weil das die Grenze zwischen den Ordnern überschreitet, fragt es vor jedem Aufruf auf einer Karte; dort kannst du es für den Rest des Chats erlauben. Es ist aus, bis du es für einen Arbeitsraum einschaltest, mit *Chats anderer Arbeitsräume lesen* unter *Ausstattung › Frühere Chats* oder auf der Karte, mit der Snotra danach fragt. Siehe [Chats aus allen Ordnern lesen](../../chatting/chat-history/#chats-aus-allen-ordnern-lesen).

## Python

`run_python` führt Python-Code aus, den das Modell schreibt — für Berechnungen, Daten und Diagramme.

1. [seit 1.43] Schalte es für einen Arbeitsraum ein: Öffne *Ausstattung › Befehle*, klick auf den Schalter bei *Python* und bestätige im Dialog des Systems mit *Einschalten*. Oder bitte einfach um etwas, das es braucht; Snotra [fragt dich dann auf einer Karte](../../workspace/workspace-page/#wenn-snotra-etwas-braucht-das-hier-aus-ist). Lies vorher [Befehle in der Sandbox ausführen](../../safety/sandbox/).
2. Snotra sucht Python 3 selbst. Willst du einen bestimmten Interpreter — eine virtuelle Umgebung mit `pandas` zum Beispiel —, öffne *Ausstattung › Global › Befehle*, klick bei *Python-Version* auf *Anderen Interpreter wählen …* und gib seinen Pfad ein.
3. [seit 1.41] Nur für ein Projekt — etwa sein eigenes `.venv` — wählst du ihn stattdessen in der Ausstattung dieses Arbeitsraums: siehe [Hier einen anderen Python-Interpreter nutzen](../../workspace/workspace-page/#hier-einen-anderen-python-interpreter-nutzen).

Snotra installiert nie selbst Pakete; der Interpreter, den du wählst, entscheidet, welche das Modell hat.

## Websuche

`web_search` sucht über einen Suchdienst deiner Wahl im Internet und liefert pro Treffer einen Titel, eine Adresse und einen kurzen Auszug. [seit 1.36] Du hast die Wahl zwischen **Tavily** und **Perplexity**; der Schlüssel eines Dienstes genügt.

| | Tavily | Perplexity |
| --- | --- | --- |
| Konto | kostenloser Tarif, ohne Zahlungsdaten | bezahltes Konto, etwa 5 $ pro 1.000 Suchen |
| Schlüssel holen | [app.tavily.com](https://app.tavily.com) | [perplexity.ai/account/api](https://www.perplexity.ai/account/api) |
| Extra | eine Kurzantwort neben den Treffern | — |
| Deine Suchanfragen | verarbeitet Tavily | Perplexity darf sie aufbewahren und zur Verbesserung seiner Produkte nutzen |

1. Geh unter *Einstellungen › Modelle und Schlüssel* zu *Schlüssel für die Websuche*, trag den Schlüssel bei seinem Dienst ein und klick auf *Schlüssel speichern*.
2. [seit 1.43] Hast du Schlüssel für beide, wählst du je Arbeitsraum, welchen er fragt: *Ausstattung › Web › Suchanbieter*.

![Der Teil Schlüssel für die Websuche in den Einstellungen: je ein Feld für den Tavily-API-Schlüssel und den Perplexity-API-Schlüssel, mit Schlüssel speichern. Für Tavily ist einer hinterlegt, als Punkte gezeigt, daneben Schlüssel entfernen; für Perplexity keiner.](screenshots/web-search.webp)

Bis du wählst, fragt ein Arbeitsraum den Dienst, für den es einen Schlüssel gibt; bei Schlüsseln für beide Tavily oder den, den du vor 1.43 in den Einstellungen gewählt hattest. `web_search` fragt immer den gewählten Dienst; ohne Schlüssel für ihn wird das Tool nicht angeboten.

Unter *Ausstattung › Web* stehen auch der Schalter für die Suche selbst und der für das Lesen von Webseiten.

Die Suchanfrage verlässt deinen Rechner, deshalb fragt Snotra in *Intelligent* vor jeder Suche. Mit Perplexity lass persönliche Daten aus dem heraus, wonach das Modell suchen soll. Um eine ganze Seite zu lesen, nimmt das Modell `fetch_url`, das keinen Schlüssel braucht.

## Bilderzeugung

`generate_image` zeichnet mit deinem OpenAI-Schlüssel — siehe [Ein Bild erzeugen](../../chatting/generate-images/). Unter *Einstellungen › Modelle und Schlüssel › Bilderzeugung* wählst du, welches Bildmodell von OpenAI zeichnet, und klickst dann auf *Übernehmen*. Ob Snotra in einem Arbeitsraum Bilder erzeugen und ansehen darf, schaltest du unter *Ausstattung › Bilder*.

## Wenn es nicht klappt

- ***Kein Python auf diesem Computer gefunden*, oder ein Pfad *lässt sich nicht starten*.** Installier Python 3, oder wähl mit *Anderen Interpreter wählen …* den richtigen Interpreter.
- **Das Modell sucht nicht im Web.** Ohne Schlüssel für den gewählten Dienst wird `web_search` dem Modell gar nicht angeboten. Sieh unter *Ausstattung › Web* nach: Dort steht, welcher Schlüssel fehlt und ob die Suche in diesem Arbeitsraum an ist.
- **Das Modell meldet, der Perplexity-Schlüssel sei abgelehnt worden.** Prüf den Schlüssel unter *Einstellungen › Modelle und Schlüssel*. Ein neues Perplexity-Konto braucht außerdem Guthaben, bevor sein Schlüssel funktioniert.
- **Das Modell meldet, Perplexity bremse die Suchen.** Zu viele Suchen in kurzer Zeit oder kein Guthaben mehr auf dem Konto; versuch es etwas später noch einmal oder lade das Konto auf.
- **Ein Tool wird nie benutzt.** Klick auf die Skills-Pille in der Chat-Leiste: Ein fehlendes Tool steht dort oben, mit dem Grund und einem Knopf dorthin, wo du es änderst.
