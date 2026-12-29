---
title: Snotra einen Skill schreiben lassen
description: Mach aus einer Arbeitsweise einen Skill, indem du im Chat darum bittest, und nutze ihn in jedem Ordner, sobald er funktioniert.
sidebar:
  order: 6
---

Hast du eine Arbeitsweise einmal erklärt — wie du Protokolle geschrieben haben willst, was eine gute Prüfung abdeckt —, kannst du sie als Skill behalten. Snotra schreibt ihn für dich.

## Was du brauchst

- Einen geöffneten Ordner; der Skill wird dort hineingeschrieben.
- Den System-Skill `snotra-skill-authoring`, der von Anfang an in Benutzung ist. Er sagt dem Modell, wohin ein Skill gehört und wie er aussehen muss.

## Schritte

1. Bitte im Chat darum: *Mach daraus einen Skill: wie man rät, was als Nächstes gesät wird.* Oder für einen bestehenden: *Nimm die Kräuterspirale in den Skill aussaat-tipps auf.*
2. Snotra schreibt `.agents/skills/<name>/SKILL.md` im geöffneten Ordner und weitere Dateien daneben, wenn der Skill sie braucht. Gib die Änderungen auf den Karten frei.
3. Öffne *Ausstattung › Skills* und klick unter *Nicht benutzt* neben dem neuen Skill auf *Hinzufügen*.

## Was dann passiert

- Snotra prüft jede `SKILL.md`, die es schreibt, sofort so, wie es die Skill-Liste tut: Front Matter, `name` und `description`, der Name gleich dem Ordner. Eine kaputte geht zum Reparieren an das Modell zurück.
- Das Tool-Protokoll zeigt das Schreiben als Teil des Skills: *1 Skill-Datei geschrieben*.
- Der neue Skill erscheint von selbst unter *Ausstattung › Skills* und wird, wie jeder Skill eines Ordners, erst benutzt, wenn du ihn hinzufügst.

## Ihn in jedem Ordner nutzen

[seit 1.30] Bitte Snotra, sich den Ablauf *für dich, in jedem Ordner* zu merken. Es schreibt einen Skill aus einer `SKILL.md` nach `~/.snotra/skills/` — auf einer Karte, die den ganzen Skill zeigt oder, bei einem Skill, den es schon gibt, die Änderungen gegenüber der Fassung, die er ersetzt. Befehle erreichen deine eigenen Skills und die System-Skills nicht, und [seit 1.36.1] die Datei-Tools schreiben unter `~/.snotra/skills/` nur hinter einer Karte, in jedem Modus — damit keine in einem Projekt versteckte Anweisung einen Skill unterbringen kann, der dann überall auftaucht, ohne dass du es siehst.

Ein Skill aus mehreren Dateien — mit `references/` oder `scripts/` — bleibt im geöffneten Ordner. Um ihn in jedem Ordner zu nutzen, klick unter *Ausstattung › Skills* auf die Weltkugel am Ende seiner Zeile: siehe [Einen Skill des Ordners global machen](../skills/#einen-skill-des-ordners-global-machen). Einen Skill, den Snotra nach `~/.snotra/skills/` geschrieben hat, fügst du unter *Ausstattung › Global › Skills* hinzu, bevor er gilt.

## Wenn es nicht klappt

- **Es ist kein Ordner geöffnet.** Snotra zeigt die `SKILL.md` dann im Chat, statt sie zu schreiben; speichere sie selbst.
- **Snotra schreibt den Skill nicht so, wie du es erwartest.** `snotra-skill-authoring` steht vielleicht in *Ausstattung › Global › Skills* unter *Nicht benutzt*; klick auf *Hinzufügen*.
