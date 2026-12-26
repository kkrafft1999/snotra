---
title: Open a folder
description: Choose the folder Snotra Agent works in, switch between folders, and start the first chat about one.
sidebar:
  order: 4
---

Snotra always works in one folder: a code project, a set of documents, a collection of notes. It reads and writes inside that folder, and the file tree on the left shows it all the time.

## What you need

A folder on your computer that you want to work on. Any folder will do; one with a `README.md` makes for a good first conversation.

## Steps

1. Click *Open folder* on the welcome page.
2. Choose the folder in the dialog and confirm.

A folder you opened before is listed under *recently opened* on the welcome page; click it to open it again.

To switch later, [since 1.43] click the four squares on top of the bar at the left edge. The list of workspaces opens: every folder you opened, with a sentence about where you stopped there. Pick one, search for it, or choose *New workspace…* for a new one. [Find and switch to a workspace](../../workspace/switch-workspace/) explains the list.

## What happens

- The **file tree** of the folder appears on the left — a hidden sidebar comes back for it. Hidden files, such as `.gitignore`, stay out of sight until you show them with `Cmd+Shift+.` / `Ctrl+Shift+.`.
- If the folder has a `README.md`, it opens in the **middle column**. Otherwise the middle column stays closed and the chat gets the room — see [Find your way around the window](../../workspace/the-window/).
- The **chat** on the right greets you with the name of the folder. From now on it works inside this folder.
- Snotra remembers the folder and opens it again on the next start.

![The Snotra window with a folder open: the kit as one line and the file tree of a project on the left, its README in the middle, and on the right a chat in which Snotra has read the README and summarised the project.](screenshots/overview.webp)

## Start the first chat

Type a question into the input field and press `Enter`; `Shift+Enter` starts a new line. *What is in this folder?* is a good first question.

[since 1.42] The first time you open a folder, the middle shows what already works there and what Snotra suggests for it: see [Set up a new workspace](../../workspace/new-workspace/).

While the welcome page is in the middle, its quick-start suggestions are another way in: *Explain the repo structure*, *Start a code review*, *Suggest tests* and *Summarise the docs* each write a prompt into the chat and send it, as soon as a folder is open and a model is connected.

To answer, Snotra reads files in the folder by itself. Before it changes, creates or deletes anything there, it asks you first. That is the default mode, *Smart*, shown in the pill below the input field; [Choose a mode](../../safety/choose-a-mode/) explains the others.

## If it doesn't work

- **The file tree stays empty.** The folder is empty, or holds only hidden files. Show them with `Cmd+Shift+.` / `Ctrl+Shift+.`.
- **The send button stays disabled.** No model is connected yet: see [Connect a model](../connect-a-model/).
- **A folder says *Folder missing*.** It is no longer where it was: moved, renamed, deleted, or on a drive that is not connected. Once it is back, it opens again. [since 1.42] If it has moved for good, choose it — *Find…* — and then the folder where it is now; Snotra offers to [bring its setup along](../../workspace/moved-folder/).
- **The list shows a folder you no longer need.** Point at it and click the cross at its end. That only removes it from the list; the folder itself stays untouched.
