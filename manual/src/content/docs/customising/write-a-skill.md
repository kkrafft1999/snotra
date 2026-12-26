---
title: Let Snotra write a skill
description: Turn a way of working into a skill by asking for it in the chat, and use it in every folder once it works.
sidebar:
  order: 6
---

When you have explained a way of working once — how you want protocols written, what a good review covers — you can keep it as a skill. Snotra writes it for you.

## What you need

- An open folder; the skill is written into it.
- The system skill `snotra-skill-authoring`, which is in use from the start. It tells the model where a skill goes and how it has to look.

## Steps

1. Ask for it in the chat: *Make a skill out of this: how to advise on what to sow next.* Or, for an existing one: *Add the herb spiral to the sowing-advice skill.*
2. Snotra writes `.agents/skills/<name>/SKILL.md` in the open folder, and further files next to it if the skill needs them. Approve the changes on the cards.
3. Open *Kit › Skills* and click *Add* next to the new skill, under *Not used*.

## What happens

- Snotra checks every `SKILL.md` it writes right away, the way the skill list does: front matter, `name` and `description`, the name equal to the folder. A broken one goes back to the model to be fixed.
- The tool log shows the write as part of the skill: *1 skill file written*.
- The new skill appears under *Kit › Skills* by itself, and like every skill of a folder it is not used until you add it.

## Use it in every folder

[since 1.30] Ask Snotra to remember the procedure *for you, in every folder*. It writes a skill of one `SKILL.md` to `~/.snotra/skills/` — on a card that shows the whole skill, or for a skill that already exists, the changes against the version it replaces. Commands cannot reach your own skills or the system skills, and [since 1.36.1] the file tools write under `~/.snotra/skills/` only behind a card in every mode, so no instruction hidden in some project can plant a skill that turns up everywhere without you seeing it.

A skill of several files — with `references/` or `scripts/` — stays in the open folder. To use one in every folder, click the globe at its end under *Kit › Skills*: see [Make a skill of the folder global](../skills/#make-a-skill-of-the-folder-global). A skill Snotra wrote to `~/.snotra/skills/` you add under *Kit › Global › Skills* before it applies.

## If it doesn't work

- **No folder is open.** Snotra then shows the `SKILL.md` in the chat instead of writing it; save it yourself.
- **Snotra does not write the skill the way you expect.** `snotra-skill-authoring` may stand under *Not used* in *Kit › Global › Skills*; click *Add*.
