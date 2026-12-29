'use strict';

/**
 * Contract for the HTML view in the file preview (#479): an `.html` file of
 * the open folder shown as a live page, scripts included, isolated from the
 * app.
 *
 * The page does not run in the app's renderer. The renderer's CSP
 * (`default-src 'none'`, no `frame-src`) admits no frame at all, and an
 * `about:srcdoc` frame would inherit `script-src 'self'` and run no script —
 * both stay as they are. The page runs in a `WebContentsView` of its own that
 * the main process lays over the preview column: its own process, its own
 * in-memory session, no preload, and a scheme of its own, `snotra-html:`,
 * that only that session knows. Main decides every byte the page gets; the
 * renderer only says where the view goes. See `html-preview-service.js`.
 */

const HTML_PREVIEW_SCHEME = 'snotra-html';

/** The session the pages live in. No `persist:` prefix: in memory only. */
const HTML_PREVIEW_PARTITION = 'snotra-html-preview';

const HTML_FILE_EXTENSIONS = Object.freeze(['html', 'htm']);

/**
 * The page itself, and any other HTML file it loads (#1447). Reports with
 * inline images or data pass 1 MB easily, and the page runs in a process of
 * its own. The *Source* switch reads through `fs:readFile` and keeps that
 * call's 1 MB: several MB of plain text would weigh on the app's renderer.
 */
const MAX_HTML_PREVIEW_BYTES = 5 * 1024 * 1024;

/** Any other file the page loads: the limit of a workspace image (#244). */
const MAX_HTML_ASSET_BYTES = 10 * 1024 * 1024;

/** How many refused requests a page lists; the count goes on beyond it. */
const MAX_HTML_PREVIEW_BLOCKED = 200;

/**
 * Why the page itself is not shown. The first four share their values with
 * the image and PDF contracts.
 */
const HTML_PREVIEW_ERRORS = Object.freeze({
  NO_WORKSPACE: 'no-workspace',
  OUTSIDE_WORKSPACE: 'outside-workspace',
  NOT_FOUND: 'not-found',
  TOO_LARGE: 'too-large',
  UNAVAILABLE: 'unavailable',
});

/**
 * Why a page did not get something it asked for. Every one is listed in the
 * notice above the page — a broken page with no word about it would be a
 * state without feedback.
 */
const HTML_PREVIEW_BLOCK_REASONS = Object.freeze({
  /** What would leave the machine and is not allowed (#1709): another server, `fetch`, WebSocket, a form post. */
  NETWORK: 'network',
  /** An allowed server that did not answer, or not with the file. Not blocked, but missing all the same. */
  UNREACHABLE: 'unreachable',
  /** A path that resolves outside the open folder, a symlink out of it included. */
  OUTSIDE_WORKSPACE: 'outside-workspace',
  /** A local file that is not there. */
  NOT_FOUND: 'not-found',
  /** A local file over the limit. */
  TOO_LARGE: 'too-large',
  /** A link followed or a window opened by script, without a click. */
  NAVIGATION: 'navigation',
  /** A download, which the preview never starts. */
  DOWNLOAD: 'download',
});

/**
 * The servers every page may load from without asking (#1709, the user's
 * decision of 2026-12-29): fonts and libraries generated pages are built on.
 * What may be loaded is narrower than "the server": see
 * `previewNetworkRequest`. A server belongs here only when nobody else can
 * read what a request to it says — no storage bucket, no server that runs its
 * visitors' code or shows them its log.
 */
const HTML_PREVIEW_CDNS = Object.freeze([
  Object.freeze({ name: 'Google Fonts', hosts: Object.freeze(['fonts.googleapis.com', 'fonts.gstatic.com']) }),
  Object.freeze({ name: 'cdnjs', hosts: Object.freeze(['cdnjs.cloudflare.com']) }),
  Object.freeze({ name: 'jsDelivr', hosts: Object.freeze(['cdn.jsdelivr.net']) }),
]);

const HTML_PREVIEW_CDN_HOSTS = Object.freeze(HTML_PREVIEW_CDNS.flatMap((cdn) => cdn.hosts));

/** More servers than this are not kept for a workspace. */
const MAX_HTML_PREVIEW_HOSTS = 50;

/** What a page may load from an allowed server: parts of a page, never data. */
const HTML_PREVIEW_NETWORK_TYPES = Object.freeze(['script', 'stylesheet', 'font', 'image']);

/**
 * A server the user can allow: a name with a dot, as `URL.hostname` writes
 * it. No address and no `localhost` — a page has no business at services of
 * this machine.
 *
 * @param {unknown} value
 * @returns {value is string}
 */
function isPreviewHost(value) {
  return typeof value === 'string' && value.length <= 253
    && /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/.test(value)
    && !value.endsWith('.localhost');
}

/**
 * @param {unknown} raw
 * @returns {string[]}
 */
function normalizePreviewHosts(raw) {
  if (!Array.isArray(raw)) return [];
  return [...new Set(raw.filter(isPreviewHost))]
    .filter((host) => !HTML_PREVIEW_CDN_HOSTS.includes(host))
    .slice(0, MAX_HTML_PREVIEW_HOSTS);
}

/**
 * The server of a request that may go out once that server is allowed: a
 * plain `GET` over https for a script, a stylesheet, a font or an image.
 * Null for everything else, whatever the server.
 *
 * @param {{ url?: unknown, method?: unknown, resourceType?: unknown }} request
 * @returns {string|null}
 */
function previewNetworkRequest({ url, method, resourceType }) {
  if (method !== 'GET' || !HTML_PREVIEW_NETWORK_TYPES.includes(String(resourceType))) return null;
  if (typeof url !== 'string' || !URL.canParse(url)) return null;
  const parsed = new URL(url);
  if (parsed.protocol !== 'https:' || parsed.port || parsed.username || parsed.password) return null;
  return isPreviewHost(parsed.hostname) ? parsed.hostname : null;
}

/**
 * Content types by extension. A page whose stylesheet arrives as
 * `application/octet-stream` is not styled, and a module script is not run,
 * so the common ones are spelled out; everything else is octet-stream and
 * `nosniff` keeps it that way.
 */
/** @type {Readonly<Record<string, string>>} */
const HTML_PREVIEW_MIME_TYPES = Object.freeze({
  html: 'text/html; charset=utf-8',
  htm: 'text/html; charset=utf-8',
  xhtml: 'application/xhtml+xml',
  css: 'text/css; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  mjs: 'text/javascript; charset=utf-8',
  cjs: 'text/javascript; charset=utf-8',
  json: 'application/json; charset=utf-8',
  map: 'application/json; charset=utf-8',
  txt: 'text/plain; charset=utf-8',
  md: 'text/plain; charset=utf-8',
  csv: 'text/csv; charset=utf-8',
  xml: 'application/xml',
  svg: 'image/svg+xml',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  ico: 'image/x-icon',
  bmp: 'image/bmp',
  woff: 'font/woff',
  woff2: 'font/woff2',
  ttf: 'font/ttf',
  otf: 'font/otf',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  mp4: 'video/mp4',
  webm: 'video/webm',
  wasm: 'application/wasm',
  pdf: 'application/pdf',
});

/** @param {unknown} name */
function extensionOf(name) {
  const base = String(name ?? '').split(/[\\/]/).pop() ?? '';
  const dot = base.lastIndexOf('.');
  return dot > 0 ? base.slice(dot + 1).toLowerCase() : '';
}

/**
 * Is this a file the HTML view takes? By name, as the registry decides.
 *
 * @param {unknown} name
 */
function isHtmlFileName(name) {
  return HTML_FILE_EXTENSIONS.includes(extensionOf(name));
}

/** @param {unknown} name */
function htmlPreviewMimeType(name) {
  return HTML_PREVIEW_MIME_TYPES[extensionOf(name)] ?? 'application/octet-stream';
}

/**
 * A link in a chat answer that points at an HTML file (#479): relative,
 * absolute, a Windows drive path or a `file:` URL. Answers
 * `{ path, fragment }` — the path as written, percent-decoding undone, query
 * and fragment split off while still encoded — or null for anything else. The
 * path is not resolved here: the renderer puts a relative one under the open
 * folder, and the tree refuses what lies outside it.
 *
 * @param {unknown} href
 * @returns {{ path: string, fragment: string }|null}
 */
function htmlLinkTargetOf(href) {
  let raw = typeof href === 'string' ? href.trim() : '';
  if (!raw || raw.startsWith('//')) return null;
  let fromFileUrl = false;
  if (/^file:/i.test(raw)) {
    raw = raw.replace(/^file:(\/\/[^/]*)?/i, '');
    fromFileUrl = true;
    // `file:///C:/x.html` carries a drive after the slash.
    if (/^\/[A-Za-z]:[\\/]/.test(raw)) raw = raw.slice(1);
  } else if (/^[a-z][a-z0-9+.-]+:/i.test(raw)) {
    return null;
  }
  const hashAt = raw.indexOf('#');
  const fragmentRaw = hashAt >= 0 ? raw.slice(hashAt + 1) : '';
  let pathPart = hashAt >= 0 ? raw.slice(0, hashAt) : raw;
  const queryAt = pathPart.indexOf('?');
  if (queryAt >= 0) pathPart = pathPart.slice(0, queryAt);
  let decodedPath;
  let fragment;
  try {
    decodedPath = decodeURIComponent(pathPart);
    fragment = decodeURIComponent(fragmentRaw);
  } catch {
    return null;
  }
  if (!decodedPath || decodedPath.includes('\0')) return null;
  if (fromFileUrl && !decodedPath.startsWith('/') && !/^[A-Za-z]:[\\/]/.test(decodedPath)) return null;
  if (!isHtmlFileName(decodedPath)) return null;
  return { path: decodedPath, fragment };
}

/**
 * A page asks for a new chat (#1542): `snotra://chat/new?q=<prompt>&folder=<folder>`.
 * The prompt lands in the input and waits for Enter; it is never sent on its
 * own. `folder` is optional — without it the page's own folder.
 */
const CHAT_LINK_PREFIX = 'snotra://chat/new';

/** The Morgenblick needs about 14,000 characters; a little headroom on top. */
const MAX_CHAT_LINK_PROMPT_CHARS = 16000;

/** Added to the pages' user agent, so a page can tell it runs in Snotra. */
const HTML_PREVIEW_USER_AGENT_TOKEN = 'Snotra';

/**
 * `{ prompt, folder }` for a chat link — `folder` as written, '' for none —
 * `{ error: 'too-large' }` for a prompt over the limit, null for anything else.
 *
 * @param {unknown} rawUrl
 * @returns {{ prompt: string, folder: string }|{ error: 'too-large' }|null}
 */
function parseChatLink(rawUrl) {
  const text = typeof rawUrl === 'string' ? rawUrl.trim() : '';
  if (!/^snotra:\/\/chat\/new\/?(?:[?#]|$)/i.test(text)) return null;
  if (!URL.canParse(text)) return null;
  const url = new URL(text);
  const prompt = url.searchParams.get('q') ?? '';
  const folder = url.searchParams.get('folder') ?? '';
  if (prompt.includes('\0') || folder.includes('\0')) return null;
  if (prompt.length > MAX_CHAT_LINK_PROMPT_CHARS) return { error: 'too-large' };
  return { prompt, folder };
}

module.exports = {
  CHAT_LINK_PREFIX,
  MAX_CHAT_LINK_PROMPT_CHARS,
  HTML_PREVIEW_USER_AGENT_TOKEN,
  parseChatLink,
  HTML_PREVIEW_SCHEME,
  HTML_PREVIEW_PARTITION,
  HTML_FILE_EXTENSIONS,
  MAX_HTML_PREVIEW_BYTES,
  MAX_HTML_ASSET_BYTES,
  MAX_HTML_PREVIEW_BLOCKED,
  HTML_PREVIEW_ERRORS,
  HTML_PREVIEW_BLOCK_REASONS,
  HTML_PREVIEW_CDNS,
  HTML_PREVIEW_CDN_HOSTS,
  MAX_HTML_PREVIEW_HOSTS,
  isPreviewHost,
  normalizePreviewHosts,
  previewNetworkRequest,
  HTML_PREVIEW_MIME_TYPES,
  isHtmlFileName,
  htmlPreviewMimeType,
  htmlLinkTargetOf,
};
