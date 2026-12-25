---
title: Run commands in the sandbox
description: Let Snotra run shell commands and Python, see whether they run isolated, and set up the sandbox per workspace — a folder, a program or a host more room when it needs it.
sidebar:
  order: 5
---

Snotra can run shell commands and Python code: `git status`, a build, a test run, a script that sorts your data. Both are off until you switch them on. On macOS and Linux every run then happens in a sandbox, which keeps a command inside your project folder. [since 1.36] A local [MCP server](../../customising/mcp-servers/#where-a-local-server-runs) runs in the sandbox as well, with a network and a folder of its own and the hosts from its dialog — set up there, not on this page.

## What you need

- **macOS:** nothing; the sandbox is built in.
- **Linux:** the packages `bubblewrap`, `socat` and `ripgrep`. The `.deb` installs them; with the AppImage or the tarball run `sudo apt install bubblewrap socat ripgrep`.
- **Windows:** there is no sandbox yet. Every command and every Python run has your full rights — it can read and write anywhere, reach the network and start programs. Snotra says so on every card, and the card shows you the complete command before it runs.

## Switch on commands and Python

1. Open *Settings › All workspaces › Autonomy* and open the row *Execute*.
2. Switch on *Allow shell commands*, *Allow Python execution*, or both.
3. [since 1.27.1] A dialog of your operating system asks *Switch on shell_execute?* or *Switch on run_python?* and says what the tool may then do — on Windows, that there is no sandbox. Choose *Switch on*. *Cancel* leaves the switch off.

Switching off never asks.

Commands run in your login shell on macOS and Linux (zsh, bash …), with the `PATH` from your shell profile, and in PowerShell or `cmd.exe` on Windows. Python is looked for automatically; to use a particular interpreter — a virtual environment with the packages you need, say — set it under *Settings › Setup*.

## Set up the sandbox

[since 1.42] The sandbox is set up in two places:

- **In the [workspace's kit](../../workspace/workspace-page/)**, for one folder: whether runs there are isolated, in the row *Settings*, and what the folder has of its own — programs with more room, hosts and environment variables under *Commands*, folders outside the project under *Files*. [since 1.36] Programs a sandbox card kept with *Always for this workspace* are listed there as well.
- **Under *Settings › All workspaces › Security***, for every folder: whether new workspaces start with the sandbox, the programs, hosts, folders and environment variables for every workspace, what the sandbox always does on this computer, and *Reset the sandbox everywhere*.

The *Not isolated* link on a card and the box *The sandbox blocked …* under an answer open the kit of the open folder, at its sandbox. With no folder open, they lead to *Settings › All workspaces › Security*.

![Settings › All workspaces › Security, the base kit: under New workspaces the switch "Sandbox on in new workspaces", below it "Programs with more room" with curl and "Hosts open everywhere" with gitlab.example.com:22.](screenshots/tool-security.webp)

In the workspace's kit, what applies everywhere is listed next to what the folder has of its own, marked *As everywhere*; its arrow leads to *Settings › All workspaces › Security*, where it is changed. While the sandbox of a workspace is off, its own allowances rest. To compare the workspaces side by side, open *Settings › All workspaces › Overview* — see [Settings](../../customising/settings/#see-every-workspace-at-a-glance).

## What the sandbox allows

A command or a Python run in the sandbox

- writes only in the project folder and a temporary folder,
- cannot read your keys, cloud credentials, shell histories or browser data,
- reaches the network only for the domains the call names. You approve them on the card; in *Auto* they are not asked about. `pip install` and `npm install` get their package registry automatically. [since 1.18] A connection to any other host waits until you allow or deny it.

What it does not do: it does not stop a run from *reading* your other files, and what it read can reach a domain you allowed. Snotra also blocks recursive forced deletion such as `rm -rf`, disk operations and rewriting Git history — an extra safeguard, not complete protection, since a script in between gets around any list of patterns.

## See whether a run is isolated

**On the card.** A card for a command carries the badge *Isolated* or, in amber, *Not isolated* with the reason and a link to the sandbox setting. [since 1.42] The link opens the workspace's kit, at the sandbox. The card also lists the shell, the working folder and the network access.

![An approval card titled "Confirm execution" with the badge "Isolated": Snotra wants to run a command in zsh. Below it the shell, the working folder, network "No access", the reason and the mode, the note that the run writes only in the project folder and a temporary folder, the command node src/calendar.js, and the buttons "Allow once", "Always allow this command" and "Deny".](screenshots/shell-approval.webp)

**In the kit.** [since 1.43] Open the [kit](../../workspace/workspace-page/#use-the-kit-in-the-sidebar) in the sidebar and click *Settings*. The row *Sandbox* has a shield: a plain blue one while the sandbox is on, a struck-through amber one with *off, not isolated* while it is off. Its ⋯ switches it off or on for this folder. While it is off, *Sandbox off here* stands beside *Settings* as well.

![The kit in the sidebar with the kind Settings open: the rows Default mode, Default model and Sandbox, which has a blue shield and the words "on, isolated".](screenshots/sandbox-setting.webp)

## When the sandbox blocks something

[since 1.18] Sometimes a command needs more than the sandbox allows: a build tool writes its cache under `~/Library/Caches`, a tool reads its login from `~/.config/gcloud`, `pip` wants a host the call did not name. The sandbox refuses it, and Snotra shows you what was refused instead of leaving the model to guess.

**What you see.** Right under the tool steps of the answer, a box lists what was blocked — a write, a read of a protected location or a connection — with the path or host and why. The raw lines of the sandbox are folded away underneath. The box stays with the chat when you open it again later. [since 1.42] Its link *Sandbox settings for this workspace* opens the workspace's kit, at the sandbox.

**Allow a write or a read.** For a write outside the project folder or a read of a protected location, a card appears right after a run that failed or timed out — in every mode, *Auto* included:

1. Check what was blocked, how the run went and what the command reported.
2. Under *Allow writing in*, choose exactly what was blocked or the folder one level up — the program's cache rather than the subfolder of one version. [since 1.37] A blocked read is offered the same way: the file itself, or the folder it lies in. For something kept for good the folder is usually the better choice, because the file is often named afresh each time — a keychain file is.
3. Under *How long*, choose *Only this run* or *For this session* — or [since 1.36] *Always for this workspace*, where the card offers it, see [Keep the room for a program](#when-the-sandbox-blocks-something) below.
4. Click *Allow and run again*, or *Deny*. *Esc* denies as well.

**What happens.** Allowed, the command runs a second time, from the start, with exactly that path opened; the sandbox stays on for everything else. Whatever the command already did the first time happens again. The box then says how the second run went. Allowed *for this session*, later commands and Python runs in the same chat get the path without asking; it is listed among the session allowances under *Settings › All workspaces › Autonomy*, where you can revoke it, and it ends with the chat, a change of mode or a restart. Denied or not answered, the command does not run again, and the model is told to tell you what was blocked instead of working around it.

**Keep the room for a program.** [since 1.36] When a write was blocked and the command runs one program on its own — a build tool, a formatter, a helper script such as `./build.sh` or `python3 lauf.py` — the card also offers *Always for this workspace*. Picked, a note below it says what will be kept: a [program allowance](#give-one-program-more-room) for that program in this workspace, the folder you chose to write in and any host the same card asked about, and that you can remove it in the [workspace's kit](../../workspace/workspace-page/#remove-something-or-make-it-available-everywhere). The operating system asks you to confirm, naming the program and the folder. From then on that program writes there and reaches those hosts in this folder without a card — in every chat, also after a restart — and nothing else gets the room. If the program already has an allowance here, the folder and hosts are added to it. A helper script is kept by its content, as one added in the settings: once it changes, it gets nothing until you confirm it again.

**A read is kept the same way.** [since 1.37] A blocked read used to be a one-off: you could open it for the run or the chat, and the next day it was blocked again. Now the card offers *Always for this workspace* for a read as well, and the folder goes into the same program allowance — as a folder that program may read, not one every run may. That is the difference that makes it safe to offer: a keychain or a program's own configuration opened for the whole workspace would stand open to every command; opened for `git` alone it does not. You do not have to copy the path anywhere: it goes straight from the card into the allowance, and the system dialog names it as a read before anything is stored.

The choice is not offered for a command with chaining or pipes, for a program that only starts others (`env`, `xargs`, `sudo`, an interpreter without a script), for Python runs, not in *Always ask*, and only where Snotra can store it encrypted. Cancelling the system dialog leaves the card open. The box under the tool steps says where the grant went.

**After a run that succeeded.** [since 1.35] A command that finished with exit code 0 did its job, so no card asks to run it again — even if the sandbox refused something on the way, as when `git` reads the login keychain it does not need. The box still lists what was refused, and the model is told as well.

**Allow a connection.** [since 1.18] When a command connects to a host outside the network domains of its call, the connection waits, and a card *Sandbox · connection waiting* appears while the command is still running — in every mode, *Auto* included:

1. Check the host, how long the connection has been waiting, which hosts are open already and what the command has printed so far.
2. Under *Allow connections to*, choose exactly this host or every host of its domain — `*.pytorch.org` instead of `download.pytorch.org:443`. A domain that many unrelated sites share, such as `amazonaws.com` or `github.io`, is offered host by host only.
3. Under *How long*, choose *Only this run*, *For this session* or — for a host this folder needs again and again — *For this workspace*.
4. Click *Allow connection*, or *Deny*. *Esc* denies as well.

**What happens then.** Allowed, the connection goes through and the command simply carries on; nothing runs twice. Allowed *for this session*, later commands in the same chat reach the host without asking, listed among the session allowances like a path. Denied, the connection stays closed and the command fails on its own; it is not asked about any further host, and the model is told not to work around it. If the command gives up before you decide — `pip` does after 15 seconds — the card says *Stopped waiting*, and a second card after the run offers the host with *Allow and run again*.

**Keep a host open for the folder.** [since 1.22] *For this workspace* is the answer for a server you work with every day. The operating system asks you to confirm it first, naming the host and the folder. From then on every command and Python run in this folder reaches the host — in every chat and every mode, also after a restart — and no card asks about it again; everything else stays inside the sandbox. [since 1.42] The host is listed in the workspace's kit under *Commands*, where *Remove* in its ⋯ menu closes it again — see [Keep a host open](#keep-a-host-open). The choice is offered only for connections, not in *Always ask*, and only where Snotra can store it encrypted. Cancelling the system dialog leaves the card open.

**Once you have answered.** [since 1.21] When the command is through, the card gives way to the box under the tool steps. If you answered everything it asked, the box folds to a single line — for example *The sandbox blocked 1 resource · denied · Command “cat ~/.aws/config” run* — and a click opens it: what was blocked and why, what you decided and what that opened, how the second run went, and the raw lines of the sandbox. A box with something nobody answered, or with a refusal on the second run, stays open. A card the command gave up on (*Stopped waiting*) stays as it is. The output of the first run, which the card showed, is not kept.

**What cannot be allowed.** A connection a program makes directly instead of through the sandbox's proxy — `psql`, or `ssh` and `scp` called on their own — can only be shown: the sandbox cannot open a single host for it. Snotra's own storage, your home folder as a whole and the files the sandbox always keeps closed, such as `.bashrc` or `.git/hooks`, are never offered.

## Use Git over SSH

[since 1.21.1] `git fetch`, `git pull`, `git push` and `git ls-remote` reach an SSH remote such as `git@gitlab.example.com:team/app.git` from inside the sandbox — on macOS, and [since 1.27.1] on Linux. Snotra sends Git's SSH connection through the sandbox's proxy, so it follows the same rules as any other connection, and the sandbox stays on.

### What you need

- **The host in `~/.ssh/known_hosts`.** Inside the sandbox SSH cannot ask whether to trust a new host. Connect to it once from a terminal — `ssh -T git@gitlab.example.com` — and accept its key.
- **Your key in the ssh-agent.** The sandbox keeps your private key files closed; SSH signs in through the agent instead.
  - On macOS, load the key once with `ssh-add --apple-use-keychain ~/.ssh/<key>`, or add `AddKeysToAgent yes` and `UseKeychain yes` to `~/.ssh/config` so that SSH loads it the next time you use it in a terminal.
  - On Linux, Snotra uses the agent of the session it was started from — the one `SSH_AUTH_SOCK` names, which most desktops start for you. Load the key with `ssh-add ~/.ssh/<key>`, or add `AddKeysToAgent yes` to `~/.ssh/config`.

To check both, run `ssh-keygen -F gitlab.example.com`: it prints the host's key if the host is in `known_hosts`. `ssh-add -l` lists the keys the agent holds; if it prints *The agent has no identities*, load the key first.

### Steps

1. Ask for the Git command as usual and approve it on the card.
2. If the host is not among the network domains of the call, the card *Sandbox · connection waiting* asks about it, for example `gitlab.example.com:22`. Allow it for *Only this run* or *For this session* — see [Allow a connection](#when-the-sandbox-blocks-something).
3. For a remote you use every day, choose *For this workspace* on that card: from then on Git reaches the host from this folder without asking. If you need it from every folder, give `git` a [program allowance](#give-one-program-more-room) with the host under *Network* instead.

### What happens

Git reaches the host through the proxy. SSH may read `known_hosts`, `config` and the public keys (`*.pub`) in `~/.ssh`, and talk to the ssh-agent; the private keys stay closed, and SSH's attempts to read them are not shown as blocked. A command in the sandbox can use the agent to sign in to the hosts the run may reach, but it cannot read or copy a key. `git push` writes to the remote and is a command you approve like any other.

On Linux the sandbox blocks every local socket, the agent's included, so SSH does not run inside the run there: Git hands its connection to a helper that Snotra starts next to the run, still inside the sandbox. The helper accepts Git's own commands only, for one host at a time, and runs SSH with the agent. Your key files are as closed to it as to the run.

Only Git's SSH takes this route. `ssh` or `scp` called on their own still connect directly, which the sandbox cannot open for a single host; on Linux they cannot reach the agent either.

[since 1.40] Some networks — a company VPN, a hotel's Wi-Fi — block SSH on its usual port 22. For GitHub and GitLab.com Snotra then switches by itself to their SSH entrance on port 443 (`ssh.github.com`, `altssh.gitlab.com`), which such networks leave open. Git notes it once with *… is unreachable from this network, using ssh.github.com:443*, and the rest of the run goes there straight away. There is nothing to set up: the host keys are the same, and allowing `github.com` allows its entrance on port 443 as well.

## Switch the sandbox off for one folder

When the sandbox gets in the way of something legitimate in one project — writing to a sibling repository, a tool that needs the network, an older `pip` in a virtual environment:

1. [since 1.42] Open the folder's [kit](../../workspace/workspace-page/#choose-the-mode-and-the-sandbox-here) and click *Settings* at its end.
2. Click ⋯ on the row *Sandbox* and choose *Switch off here…*.
3. The operating system asks: *Run without sandbox in this workspace?*, naming the folder. Confirm with *Run without sandbox*.

It applies to that one folder only, never to all of them, and it is stored with your permissions, not in the folder. From then on every card in the folder says *Not isolated*, the model is told so as well, and in *Auto* the mode pill reads *Auto · not isolated*. The row *Sandbox* says *off, not isolated*, and its shield is struck through, in amber. Switching it back on — *Switch on here* in the same menu — asks nothing.

## Start new folders without the sandbox

[since 1.26] New workspaces start with the sandbox on. If you would rather decide for each folder yourself:

1. Open *Settings › All workspaces › Security*.
2. Under *New workspaces*, switch off *Sandbox on in new workspaces*.
3. The operating system asks: *Start new workspaces without sandbox?* Confirm with *Start without sandbox*.

Every folder you open for the first time from then on runs without the sandbox, and the row *Sandbox* in its kit says so. Folders Snotra already knows keep their setting — those you opened before, and those that have a sandbox setting. Switched back on, the default applies to new folders again; folders that started without the sandbox in the meantime keep that until you switch it on in their kit.

## Give one program more room

Often it is a single program that needs more — a tool whose login has to be refreshed, a program that has to read something the sandbox keeps shut, or `gh` and `terraform` on macOS, which cannot reach the network inside the sandbox. Give that program an allowance instead of switching the sandbox off. [since 1.36] For a folder it writes in, and [since 1.37] for one it reads, *Always for this workspace* on the sandbox card does it for you, see [When the sandbox blocks something](#when-the-sandbox-blocks-something). By hand:

1. [since 1.42] For one workspace, click *Add program…* next to *Programs with more room* in *Commands* in its [kit](../../workspace/workspace-page/#add-something-to-this-workspace). For every workspace, click *Add program* under *Programs with more room* in *Settings › All workspaces › Security*.
2. Under *Program*, enter its name as you type it in the terminal, or its full path. Snotra shows which file it found.
3. [since 1.26] Under *Applies to*, *This workspace* is chosen when you come from the workspace's kit — the usual choice — and *All workspaces*, for a tool you trust in every folder, when you come from the settings. You can change it; without an open folder, only *All workspaces* is possible.
4. [since 1.38] Under *What it may do on top* stands one row per right: *Network*, *Write*, *Read*, *Certificates*, *Variables* and *Credentials*. While you are adding a program every row is open; later you open the one you want to change with a click on it.
5. Under *Network*, add the domains it may reach, one per line, and under *Write* any folder it keeps its data in. [since 1.37] Under *Read*, add what it has to read outside the project — with *Add folder…* or, for a single file such as a certificate bundle, *Add file…*.
6. On macOS, open *Certificates* and tick *Check certificates through macOS* for programs written in Go, such as `gh` and `terraform`, and for `git` and `curl` when they reach a server whose certificate your Mac trusts only through the keychain. It weakens the isolation a little; the row says *Through macOS* from then on, and the dialog says what that means.
7. [since 1.38] If the program has to be pointed at a path — its temporary folder, a cache, its configuration — add it under *Variables*, see [Point a program at a path](#point-a-program-at-a-path).
8. [since 1.28] If the program signs in with a token, add it under *Credentials* — see [Give a program a token](#give-a-program-a-token).
9. Click *Save* and confirm in the system dialog, which names the folder or says *in any workspace*.

[since 1.38] An allowance you open again shows as an overview: every row says what is set — the first entry in full and a counter for the rest — so you see what a program has without opening a single row.

Read folders are the one place where a location the sandbox otherwise keeps shut can be opened: a keychain, a tool's own configuration under `~/.config`, a certificate store. Writing there stays refused, and so does reading it for every other run — the opening belongs to this one program. Your home folder and Snotra's own storage, where the keys of your providers are kept, stay closed either way.

The allowance applies only when a command runs that program on its own — without chaining or pipes — and only to the very file you chose, not to a file of the same name in a project. The command may send the program's output into a file at the end of the line, such as `> result.json` or `2> errors.txt`, as long as the file lies in the open folder or is `/dev/null`. That keeps a large output out of the conversation. An allowance that hands over credentials does not apply to a command that redirects into a file: in the conversation Snotra masks them, a file would keep them as they are. The card names the allowance, or says why it does not apply. Where a program has an allowance for all workspaces and one for this workspace, they add up there: every domain, folder to write in, folder to read, credential and environment variable of either — where both set the same variable, this workspace's.

Program allowances made before 1.26 apply in all workspaces, as they did; move one to a single workspace with *Edit* under *Settings › All workspaces › Security* and *Applies to*.

## Give a helper script more room

[since 1.35] A skill often comes with a small script of its own — a `lauf.py` that starts several command-line tools at once, writes their output into files and measures how long each took. A program allowance does not reach the tools a script starts: the sandbox cannot tell the processes of one run apart. Give the script itself an allowance instead; everything it starts then gets the same room.

### What you need

- The script as a file, with a first line such as `#!/usr/bin/env python3`, or a file ending Snotra knows: `.py`, `.sh`, `.js`, `.rb`, `.pl`. Its interpreter — `python3`, `node` — must be one your shell finds.
- The rights of every tool the script starts, added up: their domains, the folders they keep their logins in, *Check certificates through macOS* when one of them is written in Go, and their tokens.

### Steps

1. [since 1.42] Click *Add program…* in the workspace's kit, or *Add program* in *Settings › All workspaces › Security* — see [Give one program more room](#give-one-program-more-room).
2. Under *Program*, enter the script's full path. Snotra shows *Helper script, run by python3* and what the allowance means. A script that can also run as a program on its own — an installed tool written in Python, say — stays a program unless you switch on *Allow it as a helper script*.
3. Fill in the domains, folders, certificate check and credentials as for a program — see [Give one program more room](#give-one-program-more-room).
4. Click *Save* and confirm in the system dialog. It names the script, its interpreter and the start of its fingerprint.

### What happens

- **Run the script through its interpreter, or on its own.** The allowance applies to `python3 lauf.py --day today` and to `./lauf.py`, from any folder, with the same rules as for a program: no chaining or pipes, output only into a file of the open folder. Snotra runs the script with the interpreter you confirmed, by its full path.
- **Everything the script starts shares the allowance.** All its tools reach the allowed domains, write in the allowed folders, read the allowed ones and can read the tokens.
- **Its content is what you confirmed.** Snotra keeps a fingerprint of the file and checks it right before every run. Once the script changes, runs get nothing, and the card says *the script has changed since you confirmed it*. Open the allowance with *Edit*: the dialog says it changed, and *Save* confirms the new content.
- **No command can rewrite it.** While the allowance exists, no run may write into the script's folder — neither the script nor a module beside it. A script that lies directly in the open folder is protected on its own, not the whole folder.
- The settings list shows the script with *Helper script — run by python3 · fingerprint …*.

### If it doesn't work

- **The card says the script has changed.** You or the model edited it, or a skill update replaced it. Look at what changed, then save the allowance again.
- **The card says the command starts it with another program.** The command used `python` instead of `python3`, or another `python3` than the one you confirmed. Run it as `<interpreter> <script>`.
- **The dialog says your shell does not find the interpreter.** The script's first line names a program that is not on your `PATH`. Install it, or change the first line.
- **The script cannot write its output beside itself.** Its folder is closed to every run while the allowance exists. Let it write into a folder of the project instead.

## Give a program a token

[since 1.28] Command-line tools for a code forge — `gh` for GitHub, `glab` for GitLab — cannot sign in inside the sandbox: it keeps their login closed, the folders under `~/.config` as well as the keychain, and that stays so. Give the program a token of its own through its allowance instead. Snotra keeps it encrypted and hands it only to runs of that program.

### What you need

- A [program allowance](#give-one-program-more-room) with the domain the program talks to: `api.github.com` for `gh`, your GitLab host for `glab`. On macOS both also need *Check certificates through macOS*.
- A token made for this purpose, with no more rights than the work needs: on GitHub a *fine-grained personal access token* limited to the repositories and permissions the model is to use, on GitLab a project access token or a personal one with the narrowest scopes. Not the token you use every day.
- The system's encrypted storage. Without it, Snotra stores no token.

### Steps

1. [since 1.42] Open the program's allowance: *Edit…* in its ⋯ menu in the workspace's kit, or *Edit* in *Settings › All workspaces › Security* for one that applies everywhere. Or add one — see [Give one program more room](#give-one-program-more-room).
2. Under *Credentials*, click *Add credential*. The variable the program reads is filled in — `GH_TOKEN` for `gh`, `GITLAB_TOKEN` for `glab`. Change it if your program reads another one.
3. Paste the token under *Token*.
4. Click *Save* and confirm in the system dialog, which names the variable.

![The Credentials section of the program dialog for gh: the variable GH_TOKEN, the token shown as dots with "Replace" next to it and "Stored encrypted, not shown again" below, the button "Add credential", and the note that the run can read the token, with the advice to use a dedicated token with as few rights as possible.](screenshots/allowance-credentials.webp)

### What happens

- **Stored encrypted.** The token goes into Snotra's encrypted storage, like the API keys of your providers, never into a settings file in plain text. Once saved, the dialog does not show it again: you see dots, *Replace* to enter a new one, and the remove button. You can rename the variable without entering the token again.
- **Only for runs of that program.** A run gets the variable when the allowance applies to it: the program on its own, isolated in the sandbox, in the workspace the allowance belongs to — or in any workspace, for an allowance for all workspaces. Every other command, and a run of the program that chains or pipes, goes without it. The approval card says when a run gets it: *It gets GH_TOKEN from the allowance.*
- **The sandbox stays as it is.** The folders with logins stay closed, and the token reaches only the domains of the allowance. `gh` and `glab` stop when they cannot read their usual settings folder, so for a run with a token they get an empty one of their own.
- **Masked in the output.** Where the token turns up in what the run prints — as it is, or in base64, hex or URL encoding — the chat, the tool log and the model see `••••••••` in its place. Any other tool result that contains it is withheld, like one that contains one of your API keys.
- **Removing it.** The remove button next to the variable, or removing the whole allowance, deletes the stored token.

The program itself still sees the token, and so does whatever it starts. That is why it should be one you can give away: narrow, made for this purpose, and easy to revoke.

### If it doesn't work

- **`gh` says it is not logged in.** The command did more than run `gh` — a pipe, `&&`, a variable in front — so the allowance did not apply, and the card says so. Or the command ran in a workspace the allowance does not belong to.
- **The answer says the stored token could not be read.** The encrypted storage on this computer no longer opens it, for example after moving your settings to another computer. Enter the token again with *Replace*.
- **`gh` reaches GitHub, but GitHub refuses.** The token lacks the permission for that repository or action. Widen the token on GitHub, not the allowance.
- **The dialog refuses the variable.** Names such as `PATH`, `HOME` or the proxy settings are set by the shell or the sandbox and cannot carry a token. Use the name the program documents.

## Point a program at a path

[since 1.38] Some programs need an environment variable to work in the sandbox: a tool that wants its temporary files in the project rather than in the run's own temporary folder, a CLI that looks for its configuration wherever `GLAB_CONFIG_DIR` says, a build that keeps its cache in `CARGO_HOME`. Written in front of the command — `TMPDIR=.agents/tmp glab mr list` — the variable makes the line more than the program, and the allowance no longer applies. Set it on the allowance instead.

### What you need

- A [program allowance](#give-one-program-more-room) for the program.
- If the variable points outside the project folder: that folder under *Folders it may also write in* of the same allowance, or the sandbox refuses the program's writes there.

### Steps

1. [since 1.42] Open the program's allowance: *Edit…* in its ⋯ menu in the workspace's kit, or *Edit* in *Settings › All workspaces › Security* for one that applies everywhere. Or add one — see [Give one program more room](#give-one-program-more-room).
2. Open the *Variables* row and click *Add variable*.
3. Type the variable's name under *Variable* and its value under *Value*. A value that starts with `./` means the project folder: `./.agents/tmp` is the folder `.agents/tmp` in whichever workspace the run is in, which is what an allowance for all workspaces needs.
4. Click *Save* and confirm in the system dialog, which names each variable with its value.

### What happens

- **Only for runs of that program.** A run gets the variables when the allowance applies to it — the same rule as for its folders and credentials. The approval card says which: *It runs with TMPDIR=~/project/.agents/tmp.*
- **Your value wins.** The sandbox gives every run its own temporary folder in `TMPDIR` and redirects the caches of `pip` and `npm` there. A variable on the allowance takes its place for that program. The dialog says so under the row when you set one of these: `TMPDIR`, `TMP`, `TEMP`, `TMPPREFIX`, `XDG_CACHE_HOME`, `PIP_CACHE_DIR`, `NPM_CONFIG_CACHE`.
- **Folders are made for you.** A variable whose name says it is a folder — one of those above, or a name ending in `_DIR` or `_HOME` — gets its folder created before the run, as long as it lies in the project folder or in one of the allowance's write folders. Anywhere else nothing is created.
- **The value is taken as written.** `$HOME` or `~` is not expanded; write the full path, or `./` for the project folder.
- **Not for secrets.** The value is stored and shown in plain text — in the dialog, in the settings and on the card. A token belongs under [*Credentials*](#give-a-program-a-token).

### If it doesn't work

- **The program cannot write to the folder.** The folder lies outside the project folder and is not one of the allowance's write folders. Add it under *Folders it may also write in*, or point the variable into the project with `./`.
- **The variable is missing in the run.** The command did more than run the program — a pipe, `&&`, a variable in front — so the allowance did not apply, and the card says so. A `./` value is also left out when no folder is open.
- **The dialog refuses the variable.** `PATH`, `HOME`, `SHELL`, the proxy settings and every name starting with `DYLD_`, `LD_`, `SNOTRA_` or `SRT_` decide how a program starts or where it connects, and cannot be set on an allowance.
- **Every command needs the variable, not just this program.** [since 1.41] Set it for the workspace or for all workspaces instead: see [Set environment variables for every run](../tools-and-security/#set-environment-variables-for-every-run).

## Keep a host open

A host every run in a folder needs — your Git server, a package mirror — can be kept open, so that no card asks about it. It is then open to every command and every Python script, whatever a program was allowed. If only one program needs the host, [give that program an allowance](#give-one-program-more-room) instead; it holds when a command runs the program on its own, without pipes or chaining.

- **For one workspace** [since 1.22]: choose *For this workspace* on the connection card, see [Allow a connection](#when-the-sandbox-blocks-something). [since 1.42] Or click *Add host…* next to *Hosts commands may reach* in *Commands* in the [workspace's kit](../../workspace/workspace-page/#add-something-to-this-workspace).
- **For all workspaces** [since 1.26]: in *Settings › All workspaces › Security*, click *Add host* under *Hosts open everywhere*. Only the settings offer it, never a card: opening a host for every folder is a decision for the settings, not for the middle of a run.

Enter the host with its port, such as `api.example.com:443`, or as `*.example.com` for every host one level below. A domain that many unrelated sites share, such as `github.io`, is accepted host by host only. Click *Keep open* and confirm in the system dialog. In the settings, the trash button next to a host closes it again, without a dialog; in the workspace's kit, *Remove* in its ⋯ menu does.

## Keep a folder open outside the project

[since 1.35] A folder outside the project you read from all the time — a shared reference folder, the docs of another repository — can be kept readable, so that no card asks about it. The file tools and every command and Python run may then read there, with everything below the folder.

- **For one workspace**: choose *Always for this workspace* on the card before reading outside the project, see [A file outside the open folder](../approve-a-request/#a-file-outside-the-open-folder). [since 1.42] Or click *Add folder…* next to *Outside this folder* in *Files* in the [workspace's kit](../../workspace/workspace-page/#add-something-to-this-workspace) and choose *Folder to read…*.
- **For all workspaces**: in *Settings › All workspaces › Security*, click *Add folder…* under *Folders in every workspace*. Only the settings offer it, never a card.

Pick the folder in the system's folder dialog and confirm in the system dialog that follows. Never accepted: your home folder or anything above it, a disk's root, a folder many programs share such as `~/Documents` or `/tmp`, Snotra's own storage, and any folder that holds or lies in a place with credentials such as `~/.ssh` — the same lines as on the card. In the settings, the trash button next to a folder takes it away again, without a dialog; in the workspace's kit, *Remove* in its ⋯ menu does.

### Keep a folder writable

[since 1.36.4] A folder several workspaces share and Snotra is meant to keep up to date — a contact file a skill writes back to, notes a skill learns — can be kept **writable**. Without it, every such write stops the run with a card, and a skill that is supposed to remember something cannot do it while you are away.

- **For all workspaces**: click *Add writable folder…* instead of *Add folder…* in *Settings › All workspaces › Security*. [since 1.42] For one workspace, choose *Folder to write…* after *Add folder…* in its kit. [since 1.43] Or flip the switch beside a folder to *Read & write*, see [Folders and commands in the preview](../../workspace/workspace-page/#folders-and-commands-in-the-preview). The system dialog that follows says plainly that files there can be overwritten and deleted.
- **On the card**: a card that only writes outside the project offers *Always for this workspace* as well, and keeps exactly what you chose on it — the one file, or the folder around it.

Each line in the list says what it opens: *Read*, or *Read and write*. Adding the same folder again with the other button changes it over; the trash button takes it away.

**This is the one place where you hand Snotra a key to something outside your project, so keep it small.** A writable folder passes narrower lines than a readable one: on top of everything above, never the global skill and knowledge folders and never a file no tool should write, such as `.bashrc` or `.git/hooks`. Everything else is your call. Keep the folder the shared files actually live in, not the folder above it, and don't keep a folder another program depends on — anything that may run there can be changed there.

A single **file** kept writable stays exactly that for the file tools. Commands and Python runs write only in a kept **folder**: for a single file, giving a run the folder around it would be more than you opened.

## Clean up

- **One workspace** [since 1.42]: in its [kit](../../workspace/workspace-page/#remove-something-or-make-it-available-everywhere), *Remove* in the ⋯ menu of a row takes away one of its programs, hosts, folders or variables, and *Switch on here* on the row *Sandbox* switches its sandbox back on. Neither asks, since both only take rights away. What applies in all workspaces stays.
- ***Reset the sandbox everywhere***, in *Settings › All workspaces › Security*, switches the sandbox back on in every workspace and for new ones, and removes every program and host allowance and every kept folder, those for all workspaces included. It asks in a system dialog first.
- **A folder that is gone** [since 1.42] stays a column of *Settings › All workspaces › Overview*, marked *folder gone*, while settings for it are stored. Click *Remove settings* in its column header.

## If it doesn't work

- **A command fails, and its output does not say why.** Look under the tool log of the answer: the box *The sandbox blocked …* lists what the run tried to reach and was refused — see [Follow what Snotra does](../../chatting/follow-the-work/). A write, a protected read or a connection through the proxy can be allowed on a card; for anything else, a program allowance or, for this one folder, switching the sandbox off gives it the room.
- **There is a box, but no card.** [since 1.35] The command succeeded (exit code 0) — some programs touch a protected place they do not need, such as `git` reading the login keychain. Or what was blocked cannot be allowed on a card: a direct connection, Snotra's storage or a file the sandbox always keeps closed — or you denied a connection of the same command while it ran. When a program needs it regularly, give it a program allowance: [since 1.37] a place it has to read goes under *Read*, and you do not have to wait for a card to do it.
- **The second run is blocked again.** The box shows what the second run ran into; a program often needs a second place, such as a config file next to its cache. Allow that one on the next run.
- **Linux: the card says the sandbox needs packages.** Install `bubblewrap`, `socat` and `ripgrep` and restart Snotra.
- **Linux: *the sandbox does not start on this system*.** Ubuntu 24.04 and later restrict unprivileged user namespaces, which the sandbox needs. Lifting that is a system-wide decision and yours to make:

  ```bash
  sudo sysctl -w kernel.apparmor_restrict_unprivileged_userns=0
  ```

  It lasts until the next reboot; to keep it, put the same setting into a file under `/etc/sysctl.d/`. An AppArmor profile that grants user namespaces to `bwrap` works as well. Restart Snotra afterwards.
- **Git over SSH: *Permission denied (publickey)*.** The key is not loaded in the ssh-agent, so SSH has nothing to sign in with. Load it — `ssh-add --apple-use-keychain ~/.ssh/<key>` on macOS, `ssh-add ~/.ssh/<key>` on Linux — and run the command again; see [Use Git over SSH](#use-git-over-ssh). On Linux, if `ssh-add -l` works in your terminal but Snotra still finds no agent, start Snotra from a session that has `SSH_AUTH_SOCK` set.
- **Git over SSH: the network blocks SSH.** On macOS Git ends with *the sandbox refused the connection to … (HTTP/1.1 502 Bad Gateway)*, on Linux with *no SSH server answered on …*. The network does not let SSH through, not even on port 443. For a server other than GitHub or GitLab.com there is no second port to try: use the remote's HTTPS address instead, or a network that lets SSH through.
- **Git over SSH: *Host key verification failed*.** The host is not in `~/.ssh/known_hosts` yet. Connect to it once from a terminal and accept its key.
- **macOS: `gh`, `terraform` or another Go program cannot reach the network.** Give it a program allowance with *Check certificates through macOS*.
- **macOS: Google Chrome does not start inside the sandbox.** [since 1.36] Chrome and the other browser apps need the clipboard, the window server and more, which the sandbox keeps closed; a program allowance does not change that. For a screenshot or a PDF of a file in the folder, Snotra can use `chrome-headless-shell`, the windowless browser that Playwright and Puppeteer install: it runs inside the sandbox, but loads no pages from the network there. If it is not on your Mac yet, install it in a terminal with `npx playwright install chromium-headless-shell`.
- **macOS: `git` or `curl` over HTTPS reports *SSL certificate problem: unable to get local issuer certificate*, while the same command works in the terminal.** Your Mac trusts the server's certificate only through the keychain, and the sandbox keeps that check closed. Give the program a [program allowance](#give-one-program-more-room) with the server's host and *Check certificates through macOS*. Don't switch certificate verification off.
- **The sandbox of a workspace cannot be switched off.** That needs the system's encrypted storage; where there is none, the sandbox stays on. The same holds for programs, hosts and *Sandbox on in new workspaces*.
- **Windows: *Settings › All workspaces › Security* has nothing to set up.** There is no sandbox on Windows yet, so there is nothing to widen; the page says so, and the workspace's kit shows no programs or hosts.
- **An allowance does not apply in one folder.** Its sandbox is off there — the allowances rest while it is — or the allowance belongs to another workspace. [since 1.42] Open the folder's kit to see what applies there.
