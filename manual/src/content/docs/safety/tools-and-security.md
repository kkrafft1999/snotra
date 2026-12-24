---
title: See and change what Snotra may do
description: Settings › All workspaces › Autonomy shows, for the open folder, which tools Snotra has, when it asks, and where it may act — and lets you change it.
sidebar:
  order: 4
---

One page in the settings shows everything that decides a tool call in the open folder: which tools Snotra has, whether it asks first, and where or what exactly it may touch. It is worked out from the same rules that decide every call, so it cannot show something different from what happens.

## Open the page

Open the settings — *Snotra Agent › Settings…* on macOS, *View › Settings…* on Windows and Linux, or `Cmd+,` / `Ctrl+,` — and choose *Autonomy* under *All workspaces*. [since 1.26] Until 1.25 this page was called *Tools & security*. The link at the bottom of the mode menu in the chat leads there as well.

[since 1.42] The page holds what applies in every workspace. What one workspace has of its own — its default mode, its sandbox and the rules only for it — is set on its [workspace page](../../workspace/workspace-page/). The sandbox, the programs with more room and the hosts kept open for every workspace have a page of their own next to it, *Settings › All workspaces › Security*: see [Run commands in the sandbox](../sandbox/#set-up-the-sandbox).

![Settings › All workspaces › Autonomy for the folder garden-planner: at the top a summary — reads without asking, asks before changing a file, asks before every command (in the sandbox), asks before using the web or MCP — a line with about how many tokens of context the tools that are on take, and the line that its default mode, its sandbox and its own rules are set on the workspace page, with the button Open workspace page. Below, the rows Read (Runs), Read sensitive data, Change and Overwrite with no way back (each Asks).](screenshots/tools-and-security.webp)

## What it shows

- **At the top**, the folder it applies to and one sentence that sums up what Snotra does there. [since 1.42] Below it, a line says that the folder's default mode, its sandbox and the rules only for it are set on the workspace page; *Open workspace page* opens it. How the default mode works is on [Choose a mode](../choose-a-mode/#the-folders-default-mode).
- [since 1.27.2] **What the tools cost.** Under that sentence, one line says about how many tokens of context the tools that are on take in every request. Each row adds the figure for its tools to its count, and each tool shows its own figure next to its switch — also while it is off, so you see what switching it on would add. The figures are estimates from the length of each tool's description and parameters; the exact count depends on the model. An MCP tool that is only known by name shows *tokens unknown* until its server has connected.
- **Six rows**, one per risk class — *Read*, *Read sensitive data*, *Change*, *Overwrite with no way back*, *Execute*, *External services*. Each says how many tools it has, why it behaves as it does, and whether its calls *Run*, *Ask* or are *Off*.
- **An opened row** answers three questions: May Snotra do this (the tools, each with its switch)? Does it ask first (the mode, your allowances, remembered commands, session allowances)? And where or what exactly (the folders, the sensitive patterns, your blocks, what leaves your computer)? [since 1.26] In the row *Execute*, the third question is one line with the state of the sandbox in the open folder — *Isolated in the sandbox* with how many programs and hosts have more room, or *Not isolated* in amber. [since 1.42] Its button *Open workspace page* leads to where the sandbox of the folder is set.
- [since 1.42] **What only this workspace has.** A rule or a remembered command that applies only in the open workspace is listed in its row as well, tagged *only this workspace*. Instead of a trash button it has *On its page*, which opens the workspace page at that entry.
- **At the bottom**, the *Session allowances* still in force and *Reset all permissions*.

Everything on this page takes effect at once. Anything that loosens protection is confirmed in a dialog of the operating system first.

## Switch a tool on or off

Open the row and use the tool's switch. Two tools are off until you switch them on, both in the row *Execute*: *Allow shell commands* and *Allow Python execution*. Read what they can do first: [Run commands in the sandbox](../sandbox/).

Every tool that is on sends its description with each request, whether the model uses it or not. To keep the context small — for a local model with a small context window, say — switch off the tools you don't need. [since 1.27.2] The figure next to each switch shows what you save.

### As everywhere, only here, off here

[since 1.41] These switches are the base kit: they apply in every workspace. A single workspace can differ from them on its [workspace page](../../workspace/workspace-page/#set-what-applies-in-this-workspace-only):

- ***As everywhere*** — the switch decides, in this workspace as in every other.
- ***Only here*** — off here, but switched on for that one workspace.
- ***Off here*** — on here, but left out of that one workspace. A call to it is refused there. [since 1.43] Snotra can [ask you for it on a card](../../workspace/workspace-page/#when-snotra-needs-something-that-is-off-here); only your click switches it on.
- [since 1.43] ***Only reads here*** — an MCP server that keeps only its reading tools in that one workspace. See [Let an MCP server only read here](../../workspace/workspace-page/#let-an-mcp-server-only-read-here).

Where the open workspace differs, the tool's row says so under its switch — *Off here in garden-planner*, say, or *Only here in garden-planner*. The switch itself still shows the base kit.

## Set environment variables for every run

[since 1.41] Some projects need a variable in every command — a `LANG`, a `GOFLAGS`, a build's `CACHE_DIR`. Written in front of the command — `LANG=C make test` — it makes the line more than the program, and a [program with more room](../sandbox/#give-one-program-more-room) loses its allowance. Set it once instead, and every `shell_execute` and `run_python` run starts with it.

- **For one workspace:** on its [workspace page](../../workspace/workspace-page/#set-environment-variables-for-this-workspace), under *Commands › Environment variables*.
- **For all workspaces:** in *Settings › All workspaces › Security*, click *Add variable…* under *Environment variables*. Type the name and the value and click *Save*; the operating system asks you to confirm it.

[since 1.42] The settings list only the variables for all workspaces. A workspace's own are on its workspace page, where those for all workspaces are listed as well, marked *As everywhere*.

What a run gets, when the same name is set in more than one place:

1. a [program allowance's own variable](../sandbox/#point-a-program-at-a-path) or credential, for runs of that program;
2. the workspace's own value;
3. the value for all workspaces.

A value that starts with `./` means the project folder, and a folder it names is created before the run, as on an allowance. Nothing is expanded: `$HOME` stays as written. The values are not secret — they show in the settings, on the workspace page and on every approval card under *Environment*. A run picks them up for the folder it was started in; opening another folder while it waits or runs does not change them.

Names that decide how a program starts — `PATH`, `HOME`, the proxy settings, `LD_…`, `DYLD_…` — are refused, as on an allowance. So are names that make programs load code from where they point, or run a program they name: set here, they would reach every program with more room, with its token. That covers `NODE_OPTIONS`, `EDITOR`, `PAGER` and `GH_PAGER`, and four whole families with a few harmless names left open:

| Family | Still allowed |
| --- | --- |
| `PYTHON…` | `PYTHONUNBUFFERED`, `PYTHONIOENCODING`, `PYTHONUTF8`, `PYTHONDONTWRITEBYTECODE`, `PYTHONHASHSEED` |
| `npm_config_…` | `npm_config_cache`, `npm_config_loglevel`, `npm_config_fund`, `npm_config_update_notifier` |
| `XDG_…` | `XDG_CACHE_HOME` |
| `GIT_…` | `GIT_AUTHOR_NAME`, `GIT_AUTHOR_EMAIL`, `GIT_AUTHOR_DATE`, the same three for `GIT_COMMITTER_…`, `GIT_TERMINAL_PROMPT`, `GIT_OPTIONAL_LOCKS` |

Put such a variable on the one program's allowance instead.

## Block something

1. Open the row, for example *Change*, and click *Add a block…*. The form opens in place, with the risk class already chosen.
2. Choose whether it covers one tool or the whole risk class. [since 1.42] A block added here applies in every workspace.
3. Enter a path pattern: `*` stays inside one folder, `**` also crosses subfolders. `docs/**` covers everything under `docs`.
4. Click *Create rule*.

A block wins over everything, in every mode, *Auto* included. Deleting one again is confirmed in a system dialog.

[since 1.42] A block or an allowance for one workspace only is added on its [workspace page](../../workspace/workspace-page/), under *Settings › Allowances and blocks* there, with *Add rule…*, and removed there with *Remove* in the row's ⋯ menu. This page lists it in its row, tagged *only this workspace*, with *On its page* instead of a trash button.

## Allow something for good

In the rows *Read* and *Change*, *Allow for good…* opens the same form for an allowance: calls that match it no longer ask in *Smart* — [since 1.42] in every workspace; one for a single workspace is added on its workspace page, as a block is. The operating system asks you to confirm it with *Create allowance*. Everything else — sensitive files, overwriting with no way back, commands, external services — can only be allowed per call or, where the card offers it, for a session. A single command is remembered from its card instead: see [Answer an approval request](../approve-a-request/).

## Mark more files as sensitive

The row *Read sensitive data* lists the built-in patterns — `.env*`, `*.pem`, `*.key`, `id_*`, `credentials*`, `secrets*`, `*.p12`, `*.pfx`, `.netrc`, `.npmrc`, `.pypirc` and the folders `.ssh/`, `.aws/`, `.gnupg/`, `.kube/`. Under *Your own patterns*, type a pattern such as `personal/**` into *New sensitive path pattern* and click *Add*. Removing one of your patterns asks in a system dialog, because the files it covers can then reach the model without asking.

## Revoke an allowance or reset

- ***Session allowances*** lists every *Allow for this session* still in force, grouped by chat, with what it covers and when you gave it. Revoke them one by one or with *Revoke all*.
- ***Hosts kept open*** [since 1.22] — every host a connection card kept open *For this workspace* — are counted on the closed row *Execute*. [since 1.42] They are listed and closed on the folder's workspace page, under *Commands*, and so are the programs that have more room: see [Run commands in the sandbox](../sandbox/#keep-a-host-open).
- **What one workspace has of its own** [since 1.42] is removed on its [workspace page](../../workspace/workspace-page/#remove-something-or-make-it-available-everywhere): its rules, hosts and program allowances one by one, with *Remove* in the row's ⋯ menu; its sandbox and its default mode are set back there under *Settings*. *Reset workspace rules* no longer exists.
- ***Reset all permissions*** deletes every rule, your own sensitive patterns, every program allowance, every host kept open and every session allowance, switches the sandbox back on everywhere — for new workspaces as well — and restores *Smart*, also as the default of every folder. It always asks in a system dialog that lists the protection that goes.

## If it doesn't work

- **The page says *No workspace open*.** It shows what applies in every folder until you open one. Rules for one workspace are added on its workspace page, which needs an open folder.
- **A rule has *On its page* instead of a trash button.** [since 1.42] It applies only in the open workspace. Click *On its page* and remove it there.
- **A row says *Off*.** No tool of that kind is switched on, or a block covers every path.
- **A variable you set does not reach a program.** A program allowance sets the same name itself and wins for that program, or the run was started in another workspace. The approval card lists what the run starts with.
- **The dialog refuses a variable name.** It decides how a program starts or makes it load code — see [Set environment variables for every run](#set-environment-variables-for-every-run).
- **The page says the permissions file was damaged or altered.** Snotra then runs in *Smart*, or in *Always ask* if that was set; allowances are discarded, blocks stay in force. Set up what you need again.
