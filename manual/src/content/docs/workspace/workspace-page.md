---
title: See what a workspace has
description: The kit lists everything Snotra can use in the open folder — its knowledge, its tools and data, and the settings — says what is different here and what is missing, adds and removes what applies in this workspace only, makes it available everywhere, and leads to the setting that changes the rest.
sidebar:
  order: 11
---

[since 1.41] A workspace is the open folder together with everything Snotra may use in it. The kit shows all of that in one place. [since 1.42] It opens in a dialog over the window, and the file you were looking at stays where it was.

[since 1.43] It has one view of everything, in two columns: what Snotra knows, and what it works with.

![The kit of the demo project in its dialog: in the header the workspace's sign, the folder's name and path and the close button; on top the line that glab is not installed on this computer, with the button Show; below it two columns of compartments, each with a drawn object. Knowledge: Facts, Rules, Procedures and AGENTS.md. Tools & data: Files, Commands with the blue words Only here: 2 programs, 1 host, Web, MCP servers, Images with Off here: Create images in a dashed edge, and Earlier chats. Under both a row with the settings Mode, Model and Sandbox. At the bottom the button Close.](screenshots/workspace-page.webp)

## What you need

An open folder. Without one there is no workspace, and the menu entry is not shown.

## Steps

1. Click the four squares on top of the bar at the left edge, choose the workspace in the list and click *Change kit*.
2. Read the top first. One line per thing that is set up but does not work — a program with more room that is no longer installed on this computer, an MCP server that could not be reached. *Open setting* goes to where it is fixed; [since 1.42] for something this workspace holds itself, *Show* opens its kind and goes to its row. When nothing is missing, the page says so.
   [since 1.42] When the folder brings a setup list, a line above them says when the workspace was set up from it, or how many of its requests are new — with *Show list…* or *Review…* to open it. See [Set up a workspace from its setup list](../setup-list/).
3. [since 1.43] Read the view. Every kind of thing has its compartment, always at the same place. What is different in this workspace is marked: *Only here: …* in blue, *Off here: …* with a dashed edge. *12 as everywhere* counts the rest. See [What the view shows](#what-the-view-shows).
4. Click a compartment to open its kind next to the view: every row with its description, where it applies, its state and its menu. Click another one to change over, or *All kinds* to go back to the whole view. In a narrow window the kind takes the place of the view.
5. To change a row, click ⋯ at its end. A row that is changed in the settings has an arrow: it opens the settings page that changes it, at the right section, above the page. Close the settings and the page shows what you changed.
6. Close the page with *Close*, with `Esc` or with × at the top right. The keyboard goes back to where you opened it.

With the keyboard: `Tab` moves to a compartment, the arrow keys move between them, and `Enter` opens one.

## Use the kit in the sidebar

[since 1.43] The kit also stands above the file tree, so that you can change something while you work. Closed, it is one line: the word *Kit* and a symbol for every kind that is different in this workspace, struck through where something is off here. When nothing differs, it says *as everywhere*. Rest the pointer on a symbol to read what it stands for.

1. Click the line. The kit opens and has the whole sidebar; of the files only the line *File tree* is left. Click a symbol instead to open the kit at that kind.
2. Click a kind. It unfolds below; click it again to fold it up. The kinds stand in two groups, *Knowledge* and *Tools & data*, with the settings below. Beside a name stands only what is an exception: *Off*, *Off here* or *Sandbox off here*. Each kind is a few lines, and each line opens its list in the preview. *Web* has only one list and opens it at once. Where something needs a look, a warning triangle stands at the line concerned and, in the preview, at the entry itself, on top of its list and with the reason. The lines are:

   | Kind | Lines |
   | --- | --- |
   | *Memory* | of this workspace, global |
   | *Rules*, *Skills*, *Instructions* | of this workspace, global |
   | *Files* | *Access of this workspace*, *Global access* |
   | *Commands*, *MCP servers* | of this workspace, global |
   | *Images* | *Create*, *Look at* |
   | *Earlier chats* | *From this workspace*, *From other workspaces* |
   | *Settings* | of this workspace, global |

   In a list you switch, add, edit and remove: see [Skills in the preview](../../customising/skills/#skills-in-the-preview), [Instructions in the preview](../../customising/project-instructions/#instructions-in-the-preview), [Folders and commands in the preview](#folders-and-commands-in-the-preview), [Web, MCP servers, images and chats in the preview](#web-mcp-servers-images-and-chats-in-the-preview) and [Settings in the preview](#settings-in-the-preview). A name that opens a file is a link; a memory opens as a list of its entries, see [Let Snotra remember](../../customising/memory/#see-and-change-what-it-keeps).
3. Click the line *File tree* to get the files back, or the line *Kit* to close the kit.

With the keyboard, `Tab` to the arrow at the end of a line and press `Enter`.

At each start the kit is closed and you see your files.

## Folders and commands in the preview

[since 1.43] Under *Files* and *Commands* each list says what holds in this workspace and what in every workspace. Adding uses the same dialogs as elsewhere, and Snotra asks before anything gets more room.

- **Files.** *Access of this workspace* lists the folders and single files Snotra uses here, starting with the folder of the workspace itself, which always belongs to it. *Global access* lists those for every workspace. *Add folder* and *Add file* add to the list you are in, to read only at first.
- **Read only or Read & write.** The switch beside a folder or file sets how far Snotra may go there. Before it may write, the system's dialog asks; back to *Read only* takes effect at once. In a protected place, such as a folder with skills, the switch is locked. If a folder further up is set to *Read & write*, that decides, and the entry says so.
- **The file tools** are named below the list. *Switch off here* turns a group of them off in this workspace.
- **Python and Shell** stand on top of *Commands of this workspace* and *Global commands*, each with the switch that lets Snotra run it. Beside Python stands *Choose another interpreter…*, which gives this workspace one of its own or, in the global list, sets the one for every workspace that has none.
- **Environment variables, programs with an allowance of their own and network for all commands** follow below, each part with its own *Add …*. Variables hold for the shell and for Python. *Network for all commands* are the hosts every command and every Python script reaches without asking, whatever a program was allowed. What is global holds in this workspace as well; where both set the same variable, the workspace's wins. Click the name of a program or a variable to change it.
- **Allow in every workspace** is the globe beside the bin, on an entry of this workspace. For a variable it says *Set for every workspace*. The entry then stands in the global list.
- **Allow in this workspace only** is the way back, on an entry of a global list: the house beside the bin. Snotra asks first, because no other workspace has the entry any more. This workspace keeps it as it was, *Read only* or *Read & write* included.
- **Remove.** The bin takes an entry away. For folders, hosts and variables of this workspace you get *Undo*; what holds in every workspace is asked about first.

## Web, MCP servers, images and chats in the preview

[since 1.43] A switch in these lists holds for this workspace; only those under *Global MCP servers* hold for every one. What you set up once for every workspace, such as a key, a model or a server, is named as such and leads to the settings.

- **Web.** Everything stands in one list: the switch for searching the web, the *Search provider* below it, and the switch for reading web pages. Choose *Tavily* or *Perplexity* for this workspace; without a choice it asks the default for every workspace, and choosing the default again follows it from then on. The keys hold for every workspace and are stored in the settings, which *Manage keys…* opens. A provider without a key cannot be chosen.
- **MCP servers of this workspace** lists every server you have set up. The switch in front sets whether Snotra uses it here; a server that is off globally can be switched on for this workspace alone. The switch at the end of the row, *Read only* or *Read & write*, sets whether only its reading tools are on, see [Let an MCP server only read here](#let-an-mcp-server-only-read-here). *Show … tools* unfolds its tools with a switch each.
- **Global MCP servers** lists the same servers with the switch for every workspace. A tool switched off here is off in every workspace. The house, *Allow in this workspace only*, switches a server off for all the others; the globe in the list of the workspace is the way back. The bin removes the server with its credentials, after a question.
- **Set up a server** opens the dialog for a new one. Click the name of a server to change its command, its address or its credentials.
- **Images.** *Create* holds the switch for creating images and names the image model. *Look at* holds the switch for viewing images from the folder.
- **Earlier chats.** *From this workspace* holds the switch and lists the newest chats; click one to open it. *From other workspaces* holds the switch for reading their chats. Snotra asks before every read.

## Settings in the preview

[since 1.43] *Settings of this workspace* holds what new chats here start with and what holds for every run. *Global settings* holds what applies in every workspace.

- **Default mode.** Pick the [mode](../../safety/choose-a-mode/) new chats in this workspace start in; the sentence below says what it means. *Auto* asks first in the system dialog.
- **Default model.** Pick one of the models you set up. *The one chosen last* is the first entry and the way back.
- **Sandbox.** The switch turns the [sandbox](../../safety/sandbox/) off or on for this workspace. Switching it off is confirmed in the system dialog; from then on the entry says *off, not isolated* in amber, with a struck-through shield.
- **Allowances and blocks** lists the rules of this workspace, each with what it allows or blocks. A remembered command stands there with its command line, its folder and the hosts it reaches. *Add rule* opens the dialog for a new one. The bin removes a rule; *Undo* brings it back. A remembered command cannot be brought back, so Snotra asks first.
- **Global settings.** *Sandbox in new workspaces* sets whether a folder you open for the first time starts with the sandbox. *Allowances and blocks* lists the rules for every workspace; an allowance is asked about before it goes, a block in the system dialog.

## Find what you need and switch it on

[since 1.43] You don't have to know which kind a thing belongs to. The field *What do you need here?* finds everything a workspace can have, by the words you would use: *appointments*, *spreadsheet*, *internet*.

1. Press `Cmd+J` / `Ctrl+J`, anywhere in the window — or choose *View › Add to This Workspace…*, or open the kit and click into the field. The [kit in the sidebar](#use-the-kit-in-the-sidebar) opens at the field; with the sidebar hidden, the field opens alone in a small dialog. In the workspace's kit it stands at the top. In a [new workspace](../new-workspace/) the keys lead to the field of the welcome instead.
2. Type what you need. Small letters, missing accents and one slip of the finger don't matter. The best hit is on top, marked in blue; under its name it says which kind it belongs to and why it was found.
3. Press `Enter`. The hit is on, in this workspace only. `↑` `↓` choose another one first.
4. Type the next word, or press `Esc`: once empties the field, once more closes it.

What `Enter` does stands on the button of the hit:

| Button | What happens |
| --- | --- |
| *Switch on here* | The same as *On here only* or *As everywhere* in the menu of its row. For commands and Python your system asks first. |
| *Set here* | A mode or a model becomes what new chats in this workspace start with. |
| *Add…* | Opens the dialog that adds a folder, a program, a host, a variable or a rule. A host you typed in full, such as `docs.example.com`, is filled in. |
| *Set up…* | Goes to the setting where something is still missing, a key for the web search for example. |
| *Show* | Opens the workspace's kit at that place. |

`Enter` never switches anything off. What is on already says so, and nothing changes. To leave it out of this workspace, click *Switch off here* next to it.

**To take a change back**, click *Undo* on the hit. The changes you made since you opened the field also stand under it while it is empty, under *Just changed*.

*See everything* turns the small dialog into the whole kit.

## Set what applies in this workspace only

[since 1.41] A built-in tool, an MCP server, one of your own or the system skills, the folder's rules, memory and `AGENTS.md`, and reading the chats of other workspaces can differ in this workspace from all the others. The settings stay the base kit — what every workspace starts with — and the workspace's kit changes this one workspace. Where it differs, the settings say so under the switch, for example *Off here in customer-portal*.

1. Open the kind the row is in. The folder's memory is under *Facts*, its rules under *Rules*, the skills under *Procedures*, a tool under what it works on — *Files*, *Commands*, *Web*, *Images* or *Earlier chats*.
2. Click ⋯ at the end of the row. The menu offers what changes it:
   - ***Off here*** — on everywhere, but left out of this workspace. A call to it is refused here. [since 1.43] Snotra can ask you for it in the chat, and only your click brings it back — see [When Snotra needs something that is off here](#when-snotra-needs-something-that-is-off-here).
   - ***On here only*** — off in the settings, switched on for this workspace alone.
   - ***As everywhere*** — back to the base kit: an item you left out comes back on, an item you added goes off again.
3. Choose one. The row changes at once, and the keyboard stays on the ⋯ button.

![The kind Web, opened: on top All kinds, then the telescope, the name, the marks asks first and goes online and the button Set up…. Below them the rows Search the web, key missing and As everywhere, and Read web pages. The menu of the first row is open under its ⋯ button: Off here, Leave it out of this workspace. Every other workspace keeps it.](screenshots/workspace-row-menu.webp)

The tools that work on files stand in three rows, *Read & search*, *Write* and *Other tools*; such a row applies to all tools of its group. *Off here* leaves out every tool of the group; *As everywhere* puts all of them back to the base kit. A group that is partly on — *1 of 2 on* — can offer both *On here only*, for the tools that are off, and *Off here*.

Switching *Allow shell commands* or *Allow Python execution* on for a workspace asks first, in the same dialog as the switch in the settings. If you decline, nothing changes and the row says so.

The folder's rules have no *Off here* for all of them together: click *Rules of this workspace* and switch each rules file in the list in the preview. *Rules of this workspace* has a ⋯ only when the rules of all projects are still switched off in the settings from before — *On here only* lets this workspace use its own all the same — or when you chose something for this workspace earlier; *As everywhere* takes that back. *Memory of this workspace* has no *Off here* either: if you don't want it, click it and delete its entries in the preview. The `AGENTS.md` switch covers every `AGENTS.md` Snotra would send in this workspace, also yours in the home folder.

Reading the chats of other workspaces is off in the base kit [since 1.41]. To let the model read them from this workspace, choose *On here only* on the row *Read chats of other workspaces*; every other workspace stays closed.

### Let an MCP server only read here

[since 1.43] In the preview, under *MCP servers of this workspace*, set the switch at the end of the server's row to *Read only*. *Read & write* brings the other tools back.

In the complete view of the kit, every server that is not off everywhere has one control for the same choice:

- ***Off*** — left out of this workspace, with all of its tools.
- ***Read only*** — only its tools that read are left, *Reads with 12 of 31 tools* for example. The others are off here, and so is every tool the server adds later that may change something.
- ***As everywhere*** — all of its tools, as in every other workspace. For a server that is on in this workspace only, it is called *All tools*.

The control only takes away. What you switched off in the settings, or here for a single tool, stays off, and Snotra asks before the calls that are left just as it did before — in *Auto*, that means not at all. A server that is off everywhere has no control: switch it on first with ⋯ › *On here only*.

**Which tools read** Snotra tells by the name: it starts with a word such as `get`, `list` or `search` — the server's or product's own name may stand before it, as in `jira_get_issue` — and no other word in it could mean a change. In doubt a tool counts as changing something. *Show … tools* lists them all. If Snotra is wrong about one, switch it on under *May change something*; from then on it says *You said it only reads*. Switching it off takes that back. When you change the server's command or address, what you said about its tools is forgotten, and *Read only* stays.

The name is the server's own word. A server you don't trust belongs on *Off*, not on *Read only*.

While a server is not connected, the figures are those of its last connection, and the page says so. A server that has never been connected shows no figures yet; *Read only* applies all the same.

You can also choose it from the chat, on the [card that asks before a call](../../safety/approve-a-request/#let-the-server-only-read-from-now-on), or type *read only* after the server's name into the field at the top.

### When Snotra needs something that is off here

[since 1.43] When the work in a chat needs a tool, a skill or an MCP server that is off in this workspace and on everywhere else, Snotra shows a card in the chat, *The skill “docx” is off here* for example. It says what a built-in tool does and, for a tool or a server, whether it *asks first* or *goes online*. You decide:

- ***Switch on here*** puts it back for this whole workspace, also for its other chats, as *As everywhere* does on this page. Snotra carries on with it right away. An MCP server you had set to *Read only* comes back that way, and the card says so. For shell commands and Python the system dialog asks first; if you decline there, it stays off and the card waits for your answer.
- ***Continue without*** leaves it off, and so does `Esc`. Snotra does not ask for it again in this chat, not even after a restart.

Once you have decided, the card folds to one line. After *Switch on here*, *Undo* stands beside it and switches the thing off here again.

Nothing comes back without your click: not in *Auto*, not through a rule, and not because a file or a web page says so. A [sub-agent](../../chatting/delegate-tasks/) cannot ask for it. Each call is then checked and asked for as always. What is off everywhere is not on this card: that you switch on in the settings, or [for one chat](../../customising/skills/#when-the-model-suggests-switching-something-on).

[since 1.42] The folders, programs and hosts you allowed for this workspace, its environment variables and the skills inside the folder have a ⋯ menu too: see the next two sections. What is set for every workspace keeps its arrow to the settings.

## Add something to this workspace

[since 1.42] Every list that can grow has a button that adds to it, for this workspace only — [since 1.43] at the top right of the list. A list with nothing in it still shows the button, next to a line that says what is missing.

| Button | Where | What it adds |
| --- | --- | --- |
| *Add skill…* | *Procedures* | Lists your own and the system skills that are off here and switches the one you pick on. |
| *Add folder…* | *Files*, next to *Outside this folder* | Choose *Folder to read…* or *Folder to write…*, then pick the folder in the system dialog. Snotra reads in it — or reads and changes files in it — without asking. |
| *Add program…* | *Commands*, next to *Programs with more room* | Opens the program dialog of the [sandbox](../../safety/sandbox/), set to this workspace. |
| *Add host…* | *Commands*, next to *Hosts commands may reach* | Type a host, such as `api.example.com`. Commands and Python here reach it without asking; every other workspace keeps asking. |
| *Add variable…* | *Commands*, next to *Environment variables* | See [Set environment variables for this workspace](#set-environment-variables-for-this-workspace). |
| *Add MCP server…* | *MCP servers* | Lists the servers set up in the settings that are off here and switches the one you pick on. |
| *Add rule…* | *Settings*, next to *Allowances and blocks* | See [Choose the mode and the sandbox here](#choose-the-mode-and-the-sandbox-here). |

![The kind Files, opened: In this folder with the path of the folder and the rows Read & search, Write and Other tools; below it Outside this folder, None. Snotra asks before it reaches outside this folder, with the button Add folder… at its right. The button's menu is open, the keyboard on its first item: Folder to read…, Snotra reads in it without asking, and Folder to write…, Snotra reads and changes files in it without asking.](screenshots/workspace-add-menu.webp)

The menus of *Add MCP server…* and *Add skill…* end in a way to the settings — *Set up a new server…*, *Manage skills…*. An MCP server is set up once, there; afterwards you switch it on here. When everything of a kind is on already, the menu offers only that way.

[since 1.43] A built-in tool is already in its kind, also while it is off: switch it on with ⋯ in its row. *Set up…* at the top of *Web* and *Images* leads to the key for web search and to the image model. Until 1.42 a button *Add tool…* listed the tools that were off.

Programs and hosts are only shown where commands run in a sandbox. Without one there is nothing to give more room to.

## Remove something or make it available everywhere

[since 1.42] Click ⋯ on a row of this workspace — a folder, a program, a host, a variable — and choose:

- ***Remove*** — it no longer belongs to this workspace. A folder or a host is asked about again, a program runs in the sandbox like any other.
- ***Make available everywhere*** — it moves into the base kit, and every workspace gets it. Confirm in the system dialog, which names what moves. This workspace keeps it, now marked *As everywhere*.
- ***Edit…*** — for a program and a variable: the same dialog that added it.

![The ⋯ menu of the program git, marked Only here and ready: Edit…, Change hosts, folders, keys and variables; Remove, The program runs in the sandbox like any other again; and Make available everywhere, Move it into the base kit: every workspace gets it. Confirmed in the system dialog. The keyboard is on the last one. Behind the menu the program curl, below it Hosts commands may reach with gitlab.example.com.](screenshots/workspace-promote.webp)

*Make available everywhere* also comes with what you switched *On here only*:

- A tool, an MCP server or a skill is switched on in the base kit. Turning on shell commands or Python for every workspace is confirmed in the system dialog first; if you decline, the row stays *Only here*.
- A skill inside the folder moves to `~/.snotra/skills`, where every workspace finds it. The folder no longer has it.
- A variable that replaces one for all workspaces takes its place: every workspace then starts with this value.

Moving something into the base kit needs encrypted storage, as every permission does. Without it the row says so, and nothing moves.

## See what is different here, and tidy up

[since 1.43] A workspace collects things: a program for one afternoon, a skill you tried once. *What is different here* sums up what this workspace has that others don't, in at most eight lines. It stands at the top of the workspace's kit and under the empty field that `Cmd+J` / `Ctrl+J` opens.

1. Click *What is different here* to unfold it. *Different from everywhere* names the settings and what is off or only reads here, *Added here* what this workspace has on top.
2. Click a line to go to that kind.

When something was not used for a long time, an offer stands below it: *Not used here in the last 20 chats*, with everything it is about.

1. Take the tick away from what you want to keep.
2. Click *Put away*. What was on here only is off again, and an allowed program, host or folder is no longer allowed here. Nothing is deleted, and other workspaces keep what they have.
3. Changed your mind? *Undo* brings everything back as it was.

*Keep* leaves everything as it is. What you kept or unticked can come up again after 20 more chats at the earliest. Snotra never puts anything away by itself.

**Before you put something away:** a program, a host, a folder, shell commands and Python come back only after your system has asked you again, also with *Undo*. If you decline there, the thing stays put away and the page says so. *Undo* stands there until you close the page. After that, use *Add…* or the ⋯ menu as for anything else. A skill or a tool the model can suggest again [for one chat](../../customising/skills/#when-the-model-suggests-switching-something-on); an MCP server only you can switch on again.

### What counts as not used

A thing is offered when it was at hand in each of the last 20 chats of this workspace and none of them used it. So something you added yesterday is not offered before it had 20 chats of its own. A refused call does not count as use; what a [sub-agent](../../chatting/delegate-tasks/) used does.

Snotra counts from version 1.43 on. Chats from before say nothing, so in the beginning there is no offer. For this, the list of your chats keeps the names of what a chat used and what it had at hand — encrypted like the rest, and only the names, not what was done with it: see [Files and folders](../../reference/files-and-folders/).

Some things are never offered, because Snotra cannot tell for sure or could not bring them back:

- **Facts, rules and `AGENTS.md`**, the mode, the model and environment variables. They work without a call that could be counted.
- **Hosts and folders, once a command or Python ran** in one of the 20 chats. What a command reached Snotra does not see for certain.
- **A program with a stored credential**, whose value would be gone, and one that is not installed.
- **What is on in every workspace**, and the skills inside the folder.

## Choose another sign

[since 1.43] Every workspace has a sign: an object — a globe, a bicycle, an anchor — on a shape. It stands in the bar at the left edge, next to the folder's name in the title bar, in the [list of workspaces](../switch-workspace/) and at the head of this page, so you see which workspace you are in before you read its name. Snotra gives a folder its sign the first time it sees it, and no two workspaces have the same one.

To choose another one:

1. Click the sign at the head of the page. It carries a small pencil.
2. Choose an *Object*, a *Shape*, or both. The sign changes at once, everywhere in the window.
3. Close the choice with `Esc` or a click beside it.

![The choice of a sign open at the head of the workspace's kit: the shapes circle, arch, square, hexagon, tag and shield in one row, below them 24 objects such as a plant, a globe, a flag and a bicycle, the current shape and object in full blue. The object of another workspace is faded, and a line below says that another workspace already has the faded signs.](screenshots/workspace-sign.webp)

With the keyboard: `Enter` on the sign opens the choice, `Tab` moves between shapes and objects, and the arrow keys choose.

A faded one belongs to another workspace in the same combination. Choose a different shape first, and the object is free again.

## Use another Python interpreter here

[since 1.41] A project with its own virtual environment can run Python with it, while every other workspace keeps the interpreter from *Settings › Setup › Python interpreter*.

1. Open *Commands* and click ⋯ on the row *Python interpreter*.
2. Choose *Use another interpreter here…*.
3. Enter the path. Start it with `./` for one inside this folder — `./.venv/bin/python`, say. A full path, or a program name such as `python3.12`, works too.
4. Click *Save*.

![The dialog Python interpreter for garden-planner over the workspace's kit: the line that Python in this workspace runs with this interpreter while every other workspace keeps its own, the field Interpreter with ./.venv/bin/python typed in, the hint to start with ./ for one inside the folder, and the buttons Cancel and Save.](screenshots/workspace-interpreter.webp)

The row shows the path as you entered it, marked *Only here*, and Snotra checks it at once: *ready* when it starts, *not found* when it does not. A path with `./` may not lead out of the folder; the dialog says so under the field and stays open. To go back to the interpreter of every workspace, choose *As everywhere* in the same menu.

## Set environment variables for this workspace

[since 1.41] A variable every command and every Python run in this workspace needs — a `LANG`, a `GOFLAGS`, a build cache — is set at the end of *Commands*, under *Environment variables*. The commands stay simple, so a program with more room keeps its allowance.

1. Open *Commands* and click *Add variable…* next to *Environment variables*.
2. Type the name, such as `CACHE_DIR`, and the value, such as `./.cache/build`. A value that starts with `./` means this folder; a folder it names is created before the run.
3. Click *Save* and confirm in the system dialog, which names the variable with its value.

![The dialog Add an environment variable over the workspace's kit: the line that it is for every command and Python run in garden-planner while other workspaces keep theirs, the field Name with CACHE_DIR, the field Value with ./.cache/build, the hint that ./ means the project folder and nothing is expanded, and the buttons Cancel and Save.](screenshots/workspace-environment.webp)

![The list Environment variables at the end of Commands, with the button Add variable… at its top right: CACHE_DIR with ./.cache/build, set, and LANG with de_DE.UTF-8, replaces the usual value, both Only here; below them NO_COLOR with 1, set, and LANG with en_US.UTF-8, replaced here, both As everywhere. The rows of this workspace end in ⋯, the others in an arrow.](screenshots/workspace-environment-rows.webp)

The row shows the name, the value as you typed it and *Only here*. Its ⋯ menu offers *Edit…* to change the name or the value, and *Remove*. Variables set for all workspaces are in the same list, marked *As everywhere*, with the arrow to *Settings › All workspaces › Security*, where they are changed. Where this workspace sets the same name, its row says *replaces the usual value* and the other one *replaced here*: the run gets this workspace's value. A variable on a [program allowance](../../safety/sandbox/#point-a-program-at-a-path) still wins over both for runs of that program.

Every approval card for a command or Python lists the variables under *Environment*. What is refused, and why, is on [Set environment variables for every run](../../safety/tools-and-security/#set-environment-variables-for-every-run).

## Choose the model new chats start with

[since 1.41] Under *Settings* on the page, the row *Default model* shows what a new chat in this workspace starts with. Without a choice here it is the model you chose last, as in every workspace.

1. Click ⋯ on the row *Default model*.
2. Pick one of the models you set up. The one picked here is checked.

![The kind Settings, opened: the rows Default mode, Default model marked Only here with gpt-5, and Sandbox, below them Allowances and blocks. The menu of the row Default model is open above them: gpt-5-mini and gpt-5 from OpenAI, gpt-5 checked and focused, qwen3-coder from LM Studio, and As everywhere — new chats take the model you chose last.](screenshots/workspace-default-model.webp)

A new chat in this workspace now starts with it; a model you choose in the chat still wins. *As everywhere* goes back to the model you chose last. If the model is later removed or no longer set up, the row says *not available*, and new chats take the model you chose last.

With the keyboard: `Tab` to ⋯, `Enter` or `↓` opens the menu, the arrow keys, `Home` and `End` move through it, `Enter` chooses, `Esc` closes it and goes back to the button.

## Choose the mode and the sandbox here

[since 1.42] *Settings*, the row at the end of the page, holds what new chats here start with and what limits every run. Click it to open it. Each row has a ⋯ menu; in the sidebar the same choices stand in a list, see [Settings in the preview](#settings-in-the-preview):

- ***Default mode*** — the [mode](../../safety/choose-a-mode/) new chats here start in. Pick one; the menu checks the one set. *Auto* asks first in the system dialog.
- ***Sandbox*** — [since 1.43] a shield says whether it is on: plain in blue, or struck through in amber while runs are not isolated. *Switch off here…* lets commands and Python in this workspace run with your full rights, after the system dialog; *Switch on here* isolates them again.

[since 1.42] Below them, the list ***Allowances and blocks*** lists the rules that apply only in this workspace: what Snotra may do here without asking, and what it may never do here. *Add rule…* opens a dialog with the *Effect* (*Allow* or *Block*), what the rule is about (a risk class such as *Change*, or a single tool) and a *Path pattern* — `*` stays inside one folder, `**` also crosses subfolders, empty means all paths. An allowance is confirmed in the system dialog first. Each rule's ⋯ menu offers *Remove*. A remembered command — *Always allow* on a command's card — is listed here too. Rules for every workspace are set under *Settings › All workspaces › Autonomy*; see [See and change what Snotra may do](../../safety/tools-and-security/).

## What the view shows

[since 1.43] Two columns and a row, in this order:

| Kind | What it holds |
| --- | --- |
| ***Knowledge*** | What Snotra knows and goes by. Facts and *AGENTS.md* go along with every message. |
| **Facts** | The [memory](../../customising/memory/): yours and the one of this folder. |
| **Rules** | The [rules](../../customising/rules/), yours and those of this folder. A rule that names files or an occasion is read when it applies. |
| **Procedures** | The [skills](../../customising/skills/). Snotra always knows their names and descriptions and fetches the text of one when it fits. |
| **AGENTS.md** | The [project's instructions](../../customising/project-instructions/). |
| ***Tools & data*** | What Snotra works with. It uses them when a task calls for it. |
| **Files** | The folder itself, the tools that read and write in it, and folders outside it that Snotra may use without asking. |
| **Commands** | Commands and Python with the interpreter, and everything they may do: the programs with more room in the [sandbox](../../safety/sandbox/), the hosts they reach without asking, the environment variables. |
| **Web** | Searching the web and reading web pages. |
| **MCP servers** | The [MCP servers](../../customising/mcp-servers/) with their tools. |
| **Images** | Creating images and looking at them. |
| **Earlier chats** | Searching the chats of this workspace, and reading those of others. |
| ***Settings*** | The [mode](../../safety/choose-a-mode/) and the [model](../../chatting/model-and-reasoning/) new chats here start with, the sandbox, and what is allowed or blocked only here. |

*asks first* stands on a kind whose use Snotra asks you about — which ones depends on the default mode of this workspace. *goes online* stands where data can leave your computer.

A compartment says only what helps you decide whether to open it:

- ***Only here: …*** names what this workspace has of its own, or counts it when there is much.
- ***Only reads here: …*** names the MCP servers that are set to [*Read only*](#let-an-mcp-server-only-read-here).
- ***Off here: …*** names what it leaves out.
- ***12 as everywhere*** — the rest, the same as in every workspace. With nothing of its own a compartment just says *As everywhere*, and the drawing stays grey.
- **⚠ with a name** — something set up that does not work.

In an opened kind, what is different here comes first. A long list is divided — *Different here*, *On, as everywhere*, *Off* — with a chip for each part at its top. Every row says in what state it is and where it applies:

- ***As everywhere*** — it holds in every workspace: a tool switched under *Settings › All workspaces › Autonomy*, an MCP server, a program or host you allowed for all workspaces, your own skills and rules.
- ***Only here*** — it belongs to this workspace: what you allowed *for this workspace*, a tool, server or skill switched *On here only*, and the skills, rules, memory and `AGENTS.md` inside the folder.
- [since 1.41] ***Off here*** — on in every other workspace, left out of this one. The chip has a dashed edge and a struck-through pin.
- **The state** — *on*, *off*, *ready*, *not installed*, *key missing*, *connected* and the like. *1 of 2 on* means some tools of a group are switched off.

[since 1.43] The same kinds, in the same order, are in *Settings › All workspaces › Overview* and in *Settings › All workspaces › Knowledge*. Until 1.42 the page was divided into *Data*, *Tools*, *Knowledge*, *Connections* and *Working mode*.

## What happens

The [list of workspaces](../switch-workspace/) counts the same top lines for every folder you opened: *ready* when there are none, *1 missing* when there is one.

[since 1.42] Everything you change on the page applies to this workspace, unless you choose *Make available everywhere*. It reads the settings again when you switch folders, when a permission or a skill changes, and when you switch the language. [since 1.42] While it is open, the chat and the files wait behind it; the folder's name and path stay at the top of the dialog as you scroll the page.

[since 1.42] *Show welcome* at the foot of the page brings back the welcome with its suggestions for this folder: see [Set up a new workspace](../new-workspace/).

[since 1.42] To compare workspaces, *Settings › All workspaces › Overview* puts them side by side, with the base kit next to them; see [See every workspace at a glance](../../customising/settings/#see-every-workspace-at-a-glance).

## If it doesn't work

- **Nothing is offered to put away.** Either fewer than 20 chats were counted in this workspace since 1.43, or everything that can be offered was used. See [What counts as not used](#what-counts-as-not-used).
- **There is no *Change kit* in the list.** The folder of the chosen workspace is missing. Choose another one, or *Find…* to say where it is now.
- **A program shows *not installed* although it is there.** The allowance names the program by its file. If it was reinstalled somewhere else — another Homebrew prefix, a new version folder — allow it again with *Add program…* on this page, or under *Settings › All workspaces › Security* if it was allowed for every workspace.
- **A row has no ⋯.** It is set for every workspace: a program, a host, a folder or a variable marked *As everywhere* is changed under *Settings › All workspaces › Security*, and a single rules file under *Settings › All workspaces › Knowledge › Rules*. A skill that cannot be read has nothing to switch.
- **There is no *Add program…* or *Add host…*.** Commands do not run in a sandbox on this computer, or not yet: see [the sandbox](../../safety/sandbox/).
- **The row says it needs encrypted storage.** *Make available everywhere* stores a permission, and this computer cannot encrypt it right now. See [Keychain and storage](../../troubleshooting/keychain-and-storage/).
- **The Python row says *not found* after you set an interpreter here.** The path does not start. Check it in a terminal — for `./.venv/bin/python`, run it from the folder — or choose *Change the interpreter here…* and correct it.
- **The model asks to read other workspaces' chats and is told it is switched off.** Reading them is off unless this workspace has *On here only* on the row *Read chats of other workspaces*, or you switched it on for all workspaces under *Settings › All workspaces › Autonomy*.
- **The row says *Nothing changed … switching it on was not confirmed*.** You declined the dialog for shell commands or Python. Choose *On here only* again and confirm it.
- **A line says *Part of this could not be read*.** One of the settings could not be read just then. Open the page again; if it stays, the settings page the rows lead to says more.
