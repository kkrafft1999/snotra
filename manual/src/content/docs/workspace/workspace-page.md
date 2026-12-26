---
title: See what a workspace has
description: The kit holds everything Snotra can use, in this workspace and in every one. See what is there, switch it on or off for the open folder, add what is missing, and tidy up what you no longer need.
sidebar:
  order: 11
---

[since 1.41] A workspace is the open folder together with everything Snotra may use in it. All of that is its **kit**. [since 1.43] The kit stands in the sidebar, above the file tree, with a switch on top: *This workspace | Global*.

**Under *Global* you look after things, in the workspace you switch them.**

- ***Global*** holds what is there for every workspace. You see it, add to it, change it and remove it; there is no on and off. What stands in a list holds in every workspace that uses it, and what you add is on in every one at once.
- ***This workspace*** holds the switches for the open folder, and what belongs to it alone.

![The kit in the sidebar and the list it opened in the preview. On top of the kit the switch This workspace | Global, set to This workspace, and the field What do you need here?; below it the kinds, from Memory, Rules and Skills under Knowledge to Files, Commands, which is off, Web, MCP servers, Images and Earlier chats under Tools & data, and Autonomy & safety at the end. Memory is chosen. Its list beside it has the switches Use the global memory and Snotra may remember things on its own, both on; under Memory of this workspace one entry with its date and a bin, and Add an entry; and under Last changes that entry with Undo.](screenshots/kit-switch.webp)

The [settings](../../customising/settings/) are only about the app itself.

## What you need

An open folder. Without one the kit shows *Global*, and the switches of the workspace you used last hold.

## Use the kit in the sidebar

[since 1.43] Closed, the kit is one line: the word *Kit* and a symbol for every kind that is different in this workspace, struck through where something is off here. When nothing differs, it says *as everywhere*. Rest the pointer on a symbol to read what it stands for.

1. Click the line. The kit opens and has the whole sidebar; of the files only the line *File tree* is left. Click a symbol instead to open the kit at that kind.
2. Choose *This workspace* or *Global* on top.
3. Click a kind. Its list opens in the preview.
4. Switch, add, change or remove there. It takes effect at once; what gives Snotra more room, your system asks you to confirm.
5. Click the line *File tree* to get the files back, or the line *Kit* to close the kit.

Beside a kind stands only what is an exception, such as *Off* or *Sandbox off here*. Where something needs a look, a warning triangle stands at the kind, and in its list at the entry itself, with the reason.

With the keyboard: `Tab` to a kind, `↑` and `↓` to the next one, `Enter` opens its list. At each start the kit is closed and you see your files.

### What each kind holds

| Kind | *This workspace* | *Global* |
| --- | --- | --- |
| [*Memory*](../../customising/memory/) | Whether the global memory is used here and whether Snotra remembers things on its own; the entries of this workspace | The entries for every workspace |
| [*Rules*](../../customising/rules/) | Whether the global rules are used here; the folder's [`AGENTS.md`](../../customising/project-instructions/) and rules | Your own `AGENTS.md` and rules |
| [*Skills*](../../customising/skills/) | Whether the global skills are used here; the skills of the folder | Your own skills and those that come with Snotra |
| *Files* | Folders and files outside this one that Snotra may use here | The same for every workspace, and the protected files |
| *Commands* | A switch each for Python and the shell; variables, programs and hosts | The Python version; variables, programs and hosts |
| *Web* | A switch each for searching and for reading pages; the search provider | |
| [*MCP servers*](../../customising/mcp-servers/) | A switch for each server, and how far it goes; servers only this workspace uses | Set up, change and remove servers |
| *Images* | A switch each for creating and for viewing | |
| *Earlier chats* | A switch each for the chats of this workspace and of others | |
| *Autonomy & safety* | Default mode, default model, sandbox, allowances and blocks | Allowances and blocks for every workspace, *Reset* |

### How the list of a workspace is built

Every list has the same order:

1. ***Switches for this workspace.***
2. **What belongs to this workspace alone,** without a switch: what stands there holds. When you no longer want it, take it out with the bin at its end.
3. ***Last changes*** — in *Memory*, *Rules* and *Skills*: what Snotra changed there, with *Undo*.

What is global stands in the list as one line that says how much there is; under *Commands*, the variables, the programs and the hosts have one each. *View* opens the global list. A lock instead of a switch means that it always holds.

## Folders and commands in the preview

[since 1.43] What Snotra may reach stands under *Files* and *Commands*, for this workspace or for every one.

- **Files.** *Grants of this workspace* starts with the folder itself, which always belongs to it. *Add folder* and *Add file* add one from outside, to read only at first.
- **Read only or Read & write.** The switch beside a folder or file sets how far Snotra may go there. Before it may write, the system's dialog asks; back to *Read only* takes effect at once. In a protected place, such as a folder with skills, the switch is locked. If a folder further up is set to *Read & write*, that decides, and the entry says so.
- **Protected files** stand under *Kit › Global › Files*. Snotra always asks before it reads one of these, whatever else is allowed. *Protect more files* adds a pattern of your own, such as `personal/**`, to the built-in ones.
- **The file tools** are named below the list of a workspace. *Switch off here* turns a group of them off in this workspace.
- **Python and Shell** are off in a new workspace. Switch them on under *Kit › Commands*, or wait until Snotra [asks for them](#when-snotra-needs-something-that-is-off-here); your system asks you to confirm.
- **Environment variables, programs with an allowance of their own and network for all commands** have a part each, with its own *Add …*. Variables hold for the shell and for Python. *Network for all commands* are the hosts every command and every Python script reaches without asking, whatever a program was allowed. Click the name of a program or a variable to change it.

## Web, MCP servers, images and chats in the preview

- **Web.** *Search the web* and *Read web pages* have a switch each. Under *Search provider* choose *Tavily* or *Perplexity* for this workspace; one without a key cannot be chosen. *Manage keys…* leads to [the keys](../../customising/built-in-tools/#web-search).
- **MCP servers.** Each server set up globally has a switch for this workspace. The switch at the end of its row sets how far it goes, see [Let an MCP server only read here](#let-an-mcp-server-only-read-here). *Show … tools* unfolds its tools with a switch each. *Set up a server* below adds one that only this workspace uses.
- **Images.** *Create images* and *View images* have a switch each. *Image model* leads to the setting for it.
- **Earlier chats.** *Search chats of this workspace* and *Read chats of other workspaces* have a switch each; the second is off in a new workspace, and Snotra asks before every read. Below them stand the newest chats; click one to open it.

## Choose the mode and the sandbox here

[since 1.43] *Kit › Autonomy & safety* holds what new chats in this workspace start with and what holds for every run:

- ***Default mode*** — the [mode](../../safety/choose-a-mode/) new chats here start in. The sentence below says what Snotra then does on its own and what it asks about; *In detail* unfolds a line for each kind of call. *Auto* asks first in the system dialog.
- ***Default model*** — see [the next section](#choose-the-model-new-chats-start-with).
- ***Sandbox*** — on in every new workspace. The switch lets commands and Python here run with your full rights, after the system dialog; from then on the entry says *off, not isolated*, with a struck-through shield. See [Run commands in the sandbox](../../safety/sandbox/).
- ***Allowances and blocks of this workspace*** — what Snotra may do here without asking, and what it may never do. *Add rule* opens a dialog with the *Effect* (*Allow* or *Block*), what the rule is about (a risk class such as *Change*, or a single tool) and a *Path pattern* — `*` stays inside one folder, `**` also crosses subfolders, empty means all paths. An allowance is confirmed in the system dialog first. A remembered command — *Always allow* on a command's card — is listed here too. The bin removes a rule, and *Undo* brings it back; a remembered command cannot be brought back, so Snotra asks first.
- ***Session allowances*** — what you allowed for one chat, while there is any. *Revoke* ends one, *Revoke all* ends them all.

At the end the list says what the sandbox always does, whatever you choose.

*Kit › Global › Autonomy & safety* has the allowances and blocks for every workspace, and *Reset*: the sandbox everywhere, or all permissions. See [See and change what Snotra may do](../../safety/tools-and-security/).

## Choose the model new chats start with

[since 1.41] Without a choice of its own, a workspace starts new chats with the model you chose last.

1. Open *Kit › Autonomy & safety*.
2. Under *Default model*, pick one of the models you set up. *The one chosen last* is the first entry and the way back.

![Default model in the complete view of the kit: the rows Default mode, Default model with gpt-5, and Sandbox, below them Allowances and blocks. The menu of the row Default model is open: gpt-5-mini and gpt-5 from OpenAI, gpt-5 checked and focused, qwen3-coder from LM Studio, and As everywhere — new chats take the model you chose last.](screenshots/workspace-default-model.webp)

A model you choose in a chat still wins. If the model is later removed or no longer set up, the entry says so, and new chats take the model you chose last.

## Find what you need and switch it on

[since 1.43] You don't have to know which kind a thing belongs to. The field *What do you need here?* finds everything a workspace can have, by the words you would use: *appointments*, *spreadsheet*, *internet*.

1. Press `Cmd+J` / `Ctrl+J`, anywhere in the window — or choose *View › Add to This Workspace…*, or open the kit and click into the field. With the sidebar hidden, the field opens alone in a small dialog. In a [new workspace](../new-workspace/) the keys lead to the field of the welcome instead.
2. Type what you need. Small letters, missing accents and one slip of the finger don't matter. The best hit is on top, marked in blue; under its name it says which kind it belongs to and why it was found.
3. Press `Enter`. The hit is on, in this workspace only. `↑` `↓` choose another one first.
4. Type the next word, or press `Esc`: once empties the field, once more closes it.

What `Enter` does stands on the button of the hit:

| Button | What happens |
| --- | --- |
| *Switch on here* | It is on in this workspace. For commands and Python your system asks first. |
| *Set here* | A mode or a model becomes what new chats in this workspace start with. |
| *Add…* | Opens the dialog that adds a folder, a program, a host, a variable or a rule. A host you typed in full, such as `docs.example.com`, is filled in. |
| *Set up…* | Goes to where something is still missing, a key for the web search for example. |
| *Show* | Opens the kit at that place. |

`Enter` never switches anything off. What is on already says so, and nothing changes. To leave it out of this workspace, click *Switch off here* next to it.

**To take a change back**, click *Undo* on the hit. The changes you made since you opened the field also stand under it while it is empty, under *Just changed*.

*See everything* turns the small dialog into the [complete view](#what-the-view-shows). Under *Global* the field searches what is global and leads to its list; it switches nothing there.

## Set what applies in this workspace only

[since 1.43] What is global is on in every workspace. What you don't want here, you switch off here; every other workspace keeps it.

- **The global memory, rules and skills** are used as a whole or not at all: *Use the global memory*, *Use the global rules*, *Use the global skills*. A single global rule or skill cannot be switched off for one workspace. Take it out of the global list, and put it into the workspaces that want it.
- **A tool or an MCP server** has a switch of its own.
- **Python, the shell and the chats of other workspaces** go the other way: they are off until a workspace switches them on.
- **What always holds** are the global grants, blocks and protected files. They have a lock instead of a switch.

A [new workspace](../new-workspace/) starts with the switches of the one you used last.

### Let an MCP server only read here

[since 1.43] Under *Kit › MCP servers*, set the switch at the end of the server's row to *Read only*. Only its tools that read are left; the others are off here, and so is every tool the server adds later that may change something. *Read & write* brings them back.

The switch only takes away. What you switched off for a single tool stays off, and Snotra asks before the calls that are left just as it did before — in *Auto*, that means not at all.

**Which tools read** Snotra tells by the name: it starts with a word such as `get`, `list` or `search` — the server's or product's own name may stand before it, as in `jira_get_issue` — and no other word in it could mean a change. In doubt a tool counts as changing something. *Show … tools* lists them all. If Snotra is wrong about one, switch it on under *May change something*; from then on it says *You said it only reads*. Switching it off takes that back. When you change the server's command or address, what you said about its tools is forgotten, and *Read only* stays.

The name is the server's own word. Switch a server you don't trust off, rather than to *Read only*.

You can also choose it from the chat, on the [card that asks before a call](../../safety/approve-a-request/#let-the-server-only-read-from-now-on), or type *read only* after the server's name into the field on top of the kit.

### When Snotra needs something that is off here

[since 1.43] When the work in a chat needs a tool or an MCP server that is off in this workspace, Snotra shows a card in the chat, *Run Python is off here* for example. This is also how Python and the shell come into a workspace the first time. The card says what a built-in tool does, and whether it *asks first* or *goes online*. You decide:

- ***Switch on here*** switches it on for this whole workspace, also for its other chats. Snotra carries on with it right away. An MCP server you had set to *Read only* comes back that way, and the card says so. For shell commands and Python the system dialog asks first; if you decline there, it stays off and the card waits for your answer.
- ***Continue without*** leaves it off, and so does `Esc`. Snotra does not ask for it again in this chat, not even after a restart.

Once you have decided, the card folds to one line. After *Switch on here*, *Undo* stands beside it and switches the thing off here again.

Nothing is switched on without your click: not in *Auto*, not through a rule, and not because a file or a web page says so. A [sub-agent](../../chatting/delegate-tasks/) cannot ask for it. Each call is then checked and asked for as always. A skill that is not used gets [a card for one chat](../../customising/skills/#when-the-model-suggests-switching-something-on) instead.

## Add something to this workspace

[since 1.43] *Add …* stands at the end of the list it adds to, also of an empty one. Under *This workspace* what you add holds only here, under *Global* everywhere.

| Button | Kind | What it adds |
| --- | --- | --- |
| *Add an entry* | *Memory* | Something Snotra should know. |
| *Add rule*, *Create AGENTS.md* | *Rules* | A new file; it opens in the preview, to be written. |
| *Add skill* | *Skills* | A new skill. One that lies in the folder already stands under *Not used*, with *Add*. |
| *Add folder*, *Add file* | *Files* | Picked in the system dialog, to read only at first. |
| *Add variable* | *Commands* | See [Set environment variables for this workspace](#set-environment-variables-for-this-workspace). |
| *Add program* | *Commands* | Opens the program dialog of the [sandbox](../../safety/sandbox/). |
| *Add host* | *Commands* | A host, such as `api.example.com`, that commands and Python reach without asking. |
| *Set up a server* | *MCP servers* | Opens the [dialog of a new server](../../customising/mcp-servers/#add-a-server). |
| *Add rule* | *Autonomy & safety* | An [allowance or a block](#choose-the-mode-and-the-sandbox-here). |

![The kind Files in the complete view of the kit: In this folder with the path of the folder and the rows Read & search, Write and Other tools; below it Outside this folder, None. Snotra asks before it reaches outside this folder, with the button Add folder… at its right. The button's menu is open, the keyboard on its first item: Folder to read…, Snotra reads in it without asking, and Folder to write…, Snotra reads and changes files in it without asking.](screenshots/workspace-add-menu.webp)

Programs and hosts can only be added where commands run in a sandbox. Without one there is nothing to give more room to.

## Remove something or make it available everywhere

[since 1.43] The signs at the end of an entry say what you can do with it:

- **The bin** takes it away. For a rule, an `AGENTS.md` or a skill of the folder Snotra asks what you mean: *Stop using it* leaves the file where it is — it then stands under *Not used* —, *Move to the trash* removes it for everyone who uses the folder. A folder or a host is asked about again from then on; a program runs in the sandbox like any other.
- **The globe** makes it global: *Allow in every workspace*, for a variable *Set for every workspace*, for a skill *Make available everywhere*. Snotra asks before a folder, a program, a host, a variable or a skill goes to every workspace. A skill moves from the folder to `~/.snotra/skills`.
- **The house**, in a global list, is the way back: *Allow in this workspace only*. Snotra asks first, because no other workspace has the entry any more. This one keeps it as it was.

For what belongs to this workspace, *Undo* brings it back; what holds in every workspace, Snotra asks about before it goes.

![The ⋯ menu of the program git in the complete view of the kit: Edit…, Change hosts, folders, keys and variables; Remove, The program runs in the sandbox like any other again; and Make available everywhere. The keyboard is on the last one. Behind the menu the program curl, below it Hosts commands may reach with gitlab.example.com.](screenshots/workspace-promote.webp)

Making something global needs encrypted storage, as every permission does. Without it Snotra says so, and nothing moves.

## Use another Python interpreter here

[since 1.41] A project with its own virtual environment can run Python with it, while every other workspace keeps the *Python version* from *Kit › Global › Commands*.

1. Open *Kit › Commands*. Python has to be on.
2. Click *Choose another interpreter…* beside *Python*.
3. Enter the path. Start it with `./` for one inside this folder — `./.venv/bin/python`, say. A full path, or a program name such as `python3.12`, works too.
4. Click *Save*.

![The dialog Python interpreter for garden-planner: the line that Python in this workspace runs with this interpreter while every other workspace keeps its own, the field Interpreter with ./.venv/bin/python typed in, the hint to start with ./ for one inside the folder, and the buttons Cancel and Save.](screenshots/workspace-interpreter.webp)

Snotra checks it at once: the entry shows the path with its version, or a warning when it cannot be started. A path with `./` may not lead out of the folder; the dialog says so under the field and stays open. *Use the global one again* takes the choice back.

## Set environment variables for this workspace

[since 1.41] A variable every command and every Python run in this workspace needs — a `LANG`, a `GOFLAGS`, a build cache — stands under *Environment variables*. The commands stay simple, so a program with an allowance of its own keeps it.

1. Open *Kit › Commands* and click *Add variable*.
2. Type the name, such as `CACHE_DIR`, and the value, such as `./.cache/build`. A value that starts with `./` means this folder; a folder it names is created before the run.
3. Click *Save* and confirm in the system dialog, which names the variable with its value.

![The dialog Add an environment variable: the line that it is for every command and Python run in garden-planner while other workspaces keep theirs, the field Name with CACHE_DIR, the field Value with ./.cache/build, the hint that ./ means the project folder and nothing is expanded, and the buttons Cancel and Save.](screenshots/workspace-environment.webp)

Click the name of a variable to change it. Variables for every workspace stand under *Kit › Global › Commands* and hold here as well. Where both set the same name, the run gets this workspace's value: its entry says *replaces the usual value*, the global one *replaced here*. A variable on a [program allowance](../../safety/sandbox/#point-a-program-at-a-path) still wins over both for runs of that program.

![The environment variables in the complete view of the kit: CACHE_DIR with ./.cache/build, set, and LANG with de_DE.UTF-8, replaces the usual value, both Only here; below them NO_COLOR with 1, set, and LANG with en_US.UTF-8, replaced here, both As everywhere.](screenshots/workspace-environment-rows.webp)

Every approval card for a command or Python lists the variables under *Environment*. What is refused, and why, is on [Set environment variables for every run](../../safety/tools-and-security/#set-environment-variables-for-every-run).

## See what is different here, and tidy up

[since 1.43] A workspace collects things: a program for one afternoon, a server you tried once. *What is different here* sums up what this workspace has that others don't, in at most eight lines. It stands at the top of the [complete view](#what-the-view-shows) and under the empty field that `Cmd+J` / `Ctrl+J` opens.

1. Click *What is different here* to unfold it. *Different from everywhere* names the settings and what is off or only reads here, *Added here* what this workspace has on top.
2. Click a line to go to that kind.

When something was not used for a long time, an offer stands below it: *Not used here in the last 20 chats*, with everything it is about.

1. Take the tick away from what you want to keep.
2. Click *Put away*. What was on here only is off again, and an allowed program, host or folder is no longer allowed here. Nothing is deleted, and other workspaces keep what they have.
3. Changed your mind? *Undo* brings everything back as it was.

*Keep* leaves everything as it is. What you kept or unticked can come up again after 20 more chats at the earliest. Snotra never puts anything away by itself.

**Before you put something away:** a program, a host, a folder, shell commands and Python come back only after your system has asked you again, also with *Undo*. If you decline there, the thing stays put away and the page says so. *Undo* stands there until you close the page. After that, add it as you would anything else.

### What counts as not used

A thing is offered when it was at hand in each of the last 20 chats of this workspace and none of them used it. So something you added yesterday is not offered before it had 20 chats of its own. A refused call does not count as use; what a [sub-agent](../../chatting/delegate-tasks/) used does.

Snotra counts from version 1.43 on. Chats from before say nothing, so in the beginning there is no offer. For this, the list of your chats keeps the names of what a chat used and what it had at hand — encrypted like the rest, and only the names, not what was done with it: see [Files and folders](../../reference/files-and-folders/).

Some things are never offered, because Snotra cannot tell for sure or could not bring them back:

- **Memory and rules**, the mode, the model and environment variables. They work without a call that could be counted.
- **Hosts and folders, once a command or Python ran** in one of the 20 chats. What a command reached Snotra does not see for certain.
- **A program with a stored credential**, whose value would be gone, and one that is not installed.
- **What is on in every workspace**, and the skills inside the folder.

## Choose another sign

[since 1.43] Every workspace has a sign: an object — a globe, a bicycle, an anchor — on a shape. It stands in the bar at the left edge, next to the folder's name in the title bar, in the [list of workspaces](../switch-workspace/) and at the head of the complete view, so you see which workspace you are in before you read its name. Snotra gives a folder its sign the first time it sees it, and no two workspaces have the same one.

To choose another one:

1. Click the sign at the head of the [complete view](#what-the-view-shows). It carries a small pencil.
2. Choose an *Object*, a *Shape*, or both. The sign changes at once, everywhere in the window.
3. Close the choice with `Esc` or a click beside it.

![The choice of a sign open at the head of the workspace's kit: the shapes circle, arch, square, hexagon, tag and shield in one row, below them 24 objects such as a plant, a globe, a flag and a bicycle, the current shape and object in full blue. The object of another workspace is faded, and a line below says that another workspace already has the faded signs.](screenshots/workspace-sign.webp)

With the keyboard: `Enter` on the sign opens the choice, `Tab` moves between shapes and objects, and the arrow keys choose.

A faded one belongs to another workspace in the same combination. Choose a different shape first, and the object is free again.

## What the view shows

The complete view shows the whole kit of a workspace at once, in a dialog over the window. To open it, click the four squares on top of the bar at the left edge, choose the workspace in the list and click *Change kit*.

![The kit of the demo project in its dialog: in the header the workspace's sign, the folder's name and path and the close button; on top the line that glab is not installed on this computer, with the button Show; below it the line What is different here, which sums up what is off and what is only here. Then two columns, Knowledge and Tools & data, with a compartment and a drawn object for each kind. Commands has the blue words Only here: Run commands, 2 programs, 1 host, and glab: not installed; Images has Off here: Create images in a dashed edge. The columns go on further down; at the bottom the button Close.](screenshots/workspace-page.webp)

- **On top** stands one line per thing that is set up but does not work — a program that is no longer installed on this computer, an MCP server that could not be reached. *Show* and *Open setting* lead to it. When the folder brings a [setup list](../setup-list/), a line says when the workspace was set up from it, or how many of its requests are new.
- **Below it** every kind has its compartment, always at the same place. *Only here: …* in blue names what this workspace has of its own, *Off here: …* with a dashed edge what it leaves out, *Only reads here: …* the MCP servers set to *Read only*. *12 as everywhere* counts the rest.
- **Click a compartment** to see every single entry with its state, and ⋯ at the end of a row to change it: *Switch on here*, *Switch off here*, *Remove*, *Make available everywhere*. An arrow instead of ⋯ leads to the global list the entry stands in.

![The kind Web, opened: on top All kinds, then the telescope, the name, the marks asks first and goes online and the button Set up…. Below them the rows Search the web, key missing, Search provider, and Read web pages, on. The menu of the first row is open under its ⋯ button: Switch off here.](screenshots/workspace-row-menu.webp)

With the keyboard: `Tab` moves to a compartment, the arrow keys move between them, and `Enter` opens one. `Esc` closes the dialog.

## What happens

- What you change under *This workspace* applies to the open folder, from the next message on. Every other workspace stays as it is.
- The [list of workspaces](../switch-workspace/) counts what does not work for every folder you opened: *ready* when there is nothing, *1 missing* when there is one thing.
- *Show welcome* at the foot of the complete view brings back the welcome with its suggestions for this folder: see [Set up a new workspace](../new-workspace/).
- [since 1.43] When you come from an earlier version, every workspace you know keeps exactly what was on there. See [Where the old settings went](../../customising/settings/#where-the-old-settings-went).

## If it doesn't work

- **Nothing is offered to put away.** Either fewer than 20 chats were counted in this workspace since 1.43, or everything that can be offered was used. See [What counts as not used](#what-counts-as-not-used).
- **There is no *Change kit* in the list of workspaces.** The folder of the chosen workspace is missing. Choose another one, or *Find…* to say where it is now.
- **A program says *Not installed on this computer* although it is there.** The allowance names the program by its file. If it was reinstalled somewhere else — another Homebrew prefix, a new version folder — remove the entry and add the program again.
- **There is no *Add program* or *Add host*.** Commands do not run in a sandbox on this computer, or not yet: see [the sandbox](../../safety/sandbox/).
- **A switch says *Switched off earlier*.** The rules, the memory or the `AGENTS.md` of this workspace were switched off in an earlier version. Once it is on again, this switch goes.
- **A switch goes back by itself.** You declined the system dialog for Python or shell commands. Switch it on again and confirm.
- **Snotra says it needs encrypted storage.** This computer cannot encrypt a permission right now. See [Keychain and storage](../../troubleshooting/keychain-and-storage/).
