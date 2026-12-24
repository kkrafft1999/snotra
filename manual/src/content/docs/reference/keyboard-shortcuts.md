---
title: Find a keyboard shortcut
description: Every shortcut Snotra adds to the usual system ones — in the window, the chat input, the file tree, the preview, menus and dialogs.
sidebar:
  order: 1
---

Copy, paste, undo, select all, full screen and minimising work as in any other app on your system and sit in the *Edit*, *View* and *Window* menus. This page lists what Snotra adds. `Cmd` is the command key on macOS; on Windows and Linux read it as `Ctrl`.

## Anywhere in the window

These work with the focus in the chat input as well.

| What it does | macOS | Windows / Linux | Menu |
| --- | --- | --- | --- |
| Start a new chat | `Cmd+N` | `Ctrl+N` | *File › New Chat* |
| Start or stop dictation [since 1.20] | `Cmd+D` | `Ctrl+D` | *Edit › Voice Input* |
| Open the settings | `Cmd+,` | `Ctrl+,` | *Snotra Agent › Settings…* on macOS, *View › Settings…* elsewhere |
| Open the usage report [since 1.28] | `Cmd+Shift+K` | `Ctrl+Shift+K` | *View › Usage & Cost…* |
| Show or hide the sidebar — in a Markdown preview you edit, the key means bold [since 1.33] | `Cmd+B` | `Ctrl+B` | *View › Toggle Sidebar* |
| Show or hide hidden files in the tree | `Cmd+Shift+.` | `Ctrl+Shift+.` | *View › Show Hidden Files* |
| Filter the file tree | `Cmd+P` | `Ctrl+P` | *View › Filter Files…* |
| Find what you need and switch it on in this workspace [since 1.43] | `Cmd+J` | `Ctrl+J` | *View › Add to This Workspace…* |
| Switch to the first to ninth workspace in the bar at the left edge [since 1.43] | `Cmd+1` to `Cmd+9` | `Ctrl+1` to `Ctrl+9` | — |
| Go back to the file the preview showed before [since 1.18] | `Cmd+[` | `Alt+←` | *View › Back* |
| Go forward again [since 1.18] | `Cmd+]` | `Alt+→` | *View › Forward* |
| Switch a Markdown or SVG file between its preview and its source | `Cmd+Shift+M` | `Ctrl+Shift+M` | *View › Preview or Source* |
| Comment on the passage selected in a Markdown preview [since 1.32] | `Option+Cmd+M` | `Ctrl+Alt+M` | — |
| Open this manual [since 1.19] | `F1` | `F1` | *Help › Snotra User Manual* |

Hidden files, *Back*, *Forward* and the digits of the workspaces follow the **key**, not the character on it: `Cmd+Shift+.` works on a German keyboard, where `Shift+.` types a colon, and `Cmd+[` and `Cmd+]` work on the keys in their place. The settings have no button in the window on purpose — see [Find your way around the settings](../../customising/settings/).

![The top left of the window with the ⋯ menu of the tree open: Filter files (⌘P), New file, New folder, and Show hidden files (⇧⌘.).](screenshots/tree-actions.webp)

The menus show the shortcut next to each entry, as in the ⋯ menu of the tree above.

## In the chat input

| What it does | Keys |
| --- | --- |
| Send the message | `Enter` |
| Start a new line | `Shift+Enter` |
| Paste an image as an attachment | `Cmd+V` / `Ctrl+V` |
| In the list after `@` or `/`: choose · take it · close it | `↑` `↓` · `Enter` or `Tab` · `Esc` |
| Refuse the approval card that is on screen | `Esc` |
| Copy the tool log's diagnostics as JSON, for a bug report | `Cmd+Shift+D` / `Ctrl+Shift+D` |

`Esc` refuses an approval card only when no menu or other field is waiting for the key. No button on a card is preselected: see [Answer an approval request](../../safety/approve-a-request/). The lists are explained in [Refer to a file](../../chatting/refer-to-a-file/) and [Use skills](../../customising/skills/).

The model menu and the mode menu above the input take `↑` `↓` to move and `Esc` to close.

## In the file tree

Click into the tree, or move there with `Tab`. The full table with what each key does is in [Work in the file tree](../../workspace/file-tree/#use-the-keyboard).

| What it does | Keys |
| --- | --- |
| Move from row to row · to the first or last row | `↑` `↓` · `Home` `End` |
| Open a folder · close it | `→` · `←` |
| Open the file, or open or close the folder | `Enter` |
| Rename the row | `F2` |
| Insert the row as `@path` into the chat input | `Shift+Enter` |
| Open the context menu | `Shift+F10`, or `Cmd`-click / `Ctrl`-click |
| Start the filter with a letter | type the letter |
| In the filter: choose · by page · open · close | `↑` `↓` · `PgUp` `PgDn` · `Enter` · `Esc` |
| While renaming: take the name · leave it as it was | `Enter` · `Esc` |
| In the list of workspaces, from the search: choose · open · empty the search, then close | `↑` `↓` · `Enter` · `Esc` |
| In the list of workspaces, with the focus on the list: first · last · remove from the list | `Home` · `End` · `Delete` or `Backspace` |

## In the preview

| What it does | Keys |
| --- | --- |
| Zoom a PDF, an image or a Markdown file in · out · back to its fitted size | `Cmd` and `+` · `Cmd` and `−` · `Cmd` and `0` (`Ctrl` on Windows and Linux) |
| In a PDF: first page · last page | `Home` · `End` |
| In a PDF [since 1.32]: comment on the selected text · save the comment | `Cmd+Alt+M` / `Ctrl+Alt+M` · `Cmd+Enter` / `Ctrl+Enter` |
| While editing a text file [since 1.24]: save now · stop editing | `Cmd+S` / `Ctrl+S` · `Esc` |
| While editing a Markdown preview [since 1.33]: bold · italic · strikethrough · code · link | `Cmd+B` · `Cmd+I` · `Shift+Cmd+X` · `Cmd+E` · `Cmd+K` (`Ctrl` on Windows and Linux) |
| While editing a Markdown preview [since 1.33]: bulleted · numbered list · checklist | `Shift+Cmd+8` · `Shift+Cmd+7` · `Shift+Cmd+9` (`Ctrl+Shift` on Windows and Linux) |
| While editing a Markdown preview [since 1.33]: paragraph · heading 1 · 2 · 3 | `Option+Cmd+0` · `1` · `2` · `3` (`Ctrl+Alt` on Windows and Linux) |
| While editing a Markdown preview [since 1.33]: to the formatting toolbar · back to the text | `Alt+F10` · `Esc` |

The zoom keys act on the document only while the preview has the focus — click into it first. Otherwise they zoom the whole window, as *View › Zoom In* does. A Markdown file returns to 100 % with `Cmd+0`, a PDF or an image to its fitted size. The Markdown zoom is [since 1.19]. Details in [Look at a file](../../workspace/preview/).

## Columns, menus and dialogs

| What it does | Keys |
| --- | --- |
| Move a focused column divider · in larger steps · to its end | `←` `→` · `Shift+←` `Shift+→` · `Home` `End` |
| In the settings: previous or next section · first or last | `↑` `↓` or `←` `→` · `Home` `End` |
| In the field *What do you need here?* [since 1.43]: choose · switch on here · empty the field, then close | `↑` `↓` · `Enter` · `Esc` |
| Close a dialog, a menu or an enlarged image | `Esc` |

## If it doesn't work

- **A shortcut does nothing.** Look at *View*, *File* or *Edit* in the menu bar: the menu shows the shortcut next to each entry. The ones that follow the physical key — hidden files, *Back*, *Forward* — are shown there but handled by the window itself.
- **`Cmd` and `+` makes the whole window larger.** The preview did not have the focus. Click into the document and press it again; *View › Actual Size* puts the window back.
