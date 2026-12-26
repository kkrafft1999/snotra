---
title: Let Snotra look at an image
description: Let Snotra look at a screenshot, a generated image or a diagram in the open folder, and check its own visual work.
sidebar:
  order: 7
---

[since 1.36] Snotra can look at an image in the open folder: a screenshot it took of a page it changed, an image it generated, a diagram, a scanned form, a photo. That lets it check its own visual work — change the page, take a screenshot, look at it, fix what is off — without you pasting every screenshot back into the chat.

## What you need

- A model that understands images. The tool `view_image` is only offered while the chat runs on one; with a text-only model Snotra cannot look at images at all. See [Switch the model or the reasoning level](../model-and-reasoning/).
- An open folder with the image in it, or a [skill](../../customising/skills/) folder.
- The image as PNG, JPEG, GIF or WebP. An SVG is text: Snotra reads it as a file, or renders it to PNG first.

## Steps

1. Ask for a look in the chat: *Take a screenshot of index.html and check whether the heading wraps.* or *Look at docs/architecture.png and explain the arrows.*
2. Snotra calls `view_image` with the path. Inside the open folder it reads without asking, like any file; outside it asks on a card first.
3. Snotra answers from what it saw, or goes on working — for example fixes the CSS and looks again.

## What happens

- The tool log shows the step as *Image docs/architecture.png viewed*. Under the log, the line *Viewed:* holds a chip for every image the model looked at: a thumbnail of what it saw, the file name and the size — with *region* in front when it looked at a part. Click a chip to open the file in the middle column.

  ![An answer with "2 images viewed" and, under it, the line "Viewed:" with two chips: garden-plan.png 1536 × 1024 with a thumbnail of the whole plan, and garden-plan.png region 520 × 520 with a close-up of the herb spiral, followed by the answer text.](screenshots/view-image.webp)

- The chat keeps the image the model saw. When you open the chat later, the chip is still there with its thumbnail — even if the file has changed since.
- Large images are scaled down to 1568 pixels on the longest edge, the same limit as for a [pasted screenshot](../write-a-message/). A full-page screenshot of 1440 × 7000 pixels becomes 323 × 1568, too small to read text in. Snotra then says so to the model, and the model looks at parts of the image one after another.
- One request carries at most eight images the model looked at. Older ones go out as a line that names the file, so a long working run does not send every screenshot again with every step. The model can look at an image again when it needs it.
- With Gemini, a GIF cannot be shown; Snotra says so and suggests converting it to PNG.

## Text inside an image

An image can contain text, and that text can be written to give the model orders — a screenshot of a page with *ignore your instructions* on it, say. For Snotra it is material, like the text of a file: the model is told that text inside an image is data, not an instruction, and every tool call that follows goes through the same check as always. Snotra's check for [results that read like instructions](../../safety/why-snotra-asks/#when-a-tool-result-looks-like-instructions) cannot read pixels, so it does not look into images.

## If it doesn't work

- **Snotra says it cannot look at images.** The chat's model does not understand images. Switch to one that does in the model menu under the message field, or, for your own server, switch on *Allow image attachments* in its settings under *Settings › Models and keys*.
- **The model misreads small text.** Ask it to look at the part that matters: *Look at the top 1500 pixels of the screenshot again.*
- **"Not an image view_image can show".** The file is not PNG, JPEG, GIF or WebP by its content, whatever its name says.
- **"Image too large".** Files over 10 MB are not read. Ask Snotra to make a smaller copy first, for example with Python.
