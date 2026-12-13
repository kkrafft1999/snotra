/**
 * Bild-Anhaenge einer Chat-Nachricht (Issue #84).
 *
 * Der Nachrichten-Content bleibt im gesamten Chat-Kern ein String; ein Bild
 * haengt als eigenes Feld `attachments` an der Nachricht. Damit bleiben
 * Verlaufs-Fensterung, Tool-Trace und Titel-Ableitung unveraendert — nur die
 * Provider-Adapter muessen Bilder kennen.
 *
 * Die Normalisierung liegt hier, weil beide Seiten sie brauchen: der Renderer
 * beim Aufnehmen aus der Zwischenablage und der Main-Prozess beim Entgegen-
 * nehmen des IPC-Payloads. Was ueber IPC kommt, ist ungeprueft — der Main
 * verlaesst sich nicht darauf, dass der Renderer schon aufgeraeumt hat.
 *
 * Ein Anhang hat zwei Formen (Issue #94): unterwegs traegt er die Bilddaten
 * selbst (`dataBase64`), im gespeicherten Verlauf nur den Namen der Datei, die
 * daneben liegt (`file`). Base64 in der Session-JSON blaeht sie sonst auf —
 * vier Screenshots pro Nachricht schlagen mit Megabytes zu Buche.
 */
'use strict';

const { LIMITS } = require('../limits');
const { isRecord } = require('../runtime/is-record');

/**
 * @typedef {'image/png'|'image/jpeg'|'image/gif'|'image/webp'} ImageMediaType
 */

/**
 * An image as it travels: the data itself, base64 (#84).
 *
 * @typedef {Object} ImageAttachment
 * @property {'image'} kind
 * @property {string} mediaType
 * @property {string} dataBase64
 * @property {number} bytes  size of the decoded data
 * @property {string} [name]
 */

/**
 * An image as the stored history keeps it: the file next to the session
 * instead of the data (#94).
 *
 * @typedef {Object} StoredImageAttachment
 * @property {'image'} kind
 * @property {string} mediaType
 * @property {string} file  name of the file in the attachment store
 * @property {number} [bytes]
 * @property {string} [name]
 */

/** Formate, die alle unterstuetzten Anbieter gemeinsam annehmen. */
const IMAGE_ATTACHMENT_MEDIA_TYPES = /** @type {readonly ImageMediaType[]} */ (Object.freeze([
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
]));

const ATTACHMENT_KINDS = Object.freeze({ IMAGE: 'image' });

/**
 * Dateiendung je Medientyp. Der gespeicherte Verlauf legt ein Bild als Datei
 * ab und traegt in der Nachricht nur die Referenz (Issue #94) — die Endung
 * muss deshalb eindeutig aus dem Medientyp folgen und umgekehrt.
 */
const IMAGE_ATTACHMENT_EXTENSIONS = /** @type {Readonly<Record<string, string>>} */ (Object.freeze({
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
}));

const IMAGE_ATTACHMENT_MEDIA_TYPE_BY_EXTENSION = /** @type {Readonly<Record<string, string>>} */ (Object.freeze({
  png: 'image/png',
  jpg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
}));

/**
 * Erlaubter Dateiname einer abgelegten Anhangsdatei: Inhalts-Hash plus Endung.
 * Bewusst eng — der Name kommt aus der Verlaufsdatei bzw. ueber IPC und wird zu
 * einem Pfad zusammengesetzt; weder Trenner noch Punkte duerfen darin vorkommen.
 */
const ATTACHMENT_FILE_RE = /^[0-9a-f]{32,64}\.(?:png|jpg|gif|webp)$/;

// Aus LIMITS durchgereicht, damit der Renderer die Grenzwerte ueber das
// Contract-Bundle bekommt und sie nicht ein zweites Mal beziffert.
const MAX_IMAGE_ATTACHMENT_BYTES = LIMITS.MAX_IMAGE_ATTACHMENT_BYTES;
const MAX_IMAGES_PER_MESSAGE = LIMITS.MAX_IMAGES_PER_MESSAGE;
const MAX_IMAGE_EDGE_PX = LIMITS.MAX_IMAGE_EDGE_PX;
const MAX_TOOL_IMAGES_PER_REQUEST = LIMITS.MAX_TOOL_IMAGES_PER_REQUEST;

/**
 * Grobe Kosten eines Bildes fuer die Verlaufs-Fensterung. Die Fensterung
 * rechnet in Zeichen (1 Token ≈ 4 Zeichen); ein Bild mit 1568 px laengster
 * Kante kostet je nach Anbieter rund 1600 Tokens. Ohne diesen Posten faende
 * die Fensterung Bilder gratis und schoebe den Verlauf ueber das Budget.
 */
const IMAGE_ATTACHMENT_CHAR_COST = 1600 * 4;

const BASE64_RE = /^[A-Za-z0-9+/]+={0,2}$/;

/** @param {unknown} value */
function isImageMediaType(value) {
  return typeof value === 'string' && IMAGE_ATTACHMENT_MEDIA_TYPES.some((type) => type === value.toLowerCase());
}

/**
 * Groesse der dekodierten Daten, ohne dafuer wirklich zu dekodieren.
 *
 * @param {unknown} data
 */
function base64ByteLength(data) {
  if (typeof data !== 'string' || data.length === 0) return 0;
  const padding = data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0;
  return Math.floor((data.length * 3) / 4) - padding;
}

/**
 * Prueft einen einzelnen Anhang und liefert die kanonische Form
 * `{ kind, mediaType, dataBase64, name }` — oder `null`, wenn etwas nicht
 * stimmt. Ein `data:`-Praefix wird abgetrennt, damit der Renderer eine
 * Data-URL uebergeben darf.
 *
 * @param {unknown} raw
 * @returns {ImageAttachment|null}
 */
function normalizeImageAttachment(raw) {
  if (!isRecord(raw)) return null;
  if (raw.kind !== undefined && raw.kind !== ATTACHMENT_KINDS.IMAGE) return null;

  let mediaType = typeof raw.mediaType === 'string' ? raw.mediaType.trim().toLowerCase() : '';
  let data = typeof raw.dataBase64 === 'string' ? raw.dataBase64.trim() : '';

  const dataUrl = /^data:([^;,]+);base64,(.*)$/is.exec(data);
  if (dataUrl) {
    if (!mediaType) mediaType = dataUrl[1].trim().toLowerCase();
    data = dataUrl[2].trim();
  }
  // Zeilenumbrueche kommen in Base64 aus manchen Quellen vor und sind harmlos.
  data = data.replace(/\s+/g, '');

  if (!isImageMediaType(mediaType)) return null;
  if (!data || !BASE64_RE.test(data) || data.length % 4 !== 0) return null;

  const bytes = base64ByteLength(data);
  if (bytes <= 0 || bytes > LIMITS.MAX_IMAGE_ATTACHMENT_BYTES) return null;

  /** @type {ImageAttachment} */
  const out = { kind: ATTACHMENT_KINDS.IMAGE, mediaType, dataBase64: data, bytes };
  const name = typeof raw.name === 'string' ? raw.name.trim().slice(0, 120) : '';
  if (name) out.name = name;
  return out;
}

/**
 * Normalisiert eine Anhangsliste und kappt sie bei MAX_IMAGES_PER_MESSAGE.
 * Ungueltige Eintraege fallen weg; das Ergebnis ist immer ein Array.
 *
 * @param {unknown} list
 * @returns {ImageAttachment[]}
 */
function normalizeAttachments(list) {
  if (!Array.isArray(list) || list.length === 0) return [];
  /** @type {ImageAttachment[]} */
  const out = [];
  for (const raw of list) {
    if (out.length >= LIMITS.MAX_IMAGES_PER_MESSAGE) break;
    const normalized = normalizeImageAttachment(raw);
    if (normalized) out.push(normalized);
  }
  return out;
}

/**
 * Endung, unter der ein Bild dieses Medientyps abgelegt wird ('' = unbekannt).
 *
 * @param {unknown} mediaType
 */
function attachmentFileExtension(mediaType) {
  if (typeof mediaType !== 'string') return '';
  return IMAGE_ATTACHMENT_EXTENSIONS[mediaType.trim().toLowerCase()] || '';
}

/**
 * Medientyp zu einer Anhangsdatei — aus der Endung, nicht aus fremden Angaben.
 *
 * @param {unknown} file
 */
function attachmentMediaTypeForFile(file) {
  if (typeof file !== 'string') return '';
  const dot = file.lastIndexOf('.');
  if (dot < 0) return '';
  return IMAGE_ATTACHMENT_MEDIA_TYPE_BY_EXTENSION[file.slice(dot + 1).toLowerCase()] || '';
}

/**
 * Ist das ein Dateiname, den die Ablage selbst vergeben haben kann?
 *
 * @param {unknown} value
 * @returns {value is string}
 */
function isAttachmentFileName(value) {
  return typeof value === 'string' && ATTACHMENT_FILE_RE.test(value);
}

/**
 * Anhang in Ablage-Form: `{ kind, mediaType, file }` statt Base64 (Issue #94).
 * Liefert `null`, sobald etwas nicht stimmt — insbesondere, wenn Endung und
 * Medientyp auseinanderlaufen. Base64 wird hier nie uebernommen; genau das
 * haelt die Verlaufsdatei schlank.
 *
 * @param {unknown} raw
 * @returns {StoredImageAttachment|null}
 */
function normalizeStoredAttachment(raw) {
  if (!isRecord(raw)) return null;
  if (raw.kind !== undefined && raw.kind !== ATTACHMENT_KINDS.IMAGE) return null;

  const mediaType = typeof raw.mediaType === 'string' ? raw.mediaType.trim().toLowerCase() : '';
  const file = typeof raw.file === 'string' ? raw.file.trim() : '';
  if (!isImageMediaType(mediaType) || !isAttachmentFileName(file)) return null;
  if (attachmentMediaTypeForFile(file) !== mediaType) return null;

  /** @type {StoredImageAttachment} */
  const out = { kind: ATTACHMENT_KINDS.IMAGE, mediaType, file };
  const bytes = Math.round(Number(raw.bytes) || 0);
  if (bytes > 0) out.bytes = bytes;
  const name = typeof raw.name === 'string' ? raw.name.trim().slice(0, 120) : '';
  if (name) out.name = name;
  return out;
}

/**
 * Anhangsliste in Ablage-Form, bei MAX_IMAGES_PER_MESSAGE gekappt.
 *
 * @param {unknown} list
 * @returns {StoredImageAttachment[]}
 */
function normalizeStoredAttachments(list) {
  if (!Array.isArray(list) || list.length === 0) return [];
  /** @type {StoredImageAttachment[]} */
  const out = [];
  for (const raw of list) {
    if (out.length >= LIMITS.MAX_IMAGES_PER_MESSAGE) break;
    const normalized = normalizeStoredAttachment(raw);
    if (normalized) out.push(normalized);
  }
  return out;
}

/**
 * Zaehlt die Bild-Anhaenge einer Nachricht, gleich ob Base64 oder Referenz.
 *
 * @param {{ attachments?: unknown }|null|undefined} message
 */
function countImageAttachments(message) {
  const list = Array.isArray(message?.attachments) ? message.attachments : [];
  return list.filter((a) => a && (a.kind === undefined || a.kind === ATTACHMENT_KINDS.IMAGE)).length;
}

/**
 * Nur die Bilder einer Nachricht — bequemer Zugriff fuer die Provider.
 *
 * @param {{ attachments?: unknown }|null|undefined} message
 * @returns {ImageAttachment[]}
 */
function imageAttachmentsOf(message) {
  const list = Array.isArray(message?.attachments) ? message.attachments : [];
  return list.filter((a) => a?.kind === ATTACHMENT_KINDS.IMAGE && isImageMediaType(a.mediaType) && a.dataBase64);
}

/**
 * Geschaetzte Zeichenkosten der Anhaenge einer Nachricht (Fensterung).
 *
 * @param {{ attachments?: unknown }|null|undefined} message
 */
function attachmentsCharCost(message) {
  return imageAttachmentsOf(message).length * IMAGE_ATTACHMENT_CHAR_COST;
}

/** How the formats are named in messages that list them (#91). */
const IMAGE_ATTACHMENT_FORMAT_NAMES = /** @type {Readonly<Record<string, string>>} */ (Object.freeze({
  'image/png': 'PNG',
  'image/jpeg': 'JPEG',
  'image/gif': 'GIF',
  'image/webp': 'WebP',
}));

/**
 * The image formats a provider passes on (#91). A provider that takes fewer
 * than all of IMAGE_ATTACHMENT_MEDIA_TYPES names them in
 * `capabilities.imageMediaTypes` of its resolved capabilities
 * (provider-capabilities.js; Gemini takes no GIF); without the field it takes
 * them all. The order is always that of IMAGE_ATTACHMENT_MEDIA_TYPES.
 *
 * @param {{ imageMediaTypes?: readonly string[] }|null|undefined} capabilities
 * @returns {ImageMediaType[]}
 */
function providerImageMediaTypes(capabilities) {
  const own = capabilities?.imageMediaTypes;
  if (!Array.isArray(own)) return [...IMAGE_ATTACHMENT_MEDIA_TYPES];
  return IMAGE_ATTACHMENT_MEDIA_TYPES.filter((type) => own.includes(type));
}

/**
 * "PNG, JPEG, WebP" — the formats by name, for a message.
 *
 * @param {readonly string[]} mediaTypes
 */
function imageFormatNames(mediaTypes) {
  const list = Array.isArray(mediaTypes) ? mediaTypes : [];
  return list.map((type) => IMAGE_ATTACHMENT_FORMAT_NAMES[type] || String(type)).join(', ');
}

/**
 * An image a tool handed the model (#1478), as the tool line keeps it: the
 * file in the chat's attachment store (absent when it could not be stored),
 * the workspace path it came from, the size that was sent and the part of the
 * original that was shown. Everything else is dropped — a trace entry is
 * written by main but read back from a file on disk.
 *
 * @typedef {Object} ViewedImage
 * @property {'image'} kind
 * @property {string} mediaType
 * @property {string} path  the path the model asked for, as it wrote it
 * @property {string} [file]  name of the file in the attachment store
 * @property {number} [bytes]
 * @property {number} [width]  of what was sent
 * @property {number} [height]
 * @property {{ x: number, y: number, width: number, height: number }} [region]  of the original
 */

/** @param {unknown} value */
function positiveInt(value) {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 && n <= 1_000_000 ? n : 0;
}

/**
 * @param {unknown} raw
 * @returns {ViewedImage|null}
 */
function normalizeViewedImage(raw) {
  if (!isRecord(raw)) return null;
  if (raw.kind !== undefined && raw.kind !== ATTACHMENT_KINDS.IMAGE) return null;
  const mediaType = typeof raw.mediaType === 'string' ? raw.mediaType.trim().toLowerCase() : '';
  const imagePath = typeof raw.path === 'string' ? raw.path.trim().slice(0, 1024) : '';
  if (!isImageMediaType(mediaType) || !imagePath) return null;
  /** @type {ViewedImage} */
  const out = { kind: ATTACHMENT_KINDS.IMAGE, mediaType, path: imagePath };
  if (isAttachmentFileName(raw.file) && attachmentMediaTypeForFile(raw.file) === mediaType) out.file = raw.file;
  const bytes = positiveInt(raw.bytes);
  if (bytes) out.bytes = bytes;
  const width = positiveInt(raw.width);
  const height = positiveInt(raw.height);
  if (width && height) {
    out.width = width;
    out.height = height;
  }
  if (isRecord(raw.region)) {
    const region = raw.region;
    const x = Number(region.x);
    const y = Number(region.y);
    const w = positiveInt(region.width);
    const h = positiveInt(region.height);
    if (Number.isInteger(x) && x >= 0 && Number.isInteger(y) && y >= 0 && w && h) out.region = { x, y, width: w, height: h };
  }
  return out;
}

/**
 * The images of one tool call, at most as many as one request may carry.
 *
 * @param {unknown} list
 * @returns {ViewedImage[]}
 */
function normalizeViewedImages(list) {
  if (!Array.isArray(list)) return [];
  return list.map(normalizeViewedImage).filter((image) => image !== null).slice(0, LIMITS.MAX_TOOL_IMAGES_PER_REQUEST);
}

/**
 * "shots/page.png, region x=0 y=0 1440×2000" — how a viewed image is named to
 * the model, in the line next to it and in the placeholder that replaces it.
 *
 * @param {{ path?: unknown, region?: { x: number, y: number, width: number, height: number } }} image
 */
function viewedImageLabel(image) {
  const imagePath = typeof image?.path === 'string' ? image.path : '';
  const region = image?.region;
  if (!region) return imagePath;
  return `${imagePath}, region x=${region.x} y=${region.y} ${region.width}×${region.height}`;
}

/**
 * What stands in for a tool image that no longer goes out with the request
 * (#1478): older than the newest MAX_TOOL_IMAGES_PER_REQUEST, or pushed out by
 * the context budget. Model channel, so English (#276).
 *
 * @param {unknown} label  the attachment's `name`
 */
function toolImagePlaceholder(label) {
  const name = typeof label === 'string' && label.trim() ? label.trim() : 'an image';
  return `[image viewed: ${name} — no longer attached; call view_image again to look at it]`;
}

/**
 * Data-URL zur Anzeige im Renderer bzw. fuer die OpenAI-Responses-API.
 *
 * @param {{ mediaType?: string, dataBase64?: string }|null|undefined} attachment
 */
function toDataUrl(attachment) {
  if (!attachment?.mediaType || !attachment?.dataBase64) return '';
  return `data:${attachment.mediaType};base64,${attachment.dataBase64}`;
}

module.exports = {
  ATTACHMENT_KINDS,
  MAX_IMAGE_ATTACHMENT_BYTES,
  MAX_IMAGES_PER_MESSAGE,
  MAX_IMAGE_EDGE_PX,
  MAX_TOOL_IMAGES_PER_REQUEST,
  IMAGE_ATTACHMENT_MEDIA_TYPES,
  IMAGE_ATTACHMENT_CHAR_COST,
  ATTACHMENT_FILE_RE,
  isImageMediaType,
  attachmentFileExtension,
  attachmentMediaTypeForFile,
  isAttachmentFileName,
  normalizeStoredAttachment,
  normalizeStoredAttachments,
  countImageAttachments,
  base64ByteLength,
  normalizeImageAttachment,
  normalizeAttachments,
  imageAttachmentsOf,
  attachmentsCharCost,
  IMAGE_ATTACHMENT_FORMAT_NAMES,
  providerImageMediaTypes,
  imageFormatNames,
  normalizeViewedImage,
  normalizeViewedImages,
  viewedImageLabel,
  toolImagePlaceholder,
  toDataUrl,
};
