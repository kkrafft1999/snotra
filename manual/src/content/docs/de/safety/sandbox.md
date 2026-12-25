---
title: Befehle in der Sandbox ausführen
description: Lass Snotra Shell-Befehle und Python ausführen, sieh nach, ob sie isoliert laufen, und richte die Sandbox pro Arbeitsraum ein — mehr Spielraum für einen Ordner, ein Programm oder einen Host, wenn es ihn braucht.
sidebar:
  order: 5
---

Snotra kann Shell-Befehle und Python-Code ausführen: `git status`, einen Build, einen Testlauf, ein Skript, das deine Daten sortiert. Beides ist aus, bis du es einschaltest. Unter macOS und Linux läuft dann jeder Lauf in einer Sandbox, die einen Befehl in deinem Projektordner hält. [seit 1.36] Auch ein lokaler [MCP-Server](../../customising/mcp-servers/#wo-ein-lokaler-server-läuft) läuft in der Sandbox, mit eigenem Netz, eigenem Ordner und den Hosts aus seinem Dialog — eingerichtet dort, nicht auf dieser Seite.

## Was du brauchst

- **macOS:** nichts; die Sandbox ist eingebaut.
- **Linux:** die Pakete `bubblewrap`, `socat` und `ripgrep`. Das `.deb` installiert sie mit; beim AppImage oder Tarball führst du `sudo apt install bubblewrap socat ripgrep` aus.
- **Windows:** Hier gibt es noch keine Sandbox. Jeder Befehl und jeder Python-Lauf hat deine vollen Rechte — er kann überall lesen und schreiben, ins Netz gehen und Programme starten. Snotra sagt das auf jeder Karte, und die Karte zeigt dir den vollständigen Befehl, bevor er läuft.

## Befehle und Python einschalten

1. Öffne *Einstellungen › Alle Arbeitsräume › Autonomie* und klapp die Zeile *Ausführen* auf.
2. Schalte *Shell-Befehle erlauben* ein, *Python-Ausführung erlauben* oder beides.
3. [seit 1.27.1] Ein Dialog deines Betriebssystems fragt *shell_execute einschalten?* oder *run_python einschalten?* und sagt, was das Tool dann darf — unter Windows, dass es keine Sandbox gibt. Wähl *Einschalten*. *Abbrechen* lässt den Schalter aus.

Ausschalten fragt nie nach.

Befehle laufen unter macOS und Linux in deiner Login-Shell (zsh, bash …), mit dem `PATH` aus deinem Shell-Profil, und unter Windows in PowerShell oder `cmd.exe`. Python sucht Snotra selbst; willst du einen bestimmten Interpreter — eine virtuelle Umgebung mit den Paketen, die du brauchst, zum Beispiel —, stellst du ihn unter *Einstellungen › Einrichtung* ein.

## Die Sandbox einrichten

[seit 1.42] Die Sandbox richtest du an zwei Stellen ein:

- **In der [Ausstattung](../../workspace/workspace-page/)**, für einen Ordner: ob Läufe dort isoliert sind, in der Zeile *Einstellungen*, und was der Ordner für sich hat — Programme mit mehr Spielraum, Hosts und Umgebungsvariablen unter *Befehle*, Ordner außerhalb des Projekts unter *Dateien*. [seit 1.36] Programme, die eine Sandbox-Karte mit *Immer für diesen Arbeitsraum* gespeichert hat, stehen dort ebenfalls.
- **Unter *Einstellungen › Alle Arbeitsräume › Sicherheit***, für jeden Ordner: ob neue Arbeitsräume mit Sandbox starten, die Programme, Hosts, Ordner und Umgebungsvariablen für alle Arbeitsräume, was die Sandbox auf diesem Computer immer tut, und *Sandbox überall zurücksetzen*.

Der Link *Nicht isoliert* auf einer Karte und der Kasten *Die Sandbox hat … blockiert* unter einer Antwort öffnen die Ausstattung des geöffneten Ordners, bei seiner Sandbox. Ist kein Ordner offen, führen sie zu *Einstellungen › Alle Arbeitsräume › Sicherheit*.

![Einstellungen › Alle Arbeitsräume › Sicherheit, die Grundausstattung: unter Neue Arbeitsräume der Schalter „Sandbox in neuen Arbeitsräumen an“, darunter „Programme mit mehr Spielraum“ mit curl und „Überall offene Hosts“ mit gitlab.example.com:22.](screenshots/tool-security.webp)

In der Ausstattung steht, was überall gilt, neben dem, was der Ordner für sich hat, markiert mit *Wie überall*; sein Pfeil führt zu *Einstellungen › Alle Arbeitsräume › Sicherheit*, wo es geändert wird. Solange die Sandbox eines Arbeitsraums aus ist, ruhen seine eigenen Freigaben. Um die Arbeitsräume nebeneinander zu vergleichen, öffne *Einstellungen › Alle Arbeitsräume › Übersicht* — siehe [Einstellungen](../../customising/settings/#alle-arbeitsräume-auf-einen-blick).

## Was die Sandbox erlaubt

Ein Befehl oder Python-Lauf in der Sandbox

- schreibt nur im Projektordner und in einem temporären Ordner,
- kann deine Schlüssel, Cloud-Zugangsdaten, Shell-Verläufe und Browserdaten nicht lesen,
- erreicht das Netz nur für die Domains, die der Aufruf nennt. Du gibst sie auf der Karte frei; in *Auto* wird nicht gefragt. `pip install` und `npm install` bekommen ihre Paketquelle automatisch. [seit 1.18] Eine Verbindung zu jedem anderen Host wartet, bis du sie erlaubst oder ablehnst.

Was sie nicht tut: Sie hält einen Lauf nicht davon ab, deine anderen Dateien zu *lesen*, und was er gelesen hat, kann eine Domain erreichen, die du erlaubt hast. Außerdem sperrt Snotra rekursives erzwungenes Löschen wie `rm -rf`, Datenträger-Operationen und das Umschreiben der Git-Historie — eine zusätzliche Absicherung, kein vollständiger Schutz, weil ein Skript dazwischen jede Musterliste umgeht.

## Sehen, ob ein Lauf isoliert ist

**Auf der Karte.** Eine Karte für einen Befehl trägt das Abzeichen *Isoliert* oder, in Bernstein, *Nicht isoliert* mit dem Grund und einem Link zur Sandbox-Einstellung. [seit 1.42] Der Link öffnet die Ausstattung, bei der Sandbox. Die Karte nennt außerdem Shell, Arbeitsordner und Netzwerkzugriff.

![Eine Freigabekarte mit dem Titel „Ausführung bestätigen“ und dem Abzeichen „Isoliert“: Snotra möchte einen Befehl in zsh ausführen. Darunter Shell, Arbeitsordner, Netzwerk „Kein Zugriff“, Grund und Modus, der Hinweis, dass der Lauf nur im Projektordner und einem temporären Ordner schreibt, der Befehl node src/kalender.js und die Knöpfe „Einmal erlauben“, „Diesen Befehl immer erlauben“ und „Ablehnen“.](screenshots/shell-approval.webp)

**In der Ausstattung.** [seit 1.43] Öffne die [Ausstattung](../../workspace/workspace-page/#die-ausstattung-in-der-seitenleiste-nutzen) in der Seitenleiste und klick auf *Einstellungen*. Die Zeile *Sandbox* hat ein Schild: ein schlichtes blaues, solange die Sandbox an ist, ein durchgestrichenes in Bernstein mit *aus, nicht isoliert*, solange sie aus ist. Mit ⋯ schaltest du sie für diesen Ordner aus oder ein. Solange sie aus ist, steht *Sandbox hier aus* auch neben *Einstellungen*.

![Die Ausstattung in der Seitenleiste mit dem geöffneten Fach Einstellungen: die Zeilen Standardmodus, Standardmodell und Sandbox, die ein blaues Schild und die Worte „an, isoliert“ trägt.](screenshots/sandbox-setting.webp)

## Wenn die Sandbox etwas blockiert

[seit 1.18] Manchmal braucht ein Befehl mehr, als die Sandbox erlaubt: Ein Build-Tool schreibt seinen Cache unter `~/Library/Caches`, ein Werkzeug liest seine Anmeldung aus `~/.config/gcloud`, `pip` will einen Host, den der Aufruf nicht genannt hat. Die Sandbox verweigert es, und Snotra zeigt dir, was verweigert wurde, statt das Modell raten zu lassen.

**Was du siehst.** Direkt unter den Tool-Schritten der Antwort steht ein Kasten mit dem, was blockiert wurde — Schreiben, Lesen an einem geschützten Ort oder eine Verbindung —, mit Pfad oder Host und dem Grund. Darunter liegt eingeklappt die Rohmeldung der Sandbox. Der Kasten bleibt beim Chat, auch wenn du ihn später wieder öffnest. [seit 1.42] Sein Link *Sandbox-Einstellungen dieses Arbeitsraums* öffnet die Ausstattung, bei der Sandbox.

**Schreiben oder Lesen erlauben.** Bei Schreiben außerhalb des Projektordners oder Lesen an einem geschützten Ort erscheint direkt nach einem Lauf, der gescheitert ist oder abgebrochen wurde, eine Karte — in jedem Modus, auch in *Auto*:

1. Sieh nach, was blockiert wurde, wie der Lauf ausging und was der Befehl gemeldet hat.
2. Wähle unter *Schreiben erlauben in* genau das Blockierte oder den Ordner eine Ebene höher — den Cache des Programms statt des Unterordners einer Version. [seit 1.37] Ein blockierter Lesezugriff wird genauso angeboten: die Datei selbst oder der Ordner, in dem sie liegt. Für etwas, das dauerhaft bleiben soll, ist meist der Ordner die bessere Wahl, denn die Datei trägt oft jedes Mal einen neuen Namen — eine Schlüsselbund-Datei tut das.
3. Wähle unter *Wie lange* *Nur dieser Lauf* oder *Für diese Sitzung* — oder [seit 1.36] *Immer für diesen Arbeitsraum*, wo die Karte es anbietet, siehe *Den Spielraum für ein Programm behalten* weiter unten.
4. Klick auf *Freigeben und wiederholen* oder auf *Ablehnen*. *Esc* lehnt ebenfalls ab.

**Was passiert.** Freigegeben läuft der Befehl ein zweites Mal von vorn, mit genau diesem Pfad offen; für alles andere bleibt die Sandbox an. Was der Befehl beim ersten Mal schon erledigt hat, passiert erneut. Der Kasten sagt danach, wie der zweite Lauf ausging. Für *diese Sitzung* freigegeben bekommen spätere Befehle und Python-Läufe im selben Chat den Pfad ohne Rückfrage; die Freigabe steht bei den Sitzungsfreigaben unter *Einstellungen › Alle Arbeitsräume › Autonomie*, wo du sie widerrufen kannst, und sie endet mit dem Chat, einem Moduswechsel oder einem Neustart. Abgelehnt oder unbeantwortet läuft der Befehl nicht noch einmal, und das Modell hat die Ansage, dir zu sagen, was blockiert war, statt auszuweichen.

**Den Spielraum für ein Programm behalten.** [seit 1.36] Wurde ein Schreibzugriff blockiert und führt der Befehl ein Programm für sich allein aus — ein Build-Werkzeug, einen Formatierer, ein Hilfsskript wie `./build.sh` oder `python3 lauf.py` —, bietet die Karte auch *Immer für diesen Arbeitsraum* an. Gewählt, sagt ein Hinweis darunter, was gespeichert wird: eine [Programm-Freigabe](#einem-programm-mehr-spielraum-geben) für dieses Programm in diesem Arbeitsraum, mit dem Ordner, den du zum Schreiben gewählt hast, und jedem Host, nach dem dieselbe Karte fragt — und dass du sie in der [Ausstattung](../../workspace/workspace-page/#etwas-entfernen-oder-überall-verfügbar-machen) entfernen kannst. Das Betriebssystem fragt nach einer Bestätigung und nennt Programm und Ordner. Ab dann schreibt das Programm in diesem Ordner dort hinein und erreicht diese Hosts ohne Karte — in jedem Chat, auch nach einem Neustart —, und nichts anderes bekommt den Spielraum. Hat das Programm hier schon eine Freigabe, kommen Ordner und Hosts dazu. Ein Hilfsskript wird über seinen Inhalt gespeichert, wie eines aus den Einstellungen: Sobald es sich ändert, bekommt es nichts mehr, bis du es neu bestätigst.

**Ein Lesezugriff wird genauso behalten.** [seit 1.37] Ein blockierter Lesezugriff war bisher eine einmalige Sache: Du konntest ihn für den Lauf oder den Chat öffnen, am nächsten Tag war er wieder zu. Jetzt bietet die Karte auch für das Lesen *Immer für diesen Arbeitsraum* an, und der Ordner geht in dieselbe Programm-Freigabe — als Ordner, den dieses Programm lesen darf, nicht als einer, den jeder Lauf lesen darf. Das ist der Unterschied, der es vertretbar macht: Ein Schlüsselbund oder die eigene Konfiguration eines Programms, für den ganzen Arbeitsraum geöffnet, stünde jedem Befehl offen; nur für `git` geöffnet, steht er das nicht. Den Pfad musst du nirgends hinkopieren: Er geht direkt von der Karte in die Freigabe, und der Systemdialog nennt ihn als Lesezugriff, bevor etwas gespeichert wird.

Nicht angeboten wird die Wahl für einen Befehl mit Verkettung oder Pipes, für ein Programm, das nur andere startet (`env`, `xargs`, `sudo`, einen Interpreter ohne Skript), für Python-Läufe, nicht in *Immer fragen* und nur, wo Snotra sie verschlüsselt speichern kann. Brichst du den Systemdialog ab, bleibt die Karte offen. Der Kasten unter den Tool-Schritten sagt, wohin die Freigabe gegangen ist.

**Nach einem erfolgreichen Lauf.** [seit 1.35] Ein Befehl, der mit Exit-Code 0 endet, hat seine Arbeit getan, also fragt keine Karte, ob er noch einmal laufen soll — auch wenn die Sandbox unterwegs etwas verweigert hat, etwa wenn `git` den Anmelde-Schlüsselbund liest, den es gar nicht braucht. Der Kasten listet trotzdem, was verweigert wurde, und das Modell erfährt es auch.

**Eine Verbindung erlauben.** [seit 1.18] Verbindet sich ein Befehl mit einem Host außerhalb der Netzwerk-Domains seines Aufrufs, wartet die Verbindung, und eine Karte *Sandbox · Verbindung wartet* erscheint, während der Befehl noch läuft — in jedem Modus, auch in *Auto*:

1. Sieh nach, um welchen Host es geht, wie lange die Verbindung schon wartet, welche Hosts schon frei sind und was der Befehl bisher gemeldet hat.
2. Wähle unter *Verbindungen erlauben zu* genau diesen Host oder alle Hosts seiner Domain — `*.pytorch.org` statt `download.pytorch.org:443`. Eine Domain, die sich viele fremde Seiten teilen, etwa `amazonaws.com` oder `github.io`, wird nur Host für Host angeboten.
3. Wähle unter *Wie lange* *Nur dieser Lauf*, *Für diese Sitzung* oder — für einen Host, den dieser Ordner immer wieder braucht — *Für diesen Arbeitsraum*.
4. Klick auf *Verbindung erlauben* oder auf *Ablehnen*. *Esc* lehnt ebenfalls ab.

**Was dann passiert.** Erlaubt geht die Verbindung durch, und der Befehl läuft einfach weiter; nichts läuft zweimal. Für *diese Sitzung* erlaubt erreichen spätere Befehle im selben Chat den Host ohne Rückfrage; die Freigabe steht wie ein Pfad bei den Sitzungsfreigaben. Abgelehnt bleibt die Verbindung zu, und der Befehl scheitert von selbst; nach weiteren Hosts wird für ihn nicht mehr gefragt, und das Modell hat die Ansage, nicht auszuweichen. Gibt der Befehl auf, bevor du entscheidest — `pip` zum Beispiel nach 15 Sekunden —, sagt die Karte *Nicht mehr gewartet*, und eine zweite Karte nach dem Lauf bietet den Host mit *Freigeben und wiederholen* an.

**Einen Host für den Ordner offen halten.** [seit 1.22] *Für diesen Arbeitsraum* ist die Antwort für einen Server, mit dem du jeden Tag arbeitest. Das Betriebssystem lässt dich das vorher bestätigen und nennt dabei Host und Ordner. Ab dann erreicht jeder Befehl und jeder Python-Lauf in diesem Ordner den Host — in jedem Chat und jedem Modus, auch nach einem Neustart —, und keine Karte fragt mehr nach ihm; für alles andere bleibt die Sandbox an. [seit 1.42] Der Host steht in der Ausstattung unter *Befehle*, wo ihn *Entfernen* in seinem ⋯-Menü wieder schließt — siehe [Einen Host offen halten](#einen-host-offen-halten). Angeboten wird die Wahl nur für Verbindungen, nicht in *Immer fragen* und nur dort, wo Snotra sie verschlüsselt speichern kann. Brichst du den Systemdialog ab, bleibt die Karte offen.

**Wenn du geantwortet hast.** [seit 1.21] Ist der Befehl durch, weicht die Karte dem Kasten unter den Tool-Schritten. Hast du alles beantwortet, was er gefragt hat, klappt der Kasten zu einer einzigen Zeile zusammen — zum Beispiel *Die Sandbox hat 1 Zugriff blockiert · abgelehnt · Befehl „cat ~/.aws/config“ ausgeführt* —, und ein Klick öffnet ihn: was blockiert wurde und warum, wie du entschieden hast und was das geöffnet hat, wie der zweite Lauf ausging und die Rohmeldung der Sandbox. Ein Kasten mit etwas, das niemand beantwortet hat, oder mit einer Sperre im zweiten Lauf bleibt offen. Eine Karte, auf die der Befehl nicht mehr gewartet hat (*Nicht mehr gewartet*), bleibt, wie sie ist. Die Ausgabe des ersten Laufs, die die Karte gezeigt hat, wird nicht aufbewahrt.

**Was sich nicht freigeben lässt.** Eine Verbindung, die ein Programm direkt statt über den Proxy der Sandbox aufbaut — `psql` oder `ssh` und `scp`, wenn du sie direkt aufrufst —, lässt sich nur anzeigen: Die Sandbox kann dafür keinen einzelnen Host öffnen. Snotras eigener Speicher, dein Home-Ordner als Ganzes und die Dateien, die die Sandbox immer verschlossen hält, etwa `.bashrc` oder `.git/hooks`, werden nie angeboten.

## Git über SSH nutzen

[seit 1.21.1] `git fetch`, `git pull`, `git push` und `git ls-remote` erreichen auch aus der Sandbox ein SSH-Remote wie `git@gitlab.example.com:team/app.git` — unter macOS und [seit 1.27.1] unter Linux. Snotra schickt die SSH-Verbindung von Git über den Proxy der Sandbox. Damit gelten für sie dieselben Regeln wie für jede andere Verbindung, und die Sandbox bleibt an.

### Was du brauchst

- **Den Host in `~/.ssh/known_hosts`.** In der Sandbox kann SSH nicht fragen, ob es einem neuen Host trauen soll. Verbinde dich einmal aus einem Terminal mit ihm — `ssh -T git@gitlab.example.com` — und bestätige seinen Schlüssel.
- **Deinen Schlüssel im ssh-agent.** Die Sandbox hält deine privaten Schlüsseldateien verschlossen; SSH meldet sich stattdessen über den Agent an.
  - Unter macOS lädst du den Schlüssel einmal mit `ssh-add --apple-use-keychain ~/.ssh/<schlüssel>`, oder du trägst `AddKeysToAgent yes` und `UseKeychain yes` in `~/.ssh/config` ein, dann lädt SSH ihn, sobald du ihn das nächste Mal im Terminal benutzt.
  - Unter Linux nimmt Snotra den Agent der Sitzung, aus der es gestartet wurde — den, auf den `SSH_AUTH_SOCK` zeigt und den die meisten Desktops von selbst starten. Lade den Schlüssel mit `ssh-add ~/.ssh/<schlüssel>`, oder trag `AddKeysToAgent yes` in `~/.ssh/config` ein.

Zum Prüfen genügen zwei Befehle: `ssh-keygen -F gitlab.example.com` gibt den Schlüssel des Hosts aus, wenn er in `known_hosts` steht. `ssh-add -l` listet die Schlüssel, die der Agent hält; meldet er *The agent has no identities*, lade den Schlüssel zuerst.

### Schritte

1. Bitte wie gewohnt um den Git-Befehl und gib ihn auf der Karte frei.
2. Steht der Host nicht unter den Netzwerk-Domains des Aufrufs, fragt die Karte *Sandbox · Verbindung wartet* nach ihm, etwa nach `gitlab.example.com:22`. Erlaube ihn für *Nur dieser Lauf* oder *Für diese Sitzung* — siehe [Eine Verbindung erlauben](#wenn-die-sandbox-etwas-blockiert).
3. Für ein Remote, das du jeden Tag nutzt, wähl auf dieser Karte *Für diesen Arbeitsraum*: Ab dann erreicht Git den Host aus diesem Ordner ohne Rückfrage. Brauchst du ihn aus jedem Ordner, gib `git` stattdessen eine [Freigabe pro Programm](#einem-programm-mehr-spielraum-geben) mit dem Host unter *Netzwerk*.

### Was passiert

Git erreicht den Host über den Proxy. SSH darf in `~/.ssh` die `known_hosts`, die `config` und die öffentlichen Schlüssel (`*.pub`) lesen und mit dem ssh-agent sprechen; die privaten Schlüssel bleiben zu, und die Versuche von SSH, sie zu lesen, erscheinen nicht als blockiert. Ein Befehl in der Sandbox kann sich über den Agent bei den Hosts anmelden, die der Lauf erreichen darf, einen Schlüssel lesen oder kopieren kann er aber nicht. `git push` schreibt ins Remote und ist ein Befehl, den du freigibst wie jeden anderen.

Unter Linux sperrt die Sandbox jede lokale Socket-Verbindung, auch die zum Agent. SSH läuft dort deshalb nicht im Lauf selbst: Git übergibt seine Verbindung an einen Helfer, den Snotra neben dem Lauf startet, weiterhin in der Sandbox. Der Helfer nimmt nur die Befehle von Git an, für jeweils einen Host, und startet SSH mit dem Agent. Deine Schlüsseldateien sind für ihn genauso verschlossen wie für den Lauf.

Nur die SSH-Verbindung von Git nimmt diesen Weg. `ssh` oder `scp`, direkt aufgerufen, verbinden sich weiter direkt, und dafür kann die Sandbox keinen einzelnen Host öffnen; unter Linux erreichen sie auch den Agent nicht.

[seit 1.40] Manche Netze — ein Firmen-VPN, das WLAN im Hotel — sperren SSH auf seinem üblichen Port 22. Für GitHub und GitLab.com weicht Snotra dann von selbst auf deren SSH-Zugang über Port 443 aus (`ssh.github.com`, `altssh.gitlab.com`), den solche Netze offen lassen. Git meldet das einmal mit *… is unreachable from this network, using ssh.github.com:443*, und der Rest des Laufs geht gleich dorthin. Einzurichten ist nichts: Die Host-Schlüssel sind dieselben, und wer `github.com` freigibt, gibt auch dessen Zugang über Port 443 frei.

## Die Sandbox für einen Ordner abschalten

Wenn die Sandbox in einem Projekt etwas Berechtigtes verhindert — in ein Nachbar-Repository schreiben, ein Werkzeug, das ins Netz muss, ein älteres `pip` in einer virtuellen Umgebung:

1. [seit 1.42] Öffne die [Ausstattung](../../workspace/workspace-page/#modus-und-sandbox-hier-festlegen) des Ordners und klick an ihrem Ende auf *Einstellungen*.
2. Klick in der Zeile *Sandbox* auf ⋯ und wähle *Hier ausschalten …*.
3. Das Betriebssystem fragt: *In diesem Arbeitsraum ohne Sandbox ausführen?* und nennt den Ordner. Bestätige mit *Ohne Sandbox ausführen*.

Das gilt nur für diesen einen Ordner, nie für alle, und es liegt bei deinen Berechtigungen, nicht im Ordner. Ab dann sagt jede Karte in diesem Ordner *Nicht isoliert*, auch das Modell erfährt es, und in *Auto* zeigt die Modus-Pille *Auto · nicht isoliert*. Die Zeile *Sandbox* sagt *aus, nicht isoliert*, und ihr Schild ist durchgestrichen, in Bernstein. Wieder einschalten — *Hier einschalten* im selben Menü — fragt nichts.

## Neue Ordner ohne Sandbox starten

[seit 1.26] Neue Arbeitsräume starten mit Sandbox. Willst du lieber für jeden Ordner selbst entscheiden:

1. Öffne *Einstellungen › Alle Arbeitsräume › Sicherheit*.
2. Schalte unter *Neue Arbeitsräume* *Sandbox in neuen Arbeitsräumen an* aus.
3. Das Betriebssystem fragt: *Neue Arbeitsräume ohne Sandbox starten?* Bestätige mit *Ohne Sandbox starten*.

Jeder Ordner, den du ab dann zum ersten Mal öffnest, läuft ohne Sandbox, und die Zeile *Sandbox* in seiner Ausstattung sagt es. Ordner, die Snotra schon kennt, behalten ihre Einstellung — die, die du vorher geöffnet hast, und die mit einer Sandbox-Einstellung. Wieder eingeschaltet, gilt der Standard wieder für neue Ordner; Ordner, die in der Zwischenzeit ohne Sandbox gestartet sind, bleiben so, bis du sie in ihrer Ausstattung einschaltest.

## Einem Programm mehr Spielraum geben

Oft ist es ein einzelnes Programm, das mehr braucht — ein Werkzeug, dessen Anmeldung erneuert werden muss, ein Programm, das etwas lesen muss, was die Sandbox zuhält, oder `gh` und `terraform` unter macOS, die in der Sandbox nicht ins Netz kommen. Gib diesem Programm eine Freigabe, statt die Sandbox abzuschalten. [seit 1.36] Für einen Ordner, in den es schreibt, und [seit 1.37] für einen, den es liest, erledigt das *Immer für diesen Arbeitsraum* auf der Sandbox-Karte, siehe [Wenn die Sandbox etwas blockiert](#wenn-die-sandbox-etwas-blockiert). Von Hand:

1. [seit 1.42] Für einen Arbeitsraum klick in seiner [Ausstattung](../../workspace/workspace-page/#etwas-zu-diesem-arbeitsraum-hinzufügen) unter *Befehle* neben *Programme mit mehr Spielraum* auf *Programm hinzufügen …*. Für alle Arbeitsräume klick unter *Einstellungen › Alle Arbeitsräume › Sicherheit* bei *Programme mit mehr Spielraum* auf *Programm hinzufügen*.
2. Gib unter *Programm* seinen Namen ein, so wie du ihn im Terminal tippst, oder seinen vollständigen Pfad. Snotra zeigt, welche Datei es gefunden hat.
3. [seit 1.26] Unter *Gilt für* ist *Dieser Arbeitsraum* gewählt, wenn du aus der Ausstattung kommst — die übliche Wahl —, und *Alle Räume*, für ein Werkzeug, dem du in jedem Ordner traust, wenn du aus den Einstellungen kommst. Du kannst es ändern; ohne geöffneten Ordner geht nur *Alle Räume*.
4. [seit 1.38] Unter *Was es zusätzlich darf* steht je eine Zeile pro Recht: *Netzwerk*, *Schreiben*, *Lesen*, *Zertifikate*, *Variablen* und *Zugangsdaten*. Während du ein Programm anlegst, steht jede Zeile offen; später klappst du die Zeile mit einem Klick auf, die du ändern willst.
5. Trag unter *Netzwerk* die Domains ein, die es erreichen darf, eine pro Zeile, und unter *Schreiben* jeden Ordner, in dem es seine Daten hält. [seit 1.37] Unter *Lesen* trägst du ein, was es außerhalb des Projekts lesen muss — mit *Ordner hinzufügen…* oder, für eine einzelne Datei wie ein Zertifikatsbündel, *Datei hinzufügen…*.
6. Klapp unter macOS *Zertifikate* auf und hak *Zertifikate über macOS prüfen* an, für Programme in Go wie `gh` und `terraform` und für `git` und `curl`, wenn sie einen Server erreichen, dessen Zertifikat dein Mac nur über den Schlüsselbund vertraut. Das schwächt die Isolation etwas ab; die Zeile sagt von da an *Über macOS*, und der Dialog sagt, was das bedeutet.
7. [seit 1.38] Muss das Programm auf einen Pfad gelenkt werden — seinen temporären Ordner, einen Cache, seine Konfiguration —, trag ihn unter *Variablen* ein, siehe [Ein Programm auf einen Pfad lenken](#ein-programm-auf-einen-pfad-lenken).
8. [seit 1.28] Meldet sich das Programm mit einem Token an, trag ihn unter *Zugangsdaten* ein — siehe [Einem Programm einen Token geben](#einem-programm-einen-token-geben).
9. Klick auf *Speichern* und bestätige im Systemdialog, der den Ordner nennt oder *in jedem Arbeitsraum* sagt.

[seit 1.38] Öffnest du eine Freigabe wieder, steht sie als Übersicht da: Jede Zeile sagt, was gesetzt ist — der erste Eintrag ausgeschrieben, der Rest als Zähler —, sodass du siehst, was ein Programm hat, ohne eine einzige Zeile aufzuklappen.

Lese-Ordner sind die eine Stelle, an der sich ein Ort öffnen lässt, den die Sandbox sonst zuhält: ein Schlüsselbund, die eigene Konfiguration eines Werkzeugs unter `~/.config`, ein Zertifikatsspeicher. Schreiben bleibt dort verwehrt, und Lesen für jeden anderen Lauf auch — geöffnet ist er für dieses eine Programm. Dein persönlicher Ordner und Snotras eigene Ablage, in der die Schlüssel deiner Anbieter liegen, bleiben in beiden Fällen zu.

Die Freigabe gilt nur, wenn ein Befehl das Programm für sich allein ausführt — ohne Verkettung oder Pipes — und nur für genau die Datei, die du gewählt hast, nicht für eine gleichnamige Datei in einem Projekt. Am Ende der Zeile darf der Befehl die Ausgabe des Programms in eine Datei umleiten, etwa `> ergebnis.json` oder `2> fehler.txt`, solange die Datei im geöffneten Ordner liegt oder `/dev/null` ist. So bleibt eine große Ausgabe aus dem Gespräch heraus. Eine Freigabe, die Zugangsdaten mitgibt, gilt bei einer Umleitung in eine Datei nicht: Im Gespräch maskiert Snotra die Zugangsdaten, eine Datei würde sie unmaskiert festhalten. Die Karte nennt die Freigabe oder sagt, warum sie nicht greift. Hat ein Programm eine Freigabe für alle Arbeitsräume und eine für diesen Arbeitsraum, addieren sie sich dort: jede Domain, jeder Schreib-Ordner, jeder Lese-Ordner, alle Zugangsdaten und alle Umgebungsvariablen von beiden — setzen beide dieselbe Variable, die dieses Arbeitsraums.

Programmfreigaben von vor 1.26 gelten in allen Arbeitsräumen, wie bisher; eine davon verschiebst du mit *Bearbeiten* unter *Einstellungen › Alle Arbeitsräume › Sicherheit* und *Gilt für* in einen einzelnen Arbeitsraum.

## Einem Hilfsskript mehr Spielraum geben

[seit 1.35] Ein Skill bringt oft ein kleines Skript mit — ein `lauf.py`, das mehrere Kommandozeilen-Werkzeuge auf einmal startet, ihre Ausgabe in Dateien schreibt und misst, wie lange jedes gebraucht hat. Eine Programmfreigabe reicht nicht bis zu den Werkzeugen, die ein Skript startet: Die Sandbox kann die Prozesse eines Laufs nicht auseinanderhalten. Gib stattdessen dem Skript selbst eine Freigabe; alles, was es startet, bekommt dann denselben Spielraum.

### Was du brauchst

- Das Skript als Datei, mit einer ersten Zeile wie `#!/usr/bin/env python3` oder einer Dateiendung, die Snotra kennt: `.py`, `.sh`, `.js`, `.rb`, `.pl`. Seinen Interpreter — `python3`, `node` — muss deine Shell finden.
- Die Rechte aller Werkzeuge, die das Skript startet, zusammengezählt: ihre Domains, die Ordner mit ihren Anmeldungen, *Zertifikate über macOS prüfen*, wenn eines davon in Go geschrieben ist, und ihre Tokens.

### Schritte

1. [seit 1.42] Klick in der Ausstattung auf *Programm hinzufügen …* oder unter *Einstellungen › Alle Arbeitsräume › Sicherheit* auf *Programm hinzufügen* — siehe [Einem Programm mehr Spielraum geben](#einem-programm-mehr-spielraum-geben).
2. Gib unter *Programm* den vollständigen Pfad des Skripts ein. Snotra zeigt *Hilfsskript, ausgeführt mit python3* und was die Freigabe bedeutet. Ein Skript, das auch für sich allein als Programm laufen kann — etwa ein installiertes Werkzeug in Python —, bleibt ein Programm, solange du *Als Hilfsskript freigeben* nicht einschaltest.
3. Trag Domains, Ordner, Zertifikatsprüfung und Zugangsdaten ein wie bei einem Programm — siehe [Einem Programm mehr Spielraum geben](#einem-programm-mehr-spielraum-geben).
4. Klick auf *Speichern* und bestätige im Systemdialog. Er nennt das Skript, seinen Interpreter und den Anfang seines Fingerabdrucks.

### Was passiert

- **Starte das Skript mit seinem Interpreter oder für sich allein.** Die Freigabe gilt für `python3 lauf.py --day today` und für `./lauf.py`, aus jedem Ordner, mit denselben Regeln wie bei einem Programm: keine Verkettung, keine Pipes, Ausgabe nur in eine Datei des geöffneten Ordners. Snotra führt das Skript mit dem Interpreter aus, den du bestätigt hast, über seinen vollständigen Pfad.
- **Alles, was das Skript startet, teilt die Freigabe.** Alle seine Werkzeuge erreichen die freigegebenen Domains, schreiben in die freigegebenen Ordner, lesen die freigegebenen und können die Tokens lesen.
- **Sein Inhalt ist der, den du bestätigt hast.** Snotra merkt sich einen Fingerabdruck der Datei und prüft ihn direkt vor jedem Lauf. Ändert sich das Skript, bekommen Läufe nichts mehr, und die Karte sagt *Das Skript hat sich geändert, seit du es bestätigt hast*. Öffne die Freigabe mit *Bearbeiten*: Der Dialog sagt, dass es sich geändert hat, und *Speichern* bestätigt den neuen Inhalt.
- **Kein Befehl kann es umschreiben.** Solange die Freigabe besteht, darf kein Lauf in den Ordner des Skripts schreiben — weder in das Skript noch in ein Modul daneben. Liegt das Skript direkt im geöffneten Ordner, ist nur das Skript geschützt, nicht der ganze Ordner.
- Die Liste in den Einstellungen zeigt das Skript mit *Hilfsskript — ausgeführt mit python3 · Fingerabdruck …*.

### Wenn es nicht klappt

- **Die Karte sagt, das Skript hat sich geändert.** Du oder das Modell habt es bearbeitet, oder ein Skill-Update hat es ersetzt. Sieh nach, was sich geändert hat, und speichere die Freigabe dann erneut.
- **Die Karte sagt, der Befehl startet es mit einem anderen Programm.** Der Befehl hat `python` statt `python3` benutzt oder ein anderes `python3` als das bestätigte. Starte es als `<Interpreter> <Skript>`.
- **Der Dialog sagt, deine Shell findet den Interpreter nicht.** Die erste Zeile des Skripts nennt ein Programm, das nicht in deinem `PATH` liegt. Installiere es oder ändere die erste Zeile.
- **Das Skript kann seine Ausgabe nicht neben sich schreiben.** Sein Ordner ist für jeden Lauf geschlossen, solange die Freigabe besteht. Lass es stattdessen in einen Ordner des Projekts schreiben.

## Einem Programm einen Token geben

[seit 1.28] Kommandozeilen-Werkzeuge für eine Code-Plattform — `gh` für GitHub, `glab` für GitLab — können sich in der Sandbox nicht anmelden: Sie hält ihre Anmeldung verschlossen, die Ordner unter `~/.config` ebenso wie den Schlüsselbund, und dabei bleibt es. Gib dem Programm stattdessen über seine Freigabe einen eigenen Token. Snotra hält ihn verschlüsselt und gibt ihn nur an Läufe dieses Programms.

### Was du brauchst

- Eine [Freigabe für das Programm](#einem-programm-mehr-spielraum-geben) mit der Domain, mit der es spricht: `api.github.com` für `gh`, deinen GitLab-Host für `glab`. Unter macOS brauchen beide außerdem *Zertifikate über macOS prüfen*.
- Einen Token eigens für diesen Zweck, mit nicht mehr Rechten, als die Arbeit braucht: bei GitHub einen *Fine-grained Personal Access Token*, beschränkt auf die Repositorys und Berechtigungen, die das Modell nutzen soll, bei GitLab einen Projekt-Token oder einen persönlichen mit den engsten Scopes. Nicht den Token, den du jeden Tag nutzt.
- Den verschlüsselten Speicher des Systems. Ohne ihn speichert Snotra keinen Token.

### Schritte

1. [seit 1.42] Öffne die Freigabe des Programms: *Bearbeiten …* in seinem ⋯-Menü in der Ausstattung, oder *Bearbeiten* unter *Einstellungen › Alle Arbeitsräume › Sicherheit* bei einer, die überall gilt. Oder leg eine an — siehe [Einem Programm mehr Spielraum geben](#einem-programm-mehr-spielraum-geben).
2. Klick unter *Zugangsdaten* auf *Zugangsdaten hinzufügen*. Die Variable, die das Programm liest, ist schon eingetragen — `GH_TOKEN` für `gh`, `GITLAB_TOKEN` für `glab`. Ändere sie, wenn dein Programm eine andere liest.
3. Füg den Token unter *Token* ein.
4. Klick auf *Speichern* und bestätige im Systemdialog, der die Variable nennt.

![Der Abschnitt Zugangsdaten im Programmdialog für gh: die Variable GH_TOKEN, der Token als Punkte mit „Ersetzen“ daneben und „Verschlüsselt gespeichert, wird nicht mehr angezeigt“ darunter, der Knopf „Zugangsdaten hinzufügen“ und der Hinweis, dass der Lauf den Token lesen kann, mit dem Rat zu einem eigenen Token mit so wenig Rechten wie möglich.](screenshots/allowance-credentials.webp)

### Was passiert

- **Verschlüsselt gespeichert.** Der Token kommt in Snotras verschlüsselten Speicher, wie die API-Schlüssel deiner Anbieter, nie im Klartext in eine Einstellungsdatei. Einmal gespeichert, zeigt der Dialog ihn nicht mehr: Du siehst Punkte, *Ersetzen* für einen neuen und den Knopf zum Entfernen. Die Variable kannst du umbenennen, ohne den Token neu einzugeben.
- **Nur für Läufe dieses Programms.** Ein Lauf bekommt die Variable, wenn die Freigabe für ihn greift: das Programm für sich allein, isoliert in der Sandbox, in dem Arbeitsraum, zu dem die Freigabe gehört — oder in jedem Arbeitsraum, bei einer Freigabe für alle Arbeitsräume. Jeder andere Befehl und ein Lauf des Programms mit Verkettung oder Pipe kommen ohne sie aus. Die Freigabekarte sagt, wenn ein Lauf ihn bekommt: *Es bekommt GH_TOKEN aus der Freigabe.*
- **Die Sandbox bleibt, wie sie ist.** Die Ordner mit Anmeldungen bleiben zu, und der Token erreicht nur die Domains der Freigabe. `gh` und `glab` brechen ab, wenn sie ihren gewohnten Einstellungsordner nicht lesen können; für einen Lauf mit Token bekommen sie deshalb einen leeren eigenen.
- **In der Ausgabe maskiert.** Wo der Token in dem auftaucht, was der Lauf ausgibt — unverändert oder in Base64, Hex oder URL-Kodierung —, sehen Chat, Tool-Protokoll und Modell an seiner Stelle `••••••••`. Jedes andere Tool-Ergebnis, das ihn enthält, wird zurückgehalten, wie eines mit einem deiner API-Schlüssel.
- **Entfernen.** Der Knopf zum Entfernen neben der Variable oder das Entfernen der ganzen Freigabe löscht den gespeicherten Token.

Das Programm selbst sieht den Token trotzdem, und ebenso alles, was es startet. Deshalb sollte es einer sein, den du hergeben kannst: eng, eigens für diesen Zweck und leicht zu widerrufen.

### Wenn es nicht klappt

- **`gh` sagt, du seist nicht angemeldet.** Der Befehl hat mehr getan, als `gh` auszuführen — eine Pipe, `&&`, eine Variable davor —, also griff die Freigabe nicht, und die Karte sagt es. Oder der Befehl lief in einem Arbeitsraum, zu dem die Freigabe nicht gehört.
- **Die Antwort sagt, der gespeicherte Token sei nicht lesbar.** Der verschlüsselte Speicher dieses Rechners öffnet ihn nicht mehr, etwa nachdem du deine Einstellungen auf einen anderen Rechner gebracht hast. Gib den Token mit *Ersetzen* neu ein.
- **`gh` erreicht GitHub, aber GitHub lehnt ab.** Dem Token fehlt die Berechtigung für dieses Repository oder diese Aktion. Erweitere den Token bei GitHub, nicht die Freigabe.
- **Der Dialog lehnt die Variable ab.** Namen wie `PATH`, `HOME` oder die Proxy-Einstellungen setzen die Shell oder die Sandbox; sie können keinen Token tragen. Nimm den Namen, den das Programm dokumentiert.

## Ein Programm auf einen Pfad lenken

[seit 1.38] Manche Programme brauchen in der Sandbox eine Umgebungsvariable: ein Werkzeug, das seine temporären Dateien im Projekt haben will statt im eigenen temporären Ordner des Laufs, eine CLI, die ihre Konfiguration dort sucht, wohin `GLAB_CONFIG_DIR` zeigt, ein Build, der seinen Cache in `CARGO_HOME` hält. Vor den Befehl geschrieben — `TMPDIR=.agents/tmp glab mr list` — macht die Variable die Zeile zu mehr als dem Programm, und die Freigabe greift nicht mehr. Setz sie stattdessen an der Freigabe.

### Was du brauchst

- Eine [Programmfreigabe](#einem-programm-mehr-spielraum-geben) für das Programm.
- Zeigt die Variable aus dem Projektordner hinaus: diesen Ordner unter *Ordner, in die es zusätzlich schreiben darf* in derselben Freigabe, sonst verweigert die Sandbox dem Programm das Schreiben dort.

### Schritte

1. [seit 1.42] Öffne die Freigabe des Programms: *Bearbeiten …* in seinem ⋯-Menü in der Ausstattung, oder *Bearbeiten* unter *Einstellungen › Alle Arbeitsräume › Sicherheit* bei einer, die überall gilt. Oder leg eine an — siehe [Einem Programm mehr Spielraum geben](#einem-programm-mehr-spielraum-geben).
2. Klapp die Zeile *Variablen* auf und klick auf *Variable hinzufügen*.
3. Trag den Namen der Variable unter *Variable* ein und ihren Wert unter *Wert*. Ein Wert, der mit `./` beginnt, meint den Projektordner: `./.agents/tmp` ist der Ordner `.agents/tmp` in dem Arbeitsraum, in dem der Lauf gerade stattfindet — genau das braucht eine Freigabe für alle Arbeitsräume.
4. Klick auf *Speichern* und bestätige im Systemdialog, der jede Variable mit ihrem Wert nennt.

### Was passiert

- **Nur für Läufe dieses Programms.** Ein Lauf bekommt die Variablen, wenn die Freigabe für ihn gilt — dieselbe Regel wie für ihre Ordner und Zugangsdaten. Die Freigabekarte sagt, welche: *Es läuft mit TMPDIR=~/projekt/.agents/tmp.*
- **Dein Wert gewinnt.** Die Sandbox gibt jedem Lauf in `TMPDIR` einen eigenen temporären Ordner und lenkt die Caches von `pip` und `npm` dorthin. Eine Variable an der Freigabe tritt für dieses Programm an ihre Stelle. Der Dialog sagt das unter der Zeile, wenn du eine davon setzt: `TMPDIR`, `TMP`, `TEMP`, `TMPPREFIX`, `XDG_CACHE_HOME`, `PIP_CACHE_DIR`, `NPM_CONFIG_CACHE`.
- **Ordner werden angelegt.** Eine Variable, deren Name einen Ordner meint — eine der eben genannten oder ein Name, der auf `_DIR` oder `_HOME` endet —, bekommt ihren Ordner vor dem Lauf angelegt, solange er im Projektordner oder in einem der Schreib-Ordner der Freigabe liegt. Anderswo wird nichts angelegt.
- **Der Wert gilt, wie er dasteht.** `$HOME` oder `~` werden nicht aufgelöst; schreib den vollständigen Pfad, oder `./` für den Projektordner.
- **Nicht für Geheimnisse.** Der Wert wird im Klartext gespeichert und gezeigt — im Dialog, in den Einstellungen und auf der Karte. Ein Token gehört unter [*Zugangsdaten*](#einem-programm-einen-token-geben).

### Wenn es nicht klappt

- **Das Programm kann nicht in den Ordner schreiben.** Der Ordner liegt außerhalb des Projektordners und ist keiner der Schreib-Ordner der Freigabe. Trag ihn unter *Ordner, in die es zusätzlich schreiben darf* ein, oder lenk die Variable mit `./` ins Projekt.
- **Die Variable fehlt im Lauf.** Der Befehl hat mehr getan, als das Programm auszuführen — eine Pipe, `&&`, eine Variable davor —, also griff die Freigabe nicht, und die Karte sagt es. Ein `./`-Wert fällt außerdem weg, wenn kein Ordner geöffnet ist.
- **Der Dialog lehnt die Variable ab.** `PATH`, `HOME`, `SHELL`, die Proxy-Einstellungen und jeder Name, der mit `DYLD_`, `LD_`, `SNOTRA_` oder `SRT_` beginnt, entscheiden, wie ein Programm startet oder wohin es sich verbindet, und lassen sich an einer Freigabe nicht setzen.
- **Jeder Befehl braucht die Variable, nicht nur dieses Programm.** [seit 1.41] Setz sie stattdessen für den Arbeitsraum oder für alle Räume: siehe [Umgebungsvariablen für jeden Lauf setzen](../tools-and-security/#umgebungsvariablen-für-jeden-lauf-setzen).

## Einen Host offen halten

Einen Host, den jeder Lauf in einem Ordner braucht — deinen Git-Server, einen Paket-Mirror —, kannst du offen halten, damit keine Karte nach ihm fragt. Er ist dann für jeden Befehl und jedes Python-Skript offen, egal was einem Programm erlaubt ist. Braucht nur ein Programm den Host, [gib besser diesem Programm eine Freigabe](#einem-programm-mehr-spielraum-geben); sie gilt, wenn ein Befehl das Programm für sich allein ausführt, ohne Pipes oder Verkettung.

- **Für einen Arbeitsraum** [seit 1.22]: Wähle auf der Verbindungskarte *Für diesen Arbeitsraum*, siehe [Eine Verbindung erlauben](#wenn-die-sandbox-etwas-blockiert). [seit 1.42] Oder klick in der [Ausstattung](../../workspace/workspace-page/#etwas-zu-diesem-arbeitsraum-hinzufügen) unter *Befehle* neben *Hosts, die Befehle erreichen* auf *Host hinzufügen …*.
- **Für alle Arbeitsräume** [seit 1.26]: Klick unter *Einstellungen › Alle Arbeitsräume › Sicherheit* bei *Überall offene Hosts* auf *Host hinzufügen*. Das bieten nur die Einstellungen an, nie eine Karte: Einen Host für jeden Ordner zu öffnen, ist eine Entscheidung für die Einstellungen, nicht für die Mitte eines Laufs.

Gib den Host mit Port ein, etwa `api.example.com:443`, oder als `*.example.com` für jeden Host eine Ebene darunter. Eine Domain, die sich viele fremde Seiten teilen, etwa `github.io`, geht nur Host für Host. Klick auf *Offen halten* und bestätige im Systemdialog. In den Einstellungen schließt ihn der Papierkorb neben dem Host wieder, ohne Dialog; in der Ausstattung tut es *Entfernen* in seinem ⋯-Menü.

## Einen Ordner außerhalb des Projekts freigeben

[seit 1.35] Einen Ordner außerhalb des Projekts, aus dem du ständig liest — einen gemeinsamen Referenzordner, die Doku eines anderen Repositorys —, kannst du lesbar halten, damit keine Karte nach ihm fragt. Die Datei-Tools und jeder Befehl und Python-Lauf dürfen dort dann lesen, mit allem unterhalb des Ordners.

- **Für einen Arbeitsraum**: Wähle auf der Karte vor dem Lesen außerhalb des Projekts *Immer für diesen Arbeitsraum*, siehe [Eine Datei außerhalb des geöffneten Ordners](../approve-a-request/#eine-datei-außerhalb-des-geöffneten-ordners). [seit 1.42] Oder klick in der [Ausstattung](../../workspace/workspace-page/#etwas-zu-diesem-arbeitsraum-hinzufügen) unter *Dateien* neben *Außerhalb dieses Ordners* auf *Ordner hinzufügen …* und wähle *Ordner zum Lesen …*.
- **Für alle Arbeitsräume**: Klick unter *Einstellungen › Alle Arbeitsräume › Sicherheit* bei *Ordner in allen Arbeitsräumen* auf *Ordner hinzufügen …*. Das bieten nur die Einstellungen an, nie eine Karte.

Wähle den Ordner im Ordnerdialog des Systems und bestätige im Systemdialog danach. Nie angenommen: dein Home-Ordner oder alles darüber, das Wurzelverzeichnis eines Laufwerks, ein Ordner, den sich viele Programme teilen, etwa `~/Documents` oder `/tmp`, Snotras eigener Speicher und jeder Ordner, der einen Ort mit Zugangsdaten wie `~/.ssh` enthält oder darin liegt — dieselben Grenzen wie auf der Karte. In den Einstellungen nimmt ihn der Papierkorb neben dem Ordner wieder weg, ohne Dialog; in der Ausstattung tut es *Entfernen* in seinem ⋯-Menü.

### Einen Ordner schreibbar halten

[seit 1.36.4] Einen Ordner, den sich mehrere Arbeitsräume teilen und den Snotra pflegen soll — eine Kontaktdatei, die ein Skill zurückschreibt, Notizen, die ein Skill lernt —, kannst du **schreibbar** halten. Ohne das hält jedes solche Schreiben den Lauf mit einer Karte an, und ein Skill, der sich etwas merken soll, kann das nicht tun, während du weg bist.

- **Für alle Arbeitsräume**: Klick unter *Einstellungen › Alle Arbeitsräume › Sicherheit* statt auf *Ordner hinzufügen …* auf *Schreibbaren Ordner hinzufügen …*. [seit 1.42] Für einen Arbeitsraum wähle in seiner Ausstattung nach *Ordner hinzufügen …* den Eintrag *Ordner zum Schreiben …*. [seit 1.43] Oder stell den Schalter neben einem Ordner auf *Lesen & schreiben*, siehe [Ordner und Befehle in der Vorschau](../../workspace/workspace-page/#ordner-und-befehle-in-der-vorschau). Der Systemdialog danach sagt ausdrücklich, dass Dateien dort überschrieben und gelöscht werden können.
- **Auf der Karte**: Eine Karte, die außerhalb des Projekts nur schreibt, bietet ebenfalls *Immer für diesen Arbeitsraum* an und behält genau das, was du auf ihr gewählt hast — die eine Datei oder den Ordner darum.

Jede Zeile in der Liste sagt, was sie öffnet: *Lesen* oder *Lesen und schreiben*. Fügst du denselben Ordner mit dem anderen Knopf noch einmal hinzu, wechselt er hinüber; der Papierkorb nimmt ihn weg.

**Das ist die eine Stelle, an der du Snotra einen Schlüssel zu etwas außerhalb deines Projekts gibst — halte sie klein.** Ein schreibbarer Ordner muss engere Grenzen bestehen als ein lesbarer: zusätzlich zu allem oben nie die globalen Skill- und Wissens-Ordner und nie eine Datei, die kein Tool schreiben soll, etwa `.bashrc` oder `.git/hooks`. Alles Weitere ist deine Entscheidung. Gib den Ordner frei, in dem die geteilten Dateien wirklich liegen, nicht den darüber, und gib keinen Ordner frei, von dem ein anderes Programm abhängt — was dort laufen kann, kann dort auch geändert werden.

Eine einzelne **Datei**, die du schreibbar hältst, bleibt für die Datei-Tools genau das. Befehle und Python-Läufe schreiben nur in einem freigegebenen **Ordner**: Bei einer einzelnen Datei wäre der Ordner darum mehr, als du freigegeben hast.

## Aufräumen

- **Ein Arbeitsraum** [seit 1.42]: In seiner [Ausstattung](../../workspace/workspace-page/#etwas-entfernen-oder-überall-verfügbar-machen) nimmt *Entfernen* im ⋯-Menü einer Zeile eines seiner Programme, Hosts, Ordner oder Variablen weg, und *Hier einschalten* in der Zeile *Sandbox* schaltet seine Sandbox wieder ein. Beides fragt nichts, weil es nur Rechte wegnimmt. Was in allen Arbeitsräumen gilt, bleibt.
- ***Sandbox überall zurücksetzen*** unter *Einstellungen › Alle Arbeitsräume › Sicherheit* schaltet die Sandbox in jedem Arbeitsraum und für neue wieder ein und entfernt alle Programm- und Host-Freigaben und alle freigegebenen Ordner, auch die für alle Arbeitsräume. Es fragt vorher im Systemdialog.
- **Ein Ordner, den es nicht mehr gibt**, [seit 1.42] bleibt eine Spalte von *Einstellungen › Alle Arbeitsräume › Übersicht*, markiert mit *Ordner fehlt*, solange Einstellungen für ihn gespeichert sind. Klick in ihrem Spaltenkopf auf *Einstellungen entfernen*.

## Wenn es nicht klappt

- **Ein Befehl scheitert, und seine Ausgabe sagt nicht, warum.** Schau unter das Tool-Protokoll der Antwort: Der Kasten *Die Sandbox hat … blockiert* listet, was der Lauf erreichen wollte und nicht durfte — siehe [Verfolgen, was Snotra tut](../../chatting/follow-the-work/). Schreiben, Lesen an einem geschützten Ort oder eine Verbindung über den Proxy lässt sich auf einer Karte freigeben; für alles andere gibt eine Freigabe pro Programm oder, für diesen einen Ordner, das Abschalten der Sandbox ihm den Raum.
- **Es gibt einen Kasten, aber keine Karte.** [seit 1.35] Der Befehl war erfolgreich (Exit-Code 0) — manche Programme berühren einen geschützten Ort, den sie gar nicht brauchen, etwa `git` beim Lesen des Anmelde-Schlüsselbunds. Oder was blockiert wurde, lässt sich auf einer Karte nicht freigeben: eine direkte Verbindung, Snotras Speicher oder eine Datei, die die Sandbox immer verschlossen hält — oder du hast eine Verbindung desselben Befehls abgelehnt, während er lief. Braucht ein Programm das regelmäßig, gib ihm eine Programm-Freigabe oder schalte die Sandbox für den Ordner ab.
- **Der zweite Lauf wird wieder blockiert.** Der Kasten zeigt, woran der zweite Lauf gescheitert ist; oft braucht ein Programm einen zweiten Ort, etwa eine Konfigurationsdatei neben seinem Cache. Gib den beim nächsten Lauf frei.
- **Linux: Die Karte sagt, die Sandbox brauche Pakete.** Installier `bubblewrap`, `socat` und `ripgrep` und starte Snotra neu.
- **Linux: *Die Sandbox startet auf diesem System nicht*.** Ubuntu ab 24.04 schränkt unprivilegierte User-Namespaces ein, die die Sandbox braucht. Das aufzuheben, ist eine systemweite Entscheidung, und sie liegt bei dir:

  ```bash
  sudo sysctl -w kernel.apparmor_restrict_unprivileged_userns=0
  ```

  Das hält bis zum nächsten Neustart; damit es bleibt, schreib dieselbe Einstellung in eine Datei unter `/etc/sysctl.d/`. Ein AppArmor-Profil, das `bwrap` User-Namespaces erlaubt, geht ebenso. Starte Snotra danach neu.
- **Git über SSH: *Permission denied (publickey)*.** Der Schlüssel ist nicht im ssh-agent geladen, SSH hat also nichts, womit es sich anmelden kann. Lade ihn — `ssh-add --apple-use-keychain ~/.ssh/<schlüssel>` unter macOS, `ssh-add ~/.ssh/<schlüssel>` unter Linux — und führ den Befehl noch einmal aus; siehe [Git über SSH nutzen](#git-über-ssh-nutzen). Wenn `ssh-add -l` unter Linux in deinem Terminal funktioniert, Snotra aber trotzdem keinen Agent findet, starte Snotra aus einer Sitzung, in der `SSH_AUTH_SOCK` gesetzt ist.
- **Git über SSH: Das Netz sperrt SSH.** Unter macOS endet Git mit *the sandbox refused the connection to … (HTTP/1.1 502 Bad Gateway)*, unter Linux mit *no SSH server answered on …*. Das Netz lässt SSH nicht durch, auch nicht über Port 443. Für einen anderen Server als GitHub oder GitLab.com gibt es keinen zweiten Port: Nimm stattdessen die HTTPS-Adresse des Remotes oder ein Netz, das SSH durchlässt.
- **Git über SSH: *Host key verification failed*.** Der Host steht noch nicht in `~/.ssh/known_hosts`. Verbinde dich einmal aus einem Terminal mit ihm und bestätige seinen Schlüssel.
- **macOS: `gh`, `terraform` oder ein anderes Go-Programm kommt nicht ins Netz.** Gib ihm eine Freigabe pro Programm mit *Zertifikate über macOS prüfen*.
- **macOS: Google Chrome startet nicht in der Sandbox.** [seit 1.36] Chrome und die anderen Browser-Apps brauchen die Zwischenablage, den Window-Server und mehr, und das hält die Sandbox geschlossen; eine Freigabe pro Programm ändert daran nichts. Für einen Screenshot oder ein PDF einer Datei im Ordner kann Snotra `chrome-headless-shell` nehmen, den Browser ohne Fenster, den Playwright und Puppeteer installieren: Er läuft in der Sandbox, lädt dort aber keine Seiten aus dem Netz. Ist er noch nicht auf deinem Mac, installier ihn im Terminal mit `npx playwright install chromium-headless-shell`.
- **macOS: `git` oder `curl` meldet über HTTPS *SSL certificate problem: unable to get local issuer certificate*, obwohl derselbe Befehl im Terminal klappt.** Dein Mac vertraut dem Zertifikat des Servers nur über den Schlüsselbund, und diese Prüfung hält die Sandbox geschlossen. Gib dem Programm eine [Freigabe pro Programm](#einem-programm-mehr-spielraum-geben) mit dem Host des Servers und *Zertifikate über macOS prüfen*. Schalte die Zertifikatsprüfung nicht ab.
- **Die Sandbox eines Arbeitsraums lässt sich nicht abschalten.** Dafür braucht es den verschlüsselten Speicher des Systems; wo es den nicht gibt, bleibt die Sandbox an. Dasselbe gilt für Programme, Hosts und *Sandbox in neuen Arbeitsräumen an*.
- **Windows: *Einstellungen › Alle Arbeitsräume › Sicherheit* hat nichts einzurichten.** Unter Windows gibt es noch keine Sandbox, also auch nichts, was sich erweitern ließe; die Seite sagt das, und die Ausstattung zeigt keine Programme und Hosts.
- **Eine Freigabe greift in einem Ordner nicht.** Seine Sandbox ist dort aus — solange sie aus ist, ruhen die Freigaben — oder die Freigabe gehört zu einem anderen Arbeitsraum. [seit 1.42] Öffne die Ausstattung des Ordners, um zu sehen, was dort gilt.
