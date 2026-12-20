---
title: See what a workspace has
description: The workspace page lists everything Snotra can use in the open folder — data, tools, knowledge, connections and working mode — says what is missing, and leads to the setting that changes each part.
sidebar:
  order: 9
---

[since 1.41] A workspace is the open folder together with everything Snotra may use in it. The workspace page shows all of that in one place, in the middle column, with the chat beside it — so you can ask while you look ("What is this workspace still missing?").

![The workspace page of the demo project: on top the line that glab is not installed on this computer, below it a chip per area, then the five areas Data, Tools, Knowledge, Connections and Working mode, Connections unfolded with a host marked Only here and reading other workspaces' chats marked Everywhere.](screenshots/workspace-page.webp)

## What you need

An open folder. Without one there is no workspace, and neither the menu entry nor the pill is shown.

## Steps

1. Open the page in one of two ways:
   - Click the folder's name at the top of the file tree and choose *Workspace page*.
   - Click the pill with the folder's name in the chat's input field, next to the model and the mode.
2. Read the top first. One line per thing that is set up but does not work — a program with more room that is no longer installed on this computer, an MCP server that could not be reached. *Open setting* goes to where it is fixed. When nothing is missing, the page says so.
3. Click an area's heading to unfold it, or a chip with its name to unfold it and go there. *Tools* is unfolded at first; folded, each area sums itself up in one line.
4. To change a row, click the arrow at its end: it opens the settings page that changes it today, at the right section.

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
- ***Only here*** — it belongs to this workspace: what you allowed *for this workspace*, the sandbox setting, the default mode, and the skills, rules, memory and `AGENTS.md` inside the folder.
- **The state** — *on*, *off*, *ready*, *not installed*, *key missing*, *connected* and the like. *1 of 2 on* means some tools of a group are switched off.

The folder menu at the top of the file tree counts the same top lines for every folder you opened: *ready* when there are none, *1 missing* when there is one — see [Open a folder](../../getting-started/open-a-folder/).

The page only shows; it changes nothing. It reads the settings again when you switch folders, when a permission or a skill changes, and when you switch the language. Opening a file in the tree takes its place, and `‹` in the header goes back to the file the page replaced.

## If it doesn't work

- **There is no *Workspace page* in the menu.** No folder is open. Open one first.
- **A program shows *not installed* although it is there.** The allowance names the program by its file. If it was reinstalled somewhere else — another Homebrew prefix, a new version folder — allow it again under *Settings › Tools › Security*.
- **A line says *Part of this could not be read*.** One of the settings could not be read just then. Open the page again; if it stays, the settings page the rows lead to says more.
