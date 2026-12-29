---
title: Eine Datei ansehen
description: Die mittlere Spalte zeigt Markdown formatiert, Code in Farbe, Bilder mit Zoom, PDFs Seite für Seite und HTML-Seiten, wie sie sind — alles offline.
sidebar:
  order: 5
---

Klick im Baum auf eine Datei, und die mittlere Spalte zeigt sie. Jede Art von Datei bekommt ihre eigene Ansicht; der Kopf darüber nennt die Datei und bietet an, was diese Ansicht kann.

## Was du brauchst

Einen geöffneten Ordner. Die Vorschau zeigt nur Dateien aus diesem Ordner.

## Zurück und vor

[seit 1.18] Die Vorschau merkt sich die Dateien, die sie gezeigt hat, wie ein Browser. `‹` und `›` vor dem Dateinamen führen zurück zur vorigen Datei und wieder vor; der Baum wählt die Datei dabei mit aus.

- **Jeder Weg zählt,** der eine Datei in die Vorschau bringt: ein Klick im Baum, *Dateien filtern…*, ein Link in einem Markdown-Dokument, ein Link in einer Chat-Antwort, *Änderungen anzeigen*.
- **Tastenkürzel:** `Cmd+[` und `Cmd+]` unter macOS, `Alt+←` und `Alt+→` unter Windows und Linux — auch unter *Ansicht › Zurück* und *Ansicht › Vor*. Die Seitentasten einer Maus wirken über dem Baum und der mittleren Spalte.
- **Die ganze Liste:** Rechtsklick auf `‹` oder `›` — oder `Shift+F10` darauf — zeigt alle Dateien auf dieser Seite; wähl eine, um direkt dorthin zu springen.
- **Wo du warst:** Zurück landet dort, wo du die Datei verlassen hast — an derselben Scrollposition und in einer Markdown-Datei auf derselben Seite von *Preview | Quelltext*.
- **Ein neuer Schritt schneidet ab, was vor dir lag.** Gehst du zweimal zurück und öffnest eine andere Datei, liegen die Dateien, von denen du zurückgegangen bist, nicht mehr vor dir.
- Die Liste gehört zum geöffneten Ordner. Ein Ordnerwechsel oder ein Neustart von Snotra beginnt sie leer.

## Markdown

Eine `.md`-Datei öffnet sich formatiert: Überschriften, Listen, Tabellen, Code. *Preview | Quelltext* im Kopf — oder `Cmd+Shift+M` / `Strg+Shift+M`, oder *Ansicht › Preview oder Quelltext* — wechselt zum reinen Text und zurück. Das Front Matter einer `SKILL.md` steht als kompakter Block über dem Text.

- Bilder aus dem geöffneten Ordner werden gezeigt. Bilder aus dem Netz werden nie geladen: Ein Platzhalter, *Bild aus dem Netz, nicht geladen*, sagt, wohin sie zeigen.
- Ein Link auf eine andere Datei des Ordners öffnet diese Datei und wählt sie im Baum aus. `‹` bringt dich zurück dorthin, wo du ihm gefolgt bist.
- [seit 1.19] Zoomen kannst du mit `−` und `+` im Kopf, oder mit `Cmd` / `Strg` und `+`, `−`, `0`, während die Vorschau den Fokus hat. Es wächst das ganze Dokument — Text, Bilder und Tabellen —, und jede Markdown-Datei öffnet sich in der Größe, die du zuletzt gewählt hast, auch nach einem Neustart. Der Quelltext wird nicht gezoomt.
- [seit 1.33] *Bearbeiten* im Kopf macht das Dokument an Ort und Stelle bearbeitbar: Tippe und formatiere mit der Leiste unter dem Kopf — siehe [Markdown in der Vorschau bearbeiten](../format-markdown/).
- [seit 1.32] Markier eine Stelle und klick auf *Kommentieren*, um sie zu [kommentieren](../comment-on-markdown/). Der Kommentar steht in der Datei; eine kommentierte Stelle trägt eine helle Tönung und eine Sprechblase.

## Code und Text

Quellcode und Konfigurationsdateien öffnen sich in Farbe — JavaScript und TypeScript, JSON, YAML, Python, Shell-Skripte, HTML und CSS und viele mehr, gewählt nach dem Dateinamen. Die Farben folgen dem hellen und dunklen Erscheinungsbild. Was du markierst und kopierst, ist die Datei genau so, wie sie ist.

![Die mittlere Spalte mit src/kalender.js: der Code mit Schlüsselwörtern, Zeichenketten, Kommentaren und Funktionsnamen in eigenen Farben, im Kopf die Schaltfläche Bearbeiten und die Dateigröße.](screenshots/code-preview.webp)

Reiner Text und Logs bleiben schlicht. Eine Datei über 512 KB erscheint ohne Farben, damit sie sofort aufgeht.

[seit 1.24] *Bearbeiten* im Kopf macht aus dem Text einen Editor, der von selbst speichert — siehe [Eine Textdatei bearbeiten](../edit-a-file/).

## Bilder

PNG, JPEG, GIF, WebP und SVG öffnen sich als Bild, eingepasst in die Spalte.

![Die mittlere Spalte mit gartenplan.png: im Kopf der Zoom mit −, 40 % und +, der Knopf Einpassen, die Dateigröße und die Größe in Pixeln; darunter das Bild.](screenshots/image-preview.webp)

- Zoomen kannst du mit `−`, `+` und *Einpassen* im Kopf, oder mit `Cmd` / `Strg` und `+`, `−`, `0`.
- Ein Bild, das größer ist als die Spalte, verschiebst du durch Ziehen oder mit den Pfeiltasten.
- Der Kopf nennt die Größe in Pixeln; ein Schachbrett hinter dem Bild zeigt, wo es durchsichtig ist.
- Ein SVG hat *Preview | Quelltext* wie eine Markdown-Datei.

## PDF

Eine PDF öffnet sich Seite für Seite, eingepasst in die Spaltenbreite. Der Kopf zeigt die Seite, auf der du bist — tipp eine Zahl, um dorthin zu springen —, und zoomt mit `−`, `+` und *Breite*. Eine passwortgeschützte PDF fragt direkt dort nach ihrem Passwort; es wird nicht gespeichert. Skripte in einer PDF laufen nie, und ihre Links tun nichts.

[seit 1.28.1] **Kommentare.** Markierungen und Notizen, die jemand in einer PDF hinterlassen hat, bringen ihren Kommentar mit: Klick auf die Markierung — oder erreich sie mit `Tab` und drück `Enter` —, und der Kommentar öffnet sich daneben, mit Autor, Datum und den Antworten darunter. `Esc` oder `×` schließt ihn. Kommentare erscheinen als reiner Text, ohne ihre Formatierung. [seit 1.34] Ziehst du auf einer Markierung oder direkt daneben, markierst du dagegen Text. So kannst du eine kommentierte Stelle trotzdem kopieren oder noch einmal kommentieren.

![Die mittlere Spalte mit pruefung.pdf: eine gelbe Markierung auf der Zeile „Beet 1 bekommt wieder die Tomaten“, darunter der geöffnete Kommentar von Ada Lovelace mit zwei Antworten, von Grace Hopper und von Ada Lovelace.](screenshots/pdf-comments.webp)

### Einen Kommentar hinzufügen

[seit 1.32] Du kannst eine PDF auch selbst kommentieren: Stelle markieren, Notiz schreiben, und sie wird in der Datei gespeichert.

**Was du brauchst:** eine PDF mit echtem Text. Ein Scan enthält nur ein Bild des Textes, und ein Bild lässt sich nicht markieren.

**Schritte**

1. Markier die Stelle mit der Maus, wie in jedem Dokument.
2. Klick neben der Markierung auf *Kommentieren* — oder drück `Cmd+Alt+M` (`Strg+Alt+M` unter Windows und Linux).
3. Schreib deinen Kommentar und klick auf *Speichern*, oder drück `Cmd+Enter` (`Strg+Enter`). `Esc` oder *Abbrechen* verwirft ihn.

![Die mittlere Spalte mit pruefung.pdf: die Zeile „Die Kräuterspirale bleibt, wo sie ist“ gelb markiert, darunter das Feld „Neuer Kommentar als Ada Lovelace“ mit einer Frage zum Gießen der Spirale und den Knöpfen Abbrechen und Speichern.](screenshots/pdf-annotate.webp)

**Was passiert:** Die Stelle wird gelb markiert, und der Kommentar wird in die PDF selbst geschrieben, mit der Uhrzeit und dem Namen unter [*Einstellungen › Allgemein*](../../customising/settings/#der-bereich-allgemein), *Name für Kommentare* — oder, solange der leer ist, dem vollen Namen deines Benutzerkontos. Snotra hängt ihn ans Ende der Datei an und ändert nichts an dem, was schon drinstand. Acrobat, die macOS-Vorschau und andere PDF-Programme zeigen ihn wie einen dort geschriebenen Kommentar, und Snotra zeigt ihn sofort, wie oben beschrieben.

Eine Markierung über mehrere Seiten wird auf der Seite kommentiert, auf der sie beginnt.

**Wenn es nicht klappt**

- ***Dieses PDF ist signiert.*** Snotra fügt einer signierten PDF keine Kommentare hinzu, damit nichts die Signatur in Zweifel ziehen kann.
- ***Dieses PDF ist geschützt.*** Eine PDF mit Passwort oder anderem Schutz nimmt hier keine Kommentare an.
- ***Die Datei wurde woanders geändert und neu geladen.*** Jemand — eine andere App oder ein Sync — hat die PDF gespeichert, während du geschrieben hast. Dein Kommentar bleibt im Feld: Prüf, ob die gelbe Stelle noch stimmt, und speichere dann noch einmal.
- **Es lässt sich kein Text markieren.** Die Seite ist ein Scan, oder ihr Text wurde in Formen umgewandelt. Dann gibt es nichts, woran der Kommentar hängen kann.

### Auf einen Kommentar antworten

[seit 1.32.1] Ein Kommentar lässt sich direkt dort beantworten, wo er steht, damit Frage und Antwort zusammenbleiben.

**Was du brauchst:** eine PDF, die weder signiert noch geschützt ist, wie beim Hinzufügen.

**Schritte**

1. Klick auf die Markierung, um ihren Kommentar zu öffnen.
2. Klick unten links im Kommentar auf *Antworten*.
3. Schreib deine Antwort und klick auf *Antworten*, oder drück `Cmd+Enter` (`Strg+Enter`). `Esc` oder *Abbrechen* verwirft sie.

![Die mittlere Spalte mit pruefung.pdf: der geöffnete Kommentar von Ada Lovelace mit zwei Antworten und unten das Feld „Deine Antwort“ mit einer geschriebenen Antwort, gezeichnet „als Grace Hopper“, und den Knöpfen Abbrechen und Antworten.](screenshots/pdf-reply.webp)

**Was passiert:** Die Antwort wird als Antwort auf diesen Kommentar in die PDF geschrieben, mit der Uhrzeit und dem Namen unter [*Einstellungen › Allgemein*](../../customising/settings/#der-bereich-allgemein), *Name für Kommentare* — oder, solange der leer ist, dem vollen Namen deines Benutzerkontos. Snotra hängt sie ans Ende der Datei an und ändert nichts an dem, was schon drinstand. Der Kommentar öffnet sich wieder, mit der Antwort darunter. Es ist eine gewöhnliche PDF-Antwort: Programme, die Kommentarverläufe zeigen, führen sie unter dem Kommentar, und die macOS-Vorschau, die keine kennt, zeigt sie als eigene Notiz.

Eine einzelne Antwort lässt sich nicht für sich löschen: *Kommentar löschen* entfernt den Kommentar mitsamt allen Antworten.

**Wenn es nicht klappt**

- **Es gibt kein *Antworten*.** Die PDF ist signiert oder geschützt, und Snotra lässt sie, wie sie ist.
- ***Die Datei wurde woanders geändert und neu geladen. Deine Antwort ist noch da …*** Jemand hat die PDF gespeichert, während du geschrieben hast. Der Kommentar öffnet sich mit deinem Text im Feld wieder: Prüf den Kommentar und schick sie dann noch einmal ab.
- ***Die Antwort ließ sich nicht speichern. Die Datei ist unverändert.*** Die Datei ließ sich nicht schreiben — etwa weil sie schreibgeschützt ist. Dein Text bleibt im Feld.

### Einen Kommentar löschen

[seit 1.32.1] Ein Kommentar an der falschen Stelle oder einer, der sich als falsch herausgestellt hat, lässt sich wieder aus der PDF entfernen — deiner und auch der von anderen.

**Was du brauchst:** eine PDF, die weder signiert noch geschützt ist, wie beim Hinzufügen.

**Schritte**

1. Klick auf die Markierung, um ihren Kommentar zu öffnen.
2. Klick unten rechts im Kommentar auf *Kommentar löschen*.
3. Snotra fragt an derselben Stelle nach und sagt, wie viele Antworten mitgehen. Klick auf *Löschen*. *Abbrechen* oder `Esc` behält den Kommentar.

![Die mittlere Spalte mit pruefung.pdf: der geöffnete Kommentar von Ada Lovelace mit zwei Antworten und unten die Frage „Diesen Kommentar und 2 Antworten löschen?“ mit den Knöpfen Abbrechen und Löschen.](screenshots/pdf-delete.webp)

**Was passiert:** Die Markierung verschwindet mitsamt ihrem Kommentar und allen Antworten darauf. Wie ein neuer Kommentar wird die Änderung ans Ende der Datei angehängt; nichts von dem, was schon drinstand, wird umgeschrieben. Auch andere PDF-Programme zeigen den Kommentar danach nicht mehr.

**Wenn es nicht klappt**

- **Es gibt kein *Kommentar löschen*.** Die PDF ist signiert oder geschützt, und Snotra lässt sie, wie sie ist.
- ***Die Datei wurde woanders geändert und neu geladen. Es wurde nichts gelöscht.*** Jemand hat die PDF in der Zwischenzeit gespeichert. Der Kommentar öffnet sich mit diesem Hinweis wieder: Prüf, ob es noch der gemeinte ist, und lösch ihn noch einmal.
- ***Der Kommentar ließ sich nicht löschen. Die Datei ist unverändert.*** Die Datei ließ sich nicht schreiben — etwa weil sie schreibgeschützt ist. Der Kommentar bleibt, und du kannst es noch einmal versuchen.

## HTML-Seiten

Eine `.html`-Datei öffnet sich als die Seite, die sie ist. Skripte laufen, ein interaktiver Entwurf oder ein Bericht funktioniert also wie im Browser. *Preview | Quelltext* wechselt zum Text.

![Die mittlere Spalte mit aussaatkalender.html: im Kopf Preview und Quelltext, Neu laden, Im Browser öffnen und die Größe; darunter der Hinweis „Die Seite möchte Inhalte von fonts.example.org laden.“ mit den Knöpfen Details und Laden, und die Seite — ein Aussaatkalender als Tabelle.](screenshots/html-preview.webp)

- **Dateien aus dem geöffneten Ordner laden** — ein Stylesheet oder Skript neben der Seite funktioniert. Alles von außerhalb des Ordners wird blockiert, und ein Hinweis über der Seite sagt, wie viel; *Details* listet es auf.
- **Schriften und Bibliotheken aus dem Netz laden von selbst** [seit 2.0.1], wenn sie von Google Fonts, cdnjs oder jsDelivr kommen. Ein Globus im Kopf listet dann die Server auf. Diese Anbieter sehen deine IP-Adresse, wie bei jeder Website, die sie nutzt.
- **Jeder andere Server braucht dein Ja** [seit 2.0.1]. Der Hinweis nennt ihn; *Laden* erlaubt ihn für diesen Arbeitsraum, und die Seite lädt neu. Zurück nimmst du das mit *Nicht mehr laden* hinter dem Globus oder unter *Ausstattung › Web*.
- **Aus dem Netz kommen nur Bausteine einer Seite:** Skripte, Stylesheets, Schriften und Bilder, über `https`. Daten abrufen oder ein Formular abschicken kann eine Seite nicht, auch nicht bei einem erlaubten Server. Erlaube trotzdem nur Server, denen du vertraust: Eine Seite kann die Dateien des Ordners lesen und könnte etwas daraus in der Adresse verstecken, die sie lädt.
- **Links brauchen einen Klick.** Ein Link auf eine andere HTML-Datei des Ordners öffnet sie in der Vorschau, ein Weblink öffnet sich in deinem Browser — nur wenn du ihn anklickst, nie von selbst.
- **Sie bleibt aktuell.** Die Seite lädt neu, wenn sie oder eine ihrer Dateien sich ändert. *Neu laden* und *Im Browser öffnen* stehen im Kopf.
- **Tastatur:** `Tab` geht in die Seite hinein, `F6` wieder heraus.

Ein Link auf eine HTML-Datei in einer Chat-Antwort öffnet sie ebenfalls hier.

### Einen Chat aus der Seite starten

Eine Seite kann einen Knopf wie *Mit Snotra erledigen* anbieten. Ein Klick darauf öffnet einen neuen Chat, und der Prompt steht schon im Eingabefeld. **Abgeschickt wird er erst, wenn du `Enter` drückst.**

- **Der Link:** `snotra://chat/new?q=<Prompt>&folder=<Ordner>`. Ohne `folder` startet der Chat im Ordner der Seite.
- **Nur bekannte Ordner.** `folder` muss ein absoluter Pfad zu einem Ordner sein, den du in Snotra schon einmal geöffnet hast. Snotra wechselt dann zuerst in diesen Ordner.
- **Nur nach einem Klick.** Ein Skript, das den Link von selbst aufruft, bewirkt nichts.
- **Prompts bis 16.000 Zeichen.**
- **Die Seite erkennt Snotra.** Der User-Agent der Vorschau enthält `Snotra/<Version>`. Eine Seite prüft das mit `navigator.userAgent.includes('Snotra')` und zeigt den Knopf nur dort.

## Wenn es nicht klappt

- ***Zu groß für die Vorschau.*** Die Vorschau zeigt Bilder bis 10 MB, PDFs bis 50 MB und HTML-Dateien bis 5 MB. *Im Browser öffnen* geht bei einer HTML-Datei trotzdem; jede Datei öffnet sich über das Kontextmenü des Baums in ihrer eigenen App.
- **Die Datei zeigt über einen Link aus dem geöffneten Ordner hinaus** und wird deshalb nicht gezeigt. Die Vorschau zeigt nichts von außerhalb des Ordners.
- ***Kein lesbares Bild* oder *Keine PDF*.** Der Inhalt passt nicht zum Dateinamen. Die Ansicht prüft, was drinsteht, nicht die Endung.
- **Eine Markierung in einer PDF öffnet nichts.** Sie trägt keinen Kommentar — gespeichert wurde nur die Markierung —, oder der Kommentar steht in einem Textfeld, das seinen Text ohnehin auf der Seite zeigt.
- **Ein Chat-Link öffnet keinen Chat.** Der Hinweis über der Seite meldet ihn als blockiert: Der Ordner in `folder` ist unbekannt oder kein absoluter Pfad, der Prompt ist länger als 16.000 Zeichen, oder der Link kam ohne Klick. *Details* listet ihn auf. Einen unbekannten Ordner öffnest du einmal in Snotra, danach klappt der Link.
- ***… Dateien aus dem Netz ließen sich nicht laden.*** Du bist offline, oder der Server hat die Datei nicht. *Details* listet die Adressen auf, *Neu laden* versucht es noch einmal. Unter Linux lädt nichts aus dem Netz, solange das System einen Proxy nutzt.
- **Eine Seite geht im Browser, aber hier nicht.** Vermutlich ruft sie Daten aus dem Netz ab, und das erlaubt die Vorschau nie. Nimm *Im Browser öffnen*.
- ***Die Seite reagiert nicht.*** Ein Skript der Seite hält sie beschäftigt. Snotra bleibt bedienbar; *Neu laden* startet die Seite neu.
- **`‹` überspringt eine Datei, oder die Liste zeigt sie ausgegraut.** Die Datei wurde gelöscht oder außerhalb von Snotra verschoben, seit du sie angesehen hast. Eine Datei, die du im Baum umbenennst oder verschiebst, bleibt unter ihrem neuen Namen in der Liste.
- **`Cmd` / `Strg` und `+` vergrößert das ganze Fenster statt des Dokuments.** Die Tasten zoomen das Dokument nur, während die Vorschau den Fokus hat — klick zuerst in den Text. *Ansicht › Zoom zurücksetzen* stellt das Fenster wieder her.
