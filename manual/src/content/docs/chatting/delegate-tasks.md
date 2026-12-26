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

- **The pill** says where the task stands: *Running*, *Done*, *Stopped* or *Failed* — and, while several tasks run, *Waiting* [since 1.36] for a task whose turn has not come yet and *Needs you* [since 1.36] while one of its steps waits for your approval.
- **The title** is the short name the model gave the task. When the model hands over several tasks at once, each one has a number in front of it.
- **The line below** names the model the task runs on, the step the sub-agent is taking right now, how many steps it took, how long it has been running and what it cost so far.
- **Steps and result** unfolds the sub-agent's steps, one line each, as in the tool log, and the answer it gave back.
- **Changed files** [since 1.37] stands between the steps and the answer and lists what the task wrote in the folder — every file once, up to twenty, the rest counted as *and N more files*. A task that only read something has no such list. It appears while the task runs, so you can see what it has touched before it is done.

![An answer with its tool log "Task “Trace which plants reach the calendar” finished". Below it the task card: the pill "Done", the title, the line "gpt-5-mini · 3 steps · 3.1 sec · ~$0.00", and unfolded the three files the sub-agent read — plants.csv, src/plants.js, src/calendar.js — and its result. Under the card, the answer: the calendar leaves out the bean and the basil.](screenshots/delegated-task.webp)

The answer in the chat rests on the sub-agent's answer. If you want to check it, unfold *Steps and result* and look at what it read.

The model gets that same list of files with the task's answer — also when you stop the task halfway, or it fails after writing something [since 1.37]. Without it the model finds changes in the folder that it cannot place, and asks you who made them.

## Stop a task

While a task runs, the card has a button *Stop task*. It stops the sub-agent only: the model hears that you stopped the task and carries on with what it has, without starting the task again unless you ask. The stop button of the chat stops everything, the task included.

## Several tasks at once

[since 1.36] When the model hands over several tasks in one answer — three searches that do not depend on each other, say — they run at the same time, three at most. A fourth shows *Waiting* and starts as soon as one of the others ends. Each task keeps its own card, its own steps and its own cost; the chat goes on once all of them are done, with their answers in the order the model asked for them.

Each card carries a number — 1, 2, 3 — and the approval cards of a task carry the same number on top, with the task's name:

![Two task cards with the pill "Needs you": 1 "Extend the calendar" and 2 "Tick off the notes", each with the link "Go to approval ↓". Below them an approval card headed by the tag "1 Task “Extend the calendar”": Snotra wants to change src/calendar.js, with the buttons "Allow once", "Allow for this session" and "Deny".](screenshots/parallel-tasks.webp)

- **Which card is whose:** the number on the approval card is the number of the task card. It tells two tasks apart even when their titles are alike.
- **Go to approval ↓** on a task card that shows *Needs you* takes you to its approval card and puts the focus there.
- **One answer, one card.** Allowing or denying a card answers that card only. The other task keeps waiting until you answer its own card; the tasks that need nothing go on meanwhile.
- **Stop task** works on a waiting task too: it then never starts, and the model hears that you stopped it.

## Let a task run in the background

[since 1.36] A long task — going through a whole folder, say — would keep the chat waiting until it is done. The model can run such a task **in the background** instead: the chat answers right away and you can go on writing while the task works. Ask for it in your message, for example *Do that in the background*, or let the model decide.

- **The card** of the task stays in the answer that started it, with *In the background* in its line, and follows the task's steps there.
- **The model knows it is running** [since 1.37]: for as long as a task of this chat is in the background, every message you send tells the model which tasks are at work in the folder. Changes it comes across are then the task's, not a riddle.
- **The bar above the input** says how many tasks are in the background and how many need you. *Show* opens the list: each task with its state and its time, *Stop* for a running one, *Go to approval ↓* for one that waits for your answer. A click on a title takes you to the task's card.

![The answer "Both run in the background", under it the bar "2 tasks in the background · 1 needs you", opened: 1 "Survey the beds" running, with Stop, and 2 "Tick off the notes" with the pill "Needs you" and the link "Go to approval ↓". Below the bar, the input.](screenshots/background-tasks.webp)

When a task is done, Snotra hands its answer to the model, and the model answers once more by itself — after the answer it is writing, if it is busy. The hand-over stands in the chat as a quiet line; unfold it to read what the task gave back:

![The line "Answer of the task “Find the May sowings”, handed to the model", unfolded: "Bean and basil are first sown in May; the other three plants earlier." Under it the model's answer: the task is done, bean and basil are the May sowings.](screenshots/background-task-handover.webp)

- A task you **stop** hands nothing on: its card says *Stopped*, and the model is not asked again.
- A task that **fails** hands its error on, so the model can tell you what went wrong.
- Tasks in the background keep running when you **switch to another chat**. When one needs your approval there, the chat is marked in the history and a notification says so. They **stop when the window closes or reloads**, and they do not survive a restart of Snotra: their cards then say *Stopped*.
- If you **open another folder** while a task runs, it finishes in its own folder, and its answer stays on its card: no new answer starts in a folder other than the chat's.

## Choose the model for tasks

[since 1.36] A task runs on the chat's model unless you choose another one. Most of what gets handed over — searching a folder, reading a dozen files, summing up pages — needs no top model, and the sub-agent's rounds are where the cost goes.

1. Open *Settings › Models and keys*.
2. Under *Delegated tasks*, pick a model in *Model*. The list holds *Same as the chat* and the entries switched on under *Preferred models* above.
3. If you want the chat's model to decide per task — a small model for plain reading, a stronger one where a task needs judgement — switch on *Let the chat pick another model per task*. It picks only from the entries switched on above.
4. Click *Apply*.

The task card names the model the task ran on, and its cost is priced for that model. A model entry that you switch off or remove leaves tasks on the chat's model.

If the task runs on a model that does not run on this computer while the chat's model does, the chat counts as sent to the cloud from then on, as it would after a switch in the model menu.

## What a sub-agent may do

A sub-agent never has more rights than the chat it came from:

- It uses the **same tools** and the **same mode** as the chat — [*Smart*, *Always ask* or *Auto*](../../safety/choose-a-mode/).
- When one of its steps needs your approval, the **same card** as always appears in the chat, headed by the task's name — and its number, when several tasks run [since 1.36]. Until you answer, the task waits; its card shows *Needs you*.
- It cannot hand tasks on to sub-agents of its own.

## What happens

- The chat waits while its tasks run, like for any other tool step — unless a task runs in the background [since 1.36]. Several tasks of one answer run side by side, three at a time [since 1.36]; the other tool steps of that answer keep their order around them. Tasks in the background share three places as well, across the window.
- The sub-agent's answer comes back to the model cut to 8,000 characters, so the model asks for a short result.
- What the task cost counts for the chat, priced for the model it ran on: the estimate in the composer bar includes it, and the card shows the task's own share. More on [What a chat costs](../chat-cost/).
- The card stays with the answer, also in the chat history. A task that was still running — or still waiting for its turn — when Snotra closed shows as *Stopped*.

## If it doesn't work

- **The model never hands anything over.** It decides by itself, and for short questions it does the work directly — that is cheaper. Ask for it in your message, or check that `delegate_task` is on in this workspace: under *Kit › Files*, it belongs to *Other tools*. See [The built-in tools](../../customising/built-in-tools/).
- **A task shows *Failed*.** The card says why, for example when the model service could not be reached or the task ran out of steps. The model sees the same reason and usually says how it went on.
- **A task waits and nothing happens.** If its pill says *Needs you*, click *Go to approval ↓*: a step of the task waits for your answer. If it says *Waiting*, three other tasks are still running; it starts when one of them ends.
