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
| The open folder | `.agents/skills/<name>/` | once you add it |
| Your own | `~/.snotra/skills/<name>/` | once you add it |
| Your own, older place | `~/.agents/skills/<name>/` | once you add it |

The three system skills let Snotra answer questions about itself (`snotra-capabilities`), remember things (`snotra-memory`) and write skills (`snotra-skill-authoring`). Folders of other tools, such as `.claude/`, are not read.

## Switch a skill on

[since 1.43] What stands in the list of skills is used. A skill that only lies in one of the folders stands below it, under *Not used*, until you add it.

1. Click *Skills* in the [kit](../../workspace/workspace-page/#use-the-kit-in-the-sidebar).
2. Choose *This workspace* for a skill of the open folder, *Global* for one of your own.
3. Under *Not used*, click *Add* next to the skill.

![The list of skills of a workspace in the preview: on top the switch "Use the global skills", below it the skills of this workspace, none yet, and under "Not used" the skill sowing-advice from the folder's .agents/skills with the button "Add"; at the end "Reload skills".](screenshots/skills-settings.webp)

A skill of the folder is never on by itself: it is someone else's content, so adding it is your decision — and it applies to that folder only. Adding a `review` skill in one project does not switch on a `review` skill in the next.

A global skill is there in every workspace that uses the global skills. To do without them in one workspace, switch off *Use the global skills* there: all of your own go, those that come with Snotra stay. A single one cannot be switched off for one workspace. Take it out of *Global*, and put its folder into `.agents/skills/` of the workspaces that want it.

## Edit, write and take out a skill

- **Edit.** Click a name to open its `SKILL.md` in the preview. A skill that comes with Snotra cannot be opened.
- **Write one.** *Add skill* asks for a name and for when Snotra should use it, then opens the new file. It is in use right away. Or [let Snotra write it](../write-a-skill/).
- **Take out.** The bin asks: *Stop using it* leaves the skill where it is, under *Not used*; *Move to the trash* puts its folder into your system's trash. One that comes with Snotra has a cross instead, which stops using it.

At the end of the list stand the *Last changes* Snotra made to these skills, with *Undo*.

## Make a skill of the folder global

[since 1.22] A skill you wrote in one project, and now want in every folder, does not have to be moved by hand.

1. Open *Kit › Skills*. The skill has to be in use there.
2. Click the globe at its end, *Make available everywhere*.
3. Snotra asks first and names both folders: where the skill is now, in `.agents/skills/` of the open folder, and where it goes, `~/.snotra/skills/`. Click *Make global* — or *Cancel*, which is also what `Enter` and `Esc` do.

The skill leaves the project and stands under *Kit › Global › Skills* right away, in use in every workspace.

Only you can do this. The model writes skills into the open folder only and never moves one out of it.

## Call a skill for one chat

Type `/` in the input field: a list of every available skill opens, also those that are not used. Type to narrow it down — it searches names and descriptions — and take one with `Enter` or `Tab`.

The text `/name` stays in your message and the skill applies for the rest of this chat. Your lists in the kit stay as they were. Only what you type counts: a `/name` in an answer or in a file switches nothing on.

## Let Snotra suggest a skill

Write your request, then type `/`. Below the input field Snotra suggests a fitting skill, for example *Fits here: /sowing-advice*. Click it to take it; `×` hides it. How it finds one is set under *Settings › General › Skill suggestions in the chat*:

- ***From the descriptions (no model)*** — compares your line with the skill descriptions, on your computer and at no cost. The default.
- ***Ask the model*** — also understands jargon, but sends your line and the skill names to the provider and takes a moment.
- ***No suggestions.***

A suggestion is never switched on by itself.

## See which skills a chat has

[since 1.20] In the chat bar, next to the model and the mode, a pill counts the skills that are on in this chat: *3 skills*, or *No skills*. Click it to see the whole picture:

![The popover of the pill "3 skills": under Skills the three system skills on and sowing-advice from the folder off; under Tools run_python, shell_execute and read_chats switched off with a "Switch on" button each, web_search and generate_image with "Set up"; below, links to the kit: Skills, and Autonomy & safety.](screenshots/chat-config.webp)

- **Skills** — every skill, those that are on first, each with where it comes from. A skill you called with `/name`, or switched on a card for this chat, is marked *this chat only*.
- **Tools** — what is missing comes first, with the reason, such as *switched off* or *no search service key*. *Switch on* opens the list of the kit that switches it, *Set up* the place where something is missing. The tools that are on are summed up in one line; click it to see them by group.
- The two links at the bottom open *Kit › Skills* and *Kit › Autonomy & safety*.

The pill only shows. What you switch on or off for good is a choice in the kit.

The model sees the same list. When something fails or a capability seems to be missing, it looks it up instead of guessing and tells you, for example, that *pdf-export* would fit but is off — and where to switch it on. It cannot switch anything itself, and the instructions of a skill that is off never reach it.

## When the model suggests switching something on

[since 1.21] When a skill that is not used would help with what you asked, the model can suggest switching it on — for this chat only. Snotra then shows a card in the chat:

![A card titled "Switch on for this chat": the skill sowing-advice with its author's description, below it "Folder skill · this chat only", a folded line "The model's reason", the buttons "Switch on" and "Decline", and the note that new chats keep your settings and that Kit › Skills keeps it on.](screenshots/config-proposal.webp)

### What the card shows

- **The name and what it does**, in Snotra's own words. For a skill from a folder or your own skills the description is its author's text, and the card says so.
- **Its risk class** for a tool — *Read*, *Change*, *Execute*, *External services* — or **where it comes from** for a skill, and *this chat only*.
- ***The model's reason***, folded away. Open it to read why the model asks; it is the model's sentence, not Snotra's.

### Steps

- ***Switch on*** switches it on for this chat. The model carries on with it right away.
- ***Decline*** leaves it off. Snotra does not show the same suggestion again in this chat. `Esc` declines too.

The model can also suggest switching something off for a chat — when you asked it to work from your documents only, for example. That card asks *Switch off* or *Keep it on*.

[since 1.43] A tool or an MCP server that is off in this workspace gets a card of its own, which switches it on for the whole workspace: see [When Snotra needs something that is off here](../../workspace/workspace-page/#when-snotra-needs-something-that-is-off-here).

### What happens

The change applies to this chat only. It stays when you open another chat and come back, and after a restart; a new chat starts with the skills and tools of the kit again. The skills pill marks the change *this chat only*. To use a skill for good, [add it in the kit](#switch-a-skill-on).

### If it doesn't work

- **The model says a tool cannot be switched on from the chat.** It needs setting up first, a key or a program for example, or it is off because its MCP server only reads here. That you change yourself, in the kit or the settings.
- **You declined by mistake.** Add it in the kit, or start a new chat and ask again.

## What happens

The model reads a switched-on skill's instructions when it needs them, together with the files next to its `SKILL.md`, such as `references/` or `assets/`. Those of a global or built-in skill are read-only: what a skill wants to keep, it writes into `.agents/data/` in the open folder, like any other change you approve. [since 1.31.1] A skill in `.agents/skills/` of the open folder is part of that folder, and Snotra changes it like any other file there — without a card in *Auto*, see [A file Snotra reads in every chat](../../safety/approve-a-request/#a-file-snotra-reads-in-every-chat).

Snotra watches the skill folders, so a new or changed skill shows up in the kit and in the `/` list by itself. *Reload skills* at the end of the list is there for the rare case it does not, on a network drive for example. There is no skill store or skill manager: a skill is a folder, and putting it in one of the places under *Where skills come from* and adding it in the kit is all it takes.

## If it doesn't work

- **The model does not use a skill you expected.** Click the skills pill in the chat bar: a skill that is off is listed there with where it comes from. Add it in the kit; for one of your own, check that *Use the global skills* is on in this workspace.
- **A skill has a warning with a reason.** Its `SKILL.md` is missing, has no front matter, or its `name` does not match its folder. The reason stands on the entry.
- **A skill is marked *shadowed*.** Another skill of the same name comes first — the folder's before your own ones.
- ***Make global* says there already is a global skill of that name.** Nothing was moved. Rename one of the two — the folder and the `name` in its `SKILL.md` — or remove the one in `~/.snotra/skills/` first. The dialog names its path.
- **Your own skill is off in a project.** That project has a skill of the same name; it shadows yours there and has to be added there itself.
