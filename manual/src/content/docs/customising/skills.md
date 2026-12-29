---
title: Use skills
description: Add a skill for a way of working, call one for a single chat with /name, and let Snotra suggest the right one.
sidebar:
  order: 5
---

A skill tells the model how to do a particular kind of task: write a meeting protocol, review code by your team's rules, advise on what to sow. It is a folder with a `SKILL.md` in the open [Agent Skills format](https://agentskills.io/specification) — so skills written for other agents work in Snotra too.

## What you need

A skill. Snotra ships three; the others come from you or from a project.

## Where skills come from

| Source | Folder | In use |
| --- | --- | --- |
| System skills | built into the app | from the start |
| The open folder | `.agents/skills/<name>/` | once you switch it on |
| Your own | `~/.snotra/skills/<name>/` | once you add it |
| Your own, older place | `~/.agents/skills/<name>/` | once you add it |

The three system skills let Snotra answer questions about itself (`snotra-capabilities`), remember things (`snotra-memory`) and write skills (`snotra-skill-authoring`). Folders of other tools, such as `.claude/`, are not read.

## Switch a skill on

[since 2.0.1] A skill of the open folder has one switch: on, and Snotra uses it on its own when it fits; off, and it does not.

1. Click *Skills* in the [kit](../../workspace/workspace-page/#use-the-kit-in-the-sidebar).
2. Choose *This workspace*.
3. Flip the switch in front of the skill.

One of your own you add under *Global*: there it stands under *Not used* until you click *Add*.

![The list of skills of a workspace in the preview: on top the switch "Use the global skills", below it the skills of this workspace: sowing-advice from the folder's .agents/skills with its switch off, and "Add skill"; at the end "Reload skills".](screenshots/skills-settings.webp)

A skill of the folder is never on by itself: it is someone else's content, so switching it on is your decision — and it applies to that folder only. Switching on a `review` skill in one project does not switch on a `review` skill in the next.

A global skill is there in every workspace that uses the global skills. To do without them in one workspace, switch off *Use the global skills* there: all of your own go, those that come with Snotra stay. A single one cannot be switched off for one workspace. Take it out of *Global*, and put its folder into `.agents/skills/` of the workspaces that want it.

## Edit, write and take out a skill

- **Edit.** Click a name to open its `SKILL.md` in the preview. A skill that comes with Snotra cannot be opened.
- **Write one.** *Add skill* asks for a name and for when Snotra should use it, then opens the new file. It is on right away. Or [let Snotra write it](../write-a-skill/).
- **Delete.** The bin puts the skill's folder into your system's trash, after asking. If you only don't want Snotra to use it, switch it off instead. For one of your own under *Global* the bin also offers *Stop using it*, which leaves it there under *Not used*. One that comes with Snotra has a cross instead, which stops using it.

## Make a skill of the folder global

[since 1.22] A skill you wrote in one project, and now want in every folder, does not have to be moved by hand.

1. Open *Kit › Skills*. The skill has to be switched on there.
2. Click the globe at its end, *Make available everywhere*.
3. Snotra asks first and names both folders: where the skill is now, in `.agents/skills/` of the open folder, and where it goes, `~/.snotra/skills/`. Click *Make global* — or *Cancel*, which is also what `Enter` and `Esc` do.

The skill leaves the project and stands under *Kit › Global › Skills* right away, in use in every workspace.

Only you can do this. The model writes skills into the open folder only and never moves one out of it.

## Call a skill yourself

Type `/` in the input field: a list of every available skill opens, also those that are off. Type to narrow it down — it searches names and descriptions — and take one with `Enter` or `Tab`.

A skill that is off runs right away as well: typing its name is the order, so Snotra does not ask first. The text `/name` stays in your message, and the skill stays at hand for the rest of this chat, so that a follow-up like *make it shorter* still knows it. The kit stays as it was.

[since 2.0.1] Below a message that called a skill of the folder which is off, Snotra offers *Switch on for this workspace*. Click it if Snotra should use the skill on its own from now on; *Undo* takes it back.

Only what you type counts: a `/name` in an answer or in a file calls nothing. Your own skills stay out where you switched off *Use the global skills*, even when you call one.

## Let Snotra suggest a skill

Write your request, then type `/`. Below the input field Snotra suggests a fitting skill, for example *Fits here: /sowing-advice*. Click it to take it; `×` hides it. How it finds one is set under *Settings › General › Skill suggestions in the chat*:

- ***From the descriptions (no model)*** — compares your line with the skill descriptions, on your computer and at no cost. The default.
- ***Ask the model*** — also understands jargon, but sends your line and the skill names to the provider and takes a moment.
- ***No suggestions.***

A suggestion is never switched on by itself.

## See which skills a chat has

[since 1.20] In the chat bar, next to the model and the mode, a pill counts the skills that are on in this chat: *3 skills*, or *No skills*. Click it to see the whole picture:

![The popover of the pill "3 skills": under Skills the three system skills on and sowing-advice from the folder off; under Tools run_python, shell_execute and read_chats switched off with a "Switch on" button each, web_search and generate_image with "Set up"; below, links to the kit: Skills, and Autonomy & safety.](screenshots/chat-config.webp)

- **Skills** — every skill, those that are on first, each with where it comes from. A skill you called with `/name`, or used once from a card, is marked *this chat only*.
- **Tools** — what is missing comes first, with the reason, such as *switched off* or *no search service key*. *Switch on* opens the list of the kit that switches it, *Set up* the place where something is missing. The tools that are on are summed up in one line; click it to see them by group.
- The two links at the bottom open *Kit › Skills* and *Kit › Autonomy & safety*.

The pill only shows. What you switch on or off for good is a choice in the kit.

The model sees the same list. When something fails or a capability seems to be missing, it looks it up instead of guessing and tells you, for example, that *pdf-export* would fit but is off — and where to switch it on. It cannot switch anything itself, and the instructions of a skill that is off never reach it.

## When the model suggests something that is off

[since 1.21] When a skill or a tool that is off would help with what you asked, the model can suggest it. Snotra then shows a card in the chat:

![A card titled "Use a skill that is off": the skill sowing-advice with its author's description, below it "Folder skill", a folded line "The model's reason", the buttons "Use once", "Switch on for this workspace" and "Decline", and the note that using it once changes nothing in the kit.](screenshots/config-proposal.webp)

### What the card shows

- **The name and what it does**, in Snotra's own words. For a skill from a folder or your own skills the description is its author's text, and the card says so.
- **Its risk class** for a tool — *Read*, *Change*, *Execute*, *External services* — or **where it comes from** for a skill.
- ***The model's reason***, folded away. Open it to read why the model asks; it is the model's sentence, not Snotra's.

### Steps

[since 2.0.1] For a skill:

- ***Use once*** lets the model use it for what you asked. The kit stays as it was.
- ***Switch on for this workspace*** flips its switch in the kit, so Snotra may use it on its own here from now on. Only a skill of the open folder has this button.

For a tool, ***Switch on*** switches it on for this chat. Either way the model carries on right away.

- ***Decline*** leaves it off. Snotra does not show the same suggestion again in this chat. `Esc` declines too.

The model can also suggest switching a tool off for a chat — when you asked it to work from your documents only, for example. That card asks *Switch off* or *Keep it on*.

[since 2.0] A tool or an MCP server that is off in this workspace gets a card of its own, which switches it on for the whole workspace: see [When Snotra needs something that is off here](../../workspace/workspace-page/#when-snotra-needs-something-that-is-off-here).

### What happens

A skill used once, and a tool switched on, stay at hand in this chat only: also when you open another chat and come back, and after a restart. A new chat starts with the skills and tools of the kit again. The skills pill marks them *this chat only*. To have a skill for good, [switch it on in the kit](#switch-a-skill-on).

### If it doesn't work

- **The model says a tool cannot be switched on from the chat.** It needs setting up first, a key or a program for example, or it is off because its MCP server only reads here. That you change yourself, in the kit or the settings.
- **You declined by mistake.** Call the skill with `/name`, switch it on in the kit, or start a new chat and ask again.

## What happens

The model reads a switched-on skill's instructions when it needs them, together with the files next to its `SKILL.md`, such as `references/` or `assets/`. Those of a global or built-in skill are read-only: what a skill wants to keep, it writes into `.agents/data/` in the open folder, like any other change you approve. [since 1.31.1] A skill in `.agents/skills/` of the open folder is part of that folder, and Snotra changes it like any other file there — without a card in *Auto*, see [A file Snotra reads in every chat](../../safety/approve-a-request/#a-file-snotra-reads-in-every-chat).

Snotra watches the skill folders, so a new or changed skill shows up in the kit and in the `/` list by itself. *Reload skills* at the end of the list is there for the rare case it does not, on a network drive for example. There is no skill store or skill manager: a skill is a folder, and putting it in one of the places under *Where skills come from* and switching it on in the kit is all it takes.

## If it doesn't work

- **The model does not use a skill you expected.** Click the skills pill in the chat bar: a skill that is off is listed there with where it comes from. Switch it on in the kit; for one of your own, check that *Use the global skills* is on in this workspace.
- **A skill has a warning with a reason.** Its `SKILL.md` is missing, has no front matter, or its `name` does not match its folder. The reason stands on the entry.
- **A skill is marked *shadowed*.** Another skill of the same name comes first — the folder's before your own ones.
- ***Make global* says there already is a global skill of that name.** Nothing was moved. Rename one of the two — the folder and the `name` in its `SKILL.md` — or remove the one in `~/.snotra/skills/` first. The dialog names its path.
- **Your own skill is off in a project.** That project has a skill of the same name; it shadows yours there and has to be switched on there itself.
