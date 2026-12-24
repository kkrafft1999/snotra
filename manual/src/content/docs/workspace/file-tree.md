---
title: Work in the file tree
description: Open files, show hidden ones, use the context menu and the keyboard, and read the marks Snotra leaves in the tree.
sidebar:
  order: 2
---

The file tree on the left shows the open folder as it is on disk. It follows changes as they happen — a file Snotra or another program writes appears right away.

[since 1.43] The line *File tree* above it holds what you do with the files: its `⋯` menu filters them, creates a file or a folder and shows hidden files. Above that line stands the [kit of the workspace](../workspace-page/#use-the-kit-in-the-sidebar), which you can pull open over the tree.

## What you need

An open folder — see [Open a folder](../../getting-started/open-a-folder/).

## Open a file

Click a file to show it in the middle column; click a folder to open or close it. Everything that can be shown — text, code, Markdown, images, PDFs, HTML pages — opens in the preview: [Look at a file](../preview/).

## Show hidden files

Files and folders whose name starts with a dot — `.github`, `.gitignore`, `.env` — are hidden at first. Show them with *Show hidden files* in the `⋯` menu of the line *File tree*, with `Cmd+Shift+.` / `Ctrl+Shift+.`, or with *View › Show Hidden Files*. They appear dimmed in their usual place. The setting applies to every folder and stays set after a restart. `.git`, `.DS_Store`, `Thumbs.db` and `desktop.ini` stay out either way.

![The top left of the window with the ⋯ menu of the tree open: Filter files (⌘P), New file, New folder, and Show hidden files (⇧⌘.).](screenshots/tree-actions.webp)

## Recognise links

A symbolic link — `.claude/skills` pointing to `.agents/skills`, say — shows the icon of what it points to, with a small arrow in its lower left corner. Hover over it to see where it leads. [since 1.22]

- A **link to a folder inside the open folder** opens and closes like any folder.
- A **link to a folder outside the open folder** is shown, but does not open: Snotra only works inside the folder you opened. The tooltip says *outside the open folder*.
- A **link whose target is gone** is drawn in amber with a dashed outline, and its tooltip says *target missing*. Clicking it opens nothing.

Snotra itself never follows a link when it lists or searches the folder for a chat.

## The context menu

Right-click a row — or `Cmd`-click / `Ctrl`-click it, or press `Shift+F10` on a focused row — for what you can do with it:

- ***Open*** opens the file in the app your system uses for it. For a program or a script — `setup.bat`, an `.app`, a file marked executable — opening means running it, with your rights and outside Snotra's sandbox, so Snotra asks first, with *Cancel* preselected.
- ***Reveal in Finder*** (*Show in Explorer* on Windows, *Show in file manager* on Linux).
- ***Information*** opens a small window about the entry: the name with its type and size at the top, the full path below it, then the dates and the app *Open* would use. The button next to the path copies it to the clipboard; ***Reveal in Finder*** at the bottom shows the entry in its folder. For a folder it counts the entries directly inside it. `Esc` or *OK* closes the window. [since 1.19]
- ***New File…***, ***New Folder…*** and ***Rename…*** — see [Create, rename, move and delete](../manage-files/).
- ***Delete…*** moves the file or folder to the trash, after you confirm it.
- ***Show changes*** and ***Remove mark*** for files Snotra changed — see below.

## Use the keyboard

The tree works without a mouse. Click into it, or move there with `Tab`, then:

| Keys | What they do |
| --- | --- |
| `↑` `↓` | Move from row to row |
| `→` | Open a folder; on an open one, move to its first entry |
| `←` | Close a folder; on anything else, move to the folder it is in |
| `Home` `End` | First or last row |
| `Enter` | Open the file, or open or close the folder |
| `F2` | Rename the row |
| `Shift+Enter` | Insert the row as `@path` into the chat input |
| `Shift+F10` | Open the context menu |
| A letter | Start the filter with it — see [Find a file](../find-a-file/) |

## The marks Snotra leaves

While Snotra works in a chat, the tree marks what it touched, at the right edge of the row: a filled **M** for a file it changed that you have not looked at yet, its outline once you have, and a grey **R** for a file it only read. A closed folder carries the mark of what lies inside. Hover over a mark to have it said in words. The marks belong to the chat; the eraser in the line *File tree* clears them. What they lead to is on [See what Snotra changed](../../chatting/review-changes/).

## If it doesn't work

- **Only the line *File tree* is there, without files.** The kit has the whole sidebar. Click the arrow in that line. [since 1.43]
- **A folder ends with a line saying how many entries are not shown.** The tree lists at most 2,000 entries per folder. Use the filter to reach the others.
- **A file does not open in its app.** No app on your system is set up for this type; the message says so.
