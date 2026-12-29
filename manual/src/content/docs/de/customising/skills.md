---
title: Skills nutzen
description: Füg einen Skill für eine Arbeitsweise hinzu, ruf einen mit /name für einen einzelnen Chat auf und lass dir von Snotra den passenden vorschlagen.
sidebar:
  order: 5
---

Ein Skill sagt dem Modell, wie es eine bestimmte Art von Aufgabe erledigt: ein Meeting-Protokoll schreiben, Code nach den Regeln deines Teams prüfen, raten, was gesät wird. Er ist ein Ordner mit einer `SKILL.md` im offenen [Agent-Skills-Format](https://agentskills.io/specification) — Skills, die für andere Agenten geschrieben wurden, funktionieren also auch in Snotra.

## Was du brauchst

Einen Skill. Snotra bringt drei mit; die anderen kommen von dir oder aus einem Projekt.

## Woher Skills kommen

| Quelle | Ordner | In Benutzung |
| --- | --- | --- |
| System-Skills | in der App eingebaut | von Anfang an |
| Der geöffnete Ordner | `.agents/skills/<name>/` | sobald du ihn einschaltest |
| Deine eigenen | `~/.snotra/skills/<name>/` | sobald du ihn hinzufügst |
| Deine eigenen, alter Ort | `~/.agents/skills/<name>/` | sobald du ihn hinzufügst |

Mit den drei System-Skills beantwortet Snotra Fragen zu sich selbst (`snotra-capabilities`), merkt sich Dinge (`snotra-memory`) und schreibt Skills (`snotra-skill-authoring`). Ordner anderer Werkzeuge wie `.claude/` werden nicht gelesen.

## Einen Skill einschalten

[seit 2.0.1] Ein Skill des offenen Ordners hat einen Schalter: Ist er an, verwendet Snotra den Skill von sich aus, wenn er passt; ist er aus, dann nicht.

1. Klick in der [Ausstattung](../../workspace/workspace-page/#die-ausstattung-in-der-seitenleiste-nutzen) auf *Skills*.
2. Wähl *Dieser Raum*.
3. Leg den Schalter vor dem Skill um.

Einen deiner eigenen fügst du unter *Global* hinzu: Dort steht er unter *Nicht benutzt*, bis du auf *Hinzufügen* klickst.

![Die Liste der Skills eines Arbeitsraums in der Vorschau: oben der Schalter „Globale Skills mitnutzen“, darunter die Skills dieses Raums: aussaat-tipps aus dem Ordner .agents/skills mit ausgeschaltetem Schalter und „Skill hinzufügen“; am Ende „Skills neu laden“.](screenshots/skills-settings.webp)

Ein Skill des Ordners ist nie von selbst an: Er ist fremder Inhalt, ihn einzuschalten ist also deine Entscheidung — und es gilt nur für diesen Ordner. Schaltest du in einem Projekt einen `review`-Skill ein, ist damit im nächsten kein `review`-Skill eingeschaltet.

Ein globaler Skill ist in jedem Arbeitsraum da, der die globalen Skills mitnutzt. Willst du in einem Raum ohne sie auskommen, schalte dort *Globale Skills mitnutzen* aus: Alle deine eigenen gehen, die, die mit Snotra kommen, bleiben. Ein einzelner lässt sich nicht für einen Raum ausschalten. Nimm ihn aus *Global* und leg seinen Ordner nach `.agents/skills/` der Räume, die ihn haben sollen.

## Einen Skill bearbeiten, schreiben und herausnehmen

- **Bearbeiten.** Ein Klick auf den Namen öffnet seine `SKILL.md` in der Vorschau. Ein Skill, der mit Snotra kommt, lässt sich nicht öffnen.
- **Einen schreiben.** *Skill hinzufügen* fragt nach einem Namen und danach, wann Snotra ihn benutzen soll, und öffnet dann die neue Datei. Er ist sofort an. Oder [lass Snotra ihn schreiben](../write-a-skill/).
- **Löschen.** Der Papierkorb legt den Ordner des Skills nach einer Rückfrage in den Papierkorb deines Systems. Soll Snotra ihn nur nicht verwenden, schalte ihn stattdessen aus. Bei einem deiner eigenen unter *Global* bietet der Papierkorb auch *Nicht mehr benutzen* an, dann bleibt er dort unter *Nicht benutzt*. Einer, der mit Snotra kommt, hat stattdessen ein Kreuz, das ihn nicht mehr benutzt.

## Einen Skill des Ordners global machen

[seit 1.22] Einen Skill, den du in einem Projekt geschrieben hast und nun in jedem Ordner haben willst, musst du nicht von Hand verschieben.

1. Öffne *Ausstattung › Skills*. Der Skill muss dort eingeschaltet sein.
2. Klick auf die Weltkugel am Ende seiner Zeile, *Überall verfügbar machen*.
3. Snotra fragt erst nach und nennt beide Ordner: wo der Skill jetzt liegt, in `.agents/skills/` des offenen Ordners, und wohin er kommt, `~/.snotra/skills/`. Klick auf *Global machen* — oder auf *Abbrechen*, das tun auch `Enter` und `Esc`.

Der Skill verlässt das Projekt und steht sofort unter *Ausstattung › Global › Skills*, in jedem Arbeitsraum in Benutzung.

Das kannst nur du. Das Modell schreibt Skills nur in den offenen Ordner und verschiebt keinen aus ihm heraus.

## Einen Skill selbst aufrufen

Tipp `/` ins Eingabefeld: Eine Liste aller verfügbaren Skills öffnet sich, auch der ausgeschalteten. Tipp weiter, um sie einzugrenzen — sie durchsucht Namen und Beschreibungen —, und übernimm einen mit `Enter` oder `Tab`.

Auch ein ausgeschalteter Skill läuft sofort: Seinen Namen zu tippen ist der Auftrag, deshalb fragt Snotra nicht erst nach. Der Text `/name` bleibt in deiner Nachricht, und der Skill bleibt für den Rest dieses Chats zur Hand, damit ihn auch ein Nachsatz wie *mach es kürzer* noch kennt. Die Ausstattung bleibt, wie sie war.

[seit 2.0.1] Unter einer Nachricht, die einen ausgeschalteten Skill des Ordners aufgerufen hat, bietet Snotra *Für diesen Raum einschalten* an. Klick darauf, wenn Snotra ihn ab jetzt von sich aus verwenden soll; *Rückgängig* nimmt es zurück.

Es zählt nur, was du tippst: Ein `/name` in einer Antwort oder in einer Datei ruft nichts auf. Wo du *Globale Skills mitnutzen* ausgeschaltet hast, bleiben deine eigenen Skills draußen, auch wenn du einen aufrufst.

## Dir einen Skill vorschlagen lassen

Schreib deine Bitte und tipp dann `/`. Unter dem Eingabefeld schlägt Snotra einen passenden Skill vor, zum Beispiel *Passt dazu: /aussaat-tipps*. Ein Klick übernimmt ihn; `×` blendet ihn aus. Wie er gefunden wird, stellst du unter *Einstellungen › Allgemein › Skill-Vorschläge im Chat* ein:

- ***Aus den Beschreibungen (ohne Modell)*** — vergleicht deine Zeile mit den Skill-Beschreibungen, auf deinem Rechner und ohne Kosten. Der Standard.
- ***Das Modell fragen*** — versteht auch Fachkürzel, schickt dafür aber deine Zeile und die Skill-Namen an den Anbieter und braucht einen Moment.
- ***Keine Vorschläge.***

Ein Vorschlag wird nie von selbst eingeschaltet.

## Sehen, welche Skills ein Chat hat

[seit 1.20] In der Chat-Leiste, neben Modell und Modus, zählt eine Pille die Skills, die in diesem Chat eingeschaltet sind: *3 Skills* oder *Keine Skills*. Ein Klick darauf zeigt das ganze Bild:

![Das Popover der Pille „3 Skills“: unter Skills die drei System-Skills an und aussaat-tipps aus dem Ordner aus; unter Tools run_python, shell_execute und read_chats ausgeschaltet mit je einem Knopf „Einschalten“, web_search und generate_image mit „Einrichten“; ganz unten Links in die Ausstattung: Skills und Autonomie & Sicherheit.](screenshots/chat-config.webp)

- **Skills** – jeder Skill, die eingeschalteten zuerst, jeweils mit seiner Herkunft. Ein Skill, den du mit `/name` aufgerufen oder von einer Karte aus einmal verwendet hast, trägt die Marke *nur dieser Chat*.
- **Tools** – was fehlt, steht oben, mit dem Grund, etwa *ausgeschaltet* oder *kein Suchdienst-Schlüssel*. *Einschalten* öffnet die Liste der Ausstattung, die es schaltet, *Einrichten* die Stelle, an der etwas fehlt. Die eingeschalteten Tools sind in einer Zeile zusammengefasst; ein Klick darauf zeigt sie nach Gruppen.
- Die beiden Links unten öffnen *Ausstattung › Skills* und *Ausstattung › Autonomie & Sicherheit*.

Die Pille zeigt nur an. Was du dauerhaft ein- oder ausschaltest, entscheidest du in der Ausstattung.

Das Modell sieht dieselbe Liste. Scheitert etwas oder scheint eine Fähigkeit zu fehlen, schaut es dort nach, statt zu raten, und sagt dir zum Beispiel, dass *pdf-export* passen würde, aber aus ist – und wo du ihn einschaltest. Selbst einschalten kann es nichts, und die Anleitung eines ausgeschalteten Skills erreicht es nie.

## Wenn das Modell etwas vorschlägt, das aus ist

[seit 1.21] Würde ein ausgeschalteter Skill oder ein ausgeschaltetes Tool bei deiner Anfrage helfen, kann das Modell es vorschlagen. Snotra zeigt dann eine Karte im Chat:

![Eine Karte mit dem Titel „Einen ausgeschalteten Skill verwenden“: der Skill aussaat-tipps mit der Beschreibung seines Autors, darunter „Ordner-Skill“, eine zugeklappte Zeile „Begründung des Modells“, die Knöpfe „Einmal verwenden“, „Für diesen Raum einschalten“ und „Ablehnen“ und der Hinweis, dass einmaliges Verwenden nichts an der Ausstattung ändert.](screenshots/config-proposal.webp)

### Was die Karte zeigt

- **Den Namen und was er tut**, in Snotras eigenen Worten. Bei einem Skill aus einem Ordner oder aus deinen eigenen Skills stammt die Beschreibung von seinem Autor, und die Karte sagt das.
- **Die Risikoklasse** eines Tools – *Lesen*, *Ändern*, *Ausführen*, *Externe Dienste* – oder **die Herkunft** eines Skills.
- ***Begründung des Modells***, zugeklappt. Klapp sie auf, um zu lesen, warum das Modell fragt; es ist der Satz des Modells, nicht der von Snotra.

### Schritte

[seit 2.0.1] Bei einem Skill:

- ***Einmal verwenden*** lässt das Modell ihn für deine Anfrage nutzen. Die Ausstattung bleibt, wie sie war.
- ***Für diesen Raum einschalten*** legt seinen Schalter in der Ausstattung um, Snotra darf ihn hier also ab jetzt von sich aus verwenden. Diesen Knopf hat nur ein Skill des offenen Ordners.

Bei einem Tool schaltet ***Einschalten*** es für diesen Chat ein. In beiden Fällen arbeitet das Modell sofort weiter.

- ***Ablehnen*** lässt es aus. Denselben Vorschlag zeigt Snotra in diesem Chat nicht noch einmal. `Esc` lehnt ebenfalls ab.

Das Modell kann auch vorschlagen, ein Tool für einen Chat auszuschalten – etwa wenn du es gebeten hast, nur mit deinen Dokumenten zu arbeiten. Diese Karte fragt *Ausschalten* oder *Anlassen*.

[seit 2.0] Ein Tool oder ein MCP-Server, der in diesem Arbeitsraum aus ist, bekommt eine eigene Karte, und die schaltet ihn für den ganzen Arbeitsraum ein: siehe [Wenn Snotra etwas braucht, das hier aus ist](../../workspace/workspace-page/#wenn-snotra-etwas-braucht-das-hier-aus-ist).

### Was passiert

Ein einmal verwendeter Skill und ein eingeschaltetes Tool bleiben nur in diesem Chat zur Hand, auch wenn du einen anderen Chat öffnest und zurückkommst, und nach einem Neustart. Ein neuer Chat beginnt wieder mit den Skills und Tools der Ausstattung. Die Skills-Pille markiert sie mit *nur dieser Chat*. Um einen Skill dauerhaft zu haben, [schalte ihn in der Ausstattung ein](#einen-skill-einschalten).

### Wenn es nicht klappt

- **Das Modell sagt, ein Tool lasse sich im Chat nicht einschalten.** Es muss erst eingerichtet werden, etwa mit einem Schlüssel oder einem Programm, oder es ist aus, weil sein MCP-Server hier nur liest. Das änderst du selbst, in der Ausstattung oder den Einstellungen.
- **Du hast versehentlich abgelehnt.** Ruf den Skill mit `/name` auf, schalte ihn in der Ausstattung ein, oder beginne einen neuen Chat und frag noch einmal.

## Was dann passiert

Das Modell liest die Anweisungen eines eingeschalteten Skills, wenn es sie braucht, zusammen mit den Dateien neben seiner `SKILL.md`, etwa `references/` oder `assets/`. Bei einem globalen oder eingebauten Skill sind sie schreibgeschützt: Was ein Skill behalten will, schreibt er nach `.agents/data/` im geöffneten Ordner, wie jede andere Änderung, die du freigibst. [seit 1.31.1] Ein Skill in `.agents/skills/` des geöffneten Ordners gehört zu diesem Ordner, und Snotra ändert ihn wie jede andere Datei darin — in *Auto* ohne Karte, siehe [Eine Datei, die Snotra in jedem Chat liest](../../safety/approve-a-request/#eine-datei-die-snotra-in-jedem-chat-liest).

Snotra beobachtet die Skill-Ordner, ein neuer oder geänderter Skill erscheint also von selbst in der Ausstattung und in der `/`-Liste. *Skills neu laden* am Ende der Liste gibt es für den seltenen Fall, dass das nicht klappt, etwa auf einem Netzlaufwerk. Einen Skill-Store oder Skill-Manager gibt es nicht: Ein Skill ist ein Ordner, und ihn an einen der Orte unter *Woher Skills kommen* zu legen und in der Ausstattung einzuschalten, genügt.

## Wenn es nicht klappt

- **Das Modell nutzt einen Skill nicht, den du erwartet hast.** Klick auf die Skills-Pille in der Chat-Leiste: Ein ausgeschalteter Skill steht dort mit seiner Herkunft. Schalte ihn in der Ausstattung ein; bei einem deiner eigenen prüf, ob *Globale Skills mitnutzen* in diesem Arbeitsraum an ist.
- **Ein Skill hat eine Warnung mit einem Grund.** Seine `SKILL.md` fehlt, hat kein Front Matter, oder ihr `name` passt nicht zum Ordner. Der Grund steht am Eintrag.
- **Ein Skill ist mit *überdeckt* markiert.** Ein anderer Skill gleichen Namens kommt zuerst — der des Ordners vor deinen eigenen.
- ***Global machen* meldet, dass es schon einen globalen Skill dieses Namens gibt.** Nichts wurde verschoben. Benenne einen der beiden um — den Ordner und den `name` in seiner `SKILL.md` — oder entferne zuerst den in `~/.snotra/skills/`. Der Dialog nennt seinen Pfad.
- **Dein eigener Skill ist in einem Projekt aus.** Das Projekt hat einen Skill gleichen Namens; er überdeckt deinen dort und muss dort selbst eingeschaltet werden.
