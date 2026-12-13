const { SKILL_PATH_PREFIX, parseSkillPath } = require('../../shared/runtime/skill-path');
const { formatSkillPath } = require('../../shared/runtime/skill-path');
const { parseSkillDocument } = require('../../shared/runtime/skill-frontmatter');
const { MAX_SKILL_BODY_CHARS, SKILL_DATA_DIR, SKILL_FOLDER_READ_ONLY, WORKSPACE_SKILLS_DIR, isValidSkillName } = require('../../shared/contracts/skills');

/** The answer to a file-tool write into a global knowledge file (#1319). */
const GLOBAL_KNOWLEDGE_READ_ONLY =
  'The global AGENTS.md, rules files and skills under ~/.agents are not written with the file tools. '
  + 'Write the ones under ~/.snotra by their path there, or use the tool "remember"; the user approves every write on a card.';

/** A knowledge file under ~/.snotra the call has no approved card for yet (#1495). */
const GLOBAL_KNOWLEDGE_NEEDS_CARD =
  'This is a knowledge file Snotra reads in every folder: the user approves every write on a card.';

/** Dateiname der Skill-Anleitung — gespiegelt aus `skills-service.js`. */
const SKILL_FILE = 'SKILL.md';
const {
  SEARCH_MAX_PATTERN_CHARS,
  SEARCH_MAX_MATCH_LINE_CHARS,
  collectLineMatches,
  validateRegexPattern,
} = require('./search-line-matcher');
const { formatBytes } = require('../../shared/runtime/format-bytes');
const { isAlwaysHiddenEntryName, isListedEntryName } = require('../../shared/runtime/hidden-entries');
const { createTranslator } = require('../../shared/i18n');
const { constants: fsConstants } = require('fs');
const { createHash, randomBytes } = require('crypto');
const { readRegularFile, NOT_A_REGULAR_FILE_ERROR } = require('./read-regular-file');
const { renameWithRetry } = require('./rename-with-retry');
const { OUTSIDE_WORKSPACE } = require('./outside-access');
const { GLOBAL_KNOWLEDGE_CARD } = require('../../application/tools/outside-roots');
const { snotraKnowledgePaths, globalKnowledgeKind } = require('../../shared/contracts/knowledge-files');
const { LIST_DIRECTORY_MAX_ENTRIES } = require('../../shared/contracts/list-directory');
const {
  ITEM_FAILURE_REASONS,
  validateItemName,
  namesFoldEqual,
} = require('../../shared/contracts/item-name');
const { isPathInside } = require('../../shared/runtime/path-inside');
const {
  MAX_WORKSPACE_IMAGE_BYTES,
  WORKSPACE_IMAGE_ERRORS,
  WORKSPACE_IMAGE_SNIFF_BYTES,
  sniffImageMime,
  createWorkspaceImageResult,
  createWorkspaceImageError,
} = require('../../shared/contracts/workspace-image');
const {
  MAX_WORKSPACE_PDF_BYTES,
  WORKSPACE_PDF_ERRORS,
  WORKSPACE_PDF_WRITE_ERRORS,
  WORKSPACE_PDF_SNIFF_BYTES,
  isPdfHeader,
  createWorkspacePdfResult,
  createWorkspacePdfError,
  createWorkspacePdfWriteError,
} = require('../../shared/contracts/workspace-pdf');
const {
  REGEX_SEARCH_DEFAULT_TIME_BUDGET_MS,
  RegexSearchTimeoutError,
  createRegexSearchWorker,
} = require('./regex-search-worker');
const { compileGitignore, compileGlob } = require('./glob-match');

/**
 * The error texts of one kind of root, so that the user sees what a path fails on.
 * @typedef {{ outside: string, missing: string, required: string }} PathLabels
 */

/** @typedef {{ name: string, dir: string }} SkillRoot */

/**
 * A folder (or one file) outside the open folder that the user opened on a card.
 * @typedef {{ root: string, only: string | null, access: 'read' | 'write' }} OutsideRoot
 */

/**
 * What resolving a tool path reads from the options of a tool call.
 * `knowledgePaths`: knowledge files under `~/.snotra` a card approved for
 * this one call (#1495), as absolute paths.
 * @typedef {{ access?: 'read' | 'write', skillRoots?: SkillRoot[], outsideRoots?: OutsideRoot[], knowledgePaths?: string[] }} PathOptions
 */

/**
 * A call's arguments as the model sent them: parsed JSON, checked where used.
 * @typedef {import('../../application/ports/tool-port').ToolArguments} ToolArgs
 */

/**
 * What a write tool produced: the result fields, or an error with an optional code.
 * @typedef {{ error: string, code?: string }
 *   | { relative_path: string, created: boolean, overwritten: boolean, bytes_written: number,
 *       recovery_copy_in_trash?: string, error?: undefined }} WriteResult
 */

/**
 * A file of a patch after phase 1 of `apply_patch`: where it goes, what it was
 * and what it becomes.
 * @typedef {{ relativePath: string, absPath: string, root: string, identity: string | undefined,
 *   original: Buffer, updated: string, byteLength: number, hunks: number, offsets: Array<number | null> }} PlannedPatchFile
 */

/**
 * The sensitive-path check the adapter hands the broad tools (#66).
 * @typedef {NonNullable<ToolOptions['sensitivity']>} Sensitivity
 */

/**
 * What `readWorkspaceEntries` needs to walk a folder with the shared rules of
 * the listing tools. `omitted.count` is raised for every sensitive entry left out.
 * @typedef {object} WalkOptions
 * @property {string} root
 * @property {boolean} includeHidden
 * @property {((relPath: string, isDirectory: boolean) => boolean) | null} [isIgnored]
 * @property {Sensitivity} [sensitivity]
 * @property {string} [prefix]
 * @property {{ count: number }} [omitted]
 */

/** @typedef {{ name: string, absPath: string, relPath: string, isDirectory: boolean }} WorkspaceEntry */

/** A folder or file of the tree a tool draws. @typedef {{ name: string, isDirectory: boolean, absPath: string, children: TreeNode[], hidden: number }} TreeNode */

/**
 * One row of the file tree's listing (#76). A symlink also carries what it
 * points at (#945).
 * @typedef {{ name: string, path: string, isDirectory: boolean, size: number, modified: number,
 *   isSymlink?: boolean, linkTarget?: string, linkKind?: string, linkOutside?: boolean }} DirectoryRow
 */

/**
 * What an import is asked to do, and how it checks a source (#646).
 * @typedef {object} ImportOptions
 * @property {number} [maxEntries]
 * @property {number} [maxTotalBytes]
 * @property {((name: string) => boolean) | null} [isSensitiveName]  by entry name
 * @property {((absPath: string) => { sensitive?: boolean, pattern?: string } | null | undefined) | null} [classifySourcePath]
 *   by written and by real path
 * @property {string} [platform]  decides whether target names compare case-insensitively
 */

/** @typedef {{ source: string, targetPath: string, kind: 'directory' | 'file' }} ImportTarget */

/**
 * What an import would touch: counted, and the targets named. Or why it is refused.
 * @typedef {{ error: string, ok?: undefined }
 *   | { ok: true, error?: undefined, destDir: string, dirs: number, files: number, bytes: number,
 *       skippedSymlinks: number, skippedSensitive: number, skippedOther: number, targets: ImportTarget[] }} ImportInspection
 */

/**
 * What an import did: what it copied, or why it did not. A failed copy names
 * what could not be taken back.
 * @typedef {{ error: string, copied?: string[], ok?: undefined }
 *   | { ok: true, error?: undefined, copied: string[], dirs: number, files: number, bytes: number,
 *       skippedSymlinks: number, skippedSensitive: number, skippedOther: number }} ImportResult
 */

/**
 * The options of a tool call: the call's context and what the adapter adds.
 * @typedef {import('../../application/ports/tool-port').ToolHandlerContext} ToolOptions
 */

/**
 * A path checked against a root: the absolute path, or the reason it is refused.
 * @typedef {{ absPath: string, error?: undefined, code?: undefined }
 *   | { error: string, code?: string, absPath?: undefined }} CheckedPath
 */

/**
 * A tool path resolved against its root (#61, #792): `root` is the root actually
 * used, `prefix` the prefix for relative paths made from it. A refusal carries
 * the `code` that lets a caller tell "no right to look" and "a dangling link"
 * from a path that lies outside (#641).
 * @typedef {{
 *   error: string,
 *   code?: string,
 *   absPath?: string,
 *   knowledge?: string,
 *   root?: undefined,
 *   prefix?: undefined,
 *   skillName?: undefined,
 *   outside?: undefined,
 * } | {
 *   error?: undefined,
 *   absPath: string,
 *   root: string,
 *   prefix: string,
 *   skillName: string | null,
 *   outside?: true,
 * }} ResolvedToolPath
 */

/**
 * One hunk of a patch: the lines it expects (`oldLines`), the lines that stand
 * after it (`newLines`) and the marker of every body line (`ops`).
 * `oldStart` is null when the header names no line; such a hunk is placed by
 * its lines alone.
 * @typedef {object} Hunk
 * @property {string} header
 * @property {number | null} oldStart
 * @property {number} oldCount
 * @property {string[]} oldLines
 * @property {string[]} newLines
 * @property {string[]} ops
 * @property {boolean} noNewlineOld
 * @property {boolean} noNewlineNew
 * @property {string | null} [anchor]
 */

/** @typedef {{ relativePath: string, hunks: Hunk[] }} PatchFile */

/**
 * What `splitTextForPatch` hands the patch code: the lines without endings,
 * and each line's own ending.
 * @typedef {{ lines: string[], endings: string[] }} SplitText
 */

/**
 * An edit as the model sends it; `applyEditsToText` checks every field.
 * @typedef {{ old_string?: unknown, new_string?: unknown, replace_all?: unknown } | null | undefined} EditSpec
 */

/**
 * One line of an outline: a heading or a signature, with the nesting level.
 * @typedef {{ line: number, level?: number, kind: string, name?: string, text: string }} OutlineEntry
 */

const READ_LINES_DEFAULT_COUNT = 200;
const READ_LINES_MAX_COUNT = 1000;
const READ_SLICE_DEFAULT_MAX_CHARS = 32000;
const READ_BYTES_DEFAULT_LENGTH = 16000;

const SEARCH_DEFAULT_CONTEXT_LINES = 2;
const SEARCH_MAX_CONTEXT_LINES = 10;
const SEARCH_DEFAULT_MAX_RESULTS = 50;
const SEARCH_MAX_RESULTS = 200;
const SEARCH_MAX_LINE_CHARS = 400;
const SEARCH_BINARY_PROBE_BYTES = 8192;
const SEARCH_DEFAULT_MAX_SCANNED_FILES = 5000;
// Each hit carries its own context lines; without a budget one call on a
// minified bundle returned 1.7 million characters (#644). The other read
// tools stop at 200,000 — this stays well below that.
const SEARCH_MAX_OUTPUT_CHARS = 64000;
// The root's .gitignore is read like any workspace file (#643): a regular
// file inside the root, and no larger than this — otherwise it counts as absent.
const GITIGNORE_MAX_BYTES = 256 * 1024;
// Outline patterns see at most this much of a line (#643); an entry's text is
// cut at OUTLINE_MAX_TEXT_CHARS anyway.
const OUTLINE_MAX_LINE_CHARS = 500;

const FIND_DEFAULT_MAX_RESULTS = 100;
const FIND_MAX_RESULTS = 500;
// @-Vervollständigung im Chat: Obergrenze der flachen Pfadliste pro Workspace.
const MENTION_MAX_ENTRIES = 5000;
const OUTLINE_DEFAULT_MAX_ENTRIES = 200;
const OUTLINE_MAX_ENTRIES = 1000;
const OUTLINE_MAX_TEXT_CHARS = 200;
const OUTLINE_MARKDOWN_EXTENSIONS = new Set(['.md', '.markdown', '.mdown', '.mkd', '.mdx', '.mdc']);
const OUTLINE_JS_EXTENSIONS = new Set(['.js', '.mjs', '.cjs', '.jsx', '.ts', '.mts', '.cts', '.tsx']);

const PATCH_MAX_EDITS = 50;
const PATCH_MAX_FILES = 20;
const PATCH_MAX_HUNKS = 200;
const PATCH_MAX_MESSAGE_LINE_CHARS = 120;
/** How many fresh names a recovery copy tries when its name is already taken (#642). */
const RECOVERY_COPY_NAME_ATTEMPTS = 5;
/**
 * Decodes a file an edit tool is about to change (#645). `fatal` refuses what
 * is not UTF-8 instead of turning it into U+FFFD, and `ignoreBOM` keeps a
 * byte-order mark in the text, so that it is written back.
 */
const UTF8_EDIT_DECODER = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const UTF8_BOM = '\uFEFF';
/** Zeilen eines unified diff, die vor dem Dateikopf stehen dürfen und übersprungen werden. */
const PATCH_PRELUDE_PREFIXES = [
  'diff ',
  'index ',
  'new file mode',
  'deleted file mode',
  'old mode ',
  'new mode ',
  'similarity index ',
  'dissimilarity index ',
  'rename from ',
  'rename to ',
  'copy from ',
  'copy to ',
];

const TREE_DEFAULT_MAX_DEPTH = 3;
const TREE_MAX_DEPTH = 10;
const TREE_DEFAULT_MAX_ENTRIES = 200;
const TREE_MAX_ENTRIES = 1000;
// The file tree shows more than the model gets, but not everything: a folder
// with tens of thousands of entries would otherwise stall main, IPC and the DOM.
const READ_DIRECTORY_MAX_ENTRIES = 2000;
const READ_DIRECTORY_LSTAT_BATCH = 64;


/**
 * @param {string} text
 */
function escapeRegExpLiteral(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * @param {Record<string, unknown>} args
 * @param {string} name
 */
function readIntegerArg(args, name) {
  const value = args[name];
  if (value === undefined || value === null) return { value: undefined };
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return { error: `${name} must be an integer.` };
  }
  return { value: Math.floor(value) };
}

/**
 * Teilt Text in Zeilen; eine einzelne Leerzeile durch abschließenden Umbruch zählt nicht mit.
 *
 * @param {string} text
 */
function splitFileLines(text) {
  const lines = text.split(/\r\n|\r|\n/);
  if (lines.length && lines[lines.length - 1] === '') lines.pop();
  return lines;
}

/**
 * @param {string} rel
 * @param {string} text
 * @param {number | undefined} startLineArg
 * @param {number | undefined} endLineArg
 * @param {number} maxChars
 */
function buildLineSliceResult(rel, text, startLineArg, endLineArg, maxChars) {
  const startLine = startLineArg === undefined ? 1 : startLineArg;
  if (startLine < 1) return { error: 'start_line must be at least 1.' };
  const endLine = endLineArg === undefined ? startLine + READ_LINES_DEFAULT_COUNT - 1 : endLineArg;
  if (endLine < startLine) return { error: 'end_line must not be less than start_line.' };

  const lines = splitFileLines(text);
  const totalLines = lines.length;
  if (totalLines === 0 && startLine === 1) {
    return { relative_path: rel, total_lines: 0, start_line: 1, end_line: 0, truncated: false, content: '' };
  }
  if (startLine > totalLines) {
    return {
      error: `start_line (${startLine}) is past the end of the file — the file has ${totalLines} lines.`,
    };
  }

  const wantedEnd = Math.min(endLine, totalLines);
  const spanEnd = Math.min(wantedEnd, startLine + READ_LINES_MAX_COUNT - 1);
  const numbered = [];
  let chars = 0;
  let lastLine = startLine - 1;
  let clipped = false;
  for (let n = startLine; n <= spanEnd; n++) {
    const lineText = `${n}\t${lines[n - 1]}`;
    if (numbered.length && chars + lineText.length + 1 > maxChars) {
      clipped = true;
      break;
    }
    if (lineText.length > maxChars) {
      // Erste Zeile sprengt allein das Budget — hart kappen statt leer zurückgeben.
      numbered.push(`${lineText.slice(0, maxChars)}…`);
      lastLine = n;
      clipped = true;
      break;
    }
    numbered.push(lineText);
    chars += lineText.length + 1;
    lastLine = n;
  }

  return {
    relative_path: rel,
    total_lines: totalLines,
    start_line: startLine,
    end_line: lastLine,
    truncated: clipped || lastLine < wantedEnd,
    content: numbered.join('\n'),
  };
}

/**
 * @param {string} rel
 * @param {Buffer} buf
 * @param {number | undefined} startByteArg
 * @param {number | undefined} lengthArg
 * @param {number} maxChars
 */
function buildByteSliceResult(rel, buf, startByteArg, lengthArg, maxChars) {
  const startByte = startByteArg === undefined ? 0 : startByteArg;
  if (startByte < 0) return { error: 'start_byte must not be negative.' };
  const requested = lengthArg === undefined ? READ_BYTES_DEFAULT_LENGTH : lengthArg;
  if (requested < 1) return { error: 'length must be at least 1.' };
  if (startByte >= buf.length && !(startByte === 0 && buf.length === 0)) {
    return {
      error: `start_byte (${startByte}) is past the end of the file — the file has ${buf.length} bytes.`,
    };
  }

  const end = Math.min(startByte + Math.min(requested, maxChars), buf.length);
  let firstLine = 1;
  for (let i = 0; i < startByte; i++) {
    if (buf[i] === 0x0a || (buf[i] === 0x0d && buf[i + 1] !== 0x0a)) firstLine += 1;
  }

  return {
    relative_path: rel,
    size_bytes: buf.length,
    start_byte: startByte,
    length: end - startByte,
    first_line: firstLine,
    truncated: end < Math.min(startByte + requested, buf.length),
    content: buf.subarray(startByte, end).toString('utf8'),
  };
}

/**
 * @param {Buffer} buf
 */
function isBinaryBuffer(buf) {
  return buf.subarray(0, SEARCH_BINARY_PROBE_BYTES).includes(0);
}

/**
 * @param {string} text
 */
function clipOutlineText(text) {
  const t = text.trim();
  return t.length <= OUTLINE_MAX_TEXT_CHARS ? t : `${t.slice(0, OUTLINE_MAX_TEXT_CHARS)}…`;
}

/**
 * The part of a line the outline patterns look at (#643). The patterns are
 * written to run in linear time; the cap keeps a 2 MB one-line file cheap
 * all the same, and costs nothing visible — an entry's text is shorter.
 *
 * @param {string} line
 */
function clipOutlineLine(line) {
  return line.length <= OUTLINE_MAX_LINE_CHARS ? line : line.slice(0, OUTLINE_MAX_LINE_CHARS);
}

/**
 * Drops a closing sequence of `#` behind a heading ("## Title ##"), as
 * `/[ \t]+#+$/` did — by hand, because that regex is quadratic on a long run
 * of blanks that does not end in `#` (#643).
 *
 * @param {string} text
 */
function stripClosingHashes(text) {
  let end = text.length;
  while (end > 0 && text[end - 1] === '#') end -= 1;
  if (end === text.length) return text;
  let start = end;
  while (start > 0 && (text[start - 1] === ' ' || text[start - 1] === '\t')) start -= 1;
  return start < end ? text.slice(0, start) : text;
}

/**
 * Markdown-Gliederung: ATX- (#) und Setext-Überschriften (===/---), ohne Code-Fences und Front-Matter.
 *
 * @param {string[]} rawLines
 * @returns {OutlineEntry[]}
 */
function extractMarkdownOutline(rawLines) {
  const lines = rawLines.map(clipOutlineLine);
  /** @type {OutlineEntry[]} */
  const entries = [];
  let i = 0;
  if (lines.length && /^---\s*$/.test(lines[0])) {
    const end = lines.findIndex((line, idx) => idx > 0 && /^(?:---|\.\.\.)\s*$/.test(line));
    if (end > 0) i = end + 1;
  }
  /** @type {RegExp | null} */
  let fenceClose = null;
  for (; i < lines.length; i++) {
    const line = lines[i];
    if (fenceClose) {
      if (fenceClose.test(line)) fenceClose = null;
      continue;
    }
    const fence = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    if (fence) {
      fenceClose = new RegExp(`^ {0,3}${fence[1][0]}{${fence[1].length},}\\s*$`);
      continue;
    }
    // The marker alone, followed by a blank or the end; the text is the rest
    // of the line. `(?:[ \t]+(.*?))?[ \t]*$` was quadratic on long blank runs (#643).
    const atx = /^ {0,3}(#{1,6})(?=[ \t]|$)/.exec(line);
    if (atx) {
      const text = stripClosingHashes(line.slice(atx[0].length).trim()).trim();
      if (text) {
        entries.push({ line: i + 1, level: atx[1].length, kind: 'heading', text: clipOutlineText(text) });
      }
      continue;
    }
    const setext = /^ {0,3}(=+|-+)[ \t]*$/.exec(line);
    if (!setext || i === 0) continue;
    const prev = lines[i - 1];
    const prevText = prev.trim();
    const prevIsHeading = entries.length > 0 && entries[entries.length - 1].line === i;
    // Kein Setext-Titel nach Leerzeile (Trennlinie), Listen-/Zitat-/Tabellenzeilen oder eingerücktem Code.
    if (
      !prevText ||
      prevIsHeading ||
      /^(?: {4,}|\t)/.test(prev) ||
      /^(?:[-*+>|#]|=+$|\d+[.)]\s)/.test(prevText)
    ) {
      continue;
    }
    entries.push({
      line: i,
      level: setext[1][0] === '=' ? 1 : 2,
      kind: 'heading',
      text: clipOutlineText(prevText),
    });
  }
  return entries;
}

/** Zeilenanfänge, die trotz Klammer-Optik keine Signaturen sind (Kontrollfluss, Aufrufe, Importe). */
const CODE_NON_SIGNATURE_START =
  /^(?:if|else|elif|for|foreach|while|do|switch|case|catch|try|finally|return|new|throw|await|yield|typeof|delete|with|goto|sizeof|import|from|using|package|require|match|when|unless|until|begin|end|loop|print|echo|assert|super|this|self|go|defer)\b/;

/** Schlüsselwörter, die als "Name" gefangen wurden, sind keine Signatur (z. B. "go func() {"). */
const CODE_RESERVED_NAMES = /^(?:function|func|fun|fn|def|lambda|class|struct|enum|interface|type|return|if|else|while|for|switch|catch|do|try)$/;

/**
 * Generische Signatur-Heuristiken; Reihenfolge = Priorität. kind 'keyword' nimmt das Schlüsselwort aus Gruppe 1.
 *
 * No two quantifiers in a row may match the same characters (#643): `\s*\s*`
 * splits a run of blanks in quadratically many ways, three of them cubically,
 * and `:\s*[^=]+?` is the same thing in disguise. Each such spot is written
 * so that one of the two needs a character the other cannot take.
 */
const CODE_SIGNATURE_PATTERNS = [
  // JS/TS/PHP: function foo(  ·  export default async function* foo(
  {
    kind: 'function',
    re: /^(?:export\s+(?:default\s+)?)?(?:async\s+)?function\s*(?:\*\s*)?(?:([A-Za-z_$][\w$]*)\s*)?\(/,
  },
  // Python/Ruby: def foo(  ·  async def foo(  ·  def self.foo
  { kind: 'function', re: /^(?:async\s+)?def\s+(?:self\.)?([A-Za-z_]\w*[?!=]?)/ },
  // Klassenartige Deklarationen; kind = Schlüsselwort (class, interface, enum, struct, …)
  {
    kind: 'keyword',
    re: /^(?:export\s+(?:default\s+)?)?(?:(?:public|private|protected|internal|abstract|static|final|sealed|data|open|partial|declare|pub(?:\([^)]*\))?)\s+)*(class|interface|enum|struct|trait|record|protocol|module|namespace|object|union|extension|mod)\s+([A-Za-z_$][\w$.]*)/,
  },
  // Rust: impl<T> Foo for Bar
  { kind: 'impl', re: /^(?:unsafe\s+)?impl\b/ },
  // Go/TS/Rust: type Foo struct  ·  export type Props = …
  { kind: 'type', re: /^(?:export\s+)?(?:pub(?:\([^)]*\))?\s+)?type\s+([A-Za-z_$][\w$]*)/ },
  // Go/Kotlin/Swift: func (s *Server) Start(  ·  override fun onCreate(  ·  func viewDidLoad(
  {
    kind: 'function',
    re: /^(?:(?:public|private|protected|internal|fileprivate|open|override|static|class|suspend|inline|operator|infix|mutating|final|tailrec|external)\s+)*(?:fun|func)\s+(?:\([^)]*\)\s*)?(?:<[^>]*>\s*)?(?:[A-Za-z_][\w.<>?]*\.)?([A-Za-z_]\w*)\s*[(<]/,
  },
  // Rust: pub async fn foo(
  {
    kind: 'function',
    re: /^(?:pub(?:\([^)]*\))?\s+)?(?:const\s+)?(?:async\s+)?(?:unsafe\s+)?(?:extern\s+"[^"]*"\s+)?fn\s+([A-Za-z_]\w*)/,
  },
  // JS/TS: const foo = (a, b) =>  ·  export const bar = async function
  {
    kind: 'function',
    re: /^(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+?)?=\s*(?:async\s+)?(?:function\b|\([^)]*\)\s*(?::[^=]+?)?=>|[A-Za-z_$][\w$]*\s*=>)/,
  },
  // Java/C#/PHP/C mit Modifier: public static void main(  ·  public function foo(  ·  static int helper(
  {
    kind: 'function',
    re: /^(?:(?:public|private|protected|internal|static|final|abstract|override|virtual|async|synchronized|native|default|unsafe|extern|inline|constexpr|open|suspend|fileprivate|mutating|convenience|required|readonly)\s+)+(?:[A-Za-z_][\w<>\[\],.?:]*\s+)?([A-Za-z_]\w*)\s*\(/,
  },
  // C/C++/Java ohne Modifier, Block in derselben Zeile: int main(void) {  ·  char *name(int a) {
  {
    kind: 'function',
    re: /^(?:[A-Za-z_][\w<>\[\],.:*&?]*\s+)+\*?((?:[A-Za-z_]\w*::)*[A-Za-z_]\w*)\s*\([^()]*\)\s*(?:const\s*)?(?:throws\s[\w.,\s]+)?\{$/,
  },
  // Shell/JS/C: foo() {
  { kind: 'function', re: /^(?:function\s+)?([A-Za-z_][\w-]*)\s*\(\s*\)\s*\{$/ },
];

/** Nur JS/TS: Methoden-Kurzform in Klassen sowie Objekt-Eigenschaften mit Funktionswert. */
const JS_SIGNATURE_PATTERNS = [
  // constructor(props) {  ·  static async load(id) {  ·  get value(): number {  ·  #secret() {
  {
    kind: 'function',
    re: /^(?:(?:static|async|get|set|public|private|protected|readonly|override|abstract)\s+)*\*?(#?[A-Za-z_$][\w$]*)\s*(?:<[^>]*>\s*)?\([^()]*\)\s*(?::[^{]+)?\{$/,
  },
  // onClick: (e) => {  ·  render: function () {
  {
    kind: 'function',
    re: /^(#?[A-Za-z_$][\w$]*)\s*:\s*(?:async\s+)?(?:function\b|\([^)]*\)\s*(?::[^=]+?)?=>)/,
  },
];

/**
 * @param {string} line
 */
function measureIndentColumns(line) {
  let columns = 0;
  for (const ch of line) {
    if (ch === ' ') columns += 1;
    else if (ch === '\t') columns += 4;
    else break;
  }
  return columns;
}

/**
 * Generische Code-Gliederung: Signaturzeilen per Regex; Ebene = Rang der Einrücktiefe (1 = am weitesten links).
 *
 * @param {string[]} lines
 * @param {{ isJavaScript?: boolean }} [options]
 * @returns {OutlineEntry[]}
 */
function extractCodeOutline(lines, { isJavaScript = false } = {}) {
  const patterns = isJavaScript
    ? [...CODE_SIGNATURE_PATTERNS, ...JS_SIGNATURE_PATTERNS]
    : CODE_SIGNATURE_PATTERNS;
  /** @type {Array<{ line: number, indent: number, kind: string, name?: string, text: string }>} */
  const found = [];
  const indents = new Set();
  for (let i = 0; i < lines.length; i++) {
    const raw = clipOutlineLine(lines[i]);
    const trimmed = raw.trim();
    if (!trimmed || CODE_NON_SIGNATURE_START.test(trimmed)) continue;
    for (const { kind, re } of patterns) {
      const m = re.exec(trimmed);
      if (!m) continue;
      const indent = measureIndentColumns(raw);
      indents.add(indent);
      // The opening brace and the blanks before it go; `/\s*\{$/` was
      // quadratic on a long blank run that did not end in `{` (#643).
      const signature = trimmed.endsWith('{') ? trimmed.slice(0, -1).trimEnd() : trimmed;
      /** @type {{ line: number, indent: number, kind: string, name?: string, text: string }} */
      const entry = {
        line: i + 1,
        indent,
        kind: kind === 'keyword' ? m[1] : kind,
        text: clipOutlineText(signature),
      };
      const name = kind === 'keyword' ? m[2] : m[1];
      if (name && CODE_RESERVED_NAMES.test(name)) continue;
      if (name) entry.name = name;
      found.push(entry);
      break;
    }
  }
  const ranks = new Map([...indents].sort((a, b) => a - b).map((indent, idx) => [indent, idx + 1]));
  return found.map(({ indent, line, kind, name, text }) => (
    { line, level: ranks.get(indent), kind, ...(name ? { name } : {}), text }
  ));
}

/**
 * @param {unknown} line
 */
function clipPatchLine(line) {
  const text = String(line ?? '');
  if (text.length <= PATCH_MAX_MESSAGE_LINE_CHARS) return text;
  return `${text.slice(0, PATCH_MAX_MESSAGE_LINE_CHARS - 1)}…`;
}

/**
 * Fits the text of an edit to a CRLF file (#647). `read_file_lines` never
 * shows the model a `\r`, so an old_string that spans lines arrives with bare
 * `\n` — and a new_string would put bare `\n` into the file. Text that carries
 * a `\r` of its own is taken as written.
 *
 * @param {string} text
 * @param {string} eol
 */
function fitEditToLineEnding(text, eol) {
  if (eol !== '\r\n' || text.includes('\r')) return text;
  return text.replace(/\n/g, '\r\n');
}

/**
 * Wendet mehrere Ersetzungen der Reihe nach auf einen Text an. Jeder Schritt sieht
 * das Ergebnis der vorherigen Schritte; der erste Fehler bricht ab, ohne dass der
 * Aufrufer etwas geschrieben hat (alles oder nichts).
 *
 * `edit_file` runs its one replacement through here too (#647), with
 * `single: true`, so that its messages carry no `edits[i]` label.
 *
 * @param {string} text
 * @param {EditSpec[]} edits
 * @param {{ single?: boolean }} [options]
 */
function applyEditsToText(text, edits, { single = false } = {}) {
  const eol = detectLineEnding(text);
  let current = text;
  let replacements = 0;
  let firstChangedIndex = -1;

  for (let i = 0; i < edits.length; i += 1) {
    const edit = edits[i];
    const field = (/** @type {string} */ name) => (single ? name : `edits[${i}].${name}`);
    const where = single ? '' : `edits[${i}]: `;
    if (!edit || typeof edit !== 'object' || Array.isArray(edit)) {
      return { error: `edits[${i}] must be an object with old_string and new_string.` };
    }
    if (typeof edit.old_string !== 'string' || !edit.old_string.length) {
      return { error: `${field('old_string')} (non-empty text) is required.` };
    }
    if (typeof edit.new_string !== 'string') {
      return { error: `${field('new_string')} (text, may be empty) is required.` };
    }
    if (edit.old_string === edit.new_string) {
      return { error: `${where}old_string and new_string must differ.` };
    }

    let oldString = fitEditToLineEnding(edit.old_string, eol);
    let newString = fitEditToLineEnding(edit.new_string, eol);
    // A file with mixed endings may hold the text with bare `\n` after all.
    if (oldString !== edit.old_string && !current.includes(oldString)) {
      oldString = edit.old_string;
      newString = edit.new_string;
    }

    const firstIndex = current.indexOf(oldString);
    if (firstIndex === -1) {
      return {
        error:
          `${where}old_string was not found — the text must match exactly ` +
          '(including indentation and line breaks)' +
          (single ? '.' : ' and must not have been changed by an earlier edit.'),
      };
    }
    let count = 0;
    for (
      let idx = firstIndex;
      idx !== -1;
      idx = current.indexOf(oldString, idx + oldString.length)
    ) {
      count += 1;
    }
    if (count > 1 && edit.replace_all !== true) {
      return {
        error: `${where}old_string is not unique (${count} matches). Include more surrounding context or set replace_all=true.`,
      };
    }

    current =
      edit.replace_all === true
        ? current.split(oldString).join(newString)
        : current.slice(0, firstIndex) +
          newString +
          current.slice(firstIndex + oldString.length);
    replacements += edit.replace_all === true ? count : 1;
    if (firstChangedIndex === -1 || firstIndex < firstChangedIndex) firstChangedIndex = firstIndex;
  }

  return { text: current, replacements, firstChangedIndex };
}

/**
 * The prevailing line ending of a text: the one most lines end with (#647),
 * which is what new lines get. A tie, or no line break at all, is `\n`.
 *
 * @param {string} text
 */
function detectLineEnding(text) {
  let crlf = 0;
  let lf = 0;
  for (let i = text.indexOf('\n'); i !== -1; i = text.indexOf('\n', i + 1)) {
    if (i > 0 && text[i - 1] === '\r') crlf += 1;
    else lf += 1;
  }
  return crlf > lf ? '\r\n' : '\n';
}

/**
 * Zerlegt Dateitext für die Patch-Anwendung in Zeilen ohne Zeilenendezeichen.
 *
 * Only `\n` and `\r\n` end a line (#647) — a lone `\r` is content, as it is
 * for `diff` and `patch` — and every line keeps its own ending in `endings`,
 * so the lines no hunk touches are written back as they were. A UTF-8 BOM is
 * set aside: hunks match line 1 without it, and it goes back to byte 0. An
 * empty file counts as ending with a newline, so what a patch adds to it ends
 * with one unless the patch says `\ No newline at end of file`.
 *
 * @param {string} text
 */
function splitTextForPatch(text) {
  const bom = text.startsWith(UTF8_BOM) ? UTF8_BOM : '';
  const body = bom ? text.slice(bom.length) : text;
  const lines = [];
  const endings = [];
  let start = 0;
  for (let nl = body.indexOf('\n'); nl !== -1; nl = body.indexOf('\n', start)) {
    const crlf = nl > start && body[nl - 1] === '\r';
    lines.push(body.slice(start, crlf ? nl - 1 : nl));
    endings.push(crlf ? '\r\n' : '\n');
    start = nl + 1;
  }
  const endsWithNewline = start === body.length;
  if (!endsWithNewline) {
    lines.push(body.slice(start));
    endings.push('');
  }
  return { bom, lines, endings, endsWithNewline, eol: detectLineEnding(body) };
}

/**
 * Joins the lines again (#647). A line without an ending of its own — a new
 * one, or the former last line — gets `eol`; the last line ends as decided.
 *
 * @param {SplitText} source
 * @param {boolean} endsWithNewline
 * @param {string} eol
 * @param {string} [bom]
 */
function joinPatchLines({ lines, endings }, endsWithNewline, eol, bom = '') {
  if (!lines.length) return bom;
  const last = lines.length - 1;
  const parts = [bom];
  for (let i = 0; i < last; i += 1) parts.push(lines[i], endings[i] || eol);
  parts.push(lines[last], endsWithNewline ? endings[last] || eol : '');
  return parts.join('');
}

/**
 * `\ No newline at end of file` gewinnt über den Ausgangszustand der Datei.
 *
 * @param {Hunk[]} hunks
 * @param {boolean} originalEndsWithNewline
 */
function resolveTrailingNewline(hunks, originalEndsWithNewline) {
  if (hunks.some((hunk) => hunk.noNewlineNew)) return false;
  if (hunks.some((hunk) => hunk.noNewlineOld)) return true;
  return originalEndsWithNewline;
}

/**
 * Entfernt Zeitstempel und den üblichen a//b/-Präfix aus einem Diff-Dateikopf.
 *
 * @param {unknown} raw
 */
function normalizeDiffPath(raw) {
  let value = String(raw ?? '').split('\t')[0].replace(/\s+$/, '');
  if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) {
    value = value.slice(1, -1);
  }
  if (value === '/dev/null') return value;
  return value.replace(/^[ab]\//, '').replace(/^\.\//, '');
}

const HUNK_HEADER = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;

/**
 * A "--- " line followed by its "+++ " line: the next file of a unified diff.
 *
 * @param {string[]} rawLines
 * @param {number} index
 */
function isFileHeaderAt(rawLines, index) {
  return rawLines[index]?.startsWith('--- ') === true && rawLines[index + 1]?.startsWith('+++ ') === true;
}

/**
 * Reads a hunk body up to the next hunk, the next file or the end (#771),
 * instead of by the counts in its header. For a header without line numbers
 * — a bare "@@", or OpenAI's own patch format — and for one whose counts do
 * not match its body: models send both often, and the unchanged and removed
 * lines still say where the hunk belongs. `oldStart` is null when the header
 * names no line; such a hunk is placed by its lines alone (see
 * locateUnnumberedHunk).
 *
 * @param {string[]} rawLines
 * @param {number} startIndex
 * @param {{ header: string, headerLine: number, oldStart: number | null, anchor?: string | null, isEnd: (rawLines: string[], index: number) => boolean }} options
 */
function readDelimitedHunk(rawLines, startIndex, { header, headerLine, oldStart, anchor = null, isEnd }) {
  /** @type {Hunk} */
  const hunk = {
    header,
    oldStart,
    oldCount: 0,
    oldLines: [],
    newLines: [],
    ops: [],
    noNewlineOld: false,
    noNewlineNew: false,
    anchor,
  };
  let end = startIndex;
  while (end < rawLines.length && !isEnd(rawLines, end)) end += 1;
  // Blank lines at the very end separate the hunk from what follows; with no
  // count to say otherwise, they are not unchanged empty lines of the file.
  let last = end;
  while (last > startIndex && rawLines[last - 1] === '') last -= 1;

  /** @type {'old' | 'new' | 'both' | null} */
  let lastSide = null;
  for (let i = startIndex; i < last; i += 1) {
    const body = rawLines[i];
    const marker = body === '' ? ' ' : body[0];
    const content = body === '' ? '' : body.slice(1);
    if (marker === '\\') {
      if (lastSide === 'old' || lastSide === 'both') hunk.noNewlineOld = true;
      if (lastSide === 'new' || lastSide === 'both') hunk.noNewlineNew = true;
      continue;
    }
    if (marker !== ' ' && marker !== '-' && marker !== '+') {
      return {
        error:
          `Unexpected line ${i + 1} in hunk "${clipPatchLine(header)}": "${clipPatchLine(body)}". ` +
          `Hunk lines start with " " (unchanged), "-" (removed), "+" (added) or "\\".`,
      };
    }
    if (marker !== '+') hunk.oldLines.push(content);
    if (marker !== '-') hunk.newLines.push(content);
    hunk.ops.push(marker);
    lastSide = marker === ' ' ? 'both' : marker === '-' ? 'old' : 'new';
  }
  if (!hunk.ops.length) {
    return { error: `Hunk "${clipPatchLine(header)}" on line ${headerLine} has no lines.` };
  }
  hunk.oldCount = hunk.oldLines.length;
  return { hunk, nextIndex: end };
}

const endsUnifiedHunk = (/** @type {string[]} */ rawLines, /** @type {number} */ index) => rawLines[index].startsWith('@@') || isFileHeaderAt(rawLines, index);

/**
 * Liest einen Hunk ab dem Kopf `@@ -alt,anzahl +neu,anzahl @@`. Die Zeilenzahlen im
 * Kopf bestimmen, wie viele Rumpfzeilen gelesen werden — nur so ist eine entfernte
 * Zeile, die selbst mit "---" beginnt, nicht vom nächsten Dateikopf zu unterscheiden.
 *
 * Only when that fails — the header has no numbers, or its counts do not match
 * the body — is the body read up to the next hunk or file instead (#771).
 *
 * @param {string[]} rawLines
 * @param {number} headerIndex
 */
function parseUnifiedDiffHunk(rawLines, headerIndex) {
  const header = rawLines[headerIndex];
  const match = HUNK_HEADER.exec(header);
  const delimited = (/** @type {number | null} */ oldStart) => readDelimitedHunk(rawLines, headerIndex + 1, {
    header,
    headerLine: headerIndex + 1,
    oldStart,
    isEnd: endsUnifiedHunk,
  });
  if (!match) return delimited(null);

  const counted = parseCountedHunk(rawLines, headerIndex, match);
  if (counted.error === undefined) {
    // Counts too low: the body goes on past what the header announced.
    const next = rawLines[counted.nextIndex];
    const bodyGoesOn = next !== undefined && /^[ +-]/.test(next) && !isFileHeaderAt(rawLines, counted.nextIndex);
    if (!bodyGoesOn) return counted;
  }
  // The header's line stays as the place to look; its counts are dropped.
  const fallback = delimited(Number(match[1]));
  return fallback.error ? (counted.error ? counted : fallback) : fallback;
}

/**
 * @param {string[]} rawLines
 * @param {number} headerIndex
 * @param {RegExpExecArray} match
 */
function parseCountedHunk(rawLines, headerIndex, match) {
  const header = rawLines[headerIndex];
  const oldStart = Number(match[1]);
  const oldCount = match[2] === undefined ? 1 : Number(match[2]);
  const newCount = match[4] === undefined ? 1 : Number(match[4]);

  /** @type {string[]} */
  const oldLines = [];
  /** @type {string[]} */
  const newLines = [];
  // The markers in body order (#647): which new line is an old one kept, so
  // that a kept line keeps its own line ending.
  /** @type {string[]} */
  const ops = [];
  /** @type {Hunk} */
  const hunk = {
    header,
    oldStart,
    oldCount,
    oldLines,
    newLines,
    ops,
    noNewlineOld: false,
    noNewlineNew: false,
  };
  /** @type {'old' | 'new' | 'both' | null} */
  let lastSide = null;
  let i = headerIndex + 1;

  const markNoNewline = () => {
    if (lastSide === 'old' || lastSide === 'both') hunk.noNewlineOld = true;
    if (lastSide === 'new' || lastSide === 'both') hunk.noNewlineNew = true;
  };

  while (i < rawLines.length && (oldLines.length < oldCount || newLines.length < newCount)) {
    const body = rawLines[i];
    // Eine leere Zeile ist eine unveränderte Leerzeile, deren führendes Leerzeichen
    // unterwegs verloren gegangen ist — verbreitet und harmlos.
    const marker = body === '' ? ' ' : body[0];
    const content = body === '' ? '' : body.slice(1);
    if (marker === '\\') {
      markNoNewline();
    } else if (marker === ' ') {
      oldLines.push(content);
      newLines.push(content);
      ops.push(marker);
      lastSide = 'both';
    } else if (marker === '-') {
      oldLines.push(content);
      ops.push(marker);
      lastSide = 'old';
    } else if (marker === '+') {
      newLines.push(content);
      ops.push(marker);
      lastSide = 'new';
    } else {
      return {
        error:
          `Unexpected line ${i + 1} in hunk "${clipPatchLine(header)}": "${clipPatchLine(body)}". ` +
          `Hunk lines start with " " (unchanged), "-" (removed), "+" (added) or "\\".`,
      };
    }
    i += 1;
  }

  if (oldLines.length !== oldCount || newLines.length !== newCount) {
    return {
      error:
        `Hunk "${clipPatchLine(header)}" is incomplete: expected ${oldCount} old and ${newCount} new lines, ` +
        `found ${oldLines.length} and ${newLines.length}.`,
    };
  }

  while (i < rawLines.length && rawLines[i].startsWith('\\')) {
    markNoNewline();
    i += 1;
  }
  return { hunk, nextIndex: i };
}

const OPENAI_PATCH = {
  BEGIN: '*** Begin Patch',
  END: '*** End Patch',
  UPDATE: '*** Update File: ',
  ADD: '*** Add File: ',
  DELETE: '*** Delete File: ',
  MOVE: '*** Move to: ',
  END_OF_FILE: '*** End of File',
};

const endsOpenAiHunk = (/** @type {string[]} */ rawLines, /** @type {number} */ index) => rawLines[index].startsWith('@@') || rawLines[index].startsWith('*** ');

/**
 * OpenAI's own patch format (#771), which its models send out of habit even
 * when asked for a unified diff:
 *
 *   *** Begin Patch
 *   *** Update File: src/app.js
 *   @@ function main() {
 *   -  old
 *   +  new
 *   *** End Patch
 *
 * Only "Update File" is read, into the same file sections as a unified diff.
 * Its hunks carry no line numbers: the text after "@@", if any, names a line
 * the hunk follows, and the hunk is placed by its own lines (see
 * locateUnnumberedHunk). Adding, deleting and moving files are refused as in
 * a unified diff.
 *
 * @param {string[]} rawLines
 * @param {number} startIndex
 */
function parseOpenAiPatch(rawLines, startIndex) {
  /** @type {PatchFile[]} */
  const files = [];
  let totalHunks = 0;
  let i = rawLines[startIndex].startsWith(OPENAI_PATCH.BEGIN) ? startIndex + 1 : startIndex;

  while (i < rawLines.length) {
    const line = rawLines[i];
    if (line.trim() === '' || line.startsWith(OPENAI_PATCH.END_OF_FILE)) {
      i += 1;
      continue;
    }
    if (line.startsWith(OPENAI_PATCH.END)) break;
    if (line.startsWith(OPENAI_PATCH.ADD)) {
      const path = normalizeDiffPath(line.slice(OPENAI_PATCH.ADD.length));
      return {
        error: `The patch creates "${path}" — apply_patch only changes existing files. Create new files with write_file_text.`,
      };
    }
    if (line.startsWith(OPENAI_PATCH.DELETE)) {
      const path = normalizeDiffPath(line.slice(OPENAI_PATCH.DELETE.length));
      return { error: `The patch deletes "${path}" — apply_patch cannot delete files.` };
    }
    if (!line.startsWith(OPENAI_PATCH.UPDATE)) {
      return {
        error:
          `Unexpected line ${i + 1} in the patch: "${clipPatchLine(line)}". ` +
          `Expected "${OPENAI_PATCH.UPDATE}<path>" or "${OPENAI_PATCH.END}".`,
      };
    }
    const relativePath = normalizeDiffPath(line.slice(OPENAI_PATCH.UPDATE.length));
    i += 1;
    if (rawLines[i]?.startsWith(OPENAI_PATCH.MOVE)) {
      const target = normalizeDiffPath(rawLines[i].slice(OPENAI_PATCH.MOVE.length));
      return {
        error: `The patch renames "${relativePath}" to "${target}" — apply_patch does not support renames.`,
      };
    }
    if (files.some((file) => file.relativePath === relativePath)) {
      return {
        error: `"${relativePath}" appears more than once in the patch — put all hunks for one file into a single file section.`,
      };
    }

    /** @type {Hunk[]} */
    const hunks = [];
    while (i < rawLines.length && !rawLines[i].startsWith('*** ')) {
      // A hunk may start without "@@" right below the file line; several
      // "@@" lines in a row narrow down to the last one.
      /** @type {string | null} */
      let anchor = null;
      let header = '@@';
      const headerLine = i + 1;
      while (i < rawLines.length && rawLines[i].startsWith('@@')) {
        header = rawLines[i];
        anchor = rawLines[i].slice(2).trim() || anchor;
        i += 1;
      }
      const parsed = readDelimitedHunk(rawLines, i, { header, headerLine, oldStart: null, anchor, isEnd: endsOpenAiHunk });
      if (parsed.error !== undefined) return { error: parsed.error };
      hunks.push(parsed.hunk);
      totalHunks += 1;
      if (totalHunks > PATCH_MAX_HUNKS) {
        return {
          error: `Too many hunks in the patch (more than ${PATCH_MAX_HUNKS}). Split it across several calls.`,
        };
      }
      i = parsed.nextIndex;
    }
    if (!hunks.length) {
      return { error: `The patch has no change for "${relativePath}".` };
    }
    files.push({ relativePath, hunks });
    if (files.length > PATCH_MAX_FILES) {
      return {
        error: `Too many files in the patch (more than ${PATCH_MAX_FILES}). Split it across several calls.`,
      };
    }
  }

  if (!files.length) {
    return { error: `The patch has no "${OPENAI_PATCH.UPDATE}<path>" section.` };
  }
  return { files };
}

/**
 * Zerlegt einen unified diff in Dateiabschnitte mit Hunks. Unterstützt werden
 * Änderungen an bestehenden Textdateien; Anlegen, Löschen, Umbenennen und
 * Binär-Patches werden mit einem erklärenden Fehler abgelehnt.
 *
 * @param {string} text
 */
function parseUnifiedDiff(text) {
  const rawLines = text.split(/\r?\n/).map((line) => line.replace(/\r$/, ''));
  if (rawLines.length && rawLines[rawLines.length - 1] === '') rawLines.pop();

  const first = rawLines.findIndex((line) => line.trim() !== '');
  if (first !== -1 && /^\*\*\* (Begin Patch|Update File: |Add File: |Delete File: )/.test(rawLines[first])) {
    return parseOpenAiPatch(rawLines, first);
  }

  /** @type {PatchFile[]} */
  const files = [];
  let totalHunks = 0;
  let i = 0;

  while (i < rawLines.length) {
    const line = rawLines[i];
    if (line.startsWith('Binary files ') || line.startsWith('GIT binary patch')) {
      return {
        error: 'Binary patches are not supported — apply_patch only handles text diffs.',
      };
    }
    if (line === '' || PATCH_PRELUDE_PREFIXES.some((prefix) => line.startsWith(prefix))) {
      i += 1;
      continue;
    }
    if (!line.startsWith('--- ')) {
      return {
        error:
          `Unexpected line ${i + 1} in the patch: "${clipPatchLine(line)}". ` +
          `Expected a file header ("--- …" followed by "+++ …") or a hunk ("@@ …").`,
      };
    }
    const oldPath = normalizeDiffPath(line.slice(4));
    i += 1;
    if (i >= rawLines.length || !rawLines[i].startsWith('+++ ')) {
      return { error: `The "--- " header on line ${i} is not followed by its "+++ " line.` };
    }
    const newPath = normalizeDiffPath(rawLines[i].slice(4));
    i += 1;

    if (oldPath === '/dev/null') {
      return {
        error:
          `The patch creates "${newPath}" — apply_patch only changes existing files. ` +
          `Create new files with write_file_text.`,
      };
    }
    if (newPath === '/dev/null') {
      return { error: `The patch deletes "${oldPath}" — apply_patch cannot delete files.` };
    }
    if (oldPath !== newPath) {
      return {
        error: `The patch renames "${oldPath}" to "${newPath}" — apply_patch does not support renames.`,
      };
    }
    if (files.some((file) => file.relativePath === newPath)) {
      return {
        error: `"${newPath}" appears more than once in the patch — put all hunks for one file into a single file section.`,
      };
    }

    /** @type {Hunk[]} */
    const hunks = [];
    // The order of the hunks is checked where they are found, not here by
    // their header numbers (#647): models often get those wrong, and a patch
    // whose hunks come in the right order applies all the same.
    while (i < rawLines.length && rawLines[i].startsWith('@@')) {
      const parsed = parseUnifiedDiffHunk(rawLines, i);
      if (parsed.error !== undefined) return { error: parsed.error };
      hunks.push(parsed.hunk);
      totalHunks += 1;
      if (totalHunks > PATCH_MAX_HUNKS) {
        return {
          error: `Too many hunks in the patch (more than ${PATCH_MAX_HUNKS}). Split it across several calls.`,
        };
      }
      i = parsed.nextIndex;
    }
    if (!hunks.length) {
      return { error: `The patch has no hunk ("@@ …") for "${newPath}".` };
    }

    files.push({ relativePath: newPath, hunks });
    if (files.length > PATCH_MAX_FILES) {
      return {
        error: `Too many files in the patch (more than ${PATCH_MAX_FILES}). Split it across several calls.`,
      };
    }
  }

  if (!files.length) {
    return { error: 'The patch has no file header ("--- …" followed by "+++ …").' };
  }
  return { files };
}

/**
 * The start in [minIndex, maxIndex] where `oldLines` stand in `lines` that is
 * nearest to `start`, the earlier one on a tie; -1 if there is none.
 *
 * Comparing the hunk at every position costs file lines × hunk lines — a
 * 300k-line file and a 10k-line hunk that does not match blocked the main
 * process for seconds (#650). So the lines are turned into numbers (a line
 * the hunk does not hold can never match) and searched with Knuth–Morris–
 * Pratt, which finds every candidate in one pass over the file.
 *
 * @param {string[]} lines
 * @param {string[]} oldLines
 * @param {number} start
 * @param {number} minIndex
 * @param {number} maxIndex
 */
function findNearestMatch(lines, oldLines, start, minIndex, maxIndex) {
  /** @type {Map<string, number>} */
  const ids = new Map();
  const pattern = new Int32Array(oldLines.length);
  for (let k = 0; k < oldLines.length; k += 1) {
    let id = ids.get(oldLines[k]);
    if (id === undefined) {
      id = ids.size;
      ids.set(oldLines[k], id);
    }
    pattern[k] = id;
  }
  const m = pattern.length;
  const fallback = new Int32Array(m);
  for (let k = 1, j = 0; k < m; k += 1) {
    while (j > 0 && pattern[k] !== pattern[j]) j = fallback[j - 1];
    if (pattern[k] === pattern[j]) j += 1;
    fallback[k] = j;
  }
  let best = -1;
  let bestDistance = Infinity;
  const end = maxIndex + m;
  // Stop once a candidate ending here would start too far past `start` to
  // be the nearer one — otherwise a found match still scans the rest of the
  // file, for every displaced hunk (#647).
  for (let i = minIndex, j = 0; i < end && i - m + 1 - start < bestDistance; i += 1) {
    const id = ids.get(lines[i]);
    if (id === undefined) {
      j = 0;
      continue;
    }
    while (j > 0 && id !== pattern[j]) j = fallback[j - 1];
    if (id === pattern[j]) j += 1;
    if (j === m) {
      const candidate = i - m + 1;
      const distance = Math.abs(candidate - start);
      // Candidates come in ascending order: past `start`, they only get farther.
      if (distance >= bestDistance) break;
      best = candidate;
      bestDistance = distance;
      j = fallback[j - 1];
    }
  }
  return best;
}

/**
 * Sucht die Stelle, an der die alten Zeilen eines Hunks exakt stehen: zuerst an der
 * im Kopf genannten Position, dann in wachsendem Abstand darum herum (Offset-Toleranz
 * wie bei `patch`).
 *
 * The nearest match in the whole file wins, also one before `minIndex`, the
 * end of the hunk in front: only then does a hunk sent out of order show up
 * as one, instead of landing on a later match of the same lines (#647). The
 * caller refuses that case. The part before `minIndex` is searched only as
 * far as a match there could still be the nearer one — a full scan per hunk
 * made 200 hunks on a 300k-line file take half a second.
 *
 * @param {string[]} lines
 * @param {string[]} oldLines
 * @param {number} expected
 * @param {number} minIndex
 */
function findHunkIndex(lines, oldLines, expected, minIndex) {
  if (!oldLines.length) {
    if (expected > lines.length) {
      return {
        error:
          `the insertion point (line ${expected + 1}) is past the end of the file — ` +
          `the file has ${lines.length} lines.`,
      };
    }
    return { index: Math.max(expected, 0) };
  }
  const maxIndex = lines.length - oldLines.length;
  if (maxIndex < 0) {
    return {
      error: `the file has fewer lines (${lines.length}) than the hunk expects (${oldLines.length}).`,
    };
  }
  const matches = (/** @type {number} */ index) => oldLines.every((line, k) => lines[index + k] === line);
  const start = Math.min(Math.max(expected, 0), maxIndex);
  if (matches(start)) return { index: start };
  const after = minIndex <= maxIndex ? findNearestMatch(lines, oldLines, start, minIndex, maxIndex) : -1;
  const reach = after === -1 ? Infinity : Math.abs(after - start);
  const low = Math.max(0, start - reach);
  const high = Math.min(minIndex - 1, maxIndex);
  // The earlier one wins a tie, as in findNearestMatch.
  const before = low <= high ? findNearestMatch(lines, oldLines, start, low, high) : -1;
  const found = before !== -1 && Math.abs(before - start) <= reach ? before : after;
  if (found !== -1) return { index: found };
  return {
    error:
      `the context does not match (expected at line ${expected + 1}, looked for "${clipPatchLine(oldLines[0])}"). ` +
      `Read the file again and build the patch against its current content.`,
  };
}

/**
 * Where a hunk without line numbers goes (#771): at the one place at or after
 * `minIndex` — the end of the hunk in front — where its unchanged and removed
 * lines stand, below its anchor line if it names one. Without a number there
 * is no "nearest" to prefer, so a passage that occurs twice is refused
 * rather than guessed.
 *
 * @param {string[]} lines
 * @param {Hunk} hunk
 * @param {number} minIndex
 */
function locateUnnumberedHunk(lines, hunk, minIndex) {
  let from = minIndex;
  if (hunk.anchor) {
    const wanted = hunk.anchor.trim();
    const at = lines.findIndex((line, index) => index >= minIndex && line.trim() === wanted);
    if (at === -1) {
      return { error: `the line it names after "@@" ("${clipPatchLine(wanted)}") does not occur after line ${minIndex}.` };
    }
    from = at;
  }
  if (!hunk.oldLines.length) {
    return {
      error:
        'a hunk without line numbers needs at least one unchanged or removed line to find its place — ' +
        'add context lines or give "@@ -line,count +line,count @@".',
    };
  }
  const maxIndex = lines.length - hunk.oldLines.length;
  const first = from <= maxIndex ? findNearestMatch(lines, hunk.oldLines, from, from, maxIndex) : -1;
  if (first === -1) {
    return {
      error:
        `the context does not match (looked for "${clipPatchLine(hunk.oldLines[0])}" after line ${from}). ` +
        `Read the file again and build the patch against its current content.`,
    };
  }
  const second = first < maxIndex ? findNearestMatch(lines, hunk.oldLines, first + 1, first + 1, maxIndex) : -1;
  if (second !== -1) {
    return {
      error:
        `its lines occur more than once (at line ${first + 1} and line ${second + 1}) and the header gives no ` +
        'line number — add context lines until the passage is unique, or give "@@ -line,count +line,count @@".',
    };
  }
  return { index: first };
}

/**
 * Wendet alle Hunks einer Datei auf ihre Zeilen an — der erste Fehlschlag bricht ab.
 *
 * `source` comes from `splitTextForPatch`: a kept line keeps its own ending,
 * a new line gets `eol` (#647).
 *
 * @param {SplitText} source
 * @param {Hunk[]} hunks
 * @param {string} relativePath
 * @param {string} eol
 */
function applyHunksToLines(source, hunks, relativePath, eol) {
  const result = source.lines.slice();
  const endings = source.endings.slice();
  /** @type {Array<number | null>} */
  const offsets = [];
  // Hunks are located in the original lines, as GNU patch does (#647): the
  // header numbers refer to them, and a hunk overlapping the one in front
  // still finds its lines there. `offset` is how far the hunk before stood
  // from its header, `previousEnd` the original line index it ended at,
  // `shift` how many lines the hunks so far added (or, negative, removed).
  let offset = 0;
  let previousEnd = 0;
  let shift = 0;

  for (let h = 0; h < hunks.length; h += 1) {
    const hunk = hunks[h];
    if (hunk.oldStart === null) {
      const placed = locateUnnumberedHunk(source.lines, hunk, previousEnd);
      if (placed.error !== undefined) {
        return { error: `Hunk ${h + 1} of ${hunks.length} does not apply to "${relativePath}": ${placed.error}` };
      }
      const newEndings = [];
      let old = placed.index;
      for (const op of hunk.ops) {
        if (op === ' ') newEndings.push(source.endings[old]);
        else if (op === '+') newEndings.push(eol);
        if (op !== '+') old += 1;
      }
      result.splice(placed.index + shift, hunk.oldLines.length, ...hunk.newLines);
      endings.splice(placed.index + shift, hunk.oldLines.length, ...newEndings);
      // No header line to be off from; the next numbered hunk keeps the offset it had.
      offsets.push(null);
      previousEnd = placed.index + hunk.oldLines.length;
      shift += hunk.newLines.length - hunk.oldLines.length;
      continue;
    }
    const declared = hunk.oldCount === 0 ? hunk.oldStart : hunk.oldStart - 1;
    const expected = declared + offset;
    const found = findHunkIndex(source.lines, hunk.oldLines, expected, previousEnd);
    if (found.error !== undefined) {
      return {
        error: `Hunk ${h + 1} of ${hunks.length} does not apply to "${relativePath}": ${found.error}`,
      };
    }
    // The order is judged by where a hunk is found, not by its header — a
    // sloppy header on a hunk in the right place still applies (#647). One
    // whose nearest match stands before the end of the hunk in front was
    // sent out of order or overlaps it; GNU patch refuses that as
    // "misordered hunks", and so do we.
    if (found.index < previousEnd) {
      const where = hunk.oldLines.length
        ? `its lines stand at line ${found.index + 1},`
        : `its insertion point (after line ${found.index}) lies`;
      return {
        error:
          `Hunk ${h + 1} of ${hunks.length} does not apply to "${relativePath}": ${where} before the end ` +
          `of the hunk in front of it (line ${previousEnd}) — hunks must come in ascending line order ` +
          `and must not overlap.`,
      };
    }
    const newEndings = [];
    let old = found.index;
    for (const op of hunk.ops) {
      if (op === ' ') newEndings.push(source.endings[old]);
      else if (op === '+') newEndings.push(eol);
      if (op !== '+') old += 1;
    }
    result.splice(found.index + shift, hunk.oldLines.length, ...hunk.newLines);
    endings.splice(found.index + shift, hunk.oldLines.length, ...newEndings);
    offsets.push(found.index - expected);
    offset = found.index - declared;
    previousEnd = found.index + hunk.oldLines.length;
    shift += hunk.newLines.length - hunk.oldLines.length;
  }

  return { lines: result, endings, offsets };
}

/**
 * Is `next` an incremental update of `current` (#1386)? The old file must
 * survive byte for byte at the start of the new one.
 *
 * @param {Uint8Array} current
 * @param {Uint8Array} next
 */
function isIncrementalUpdate(current, next) {
  if (!(current instanceof Uint8Array) || !(next instanceof Uint8Array)) return false;
  if (next.length <= current.length) return false;
  return Buffer.compare(
    Buffer.from(current.buffer, current.byteOffset, current.length),
    Buffer.from(next.buffer, next.byteOffset, current.length),
  ) === 0;
}

/**
 * @param {object} deps
 * @param {typeof import('fs/promises')} deps.fs
 * @param {typeof import('path')} deps.path
 * @param {number} deps.maxReadFileBytes
 * @param {number} [deps.maxWriteFileBytes]  Defaults to `maxReadFileBytes`.
 * @param {number} [deps.maxSearchScannedFiles]
 * @param {number} [deps.maxReadSliceChars]
 * @param {number} [deps.regexSearchTimeBudgetMs]
 * @param {string} [deps.platform]
 * @param {() => Date} [deps.now]
 * @param {() => string} [deps.randomSuffix]
 * @param {string[]} [deps.globalSkillRoots]
 * @param {string[]} [deps.globalKnowledgePaths]  global knowledge files and folders, not written directly (#1319)
 * @param {boolean} [deps.knowledgeCard]  the ones under `~/.snotra` are written behind a knowledge card (#1495)
 * @param {() => string | undefined} [deps.getLocale]
 * @param {string} [deps.homeDir]
 */
function createFsService({
  fs,
  path,
  maxReadFileBytes,
  maxWriteFileBytes,
  maxSearchScannedFiles,
  maxReadSliceChars,
  regexSearchTimeBudgetMs,
  /** Decides whether a rename retries Windows' transient locks (#642). */
  platform = process.platform,
  /** Clock and random part of a recovery copy's name (#642), injectable for tests. */
  now = () => new Date(),
  randomSuffix = () => randomBytes(4).toString('hex'),
  /**
   * The folders of the global skills (`~/.snotra/skills`, `~/.agents/skills`).
   * The write tools refuse every path into them, even when the open folder
   * contains them (#650).
   */
  globalSkillRoots = [],
  globalKnowledgePaths = [],
  /**
   * Whether the knowledge files under `~/.snotra` (`homeDir`) are written
   * behind a knowledge card instead of not at all (#1495). The card is the
   * planner's; here a write needs the path among the call's `knowledgePaths`.
   */
  knowledgeCard = false,
  /**
   * Sprache der Oberfläche (#292). Sie gilt nur für die Wege, die beim Nutzer
   * enden — Baum, Vorschau, Drag & Drop. Was ein Tool dem Modell zurückgibt,
   * ist ein anderer Kanal und bleibt englisch (#276); dort wird `ui()` nicht
   * aufgerufen. Gelesen wird die Sprache bei jedem Aufruf frisch, damit ein
   * Wechsel ohne Neustart greift.
   */
  getLocale = () => undefined,
  /**
   * The user's home folder, for a tool path that starts with `~/` (#792):
   * the model writes a path outside the open folder that way as often as
   * absolute. Without it, `~` stays a name like any other.
   */
  homeDir = '',
}) {
  /** Übersetzer für genau diesen Aufruf, in der gerade eingestellten Sprache. */
  const ui = () => createTranslator(getLocale());

  const MAX_READ_FILE_BYTES = maxReadFileBytes;
  const MAX_WRITE_FILE_BYTES = maxWriteFileBytes || maxReadFileBytes;
  const MAX_SEARCH_SCANNED_FILES = maxSearchScannedFiles || SEARCH_DEFAULT_MAX_SCANNED_FILES;
  // Zeitbudget für modellgelieferte reguläre Ausdrücke im Worker (Issue #69).
  const REGEX_SEARCH_TIME_BUDGET_MS = regexSearchTimeBudgetMs || REGEX_SEARCH_DEFAULT_TIME_BUDGET_MS;
  // Budget pro Ausschnitt: Zeichen im Zeilenmodus, Bytes im Byte-Modus.
  const MAX_READ_SLICE_CHARS = maxReadSliceChars || READ_SLICE_DEFAULT_MAX_CHARS;

  /**
   * true, wenn candidate (aufgelöst) innerhalb von root liegt — Root selbst zählt mit.
   *
   * @param {string} root
   * @param {string} candidate
   */
  function containsPath(root, candidate) {
    return isPathInside(path, path.resolve(root), path.resolve(candidate));
  }

  /**
   * Fehlertexte je Wurzelart — der Nutzer soll sehen, woran ein Pfad scheitert.
   * The IPC boundary (tree, preview, context menu) speaks the interface
   * language, built per call so that a language change takes effect (#353).
   */
  const workspaceLabels = () => {
    const t = ui();
    return {
      outside: t('fs.error.outsideWorkspace'),
      missing: t('fs.error.noWorkspace'),
      required: t('fs.error.pathRequired'),
    };
  };
  // The same failures as the model reads them (#309). Tool paths go through
  // resolveToolRoot and nowhere else, so the IPC boundary above keeps its own
  // labels and the model gets English.
  const WORKSPACE_TOOL_LABELS = {
    outside: 'Path is outside the workspace folder.',
    missing: 'No workspace folder is open.',
    required: 'A path is required.',
  };
  const SKILL_LABELS = {
    outside: 'Path is outside the skill folder.',
    missing: 'Skill folder not found.',
    required: 'A path is required.',
  };
  // A path outside the open folder the user opened on a card (#792, step 4).
  const OUTSIDE_LABELS = {
    outside: 'Path is outside what the user allowed outside the workspace folder.',
    missing: 'The allowed folder outside the workspace no longer exists.',
    required: 'A path is required.',
  };

  /**
   * `~` and `~/…` (or `~\…`) as the home folder; anything else as it is.
   *
   * @template T
   * @param {T} raw
   * @returns {T | string}
   */
  function expandHome(raw) {
    if (!homeDir || typeof raw !== 'string') return raw;
    if (raw === '~') return path.resolve(homeDir);
    if (raw.startsWith('~/') || raw.startsWith('~\\')) return path.join(path.resolve(homeDir), raw.slice(2));
    return raw;
  }

  /**
   * @param {unknown} rootPath
   * @param {unknown} relativePath
   * @param {PathLabels} labels
   * @returns {CheckedPath}
   */
  function resolvePathInRoot(rootPath, relativePath, labels) {
    if (typeof rootPath !== 'string' || !rootPath.trim()) {
      return { error: labels.missing };
    }
    const root = path.resolve(rootPath);
    const raw = typeof relativePath === 'string' ? relativePath.trim() : '';
    const joined = path.resolve(root, raw.length ? raw : '.');
    if (!containsPath(root, joined)) {
      return { error: labels.outside };
    }
    return { absPath: joined };
  }

  /**
   * @param {unknown} workspaceRoot
   * @param {unknown} relativePath
   */
  function resolveWorkspacePath(workspaceRoot, relativePath) {
    return resolvePathInRoot(workspaceRoot, relativePath, workspaceLabels());
  }

  // The path is used exactly as it arrives: a name may end in a space, and
  // trimming would swap `report.txt ` for its twin `report.txt` (#649). Paths
  // the model types are trimmed where they are typed, in resolvePathInRoot.
  /**
   * @param {string | null | undefined} rootPath
   * @param {unknown} absPath
   * @param {PathLabels} labels
   * @returns {CheckedPath}
   */
  function assertAbsolutePathInRoot(rootPath, absPath, labels) {
    if (!rootPath) {
      return { error: labels.missing };
    }
    const raw = typeof absPath === 'string' ? absPath : '';
    if (!raw.trim()) {
      return { error: labels.required };
    }
    const resolved = path.resolve(raw);
    if (!containsPath(rootPath, resolved)) {
      return { error: labels.outside };
    }
    return { absPath: resolved };
  }

  /**
   * @param {string | null | undefined} workspaceRoot
   * @param {unknown} absPath
   */
  function assertAbsolutePathInWorkspace(workspaceRoot, absPath) {
    return assertAbsolutePathInRoot(workspaceRoot, absPath, workspaceLabels());
  }

  /**
   * Resolves the nearest existing path (including symlinks) and appends any
   * not-yet-existing suffix. lstat is intentionally separate from realpath:
   * a dangling symlink must be rejected, not treated as a missing path.
   *
   * @param {string} absPath
   */
  async function resolveExistingRealPath(absPath) {
    let current = path.resolve(absPath);
    const missingSegments = [];

    while (true) {
      try {
        await fs.lstat(current);
      } catch (e) {
        if (e.code !== 'ENOENT') throw e;
        const parent = path.dirname(current);
        if (parent === current) throw e;
        missingSegments.push(path.basename(current));
        current = parent;
        continue;
      }

      const realPath = await fs.realpath(current);
      return missingSegments.length
        ? path.join(realPath, ...missingSegments.reverse())
        : realPath;
    }
  }

  /**
   * @param {string | null | undefined} rootPath
   * @param {unknown} absPath
   * @param {PathLabels} labels
   * @returns {Promise<CheckedPath>}
   */
  async function assertPathAccessibleInRoot(rootPath, absPath, labels) {
    const lexical = assertAbsolutePathInRoot(rootPath, absPath, labels);
    if (lexical.error !== undefined || !rootPath) return lexical;

    try {
      const realRoot = await fs.realpath(path.resolve(rootPath));
      const realTarget = await resolveExistingRealPath(lexical.absPath);
      if (!containsPath(realRoot, realTarget)) {
        return { error: labels.outside };
      }
      return { absPath: lexical.absPath };
    } catch (e) {
      // The code lets a caller tell "no right to look" and "a dangling link"
      // from a path that lies outside (#641).
      return { error: e.message, code: e.code };
    }
  }

  /**
   * @param {string | null | undefined} workspaceRoot
   * @param {unknown} absPath
   */
  async function assertPathAccessibleInWorkspace(workspaceRoot, absPath) {
    return assertPathAccessibleInRoot(workspaceRoot, absPath, workspaceLabels());
  }

  /**
   * Waehlt die Wurzel fuer einen Tool-Pfad (Issue #61). Ohne Praefix ist das
   * der Arbeitsordner. Mit "skill:<name>/" ist es das Verzeichnis eines
   * eingeschalteten Skills.
   *
   * Only reading reaches a skill folder. A write to one fails with the place
   * a skill's data belongs to instead (#548), and a caller that passes no
   * `skillRoots` at all gets no skill paths, so a `skill:` path never lands
   * in the workspace as a file of that name.
   *
   * @param {string | null | undefined} workspaceRoot
   * @param {unknown} relativePath  Pfad wie vom Modell uebergeben.
   * @param {SkillRoot[] | undefined} [skillRoots]
   * @param {'read'|'write'} [access]
   */
  function resolveAccessRoot(workspaceRoot, relativePath, skillRoots, access = 'read') {
    const raw = typeof relativePath === 'string' ? relativePath.trim() : '';
    const parsed = parseSkillPath(raw);
    if (!parsed) {
      return { root: workspaceRoot, rel: raw, prefix: '', labels: WORKSPACE_TOOL_LABELS };
    }
    if (access === 'write') return { error: SKILL_FOLDER_READ_ONLY };
    if (!Array.isArray(skillRoots)) {
      return { error: 'Skill paths (skill:…) only work with the read tools.' };
    }
    const known = skillRoots.filter((entry) => entry && entry.name && entry.dir);
    if (known.length === 0) {
      return { error: 'No skill is switched on — there are no skill paths here.' };
    }
    const hit = known.find((entry) => entry.name === parsed.name);
    if (!hit) {
      const names = known.map((entry) => entry.name).join(', ');
      return { error: `Unknown skill: "${parsed.name}". Switched on: ${names}.` };
    }
    return {
      root: hit.dir,
      rel: parsed.rest,
      prefix: `${SKILL_PATH_PREFIX}${hit.name}/`,
      skillName: hit.name,
      labels: SKILL_LABELS,
    };
  }

  /**
   * An absolute path that lies in the folder of a switched-on skill, spelled
   * as `skill:<name>/…` (#427). Skills written for other agents locate their
   * own folder and then read `<dir>/assets/…` — a path the read tools would
   * otherwise refuse as outside the workspace. The folder is compared as
   * configured and by realpath, so a symlinked skills directory
   * (`~/.agents/skills` → `~/.claude/skills`) matches either spelling.
   *
   * Returns null when the path is not absolute, is already a skill path, lies
   * in the workspace (the workspace wins) or in no skill folder. Whether it
   * stays inside the folder is checked afterwards, like any skill path. The
   * workspace winning is about reading: a write into a global skill folder is
   * refused in `resolveToolPath` wherever the open folder is (#650).
   *
   * @param {string | null | undefined} workspaceRoot
   * @param {unknown} relativePath
   * @param {SkillRoot[] | undefined} skillRoots
   */
  async function skillPathForAbsolute(workspaceRoot, relativePath, skillRoots) {
    const raw = typeof relativePath === 'string' ? relativePath.trim() : '';
    if (!raw || !path.isAbsolute(raw) || parseSkillPath(raw)) return null;
    if (!Array.isArray(skillRoots) || skillRoots.length === 0) return null;
    const target = path.resolve(raw);
    if (typeof workspaceRoot === 'string' && workspaceRoot.trim() && containsPath(workspaceRoot, target)) {
      return null;
    }
    let realTarget;
    for (const entry of skillRoots) {
      if (!entry || !entry.name || typeof entry.dir !== 'string' || !entry.dir) continue;
      const roots = [path.resolve(entry.dir)];
      try {
        roots.push(await fs.realpath(roots[0]));
      } catch {
        /* a missing folder matches nothing; the lookup reports it */
      }
      if (realTarget === undefined) {
        try {
          realTarget = await resolveExistingRealPath(target);
        } catch {
          realTarget = null;
        }
      }
      for (const root of roots) {
        for (const candidate of [target, realTarget]) {
          if (!candidate || !containsPath(root, candidate)) continue;
          const rel = path.relative(root, candidate).split(path.sep).join('/');
          return formatSkillPath(entry.name, rel);
        }
      }
    }
    return null;
  }

  /**
   * A `skill:<name>/…` path spelled as the workspace path it stands for, when
   * `<name>` is a skill of the open folder (#1371): `.agents/skills/<name>/…`.
   * Null for every other path — a global or system skill stays read-only and
   * its `skill:` path is refused as before.
   *
   * With `skillRoots` (planning) the switched-on skill of that name has to be
   * the one in the open folder, so a system skill that shadows a workspace
   * folder of the same name is not written around. Without them (execution)
   * the folder has to exist.
   *
   * @param {string | null | undefined} workspaceRoot
   * @param {unknown} relativePath
   * @param {SkillRoot[] | undefined} skillRoots
   * @returns {Promise<string | null>}
   */
  async function workspaceSkillSpelling(workspaceRoot, relativePath, skillRoots) {
    if (typeof workspaceRoot !== 'string' || !workspaceRoot.trim()) return null;
    const parsed = parseSkillPath(typeof relativePath === 'string' ? relativePath : '');
    if (!parsed || !isValidSkillName(parsed.name)) return null;
    const dir = path.resolve(workspaceRoot, WORKSPACE_SKILLS_DIR, parsed.name);
    const hit = Array.isArray(skillRoots)
      ? skillRoots.find((entry) => entry && entry.name === parsed.name && typeof entry.dir === 'string' && entry.dir)
      : null;
    if (hit) {
      if (path.resolve(hit.dir) !== dir) return null;
    } else {
      try {
        if (!(await fs.stat(dir)).isDirectory()) return null;
      } catch {
        // No such skill in the open folder: the `skill:` path is refused as before.
        return null;
      }
    }
    return parsed.rest ? `${WORKSPACE_SKILLS_DIR}/${parsed.name}/${parsed.rest}` : `${WORKSPACE_SKILLS_DIR}/${parsed.name}`;
  }

  /**
   * True when a path lies in a global skill folder (#650), compared as given
   * and by realpath against each folder as configured and by realpath — the
   * same spellings `skillPathForAbsolute` matches. A global skill is switched
   * on in every project, so an open folder that contains it (the home folder,
   * `~/.agents`, …) does not turn its files into project files. Workspace
   * skills under `<workspace>/.agents/skills` are not in this list.
   */
  /**
   * macOS and Windows file systems ignore case by default, and `realpath`
   * only corrects the case of what exists: with `~/.snotra/skills` not
   * created yet, `.snotra/Skills/demo/SKILL.md` would pass a case-sensitive
   * comparison and create the global skill under its real name. A deny check
   * errs on the safe side, so it compares folded there (#650).
   */
  const foldCase = platform === 'darwin' || platform === 'win32'
    ? (/** @type {string} */ p) => p.normalize('NFC').toLowerCase()
    : (/** @type {string} */ p) => p;

  /**
   * @param {string} absPath
   */
  async function isInGlobalSkillRoot(absPath) {
    return isInAnyOf(globalSkillRoots, absPath);
  }

  /**
   * A global knowledge file or folder (#1319) — `~/.snotra/memory.md`, its
   * `AGENTS.md`, the rules folders: only `remember` writes there, with a card.
   *
   * @param {string} absPath
   */
  async function isGlobalKnowledgePath(absPath) {
    return isInAnyOf(globalKnowledgePaths, absPath);
  }

  const snotraHome = knowledgeCard && typeof homeDir === 'string' && homeDir ? path.resolve(homeDir, '.snotra') : null;
  const snotraKnowledge = snotraHome ? snotraKnowledgePaths(path, path.resolve(homeDir)) : [];

  /**
   * A write to a knowledge file under `~/.snotra` (#1495): resolved against
   * `~/.snotra` when a card approved exactly this path for the call, reported
   * as needing one otherwise — or null when the path is no such file. Judged
   * by the path as given: one that reaches ~/.snotra only through a link
   * elsewhere stays read-only, see `isGlobalKnowledgePath`.
   *
   * @param {string | null | undefined} workspaceRoot
   * @param {unknown} given  the path, `~` expanded
   * @param {unknown} approved
   * @returns {Promise<ResolvedToolPath | null>}
   */
  async function snotraKnowledgeWrite(workspaceRoot, given, approved) {
    if (!snotraHome || typeof given !== 'string' || !given || parseSkillPath(given)) return null;
    const base = typeof workspaceRoot === 'string' && workspaceRoot.trim() ? workspaceRoot : null;
    if (!path.isAbsolute(given) && !base) return null;
    const target = path.isAbsolute(given) ? path.resolve(given) : path.resolve(/** @type {string} */ (base), given);
    if (!containsPath(foldCase(snotraHome), foldCase(target)) || !(await isInAnyOf(snotraKnowledge, target))) return null;
    const rel = path.relative(snotraHome, target).split(path.sep).join('/');
    const kind = globalKnowledgeKind(`.snotra/${rel}`);
    if (!kind) return null;
    const ok = Array.isArray(approved) && approved.some((entry) => typeof entry === 'string' && path.resolve(entry) === target);
    if (!ok) return { error: GLOBAL_KNOWLEDGE_NEEDS_CARD, code: GLOBAL_KNOWLEDGE_CARD, absPath: target, knowledge: kind };
    // A link inside ~/.snotra must not carry the write elsewhere. Without the
    // folder there is no link below it either.
    let realRoot = null;
    try {
      realRoot = await fs.realpath(snotraHome);
    } catch {
      // ~/.snotra does not exist yet: nothing below it can be a link.
      realRoot = null;
    }
    if (realRoot) {
      let realTarget = target;
      try {
        realTarget = await resolveExistingRealPath(target);
      } catch (e) {
        return { error: e.message, code: e.code };
      }
      if (!containsPath(realRoot, realTarget)) return { error: `"${given}" leads outside ~/.snotra (symlink); nothing was written.` };
    }
    return {
      absPath: target,
      root: snotraHome,
      prefix: `${snotraHome.split(path.sep).join('/')}/`,
      skillName: null,
    };
  }

  /**
   * Whether a path is one of the given ones or lies inside one, compared as
   * given and by real path.
   *
   * @param {unknown} list
   * @param {string} absPath
   */
  async function isInAnyOf(list, absPath) {
    const roots = Array.isArray(list)
      ? list.filter((dir) => typeof dir === 'string' && dir)
      : [];
    if (roots.length === 0) return false;
    const target = path.resolve(absPath);
    /** @type {string | null} */
    let realTarget = null;
    try {
      realTarget = await resolveExistingRealPath(target);
    } catch {
      /* the lexical path, then */
    }
    for (const dir of roots) {
      const configured = path.resolve(dir);
      const spellings = [configured];
      try {
        // Through the nearest existing parent: a missing skills folder under a
        // symlinked `~/.snotra` still has its real spelling.
        spellings.push(await resolveExistingRealPath(configured));
      } catch {
        /* the folder as configured, then */
      }
      for (const root of spellings) {
        for (const candidate of [target, realTarget]) {
          if (candidate && containsPath(foldCase(root), foldCase(candidate))) return true;
        }
      }
    }
    return false;
  }

  /**
   * The root a path outside the open folder may use (#792, step 4): one the
   * user opened on a card, for reading or for writing. A file grant matches
   * exactly its one name, a folder grant everything inside it — compared as
   * given and by realpath, like the skill folders. Whether the path stays
   * inside is checked afterwards, against that root, like any path.
   *
   * @param {string} target  the absolute path the tool was given
   * @param {OutsideRoot[] | undefined} outsideRoots
   * @param {'read' | 'write'} access
   */
  async function outsideRootFor(target, outsideRoots, access) {
    const entries = (Array.isArray(outsideRoots) ? outsideRoots : [])
      .filter((entry) => entry && typeof entry.root === 'string' && path.isAbsolute(entry.root))
      .filter((entry) => access !== 'write' || entry.access === 'write');
    if (entries.length === 0) return null;
    let realTarget;
    try {
      realTarget = await resolveExistingRealPath(target);
    } catch {
      realTarget = null;
    }
    for (const entry of entries) {
      const roots = [path.resolve(entry.root)];
      try {
        const real = await fs.realpath(roots[0]);
        if (real !== roots[0]) roots.push(real);
      } catch {
        /* a missing folder matches only as given */
      }
      for (const root of roots) {
        for (const candidate of [target, realTarget]) {
          if (!candidate) continue;
          const hit = entry.only
            ? path.resolve(candidate) === path.join(root, entry.only)
            : containsPath(root, candidate);
          if (!hit) continue;
          // The path as the tool spelled it, relative to the root as granted.
          const rel = path.relative(roots[0], target);
          return { root: roots[0], rel: rel.startsWith('..') ? path.relative(root, candidate) : rel };
        }
      }
    }
    return null;
  }

  /**
   * @param {string | null | undefined} workspaceRoot
   * @param {unknown} relativePath
   * @param {PathOptions} [options]
   * @returns {Promise<ResolvedToolPath>}
   */
  async function resolveToolPath(workspaceRoot, relativePath, options = {}) {
    const access = options.access === 'write' ? 'write' : 'read';
    const expanded = expandHome(typeof relativePath === 'string' ? relativePath.trim() : relativePath);
    // A knowledge file under ~/.snotra (#1495): written only with the card
    // of this call, before any other root is looked at.
    if (access === 'write') {
      const knowledge = await snotraKnowledgeWrite(workspaceRoot, expanded, options.knowledgePaths);
      if (knowledge) return knowledge;
    }
    // A skill of the open folder is part of it (#1371): written through its
    // skill path, it lands in `.agents/skills/<name>/` like any other file there.
    const given = (access === 'write' && (await workspaceSkillSpelling(workspaceRoot, expanded, options.skillRoots))) || expanded;
    const asSkillPath = await skillPathForAbsolute(workspaceRoot, given, options.skillRoots);
    let chosen = resolveAccessRoot(
      workspaceRoot,
      asSkillPath || given,
      options.skillRoots,
      access
    );
    if (chosen.error !== undefined) return { error: chosen.error };
    let outside = false;
    if (!chosen.prefix && typeof workspaceRoot === 'string' && workspaceRoot.trim()) {
      const target = path.resolve(workspaceRoot, chosen.rel.length ? chosen.rel : '.');
      if (!containsPath(workspaceRoot, target)) {
        // Outside the open folder (#792, step 4): through a root the user
        // opened on a card, or reported as such, so that a card may offer it.
        const granted = await outsideRootFor(target, options.outsideRoots, access);
        if (!granted) return { error: chosen.labels.outside, code: OUTSIDE_WORKSPACE, absPath: target };
        // What a listing or search reports there reads as absolute paths, the
        // way the tool was given them — never as paths of the open folder.
        const prefix = `${granted.root.split(path.sep).join('/').replace(/\/$/, '')}/`;
        chosen = { root: granted.root, rel: granted.rel, prefix, labels: OUTSIDE_LABELS };
        outside = true;
      }
    }
    if (typeof chosen.root !== 'string') return { error: chosen.labels.missing };
    const lexical = resolvePathInRoot(chosen.root, chosen.rel, chosen.labels);
    if (lexical.error !== undefined) return lexical;
    const checked = await assertPathAccessibleInRoot(chosen.root, lexical.absPath, chosen.labels);
    if (checked.error !== undefined) return checked;
    // Read-only in every mode (#548), also where the open folder contains a
    // global skill folder and the path reaches it as a workspace path (#650).
    if (access === 'write' && (await isInGlobalSkillRoot(checked.absPath))) {
      return { error: SKILL_FOLDER_READ_ONLY };
    }
    // The same for the global knowledge files (#1319).
    if (access === 'write' && (await isGlobalKnowledgePath(checked.absPath))) {
      return { error: GLOBAL_KNOWLEDGE_READ_ONLY };
    }
    return {
      absPath: checked.absPath,
      root: path.resolve(chosen.root),
      prefix: chosen.prefix,
      skillName: chosen.skillName || null,
      ...(outside ? { outside: true } : {}),
    };
  }

  /**
   * The path of a write tool: the workspace, or a folder outside it the user
   * opened for writing on a card (#792). A `skill:` path fails with a clear
   * message instead of landing in the workspace as a file named "skill:…"
   * (#548), and so does a path into a global skill folder inside the
   * workspace (#650) — checked again here, at execution, not only when the
   * call was planned.
   *
   * @param {string | null | undefined} workspaceRoot
   * @param {unknown} relativePath
   * @param {PathOptions} [options]
   */
  async function resolveWorkspacePathForAccess(workspaceRoot, relativePath, options = {}) {
    return resolveToolPath(workspaceRoot, relativePath, { access: 'write', outsideRoots: options.outsideRoots, knowledgePaths: options.knowledgePaths });
  }

  /**
   * @param {ToolArgs} args
   * @param {string | null | undefined} workspaceRoot
   * @param {ToolOptions} [options]
   * @returns {Promise<string>}  JSON for the model.
   */
  async function runListDirectoryTool(args, workspaceRoot, options = {}) {
    const relArg = args.relative_path;
    const rel = typeof relArg === 'string' ? relArg : '';
    const { absPath, root, prefix, error } = await resolveToolPath(workspaceRoot, rel, options);
    if (error !== undefined) return JSON.stringify({ error });
    try {
      const st = await fs.stat(absPath);
      if (!st.isDirectory()) {
        return JSON.stringify({ error: 'Path is not a folder.' });
      }
      const entries = await fs.readdir(absPath, { withFileTypes: true });
      // Sensible Einträge (Issue #66) werden ausgelassen und nur gezählt.
      let omittedSensitive = 0;
      const isSensitiveEntry = (/** @type {string} */ name) => {
        if (!options.sensitivity) return false;
        const relEntry = path.relative(root, path.join(absPath, name)).split(path.sep).join('/');
        return options.sensitivity.isSensitivePath(`${prefix || ''}${relEntry}`);
      };
      const items = entries
        .filter((e) => !e.name.startsWith('.'))
        .filter((e) => {
          if (!isSensitiveEntry(e.name)) return true;
          omittedSensitive += 1;
          return false;
        })
        .map((e) => ({
          name: e.name,
          kind: e.isDirectory() ? 'directory' : 'file',
        }))
        .sort((a, b) => {
          if (a.kind !== b.kind) return a.kind === 'directory' ? -1 : 1;
          return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
        });
      const hidden = Math.max(0, items.length - LIST_DIRECTORY_MAX_ENTRIES);
      return JSON.stringify({
        relative_path: rel || '.',
        items: hidden > 0 ? items.slice(0, LIST_DIRECTORY_MAX_ENTRIES) : items,
        ...(hidden > 0
          ? { entries_shown: LIST_DIRECTORY_MAX_ENTRIES, entries_hidden: hidden, truncated: true }
          : {}),
        ...(omittedSensitive > 0 ? { omitted_sensitive: omittedSensitive } : {}),
      });
    } catch (e) {
      return JSON.stringify({ error: e.message });
    }
  }

  /**
   * A file for one of the model's read tools (#643): a regular file only —
   * a pipe, socket or device is refused instead of blocking a thread-pool
   * thread — and no more than MAX_READ_FILE_BYTES. Resolves to
   * `{ buffer, stats }` or `{ error }` in the tools' wording; `open` errors
   * (ENOENT, EACCES, …) are thrown.
   *
   * @param {string} absPath
   * @returns {Promise<{ buffer: Buffer, stats: import('fs').Stats, error?: undefined } | { error: string, buffer?: undefined, stats?: undefined }>}
   */
  async function readFileForTool(absPath) {
    const read = await readRegularFile(fs, absPath, { maxBytes: MAX_READ_FILE_BYTES });
    if (read.notFile) {
      return { error: read.stats.isDirectory() ? 'Path is a folder, not a file.' : NOT_A_REGULAR_FILE_ERROR };
    }
    if (read.tooLarge || !read.buffer) {
      return { error: `File too large (>${MAX_READ_FILE_BYTES} bytes). Choose a different file.` };
    }
    return { buffer: read.buffer, stats: read.stats };
  }

  /**
   * @param {ToolArgs} args
   * @param {string | null | undefined} workspaceRoot
   * @param {ToolOptions} [options]
   * @returns {Promise<string>}
   */
  async function runReadFileTextTool(args, workspaceRoot, options = {}) {
    const rel = typeof args.relative_path === 'string' ? args.relative_path.trim() : '';
    if (!rel) {
      return JSON.stringify({ error: 'relative_path is required.' });
    }
    let maxChars = Number.isFinite(args.max_characters) ? Math.floor(args.max_characters) : 32000;
    maxChars = Math.min(Math.max(1000, maxChars), 200000);
    const { absPath, error } = await resolveToolPath(workspaceRoot, rel, options);
    if (error !== undefined) return JSON.stringify({ error });
    try {
      const read = await readFileForTool(absPath);
      if (read.error !== undefined) return JSON.stringify({ error: read.error });
      let text = read.buffer.toString('utf8');
      const truncated = text.length > maxChars;
      if (truncated) {
        text = `${text.slice(0, maxChars)}\n… [truncated to ${maxChars} characters]`;
      }
      return JSON.stringify({
        relative_path: rel,
        size_bytes: read.stats.size,
        truncated,
        content: text,
      });
    } catch (e) {
      return JSON.stringify({ error: e.message });
    }
  }

  /**
   * The bytes of an image for `view_image` (#1478). The path goes the way of
   * `read_file_text` — `resolveToolPath`, so skill folders and what a card
   * opened outside the folder count, and a link out of them does not — and
   * the bytes then through the checks of `fs:readWorkspaceImage` (#244): the
   * type decided by the content, at most MAX_WORKSPACE_IMAGE_BYTES. An SVG is
   * refused: there is nothing to send a model but its source, and
   * `read_file_text` reads that.
   *
   * @param {string} relativePath
   * @param {string | null | undefined} workspaceRoot
   * @param {ToolOptions} [options]
   * @returns {Promise<{ error: string } | { buffer: Buffer, mime: string, size: number }>}
   */
  async function readImageForTool(relativePath, workspaceRoot, options = {}) {
    const rel = typeof relativePath === 'string' ? relativePath.trim() : '';
    if (!rel) return { error: 'relative_path is required.' };
    const { absPath, error } = await resolveToolPath(workspaceRoot, rel, options);
    if (error !== undefined) return { error };
    try {
      const read = await readRegularFile(fs, absPath, { maxBytes: MAX_WORKSPACE_IMAGE_BYTES });
      if (read.notFile) {
        return { error: read.stats.isDirectory() ? 'Path is a folder, not a file.' : NOT_A_REGULAR_FILE_ERROR };
      }
      if (read.tooLarge || !read.buffer) {
        return { error: `Image too large (more than ${MAX_WORKSPACE_IMAGE_BYTES / (1024 * 1024)} MB).` };
      }
      const mime = sniffImageMime(read.buffer.subarray(0, WORKSPACE_IMAGE_SNIFF_BYTES));
      if (mime === 'image/svg+xml') {
        return { error: 'SVG is a text format: read it with read_file_text, or render it to PNG first.' };
      }
      if (!mime) return { error: 'Not an image view_image can show: PNG, JPEG, GIF or WebP, recognised by the content.' };
      return { buffer: read.buffer, mime, size: read.stats.size };
    } catch (e) {
      return { error: e.message };
    }
  }

  /**
   * Nachladen der Anleitung eines eingeschalteten Skills (Issue #173).
   *
   * Im Systemprompt steht je Skill nur Name und Beschreibung; die `SKILL.md`
   * holt das Modell erst, wenn sie zur Aufgabe passt. Der Weg dorthin ist
   * derselbe wie bei jeder anderen Skill-Datei — `skill:<name>/SKILL.md` über
   * `resolveToolPath` —, damit Wurzel-Auflösung, Ausbruchsprüfung und
   * Freigabekarte genau einmal existieren.
   *
   * Zurück kommt nur der Anweisungsteil: Das Frontmatter hat das Modell in
   * Gestalt der Beschreibung bereits gesehen, und `name`/`description` noch
   * einmal mitzuschicken wäre genau die Dopplung, die dieses Issue abschafft.
   *
   * @param {ToolArgs} args
   * @param {string | null | undefined} workspaceRoot
   * @param {ToolOptions} [options]
   * @returns {Promise<string>}
   */
  async function runLoadSkillTool(args, workspaceRoot, options = {}) {
    const name = typeof args.name === 'string' ? args.name.trim() : '';
    if (!name) return JSON.stringify({ error: 'name is required.' });
    if (!isValidSkillName(name)) {
      return JSON.stringify({ error: `Not a valid skill name: "${name}".` });
    }
    const rel = formatSkillPath(name, SKILL_FILE);
    const { absPath, root, error } = await resolveToolPath(workspaceRoot, rel, options);
    if (error !== undefined) return JSON.stringify({ error });
    try {
      // The read tools' limit; a SKILL.md is a few kilobytes (#643).
      const read = await readFileForTool(absPath);
      if (read.error !== undefined) return JSON.stringify({ error: read.error });
      const raw = read.buffer.toString('utf8');
      const parsed = parseSkillDocument(raw);
      if (!parsed) {
        return JSON.stringify({ error: `${SKILL_FILE} of "${name}" has no YAML front matter.` });
      }
      const body = parsed.body.trim();
      if (!body) {
        return JSON.stringify({ error: `Skill "${name}" has no instructions.` });
      }
      const truncated = body.length > MAX_SKILL_BODY_CHARS;
      const instructions = truncated
        ? `${body.slice(0, MAX_SKILL_BODY_CHARS)}\n… [truncated to ${MAX_SKILL_BODY_CHARS} characters]`
        : body;
      // The folder travels with the instructions (#427): a skill that refers
      // to its own directory — "find your folder, then read assets/…" — gets
      // it without a search, and learns how the read tools reach it. A skill
      // of the open folder is part of it and is changed there (#1371); every
      // other skill folder is read-only (#548).
      const inWorkspace =
        typeof workspaceRoot === 'string' &&
        workspaceRoot.trim() !== '' &&
        containsPath(workspaceRoot, root);
      const access = inWorkspace
        ? 'It belongs to the open folder: change its files like any other file there, as ' +
          `"${WORKSPACE_SKILLS_DIR}/${name}/<path>". What the skill produces and wants to keep ` +
          `goes into "${SKILL_DATA_DIR}/" in the open folder.`
        : 'It is read-only: what the skill produces ' +
          `and wants to keep goes into "${SKILL_DATA_DIR}/" in the open folder.`;
      return JSON.stringify({
        skill: name,
        truncated,
        directory: root,
        files:
          `Files next to ${SKILL_FILE} are read with the read tools as ` +
          `"${formatSkillPath(name, '<path>')}"; an absolute path inside "directory" works the same. ` +
          `There is no need to search for this folder. ${access}`,
        instructions,
      });
    } catch (e) {
      return JSON.stringify({ error: e.message });
    }
  }

  /**
   * @param {ToolArgs} args
   * @param {string | null | undefined} workspaceRoot
   * @param {ToolOptions} [options]
   * @returns {Promise<string>}
   */
  async function runReadFileLinesTool(args, workspaceRoot, options = {}) {
    const rel = typeof args.relative_path === 'string' ? args.relative_path.trim() : '';
    if (!rel) {
      return JSON.stringify({ error: 'relative_path is required.' });
    }
    const hasLineRange = args.start_line !== undefined || args.end_line !== undefined;
    const hasByteRange = args.start_byte !== undefined || args.length !== undefined;
    if (hasLineRange && hasByteRange) {
      return JSON.stringify({
        error:
          'Give either a line range (start_line/end_line) or a byte range (start_byte/length) — not both.',
      });
    }
    /** @type {Record<string, number | undefined>} */
    const parsed = {};
    for (const name of ['start_line', 'end_line', 'start_byte', 'length']) {
      const { value, error } = readIntegerArg(args, name);
      if (error !== undefined) return JSON.stringify({ error });
      parsed[name] = value;
    }
    const { absPath, error } = await resolveToolPath(workspaceRoot, rel, options);
    if (error !== undefined) return JSON.stringify({ error });
    let buf;
    try {
      const read = await readFileForTool(absPath);
      if (read.error !== undefined) return JSON.stringify({ error: read.error });
      buf = read.buffer;
    } catch (e) {
      return JSON.stringify({ error: e.message });
    }
    const result = hasByteRange
      ? buildByteSliceResult(rel, buf, parsed.start_byte, parsed.length, MAX_READ_SLICE_CHARS)
      : buildLineSliceResult(
          rel,
          buf.toString('utf8'),
          parsed.start_line,
          parsed.end_line,
          MAX_READ_SLICE_CHARS
        );
    return JSON.stringify(result);
  }

  /**
   * Wiederherstellungskopie vor dem Überschreiben (Issue #66, Konzept §9):
   * Kopie der alten Fassung neben der Datei anlegen (Ursprungsname plus
   * Zeitstempel) und per shell.trashItem in den Papierkorb verschieben.
   * Liefert den Kopienamen oder `{ error }`; eine liegen gebliebene Kopie wird
   * entfernt, damit kein Duplikat im Arbeitsordner zurückbleibt.
   *
   * This process is not sandboxed, and the folder may be written by a
   * sandboxed run as well (#642). So the folder is checked by realpath, and
   * the copy is created exclusively under a name with a random part: an entry
   * already at that name — a symlink, dangling or not, included — fails with
   * EEXIST instead of being written through, and the next attempt takes a
   * fresh name.
   *
   * @param {string} absPath
   * @param {string} root
   * @param {(absPath: string) => Promise<void>} trashItem
   */
  async function createRecoveryCopy(absPath, root, trashItem) {
    const dir = path.dirname(absPath);
    let copyName = '';
    let copyPath = '';
    try {
      const realRoot = await fs.realpath(path.resolve(root));
      if (!containsPath(realRoot, await fs.realpath(dir))) {
        throw new Error(WORKSPACE_TOOL_LABELS.outside);
      }
      for (let attempt = 1; !copyPath; attempt += 1) {
        const stamp = now().toISOString().replace(/[:.]/g, '-');
        const name = `${path.basename(absPath)}.snotra-backup-${stamp}-${randomSuffix()}`;
        try {
          await fs.copyFile(absPath, path.join(dir, name), fsConstants.COPYFILE_EXCL);
          copyName = name;
          copyPath = path.join(dir, name);
        } catch (e) {
          if (e.code !== 'EEXIST' || attempt >= RECOVERY_COPY_NAME_ATTEMPTS) throw e;
        }
      }
    } catch (e) {
      return { error: `The recovery copy could not be created: ${e.message}` };
    }
    try {
      await trashItem(copyPath);
    } catch (e) {
      await fs.unlink(copyPath).catch(() => {});
      return { error: `The recovery copy could not be moved to the trash: ${e.message}` };
    }
    return { copyName };
  }

  /**
   * Schreibt eine Zieldatei atomar (Issue #75): der Inhalt landet erst in einer
   * temporären Datei im selben Ordner und wird dann per rename an die Stelle der
   * Zieldatei gesetzt. Eine bestehende Datei ist danach entweder vollständig
   * ersetzt oder unverändert — nie halb geschrieben (Abbruch, voller Datenträger,
   * I/O-Fehler). Die Dateirechte (mode) einer bestehenden Datei bleiben erhalten.
   * Schlägt ein Schritt fehl, wird die temporäre Datei wieder entfernt.
   *
   * An existing target is written at its real path (#642): the planner checked
   * and showed the real file, so `CLAUDE.md → AGENTS.md` changes `AGENTS.md`
   * and stays a link, instead of being replaced by a regular file. The real
   * path is checked against the real workspace root right here, the temporary
   * file is created next to it exclusively, and the rename retries Windows'
   * transient locks like every other atomic writer. A file that does not
   * exist yet is written into the real path of its folder, checked here
   * again as well.
   *
   * A hard link (`nlink > 1`) still loses its other names: they keep the old
   * content, because the rename puts a new file in place of this name.
   * Writing in place would keep them, but a crash midway would leave the
   * file half written — exactly what #75 rules out. Atomicity wins.
   *
   * @param {string} absPath
   * @param {string|Buffer} content  a string is written as UTF-8
   * @param {string} root  the workspace root the target must lie in
   */
  async function writeFileAtomic(absPath, content, root) {
    let target = absPath;
    /** @type {number | null} */
    let mode = null;
    try {
      const st = await fs.stat(absPath);
      if (st.isDirectory()) {
        throw new Error('Path is a folder, not a file.');
      }
      mode = st.mode & 0o7777;
      target = await fs.realpath(absPath);
    } catch (e) {
      if (e.code !== 'ENOENT') throw e;
    }
    const realRoot = await fs.realpath(path.resolve(root));
    if (mode === null) {
      // A new file: its folder was checked on the way in, but a run in the
      // sandbox may have swapped it for a link since. So the folder is
      // resolved and checked again here, and the file goes into the folder
      // that was checked.
      const realDir = await fs.realpath(path.dirname(absPath));
      target = path.join(realDir, path.basename(absPath));
    }
    if (!containsPath(realRoot, target)) throw new Error(WORKSPACE_TOOL_LABELS.outside);
    const suffix = `${process.pid.toString(36)}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    const tmpPath = path.join(path.dirname(target), `.${path.basename(target)}.snotra-tmp-${suffix}`);
    try {
      // `wx`: the temporary name is created, never opened — a link planted
      // there fails with EEXIST instead of being written through (#642).
      await fs.writeFile(tmpPath, content, { flag: 'wx' });
    } catch (e) {
      if (e.code !== 'EEXIST') await fs.unlink(tmpPath).catch(() => {});
      throw e;
    }
    try {
      if (mode !== null && typeof fs.chmod === 'function') {
        await fs.chmod(tmpPath, mode);
      }
      await renameWithRetry(fs, tmpPath, target, { platform });
    } catch (e) {
      await fs.unlink(tmpPath).catch(() => {});
      throw e;
    }
  }

  /**
   * Hands a finished write to `options.onWritten` (#348): the path, the
   * content before (a Buffer, null for a new file) and after. A listener that
   * throws must not turn a write that happened into a failed call.
   *
   * @param {ToolOptions | undefined} options
   * @param {object} written
   */
  function reportWritten(options, written) {
    if (typeof options?.onWritten !== 'function') return;
    try {
      options.onWritten(written);
    } catch (err) {
      console.warn('Recording a file change failed:', err?.message ?? err);
    }
  }

  /**
   * Without `options.recovery.trashItem` and without `allowUnrecoverable` an
   * existing file is not overwritten (`code: 'recovery_failed'`); the call has
   * to be approved again as `delete`. `options.onWritten` is called after the
   * write, see reportWritten.
   *
   * @param {ToolArgs} args
   * @param {string | null | undefined} workspaceRoot
   * @param {ToolOptions} [options]
   * @returns {Promise<string>}
   */
  async function runWriteFileTextTool(args, workspaceRoot, options = {}) {
    const rel = typeof args.relative_path === 'string' ? args.relative_path.trim() : '';
    if (!rel) {
      return JSON.stringify({ error: 'relative_path is required.' });
    }
    if (typeof args.content !== 'string') {
      return JSON.stringify({ error: 'content (text) is required.' });
    }
    const byteLength = Buffer.byteLength(args.content, 'utf8');
    if (byteLength > MAX_WRITE_FILE_BYTES) {
      return JSON.stringify({
        error: `Content too large (>${MAX_WRITE_FILE_BYTES} bytes). Split it into smaller parts.`,
      });
    }
    return JSON.stringify(await writeFileForTool(rel, args.content, byteLength, workspaceRoot, options));
  }

  /**
   * Writes a file a tool produced elsewhere — an image from `generate_image`
   * (#85) — the same way `write_file_text` writes text: inside the workspace,
   * atomically, with a recovery copy of a file it replaces, reported to the
   * change recorder. The caller checks size and type; here only the bytes
   * count.
   *
   * @param {unknown} relativePath
   * @param {Buffer} bytes
   * @param {string | null | undefined} workspaceRoot
   * @param {ToolOptions} [options]  as for runWriteFileTextTool
   * @returns {Promise<WriteResult>} the result fields, or `{ error, code? }`
   */
  async function writeBinaryFileForTool(relativePath, bytes, workspaceRoot, options = {}) {
    const rel = typeof relativePath === 'string' ? relativePath.trim() : '';
    if (!rel) return { error: 'relative_path is required.' };
    if (!Buffer.isBuffer(bytes)) return { error: 'No content to write.' };
    return writeFileForTool(rel, bytes, bytes.length, workspaceRoot, options);
  }

  /**
   * The part of a write both tools share; returns the result as an object.
   *
   * @param {string} rel
   * @param {string | Buffer} content
   * @param {number} byteLength
   * @param {string | null | undefined} workspaceRoot
   * @param {ToolOptions} [options]
   * @returns {Promise<WriteResult>}
   */
  async function writeFileForTool(rel, content, byteLength, workspaceRoot, options = {}) {
    const { absPath, root, error } = await resolveWorkspacePathForAccess(workspaceRoot, rel, options);
    if (error !== undefined) return { error };
    if (path.resolve(absPath) === path.resolve(root)) {
      return { error: 'The project folder itself cannot be written as a file.' };
    }
    const recovery = options.recovery || null;
    try {
      let existed = false;
      try {
        const st = await fs.stat(absPath);
        if (st.isDirectory()) {
          return { error: 'Path is a folder, not a file.' };
        }
        // Copying a pipe for the recovery copy would block until a writer
        // comes (#643), so only a regular file is overwritten.
        if (!st.isFile()) {
          return {
            error: 'Not a regular file (a pipe, socket or device). Only regular files can be overwritten.',
          };
        }
        existed = true;
      } catch {
        existed = false;
      }
      // The old content, for "Show changes" (#348) — read before anything
      // is touched, and only within the read limit; above it, the size says
      // why there is no diff.
      /** @type {Buffer | null} */
      let before = null;
      /** @type {number | null} */
      let beforeBytes = null;
      if (existed && typeof options.onWritten === 'function') {
        const previous = await readRegularFile(fs, absPath, { maxBytes: MAX_READ_FILE_BYTES }).catch(() => null);
        if (previous?.buffer) before = previous.buffer;
        else if (previous?.tooLarge) beforeBytes = previous.stats.size;
      }
      /** @type {string | null} */
      let recoveryCopy = null;
      if (existed && recovery) {
        if (typeof recovery.trashItem === 'function') {
          const copy = await createRecoveryCopy(absPath, root, recovery.trashItem);
          if (copy.error !== undefined) {
            if (recovery.allowUnrecoverable !== true) {
              return { error: copy.error, code: 'recovery_failed' };
            }
          } else {
            recoveryCopy = copy.copyName;
          }
        } else if (recovery.allowUnrecoverable !== true) {
          return {
            error: 'No trash is available; overwriting without a recovery copy needs its own approval.',
            code: 'recovery_failed',
          };
        }
      }
      // Checked again right before the folders are created: `mkdir -p`
      // follows a link a run may have put in the way since the plan (#642).
      const checked = await assertPathAccessibleInWorkspace(root, absPath);
      if (checked.error) return { error: checked.error };
      await fs.mkdir(path.dirname(absPath), { recursive: true });
      await writeFileAtomic(absPath, content, root);
      reportWritten(options, { relativePath: rel, absPath, before, beforeBytes, after: content });
      return {
        relative_path: rel,
        created: !existed,
        overwritten: existed,
        bytes_written: byteLength,
        ...(recoveryCopy ? { recovery_copy_in_trash: recoveryCopy } : {}),
      };
    } catch (e) {
      return { error: e.message };
    }
  }

  /**
   * Reads a file an edit tool is about to change (#645): a regular file only
   * (#643), within the read limit, and UTF-8 text without NUL. Anything else
   * would be re-encoded on the way back — every invalid byte turned into
   * U+FFFD, in lines the model never touched — so it is refused and the file
   * stays as it is. The original bytes come along for a rollback.
   *
   * @param {string} absPath
   * @returns {Promise<{ text: string, buffer: Buffer, error?: undefined } | { error: string, text?: undefined, buffer?: undefined }>}
   */
  async function readFileForEdit(absPath) {
    const read = await readRegularFile(fs, absPath, { maxBytes: MAX_READ_FILE_BYTES });
    if (read.notFile) {
      return { error: read.stats.isDirectory() ? 'Path is a folder, not a file.' : NOT_A_REGULAR_FILE_ERROR };
    }
    if (read.tooLarge || !read.buffer) {
      return { error: `File too large (>${MAX_READ_FILE_BYTES} bytes). Choose a different file.` };
    }
    if (read.buffer.includes(0)) {
      return {
        error:
          'The file contains NUL bytes — it is binary, or text in an encoding such as UTF-16. ' +
          'Only UTF-8 text can be edited; the file was left unchanged.',
      };
    }
    try {
      return { text: UTF8_EDIT_DECODER.decode(read.buffer), buffer: read.buffer };
    } catch {
      return {
        error:
          'The file is not valid UTF-8 — it may use Latin-1, Windows-1252 or another legacy encoding. ' +
          'Only UTF-8 text can be edited; the file was left unchanged.',
      };
    }
  }

  /**
   * @param {ToolArgs} args
   * @param {string | null | undefined} workspaceRoot
   * @param {ToolOptions} [options]
   * @returns {Promise<string>}
   */
  async function runEditFileTool(args, workspaceRoot, options = {}) {
    const rel = typeof args.relative_path === 'string' ? args.relative_path.trim() : '';
    if (!rel) {
      return JSON.stringify({ error: 'relative_path is required.' });
    }
    if (typeof args.old_string !== 'string' || !args.old_string.length) {
      return JSON.stringify({ error: 'old_string (non-empty text) is required.' });
    }
    if (typeof args.new_string !== 'string') {
      return JSON.stringify({ error: 'new_string (text, may be empty) is required.' });
    }
    if (args.old_string === args.new_string) {
      return JSON.stringify({ error: 'old_string and new_string must differ.' });
    }
    const { absPath, root, error } = await resolveWorkspacePathForAccess(workspaceRoot, rel, options);
    if (error !== undefined) return JSON.stringify({ error });
    try {
      const original = await readFileForEdit(absPath);
      if (original.error !== undefined) return JSON.stringify({ error: original.error });
      const { text } = original;
      const applied = applyEditsToText(
        text,
        [{ old_string: args.old_string, new_string: args.new_string, replace_all: args.replace_all }],
        { single: true }
      );
      if (applied.error !== undefined) return JSON.stringify({ error: applied.error });
      const byteLength = Buffer.byteLength(applied.text, 'utf8');
      if (byteLength > MAX_WRITE_FILE_BYTES) {
        return JSON.stringify({
          error: `Content too large (>${MAX_WRITE_FILE_BYTES} bytes). Split it into smaller parts.`,
        });
      }
      await writeFileAtomic(absPath, applied.text, root);
      reportWritten(options, { relativePath: rel, absPath, before: original.buffer, after: applied.text });
      return JSON.stringify({
        relative_path: rel,
        replacements: applied.replacements,
        first_changed_line: text.slice(0, applied.firstChangedIndex).split(/\r\n|\r|\n/).length,
        bytes_written: byteLength,
      });
    } catch (e) {
      return JSON.stringify({ error: e.message });
    }
  }

  /**
   * apply_patch, Modus `edits`: mehrere Ersetzungen in einer Datei. Erst wenn alle
   * Schritte durchlaufen, wird einmal geschrieben — schlägt einer fehl, bleibt die
   * Datei unverändert.
   *
   * @param {ToolArgs} args
   * @param {string | null | undefined} workspaceRoot
   * @param {ToolOptions} [options]
   * @returns {Promise<string>}
   */
  async function runApplyEditsMode(args, workspaceRoot, options = {}) {
    const rel = typeof args.relative_path === 'string' ? args.relative_path.trim() : '';
    if (!rel) {
      return JSON.stringify({ error: 'relative_path is required.' });
    }
    if (!Array.isArray(args.edits) || args.edits.length === 0) {
      return JSON.stringify({ error: 'edits must be a non-empty list of replacements.' });
    }
    if (args.edits.length > PATCH_MAX_EDITS) {
      return JSON.stringify({
        error: `Too many steps in edits (${args.edits.length} > ${PATCH_MAX_EDITS}). Split them across several calls.`,
      });
    }
    const { absPath, root, error } = await resolveWorkspacePathForAccess(workspaceRoot, rel, options);
    if (error !== undefined) return JSON.stringify({ error });
    try {
      const original = await readFileForEdit(absPath);
      if (original.error !== undefined) return JSON.stringify({ error: original.error });
      const { text } = original;
      const applied = applyEditsToText(text, args.edits);
      if (applied.error !== undefined) return JSON.stringify({ error: applied.error });
      const byteLength = Buffer.byteLength(applied.text, 'utf8');
      if (byteLength > MAX_WRITE_FILE_BYTES) {
        return JSON.stringify({
          error: `Content too large (>${MAX_WRITE_FILE_BYTES} bytes). Split it into smaller parts.`,
        });
      }
      await writeFileAtomic(absPath, applied.text, root);
      reportWritten(options, { relativePath: rel, absPath, before: original.buffer, after: applied.text });
      return JSON.stringify({
        mode: 'edits',
        relative_path: rel,
        edits_applied: args.edits.length,
        replacements: applied.replacements,
        first_changed_line: text.slice(0, applied.firstChangedIndex).split(/\r\n|\r|\n/).length,
        bytes_written: byteLength,
      });
    } catch (e) {
      return JSON.stringify({ error: e.message });
    }
  }

  /**
   * Stellt nach einem fehlgeschlagenen Schreibvorgang die Ausgangsinhalte wieder her.
   *
   * It writes back the original bytes, not the decoded text (#645).
   *
   * @param {PlannedPatchFile[]} written
   */
  async function rollbackPatchedFiles(written) {
    /** @type {string[]} */
    const failed = [];
    for (const entry of written) {
      try {
        await writeFileAtomic(entry.absPath, entry.original, entry.root);
      } catch {
        failed.push(entry.relativePath);
      }
    }
    return failed;
  }

  /**
   * What makes two spellings one file (#647): device and inode, read as
   * bigint because a Windows file ID does not fit a double. Where a file
   * system reports no inode, the real path stands in.
   *
   * @param {string} absPath
   */
  async function fileIdentity(absPath) {
    const st = await fs.stat(absPath, { bigint: true });
    if (st.ino !== 0n) return `${st.dev}:${st.ino}`;
    return fs.realpath(absPath);
  }

  /**
   * apply_patch, Modus `patch`: ein unified diff über eine oder mehrere Dateien.
   * Phase 1 prüft alles und berechnet die neuen Inhalte im Speicher, Phase 2
   * schreibt sie; scheitert ein Schreibvorgang, werden die bereits geschriebenen
   * Dateien auf ihren Ausgangsinhalt zurückgesetzt. Atomar ist jede einzelne
   * Datei (writeFileAtomic), nicht der Satz — ein Prozessabbruch zwischen zwei
   * Dateien hinterlässt einen teilweise angewendeten Patch (Issue #75).
   *
   * @param {ToolArgs} args
   * @param {string | null | undefined} workspaceRoot
   * @param {ToolOptions} [options]
   * @returns {Promise<string>}
   */
  async function runApplyDiffMode(args, workspaceRoot, options = {}) {
    if (typeof args.patch !== 'string' || !args.patch.trim()) {
      return JSON.stringify({ error: 'patch (a unified diff as text) is required.' });
    }
    if (Buffer.byteLength(args.patch, 'utf8') > MAX_WRITE_FILE_BYTES) {
      return JSON.stringify({
        error: `Patch too large (>${MAX_WRITE_FILE_BYTES} bytes). Split it into smaller patches.`,
      });
    }
    const parsed = parseUnifiedDiff(args.patch);
    if (parsed.error !== undefined) return JSON.stringify({ error: parsed.error });

    const relArg = typeof args.relative_path === 'string' ? args.relative_path.trim() : '';
    if (relArg && !parsed.files.some((file) => file.relativePath === relArg)) {
      return JSON.stringify({
        error:
          `relative_path ("${relArg}") does not appear in the patch. In patch mode the paths come from the ` +
          `"+++" header lines: ${parsed.files.map((file) => file.relativePath).join(', ')}.`,
      });
    }

    /** @type {PlannedPatchFile[]} */
    const planned = [];
    for (const file of parsed.files) {
      const resolved = await resolveWorkspacePathForAccess(workspaceRoot, file.relativePath, options);
      if (resolved.error !== undefined) {
        return JSON.stringify({ error: `"${file.relativePath}": ${resolved.error}` });
      }
      let original;
      /** @type {string | undefined} */
      let identity;
      try {
        original = await readFileForEdit(resolved.absPath);
        if (original.error === undefined) identity = await fileIdentity(resolved.absPath);
      } catch (e) {
        if (e.code === 'ENOENT') {
          return JSON.stringify({
            error:
              `"${file.relativePath}" does not exist — apply_patch only changes existing files. ` +
              `Create new files with write_file_text.`,
          });
        }
        return JSON.stringify({ error: `"${file.relativePath}": ${e.message}` });
      }
      if (original.error !== undefined) return JSON.stringify({ error: `"${file.relativePath}": ${original.error}` });
      // The header paths are compared lexically by the parser; `src/app.js`
      // and `src/../src/app.js` (or `src/App.js` on a case-insensitive disk)
      // are still one file, and the second write would drop the first (#647).
      const twin = planned.find((entry) => entry.identity === identity);
      if (twin) {
        return JSON.stringify({
          error:
            `"${file.relativePath}" appears more than once in the patch (also as "${twin.relativePath}") — ` +
            `put all hunks for one file into a single file section.`,
        });
      }
      const source = splitTextForPatch(original.text);
      const applied = applyHunksToLines(source, file.hunks, file.relativePath, source.eol);
      if (applied.error !== undefined) return JSON.stringify({ error: applied.error });
      const updated = joinPatchLines(
        applied,
        resolveTrailingNewline(file.hunks, source.endsWithNewline),
        source.eol,
        source.bom
      );
      const byteLength = Buffer.byteLength(updated, 'utf8');
      if (byteLength > MAX_WRITE_FILE_BYTES) {
        return JSON.stringify({
          error: `"${file.relativePath}": Content too large (>${MAX_WRITE_FILE_BYTES} bytes). Split it into smaller parts.`,
        });
      }
      planned.push({
        relativePath: file.relativePath,
        absPath: resolved.absPath,
        root: resolved.root,
        identity,
        original: original.buffer,
        updated,
        byteLength,
        hunks: file.hunks.length,
        offsets: applied.offsets,
      });
    }

    /** @type {PlannedPatchFile[]} */
    const written = [];
    for (const entry of planned) {
      try {
        await writeFileAtomic(entry.absPath, entry.updated, entry.root);
        written.push(entry);
      } catch (e) {
        const failed = await rollbackPatchedFiles(written);
        let note = written.length
          ? ' The files already written were restored.'
          : ' Nothing was changed.';
        if (failed.length) {
          note = ` Warning: the rollback is incomplete — not restored: ${failed.join(', ')}.`;
        }
        return JSON.stringify({ error: `"${entry.relativePath}": ${e.message}.${note}` });
      }
    }

    // Reported only once every file is written: a rollback leaves nothing
    // to show.
    for (const entry of planned) {
      reportWritten(options, {
        relativePath: entry.relativePath,
        absPath: entry.absPath,
        before: entry.original,
        after: entry.updated,
      });
    }
    return JSON.stringify({
      mode: 'unified_diff',
      files_changed: planned.length,
      hunks_applied: planned.reduce((sum, entry) => sum + entry.hunks, 0),
      files: planned.map((entry) => ({
        relative_path: entry.relativePath,
        hunks_applied: entry.hunks,
        // Nur melden, wenn ein Hunk versetzt zur Kopfzeile gegriffen hat.
        ...(entry.offsets.some((value) => value !== 0 && value !== null) ? { line_offsets: entry.offsets } : {}),
        bytes_written: entry.byteLength,
      })),
    });
  }

  /**
   * Zielpfade eines apply_patch-Aufrufs, ohne etwas zu schreiben (Issue #66):
   * im edits-Modus relative_path, im patch-Modus alle "+++"-Kopfzeilen. Der
   * Planer prüft damit jedes Ziel vor der Ausführung. Bei nicht parsebarem
   * Patch kommt `{ error }` zurück, damit die Ablehnung den Grund nennt.
   *
   * @param {ToolArgs | null | undefined} args
   */
  function listApplyPatchTargets(args) {
    const hasEdits = args?.edits !== undefined && args?.edits !== null;
    const hasPatch = args?.patch !== undefined && args?.patch !== null;
    if (hasPatch && !hasEdits) {
      if (typeof args.patch !== 'string' || !args.patch.trim()) {
        return { error: 'patch (a unified diff as text) is required.' };
      }
      const parsed = parseUnifiedDiff(args.patch);
      if (parsed.error !== undefined) return { error: parsed.error };
      return parsed.files.map((file) => file.relativePath);
    }
    const rel = typeof args?.relative_path === 'string' ? args.relative_path.trim() : '';
    return rel ? [rel] : [];
  }

  /**
   * @param {ToolArgs} args
   * @param {string | null | undefined} workspaceRoot
   * @param {ToolOptions} [options]
   * @returns {Promise<string>}
   */
  async function runApplyPatchTool(args, workspaceRoot, options = {}) {
    const hasEdits = args.edits !== undefined && args.edits !== null;
    const hasPatch = args.patch !== undefined && args.patch !== null;
    if (hasEdits && hasPatch) {
      return JSON.stringify({
        error:
          'Give either edits (several replacements in one file) or patch (a unified diff) — not both.',
      });
    }
    if (!hasEdits && !hasPatch) {
      return JSON.stringify({
        error: 'Either edits (a list of replacements) or patch (a unified diff as text) is required.',
      });
    }
    return hasEdits ? runApplyEditsMode(args, workspaceRoot, options) : runApplyDiffMode(args, workspaceRoot, options);
  }

  /** Compiled `.gitignore` files by real path (#644), see loadGitignoreMatcher. */
  const GITIGNORE_CACHE_ENTRIES = 4;
  /** @type {Map<string, { buffer: Buffer, compiled: ReturnType<typeof compileGitignore>, exhausted: boolean }>} */
  const gitignoreCache = new Map();

  /**
   * The root's `.gitignore`, read like any other file of the folder (#643):
   * a regular file whose realpath stays inside the root, at most
   * GITIGNORE_MAX_BYTES. A FIFO used to hang every listing, a symlink to
   * `/dev/zero` read half a gigabyte, and one out of the folder was followed.
   * Anything else counts as no `.gitignore`.
   *
   * The compiled rules are kept per real path while the file's bytes stay the
   * same (#644): every `@` list, find, search and tree call used to compile
   * the file again and spend its whole matching budget again. A file that
   * used the budget up once stays switched off until it changes. The bytes
   * are compared rather than size and mtime, which on HFS+ or FAT is only
   * exact to the second.
   *
   * @param {string} root
   */
  async function loadGitignoreMatcher(root) {
    try {
      const realRoot = await fs.realpath(root);
      const realTarget = await fs.realpath(path.join(root, '.gitignore'));
      if (!containsPath(realRoot, realTarget)) return null;
      const read = await readRegularFile(fs, realTarget, { maxBytes: GITIGNORE_MAX_BYTES });
      if (!read.buffer) return null;
      let entry = gitignoreCache.get(realTarget);
      if (!entry || !entry.buffer.equals(read.buffer)) {
        entry = { buffer: read.buffer, compiled: compileGitignore(read.buffer.toString('utf8')), exhausted: false };
      }
      // Most recently used last; the oldest goes once there are too many.
      gitignoreCache.delete(realTarget);
      gitignoreCache.set(realTarget, entry);
      if (gitignoreCache.size > GITIGNORE_CACHE_ENTRIES) {
        const oldest = gitignoreCache.keys().next().value;
        if (oldest !== undefined) gitignoreCache.delete(oldest);
      }
      if (!entry.compiled || entry.exhausted) return null;
      return entry.compiled.matcher({
        onExhausted: () => {
          entry.exhausted = true;
        },
      });
    } catch {
      return null; // keine lesbare .gitignore — nichts auszuschließen
    }
  }

  /**
   * Liest einen Ordner mit den gemeinsamen Regeln von search_in_files, find_files und
   * list_directory_tree: .git und (ohne includeHidden) Punkt-Einträge überspringen,
   * .gitignore des Projektroots anwenden, Symlinks nicht verfolgen (an Dirents weder
   * isFile noch isDirectory). Sortiert Dateien vor Ordnern, dann nach Name.
   *
   * @param {string} dirAbs
   * @param {WalkOptions} walkOptions
   * @returns {Promise<WorkspaceEntry[]>}
   */
  async function readWorkspaceEntries(dirAbs, { root, includeHidden, isIgnored, sensitivity, prefix = '', omitted }) {
    let dirents;
    try {
      dirents = await fs.readdir(dirAbs, { withFileTypes: true });
    } catch {
      return [];
    }
    /** @type {WorkspaceEntry[]} */
    const entries = [];
    for (const dirent of dirents) {
      if (dirent.name === '.git') continue;
      if (!includeHidden && dirent.name.startsWith('.')) continue;
      const isDirectory = dirent.isDirectory();
      if (!isDirectory && !dirent.isFile()) continue;
      const absPath = path.join(dirAbs, dirent.name);
      const relPath = path.relative(root, absPath).split(path.sep).join('/');
      if (isIgnored && isIgnored(relPath, isDirectory)) continue;
      // Breite Auflistungen lassen sensible Einträge weg und melden nur die
      // Anzahl (Issue #66, Konzept §2/§4); ein gezielter Zugriff darauf
      // durchläuft später die Policy.
      if (sensitivity && sensitivity.isSensitivePath(`${prefix}${relPath}`)) {
        if (omitted) omitted.count += 1;
        continue;
      }
      entries.push({ name: dirent.name, absPath, relPath, isDirectory });
    }
    entries.sort((a, b) => {
      if (a.isDirectory !== b.isDirectory) return a.isDirectory ? 1 : -1;
      return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
    });
    return entries;
  }

  /**
   * @param {ToolArgs} args
   * @param {string | null | undefined} workspaceRoot
   * @param {ToolOptions} [options]
   * @returns {Promise<string>}
   */
  async function runSearchInFilesTool(args, workspaceRoot, options = {}) {
    const query = typeof args.query === 'string' ? args.query : '';
    if (!query) {
      return JSON.stringify({ error: 'query is required.' });
    }
    const isRegex = args.is_regex === true;
    const pattern = isRegex ? query : escapeRegExpLiteral(query);
    const flags = args.case_sensitive === true ? '' : 'i';
    if (isRegex) {
      // Bekannte ReDoS-Muster und überlange Ausdrücke vor jeder Ausführung ablehnen.
      const complexityError = validateRegexPattern(query, { maxChars: SEARCH_MAX_PATTERN_CHARS });
      if (complexityError) return JSON.stringify({ error: complexityError });
    }
    /** @type {RegExp} */
    let matcher;
    try {
      matcher = new RegExp(pattern, flags);
    } catch (e) {
      // V8's SyntaxError already reads "Invalid regular expression: /…/: …".
      return JSON.stringify({ error: e.message });
    }
    let contextLines = Number.isFinite(args.context_lines)
      ? Math.floor(args.context_lines)
      : SEARCH_DEFAULT_CONTEXT_LINES;
    contextLines = Math.min(Math.max(0, contextLines), SEARCH_MAX_CONTEXT_LINES);
    let maxResults = Number.isFinite(args.max_results)
      ? Math.floor(args.max_results)
      : SEARCH_DEFAULT_MAX_RESULTS;
    maxResults = Math.min(Math.max(1, maxResults), SEARCH_MAX_RESULTS);
    const includeHidden = args.include_hidden === true;
    const include =
      typeof args.include === 'string' && args.include.trim()
        ? compileGlob(args.include.trim())
        : null;
    const exclude =
      typeof args.exclude === 'string' && args.exclude.trim()
        ? compileGlob(args.exclude.trim())
        : null;
    // Stop ends the search between two entries, and ends a regex at once by
    // terminating its worker (#644) — not seconds later.
    const { abortSignal } = options;
    const isAborted = () => Boolean(abortSignal && abortSignal.aborted);

    const rel = typeof args.relative_path === 'string' ? args.relative_path.trim() : '';
    const { absPath, root, prefix, error } = await resolveToolPath(workspaceRoot, rel, options);
    if (error !== undefined) return JSON.stringify({ error });

    const omitted = { count: 0 };
    const walkOptions = {
      root,
      includeHidden,
      isIgnored: await loadGitignoreMatcher(root),
      sensitivity: options.sensitivity,
      prefix,
      omitted,
    };
    const matchOptions = {
      contextLines,
      matchLineChars: SEARCH_MAX_MATCH_LINE_CHARS,
      clipChars: SEARCH_MAX_LINE_CHARS,
    };
    // Wörtliche Suchen sind linear und laufen im Main-Thread. Reguläre Ausdrücke
    // vom Modell laufen in einem Worker mit hartem Zeitbudget, damit
    // katastrophales Backtracking die App nicht einfrieren kann (Issue #69).
    // Assigned in `matchText`, so the type is stated on the initial value too.
    let regexWorker = /** @type {ReturnType<typeof createRegexSearchWorker> | null} */ (null);
    /**
     * @param {string} text
     * @param {number} maxMatches
     */
    function matchText(text, maxMatches) {
      if (!isRegex) return collectLineMatches(text, matcher, { ...matchOptions, maxMatches });
      if (!regexWorker) {
        regexWorker = createRegexSearchWorker({
          pattern,
          flags,
          options: matchOptions,
          timeBudgetMs: REGEX_SEARCH_TIME_BUDGET_MS,
        });
      }
      return regexWorker.search(text, maxMatches);
    }

    const state = {
      /** @type {Array<import('./search-line-matcher').LineMatch & { file: string }>} */
      matches: [],
      outputChars: 0,
      filesScanned: 0,
      filesVisited: 0,
      matchLimitReached: false,
      outputLimitReached: false,
      scanLimitReached: false,
    };
    const done = () =>
      state.matchLimitReached || state.outputLimitReached || state.scanLimitReached || isAborted();
    // Erzeugte Pfade tragen die Wurzel mit: aus einem Skill-Ordner kommen sie
    // als "skill:<name>/…" zurück und sind damit direkt wieder aufrufbar.
    const toRelPosix = (/** @type {string} */ abs) => `${prefix}${path.relative(root, abs).split(path.sep).join('/')}`;
    // Trefferzeile samt Kontext, wie sie das Modell sehen würde.
    const matchLineText = (/** @type {import('./search-line-matcher').LineMatch} */ m) => [...(m.before || []), m.text, ...(m.after || [])].join('\n');

    /**
     * @param {string} fileAbs
     */
    async function scanFile(fileAbs) {
      if (state.filesVisited >= MAX_SEARCH_SCANNED_FILES) {
        state.scanLimitReached = true;
        return;
      }
      state.filesVisited += 1;
      // Too large, or no regular file (any more): skipped like a binary file.
      // A pipe is never opened, so it cannot stall the search (#643).
      let read;
      try {
        read = await readRegularFile(fs, fileAbs, { maxBytes: MAX_READ_FILE_BYTES });
      } catch {
        return;
      }
      if (!read.buffer || isBinaryBuffer(read.buffer)) return;
      state.filesScanned += 1;
      const relFile = toRelPosix(fileAbs);
      const found = await matchText(read.buffer.toString('utf8'), maxResults - state.matches.length);
      for (const m of found) {
        // Trefferzeilen mit erkennbaren Zugangsdaten werden ausgelassen statt
        // pro Treffer erfragt (Konzept §4); die Ausgabe meldet die Auslassung.
        if (options.sensitivity && options.sensitivity.isSensitiveLine(matchLineText(m))) {
          omitted.count += 1;
          continue;
        }
        const match = { file: relFile, ...m };
        // Measured as it will be sent, escapes and separator included (#644).
        const chars = JSON.stringify(match).length + 1;
        if (state.matches.length > 0 && state.outputChars + chars > SEARCH_MAX_OUTPUT_CHARS) {
          state.outputLimitReached = true;
          return;
        }
        state.outputChars += chars;
        state.matches.push(match);
      }
      if (state.matches.length >= maxResults) state.matchLimitReached = true;
    }

    /** @param {string} dirAbs */
    async function walk(dirAbs) {
      for (const entry of await readWorkspaceEntries(dirAbs, walkOptions)) {
        if (done()) return;
        if (exclude && exclude.test(entry.relPath)) continue;
        if (entry.isDirectory) {
          await walk(entry.absPath);
          continue;
        }
        if (include && !include.test(entry.relPath)) continue;
        await scanFile(entry.absPath);
      }
    }

    const onAbort = () => {
      if (regexWorker) regexWorker.terminate();
    };
    if (abortSignal) abortSignal.addEventListener('abort', onAbort, { once: true });
    const cancelled = () =>
      JSON.stringify({
        error: 'The search was cancelled.',
        aborted: true,
        matches: state.matches,
        files_scanned: state.filesScanned,
      });
    try {
      if (isAborted()) return cancelled();
      const st = await fs.stat(absPath);
      if (st.isDirectory()) {
        await walk(absPath);
      } else if (!st.isFile()) {
        // A pipe, socket or device as the search target (#643).
        return JSON.stringify({ error: NOT_A_REGULAR_FILE_ERROR });
      } else if (options.sensitivity && options.sensitivity.isSensitivePath(toRelPosix(absPath))) {
        // Einzelne sensible Datei als Suchziel: gezielter Zugriff, den der Planer
        // bereits als read-sensitive eingestuft hat — hier nur zur Sicherheit.
        omitted.count += 1;
      } else {
        await scanFile(absPath);
      }
      if (isAborted()) return cancelled();
    } catch (e) {
      // Terminating the worker on Stop rejects the search in flight.
      if (isAborted()) return cancelled();
      if (e instanceof RegexSearchTimeoutError) {
        // Bisherige Treffer mitgeben — das Modell kann damit oft schon arbeiten.
        return JSON.stringify({
          error: e.message,
          aborted: true,
          matches: state.matches,
          files_scanned: state.filesScanned,
        });
      }
      return JSON.stringify({ error: e.message });
    } finally {
      if (abortSignal) abortSignal.removeEventListener('abort', onAbort);
      if (regexWorker) regexWorker.terminate();
    }

    return JSON.stringify({
      relative_path: rel || '.',
      query,
      matches: state.matches,
      files_scanned: state.filesScanned,
      truncated: state.matchLimitReached || state.outputLimitReached,
      ...(state.outputLimitReached
        ? {
            truncated_reason:
              `The result reached its size limit of ${SEARCH_MAX_OUTPUT_CHARS} characters after ` +
              `${state.matches.length} matches. Narrow the search (relative_path, include, a more ` +
              'specific query) or ask for fewer context_lines.',
          }
        : {}),
      scan_limit_reached: state.scanLimitReached,
      ...(omitted.count > 0 ? { omitted_sensitive: omitted.count } : {}),
    });
  }

  /**
   * @param {ToolArgs} args
   * @param {string | null | undefined} workspaceRoot
   * @param {ToolOptions} [options]
   * @returns {Promise<string>}
   */
  async function runFindFilesTool(args, workspaceRoot, options = {}) {
    const pattern = typeof args.pattern === 'string' ? args.pattern.trim() : '';
    if (!pattern) {
      return JSON.stringify({ error: 'pattern is required.' });
    }
    const glob = compileGlob(pattern);
    let maxResults = Number.isFinite(args.max_results)
      ? Math.floor(args.max_results)
      : FIND_DEFAULT_MAX_RESULTS;
    maxResults = Math.min(Math.max(1, maxResults), FIND_MAX_RESULTS);
    const includeHidden = args.include_hidden === true;
    // Stop ends the walk between two entries (#644).
    const { abortSignal } = options;
    const isAborted = () => Boolean(abortSignal && abortSignal.aborted);

    const rel = typeof args.relative_path === 'string' ? args.relative_path.trim() : '';
    const { absPath, root, prefix, error } = await resolveToolPath(workspaceRoot, rel, options);
    if (error !== undefined) return JSON.stringify({ error });

    const omitted = { count: 0 };
    const walkOptions = {
      root,
      includeHidden,
      isIgnored: await loadGitignoreMatcher(root),
      sensitivity: options.sensitivity,
      prefix,
      omitted,
    };

    const state = {
      /** @type {Array<{ path: string, kind: string }>} */
      results: [],
      entriesVisited: 0,
      matchLimitReached: false,
      scanLimitReached: false,
    };
    /**
     * @param {string} relEntry
     * @param {boolean} isDirectory
     */
    function addMatch(relEntry, isDirectory) {
      if (glob.dirOnly && !isDirectory) return;
      if (!glob.test(relEntry)) return;
      state.results.push({ path: `${prefix}${relEntry}`, kind: isDirectory ? 'directory' : 'file' });
      if (state.results.length >= maxResults) state.matchLimitReached = true;
    }

    /** @param {string} dirAbs */
    async function walk(dirAbs) {
      for (const entry of await readWorkspaceEntries(dirAbs, walkOptions)) {
        if (state.matchLimitReached || state.scanLimitReached || isAborted()) return;
        if (state.entriesVisited >= MAX_SEARCH_SCANNED_FILES) {
          state.scanLimitReached = true;
          return;
        }
        state.entriesVisited += 1;
        addMatch(entry.relPath, entry.isDirectory);
        if (state.matchLimitReached) return;
        if (entry.isDirectory) await walk(entry.absPath);
      }
    }

    try {
      const st = await fs.stat(absPath);
      if (!st.isDirectory()) {
        return JSON.stringify({ error: 'Path is not a folder.' });
      }
      if (!isAborted()) await walk(absPath);
    } catch (e) {
      return JSON.stringify({ error: e.message });
    }
    if (isAborted()) {
      return JSON.stringify({ error: 'The search was cancelled.', aborted: true, results: state.results });
    }

    return JSON.stringify({
      relative_path: rel || '.',
      pattern,
      results: state.results,
      truncated: state.matchLimitReached,
      scan_limit_reached: state.scanLimitReached,
      ...(omitted.count > 0 ? { omitted_sensitive: omitted.count } : {}),
    });
  }

  /**
   * Flache Liste aller Dateien und Ordner des Workspace (relative POSIX-Pfade) für
   * die @-Vervollständigung im Chat. Gleiche Ausschlussregeln wie find_files ohne
   * include_hidden: .git, Punkt-Einträge, .gitignore-Muster des Projektroots, keine
   * Symlinks. Breitensuche, damit beim Erreichen der Obergrenze die oberen Ebenen
   * vollständig sind (die Liste zeigt bei leerer Eingabe die Wurzel zuerst).
   */
  // The `@` menu follows the tree (#436): hidden entries only with
  // `showHidden`, and the tree's system noise stays out either way.
  /**
   * @param {string} workspaceRoot
   * @param {{ maxEntries?: number, showHidden?: boolean }} [options]
   */
  async function listWorkspacePaths(workspaceRoot, { maxEntries = MENTION_MAX_ENTRIES, showHidden = false } = {}) {
    const root = path.resolve(workspaceRoot);
    const cap = Math.max(1, Math.floor(Number(maxEntries) || MENTION_MAX_ENTRIES));
    const walkOptions = { root, includeHidden: showHidden === true, isIgnored: await loadGitignoreMatcher(root) };
    /** @type {Array<{ path: string, kind: 'directory' | 'file' }>} */
    const entries = [];
    let truncated = false;
    const queue = [root];
    while (queue.length > 0 && !truncated) {
      const dirAbs = queue.shift();
      if (dirAbs === undefined) break;
      for (const entry of await readWorkspaceEntries(dirAbs, walkOptions)) {
        if (isAlwaysHiddenEntryName(entry.name)) continue;
        if (entries.length >= cap) {
          truncated = true;
          break;
        }
        entries.push({ path: entry.relPath, kind: entry.isDirectory ? 'directory' : 'file' });
        if (entry.isDirectory) queue.push(entry.absPath);
      }
    }
    return { entries, truncated };
  }

  /**
   * @param {ToolArgs} args
   * @param {string | null | undefined} workspaceRoot
   * @param {ToolOptions} [options]
   * @returns {Promise<string>}
   */
  async function runStatPathTool(args, workspaceRoot, options = {}) {
    const rel = typeof args.relative_path === 'string' ? args.relative_path.trim() : '';
    if (!rel) {
      return JSON.stringify({ error: 'relative_path is required ("." for the project root).' });
    }
    const { absPath, error } = await resolveToolPath(workspaceRoot, rel, options);
    if (error !== undefined) return JSON.stringify({ error });
    let st;
    try {
      st = await fs.stat(absPath);
    } catch (e) {
      if (e.code === 'ENOENT') {
        return JSON.stringify({ relative_path: rel, exists: false });
      }
      return JSON.stringify({ error: e.message });
    }
    const isDirectory = st.isDirectory();
    /** @type {{ relative_path: string, exists: true, kind: string, size_bytes?: number, modified?: string, line_count_skipped?: string, line_count?: number }} */
    const result = {
      relative_path: rel,
      exists: true,
      kind: isDirectory ? 'directory' : 'file',
    };
    if (!isDirectory) result.size_bytes = st.size;
    result.modified = new Date(st.mtimeMs).toISOString();
    if (args.include_line_count === true && !isDirectory) {
      const tooLarge = `File too large to count lines (>${MAX_READ_FILE_BYTES} bytes).`;
      // A pipe, socket or device is never opened, so it has no line count (#643).
      const notFile = 'Not a regular file (a pipe, socket or device) — line count skipped.';
      if (!st.isFile()) {
        result.line_count_skipped = notFile;
      } else if (st.size > MAX_READ_FILE_BYTES) {
        result.line_count_skipped = tooLarge;
      } else {
        try {
          const read = await readRegularFile(fs, absPath, { maxBytes: MAX_READ_FILE_BYTES });
          if (read.notFile) {
            result.line_count_skipped = notFile;
          } else if (read.tooLarge || !read.buffer) {
            result.line_count_skipped = tooLarge;
          } else if (isBinaryBuffer(read.buffer)) {
            result.line_count_skipped = 'Binary file — line count skipped.';
          } else {
            result.line_count = splitFileLines(read.buffer.toString('utf8')).length;
          }
        } catch (e) {
          result.line_count_skipped = e.message;
        }
      }
    }
    return JSON.stringify(result);
  }

  /**
   * @param {ToolArgs} args
   * @param {string | null | undefined} workspaceRoot
   * @param {ToolOptions} [options]
   * @returns {Promise<string>}
   */
  async function runOutlineFileTool(args, workspaceRoot, options = {}) {
    const rel = typeof args.relative_path === 'string' ? args.relative_path.trim() : '';
    if (!rel) {
      return JSON.stringify({ error: 'relative_path is required.' });
    }
    const depth = readIntegerArg(args, 'max_depth');
    if (depth.error !== undefined) return JSON.stringify({ error: depth.error });
    if (depth.value !== undefined && depth.value < 1) {
      return JSON.stringify({ error: 'max_depth must be at least 1.' });
    }
    let maxEntries = Number.isFinite(args.max_entries)
      ? Math.floor(args.max_entries)
      : OUTLINE_DEFAULT_MAX_ENTRIES;
    maxEntries = Math.min(Math.max(1, maxEntries), OUTLINE_MAX_ENTRIES);
    const { absPath, error } = await resolveToolPath(workspaceRoot, rel, options);
    if (error !== undefined) return JSON.stringify({ error });
    let buf;
    try {
      const read = await readFileForTool(absPath);
      if (read.error !== undefined) return JSON.stringify({ error: read.error });
      buf = read.buffer;
    } catch (e) {
      return JSON.stringify({ error: e.message });
    }
    if (isBinaryBuffer(buf)) {
      return JSON.stringify({ error: 'Binary file — no outline possible.' });
    }
    const ext = path.extname(rel).toLowerCase();
    const isMarkdown = OUTLINE_MARKDOWN_EXTENSIONS.has(ext);
    const lines = splitFileLines(buf.toString('utf8').replace(/^\uFEFF/, ''));
    let entries = isMarkdown
      ? extractMarkdownOutline(lines)
      : extractCodeOutline(lines, { isJavaScript: OUTLINE_JS_EXTENSIONS.has(ext) });
    const maxLevel = depth.value;
    if (maxLevel !== undefined) {
      entries = entries.filter((entry) => (entry.level ?? Infinity) <= maxLevel);
    }
    const total = entries.length;
    /** @type {{ relative_path: string, format: string, line_count: number, total_entries: number, entries: OutlineEntry[], truncated: boolean, hint?: string }} */
    const result = {
      relative_path: rel,
      format: isMarkdown ? 'markdown' : 'code',
      line_count: lines.length,
      total_entries: total,
      entries: entries.slice(0, maxEntries),
      truncated: total > maxEntries,
    };
    if (total === 0) {
      result.hint = isMarkdown
        ? 'No headings found.'
        : 'No signatures recognised (generic heuristic for functions, classes and types). Try read_file_lines instead.';
    }
    return JSON.stringify(result);
  }

  /**
   * @param {ToolArgs} args
   * @param {string | null | undefined} workspaceRoot
   * @param {ToolOptions} [options]
   * @returns {Promise<string>}
   */
  async function runListDirectoryTreeTool(args, workspaceRoot, options = {}) {
    const rel = typeof args.relative_path === 'string' ? args.relative_path.trim() : '';
    const depth = readIntegerArg(args, 'max_depth');
    if (depth.error !== undefined) return JSON.stringify({ error: depth.error });
    let maxDepth = depth.value === undefined ? TREE_DEFAULT_MAX_DEPTH : depth.value;
    if (maxDepth < 1) return JSON.stringify({ error: 'max_depth must be at least 1.' });
    maxDepth = Math.min(maxDepth, TREE_MAX_DEPTH);
    let maxEntries = Number.isFinite(args.max_entries)
      ? Math.floor(args.max_entries)
      : TREE_DEFAULT_MAX_ENTRIES;
    maxEntries = Math.min(Math.max(1, maxEntries), TREE_MAX_ENTRIES);
    const includeHidden = args.include_hidden === true;

    const { absPath, root, prefix, error } = await resolveToolPath(workspaceRoot, rel, options);
    if (error !== undefined) return JSON.stringify({ error });
    try {
      const st = await fs.stat(absPath);
      if (!st.isDirectory()) {
        return JSON.stringify({ error: 'Path is not a folder.' });
      }
    } catch (e) {
      return JSON.stringify({ error: e.message });
    }
    const omitted = { count: 0 };
    const walkOptions = {
      root,
      includeHidden,
      isIgnored: await loadGitignoreMatcher(root),
      sensitivity: options.sensitivity,
      prefix,
      omitted,
    };

    // Breitensuche mit Gesamtbudget: obere Ebenen werden zuerst vollständig, tiefe zuletzt.
    // hidden = direkte Einträge eines Ordners, die wegen max_depth oder max_entries fehlen.
    /** @type {TreeNode} */
    const rootNode = { name: rel || '.', isDirectory: true, absPath, children: [], hidden: 0 };
    const queue = [{ node: rootNode, depth: 0 }];
    let shown = 0;
    let hiddenTotal = 0;
    let truncated = false;
    for (let next = queue.shift(); next; next = queue.shift()) {
      const { node, depth } = next;
      const entries = await readWorkspaceEntries(node.absPath, walkOptions);
      if (depth >= maxDepth) {
        node.hidden = entries.length;
        hiddenTotal += entries.length;
        continue;
      }
      for (const entry of entries) {
        if (shown >= maxEntries) {
          node.hidden += 1;
          hiddenTotal += 1;
          truncated = true;
          continue;
        }
        shown += 1;
        const child = {
          name: entry.name,
          isDirectory: entry.isDirectory,
          absPath: entry.absPath,
          children: [],
          hidden: 0,
        };
        node.children.push(child);
        if (entry.isDirectory) queue.push({ node: child, depth: depth + 1 });
      }
    }

    /** @type {string[]} */
    const lines = [];
    const label = (/** @type {TreeNode} */ node) =>
      `${node.name}${node.isDirectory ? '/' : ''}${node.hidden > 0 ? ` [+${node.hidden}]` : ''}`;
    /**
     * @param {TreeNode} node
     * @param {string} indent
     */
    function render(node, indent) {
      const ordered = [...node.children].sort((a, b) => {
        if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1;
        return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
      });
      for (const child of ordered) {
        lines.push(`${indent}${label(child)}`);
        if (child.isDirectory) render(child, `${indent}  `);
      }
    }
    lines.push(label(rootNode));
    render(rootNode, '  ');

    return JSON.stringify({
      relative_path: rel || '.',
      max_depth: maxDepth,
      entries_shown: shown,
      entries_hidden: hiddenTotal,
      truncated,
      tree: lines.join('\n'),
      ...(omitted.count > 0 ? { omitted_sensitive: omitted.count } : {}),
    });
  }

  // The file tree's listing (#76). Sorted and cut on the bare directory
  // entries, so only the rows that are shown cost an lstat, and those run in
  // batches instead of all at once. Hidden entries only with `showHidden`
  // (#436); system noise such as `.git` never.
  /**
   * @param {string} dirPath
   * @param {{ maxEntries?: number, showHidden?: boolean }} [options]
   */
  async function readDirectory(dirPath, { maxEntries = READ_DIRECTORY_MAX_ENTRIES, showHidden = false } = {}) {
    const listed = (await fs.readdir(dirPath, { withFileTypes: true }))
      .filter((entry) => isListedEntryName(entry.name, { showHidden }));
    // A symlink is neither file nor folder to its dirent (#945). Its target
    // decides where it sorts and which icon it gets, so links are resolved
    // before the sort — only they, the plain entries cost nothing extra.
    /** @type {Map<string, { target: string, kind: string }>} */
    const links = new Map();
    const linked = listed.filter((entry) => entry.isSymbolicLink());
    for (let i = 0; i < linked.length; i += READ_DIRECTORY_LSTAT_BATCH) {
      const batch = linked.slice(i, i + READ_DIRECTORY_LSTAT_BATCH);
      await Promise.all(batch.map(async (entry) => {
        links.set(entry.name, await describeLink(path.join(dirPath, entry.name)));
      }));
    }
    const isFolder = (/** @type {import('fs').Dirent} */ entry) => entry.isDirectory() || links.get(entry.name)?.kind === 'directory';
    const all = listed.sort((a, b) => {
      if (isFolder(a) !== isFolder(b)) return isFolder(a) ? -1 : 1;
      return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
    });
    const shown = all.slice(0, maxEntries);

    /** @type {DirectoryRow[]} */
    const entries = [];
    for (let i = 0; i < shown.length; i += READ_DIRECTORY_LSTAT_BATCH) {
      const batch = shown.slice(i, i + READ_DIRECTORY_LSTAT_BATCH);
      entries.push(...await Promise.all(batch.map(async (entry) => {
        const fullPath = path.join(dirPath, entry.name);
        /** @type {import('fs').Stats | null} */
        let stats = null;
        try {
          stats = await fs.lstat(fullPath);
        } catch {
          // skip inaccessible files
        }
        const link = links.get(entry.name);
        return {
          name: entry.name,
          path: fullPath,
          isDirectory: isFolder(entry),
          size: stats ? stats.size : 0,
          modified: stats ? stats.mtimeMs : 0,
          ...(link ? { isSymlink: true, linkTarget: link.target, linkKind: link.kind } : {}),
        };
      })));
    }

    return { entries, hidden: all.length - shown.length };
  }

  /**
   * What a symlink in the file tree points at (#945): the target as written
   * in the link, and whether it is a folder, a file, something else (pipe,
   * socket, device) or missing. A loop counts as missing — it leads nowhere.
   *
   * @param {string} linkPath
   */
  async function describeLink(linkPath) {
    let target = '';
    try {
      target = await fs.readlink(linkPath);
    } catch {
      // unreadable link: shown without a target
    }
    try {
      const stats = await fs.stat(linkPath);
      let kind = 'other';
      if (stats.isDirectory()) kind = 'directory';
      else if (stats.isFile()) kind = 'file';
      return { target, kind };
    } catch {
      return { target, kind: 'missing' };
    }
  }

  /**
   * Freier Zielname in destDir nach dem Schema `name (2).ext`.
   *
   * Gemeinsam genutzt vom Verschieben im Baum und vom Import von außen
   * (#101) — das Kollisionsschema muss für beide Wege identisch sein.
   * `claimed` hält Namen fest, die in demselben Vorgang schon vergeben,
   * aber noch nicht angelegt wurden (Mehrfachauswahl beim Drop).
   *
   * @param {string} destDir
   * @param {string} baseName
   * @param {{ has: (candidate: string) => boolean, add: (candidate: string) => void } | null} [claimed]
   */
  async function findFreeTargetPath(destDir, baseName, claimed = null) {
    const isTaken = async (/** @type {string} */ candidate) => {
      if (claimed && claimed.has(candidate)) return true;
      try {
        await fs.access(candidate);
        return true;
      } catch {
        return false;
      }
    };

    let targetPath = path.join(destDir, baseName);
    if (await isTaken(targetPath)) {
      const ext = path.extname(baseName);
      const nameNoExt = ext ? baseName.slice(0, -ext.length) : baseName;
      let i = 2;
      do {
        targetPath = path.join(destDir, `${nameNoExt} (${i})${ext}`);
        i++;
      } while (await isTaken(targetPath));
    }
    if (claimed) claimed.add(targetPath);
    return targetPath;
  }

  /**
   * @param {string} sourcePath
   * @param {string} destDir
   */
  async function moveItem(sourcePath, destDir) {
    const srcStat = await fs.stat(sourcePath);
    const dstStat = await fs.stat(destDir);
    const t = ui();
    if (!dstStat.isDirectory()) {
      return { error: t('fs.error.destNotFolder') };
    }
    const baseName = path.basename(sourcePath);

    const srcParent = path.dirname(sourcePath);
    if (path.resolve(srcParent) === path.resolve(destDir)) {
      return { error: t('fs.error.alreadyInFolder') };
    }

    if (srcStat.isDirectory() && path.resolve(destDir).startsWith(path.resolve(sourcePath) + path.sep)) {
      return { error: t('fs.error.moveIntoItself') };
    }

    const targetPath = await findFreeTargetPath(destDir, baseName);
    await fs.rename(sourcePath, targetPath);
    return { ok: true, newPath: targetPath };
  }

  // ── New file, new folder, rename from the tree (#349) ───────────────────
  //
  // Both take paths the adapter has already bound to the workspace and a name
  // as the user typed it. A refusal is `{ error, reason }`: `error` for the
  // log, `reason` (ITEM_NAME_REASONS / ITEM_FAILURE_REASONS) for the renderer,
  // which words it in the interface language.

  /**
   * @param {{ message?: string, code?: string } | null | undefined} err
   */
  function itemFailure(err) {
    /** @type {Record<string, string>} */
    const reasons = {
      EEXIST: ITEM_FAILURE_REASONS.EXISTS,
      ENOTEMPTY: ITEM_FAILURE_REASONS.EXISTS,
      EACCES: ITEM_FAILURE_REASONS.PERMISSION,
      EPERM: ITEM_FAILURE_REASONS.PERMISSION,
      EROFS: ITEM_FAILURE_REASONS.PERMISSION,
      ENOENT: ITEM_FAILURE_REASONS.MISSING,
      ENOTDIR: ITEM_FAILURE_REASONS.NOT_FOLDER,
      ENAMETOOLONG: 'too-long',
    };
    return { error: err?.message ?? String(err), reason: reasons[err?.code ?? ''] ?? ITEM_FAILURE_REASONS.FAILED };
  }

  /**
   * Creates an empty file or an empty folder in `parentDir`. Never over an
   * existing entry: `wx` and a non-recursive mkdir fail with EEXIST instead,
   * in the same call that creates — no window between a check and the write.
   *
   * @param {string} parentDir
   * @param {unknown} rawName
   * @param {unknown} kind
   * @returns {Promise<{ ok: true, path: string, error?: undefined, reason?: undefined, character?: undefined }
   *   | { error: string, reason: string, character?: string, ok?: undefined, path?: undefined }>}
   */
  async function createItem(parentDir, rawName, kind) {
    const checked = validateItemName(rawName);
    if (!checked.ok) return { error: checked.reason, reason: checked.reason, character: checked.character };
    if (kind !== 'file' && kind !== 'directory') {
      return { error: `Unknown kind: ${kind}`, reason: ITEM_FAILURE_REASONS.FAILED };
    }
    const target = path.join(parentDir, checked.name);
    try {
      if (!(await fs.stat(parentDir)).isDirectory()) {
        return { error: 'Not a folder', reason: ITEM_FAILURE_REASONS.NOT_FOLDER };
      }
      if (kind === 'directory') {
        await fs.mkdir(target);
      } else {
        const handle = await fs.open(target, 'wx');
        await handle.close();
      }
    } catch (err) {
      return itemFailure(err);
    }
    return { ok: true, path: target };
  }

  /**
   * Renames an entry in its own folder. An existing name is refused, with one
   * exception: on a file system that folds case or normalization (APFS,
   * NTFS), `readme.md` → `README.md` finds "itself" under the new name. Then
   * it is the same entry — same inode — and the rename goes through a
   * temporary name, so that every platform shows the new spelling.
   *
   * Between the look and the rename another program could create the name;
   * fs.rename would replace it on POSIX. There is no portable no-replace
   * rename in Node, and the window is a few microseconds of one user's click.
   *
   * @param {string} sourcePath
   * @param {unknown} rawName
   * @returns {Promise<{ ok: true, path: string, unchanged?: boolean, error?: undefined, reason?: undefined, character?: undefined }
   *   | { error: string, reason: string, character?: string, ok?: undefined, path?: undefined, unchanged?: undefined }>}
   */
  async function renameItem(sourcePath, rawName) {
    const checked = validateItemName(rawName);
    if (!checked.ok) return { error: checked.reason, reason: checked.reason, character: checked.character };
    const parent = path.dirname(sourcePath);
    const target = path.join(parent, checked.name);
    try {
      const source = await fs.lstat(sourcePath, { bigint: true });
      if (target === sourcePath) return { ok: true, path: sourcePath, unchanged: true };
      /** @type {import('fs').BigIntStats | null} */
      let existing = null;
      try {
        existing = await fs.lstat(target, { bigint: true });
      } catch (err) {
        if (err.code !== 'ENOENT') throw err;
      }
      if (!existing) {
        await renameWithRetry(fs, sourcePath, target, { platform });
        return { ok: true, path: target };
      }
      // FAT and some network shares report 0 for every inode; there the
      // folded names alone decide.
      const sameEntry = namesFoldEqual(path.basename(sourcePath), checked.name)
        && (source.ino === 0n || (existing.ino === source.ino && existing.dev === source.dev));
      if (!sameEntry) {
        return { error: `${checked.name} exists`, reason: ITEM_FAILURE_REASONS.EXISTS };
      }
      const detour = path.join(parent, `.snotra-rename-${randomSuffix()}`);
      await renameWithRetry(fs, sourcePath, detour, { platform });
      try {
        await renameWithRetry(fs, detour, target, { platform });
      } catch (err) {
        // Back to where it was rather than left under the temporary name.
        await renameWithRetry(fs, detour, sourcePath, { platform }).catch(() => {});
        throw err;
      }
      return { ok: true, path: target };
    } catch (err) {
      return itemFailure(err);
    }
  }

  // ── Import von außerhalb des Workspace (Issue #101) ──────────────────────
  //
  // Anders als moveItem nimmt dieser Weg eine Quelle **außerhalb** des
  // Workspace an — die Prüfung der Quelle (absolut, vorhanden, nicht sensibel)
  // macht der Adapter, die Workspace-Bindung gilt nur für das Ziel. Kopiert
  // wird, nicht umbenannt: fs.rename arbeitet nur innerhalb eines Dateisystems,
  // und eine Quelle außerhalb des Workspace zu löschen wäre nicht rückholbar.

  /**
   * @param {string} entryName
   * @param {((name: string) => boolean) | null | undefined} isSensitiveName
   */
  function isSensitiveEntryName(entryName, isSensitiveName) {
    return typeof isSensitiveName === 'function' && isSensitiveName(entryName);
  }

  // Only regular files and folders are copied. A pipe, a socket or a device
  // makes fs.cp throw halfway — a git repository with core.fsmonitor has a
  // socket in .git — so they are skipped and reported like symlinks (#646).
  /**
   * @param {import('fs').Stats} stat
   */
  function isCopyableEntry(stat) {
    return stat.isFile() || stat.isDirectory();
  }

  /**
   * The target names one import has handed out but not yet created. On APFS
   * and NTFS `README.md` and `readme.md` are the same file, so the comparison
   * folds case there — otherwise the second copy fails with EEXIST (#646).
   *
   * @param {string} platform
   */
  function createClaimedTargets(platform) {
    const foldsCase = platform === 'darwin' || platform === 'win32';
    const keyOf = (/** @type {string} */ candidate) => (foldsCase ? candidate.normalize('NFC').toLowerCase() : candidate);
    const keys = new Set();
    return {
      has: (/** @type {string} */ candidate) => keys.has(keyOf(candidate)),
      add: (/** @type {string} */ candidate) => {
        keys.add(keyOf(candidate));
      },
    };
  }

  /**
   * A source is refused when its path as written *or* its real path looks
   * like credentials: a drop through `~/k8s → ~/.kube` must not pass as
   * `k8s/config` (#646). Returns the matching verdict or null.
   *
   * @param {string} source
   * @param {ImportOptions['classifySourcePath']} classifySourcePath
   */
  async function sensitiveSourceVerdict(source, classifySourcePath) {
    if (typeof classifySourcePath !== 'function') return null;
    const written = classifySourcePath(source);
    if (written?.sensitive) return written;
    let realSource;
    try {
      realSource = await fs.realpath(source);
    } catch {
      // Missing or a dangling link: the lstat below reports or skips it.
      return null;
    }
    if (realSource === source) return null;
    const real = classifySourcePath(realSource);
    return real?.sensitive ? real : null;
  }

  /**
   * Zählt rekursiv, was ein Import anfassen würde, ohne etwas zu schreiben.
   * Symlinks werden gezählt und übersprungen, nicht verfolgt — ein Symlink im
   * Workspace, der nach außen zeigt, wäre ein Loch in der Grenze.
   *
   * @param {string} absPath
   * @param {import('fs').Stats} stat
   * @param {{ dirs: number, files: number, bytes: number, skippedSymlinks: number, skippedSensitive: number, skippedOther: number, maxEntries: number }} acc
   * @param {ImportOptions['isSensitiveName']} isSensitiveName
   */
  async function countImportSource(absPath, stat, acc, isSensitiveName) {
    if (stat.isSymbolicLink()) {
      acc.skippedSymlinks += 1;
      return;
    }
    if (stat.isFile()) {
      acc.files += 1;
      acc.bytes += stat.size;
      return;
    }
    if (!stat.isDirectory()) {
      // Gerät, Socket, FIFO: nichts, was in einen Projektordner gehört.
      acc.skippedOther += 1;
      return;
    }
    acc.dirs += 1;
    const entries = await fs.readdir(absPath, { withFileTypes: true });
    for (const entry of entries) {
      if (isSensitiveEntryName(entry.name, isSensitiveName)) {
        acc.skippedSensitive += 1;
        continue;
      }
      const childPath = path.join(absPath, entry.name);
      let childStat;
      try {
        childStat = await fs.lstat(childPath);
      } catch {
        continue;
      }
      await countImportSource(childPath, childStat, acc, isSensitiveName);
      if (acc.dirs + acc.files > acc.maxEntries) return;
    }
  }

  /**
   * Prüft und zählt einen Import, ohne zu kopieren.
   *
   * `classifySourcePath` decides whether a source looks like credentials, on
   * its written and on its real path; `platform` decides whether target names
   * compare case-insensitively (both #646, injectable for tests).
   * @param {unknown} sourcePaths
   * @param {string} destDir
   * @param {ImportOptions} [options]
   * @returns {Promise<ImportInspection>}
   */
  async function inspectImportSources(sourcePaths, destDir, options = {}) {
    const {
      maxEntries = Number.POSITIVE_INFINITY,
      maxTotalBytes = Number.POSITIVE_INFINITY,
      isSensitiveName = null,
      classifySourcePath = null,
      platform = process.platform,
    } = options;

    const t = ui();
    const sources = Array.isArray(sourcePaths) ? sourcePaths.filter((p) => typeof p === 'string' && p) : [];
    if (sources.length === 0) return { error: t('fs.error.noSource') };

    let dstStat;
    try {
      dstStat = await fs.stat(destDir);
    } catch {
      return { error: t('fs.error.destNotFolder') };
    }
    if (!dstStat.isDirectory()) return { error: t('fs.error.destNotFolder') };

    const resolvedDest = path.resolve(destDir);
    const acc = {
      dirs: 0,
      files: 0,
      bytes: 0,
      skippedSymlinks: 0,
      skippedSensitive: 0,
      skippedOther: 0,
      maxEntries,
    };
    /** @type {ImportTarget[]} */
    const targets = [];
    const claimed = createClaimedTargets(platform);

    for (const source of sources) {
      if (!path.isAbsolute(source)) return { error: t('fs.error.sourceNotAbsolute', { path: source }) };
      const resolvedSource = path.resolve(source);

      const verdict = await sensitiveSourceVerdict(resolvedSource, classifySourcePath);
      if (verdict) {
        return { error: t('fs.error.sourceSensitive', { name: path.basename(resolvedSource), pattern: verdict.pattern }) };
      }

      let srcStat;
      try {
        srcStat = await fs.lstat(resolvedSource);
      } catch {
        return { error: t('fs.error.sourceNotFound', { path: source }) };
      }

      if (resolvedSource === resolvedDest) {
        return { error: t('fs.error.copyIntoItself') };
      }
      if (path.dirname(resolvedSource) === resolvedDest) {
        return { error: t('fs.error.alreadyInFolder') };
      }
      if (srcStat.isDirectory() && resolvedDest.startsWith(resolvedSource + path.sep)) {
        return { error: t('fs.error.copyIntoItself') };
      }

      if (srcStat.isSymbolicLink()) {
        acc.skippedSymlinks += 1;
        continue;
      }
      if (!isCopyableEntry(srcStat)) {
        acc.skippedOther += 1;
        continue;
      }

      await countImportSource(resolvedSource, srcStat, acc, isSensitiveName);
      if (acc.dirs + acc.files > maxEntries) {
        return { error: t('fs.error.tooManyEntries', { limit: maxEntries }) };
      }
      if (acc.bytes > maxTotalBytes) {
        return { error: t('fs.error.tooMuchData', { limit: formatBytes(maxTotalBytes, t.locale) }) };
      }

      targets.push({
        source: resolvedSource,
        targetPath: await findFreeTargetPath(destDir, path.basename(resolvedSource), claimed),
        kind: srcStat.isDirectory() ? 'directory' : 'file',
      });
    }

    return {
      ok: true,
      destDir: resolvedDest,
      dirs: acc.dirs,
      files: acc.files,
      bytes: acc.bytes,
      skippedSymlinks: acc.skippedSymlinks,
      skippedSensitive: acc.skippedSensitive,
      skippedOther: acc.skippedOther,
      targets,
    };
  }

  // "Already there" from fs.cp's own check or from the exclusive copyFile.
  /**
   * @param {{ code?: string } | null | undefined} err
   */
  function isTargetTakenError(err) {
    return err?.code === 'EEXIST' || err?.code === 'ERR_FS_CP_EEXIST';
  }

  /**
   * Copies one checked target and records in `created` what it created, so a
   * failure can take it back without touching anything that was there before
   * (#646). A folder is created here, exclusively, and then filled: one that
   * turned up since the check is somebody else's and is not merged into.
   * Files are copied with COPYFILE_EXCL, so nothing existing is overwritten.
   *
   * @param {ImportTarget} target
   * @param {ImportOptions['isSensitiveName']} isSensitiveName
   * @param {string[]} created
   */
  async function copyImportTarget(target, isSensitiveName, created) {
    const filter = async (/** @type {string} */ src) => {
      if (src !== target.source && isSensitiveEntryName(path.basename(src), isSensitiveName)) return false;
      try {
        return isCopyableEntry(await fs.lstat(src));
      } catch {
        return false;
      }
    };
    const cpOptions = {
      recursive: true,
      force: false,
      dereference: false,
      mode: fsConstants.COPYFILE_EXCL,
      filter,
    };
    if (target.kind === 'directory') {
      await fs.mkdir(target.targetPath);
      created.push(target.targetPath);
      // errorOnExist is off only because the folder itself now exists; what
      // goes into it is still copied exclusively.
      await fs.cp(target.source, target.targetPath, { ...cpOptions, errorOnExist: false });
      return;
    }
    try {
      await fs.cp(target.source, target.targetPath, { ...cpOptions, errorOnExist: true });
    } catch (err) {
      // Anything but "already there" may have left a partial file of ours.
      if (!isTargetTakenError(err)) created.push(target.targetPath);
      throw err;
    }
    created.push(target.targetPath);
  }

  /**
   * Removes what a failed import created; returns what could not be removed.
   *
   * @param {string[]} created
   */
  async function removeCreatedTargets(created) {
    /** @type {string[]} */
    const leftOver = [];
    for (const createdPath of [...created].reverse()) {
      try {
        await fs.rm(createdPath, { recursive: true, force: true });
      } catch {
        leftOver.unshift(createdPath);
      }
    }
    return leftOver;
  }

  /**
   * Kopiert geprüfte Quellen in den Zielordner. Prüft selbst noch einmal über
   * inspectImportSources — der Aufrufer darf sich nicht darauf verlassen, dass
   * zwischen Zählen und Kopieren nichts passiert ist.
   *
   * All or nothing (#646): when one target fails, what this import created so
   * far is removed again, and `copied` names only what could not be removed.
   *
   * @param {unknown} sourcePaths
   * @param {string} destDir
   * @param {ImportOptions} [options]
   * @returns {Promise<ImportResult>}
   */
  async function importExternalItems(sourcePaths, destDir, options = {}) {
    const inspection = await inspectImportSources(sourcePaths, destDir, options);
    if (inspection.error !== undefined) return { error: inspection.error };

    const { isSensitiveName = null } = options;
    /** @type {string[]} */
    const created = [];
    for (const target of inspection.targets) {
      try {
        await copyImportTarget(target, isSensitiveName, created);
      } catch (err) {
        return {
          error: ui()('fs.error.copyFailed', { error: err?.message ?? String(err) }),
          copied: await removeCreatedTargets(created),
        };
      }
    }

    return {
      ok: true,
      copied: created,
      dirs: inspection.dirs,
      files: inspection.files,
      bytes: inspection.bytes,
      skippedSymlinks: inspection.skippedSymlinks,
      skippedSensitive: inspection.skippedSensitive,
      skippedOther: inspection.skippedOther,
    };
  }

  /**
   * Bytes eines Bildes aus dem Arbeitsordner (Issue #244).
   *
   * Nimmt den Pfad so, wie ihn das Modell in seine Antwort geschrieben hat:
   * relativ (`bilder/plot.png`) oder absolut (`/Users/…/ws/plot.png`).
   * `path.resolve` deckt beides ab — ein absoluter Pfad gewinnt, ein relativer
   * haengt sich an die Wurzel.
   *
   * Geprueft wird zweimal: lexikalisch gegen die Wurzel und danach ueber
   * `realpath`. Nur das zweite faengt einen Symlink, der aus dem Workspace
   * herauszeigt — dieselbe Vorsicht wie bei den geschuetzten Pfaden der Tools.
   *
   * Skill-Ordner (`skillRoots`) sind hier bewusst keine zweite Wurzel: Fuer
   * Bilder gilt zunaechst nur der Arbeitsordner.
   *
   * @param {unknown} workspaceRoot
   * @param {unknown} rawPath
   */
  async function readWorkspaceImage(workspaceRoot, rawPath) {
    const read = await readWorkspaceBytes(workspaceRoot, rawPath, MAX_WORKSPACE_IMAGE_BYTES);
    if (read.reason !== undefined) return createWorkspaceImageError(read.reason);
    const { buffer, stats } = read;
    // Der Typ haengt am Inhalt, nicht an der Endung: Eine Textdatei namens
    // `plot.png` darf keinen Ladeversuch ausloesen. SVG is recognised by its
    // root element (#345), an HTML file named `.svg` is not.
    const mime = sniffImageMime(buffer.subarray(0, WORKSPACE_IMAGE_SNIFF_BYTES));
    if (!mime) return createWorkspaceImageError(WORKSPACE_IMAGE_ERRORS.UNSUPPORTED_TYPE);

    return createWorkspaceImageResult({
      mime,
      base64: buffer.toString('base64'),
      mtimeMs: stats.mtimeMs,
      size: stats.size,
    });
  }

  /**
   * The bytes of a PDF from the open folder, for the file preview (#346).
   * The same checks as for an image — lexically, via `realpath`, a size limit
   * — and a type decided by the content. The bytes travel as they are; the
   * reason for a refusal carries the size, so that "too large" can say how
   * large.
   *
   * @param {unknown} workspaceRoot
   * @param {unknown} rawPath
   */
  async function readWorkspacePdf(workspaceRoot, rawPath) {
    const read = await readWorkspaceBytes(workspaceRoot, rawPath, MAX_WORKSPACE_PDF_BYTES);
    if (read.reason !== undefined) return createWorkspacePdfError(read.reason, read.size ? { size: read.size } : {});
    const { buffer, stats } = read;
    if (!isPdfHeader(buffer.subarray(0, WORKSPACE_PDF_SNIFF_BYTES))) {
      return createWorkspacePdfError(WORKSPACE_PDF_ERRORS.NOT_PDF, { size: stats.size });
    }
    return createWorkspacePdfResult({ bytes: buffer, size: stats.size, mtimeMs: stats.mtimeMs });
  }

  /**
   * A comment the user added in the PDF view (#1386). pdf.js made `bytes` by
   * appending an incremental update to the file the view had read; they are
   * written only if that holds against the file on disk **now**: the current
   * bytes must be the start of the new ones, byte for byte. A file someone
   * changed since is refused as `changed`, never overwritten — and nothing
   * that was in the file before can be lost or altered, which also keeps a
   * signature over it valid.
   *
   * The path goes through the read checks (lexically, via `realpath`, a
   * file, the 50 MB limit), the new bytes must start like a PDF and stay
   * under the limit, and the target is checked once more right before the
   * atomic write, as for every write from the preview (#642, #863).
   *
   * @param {unknown} workspaceRoot
   * @param {unknown} rawPath
   * @param {unknown} bytes
   * @returns {Promise<{ ok: boolean, reason?: unknown, size?: number, mtimeMs?: number }>}
   */
  async function writeWorkspacePdfFromUser(workspaceRoot, rawPath, bytes) {
    if (!(bytes instanceof Uint8Array) || !isPdfHeader(bytes.subarray(0, WORKSPACE_PDF_SNIFF_BYTES))) {
      return createWorkspacePdfWriteError(WORKSPACE_PDF_WRITE_ERRORS.INVALID);
    }
    if (bytes.length > MAX_WORKSPACE_PDF_BYTES) {
      return createWorkspacePdfWriteError(WORKSPACE_PDF_WRITE_ERRORS.TOO_LARGE, { size: bytes.length });
    }
    const read = await readWorkspaceBytes(workspaceRoot, rawPath, MAX_WORKSPACE_PDF_BYTES);
    if (read.reason !== undefined) return createWorkspacePdfWriteError(read.reason);
    if (!isIncrementalUpdate(read.buffer, bytes)) {
      return createWorkspacePdfWriteError(WORKSPACE_PDF_WRITE_ERRORS.CHANGED);
    }
    try {
      // As given, not resolved: the check and the write resolve links
      // themselves, against the root resolved the same way.
      const checked = await assertPathAccessibleInWorkspace(read.root, read.absPath);
      if (checked.error) return createWorkspacePdfWriteError(WORKSPACE_PDF_WRITE_ERRORS.OUTSIDE_WORKSPACE);
      await writeFileAtomic(read.absPath, Buffer.from(bytes.buffer, bytes.byteOffset, bytes.length), read.root);
      const stats = await fs.stat(read.absPath);
      return { ok: true, size: stats.size, mtimeMs: stats.mtimeMs };
    } catch (err) {
      // Permission, a full disk, a lock: the write is atomic, so the file is
      // as it was, and the view says the comment was not saved.
      console.warn('PDF comment could not be written:', err?.code ?? err?.message ?? err);
      return createWorkspacePdfWriteError(WORKSPACE_PDF_WRITE_ERRORS.FAILED);
    }
  }

  /**
   * One file of the open folder, read in full after the checks both preview
   * channels share (#244, #346): a path relative to the root or absolute,
   * inside it lexically **and** after `realpath`, a file, at most `maxBytes`.
   * Answers `{ buffer, stats, absPath, root }` (both as given, links not
   * resolved) or `{ reason, size? }` with
   * the reason codes
   * of the image contract, which the PDF contract shares.
   *
   * @param {unknown} workspaceRoot
   * @param {unknown} rawPath
   * @param {number} maxBytes
   */
  async function readWorkspaceBytes(workspaceRoot, rawPath, maxBytes) {
    if (typeof workspaceRoot !== 'string' || !workspaceRoot.trim()) {
      return { reason: WORKSPACE_IMAGE_ERRORS.NO_WORKSPACE };
    }
    const raw = typeof rawPath === 'string' ? rawPath.trim() : '';
    if (!raw) return { reason: WORKSPACE_IMAGE_ERRORS.NOT_FOUND };

    const root = path.resolve(workspaceRoot);
    const absPath = path.resolve(root, raw);
    if (!containsPath(root, absPath)) return { reason: WORKSPACE_IMAGE_ERRORS.OUTSIDE_WORKSPACE };

    let realTarget;
    let stats;
    try {
      const realRoot = await fs.realpath(root);
      realTarget = await fs.realpath(absPath);
      if (!containsPath(realRoot, realTarget)) return { reason: WORKSPACE_IMAGE_ERRORS.OUTSIDE_WORKSPACE };
      stats = await fs.stat(realTarget);
    } catch {
      // Nicht da, haengender Symlink, keine Leseerlaubnis: fuer die Anzeige
      // ist das alles dasselbe — es gibt nichts zu zeigen.
      return { reason: WORKSPACE_IMAGE_ERRORS.NOT_FOUND };
    }
    if (!stats.isFile()) return { reason: WORKSPACE_IMAGE_ERRORS.NOT_FOUND };
    if (stats.size > maxBytes) return { reason: WORKSPACE_IMAGE_ERRORS.TOO_LARGE, size: stats.size };

    // Read from the handle that is checked again, so a file swapped for a pipe
    // after the stat above cannot block the read (#643).
    try {
      const read = await readRegularFile(fs, realTarget, { maxBytes });
      if (read.notFile) return { reason: WORKSPACE_IMAGE_ERRORS.NOT_FOUND };
      if (read.tooLarge || !read.buffer) return { reason: WORKSPACE_IMAGE_ERRORS.TOO_LARGE, size: read.stats.size };
      return { buffer: read.buffer, stats: read.stats, absPath, root };
    } catch {
      return { reason: WORKSPACE_IMAGE_ERRORS.NOT_FOUND };
    }
  }

  /**
   * @param {string} filePath
   */
  async function readFilePreview(filePath) {
    const MAX_SIZE = 1024 * 1024; // 1 MB limit for preview
    // A click on a pipe in the tree must not block a thread-pool thread (#643).
    const read = await readRegularFile(fs, filePath, { maxBytes: MAX_SIZE });
    if (read.notFile) return { error: ui()('fs.error.previewNotAFile') };
    if (read.tooLarge || !read.buffer) {
      return { error: ui()('fs.error.previewTooLarge'), size: read.stats.size };
    }
    const { buffer, stats } = read;
    return { content: buffer.toString('utf8'), size: stats.size, modified: stats.mtimeMs };
  }

  /**
   * A text file the user edited in the preview (#863). The checks are the
   * agent's write tool's — inside the workspace, through links checked again
   * at the write, the write size limit, atomic — but there is no recovery
   * copy: an autosave every second would fill the trash, and the user sees
   * what they are overwriting.
   *
   * `baseHash` is the SHA-256 (hex) of the text the editor started from. The
   * file on disk is compared with it first; a file someone else changed
   * meanwhile is not overwritten but answered with `conflict: 'changed'`,
   * one that is gone with `conflict: 'deleted'`. `force` writes anyway — the
   * user chose to keep their version. A file that is not valid UTF-8 is never
   * written: the preview decoded it with replacement characters, and saving
   * that text would destroy the bytes it could not show.
   *
   * @param {string} absPath  checked against the workspace by the caller
   * @param {unknown} content  anything but text is refused
   * @param {{ root: string, baseHash?: string, force?: boolean }} options
   * @returns {Promise<{ok: true, size: number, modified: number}
   *   | {conflict: 'changed'|'deleted'}
   *   | {error: string, reason: 'too-large'|'encoding'|'not-file'|'invalid'|'refused'}>}
   *   An unexpected failure (permission, a full disk) is thrown.
   */
  async function writeFileFromUser(absPath, content, { root, baseHash = '', force = false }) {
    if (typeof content !== 'string') return { error: 'No text to write.', reason: 'invalid' };
    if (Buffer.byteLength(content, 'utf8') > MAX_WRITE_FILE_BYTES) {
      return { error: `Content too large (>${MAX_WRITE_FILE_BYTES} bytes).`, reason: 'too-large' };
    }
    /** @type {Awaited<ReturnType<typeof readRegularFile>> | null} */
    let current = null;
    try {
      current = await readRegularFile(fs, absPath, { maxBytes: Math.max(MAX_READ_FILE_BYTES, MAX_WRITE_FILE_BYTES) });
    } catch (e) {
      if (e.code !== 'ENOENT') throw e;
    }
    if (current?.notFile) return { error: 'Not a regular file.', reason: 'not-file' };
    if (!current && !force) return { conflict: 'deleted' };
    if (current?.buffer && !Buffer.from(current.buffer.toString('utf8'), 'utf8').equals(current.buffer)) {
      return { error: 'The file is not valid UTF-8.', reason: 'encoding' };
    }
    if (current && !force) {
      // Too large to compare, or different: either way not what the editor
      // started from.
      const onDisk = current.buffer ? createHash('sha256').update(current.buffer).digest('hex') : '';
      if (onDisk !== baseHash) return { conflict: 'changed' };
    }
    // Checked again right before the write: a run in the sandbox may have
    // put a link in the way since the caller looked (#642).
    const checked = await assertPathAccessibleInWorkspace(root, absPath);
    if (checked.error) return { error: checked.error, reason: 'refused' };
    await writeFileAtomic(absPath, content, root);
    const stats = await fs.stat(absPath);
    return { ok: true, size: stats.size, modified: stats.mtimeMs };
  }

  return {
    containsPath,
    resolveWorkspacePath,
    assertAbsolutePathInWorkspace,
    resolveExistingRealPath,
    assertPathAccessibleInWorkspace,
    resolveWorkspacePathForAccess,
    resolveToolPath,
    skillPathForAbsolute,
    listApplyPatchTargets,
    runListDirectoryTool,
    runLoadSkillTool,
    runReadFileTextTool,
    runReadFileLinesTool,
    runWriteFileTextTool,
    writeBinaryFileForTool,
    runEditFileTool,
    runApplyPatchTool,
    runSearchInFilesTool,
    runFindFilesTool,
    listWorkspacePaths,
    runStatPathTool,
    runOutlineFileTool,
    runListDirectoryTreeTool,
    readDirectory,
    moveItem,
    createItem,
    renameItem,
    findFreeTargetPath,
    inspectImportSources,
    importExternalItems,
    readFilePreview,
    writeFileFromUser,
    readWorkspaceImage,
    readImageForTool,
    readWorkspacePdf,
    writeWorkspacePdfFromUser,
    // The same checks for any file an HTML page loads (#479).
    readWorkspaceFile: readWorkspaceBytes,
  };
}

/** @typedef {ReturnType<typeof createFsService>} FsService */

module.exports = {
  createFsService,
  LIST_DIRECTORY_MAX_ENTRIES,
  READ_DIRECTORY_MAX_ENTRIES,
};
