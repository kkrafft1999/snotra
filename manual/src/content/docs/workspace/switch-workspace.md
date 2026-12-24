---
title: Find and switch to a workspace
description: One list of all your workspaces, with a sentence about where you stopped in each. Search it, look at what a workspace has of its own, and carry on.
sidebar:
  order: 9
---

[since 1.43] Every folder you open becomes a workspace. The list of workspaces shows them all, with where you stopped in each, so you find your way back without opening one after the other.

![The list of workspaces over the window. On the left the search and New workspace…, below it three workspaces under Last 7 days, each with its sign, its name, a sentence such as "You planned the summer sowings for bed 3." and the time, and older ones under their month. On the right the preview of the first one: its sign, next to it on a shelf the skill, the AGENTS.md and the facts only this workspace has, below them the sentence, the last question and the buttons Continue, Workspace page and Remove from list.](screenshots/workspace-list.webp)

## What you need

At least one folder you opened before. See [Open a folder](../../getting-started/open-a-folder/).

## Steps

1. Click the name of the folder at the top of the sidebar.
2. Type a word, or point at a workspace. The preview on the right shows it.
3. Click the workspace, or press `Enter` for the chosen one. Its folder opens, with the chat the list was showing.

*New workspace…* next to the search is for one that is not in the list yet: choose a folder or make a new one, and it becomes a workspace.

**With the keyboard alone:** `↑` and `↓` choose a workspace while you type, and `Enter` opens it. `Esc` empties the search, then closes the list.

## What happens

- **What needs you comes first.** Under *Now* stand the workspaces where Snotra waits for your answer, then those where it is working. The others follow by the time you were last there.
- **The line under the name says where you stopped:** one sentence about your last question there and its answer. Where there is no sentence, your last question stands in quotation marks, or the chat's title if you only wrote a word or two, such as *yes*.
- **The preview shows what is different here:** skills, rules, facts, tools, servers, allowed programs and hosts, or a mode only this workspace has. What is struck through is switched off here. *Everything as in every workspace* means there is nothing of its own.
- **The search looks at more than the name:** also at the path, the sentence, your last question and everything the preview lists. *gitlab* finds the workspaces with that server. If the reason is not in the name, the line says what was found.
- **Something is missing.** *1 missing* means that something set up for this workspace does not work on this computer. Its [workspace page](../workspace-page/) says what. For the open workspace, the preview has a button for that page.
- **Up to 100 workspaces** stay in the list. After that, the one you opened longest ago leaves it.

## The sentence about where you stopped

After an answer, Snotra asks the model for one short sentence about it.

- **What is sent:** your last question and the answer, a long one only with its beginning and its end. No files, no memory, no other messages.
- **Where it goes:** to the model that gave the answer. A chat with a model on your computer stays on your computer.
- **What it costs:** a small request per answer. It counts towards [the chat's cost](../../chatting/chat-cost/) and the [usage report](../../chatting/usage-report/).
- **When there is none:** for an answer you stopped, one that failed, a chat from before 1.43, or without a connection. Your last question or the chat's title is shown instead.

To do without it, switch off *Have a sentence written after each answer* under *Settings › General*. Then nothing extra is sent, and from its next question on a chat shows that question.

## If it doesn't work

- **A workspace says *Folder missing*.** The folder was moved, renamed or deleted, or its drive is not connected. Once it is back, it opens again. If it has moved for good, choose *Find…* and the folder where it is now: see [Bring a moved folder's setup along](../moved-folder/).
- **You no longer need a workspace in the list.** Point at it and click the cross at its end, or choose *Remove from list* in the preview. With the keyboard, press `Tab` until the list has the focus, then `Delete` or `Backspace`. The folder, its chats and its setup stay as they are.
- **The search finds nothing.** It does not look into the chats themselves. For that, [ask about earlier chats](../../chatting/chat-history/#ask-about-earlier-chats).
