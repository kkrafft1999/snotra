/**
 * The images the model looked at with view_image, under the tool log (#1478).
 *
 * A row of chips in the manner of the changed files (#348), chosen on
 * 2026-12-12 from three variants: a big card would crowd a run that checks
 * several screenshots, and a thumbnail inside the folded log would hide what
 * the answer rests on. Each chip shows what was sent — the stored copy from
 * the chat's attachment store, cropped and scaled as the model saw it — and
 * opens the file itself in the preview column.
 *
 * The chips come from the tool trace, which keeps only references, so they
 * stand again when the chat is opened later. Without a stored copy (the store
 * refused it, the folder is gone) the chip keeps its place with an icon.
 */

import { t } from '../i18n.js';
import contracts from '../generated/contracts.js';

const { normalizeViewedImages, viewedImageLabel, toDataUrl } = contracts;

/** Loaded thumbnails by chat and file: a redraw does not ask main again. */
const thumbnails = new Map();

function baseNameOf(relativePath) {
  const parts = String(relativePath || '').split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] || String(relativePath || '');
}

/**
 * Every image the message's tool calls looked at, in order. The same file
 * looked at twice stays twice: a screenshot before and after a fix is the
 * point of looking again.
 *
 * @param {unknown} toolTrace
 */
export function viewedImagesOf(toolTrace) {
  const out = [];
  for (const entry of Array.isArray(toolTrace) ? toolTrace : []) {
    if (entry && typeof entry === 'object') out.push(...normalizeViewedImages(entry.images));
  }
  return out;
}

/** "1440 × 900", or "region 1440 × 900" for a crop. */
function detailsOf(image) {
  const size = image.width && image.height ? `${image.width} × ${image.height}` : '';
  return [image.region ? t('toolLog.viewed.region') : '', size].filter(Boolean).join(' ');
}

function keyOf(chatId, images) {
  return `${chatId || ''}::${images.map((image) => `${image.file || ''}@${viewedImageLabel(image)}`).join('|')}`;
}

function placeholderIcon() {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  const frame = document.createElementNS(ns, 'rect');
  frame.setAttribute('x', '2');
  frame.setAttribute('y', '3');
  frame.setAttribute('width', '12');
  frame.setAttribute('height', '10');
  frame.setAttribute('rx', '1.5');
  const hill = document.createElementNS(ns, 'path');
  hill.setAttribute('d', 'M3.5 11.5l3-3 2 2 1.5-1.5 2.5 2.5');
  const sun = document.createElementNS(ns, 'circle');
  sun.setAttribute('cx', '10.5');
  sun.setAttribute('cy', '6.5');
  sun.setAttribute('r', '1');
  svg.append(frame, hill, sun);
  return svg;
}

function buildChip(image, onOpen) {
  const chip = document.createElement('button');
  chip.type = 'button';
  chip.className = 'chat-viewed-image';
  const details = detailsOf(image);
  chip.title = viewedImageLabel(image);
  chip.setAttribute('aria-label', t('toolLog.viewed.open', { path: image.path, details: details || image.mediaType }));
  chip.addEventListener('click', () => onOpen?.(image.path));

  const thumb = document.createElement('span');
  thumb.className = 'chat-viewed-thumb chat-viewed-thumb--none';
  thumb.append(placeholderIcon());
  const name = document.createElement('span');
  name.className = 'chat-viewed-name';
  name.textContent = baseNameOf(image.path);
  chip.append(thumb, name);
  if (details) {
    const meta = document.createElement('span');
    meta.className = 'chat-viewed-meta';
    meta.textContent = details;
    chip.append(meta);
  }
  return chip;
}

function showThumbnail(chip, dataUrl) {
  const thumb = chip.querySelector('.chat-viewed-thumb');
  if (!thumb || !dataUrl) return;
  const img = document.createElement('img');
  img.className = 'chat-viewed-thumb';
  img.alt = '';
  img.src = dataUrl;
  thumb.replaceWith(img);
}

async function loadThumbnail(api, chatId, image) {
  const cacheKey = `${chatId}/${image.file}`;
  if (thumbnails.has(cacheKey)) return thumbnails.get(cacheKey);
  let result = null;
  try {
    result = typeof api?.readChatAttachment === 'function' ? await api.readChatAttachment(chatId, image.file) : null;
  } catch {
    // A copy that cannot be read is a copy that is gone: the chip keeps its icon.
    result = null;
  }
  if (!result?.ok || !result.dataBase64) return null;
  const dataUrl = toDataUrl({ mediaType: result.mediaType || image.mediaType, dataBase64: result.dataBase64 });
  if (dataUrl) thumbnails.set(cacheKey, dataUrl);
  return dataUrl || null;
}

/**
 * What the chips stand under: the line of changed files, else the box of a
 * flagged result (#1011), else the sandbox box (#792), else the tool log.
 */
function viewedAnchor(messageEl, log) {
  return messageEl.querySelector(':scope > .chat-changes')
    || messageEl.querySelector(':scope > .chat-injection-flag')
    || messageEl.querySelector(':scope > .chat-sandbox-blocked')
    || log;
}

/**
 * Puts the chips under the line of changed files of `messageEl`, or takes
 * them away. The same set is left standing, so a redraw during a run does
 * not reload the thumbnails.
 *
 * @param {Element|null} messageEl
 * @param {ReturnType<typeof viewedImagesOf>} images
 * @param {{ api?: object, chatId?: string|null, onOpen?: (relativePath: string) => void }} [options]
 * @returns {Promise<void>}
 */
export function syncViewedImages(messageEl, images, { api, chatId, onOpen } = {}) {
  if (!messageEl) return Promise.resolve();
  const old = messageEl.querySelector(':scope > .chat-viewed');
  const log = messageEl.querySelector(':scope > .chat-tool-log');
  const list = Array.isArray(images) ? images : [];
  if (!log || list.length === 0) {
    old?.remove();
    return Promise.resolve();
  }
  const key = keyOf(chatId, list);
  if (old && old.dataset.key === key) {
    const anchor = viewedAnchor(messageEl, log);
    if (anchor.nextElementSibling !== old) anchor.after(old);
    return Promise.resolve();
  }

  const strip = document.createElement('div');
  strip.className = 'chat-viewed';
  strip.dataset.key = key;
  strip.setAttribute('role', 'group');
  strip.setAttribute('aria-label', t('toolLog.viewed.label'));
  const lead = document.createElement('span');
  lead.className = 'chat-viewed-lead';
  lead.textContent = t('toolLog.viewed.lead');
  strip.append(lead);
  const chips = list.map((image) => buildChip(image, onOpen));
  const chipList = document.createElement('div');
  chipList.className = 'chat-viewed-list';
  chipList.append(...chips);
  strip.append(chipList);
  if (old) old.replaceWith(strip);
  else viewedAnchor(messageEl, log).after(strip);

  if (!chatId) return Promise.resolve();
  return Promise.all(list.map(async (image, index) => {
    if (!image.file) return;
    const dataUrl = await loadThumbnail(api, chatId, image);
    if (dataUrl && strip.isConnected) showThumbnail(chips[index], dataUrl);
  })).then(() => {});
}
