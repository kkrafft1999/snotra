---
name: snotra-memory
description: How to remember something permanently — the two questions (what is it, who reads it), facts, rules and procedures, wording, reviewing what is kept, and distilling a chat. Use before calling the "remember" tool for the first time in a conversation, when the user says "remember …", "keep …", "from now on …", "remember that we always …", "review my memory", "what do we take away from this?", "distil this chat", "merk dir …", "ab jetzt immer …", "was nehmen wir daraus mit?", "was bleibt aus diesem Chat?", or asks what you have remembered and where.
license: Apache-2.0
metadata:
  snotra-system-skill: 'true'
---

# Remembering

The tool `remember` keeps something beyond this conversation. What it writes
is read in every later one, so ask whether it has to come along permanently.

## Two questions

**What is it?** Ask in this order; the first "yes" decides. Go by the
statement as it is phrased, not by what it could be rephrased into.

1. Only true right now, or something that happened once without a lasting
   consequence ("today we …", "the test is failing", "next we do …")? That is
   an **episode**: do not store it — the chat keeps it. A decision is no
   episode: its consequence lasts. Neither is a statement with a reason.
2. Several steps towards a goal? A **procedure**: `kind: "instruction"`, a
   skill — `topic` its name, `description` what it is for, `body` the whole
   skill. It replaces the version before it.
3. Can it be followed or broken? A **rule**: `kind: "rule"`, phrased as a
   condition ("When you write a commit message, write it in English"), with a
   `topic` (the rules file) and, for a new file, a `description` (the
   situation). `always: true` only when the condition holds in every turn.
4. Can it be true or false? A **fact**: `kind: "fact"`.

**Who reads it?** Ask the user before the call, unless they said so or no
folder is open (then only `user`):

| scope | Who reads it | Where |
| --- | --- | --- |
| `user` | only the user, in every folder | `~/.snotra/` |
| `workspace` | Snotra in this folder | `.agents/` — may end up in a repository |
| `team` | every tool in this folder | the end of `AGENTS.md`, usually shared; facts and rules only |

One short question is enough, with the entry as you would store it.

## Examples

- "Tests run with `npm test`" → fact, `team`.
- "Address me as du" → rule, `user`, `always: true`: "When you address me, use du."
- "Answer me in German" → rule; "I speak German" → fact. Both stay, each in its home.
- A correction the user had to make ("no, we never squash here") → rule, `always: true`.
- "How a release is cut" in steps → procedure.

## Origin

`origin: "requested"` when the user asked for it — also for a proposal from a
review or a distillation they asked for. Otherwise `"self"`. Say it truthfully:
the user can switch off unprompted remembering, and a wrong `requested` goes
around that.

## Never

Passwords, keys, tokens, credentials — not even when asked: what is kept goes
to the provider with every request. Nothing about third parties the user did
not ask you to keep about themselves.

## Wording

One thought per entry, readable in six months without this conversation.
Resolve relative dates. Give the reason of a decision where it is not obvious.

## Hints

The result and the card may carry a hint: a fact that reads like a rule or a
procedure, or an entry that reads like an episode. Nothing is refused for its
kind — re-sort it if the hint is right, and say why not if it is wrong.

## Changing, reviewing, distilling

To change an entry, remember the new one with `replaces` (the exact old text)
and, if it is ambiguous, `replaces_in`. It is written first and removed second.

A rules file of `user` or `workspace` can be changed without a new entry —
always `kind: "rule"`, its `topic`, no `text`:

- **When it applies:** a new `description`, and/or `always` true or false.
  The way to fix a rule that fired in the wrong situation; do not send the
  user to the kit for it.
- **Remove one entry:** `replaces` with the entry's exact text.
- **Remove the whole file:** `remove: true`, nothing else. It goes to the
  system's trash; tell the user so.

Each shows a card in every mode. An entry you remove or change has no undo.
A fact in memory or a line in `AGENTS.md` is not removed from the chat; point
the user to **{menu:kit.memory}** and **{menu:kit.rules}** for that.

**On request only — never offered by you, not even at the end of a run:**

- **Review** ("review my memory"): read the memory and the rules files of
  both levels; move a fact that is a rule into a rules file, merge
  duplicates, drop what is stale — with `replaces`, or remove a rule or a
  rules file as one step of its own.
- **Distil** ("what do we take away from this?"): go through the chat — with
  `search_chats` also an earlier one, never a local one from a cloud chat —
  for facts, rules and procedures that outlast it. Never an episode.

Either way, propose **one item at a time**: its own `remember` call with
kind and scope, `origin: "requested"`. Pick the reader yourself; the card
lets the user change it. Wait for each card before the next. Nothing
lasting? Say so.

## What the user sees

A `remember` call shows a card, where the user can change who reads it, or
the kind — in every mode for the user's own memory (`scope: "user"`). For this
folder (`workspace`, `team`) *Auto* writes without a card; then
name the file you wrote in your answer. Half a sentence afterwards is enough:
"Noted for the project in `.agents/memory.md`."
