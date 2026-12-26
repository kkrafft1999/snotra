---
title: Write a message
description: Send a message, stop an answer, attach a screenshot, dictate, and see what a request costs.
sidebar:
  order: 1
---

Everything you ask Snotra goes through the input field at the bottom of the chat. It also carries the model, the mode and the size of the last request.

## What you need

An open folder and a connected model — see [Open a folder](../../getting-started/open-a-folder/) and [Connect a model](../../getting-started/connect-a-model/).

## Send a message

1. Click into the input field and type your question or task.
2. Press `Enter` to send it. `Shift+Enter` starts a new line instead.

While Snotra answers, the send button turns into a stop button. Click it to cancel the answer; whatever the answer had done up to then stays done.

Point Snotra to a particular file with `@`: [Refer to a file](../refer-to-a-file/).

## Attach a screenshot

1. Copy an image to the clipboard — a screenshot, for example (`Cmd+Ctrl+Shift+4` on macOS, the Snipping Tool on Windows).
2. Click into the input field and paste it with `Cmd+V` / `Ctrl+V`.

The image appears above the input line with a preview, its size and a button to remove it. You can send it with a question or on its own. PNG, JPEG, GIF and WebP work (Gemini takes no GIF, see below), up to four images per message and 5 MB each; larger images are scaled down before they are sent.

Whether an image goes along depends on the provider, not only on the model:

- *OpenAI* — yes.
- *OpenAI-compatible* — only when *Allow image attachments* is switched on for the entry under *Settings › Models and keys*. Otherwise Snotra says that image attachments are switched off for this connection.
- *Anthropic (Claude)* [since 1.27] — yes.
- *Google (Gemini)* [since 1.27] — yes, as PNG, JPEG or WebP. Gemini does not take GIF; Snotra says so instead of pasting.
- *Ollama* [since 1.27] — yes, when the model understands images, such as `gemma3`, `qwen2.5vl` or `llava`.

The overview per provider is in [Models](../../customising/models/#the-providers).

The image is part of the chat and comes back when you open it again from the history.

## Dictate

1. Click the microphone in the input field, or press `Cmd+D` (`Ctrl+D` on Windows and Linux), and speak.
2. What you say appears in the input field while you speak, where the caret was — grey and slanted for as long as the recording runs [since 1.20]. A red level next to the microphone shows that it hears you, a clock how long it has been running.
3. Spot a misheard word? Correct it straight away: a sentence is finished as soon as you pause, and from then on you can change it while you go on speaking. Only the sentence you are still in can't be edited.
4. Click the microphone again, or press `Cmd+D` / `Ctrl+D`, to stop. Snotra finishes the last sentence, and everything turns into ordinary text, ready to change or send.

![The input field during a recording: a typed "Note for the sowing calendar:" and after it, grey and slanted, the dictated sentences. Below, the red microphone, a level, "Recording …" and the time.](screenshots/dictation.webp)

While you dictate, the pills next to the microphone and the token counter make room for the recording; they come back when you stop. Sending the message ends the recording, and what was dictated goes with it. The shortcut is also in the menu, *Edit › Voice Input*.

Dictation uses OpenAI's speech recognition: the recording goes to OpenAI, which is also what the microphone's tooltip says. It needs an OpenAI key under *Settings › Models and keys*, even when the chat runs on another provider; OpenAI bills it by the minute. A recording stops by itself after five minutes; half a minute before, the line next to the microphone says so.

If the live text can't be had — a network that blocks the connection, say — the recording goes on without it, and the text comes when you stop. How to tell, and what to do: [When dictation doesn't work](../../troubleshooting/voice-input/).

## See what a request costs

Next to the send button, the input field shows the size of the last request in tokens: everything the model received — the conversation, the instructions, the descriptions of the tools. Click it to see what it consists of: every skill, the tools, the rest of the instructions and the conversation. The total is the provider's own figure. [since 1.40] So is the conversation, as far as Snotra could count it: between two requests of a chat, the difference in the provider's figure is exactly what the conversation grew by. The other parts — instructions, skills, tools — are estimated from their length, and the note below the breakdown says which figures are counted and how much of the conversation is still estimated, such as what was already in a chat when Snotra was started.

## Decide how much of the conversation travels

[since 1.38] Not every message of a long chat goes out with every request. Snotra keeps a budget for the conversation, and once it is full the oldest messages stay behind — the chat itself keeps every one of them, only the request is smaller.

[since 1.41] With a cloud model they no longer simply stay behind: the chat's model condenses them into a summary, and the summary goes out in their place — the goal of the chat, what was decided and why, the names, paths and figures it was about, what is still open. While it is written, the status line of the answer says *Condensing earlier messages …*. In the chat a line marks where the summary ends, such as *24 earlier messages condensed*; click it to read the summary the model now gets. The next requests reuse it, and once more messages fall out it is extended rather than written again. The summary is a request of its own and counts towards the chat's cost. If it cannot be written, the oldest messages stay behind as before and the counter says so. A model on your own machine keeps leaving them behind: condensing would mean reading the whole beginning again, which takes minutes there.

The counter says how full the budget is: *25 K / 200 K*. [since 1.40] The first figure is the provider's count of the last request whenever the provider reports one; an estimate is marked *≈* in the breakdown. From three quarters it changes colour and says the room is running short; from nine tenths it says the budget is nearly full.

1. Click the counter. *Budget for the history* sits at the top, with a bar for the last request; the breakdown below it starts collapsed.
2. Pick a step: 50 K, 100 K, 200 K or 500 K tokens. The smaller steps keep each request lean; 500 K is for a very long session with a cloud model.
3. The step applies to this chat, from the next request on. Nothing already sent is sent again.
4. The counter shows the new budget at once, measured against what the last request carried. A smaller step can show it full straight away: the next request will condense the oldest messages, or, with a model on your own machine, leave them behind.

A chat you never set a budget for follows the default: [since 1.40.1] 200 K for a provider on the network, and a much smaller one, 10 K, for a model that runs on your own machine. You can set a number of your own for every chat in `ui-preferences.json`; see [Files and folders](../../reference/files-and-folders/).

A larger budget means a larger prompt, and a larger prompt costs more with a cloud provider: [See what a chat costs](../chat-cost/).

## If it doesn't work

- **The send button stays disabled.** No model is connected, or the connected one is missing its key: see [Connect a model](../../getting-started/connect-a-model/).
- **Pasting an image does nothing but show a note.** The model of this chat does not take images. Switch to one that does — [Switch the model](../model-and-reasoning/) — or switch on *Allow image attachments* for an OpenAI-compatible server whose model understands images.
- **An Ollama model does not react to the image.** Not every Ollama model understands images. `ollama show <model>` lists *vision* under *Capabilities* for the ones that do; switch to one of them — [Switch the model](../model-and-reasoning/).
- **A GIF is refused while Gemini is active.** Gemini takes PNG, JPEG and WebP, but no GIF. Save the image as PNG, or switch the model. If the GIF was attached before you switched to Gemini, Snotra says so when you send; remove the image and send again.
- ***Not sent*** next to the send button. Something went wrong inside Snotra before the message left. Your text and images are back in the input field; send them again. If it keeps happening, press `Cmd+Shift+D` / `Ctrl+Shift+D` right afterwards and attach the result to a report: [Find logs and report a problem](../../troubleshooting/logs-and-reports/).
- ***No OpenAI key stored (voice input needs one).*** Dictation needs an OpenAI key, even when the chat runs on another provider. Without one the microphone does not even switch on.
- **Dictation shows no text while you speak, or none at all.** See [When dictation doesn't work](../../troubleshooting/voice-input/).
