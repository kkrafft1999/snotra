---
title: Snotra Agent Manual
description: How to use Snotra Agent, the open-source desktop agent built around your folder.
---

Snotra Agent is an open-source desktop agent built around your folder. You open one folder, the file tree stays in view, and the chat works inside it. Nothing changes in that folder without asking you first. It works with cloud and local models, needs no account and sends no telemetry.

Snotra Agent is the desktop app of the Snotra AI platform. [since 1.17] Up to version 1.16 the app itself was called Snotra AI; its settings and chats carried over unchanged.

![The Snotra window: the kit as one line and the file tree of a project on the left, its README in the middle, and a chat on the right in which Snotra has read the README and summarised the project.](screenshots/overview.webp)

This manual explains how to use it: how to get started, how to work with files and chats, how Snotra decides what it may do on its own, and how to adapt it to your needs. The version it describes is shown next to the title at the top of every page.

## Where to start

- **New to Snotra:** [install it](getting-started/install/), [connect a model](getting-started/connect-a-model/) and [open a folder](getting-started/open-a-folder/). The chapter *Getting started* takes you from the download to the first chat.
- **Chatting:** [write a message](chatting/write-a-message/), [see what Snotra changed](chatting/review-changes/) and [continue an earlier chat](chatting/chat-history/).
- **The workspace:** [find your way around the window](workspace/the-window/), [find a file](workspace/find-a-file/) and [look at it](workspace/preview/), and [see what a workspace has](workspace/workspace-page/) in its kit.
- **Safety:** [why Snotra asks before it acts](safety/why-snotra-asks/), and how to [choose a mode](safety/choose-a-mode/) for a chat or a folder.
- **Customising:** [manage your models](customising/models/), give a project [its instructions](customising/project-instructions/), let Snotra [remember](customising/memory/) facts and follow [rules](customising/rules/), and add [skills](customising/skills/) or [MCP servers](customising/mcp-servers/).
- **When something goes wrong:** what to do about [an error from the model](troubleshooting/provider-errors/) or [a keychain question](troubleshooting/keychain-and-storage/), and [how to report a problem](troubleshooting/logs-and-reports/).
- **Reference:** every [keyboard shortcut](reference/keyboard-shortcuts/), [where Snotra keeps its files](reference/files-and-folders/) and a [glossary](reference/glossary/).
- **Download:** the latest release for macOS, Windows and Linux is on the [releases page](https://github.com/kkrafft1999/snotra/releases/latest).
- **Problems and ideas:** report them as an [issue on GitHub](https://github.com/kkrafft1999/snotra/issues/new/choose).

## The manual inside Snotra

[since 1.19] *Help › Snotra User Manual* — or `F1` — opens this manual in a window of its own inside Snotra. It is the copy that came with your version of the app, so it describes exactly what you have installed and works without an internet connection. It follows the language and the light or dark theme you chose for Snotra.

- The chapters are on the left; on a narrow window they move behind *Contents*. *On this page* on the right jumps to a section.
- **Search** sits above the chapters — or press `Cmd+F` / `Ctrl+F`. Type a few words: the pages that contain all of them take the place of the chapters, each with the section and a line of text around the match. Capitals and accents do not matter. `↑` `↓` choose a result, `Enter` opens the page at that section, `Esc` brings the chapters back. On a narrow window, the magnifier next to *Contents* opens it.
- `‹` and `›` go back and forward through the pages you read, with the same keys as in the preview: `Cmd+[` and `Cmd+]` on macOS, `Alt+←` and `Alt+→` on Windows and Linux.
- `−` and `+` — or `Cmd` / `Ctrl` with `+`, `−` and `0` — make the text larger or smaller.
- *Open on the web* shows the same page on docs.snotra-ai.dev, which always describes the latest release.
- **From the settings and the lists of the kit**, the `?` next to a heading opens the manual right at the part about it.

## Help improve this manual

On docs.snotra-ai.dev, every page has an *Edit page* link at the bottom. The manual lives in the same repository as the app, in English and German, and changes go through a pull request like any other change.
