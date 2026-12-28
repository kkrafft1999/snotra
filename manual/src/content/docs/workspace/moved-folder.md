---
title: Bring a moved folder's setup along
description: Move or rename a folder, and Snotra offers to carry its setup over to the new place — what you granted there, its own tools and settings, and its chats. It always asks first.
sidebar:
  order: 13
---

[since 1.42] What you set up for a workspace is kept on this computer under the folder's path. When you move or rename the folder, that setup can move with it: the hosts, programs and folders you granted, the sandbox setting, the default mode and rules, environment variables, the workspace's own tools, skills and settings, and its chats.

![The dialog Carry over the setup of garden-planner? over the window, under the line Moved workspace. It says this folder carries the id of the workspace at a path ending in garden-2026, and that the folder there is gone. Comes along · 5: Connection to api.open-meteo.com; Program curl with api.open-meteo.com; Read a path ending in garden-photos; Always ask as the default mode; and its own tools, skills and settings, here the shell. At the bottom the note that a copy of a folder carries the same id, and the buttons Not now and Carry over.](screenshots/workspace-moved.webp)

## What you need

The folder at its new place, and nothing left at the old one. Snotra never takes the setup of a folder that is still there.

## Steps

**The folder has a [setup list](../setup-list/).** Open it at its new place. The list carries an id, and Snotra recognises the workspace by it.

1. Read what *Comes along*.
2. Click ***Carry over***, and confirm the system dialog. It names every host, program and folder once more.

**The folder has no setup list**, or you want to start from the old entry:

1. Click the four squares on top of the bar at the left edge. In the list of workspaces, the old entry says *Folder missing*.
2. Click the entry — *Find…* — and choose the folder where it is now. Snotra opens it and offers the setup of the old one in the same dialog.

## What happens

- The setup belongs to the new path from now on. Nothing is kept for the old one, and its entry leaves the list of folders.
- [since 1.43] The workspace keeps its [sign](../switch-workspace/#choose-another-sign).
- What the folder at the new place already had stays, and what was carried over is added to it.
- What you already answered in the setup list is not asked again.
- If *Run commands* or *Python* was switched on for this workspace only, the system asks about it separately.

*Not now* — or `Esc` — changes nothing. Snotra offers it again the next time it starts.

## Why Snotra asks

The id is a line in a file, and a file is copied with its folder. A copy, a colleague's clone or a download can carry the id of a workspace of yours. That is why recognising it gives the folder nothing: only your confirmation does. Carry over only if this folder is that workspace.

## If it doesn't work

- **Snotra offers nothing.** The old folder may still be there — then the new one is a copy, and starts without grants. Or it was on a drive that is not connected, so Snotra cannot tell. Or the folder has no setup list, or you never answered it at the old place: use *Find…*.
- **The dialog says the folder carries a different id.** You chose a folder with a setup list of another workspace. Check that it is the right one before you carry anything over.
- **The old entry is no longer in the list.** You removed it, or it was the oldest of more than 100. Set the folder up again in its [kit](../workspace-page/).
