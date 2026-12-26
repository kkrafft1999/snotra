---
title: Manage your models
description: Keep several models side by side, connect a server with an OpenAI-compatible interface, and edit, hide or remove an entry.
sidebar:
  order: 2
---

*Settings › Models and keys* holds every model Snotra can chat with, under *Preferred models*: cloud models with your own key and models on your own computer or on a server of your organisation, side by side. You pick one per chat.

The first one is set up in [Connect a model](../../getting-started/connect-a-model/). This page is about keeping several.

## What you need

For each model either a key from its provider or the address of a server that runs it.

## The list

![Settings › Models and keys with three entries — OpenAI · gpt-5-mini, OpenAI · gpt-5 and LM Studio · qwen3-coder with its server address — each with a pencil, a switch and a bin, and the button "Add model" at the top.](screenshots/models-list.webp)

Every row is one entry: a provider with one model. Each row has

- a **pencil** to edit it — the dialog is then called *Edit model*, and *Apply changes* replaces the row;
- a **switch** that decides whether the entry appears in the chat's model menu, so you can keep a model without offering it;
- a **bin** to remove it.

Changes take effect when you click *Apply* at the bottom of the settings.

[since 1.43] Below the list the page holds the model for [delegated tasks](../../chatting/delegate-tasks/#choose-the-model-for-tasks), your own [prices](../../chatting/chat-cost/#prices-of-your-own), the [keys for the web search](../built-in-tools/#web-search) and the [image model](../built-in-tools/#image-generation). Which model new chats of a workspace start with, you choose in its [kit](../../workspace/workspace-page/#choose-the-model-new-chats-start-with).

## The providers

| Provider | Access | Images | Good to know |
| --- | --- | --- | --- |
| *OpenAI* | API key | Yes | GPT-5 and later, with images and reasoning levels. One key for all OpenAI entries. |
| *ChatGPT (your plan)* | Sign in with ChatGPT | Yes | [since 1.39] Uses the ChatGPT plan you already have — no key. See [Use your ChatGPT plan](#use-your-chatgpt-plan). |
| *Anthropic (Claude)* | API key | Yes [since 1.27] | One key for all Anthropic entries. Reasoning levels for the models that think — [which ones](../../chatting/model-and-reasoning/#which-models-have-levels). |
| *Google (Gemini)* | API key | Yes, PNG, JPEG and WebP — no GIF [since 1.27] | One key for all Google entries. Reasoning levels from Gemini 2.5 on. |
| *Ollama (local)* | Server URL | Yes, with a model that understands images [since 1.27] | Ollama's own interface, `http://localhost:11434` by default. Reasoning levels for gpt-oss, off and on for other thinking models. |
| *OpenAI-compatible* | Server URL, key optional | When *Allow image attachments* is on for the entry | Everything else with an OpenAI-shaped interface. Each entry has its own address, key and name. Reasoning levels when *Offer reasoning levels* is on for the entry. |
| *Claude Code (your installation)* | Your Claude Code login | Yes | [since 1.34] Runs the Claude Code you installed, on your own Claude plan — no key. See [Use Claude Code on your Claude plan](#use-claude-code-on-your-claude-plan). |

## Connect a server with an OpenAI-compatible interface

LM Studio, MLX-LM, llama.cpp, vLLM, a gateway of your organisation, or a router service such as OpenRouter:

1. Click *Add model* and choose *OpenAI-compatible* under *Provider*.
2. Under *Template*, choose the kind of server. It fills in the *Server URL* and the *API style*; everything stays editable, and the template itself is not stored. For anything not listed, choose *Custom endpoint*.
3. Give the entry a *Display name* if you run several servers — it tells them apart in the menu.
4. Fill in what your server needs (see below), then click *Load models* or type the model name.
5. Click *Apply*, then *Apply* at the bottom of the settings.

![The dialog "Add model" for an OpenAI-compatible server: provider OpenAI-compatible, template LM Studio, display name LM Studio, server URL http://localhost:1234/v1, an empty API key field, extra headers, and the API style "Chat Completions only".](screenshots/add-compatible.webp)

| Field | What it is for |
| --- | --- |
| *Server URL* | The root of the interface, for example `http://localhost:1234/v1`. |
| *API key* | Optional. Leave it empty for a server on your computer; then no `Authorization` header is sent. |
| *Extra headers* | One `Name: value` per line, for a gateway token or a tenant header. Stored encrypted like a key and not shown again. |
| *API style* | *Chat Completions only* fits almost every server. Choose the one with `/responses` only if the service offers it; Snotra falls back once if it does not. |
| *Ignore TLS certificate (insecure)* | Only for a self-signed or internal certificate you trust. |
| *Model* | The model name as the server knows it. Type it, or click *Load models*: [since 1.29.1] the arrow at the end of the field then opens the whole list, whatever name already stands in it, and typing narrows the list down. ↓ opens it from the keyboard, Enter takes the highlighted model, Esc closes the list. A name that is not in the list still counts. |
| *Send tools along* | On by default. Switch it off for a server that chokes on tool descriptions — then it stays a plain chat, without files or commands. [since 1.24] While such a model is selected, the pill next to the message field says *No tools*. |
| *Allow image attachments* | Off by default. Switch it on only if the model understands images. |
| *Offer reasoning levels* | [since 1.27.2] Off by default. Switch it on if the server takes a reasoning level — vLLM, OpenRouter, or LM Studio and llama.cpp with gpt-oss. The chat's model menu then offers `low`, `medium` and `high` for this entry, and Snotra sends the level as `reasoning_effort` (Chat Completions) or `reasoning.effort` (Responses). Off, nothing is sent. See [Switch the model or the reasoning level](../../chatting/model-and-reasoning/). |
| *Max output tokens* | [since 1.21.1] Empty by default: the server decides how long an answer may get. Enter a number if answers stop early or a model does not stop at all. Snotra sends it with every request, as `max_tokens` (Chat Completions) or `max_output_tokens` (Responses). |

A key and extra headers go only to the address they were stored with. If you change the address, enter the key again.

## Use your ChatGPT plan

[since 1.39] If you pay for a ChatGPT plan, Snotra can chat on it instead of on an OpenAI API key. You sign in once with your ChatGPT account; OpenAI calls this *Sign in with ChatGPT*.

### What you need

- A ChatGPT account with a plan that allows using it in other apps, such as Plus or Pro.
- A browser on this computer, for signing in.
- A company workspace may not allow it. Then OpenAI refuses the sign-in, and only your workspace admin can change that.

### Steps

1. Click *Add model* and choose *ChatGPT (your plan)* under *Provider*. The dialog says what using it means.
2. Under *Account*, click *Continue with ChatGPT*. Your browser opens OpenAI's sign-in page.
3. Sign in and allow Snotra to use your plan. The browser then says you can close the tab.
4. Back in Snotra, the dialog shows your account and loads the models your plan offers. The first time, it also says *You're using your ChatGPT plan* — confirm with *Got it*.
5. Choose a model, click *Apply*, then *Apply* at the bottom of the settings.

To sign out, open the entry again and click *Sign out* next to your account.

### What happens

- Your password goes to OpenAI only; Snotra never sees it. What Snotra keeps is a sign-in token, encrypted in your system's keychain. It is renewed by itself while you use Snotra; after about a month without use you sign in again.
- Chats go to OpenAI's API directly, on your plan. Snotra's own tools, your [permission mode](../../safety/tools-and-security/), approvals and the [sandbox](../../safety/sandbox/) apply as with every other provider.
- OpenAI keeps no copy of the conversation for later requests (`store: false`); Snotra sends the history along each time, as it does everywhere.
- While a chat runs on your plan, *Using ChatGPT plan · Manage usage* stands next to the message field. *Manage usage* opens your usage page at ChatGPT. The chat's cost view shows *Covered by your plan — no API bill.*
- Usage counts against your ChatGPT plan, and OpenAI's terms for that plan apply. On Plus, the plan's usage limit is shared with every other app that uses it.
- The reasoning levels are the ones OpenAI lists for each model.

### If it doesn't work

| What you see | What to do |
| --- | --- |
| *Waiting for your browser…* and nothing happens | Finish the sign-in in the browser. If OpenAI refused it — a company workspace, for example — click *Cancel* and sign in with another account. |
| *Sign-in didn't go through: it was refused at OpenAI.* | You or your workspace declined. Ask your workspace admin, or use another account. |
| *You signed in, but didn't allow Snotra to use your ChatGPT plan.* | Click *Sign in again with ChatGPT* and allow plan usage this time. |
| *This account can't use its ChatGPT plan in other apps.* | Your plan doesn't include it. Use another account or an [OpenAI API key](#the-providers). |
| *ChatGPT plan limit reached.* | Wait until your plan frees up — *Manage usage* shows when — or switch to another model. |
| *Your ChatGPT sign-in has expired.* | Open the entry and click *Sign in again with ChatGPT*. |
| *Snotra can't store the sign-in: the system keychain is not available.* | On Linux, Snotra needs a keychain such as GNOME Keyring or KWallet. |

## Use Claude Code on your Claude plan

[since 1.34] If you have Claude Code installed and signed in with a Claude plan, Snotra can chat through it instead of through an API key.

### What you need

- Claude Code on this computer, signed in: run `claude` once in a terminal and sign in there. Snotra never signs in for you.
- A Claude plan that includes Claude Code.

### Steps

1. Click *Add model* and choose *Claude Code (your installation)* under *Provider*. The dialog says what using it means.
2. Click *Load models*. Snotra checks that Claude Code is there and signed in, then offers `fable`, `opus`, `sonnet` and `haiku` — Claude Code picks the current model of each family.
3. Click *Apply*, then *Apply* at the bottom of the settings.

### What happens

- Snotra starts your own, unchanged Claude Code in the background for each chat. It reads none of Claude Code's login data; signing in stays with Claude Code.
- Claude Code's own tools stay switched off. It works only through Snotra's tools, so your [permission mode](../../safety/tools-and-security/), approvals and the [sandbox](../../safety/sandbox/) apply exactly as with every other provider.
- Claude Code keeps no sessions of its own for these chats.
- Usage counts against your Claude plan, and Anthropic's terms for that plan apply. The chat's cost view shows *Covered by your plan — no API bill.*
- Reasoning levels `low` to `max` are passed on as Claude Code's effort level.

### What the model gets

Claude Code is only the way in: the model is Claude, and the instructions come from Snotra.

- **Snotra's instructions replace Claude Code's.** The model gets the same system prompt Snotra gives every other provider; Claude Code's own system prompt is not sent. Your Claude Code settings, hooks, skills, subagents and `CLAUDE.md` files are not loaded either.
- **Only Snotra's tools,** with their descriptions unchanged. Their names carry the prefix `mcp__snotra__`, for example `mcp__snotra__read_file_text`.
- **A short block that Claude Code always adds.** Claude Code puts a few lines of context of its own into every conversation, and Snotra cannot switch them off:
  - today's date, and the model's name and knowledge cutoff;
  - the operating system, the shell, and the temporary folder Snotra starts Claude Code in — not your workspace — with whether it is a Git repository;
  - the email address of your Claude account, with a note to keep it private;
  - two general safety notes: on handling downloaded files, and on sending values with `curl`;
  - when Snotra offers tools, a few general notes on using them, such as calling independent tools at the same time.

  Together that is about 600 tokens, about 1,000 when tools are offered. It goes with every request and counts against your plan like the rest of the chat. This was checked with Claude Code 2.1; a later version can change the block.

### If it doesn't work

| Message | What to do |
| --- | --- |
| *Claude Code was not found on this computer* | Install Claude Code, run `claude` once in a terminal, then click *Load models* again. |
| *Claude Code is not signed in* | Run `claude` in a terminal and sign in. |
| *The usage limit of your Claude plan is reached* | Wait until the time it names, or switch the chat to another model. |
| *Claude Code reported an error* or *stopped unexpectedly* | The message carries Claude Code's own words. Updating Claude Code (`claude update`) helps with an outdated version. |

## What happens

The entries appear in the chat's model menu, in the order of the list. Keys and headers are stored encrypted on this computer and are not shown again — leave the field empty to keep what is stored, or remove it with the bin next to the field.

A server counts as local when its address is `localhost`, `127.0.0.x`, `::1` or ends in `.local`. Snotra then waits longer for its model list and sends a shorter part of the conversation with each request.

## If it doesn't work

- **The model list stays empty.** Not an error for an OpenAI-compatible server: the line under the field says why, and a typed name works as well.
- ***… is already in the list.*** The provider and model are listed already, under the name the message gives; edit that row instead. An entry that is only missing its key is the exception: adding it again with a key completes it.
- ***The answer was cut off: the model reached its output limit.*** The server stopped the answer at its output limit, and many local servers set a small one. Raise *Max output tokens* for that entry; a few thousand is usually plenty.
- ***Enter a whole number from 1 to 1,000,000*** under *Max output tokens*: the field takes digits only, or nothing at all, and the dialog stays open until the value fits.
- ***The server did not take the reasoning level …*** The server turned the level down; its own words follow in the message. Choose another level in the model menu — some models take only some of them — or switch off *Offer reasoning levels* for the entry if the server takes none at all.
- **A model only ever answers in text.** Either *Send tools along* is off — the pill next to the message field then says *No tools* — or the model cannot use tools. Snotra needs tools to read and change files.
