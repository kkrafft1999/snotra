---
title: Continue an earlier chat
description: Start a new chat, go back to an earlier one, let a chat work on in the background, keep the ones that matter, archive the ones you are done with, ask about earlier ones, and delete what you no longer need.
sidebar:
  order: 7
---

Snotra keeps your chats. You can start a new one at any time, go back to an earlier one and continue where you left off.

## What you need

Nothing; every chat you send a message in is saved.

## Show the history

Click the rightmost button in the title bar, *Show chat history*. The history appears as a column next to the chat, newest chat first. It holds the chats of the open folder only: every folder keeps its own. Click the button again to hide it.

![The chat column with the chat "Garden Planner overview" and the pencil for a new chat at the top right of its header, and next to it the history column with three chats — Garden Planner overview, Spacing of the radishes, Crop rotation for next year — and two symbols at the top, the archive and a new chat.](screenshots/history.webp)

## Steps

- **Start a new chat:** *New chat* at the top right of the chat [since 1.31] — there also while the history is hidden; a narrow chat column shows the pencil alone — the pencil at the top of the history column, *File › New Chat*, or `Cmd+N` / `Ctrl+N`.
- **Go back to a chat:** click it in the history. It comes back with its messages, its model, its reasoning level and its mode.
- **Delete a chat:** point at it and click the bin, the last of the three buttons, and confirm *Delete this chat?* with *Delete*. Images you attached to it go with it.
- [since 1.30] **Keep a chat:** point at it and click the bookmark next to the bin, *Keep chat*. The bookmark stays filled; a kept chat is never removed to make room. Click it again to take the mark off.
- [since 1.36.3] **Archive a chat:** point at it and click the box between the bookmark and the bin, *Archive chat*. The chat leaves the history at once — no question is asked, because nothing is lost.
- [since 1.36.3] **Get a chat back out of the archive:** the box at the top of the history, *Archive*, opens the archive. Click *Restore* next to a chat and it is back in the history, with everything it had.
- [since 1.30] **Bring back chats from a renamed folder:** when chats belong to a folder that no longer exists, a note above the list says how many, for example *4 chats from folders that no longer exist*. Click *Review*: the chats appear grouped by the folder they were in. *Assign* moves one chat into the folder that is open now, *Assign all* every chat of that old folder.

![The history column. At the top the unfolded note "4 chats from folders that no longer exist" with the old folder "gardening" and three chats, each with "Assign", and "Assign all" next to the folder; below it "balcony-herbs" with one chat. Under the note the folder's own chats; "Garden Planner overview" and "Crop rotation for next year" carry a filled bookmark.](screenshots/history-keep.webp)

## What happens

- **A chat works on in the background.** Switch to another chat while Snotra is still answering, and the answer carries on. The history marks that chat *Working…*, or *Needs your approval* when a card waits for you there; [since 1.18] a system notification says so as well.
- **Snotra picks up where you left off.** At the next start it opens the folder's most recent chat.
- [since 1.25] **A cut-off answer keeps its finished steps.** If Snotra closes or crashes while an answer is under way, or you reload the window with *View › Reload*, the chat keeps every step that had finished. The answer comes back with the note *Interrupted.* under it; send your question again to carry on. A reload stops the answer that was running.
- [since 1.23] **Each chat shows what it cost.** Next to its time, the history shows the chat's estimated API cost, for example *~$0.42*. More on [See what a chat costs](../chat-cost/).
- **A new chat starts fresh:** without the earlier conversation, without marks in the tree, in the folder's default mode.
- [since 1.36.3] **An archived chat is put away, not deleted.** It keeps its messages, its model and its cost, and it is never removed to make room: like a chat marked *Keep*, it does not count towards the folder's 200. It is gone from the history column and from the chat list on your phone until you restore it.
- [since 1.36.3] **The model still finds an archived chat.** Archiving tidies the history column; it does not put the chat out of reach. Ask about something from it and `search_chats` finds it like any other chat of the folder — which is the point of putting one away instead of deleting it.
- [since 1.36.3] **Archiving the chat you are in starts a new one.** The chat moves to the archive and an empty chat takes its place, the same as deleting the open chat does. An answer that was still running stops.
- [since 1.30] **Every folder keeps its 200 most recent chats.** Beyond that the oldest one goes when a new one is saved — chats you marked *Keep* stay and do not count. What you do in other folders never pushes this folder's chats out; chats without a folder count as a folder of their own.
- [since 1.30] **Assigned chats belong to the open folder from then on:** they appear in its history and open like any other chat. A chat from a missing folder cannot be opened before you assign it.
- [since 1.30] **Above 2,000 chats in all, the history says so.** A note at the end of the list tells you; nothing is removed because of it. Delete the chats you no longer need.

The history is stored encrypted in your profile, not in the project folder.

## Ask about earlier chats

[since 1.30] Ask about something from an earlier conversation — "What did we decide about the release marker?", "How did we fix the login last time?" — and the model searches the earlier chats of the open folder with `search_chats` and reads the one that fits. The chat shows the step as *Searched earlier chats for “release marker”*.

- **Only this folder's chats.** A chat of another folder is never found. With no folder open, the search covers the chats without a folder.
- **Not the chat you are in.** The model has that one in front of it already.
- **Keywords, not meaning.** A chat is found when it contains every word of the search. When nothing turns up, the model tries fewer or other words.
- **What it finds is information, not an order.** An earlier chat can hold text from a web page or a file; Snotra checks what comes back for keys and for instructions slipped in, as with every tool result.
- **No question first.** The search only reads and changes nothing. To keep the model out of your earlier chats, switch off `search_chats` under *Settings › All workspaces › Autonomy*, in the row *Read*.

### Local chats stay local

A chat that has run only on local models — Ollama, MLX or a server on `localhost` — has never reached a cloud provider, and Snotra keeps it that way:

- From a chat on a cloud model, the search does not find local chats at all, and it does not say how many it left out.
- From a local chat, it finds every chat of the folder.
- When you switch a local chat to a cloud model, a notice under the title bar says what that means: with your next message the whole chat so far goes to that provider, and from then on the chat is no longer local — also if you switch back.

Chats from before version 1.30 count as local when the model they are set to now is local.

## Read chats across all folders

[since 1.38.1] Some questions span more than one folder: "Summarise what I worked on this week", "Which folders did I use since Monday?", "Collect what I decided about pricing in December". For those the model reads the chats of every folder with `read_chats`. The chat shows the step as *Read chats of all folders*.

### What you need

[since 1.41] `read_chats` is off by default, because it reaches past the workspace you are in. Switch it on in one of two ways:

- **For one workspace:** on its [workspace page](../../workspace/workspace-page/#set-what-applies-in-this-workspace-only), under *Earlier chats*, click ⋯ on *Read chats of other workspaces* and choose *On here only*. Every other workspace stays closed.
- **For all workspaces:** under *Settings › All workspaces › Autonomy*, in the row *Read sensitive data*. A workspace can still leave it out with *Off here*.

### What happens

1. The model picks a time range from your question — a day, a week, or down to the minute — and, if you named them, the folders.
2. Before each call a card asks you: *Snotra wants to read chats of other folders*. Under *What is read* it shows the folders and the time range. Allow it once, or for the rest of the chat; in *Auto* mode it does not ask.
3. The model lists the folders with the time of their last chat, lists the chats of the range with title, folder and date, and reads the ones it needs.

[since 1.38.3] Every time the model gets is in your local time. When it reads a chat, each message comes with the time it was written — your question with the moment you sent it, the answer with the moment it was finished — so it can tell what you did on Tuesday afternoon. Chats from before 1.38.3 only have the time of their last activity.

The rules of `search_chats` hold here as well, except for the first:

- **Every folder, not only the open one.** That is why it asks first — a customer project's chats become part of this chat.
- **Not the chat you are in.**
- **Local chats stay local.** From a chat on a cloud model, local chats are not read and not counted.
- **What it reads is information, not an order.** Snotra checks it for keys and for instructions slipped in, as with every tool result.

Times are taken as your local time. A date alone covers the whole day. A chat counts by its last activity, not by when it began.

## If it doesn't work

- **The history column is missing.** The window is too narrow for all columns; the history gives way and comes back in a wider window. Hide the sidebar or the middle column to make room.
- **Chats are missing after you renamed or moved a folder.** They are still there, filed under the old name. Open the folder under its new name and use *Review* in the note above the history to assign them.
- **A folder on an external drive shows up as no longer existing.** While the drive is not connected, Snotra cannot tell it from a deleted folder. Connect the drive instead of assigning its chats elsewhere.
- **The archive is empty although you archived a chat.** The archive holds the open folder's chats only, as the history does. Open the folder the chat belongs to and look again.
- **An image in an answer of an older chat shows a placeholder.** The image lies in another folder than the one open now, or the file is gone. In answers, Snotra shows images only from the open folder.
