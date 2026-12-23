---
title: Set up a new workspace
description: Open a folder for the first time, and Snotra welcomes you with what already works there and with suggestions for this folder. Take over what fits, set it up like another workspace, or just start.
sidebar:
  order: 10
---

[since 1.42] A folder you open for the first time becomes a workspace right away: everything you use in every folder — your *base kit* — works there without any setup. The welcome in the middle shows that, and suggests what fits this folder in addition.

![The welcome of the workspace garden-planner in the middle of the window, under the line New workspace. Already there: Files, Commands, Python and AGENTS.md as chips. Suggested for this folder · 2: Switch on the skill docx here, ticked, with the reason 2 Word files in the folder; Read a path ending in garden-photos, not ticked, with the reason that AGENTS.md points there and it is outside this folder. Below, the buttons Take over 1, Just start and Workspace page, and the line Set up like with the workspace garden-2026 and the button Choose….](screenshots/workspace-welcome.webp)

## Steps

1. Open the folder: click the folder's name above the file tree, then *Open folder…*.
2. Look at ***Suggested for this folder***. Each line says what Snotra saw. Tick what you want and untick what you don't.
3. Click ***Take over***. When a folder outside this one is among them, the system asks you to confirm it.
4. Click ***Just start***. The middle shows the folder's `README.md`, if it has one.

Nothing here is a must. *Just start*, a file in the tree or a question in the chat take you past the welcome at any time; what is missing you can add later.

## What Snotra suggests

| Snotra sees | It suggests |
| ----------- | ----------- |
| Word, Excel, PowerPoint or PDF files, and a skill of yours for them that is off | Switch the skill on here |
| A `.gitlab-ci.yml`, and an MCP server for GitLab that is set up but not on here | Switch the server on here |
| The folder is in a shared OneDrive library | *Always ask* as the default mode, since others see every change |
| `AGENTS.md` names a folder outside this one | Read that folder — never ticked for you |

The suggestions come from fixed rules, not from the model: they cost nothing, and nothing about the folder leaves your computer. Snotra looks at file names and at the paths in `AGENTS.md`, nothing else.

## Set it up like another workspace

When another workspace of yours has something of its own, the welcome ends with *Set up like*.

![The dialog Set up garden-planner like garden-2026? Comes over · 2: Leave out web_search here and Always ask as the default mode, both ticked. To grant · 3, none ticked: Connection to api.open-meteo.com, Program curl with api.open-meteo.com, Read a path ending in garden-photos, outside this folder. Not copied · 1: Sandbox off, which you switch off per workspace yourself. At the bottom the note that this is a copy, and the buttons Cancel and Take over 2.](screenshots/set-up-like.webp)

1. Pick the workspace and click *Choose…*.
2. Go through the list:
   - ***Comes over*** — what that workspace switched on or left out for itself, its settings, *Always ask*, and rules that block. Ticked for you.
   - ***To grant*** — connections, programs with their hosts, and folders outside. None is ticked: what one folder may do says nothing about the other, so you decide each.
   - ***Not copied*** — the sandbox switched off, *Auto*, rules that allow, environment variables, helper scripts, and what a program may do beyond its hosts. Set those up on the workspace page if you need them here.
3. Click ***Take over***. The system dialog names every connection, program and folder you ticked; confirm it there.

It is a copy. What you change later in one workspace does not reach the other.

## What happens

- What you take over applies to this workspace only. Every other workspace stays as it is.
- The welcome comes once per folder. To see it again, open the [workspace page](../workspace-page/) and click *Show welcome* — the suggestions then fit what the folder has by now.
- A folder that brings a [setup list](../setup-list/) shows that instead. A folder you moved can [bring its setup along](../moved-folder/).

## If it doesn't work

- **No welcome appears.** The folder is not new to Snotra: it was in the list of recent folders, has chats, or something is already set up for it. *Show welcome* on the workspace page brings it up.
- **There is no *Set up like*.** No other workspace has anything of its own yet, or its folder is gone. A folder that is gone is not copied but [carried over](../moved-folder/).
- **A skill is not suggested.** Snotra goes by the skill's name — `docx`, `company-word-template` — and suggests only one that is off here. Switch any other skill on on the workspace page.
