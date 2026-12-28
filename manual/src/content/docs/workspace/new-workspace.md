---
title: Set up a new workspace
description: A folder you open for the first time is a workspace right away. What it starts with, and how you add what is missing.
sidebar:
  order: 10
---

[since 1.42] A folder you open for the first time becomes a workspace right away: everything that is [global](../workspace-page/) works there without any setup. [since 1.43] You start at once and add what is missing when you need it, in the kit.

## Steps

1. Click the plus in the bar at the left edge and choose the folder. If it has a `README.md`, the middle column shows it.
2. Write your first question into the chat, or see what is there first: open the [kit](../workspace-page/#use-the-kit-in-the-sidebar) above the file tree.
3. If something is missing, press `Cmd+J` / `Ctrl+J` and type what you need into the field ***What do you need here?*** — *calendar*, for example. `Enter` switches the best hit on, in this workspace only.

The kit is the one place where you set a workspace up. [Find what you need and switch it on](../workspace-page/#find-what-you-need-and-switch-it-on) explains the field; everything else about the kit is on the same page.

Snotra gives every workspace a sign. To pick another one, see [Choose another sign](../switch-workspace/#choose-another-sign).

## What a new workspace starts with

[since 1.43] A new workspace starts with the switches of the one you used last: whether it uses the global memory, rules and skills, which tools and MCP servers are on, which provider it searches with.

Three things don't come along, however the last workspace was set:

- **Python and the shell are off.** Snotra [asks for them on a card](../workspace-page/#when-snotra-needs-something-that-is-off-here) when the work needs them.
- **The chats of other workspaces are off**, in the same way.
- **The sandbox is on.** You can only switch it off afterwards, in the workspace's kit.

What you granted the last workspace — folders outside it, programs, hosts, environment variables — stays there as well. What every workspace should have, you [make global](../workspace-page/#remove-something-or-make-it-available-everywhere).

## What happens

- What you switch on or add under *This workspace* applies to this workspace only, and you change it any time. Every other workspace stays as it is.
- A folder that brings a [setup list](../setup-list/) shows the list when you open it. A folder you moved can [bring its setup along](../moved-folder/).

## If it doesn't work

- **The middle column stays closed.** The folder has no `README.md`. See [Find your way around the window](../the-window/).
- **Something the last workspace could do doesn't work here.** It was granted to that workspace only, or it is one of the three things that never come along. Switch it on or add it in the kit.
- **The welcome with its suggestions is gone, and so is *Set up like…*.** Both were there in version 1.42 only. [since 1.43] A new folder opens like any other, and you set it up in the kit.
