---
title: See and change what Snotra may do
description: The list Autonomy & safety in the kit says what Snotra does on its own in a workspace and what it asks about, and holds your allowances and blocks. Tools are switched next to it.
sidebar:
  order: 4
---

What a tool call may do depends on three things: whether the tool is on in this workspace, the [mode](../choose-a-mode/) of the chat, and your allowances and blocks. [since 1.43] All of it is in the [kit](../../workspace/workspace-page/). In the workspace you switch things; under *Global* you look after what holds in every workspace.

## Open the list

In the kit, click *Autonomy & safety*. The link *What runs here and what asks* at the bottom of the mode menu in the chat leads there as well. Until 1.42 this was the page *Autonomy* in the settings.

![Settings › All workspaces › Autonomy for the folder garden-planner: at the top a summary — reads without asking, asks before changing a file, asks before every command (in the sandbox), asks before using the web or MCP — a line with about how many tokens of context the tools that are on take, and the line that its default mode, its sandbox and its own rules are set in the workspace's kit, with the button Change kit. Below, the rows Read (Runs), Read sensitive data, Change and Overwrite with no way back (each Asks).](screenshots/tools-and-security.webp)

## What it shows

- ***Default mode*** — the mode new chats start with here. Below it, one sentence says what Snotra does on its own and what it asks about. *In detail* unfolds a line for each of the six [risk classes](../why-snotra-asks/#six-kinds-of-risk): whether its calls *Run*, *Ask* or are *Off*, why, and what your allowances and blocks change. It comes from the same rules that decide every call, so it cannot show something different from what happens.
- ***Default model*** — the model new chats start with here.
- ***Sandbox*** — whether commands and Python run isolated: see [Run commands in the sandbox](../sandbox/).
- ***Global allowances and blocks hold here as well*** — a line with a lock that counts them; *View* shows them.
- ***Allowances and blocks of this workspace*** — remembered commands stand here too.
- ***Session allowances*** — what you allowed for one chat, as long as it holds.
- ***What the sandbox always does*** — what stays closed, what stays open, and how the sandbox stands on this computer.

Every change takes effect at once. What loosens protection is confirmed in a dialog of the operating system first.

## Switch a tool on or off

[since 1.43] A tool is switched for one workspace, in the list of its kind in the kit:

| Kind | What you switch there |
| --- | --- |
| *Files* | The tools that read, change and search files, by group, under *How Snotra works with files* |
| *Commands* | *Shell* and *Python* |
| *Web* | *Search the web* and *Read web pages* |
| *MCP servers* | Each server, and whether it may only read |
| *Images* | *Create images* and *View images* |
| *Earlier chats* | *Search chats of this workspace* and *Read chats of other workspaces* |

A new workspace starts with the switches of the one you used last. *Shell*, *Python* and *Read chats of other workspaces* are the exception: they are always off until you switch them on. Read what commands can do first: [Run commands in the sandbox](../sandbox/).

If Snotra needs something that is off here, it asks on a card in the chat: *Switch on here* or *Continue without*. Without an answer, nothing is switched on.

Every tool that is on sends its description with each request, whether the model uses it or not. To keep the context small — for a local model with a small context window, say — switch off the tools you don't need.

## Set environment variables for every run

[since 1.41] Some projects need a variable in every command — a `LANG`, a `GOFLAGS`, a build's `CACHE_DIR`. Written in front of the command — `LANG=C make test` — it makes the line more than the program, and a [program with an allowance](../sandbox/#give-one-program-more-room) loses it. Set the variable once instead, and every `shell_execute` and `run_python` run starts with it.

1. Click *Add variable* under *Environment variables* — in *Kit › Commands* for this workspace, in *Kit › Global › Commands* for every one.
2. Type the name and the value and click *Save*.
3. The operating system asks you to confirm it.

What a run gets, when the same name is set in more than one place:

1. a [program allowance's own variable](../sandbox/#point-a-program-at-a-path) or credential, for runs of that program;
2. the workspace's own value;
3. the value for all workspaces.

A value that starts with `./` means the project folder, and a folder it names is created before the run, as on an allowance. Nothing is expanded: `$HOME` stays as written. The values are not secret — they show in the kit and on every approval card under *Environment*. A run picks them up for the folder it was started in; opening another folder while it waits or runs does not change them.

Names that decide how a program starts — `PATH`, `HOME`, the proxy settings, `LD_…`, `DYLD_…` — are refused, as on an allowance. So are names that make programs load code from where they point, or run a program they name: set here, they would reach every program with more room, with its token. That covers `NODE_OPTIONS`, `EDITOR`, `PAGER` and `GH_PAGER`, and four whole families with a few harmless names left open:

| Family | Still allowed |
| --- | --- |
| `PYTHON…` | `PYTHONUNBUFFERED`, `PYTHONIOENCODING`, `PYTHONUTF8`, `PYTHONDONTWRITEBYTECODE`, `PYTHONHASHSEED` |
| `npm_config_…` | `npm_config_cache`, `npm_config_loglevel`, `npm_config_fund`, `npm_config_update_notifier` |
| `XDG_…` | `XDG_CACHE_HOME` |
| `GIT_…` | `GIT_AUTHOR_NAME`, `GIT_AUTHOR_EMAIL`, `GIT_AUTHOR_DATE`, the same three for `GIT_COMMITTER_…`, `GIT_TERMINAL_PROMPT`, `GIT_OPTIONAL_LOCKS` |

Put such a variable on the one program's allowance instead.

## Block or allow something for good

1. In *Kit › Autonomy & safety*, click *Add rule*. For a rule in every workspace, do it in *Kit › Global › Autonomy & safety*.
2. Under *Effect*, choose *Block* or *Allow*.
3. Under *Subject*, choose a whole *Risk class* or *A single tool*, and below it which one.
4. Under *Path pattern*, say where it applies: `*` stays inside one folder, `**` also crosses subfolders. `docs/**` covers everything under `docs`; empty means all paths.
5. Click *Create rule*.

**A block** wins over everything, in every mode, *Auto* included.

**An allowance** is possible for reading and changing only: calls that match it no longer ask in *Smart*. The operating system asks you to confirm it with *Create allowance*. Everything else — sensitive files, overwriting with no way back, commands, external services — can only be allowed per call or, where the card offers it, for a session. A single command is remembered from its card instead: see [Answer an approval request](../approve-a-request/).

The bin in a rule's row removes it. Removing a block is confirmed in a system dialog.

## Protect more files

[since 1.43] *Kit › Global › Files* lists under *Protected files* what counts as sensitive in every workspace. Snotra asks before it reads one of them, except in *Auto*. *Always protected* are `.env*`, `*.pem`, `*.key`, `id_*`, `credentials*`, `secrets*`, `*.p12`, `*.pfx`, `.netrc`, `.npmrc`, `.pypirc` and the folders `.ssh/`, `.aws/`, `.gnupg/`, `.kube/`.

For files of your own, click *Protect more files*, type a pattern such as `personal/**` and click *Add*. Removing one of your patterns asks in a system dialog, because the files it covers can then reach the model without asking.

## Revoke an allowance or reset

- ***Session allowances***, in *Kit › Autonomy & safety*, lists every *Allow for this session* still in force, with its chat, what it covers and when you gave it. *Revoke* ends one, *Revoke all* ends them all.
- **Something you allowed for good** goes with the bin in its row: rules under *Autonomy & safety*, programs and hosts under *Commands*, folders under *Files* — in the workspace's kit or under *Global*.
- ***Reset all permissions***, in *Kit › Global › Autonomy & safety*, deletes every rule, your own protected files, every program allowance, host, folder and environment variable you set up, and every session allowance; it switches the sandbox back on in every workspace, and makes *Smart* the default mode of each again. It always asks in a system dialog that lists the protection that goes.

## If it doesn't work

- **A line under *In detail* says *Off*.** No tool of that kind is on here, or a block covers every path.
- **There is no list for the workspace.** No folder is open. The kit then shows only what is global.
- **A variable you set does not reach a program.** A program allowance sets the same name itself and wins for that program, or the run was started in another workspace. The approval card lists what the run starts with.
- **The dialog refuses a variable name.** It decides how a program starts or makes it load code — see [Set environment variables for every run](#set-environment-variables-for-every-run).
- **The list says the permissions file was damaged or altered.** Snotra then runs in *Smart*, or in *Always ask* if that was set; allowances are discarded, blocks stay in force. Set up what you need again.
