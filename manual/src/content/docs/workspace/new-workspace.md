---
title: Set up a new workspace
description: Open a folder for the first time, and Snotra welcomes you with what already works there and with suggestions for this folder. Enter with what fits, set it up like another workspace, or just start.
sidebar:
  order: 10
---

[since 1.42] A folder you open for the first time becomes a workspace right away: everything that is [global](../workspace-page/) works there without any setup. The welcome in the middle says so, and suggests what fits this folder in addition. One look and one click are enough. [since 1.43]

![The welcome of the workspace garden-planner in the middle of the window: its sign with a pencil to change it, the line New workspace with the path, the title How Snotra would set up garden-planner, and the sentence that the switches are the ones of garden-2026. Two rows follow: Work with Word files, ticked, with the reason Skill docx, 2 Word files in the folder; and Read garden-photos, not ticked, because AGENTS.md points there and it is outside this folder. Below, a line with what is already there and one with what is off here, Search the web, the field Anything missing? with the button See everything, and the buttons Enter with one thing, Just start and Set up like….](screenshots/workspace-welcome.webp)

## Steps

1. Click the plus in the bar at the left edge and choose the folder.
2. Look at the rows, at most three. Each says what it is good for and what Snotra saw. Untick what you don't want.
3. If something is missing, type what you need into the field ***Anything missing?*** — *calendar*, for example — and press `Return`. It becomes one more row with a tick. A folder, a program, a host or a variable you add with *Add…* applies at once. `Cmd+J` / `Ctrl+J` puts you into the field.
4. Click ***Enter with 3 things***; the button counts your ticks. When a folder outside this one is among them, the system asks you to confirm it.

Nothing changes before you enter, and nothing here is a must. *Just start*, a file in the tree or a question in the chat take you past the welcome at any time; what is missing you can add later.

The sign in front of the title is the workspace's own. Click it to pick another one: see [Choose another sign](../switch-workspace/#choose-another-sign).

## What a new workspace starts with

[since 1.43] A new workspace starts with the switches of the one you used last: whether it uses the global memory, rules and skills, which tools and MCP servers are on, which provider it searches with. The welcome names it: *The switches are the ones of garden-2026.*

Three things don't come along, however the last workspace was set:

- **Python and the shell are off.** Snotra [asks for them on a card](../workspace-page/#when-snotra-needs-something-that-is-off-here) when the work needs them.
- **The chats of other workspaces are off**, in the same way.
- **The sandbox is on.** You can only switch it off afterwards, in the workspace's kit.

## Changed your mind?

After you entered, a line at the top of the sidebar leads *Back to the selection*. [since 1.43] The same rows are there with the same ticks. Tick or untick, and enter again: Snotra adds what is new and takes back what lost its tick. *Leave it as it is* changes nothing.

The line stays until your first message. It also goes when you open another folder or close it with its cross. After that, change things in the [workspace's kit](../workspace-page/).

If you say no to the system's question, you enter without that one thing, everything else comes along, and the line says what stayed out.

## What Snotra suggests

| Snotra sees | It suggests |
| ----------- | ----------- |
| The folder is in a shared OneDrive library | *Ask before every step* — the mode *Always ask*, since others see every change |
| A `.gitlab-ci.yml`, and an MCP server for GitLab that is set up but not on here | Work with that server |
| Word, Excel, PowerPoint or PDF files, and a skill of yours for them that is off | Work with these files — the skill switched on here |
| `AGENTS.md` names a folder outside this one | Read that folder — never ticked for you |

Three suggestions are shown, in the order of this table; of several kinds of files, the one with the most files comes first. The rest waits behind *2 more suggestions*, without a tick.

The suggestions come from fixed rules, not from the model: they cost nothing, and nothing about the folder leaves your computer. Snotra looks at file names and at the paths in `AGENTS.md`, nothing else.

## Set it up like another workspace

When another workspace of yours has something of its own, *Set up like…* stands next to the buttons of the welcome.

![The dialog Set up garden-planner like garden-2026? Comes over · 3: Switch on "Run commands" here, which the system asks about separately, Leave out "Search the web" here and Always ask as the default mode, all ticked. To grant · 3, none ticked: Connection to api.open-meteo.com, Program curl with api.open-meteo.com, Read a path ending in garden-photos, outside this folder. Not copied · 1: Sandbox off, which you switch off per workspace yourself. At the bottom the note that this is a copy, and the buttons Cancel and Take over 3.](screenshots/set-up-like.webp)

1. Click *Set up like…* and pick the workspace.
2. Go through the list:
   - ***Comes over*** — what that workspace switched on or left out for itself, its settings, *Always ask*, and rules that block. Ticked for you.
   - ***To grant*** — connections, programs with their hosts, and folders outside. None is ticked: what one folder may do says nothing about the other, so you decide each.
   - ***Not copied*** — the sandbox switched off, *Auto*, rules that allow, environment variables, helper scripts, and what a program may do beyond its hosts. Set those up in the workspace's kit if you need them here.
3. Click ***Take over***. The system dialog names every connection, program and folder you ticked; confirm it there. What you take over here applies at once, before you enter.

It is a copy. What you change later in one workspace does not reach the other.

## What happens

- What comes along applies to this workspace only, and you change it any time under *This workspace* in the [kit](../workspace-page/#use-the-kit-in-the-sidebar). Every other workspace stays as it is.
- The welcome comes once per folder. To see it again, open the [kit](../workspace-page/#use-the-kit-in-the-sidebar) and click *Show welcome* at its foot — the suggestions then fit what the folder has by now.
- A folder that brings a [setup list](../setup-list/) shows that instead. A folder you moved can [bring its setup along](../moved-folder/).

## If it doesn't work

- **No welcome appears.** The folder is not new to Snotra: it was in the list of recent folders, has chats, or something is already set up for it. *Show welcome* at the foot of the kit brings it up.
- **There is no *Set up like…*.** No other workspace has anything of its own yet, or its folder is gone. A folder that is gone is not copied but [carried over](../moved-folder/).
- **A skill is not suggested.** Snotra goes by the skill's name — `docx`, `company-word-template` — and suggests only one that is off here. Any other skill you find with the field *Anything missing?*.
