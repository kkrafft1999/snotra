---
title: Answer an approval request
description: What the approval card in the chat shows, and what each of its buttons allows.
sidebar:
  order: 2
---

When a tool call needs your approval, Snotra pauses and shows a card in the chat. The run waits until you decide; there is no time limit, and no button is preselected. [since 1.18] If you are in another app or another chat when the card appears, a system notification says so, and a click on it opens the chat — the switch is under [*Settings › General*](../../customising/settings/#the-section-general).

## What you need

A chat in *Smart* or *Always ask* and a request from the model that needs approval, for example a change to a file. Which calls ask is explained in [Why Snotra asks before it acts](../why-snotra-asks/).

## What the card shows

![An approval card titled "Confirm change": Snotra wants to change notes/spring-2026.md with edit_file. Below it the effect, the target file, the reason, the session scope and the mode, a preview of the replacement from old to new, and the buttons "Allow once", "Allow for this session" and "Deny".](screenshots/approval-card.webp)

- **The title** names the kind of request: *Confirm change*, *Confirm execution*, *Confirm file access* or *Confirm external access*.
- **The headline** says what Snotra wants to do, on which target, with which tool.
- **The details** list the effect, every target, the reason it asks and the mode. For a sensitive file the card names the provider the content would go to. For a command it adds the shell, the working folder, the network access and whether the run is isolated — see [Run commands in the sandbox](../sandbox/).
- **The preview** shows exactly what would happen: the new content, the replacement from old to new, the patch, the Python source or the full command. Characters you cannot see, such as direction marks, are shown as `⟨U+202E⟩` where they sit, with a warning.

## Steps

Read the card, then choose one of its buttons:

- ***Allow once*** runs this one call.
- ***Allow for this session*** runs it, and lets the same tool on exactly the same targets run without asking for the rest of this chat. The card's *Session scope* line says what that covers. It ends when you leave the chat, change its mode or a rule, or restart Snotra.
- ***Always allow this command*** appears instead on a card for a shell command. It remembers exactly this command line, in this working folder and with this network access, for the open folder. The operating system asks you to confirm it once. Any other spelling of the command asks again.
- ***Deny*** — or `Esc` — refuses the call. The model is told that you said no and can answer without it.
- [since 1.43] ***Only read in this workspace*** stands below a line on a card for an MCP tool that may change something — see [Let the server only read from now on](#let-the-server-only-read-from-now-on).

## What happens

[since 1.20] Once decided, the card folds to a single line: your decision and the question it answered, for example *Allowed once · Snotra wants to change `notes/spring-2026.md`*. Click the line to open the full card again — the details, the preview and what your decision meant — and click it once more to fold it. [since 1.21] The line stays with its answer when you ask the next question, until you open another chat.

The tool line in the chat shows how it ended, for example *denied* or *blocked*, also later in the chat history. [since 1.43] What holds longer than one call stands in *Kit › Autonomy & safety*: an allowance for the session under *Session allowances*, where you can revoke it, a remembered command under *Allowances and blocks of this workspace*, where the bin removes it. See [See and change what Snotra may do](../tools-and-security/).

## Let the server only read from now on

[since 1.43] When an MCP tool that may change something asks for your approval, the card has a third answer under *And from now on in this workspace?*: ***Only read in this workspace***. It does two things at once: it refuses this call, and it sets the server to *Read only* for this whole workspace, also for its other chats. Below the button the card says how many tools go off and how many stay.

Snotra carries on with the tools that are left and still asks before each of their calls. Nothing changes in your other workspaces. To take it back, set the server to *Read & write* in *Kit › MCP servers*.

## Something that is off in this workspace

[since 1.43] When Snotra needs a tool or an MCP server that is off in this workspace, the card says so, for example *Run commands is off here*:

- ***Switch on here*** switches it on for this whole workspace, also for its other chats. For commands and Python the operating system asks you first. *Undo* beside the folded card takes it back.
- ***Continue without*** — or `Esc` — leaves it off. Snotra does not ask for it again in this chat.

Without an answer nothing is switched on, in *Auto* as in every other mode. You can switch it yourself at any time: see [Switch a tool on or off](../tools-and-security/#switch-a-tool-on-or-off).

## A file outside the open folder

[since 1.18] When a file tool wants to read or write a file or folder outside the open folder — a note in `~/notes`, a data set in `/opt/data` — a card *Outside the project · approval needed* appears before the call, in every mode, *Auto* included. It stands in for the card above: one card, with the preview when something would be written.

1. Check the tool, the target and, for a change, the preview.
2. Under *Allow for*, choose exactly this file or folder, or the folder around it. [since 1.35] For reading, the card also offers the folders further up, one level at a time — a folder always with everything below it. It stops below your home folder and before a folder many programs share, such as `~/Documents`; such a folder is never offered as a whole.
3. Under *How long*, choose *Only this call* or *For this session*. [since 1.35] For reading, *Always for this workspace* is offered as well, [since 1.36.4] and for a card that only writes — see below.
4. Click *Allow* — *Allow and write* for a change — or *Deny*. *Esc* denies as well.

Allowed, the call runs with exactly that opened; everything else outside stays closed. Allowed *for this session*, later calls in the same chat reach it without this card, and the mode decides about them as inside the open folder; the allowance is listed under *Session allowances* in *Kit › Autonomy & safety*. Denied, the call does not run, and the model is told not to work around it; the same call again ends the run.

[since 1.35] ***Always for this workspace*** keeps what you chose open for the folder you have open. The operating system asks you to confirm it first, naming the path and the folder. From then on the file tools and every command and Python run in this folder may reach it — in every chat and every mode, also after a restart — and no card asks again. [since 1.36.4] A card that only writes keeps it writable, and its system dialog says so: files there can be overwritten and deleted. The choice is never offered for a place with credentials, never on a card that reads and writes at once, not in *Always ask*, and only where Snotra can store it encrypted. The folder is listed in *Kit › Files*, where the bin takes it away again; see [Keep a folder open outside the project](../sandbox/#keep-a-folder-open-outside-the-project).

[since 1.21] Once the call is through, the card gives way to a single line under the tool steps, for example *Asked about 1 path outside the project folder · allowed · File ~/notes/todo.md read*. Click it to read everything the card said: which tool wanted what, the path and what you opened, what your decision means and why Snotra asked. The line stays with the chat, also when you open it again later.

Never offered: your home folder as a whole, the root of a disk, Snotra's own storage, the global skill folders, and for writing places with credentials such as `~/.ssh` and shell start-up files such as `.zshrc`. A file in a place with credentials can be read; the card marks it *sensitive* and names the provider its content would go to.

## A file Snotra reads in every chat

[since 1.30] Some files shape every later chat: `AGENTS.md`, the project memory `.agents/memory.md`, the [rules files](../../customising/rules/) in `.agents/rules/` and the skills in `.agents/skills/`. A change to one outlives the chat it was made in, so Snotra asks before every change to them — in *Smart* and *Always ask*, one change at a time: *For this session* is not offered, and no allowance you stored covers it.

[since 1.31.1] In *Auto*, Snotra creates and changes them without a card: they belong to the open folder like any other file there. You still see every change — the answer names each knowledge file that was created or changed, the file tree marks it, and the list it belongs to in the kit — *Memory*, *Rules* or *Skills* — has it under *Last changes*, with *Undo*. The card comes back in *Auto* when the chat carries a warning (see below).

[since 1.42] One file of the folder keeps its card in every mode, *Auto* included: the setup list `.agents/workspace.json`. Snotra does not read it into a chat; what it asks for, Snotra puts to you as grants when the folder is opened — hosts, programs, folders outside it. A chat that rewrote it unasked would be asking you on its own behalf, so a file tool waits for your answer, and after a command that changed it you choose *Keep* or *Reset* as below.

- **A file tool wants to write one.** The card names the file and what it is — *rules file — Snotra reads it in every chat in this folder* — and, for a rule marked `always`, that it goes along with every message.
- **A command changed one.** `git pull` or `git checkout` change `AGENTS.md` on purpose, so commands are not blocked. When one changed a knowledge file, Snotra stops after it and shows *A command changed a knowledge file*, with the change. *Keep* lets it stand; *Reset* puts back what the files held before the command; `Esc` resets as well. The chat waits for your answer. [since 1.31.1] In *Auto* the change stands without this stop, and the answer names the files.
- **A warning on the card.** When a tool result earlier in the chat read like instructions to the agent, or the folder's own text looked like it hides something from you, the card says so — and in *Auto* the card appears for that reason alone. Snotra does not block the change — check that it is one you want.

[since 1.36.1] Your own memory, `AGENTS.md`, rules files and skills under `~/.snotra` apply in every folder. The file tools write them only behind a card, in **every** mode — *Auto* included, and no allowance or *For this session* covers it. The card says *applies in every folder, in every conversation*, and when the open folder brings instructions of its own, it says that too: a folder you did not write is the most likely place for an instruction that wants to travel into all the others. Every write stands under *Last changes* in the global list, with *Undo*. The files under `~/.agents` belong to other tools and cannot be written at all, and a sandboxed command reaches neither place; where a command runs without a sandbox, the check after the command covers them too. You can also ask Snotra to remember something, or to [change or remove a rule](../../customising/rules/#change-or-remove-a-rule-from-the-chat).

## If it doesn't work

- ***Allow for this session* is missing.** It only exists for reading, reading sensitive data and ordinary changes, and not in *Always ask*. Overwriting with no way back, commands and external services can only be allowed one call at a time.
- ***Always allow this command* is not available.** The line below the buttons says why: only a simple command can be remembered — one program with plain arguments, without chaining, pipes, redirection, variables or quotes. It also needs an open folder and the system's encrypted storage.
- **The card says *Request expired*.** The chat, the folder, the mode or a rule changed while the card was open. The run ends; ask again if you still want it.
- **A path outside the open folder is refused without a card.** It is one that is never offered — the home folder as a whole, a disk's root, Snotra's storage, or for writing a place with credentials. Name a folder inside it, or open that folder in Snotra.
