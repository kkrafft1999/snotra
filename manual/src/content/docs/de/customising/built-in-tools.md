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
| *Lesen* | `list_directory`, `read_file_text`, `read_file_lines`, `view_image` ([seit 1.36] zeigt dem Modell ein Bild aus dem Ordner, solange das Modell des Chats Bilder versteht – siehe [Snotra ein Bild ansehen lassen](../../chatting/look-at-images/)), `list_directory_tree`, `find_files`, `search_in_files`, `stat_path`, `outline_file`, `extract_document_text` (PDF, Word, Excel, PowerPoint), `load_skill` (die Anleitung eines eingeschalteten Skills), `load_rule` ([seit 1.30] eine [Regeldatei](../rules/), die bei diesem Schritt greift), `load_tools` (die vollständige Beschreibung eines MCP-Tools, sobald mehr als 14 eingeschaltet sind), `get_configuration` (welche Skills und Tools dieser Chat hat), `search_manual` und `read_manual_page` (dieses Handbuch), `list_release_notes` (was die Versionen von Snotra geändert haben), `search_chats` (die früheren Chats des geöffneten Ordners), `read_chats` ([seit 1.38.1] die Chats aller Ordner, nach Datum – fragt vor jedem Aufruf; [seit 1.41] aus, außer ein Arbeitsraum hat es auf seiner [Raumseite](../../workspace/workspace-page/) *Nur hier an* oder du schaltest es in der Zeile *Sensible Daten lesen* ein), `propose_config_change` (schlägt vor, eines für diesen Chat ein- oder auszuschalten – du entscheidest auf einer Karte), `delegate_task` ([seit 1.36] gibt eine breite Aufgabe an einen Sub-Agenten ab, siehe [Snotra Arbeit an einen Sub-Agenten abgeben lassen](../../chatting/delegate-tasks/)) | ja |
| *Ändern* | `write_file_text`, `edit_file`, `apply_patch`, `remember`, `generate_image` | ja — `generate_image` braucht einen OpenAI-Schlüssel |
| *Ausführen* | `shell_execute`, `run_python` | aus, bis du sie einschaltest |
| *Externe Dienste* | `fetch_url`, `web_search` | `web_search` braucht einen Schlüssel für Tavily oder Perplexity oder [seit 1.42] die Anmeldung deines ChatGPT-Plans |

Jedes Tool lässt sich einzeln unter *Einstellungen › Tools › Autonomie* ausschalten, in der Zeile seiner Risikoklasse. Was die Klassen bedeuten, steht unter [Warum Snotra fragt, bevor es handelt](../../safety/why-snotra-asks/).

**Fragen zu Snotra selbst.** [seit 1.22] Fragst du, wie etwas in Snotra geht, wo eine Einstellung liegt oder warum etwas nicht klappt, schlägt das Modell in diesem Handbuch nach: Es sucht mit `search_manual`, liest die Seite mit `read_manual_page` – in der Sprache der App – und verlinkt die Seite, auf die es sich stützt; der Link öffnet sich im Hilfefenster. Beide lesen nur das Handbuch, das mit deiner Version ausgeliefert wird: keine deiner Dateien, nichts aus dem Internet, deshalb fragen sie nie vorher.

**Fragen zu Versionen.** [seit 1.27.2] Fragst du, was sich seit einer Version geändert hat oder was in der installierten neu ist, liest das Modell die Hinweise der Releases mit `list_release_notes` und antwortet daraus, gegliedert und mit den Versionsnummern. Dafür fragt es bei GitHub die öffentliche Liste der Releases ab – dieselbe Anfrage wie die Update-Prüfung, ohne etwas aus deinen Dateien oder dem Gespräch – und fragt deshalb ebenfalls nie vorher. Siehe [Die Release Notes lesen](../../updating/release-notes/#snotra-nach-versionen-fragen).

**Fragen zu früheren Chats.** [seit 1.30] Fragst du, was ihr in einem früheren Gespräch entschieden oder wie ihr etwas gelöst habt, durchsucht das Modell die früheren Chats des geöffneten Ordners mit `search_chats` und liest den passenden. Es sieht nur die Chats dieses Ordners, nie den, in dem du gerade bist, und einen Chat, der nur mit lokalen Modellen lief, nur aus einem lokalen Chat. Es liest nur und fragt deshalb nie vorher. Siehe [Nach früheren Chats fragen](../../chatting/chat-history/#nach-früheren-chats-fragen).

**Chats über alle Ordner.** [seit 1.38.1] Bittest du um etwas, das über deine Ordner hinausgeht — „Fass zusammen, woran ich diese Woche gearbeitet habe“, „Welche Ordner habe ich seit Montag benutzt?“ —, liest das Modell die Chats aller Ordner mit `read_chats`, eingegrenzt nach Datum und Uhrzeit. Weil das die Grenze zwischen den Ordnern überschreitet, fragt es vor jedem Aufruf auf einer Karte; dort kannst du es für den Rest des Chats erlauben. [seit 1.41] Ab Werk ist es aus: Schalte es für einen Arbeitsraum auf seiner Raumseite unter *Verbindungen* ein oder für alle unter *Einstellungen › Tools › Autonomie*. Siehe [Chats aus allen Ordnern lesen](../../chatting/chat-history/#chats-aus-allen-ordnern-lesen).

## Python

`run_python` führt Python-Code aus, den das Modell schreibt — für Berechnungen, Daten und Diagramme.

1. Schalte es unter *Einstellungen › Tools › Autonomie › Ausführen › Python-Ausführung erlauben* ein und bestätige im folgenden Dialog mit *Einschalten* [seit 1.27.1]. Lies vorher [Befehle in der Sandbox ausführen](../../safety/sandbox/).
2. Snotra sucht Python 3 selbst. Willst du einen bestimmten Interpreter — eine virtuelle Umgebung mit `pandas` zum Beispiel —, trag seinen Pfad unter *Einstellungen › Tools › Einrichtung › Python-Interpreter* ein und klick auf *Übernehmen*.
3. [seit 1.41] Nur für ein Projekt — etwa sein eigenes `.venv` — setzt du den Interpreter stattdessen auf seiner [Raumseite](../../workspace/workspace-page/#hier-einen-anderen-python-interpreter-nutzen): ⋯ in der Zeile *Python-Interpreter*, *Hier einen anderen Interpreter nutzen …* und ein Pfad wie `./.venv/bin/python`. Solange dieser Arbeitsraum offen ist, steht unter dem Feld in den Einstellungen *… nutzt einen eigenen Interpreter*.

Snotra installiert nie selbst Pakete; der Interpreter, den du wählst, entscheidet, welche das Modell hat.

## Websuche

`web_search` sucht über einen Suchdienst deiner Wahl im Internet und liefert pro Treffer einen Titel, eine Adresse und einen kurzen Auszug. [seit 1.36] Du hast die Wahl zwischen **Tavily** und **Perplexity**; voreingestellt ist Tavily. [seit 1.42] Wenn du mit deinem ChatGPT-Plan chattest, kannst du auch damit suchen — siehe [Mit deinem ChatGPT-Plan suchen](#mit-deinem-chatgpt-plan-suchen).

| | Tavily | Perplexity |
| --- | --- | --- |
| Konto | kostenloser Tarif, ohne Zahlungsdaten | bezahltes Konto, etwa 5 $ pro 1.000 Suchen |
| Schlüssel holen | [app.tavily.com](https://app.tavily.com) | [perplexity.ai/account/api](https://www.perplexity.ai/account/api) |
| Extra | eine Kurzantwort neben den Treffern | — |
| Deine Suchanfragen | verarbeitet Tavily | Perplexity darf sie aufbewahren und zur Verbesserung seiner Produkte nutzen |

1. Wähl unter *Einstellungen › Tools › Einrichtung › Websuche* bei *Suchdienst* den Dienst aus.
2. Trag seinen Schlüssel ins Feld darunter ein — es trägt den Namen des Dienstes, *Tavily-API-Schlüssel* oder *Perplexity-API-Schlüssel* — und klick auf *Schlüssel speichern*.

![Die Websuche-Karte mit Perplexity gewählt und noch ohne eigenen Schlüssel; die Zeile darunter sagt, dass ein Tavily-Schlüssel hinterlegt ist. Die Option ChatGPT-Plan ist ausgegraut, mit einer Zeile, wie du dich anmeldest](screenshots/web-search.webp)

Jeder Dienst behält seinen eigenen Schlüssel: Beim Hin- und Herwechseln geht keiner verloren, und die Zeile unter den Knöpfen sagt, wenn der andere Dienst noch einen hat. `web_search` fragt immer den gewählten Dienst; ohne Schlüssel für ihn wird das Tool nicht angeboten.

Die Suchanfrage verlässt deinen Rechner, deshalb fragt Snotra in *Intelligent* vor jeder Suche. Mit Perplexity lass persönliche Daten aus dem heraus, wonach das Modell suchen soll. Die Sicherheitsseite nennt den Dienst unter *Was verlässt deinen Computer?* Um eine ganze Seite zu lesen, nimmt das Modell `fetch_url`, das keinen Schlüssel braucht.

### Mit deinem ChatGPT-Plan suchen

[seit 1.42] Mit einem ChatGPT-Plan brauchst du keinen Suchschlüssel: `web_search` kann dieselbe Anmeldung nutzen wie das Modell *ChatGPT (dein Plan)*.

**Was du brauchst:** die Anmeldung mit ChatGPT aus [Deinen ChatGPT-Plan nutzen](../models/#deinen-chatgpt-plan-nutzen). Bis dahin lässt sich *ChatGPT-Plan* nicht wählen, und die Zeile darunter sagt, wo du dich anmeldest.

1. Melde dich unter *Einstellungen › Modelle* mit ChatGPT an, falls noch nicht geschehen.
2. Wähl unter *Einstellungen › Tools › Einrichtung › Websuche* bei *Suchdienst* den Eintrag *ChatGPT-Plan*. Ein Schlüsselfeld gibt es dafür nicht; die Zeile darunter sagt, welches Konto sucht.

**Was dann passiert:** Jede Suche ist eine eigene Anfrage an OpenAI, das mit seinem Websuche-Tool sucht und mit den gefundenen Quellen antwortet. Das Modell bekommt diese Quellen als Treffer — Titel, Adresse und den Satz, den sie belegen — und die Kurzantwort von OpenAI. Das klappt mit jedem Modell, auf dem der Chat läuft, und in *Intelligent* fragt Snotra weiter vor jeder Suche. Jede Suche zählt auf die Nutzung deines ChatGPT-Plans, wie ein kurzer Chat.

Meldest du dich ab, wird `web_search` nicht mehr angeboten, bis du dich wieder anmeldest oder einen anderen Dienst wählst; dein Tavily- oder Perplexity-Schlüssel bleibt, wo er war.

## Bilderzeugung

`generate_image` zeichnet mit deinem OpenAI-Schlüssel — siehe [Ein Bild erzeugen](../../chatting/generate-images/). Unter *Einstellungen › Tools › Einrichtung › Bilderzeugung* wählst du, welches Bildmodell von OpenAI zeichnet, und klickst dann auf *Übernehmen*.

## Wenn es nicht klappt

- ***Kein Python 3 gefunden.*** Installier Python 3 oder trag den Pfad deines Interpreters ein. Die Zeile unter dem Feld sagt, wo Snotra gesucht hat.
- ***Snotra konnte nicht nach Python suchen.*** Die Suche selbst ist fehlgeschlagen — ob Python installiert ist, sagt das nicht. Schließ die Einstellungen und öffne sie erneut; Snotra sucht dann neu.
- **Das Modell sucht nicht im Web.** Ohne Schlüssel für den gewählten Dienst wird `web_search` dem Modell gar nicht angeboten. Ein Schlüssel für den anderen Dienst zählt nicht — wähl diesen Dienst oder trag einen Schlüssel für den gewählten ein.
- **Das Modell meldet, der Perplexity-Schlüssel sei abgelehnt worden.** Prüf den Schlüssel unter *Einstellungen › Tools › Einrichtung › Websuche*. Ein neues Perplexity-Konto braucht außerdem Guthaben, bevor sein Schlüssel funktioniert.
- **Der Eintrag *ChatGPT-Plan* lässt sich nicht wählen.** Du bist nicht mit ChatGPT angemeldet, oder dein Konto kann seinen Plan nicht in anderen Apps nutzen — die Zeile unter den Optionen sagt, was zutrifft. Melde dich unter *Einstellungen › Modelle* an oder wähl einen anderen Dienst.
- **Das Modell meldet, die ChatGPT-Anmeldung sei abgelaufen.** Öffne unter *Einstellungen › Modelle* den Eintrag *ChatGPT (dein Plan)* und melde dich neu an.
- **Das Modell meldet, das Nutzungslimit des ChatGPT-Plans sei erreicht.** Dein Plan pausiert vorerst; *Nutzung verwalten* bei ChatGPT zeigt, wann er wieder frei ist. Wähl solange Tavily oder Perplexity.
- **Das Modell meldet, der ChatGPT-Plan biete diesem Konto keine Websuche.** Dein Plan enthält das in anderen Apps nicht. Wähl Tavily oder Perplexity.
- **Das Modell meldet, Perplexity bremse die Suchen.** Zu viele Suchen in kurzer Zeit oder kein Guthaben mehr auf dem Konto; versuch es etwas später noch einmal oder lade das Konto auf.
- **Ein Tool wird nie benutzt.** Klick auf die Skills-Pille in der Chat-Leiste: Ein fehlendes Tool steht dort oben, mit dem Grund und einem Knopf zur Einstellung. Unter *Einstellungen › Tools › Autonomie* steht seine Zeile auf *Aus* oder nennt das Tool als ausgeschaltet.
