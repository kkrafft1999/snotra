---
title: See what a workspace has
description: The workspace page lists everything Snotra can use in the open folder — data, tools, knowledge, connections and working mode — says what is missing, adds and removes what applies in this workspace only, makes it available everywhere, and leads to the setting that changes the rest.
sidebar:
  order: 10
---

[since 1.41] A workspace is the open folder together with everything Snotra may use in it. The workspace page shows all of that in one place. [since 1.42] It opens in a dialog over the window, and the file you were looking at stays where it was.

![The workspace page of the demo project in its dialog: in the header the workspace's sign, the folder's name and path and the close button; on top the line that glab is not installed on this computer, with the button Show; below it a chip per area, then the areas Data and Tools. Tools is unfolded: the built-in groups Read & search, Write, Run, Web and Other marked Everywhere, the group Images marked Off here and off; each group row has a ⋯ button and an arrow at its end. At the bottom the button Close.](screenshots/workspace-page.webp)

## What you need

An open folder. Without one there is no workspace, and the menu entry is not shown.

## Steps

1. Click the folder's name at the top of the file tree and choose *Workspace page*.
2. Read the top first. One line per thing that is set up but does not work — a program with more room that is no longer installed on this computer, an MCP server that could not be reached. *Open setting* goes to where it is fixed; [since 1.42] for something this workspace holds itself, *Show* unfolds its area and goes to its row. When nothing is missing, the page says so.
   [since 1.42] When the folder brings a setup list, a line above them says when the workspace was set up from it, or how many of its requests are new — with *Show list…* or *Review…* to open it. See [Set up a workspace from its setup list](../setup-list/).
3. Click an area's heading to unfold it, or a chip with its name to unfold it and go there. *Tools* is unfolded at first; folded, each area sums itself up in one line.
4. To change a row, click ⋯ at its end. A row that is changed in the settings has an arrow: it opens the settings page that changes it, at the right section, above the page. Close the settings and the page shows what you changed.
5. Close the page with *Close*, with `Esc` or with × at the top right. The keyboard goes back to where you opened it.

## Set what applies in this workspace only

[since 1.41] A built-in tool group, an MCP server, one of your own or the system skills, the folder's rules, memory and `AGENTS.md`, and reading the chats of other workspaces can differ in this workspace from all the others. The settings stay the base kit — what every workspace starts with — and the workspace page changes this one workspace. Where it differs, the settings say so under the switch, for example *Off here in customer-portal*.

1. Unfold the area and find the row: *Tools*, *Knowledge* (the rows *Rules of this folder*, `AGENTS.md` and *Memory of this folder*) or *Connections* (*Read chats of other workspaces*).
2. Click ⋯ at the end of the row. The menu offers what changes it:
   - ***Off here*** — on everywhere, but left out of this workspace. A call to it is refused here, even if the model asks or a chat card tries to switch it on.
   - ***On here only*** — off in the settings, switched on for this workspace alone.
   - ***As everywhere*** — back to the base kit: an item you left out comes back on, an item you added goes off again.
3. Choose one. The row's chip changes at once, and the keyboard stays on the ⋯ button.

![The menu of the row Web on the workspace page, open under its ⋯ button: Off here, Leave every tool of the group out of this workspace. Above it the groups Read & search, Write and Run marked Everywhere; the menu covers part of the row below, the group Images, which is off.](screenshots/workspace-row-menu.webp)

A group row applies to all tools of its group. *Off here* leaves out every tool of the group; *As everywhere* puts all of them back to the base kit. A group that is partly on — *1 of 2 on* — can offer both *On here only*, for the tools that are off, and *Off here*.

Switching *Allow shell commands* or *Allow Python execution* on for a workspace asks first, in the same dialog as the switch in the settings. If you decline, nothing changes and the row says so.

*Rules of this folder* switches all rules files in the folder's `.agents/rules/` at once; a single rules file is still switched under *Settings › All workspaces › Knowledge › Rules*. The `AGENTS.md` switch covers every `AGENTS.md` Snotra would send in this workspace, also yours in the home folder.

Reading the chats of other workspaces is off in the base kit [since 1.41]. To let the model read them from this workspace, choose *On here only* on the row *Read chats of other workspaces*; every other workspace stays closed.

[since 1.42] The folders, programs and hosts you allowed for this workspace, its environment variables and the skills inside the folder have a ⋯ menu too: see the next two sections. What is set for every workspace keeps its arrow to the settings.

## Add something to this workspace

[since 1.42] Every group on the page ends in a button that adds to it, for this workspace only. A group with nothing in it still shows the button, under a line that says what is missing.

| Button | Where | What it adds |
| --- | --- | --- |
| *Add folder…* | *Data*, under *Outside this folder* | Choose *Folder to read…* or *Folder to write…*, then pick the folder in the system dialog. Snotra reads in it — or reads and changes files in it — without asking. |
| *Add tool…* | *Tools*, under the built-in groups | Lists the groups that are off here and switches the one you pick on, for this workspace. |
| *Add MCP server…* | *Tools*, under *MCP servers* | The same for the servers set up in the settings. |
| *Add program…* | *Tools*, under *Programs with more room* | Opens the program dialog of the [sandbox](../../safety/sandbox/), set to this workspace. |
| *Add variable…* | *Tools*, under *Environment variables* | See [Set environment variables for this workspace](#set-environment-variables-for-this-workspace). |
| *Add skill…* | *Knowledge*, under *Skills* | Lists your own and the system skills that are off here and switches the one you pick on. |
| *Add host…* | *Connections*, under *Hosts commands may reach* | Type a host, such as `api.example.com`. Commands and Python here reach it without asking; every other workspace keeps asking. |

![The menu of Add tool… open under the built-in tool groups and the Python interpreter, the keyboard on its first item: Read & search and Run, each Switch on the group's tools that are off, for this workspace only; Images, Switch it back on, as in every other workspace; set off below them, Set up tools…, Keys for web search and images, and the Python interpreter, in the settings. Each item has the sign of its row.](screenshots/workspace-add-menu.webp)

The menus of *Add tool…*, *Add MCP server…* and *Add skill…* end in a way to the settings — *Set up tools…*, *Set up a new server…*, *Manage skills…*. An MCP server is set up once, there; afterwards you switch it on here. When everything of a kind is on already, the menu offers only that way.

Programs and hosts are only shown where commands run in a sandbox. Without one there is nothing to give more room to.

## Remove something or make it available everywhere

[since 1.42] Click ⋯ on a row of this workspace — a folder, a program, a host, a variable — and choose:

- ***Remove*** — it no longer belongs to this workspace. A folder or a host is asked about again, a program runs in the sandbox like any other.
- ***Make available everywhere*** — it moves into the base kit, and every workspace gets it. Confirm in the system dialog, which names what moves. This workspace keeps it, now marked *Everywhere*.
- ***Edit…*** — for a program and a variable: the same dialog that added it.

![The ⋯ menu of the program git, marked Only here and ready: Edit…, Change hosts, folders, keys and variables; Remove, The program runs in the sandbox like any other again; and Make available everywhere, Move it into the base kit: every workspace gets it. Confirmed in the system dialog. The keyboard is on the last one. Below the row curl, Everywhere, and the button Add program….](screenshots/workspace-promote.webp)

*Make available everywhere* also comes with what you switched *On here only*:

- A tool group, an MCP server or a skill is switched on in the base kit. Turning on shell commands or Python for every workspace is confirmed in the system dialog first; if you decline, the row stays *Only here*.
- A skill inside the folder moves to `~/.snotra/skills`, where every workspace finds it. The folder no longer has it.
- A variable that replaces one for all workspaces takes its place: every workspace then starts with this value.

Moving something into the base kit needs encrypted storage, as every permission does. Without it the row says so, and nothing moves.

## Choose another sign

[since 1.43] Every workspace has a sign: an object — a globe, a bicycle, an anchor — on a shape. It stands next to the folder's name above the file tree, in the title bar, in the folder menu and at the head of this page, so you see which workspace you are in before you read its name. Snotra gives a folder its sign the first time it sees it, and no two workspaces have the same one.

To choose another one:

1. Click the sign at the head of the page. It carries a small pencil.
2. Choose an *Object*, a *Shape*, or both. The sign changes at once, everywhere in the window.
3. Close the choice with `Esc` or a click beside it.

![The choice of a sign open at the head of the workspace page: the shapes circle, arch, square, hexagon, tag and shield in one row, below them 24 objects such as a plant, a globe, a flag and a bicycle, the current shape and object in full blue. The object of another workspace is faded, and a line below says that another workspace already has the faded signs.](screenshots/workspace-sign.webp)

With the keyboard: `Enter` on the sign opens the choice, `Tab` moves between shapes and objects, and the arrow keys choose.

A faded one belongs to another workspace in the same combination. Choose a different shape first, and the object is free again.

## Use another Python interpreter here

[since 1.41] A project with its own virtual environment can run Python with it, while every other workspace keeps the interpreter from *Settings › Setup › Python interpreter*.

1. Unfold *Tools* and click ⋯ on the row *Python interpreter*.
2. Choose *Use another interpreter here…*.
3. Enter the path. Start it with `./` for one inside this folder — `./.venv/bin/python`, say. A full path, or a program name such as `python3.12`, works too.
4. Click *Save*.

![The dialog Python interpreter for garden-planner over the workspace page: the line that Python in this workspace runs with this interpreter while every other workspace keeps its own, the field Interpreter with ./.venv/bin/python typed in, the hint to start with ./ for one inside the folder, and the buttons Cancel and Save.](screenshots/workspace-interpreter.webp)

The row shows the path as you entered it, marked *Only here*, and Snotra checks it at once: *ready* when it starts, *not found* when it does not. A path with `./` may not lead out of the folder; the dialog says so under the field and stays open. To go back to the interpreter of every workspace, choose *As everywhere* in the same menu.

## Set environment variables for this workspace

[since 1.41] A variable every command and every Python run in this workspace needs — a `LANG`, a `GOFLAGS`, a build cache — is set at the end of *Tools*, under *Environment variables*. The commands stay simple, so a program with more room keeps its allowance.

1. Unfold *Tools* and click *Add variable…* under *Environment variables*.
2. Type the name, such as `CACHE_DIR`, and the value, such as `./.cache/build`. A value that starts with `./` means this folder; a folder it names is created before the run.
3. Click *Save* and confirm in the system dialog, which names the variable with its value.

![The dialog Add an environment variable over the workspace page: the line that it is for every command and Python run in garden-planner while other workspaces keep theirs, the field Name with CACHE_DIR, the field Value with ./.cache/build, the hint that ./ means the project folder and nothing is expanded, and the buttons Cancel and Save.](screenshots/workspace-environment.webp)

![The group Environment variables at the end of Tools: CACHE_DIR with ./.cache/build and LANG with de_DE.UTF-8, both Only here, LANG saying replaces Everywhere; below them LANG with en_US.UTF-8 marked Everywhere and replaced here, and NO_COLOR with 1 marked Everywhere and set. The rows of this workspace end in ⋯, the others in an arrow; at the bottom the button Add variable….](screenshots/workspace-environment-rows.webp)

The row shows the name, the value as you typed it and *Only here*. Its ⋯ menu offers *Edit…* to change the name or the value, and *Remove*. Variables set for all workspaces are listed in the same group, marked *Everywhere*, with the arrow to *Settings › All workspaces › Security*, where they are changed. Where this workspace sets the same name, its row says *replaces Everywhere* and the other one *replaced here*: the run gets this workspace's value. A variable on a [program allowance](../../safety/sandbox/#point-a-program-at-a-path) still wins over both for runs of that program.

Every approval card for a command or Python lists the variables under *Environment*. What is refused, and why, is on [Set environment variables for every run](../../safety/tools-and-security/#set-environment-variables-for-every-run).

## Choose the model new chats start with

[since 1.41] Under *Working mode*, the row *Default model* shows what a new chat in this workspace starts with. Without a choice here it is the model you chose last, as in every workspace.

1. Click ⋯ on the row *Default model*.
2. Pick one of the models you set up. The one picked here is checked.

![The area Working mode unfolded: Default mode, Default model marked Only here with gpt-5, and Sandbox. The menu of the row Default model is open above it: gpt-5-mini and gpt-5 from OpenAI, gpt-5 checked and focused, qwen3-coder from LM Studio, and As everywhere — new chats take the model you chose last.](screenshots/workspace-default-model.webp)

A new chat in this workspace now starts with it; a model you choose in the chat still wins. *As everywhere* goes back to the model you chose last. If the model is later removed or no longer set up, the row says *not available*, and new chats take the model you chose last.

With the keyboard: `Tab` to ⋯, `Enter` or `↓` opens the menu, the arrow keys, `Home` and `End` move through it, `Enter` chooses, `Esc` closes it and goes back to the button.

## Set the working mode here

[since 1.42] *Working mode* holds what this workspace starts with. Each row has a ⋯ menu:

- ***Default mode*** — the [mode](../../safety/choose-a-mode/) new chats here start in. Pick one; the menu checks the one set. *Auto* asks first in the system dialog.
- ***Sandbox*** — *Switch off here…* lets commands and Python in this workspace run with your full rights, after the system dialog; *Switch on here* isolates them again.

[since 1.42] Below them, the group ***Allowances and blocks*** lists the rules that apply only in this workspace: what Snotra may do here without asking, and what it may never do here. *Add rule…* opens a dialog with the *Effect* (*Allow* or *Block*), what the rule is about (a risk class such as *Change*, or a single tool) and a *Path pattern* — `*` stays inside one folder, `**` also crosses subfolders, empty means all paths. An allowance is confirmed in the system dialog first. Each rule's ⋯ menu offers *Remove*. A remembered command — *Always allow* on a command's card — is listed here too. Rules for every workspace are set under *Settings › All workspaces › Autonomy*; see [See and change what Snotra may do](../../safety/tools-and-security/).

## What happens

The page shows five areas:

| Area | What it lists |
| --- | --- |
| **Data** | The folder itself, and folders outside it that Snotra may read or write without asking. |
| **Tools** | The built-in tools by group, the Python interpreter, the [MCP servers](../../customising/mcp-servers/), the programs with more room in the [sandbox](../../safety/sandbox/) and [since 1.41] the environment variables. |
| **Knowledge** | [Skills](../../customising/skills/), [rules](../../customising/rules/), [`AGENTS.md`](../../customising/project-instructions/) and the [memory](../../customising/memory/). |
| **Connections** | The hosts commands may reach without asking, and whether Snotra may read the chats of other workspaces. |
| **Working mode** | The [mode](../../safety/choose-a-mode/) and [since 1.41] the [model](../../chatting/model-and-reasoning/) new chats in this workspace start with, and whether the sandbox is on. |

Every row says where it applies and what state it is in:

- ***Everywhere*** — it holds in every workspace: a tool switched under *Settings › All workspaces › Autonomy*, an MCP server, a program or host you allowed for all workspaces, your own skills and rules.
- ***Only here*** — it belongs to this workspace: what you allowed *for this workspace*, a tool, server or skill switched *On here only*, the sandbox setting, the default mode, and the skills, rules, memory and `AGENTS.md` inside the folder.
- [since 1.41] ***Off here*** — on in every other workspace, left out of this one. The chip has a dashed edge and a struck-through pin.
- **The state** — *on*, *off*, *ready*, *not installed*, *key missing*, *connected* and the like. *1 of 2 on* means some tools of a group are switched off.

The folder menu at the top of the file tree counts the same top lines for every folder you opened: *ready* when there are none, *1 missing* when there is one — see [Open a folder](../../getting-started/open-a-folder/).

[since 1.42] Everything you change on the page applies to this workspace, unless you choose *Make available everywhere*. It reads the settings again when you switch folders, when a permission or a skill changes, and when you switch the language. [since 1.42] While it is open, the chat and the files wait behind it; the folder's name and path stay at the top of the dialog as you scroll the page.

[since 1.42] *Show welcome* at the foot of the page brings back the welcome with its suggestions for this folder: see [Set up a new workspace](../new-workspace/).

[since 1.42] To compare workspaces, *Settings › All workspaces › Overview* puts them side by side, with the base kit next to them; see [See every workspace at a glance](../../customising/settings/#see-every-workspace-at-a-glance).

## If it doesn't work

- **There is no *Workspace page* in the menu.** No folder is open. Open one first.
- **A program shows *not installed* although it is there.** The allowance names the program by its file. If it was reinstalled somewhere else — another Homebrew prefix, a new version folder — allow it again with *Add program…* on this page, or under *Settings › All workspaces › Security* if it was allowed for every workspace.
- **A row has no ⋯.** It is set for every workspace: a program, a host, a folder or a variable marked *Everywhere* is changed under *Settings › All workspaces › Security*, and a single rules file under *Settings › All workspaces › Knowledge › Rules*. A skill that cannot be read has nothing to switch.
- **There is no *Add program…* or *Add host…*.** Commands do not run in a sandbox on this computer, or not yet: see [the sandbox](../../safety/sandbox/).
- **The row says it needs encrypted storage.** *Make available everywhere* stores a permission, and this computer cannot encrypt it right now. See [Keychain and storage](../../troubleshooting/keychain-and-storage/).
- **The Python row says *not found* after you set an interpreter here.** The path does not start. Check it in a terminal — for `./.venv/bin/python`, run it from the folder — or choose *Change the interpreter here…* and correct it.
- **The model asks to read other workspaces' chats and is told it is switched off.** Reading them is off unless this workspace has *On here only* on the row *Read chats of other workspaces*, or you switched it on for all workspaces under *Settings › All workspaces › Autonomy*.
- **The row says *Nothing changed … switching it on was not confirmed*.** You declined the dialog for shell commands or Python. Choose *On here only* again and confirm it.
- **A line says *Part of this could not be read*.** One of the settings could not be read just then. Open the page again; if it stays, the settings page the rows lead to says more.
