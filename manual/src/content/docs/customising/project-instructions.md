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

For instructions that apply in **every** folder — a role, a tone, fixed rules — put an `AGENTS.md` into `~/.snotra/` in your home folder. Snotra also still reads `~/.agents/AGENTS.md`, the older place.

## What happens

- Snotra reads up to three files with every message: the project's `AGENTS.md`, then `~/.snotra/AGENTS.md`, then `~/.agents/AGENTS.md`. All that exist apply together; none replaces another.
- Changes take effect with the next message, without a restart.
- Each file contributes up to 20,000 characters; a longer one is cut visibly, not dropped. The breakdown behind the token count in the input field lists what each file costs — see [Write a message](../../chatting/write-a-message/#see-what-a-request-costs).
- Before a file goes to the provider, Snotra leaves it out if it contains one of your own keys, and masks credentials such as tokens or `password = …`.

## See and edit it in the kit

[since 1.43] `AGENTS.md` is the first entry of *Rules* in the [kit](../../workspace/workspace-page/#use-the-kit-in-the-sidebar): the folder's under *This workspace*, your own under *Global*.

- **Edit.** Click the name; the file opens in the preview.
- **Add.** Where there is none yet, *Create AGENTS.md* makes one and opens it — in the folder, or in `~/.snotra/`.
- **Take it out.** The bin asks: *Stop using it* leaves the file where it is, below under *Not used*; *Move to the trash* puts it into your system's trash.
- **Do without your own in one workspace.** Switch off *Use the global rules* there. It covers your own rules and your own `AGENTS.md`.

## What happened to the system prompt

[since 1.43] The field *System prompt* in the settings is gone. If you had written something there, Snotra moved it once into your global `AGENTS.md` (`~/.snotra/AGENTS.md`), below what stood there already, and says so in a notice. You find and edit it under *Kit › Global › Rules*. It applies in every workspace that uses the global rules.

*Undo* on the notice puts it back, as long as nobody changed the file. The prompt then works as before and stands under *Kit › Global › Rules* as *Your former system prompt*, with *Move into AGENTS.md*. This is also where it stands if you had switched off the global `AGENTS.md`.

## When Snotra adds to it

[since 1.30] Ask Snotra to remember something for *Every tool here*, and it goes into the project's `AGENTS.md` — the file other coding tools read too, and which is usually shared with the team. Snotra writes only into a section of its own at the end, *Added by Snotra*, and creates the file if there is none; what you wrote above it stays as it is. See [Let Snotra remember](../memory/).

Any other change Snotra makes to the file asks first, in every mode, *Auto* included; a command such as `git pull` that changed it is followed by a card with *Keep* and *Reset*. See [Answer an approval request](../../safety/approve-a-request/#a-file-snotra-reads-in-every-chat).

## Instructions from a folder you did not write

An `AGENTS.md` is meant to change how the model behaves — so when you open someone else's folder, you take on its instructions too. [since 1.43] To work in a folder without them, open *Kit › Rules*, click the bin at `AGENTS.md` and choose *Stop using it*. The file stays where it is, and only this workspace does without it.

[since 1.30] Snotra also checks the project's `AGENTS.md` for signs that it hides something from you: telling the agent to keep something from you or to act without you, to send keys or the conversation out, or text you cannot see. The file still goes along as it is — the check is a hint, not a filter. A file that shows such a sign is marked in the breakdown behind the token count and in *Kit › Rules*: *Check this file: it may hide instructions from you*, with what was found. Open the file and read it before you go on.

## If it doesn't work

- **Snotra ignores the file.** It must be called exactly `AGENTS.md` and lie at the top of the folder. Snotra does not read `CLAUDE.md`, `.cursorrules` or an `AGENTS.md` under `.agents/`; move such a file up into the folder.
- **The file is not sent.** Look under *Kit › Rules*: if it stands under *Not used*, click *Add*. If there is a switch *AGENTS.md, of this workspace and global*, it was switched off in an earlier version; switch it on.
- **Your own instructions are missing in one workspace.** *Use the global rules* is off there.
