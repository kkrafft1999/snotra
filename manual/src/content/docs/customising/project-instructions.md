---
title: Give a project its instructions
description: Write down in an AGENTS.md how work is done in a project, and Snotra follows it in every chat there.
sidebar:
  order: 3
---

Every project has its own way of working: which package manager, which command runs the tests, which folders are off limits, how commit messages look. Write it into a file called `AGENTS.md`, and Snotra follows it in every chat in that folder — without you having to say it again.

## What you need

A text file named `AGENTS.md`. Many repositories already have one; Snotra uses it as it is.

## Steps

1. Create `AGENTS.md` directly in the project folder — at the top, not in a subfolder. You can do that in the tree with *New File…*, or ask Snotra to write it.
2. Write down, in plain words or as a list, what the model should know and keep to. For example:

   ```md
   # Garden Planner

   - Plants and beds live in plants.csv and beds.json; never rename their columns.
   - Run the calendar with `node src/calendar.js`.
   - Dates are written as YYYY-MM-DD.
   ```

3. Save it. The next message already uses it.

For instructions that apply in **every** folder, put an `AGENTS.md` into `~/.snotra/` in your home folder. Snotra also still reads `~/.agents/AGENTS.md`, the older place.

## What happens

- Snotra reads up to three files with every message: the project's `AGENTS.md`, then `~/.snotra/AGENTS.md`, then `~/.agents/AGENTS.md`. All that exist apply together; none replaces another.
- Changes take effect with the next message, without a restart.
- Each file contributes up to 20,000 characters; a longer one is cut visibly, not dropped. The breakdown behind the token count in the input field lists what each file costs — see [Write a message](../../chatting/write-a-message/#see-what-a-request-costs).
- Before a file goes to the provider, Snotra leaves it out if it contains one of your own keys, and masks credentials such as tokens or `password = …`.
- *Settings › All workspaces › Knowledge › AGENTS.md* lists the files Snotra found, with their size and *Open*, which opens a file in your editor.

## Instructions in the preview

[since 1.43] Click *Instructions* in the [kit in the sidebar](../../workspace/workspace-page/#use-the-kit-in-the-sidebar), then *Instructions of this workspace* or *Global instructions*. The preview lists the files, each with its first line.

- **Switch.** Each file has its own switch. A global file you switch off is off in every workspace.
- **Edit.** Click a name to open the file.
- **Add.** Where there is no file yet, *Create AGENTS.md* makes one and opens it — in the folder, or in `~/.snotra/`.
- **Delete.** The bin moves the file to the trash, after asking.
- **Leave all out here.** *Turn off all instructions in this workspace*, below the list, does that for the folder's file and yours.

## When Snotra adds to it

[since 1.30] Ask Snotra to remember something for *Every tool here*, and it goes into the project's `AGENTS.md` — the file other coding tools read too, and which is usually shared with the team. Snotra writes only into a section of its own at the end, *Added by Snotra*, and creates the file if there is none; what you wrote above it stays as it is. See [Let Snotra remember](../memory/).

Any other change Snotra makes to the file asks first, in every mode, *Auto* included; a command such as `git pull` that changed it is followed by a card with *Keep* and *Reset*. See [Answer an approval request](../../safety/approve-a-request/#a-file-snotra-reads-in-every-chat).

## Instructions from a folder you did not write

An `AGENTS.md` is meant to change how the model behaves — so when you open someone else's folder, you take on its instructions too. To work in a folder without them, switch off *Send AGENTS.md* under *Settings › All workspaces › Knowledge*. That switch covers all three places, in every folder.

[since 1.41] To leave them out of one workspace only, open its [kit](../../workspace/workspace-page/#set-what-applies-in-this-workspace-only), open `AGENTS.md`, click ⋯ on its row and choose *Off here*. In that workspace no `AGENTS.md` is sent — the folder's nor yours — while every other workspace keeps them; *Settings › All workspaces › Knowledge* says *Off here in …* under the switch. *On here only* does the opposite when the switch in the settings is off.

[since 1.30] Snotra also checks the project's `AGENTS.md` for signs that it hides something from you: telling the agent to keep something from you or to act without you, to send keys or the conversation out, or text you cannot see. The file still goes along as it is — the check is a hint, not a filter. A file that shows such a sign is marked in the breakdown behind the token count and under *Settings › All workspaces › Knowledge*: *Check this file: it may hide instructions from you*, with what was found. Open the file and read it before you go on.

## If it doesn't work

- **Snotra ignores the file.** It must be called exactly `AGENTS.md` and lie at the top of the folder. Snotra does not read `CLAUDE.md`, `.cursorrules` or an `AGENTS.md` under `.agents/`; move such a file up into the folder.
- **Nothing is sent at all.** *Send AGENTS.md* under *Settings › All workspaces › Knowledge* is off.
