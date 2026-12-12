---
title: Let Snotra hand work to a sub-agent
description: For broad jobs the model hands a task to a sub-agent; its steps stay on a card under the tool log, and only its answer goes on in the chat.
sidebar:
  order: 4.5
---

[since 1.36] Some questions take a lot of reading before the answer is short: search the whole folder, go through a dozen files to find the one that matters, collect facts from several pages. Every file read stays in the chat and is sent along with each following message, although only the conclusion counts. For such jobs the model can hand the work to a **sub-agent**: a second run in the same folder, that does not see the chat. It works through the job, and only its answer comes back.

## What you need

A chat with the tool `delegate_task` switched on — it is on from the start. Nothing else: the model decides by itself when a job is worth handing over. You can also ask for it, for example *Hand the search to a sub-agent and tell me only the result.*

## Follow a task

When the model hands over a task, a card appears under the tool log:

- **The pill** says where the task stands: *Running*, *Done*, *Stopped* or *Failed*.
- **The title** is the short name the model gave the task.
- **The line below** names the model the task runs on, the step the sub-agent is taking right now, how many steps it took, how long it has been running and what it cost so far.
- **Steps and result** unfolds the sub-agent's steps, one line each, as in the tool log, and the answer it gave back.

![An answer with its tool log "Task “Trace which plants reach the calendar” finished". Below it the task card: the pill "Done", the title, the line "gpt-5-mini · 3 steps · 3.1 sec · ~$0.00", and unfolded the three files the sub-agent read — plants.csv, src/plants.js, src/calendar.js — and its result. Under the card, the answer: the calendar leaves out the bean and the basil.](screenshots/delegated-task.webp)

The answer in the chat rests on the sub-agent's answer. If you want to check it, unfold *Steps and result* and look at what it read.

## Stop a task

While a task runs, the card has a button *Stop task*. It stops the sub-agent only: the model hears that you stopped the task and carries on with what it has, without starting the task again unless you ask. The stop button of the chat stops everything, the task included.

## Choose the model for tasks

[since 1.36] A task runs on the chat's model unless you choose another one. Most of what gets handed over — searching a folder, reading a dozen files, summing up pages — needs no top model, and the sub-agent's rounds are where the cost goes.

1. Open *Settings › Models*.
2. Under *Delegated tasks*, pick a model in *Model*. The list holds *Same as the chat* and the entries switched on under *Preferred models* above.
3. If you want the chat's model to decide per task — a small model for plain reading, a stronger one where a task needs judgement — switch on *Let the chat pick another model per task*. It picks only from the entries switched on above.
4. Click *Apply*.

The task card names the model the task ran on, and its cost is priced for that model. A model entry that you switch off or remove leaves tasks on the chat's model.

If the task runs on a model that does not run on this computer while the chat's model does, the chat counts as sent to the cloud from then on, as it would after a switch in the model menu.

## What a sub-agent may do

A sub-agent never has more rights than the chat it came from:

- It uses the **same tools** and the **same mode** as the chat — [*Smart*, *Always ask* or *Auto*](../../safety/choose-a-mode/).
- When one of its steps needs your approval, the **same card** as always appears in the chat, with the line *From task* naming the task. Until you answer, the task waits.
- It cannot hand tasks on to sub-agents of its own.

## What happens

- Tasks run one after another, and the chat waits while one runs — like any other tool step.
- The sub-agent's answer comes back to the model cut to 8,000 characters, so the model asks for a short result.
- What the task cost counts for the chat, priced for the model it ran on: the estimate in the composer bar includes it, and the card shows the task's own share. More on [What a chat costs](../chat-cost/).
- The card stays with the answer, also in the chat history. A task that was still running when Snotra closed shows as *Stopped*.

## If it doesn't work

- **The model never hands anything over.** It decides by itself, and for short questions it does the work directly — that is cheaper. Ask for it in your message, or check that `delegate_task` is on under *Settings › Tools › Autonomy*, see [The built-in tools](../../customising/built-in-tools/).
- **A task shows *Failed*.** The card says why, for example when the model service could not be reached or the task ran out of steps. The model sees the same reason and usually says how it went on.
- **A task waits and nothing happens.** Look for a card in the chat: a step of the task waits for your approval.
