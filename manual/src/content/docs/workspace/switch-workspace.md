---
title: Find and switch to a workspace
description: One list of all your workspaces, with a sentence about where you stopped in each. Search it, look at what a workspace is furnished with, and carry on.
sidebar:
  order: 9
---

[since 1.43] Every folder you open becomes a workspace. The list of workspaces shows them all, with where you stopped in each, so you find your way back without opening one after the other.

![The list of workspaces over the window. On the left the search and New workspace…, below it three workspaces under Last 7 days, each with its sign, its name, a sentence such as "You planned the summer sowings for bed 3." and the time, and older ones under their month. On the right the preview of the first one: its sign and name, the sentence and the last question, below them its kit with every kind from Memory to Autonomy & safety, in blue what only this workspace has, and the buttons Continue, Change kit and Remove from list.](screenshots/workspace-list.webp)

## What you need

At least one folder you opened before. See [Open a folder](../../getting-started/open-a-folder/).

## Steps

1. [since 1.43] Click the four squares on top of the bar at the left edge of the window.
2. Type a word, or point at a workspace. The preview on the right shows it.
3. Click the workspace, or press `Enter` for the chosen one. Its folder opens, with the chat the list was showing.

*New workspace…* next to the search is for one that is not in the list yet: choose a folder or make a new one, and it becomes a workspace.

**With the keyboard alone:** `↑` and `↓` choose a workspace while you type, and `Enter` opens it. `Esc` empties the search, then closes the list.

## Switch with one click

[since 1.43] The narrow bar at the left edge of the window is the list, folded up: up to nine workspaces as signs. Click one, and its folder opens with the chat you were in there. Point at a sign to see its name.

The switch is made to be seen: the columns of the workspace you leave slide out, and those of the next one slide in — up towards a sign further down, down towards one further up. If your system asks for reduced motion, they change at once.

- **The filled sign** with the mark at the edge is the open workspace.
- **A running edge** means Snotra is working there, **a bubble** that it waits for your answer.
- **A dashed sign** is a folder that is missing. Click it to say where the folder is now.
- **A number** below the signs, such as *31 more*, opens the others next to the bar. The button on top opens the whole list with its search, the plus is *New workspace…*.
- **`Cmd+1` to `Cmd+9`** / `Ctrl+1` to `Ctrl+9` open the first to the ninth sign.

The signs start in the order of the list and then keep their place as long as Snotra is open. A workspace that is not among them stands below a line while it is open. When you leave it, it takes the place of the one you have not used for the longest time. In a low window there are fewer signs and a larger number.

With the keyboard, press `Tab` until the bar has the focus, then `↑` and `↓`, and `Enter`.

The bar stays when you hide the sidebar. To do without it, choose *View › Toggle Workspace Bar*. The list opens from the bar, so bring it back the same way when you want to switch.

## What happens

- **What needs you comes first.** Under *Now* stand the workspaces where Snotra waits for your answer, then those where it is working. The others follow by the time you were last there.
- **The line under the name says where you stopped:** one sentence about your last question there and its answer. Where there is no sentence, your last question stands in quotation marks, or the chat's title if you only wrote a word or two, such as *yes*.
- **The preview shows the whole kit:** everything Snotra can work with here, from its memory to earlier chats. *As everywhere* is what every workspace has. Blue is what only this one has, or what is off here: *8 of its own* next to *Skills* means eight more than elsewhere. Point at a line to see the names.
- ***Change kit* opens the [complete view of the kit](../workspace-page/#what-the-view-shows)** with every single entry, and there you change it. If another workspace is open, this one opens first.
- **The search looks at more than the name:** also at the path, the sentence, your last question and the names of everything the workspace has of its own. *gitlab* finds the workspaces with that server. If the reason is not in the name, the line says what was found.
- **Something is missing.** *1 missing* means that something set up for this workspace does not work on this computer. Choose *Change kit* to see what.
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
