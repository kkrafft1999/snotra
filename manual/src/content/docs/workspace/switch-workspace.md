---
title: Find and switch to a workspace
description: One list of all your workspaces, with a sentence about where you stopped in each. Search it, carry on, and choose the sign you recognise a workspace by.
sidebar:
  order: 9
---

[since 1.43] Every folder you open becomes a workspace. The list of workspaces shows them all, with where you stopped in each, so you find your way back without opening one after the other.

![The list of workspaces over the window. On the left the search and New workspace…, below it three workspaces under Last 7 days, each with its sign, its name, a sentence such as "You planned the summer sowings for bed 3." and the time, and older ones under their month. On the right the preview of the first one: its sign and name, the sentence and the last question, and at the bottom Continue and Remove from list.](screenshots/workspace-list.webp)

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
- **The preview shows the chosen workspace** with its folder, the sentence and your last question in full. What it is furnished with you see and change once it is open, in the [kit](../workspace-page/) in the sidebar.
- **The search looks at more than the name:** also at the path, the sentence, your last question and the names of everything the workspace has of its own. *gitlab* finds the workspaces with that server. If the reason is not in the name, the line says what was found.
- **Something is missing.** *1 missing* means that something set up for this workspace does not work on this computer. Open it: a warning sign in its kit shows where.
- **Up to 100 workspaces** stay in the list. After that, the one you opened longest ago leaves it.

## The sentence about where you stopped

After an answer, Snotra asks the model for one short sentence about it.

- **What is sent:** your last question and the answer, a long one only with its beginning and its end. No files, no memory, no other messages.
- **Where it goes:** to the model that gave the answer. A chat with a model on your computer stays on your computer.
- **What it costs:** a small request per answer. It counts towards [the chat's cost](../../chatting/chat-cost/) and the [usage report](../../chatting/usage-report/).
- **When there is none:** for an answer you stopped, one that failed, a chat from before 1.43, or without a connection. Your last question or the chat's title is shown instead.

To do without it, switch off *Have a sentence written after each answer* under *Settings › General*. Then nothing extra is sent, and from its next question on a chat shows that question.

## Choose another sign

[since 1.43] Every workspace has a sign: an object — a globe, a bicycle, an anchor — on a shape. It stands in the bar at the left edge, next to the folder's name in the title bar and in this list, so you see which workspace you are in before you read its name. Snotra gives a folder its sign the first time it sees it, and no two workspaces have the same one.

To choose another one:

1. Open the list and point at the workspace.
2. Click the large sign in the preview. It carries a small pencil.
3. Choose an *Object*, a *Shape*, or both. The sign changes at once, everywhere in the window.
4. Close the choice with `Esc` or a click beside it.

![The choice of a sign in the preview of the list: under the sign and the name of the workspace the shapes circle, arch, square, hexagon, tag and shield in one row, below them 24 objects such as a plant, a globe, a flag and a bicycle, the current shape and object in full blue. The object of another workspace is faded, and a line below says that another workspace already has the faded signs.](screenshots/workspace-sign.webp)

With the keyboard: `Tab` from the search to the sign, `Enter` opens the choice, `Tab` moves between shapes and objects, and the arrow keys choose.

A faded one belongs to another workspace in the same combination. Choose a different shape first, and the object is free again.

## If it doesn't work

- **A workspace says *Folder missing*.** The folder was moved, renamed or deleted, or its drive is not connected. Once it is back, it opens again. If it has moved for good, choose *Find…* and the folder where it is now: see [Bring a moved folder's setup along](../moved-folder/).
- **You no longer need a workspace in the list.** Point at it and click the cross at its end, or choose *Remove from list* in the preview. With the keyboard, press `Tab` until the list has the focus, then `Delete` or `Backspace`. The folder, its chats and its setup stay as they are.
- **The search finds nothing.** It does not look into the chats themselves. For that, [ask about earlier chats](../../chatting/chat-history/#ask-about-earlier-chats).
