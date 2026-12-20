---
title: See what a workspace has
description: The workspace page lists everything Snotra can use in the open folder — data, tools, knowledge, connections and working mode — says what is missing, sets where tools, MCP servers and skills apply, and leads to the setting that changes the rest.
sidebar:
  order: 9
---

[since 1.41] A workspace is the open folder together with everything Snotra may use in it. The workspace page shows all of that in one place, in the middle column, with the chat beside it — so you can ask while you look ("What is this workspace still missing?").

![The workspace page of the demo project: on top the line that glab is not installed on this computer, below it a chip per area, then the areas Data and Tools. Tools is unfolded: the built-in groups Read & search, Write, Run, Web and Other marked Everywhere, the group Images marked Off here and off; each group row has a ⋯ button and an arrow at its end.](screenshots/workspace-page.webp)

## What you need

An open folder. Without one there is no workspace, and neither the menu entry nor the pill is shown.

## Steps

1. Open the page in one of two ways:
   - Click the folder's name at the top of the file tree and choose *Workspace page*.
   - Click the pill with the folder's name in the chat's input field, next to the model and the mode.
2. Read the top first. One line per thing that is set up but does not work — a program with more room that is no longer installed on this computer, an MCP server that could not be reached. *Open setting* goes to where it is fixed. When nothing is missing, the page says so.
3. Click an area's heading to unfold it, or a chip with its name to unfold it and go there. *Tools* is unfolded at first; folded, each area sums itself up in one line.
4. To change a row, click the arrow at its end: it opens the settings page that changes it, at the right section.

## Set what applies in this workspace only

[since 1.41] A built-in tool group, an MCP server or one of your own or the system skills can differ in this workspace from all the others. The settings stay the base kit — what every workspace starts with — and the workspace page changes this one workspace.

1. Unfold *Tools* or *Knowledge* and find the row.
2. Click ⋯ at the end of the row. The menu offers what changes it:
   - ***Off here*** — on everywhere, but left out of this workspace. A call to it is refused here, even if the model asks or a chat card tries to switch it on.
   - ***On here only*** — off in the settings, switched on for this workspace alone.
   - ***As everywhere*** — back to the base kit: an item you left out comes back on, an item you added goes off again.
3. Choose one. The row's chip changes at once, and the keyboard stays on the ⋯ button.

![The menu of the row Web on the workspace page, open under its ⋯ button: Off here, Leave every tool of the group out of this workspace. Above it the groups Read & search, Write and Run marked Everywhere; the menu covers part of the row below, the group Images, which is off.](screenshots/workspace-row-menu.webp)

A group row applies to all tools of its group. *Off here* leaves out every tool of the group; *As everywhere* puts all of them back to the base kit. A group that is partly on — *1 of 2 on* — can offer both *On here only*, for the tools that are off, and *Off here*.

Switching *Allow shell commands* or *Allow Python execution* on for a workspace asks first, in the same dialog as the switch in the settings. If you decline, nothing changes and the row says so.

What stays where it is: the programs with more room, the hosts and the folders have their own *this workspace* / *all workspaces* choice in the settings, and the skills inside the folder belong to it anyway. Their rows have only the arrow.

With the keyboard: `Tab` to ⋯, `Enter` or `↓` opens the menu, the arrow keys, `Home` and `End` move through it, `Enter` chooses, `Esc` closes it and goes back to the button.

## What happens

The page shows five areas:

| Area | What it lists |
| --- | --- |
| **Data** | The folder itself, and folders outside it that Snotra may read or write without asking. |
| **Tools** | The built-in tools by group, the Python interpreter, the [MCP servers](../../customising/mcp-servers/) and the programs with more room in the [sandbox](../../safety/sandbox/). |
| **Knowledge** | [Skills](../../customising/skills/), [rules](../../customising/rules/), [`AGENTS.md`](../../customising/project-instructions/) and the [memory](../../customising/memory/). |
| **Connections** | The hosts commands may reach without asking, and whether Snotra may read the chats of other workspaces. |
| **Working mode** | The [mode](../../safety/choose-a-mode/) new chats in this workspace start with, and whether the sandbox is on. |

Every row says where it applies and what state it is in:

- ***Everywhere*** — it holds in every workspace: a tool switched under *Settings › Tools › Autonomy*, an MCP server, a program or host you allowed for all workspaces, your own skills and rules.
- ***Only here*** — it belongs to this workspace: what you allowed *for this workspace*, a tool, server or skill switched *On here only*, the sandbox setting, the default mode, and the skills, rules, memory and `AGENTS.md` inside the folder.
- [since 1.41] ***Off here*** — on in every other workspace, left out of this one. The chip has a dashed edge and a struck-through pin.
- **The state** — *on*, *off*, *ready*, *not installed*, *key missing*, *connected* and the like. *1 of 2 on* means some tools of a group are switched off.

The folder menu at the top of the file tree counts the same top lines for every folder you opened: *ready* when there are none, *1 missing* when there is one — see [Open a folder](../../getting-started/open-a-folder/).

Apart from the ⋯ menu, the page only shows. It reads the settings again when you switch folders, when a permission or a skill changes, and when you switch the language. Opening a file in the tree takes its place, and `‹` in the header goes back to the file the page replaced.

## If it doesn't work

- **There is no *Workspace page* in the menu.** No folder is open. Open one first.
- **A program shows *not installed* although it is there.** The allowance names the program by its file. If it was reinstalled somewhere else — another Homebrew prefix, a new version folder — allow it again under *Settings › Tools › Security*.
- **A row has no ⋯.** Only built-in tool groups, MCP servers and your own and the system skills can differ per workspace. For a program, a host or a folder, choose *This workspace* where you allow it in the settings.
- **The row says *Nothing changed … switching it on was not confirmed*.** You declined the dialog for shell commands or Python. Choose *On here only* again and confirm it.
- **A line says *Part of this could not be read*.** One of the settings could not be read just then. Open the page again; if it stays, the settings page the rows lead to says more.
