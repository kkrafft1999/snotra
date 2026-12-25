'use strict';

/**
 * Geschützter Policy-Speicher für Tool-Berechtigungen (Issue #66, Konzept §7).
 *
 * Modus, globale und Workspace-Regeln sowie sensible Pfadmuster liegen in
 * einer eigenen Datei `tool-policy.json` im userData-Ordner, getrennt von den
 * Klartext-UI-Einstellungen. Die Regeln sind nicht geheim, ihre Unversehrtheit
 * ist entscheidend: Die Datei trägt eine HMAC-SHA256-Signatur mit einem
 * Schlüssel, der über `safeStorage` verschlüsselt in `tool-policy.key` liegt.
 *
 * Fail-safe bei fehlender oder falscher Signatur: Modus `smart`, alle
 * Allow-Regeln verworfen, lesbare Deny-Regeln und Pfadmuster bleiben wirksam,
 * and a mode of `ask-all` stays as well (#419) — it only tightens, like a
 * deny rule, and without it a system without `safeStorage` could never leave
 * `smart`,
 * `integrity` meldet den Zustand an die Oberfläche. Ohne verfügbare
 * `safeStorage` sind Auto und dauerhafte Allow-Regeln nicht speicherbar.
 *
 * The per-workspace sandbox opt-out (#357) lives here too, as a list of
 * canonical workspace roots. It loosens protection like an allow rule does,
 * so it follows the same rules: it needs `safeStorage` to be stored, and a
 * failed signature drops it — every workspace is isolated again.
 *
 * Program allowances (#408) widen the sandbox for one program — the same
 * kind of loosening, so the same rules again. Since #1119 an allowance applies
 * in one workspace (`workspaceProgramAllowances`) or in every workspace
 * (`programAllowances`, the list every allowance was in before: a file
 * written before #1119 needs no rewrite, its allowances simply stay global).
 * An allowance's credentials (#1262) hold only a variable name and an id;
 * the values sit next to the allowances in `allowanceSecrets`, encrypted
 * with `safeStorage` like the provider keys, and covered by the signature
 * like everything else. They are decrypted for a run that matches and never
 * leave main in any snapshot.
 * Hosts can be kept open per workspace (#946) or in every workspace
 * (`globalHosts`), and new workspaces can start with the sandbox off
 * (`newWorkspaceSandboxOff`) — every one of them a loosening as well.
 * Environment variables for every shell and Python run (#1560) sit next to
 * the allowances, for every workspace (`environment`) and per workspace
 * (`workspaceEnvironment`); a new one or another value needs a receipt, see
 * `tool-policy-environment.js`.
 *
 * The default mode per workspace (#413) is a map of canonical root → mode.
 * `smart` is the absence of an entry. `auto` loosens and follows the rules
 * above; `ask-all` tightens, so like a deny rule it survives a failed
 * signature.
 *
 * Every loosening needs a receipt from the user-confirmation port (#980):
 * the store refuses it otherwise, whoever calls. Taking something away needs
 * none. Which chats were confirmed into "Auto" is kept here as well, signed,
 * so that a chat coming back on screen gets "Auto" only when it had it
 * confirmed — not because its history file says so.
 */

const {
  TOOL_PERMISSION_MODES,
  DEFAULT_TOOL_PERMISSION_MODE,
  PERMISSION_RULE_EFFECTS,
  PERMISSION_RULE_SCOPES,
  TOOL_POLICY_INTEGRITY,
  normalizeToolPermissionMode,
  normalizePermissionRule,
  normalizeSensitivePathPatterns,
  isCommandRule,
} = require('../../shared/contracts/tool-permissions');
const { createMessage } = require('../../shared/contracts/message');
const { isRecord } = require('../../shared/runtime/is-record');
const {
  CONFIRMATION_ACTIONS,
  NO_RECEIPTS,
  permissionRuleSubject,
  removedPatternsSubject,
  programAllowanceSubject,
  globalHostsSubject,
  readFoldersSubject,
} = require('../../application/permissions/user-confirmation');
const {
  normalizeProgramAllowance,
  isNarrowing,
  PROGRAM_ALLOWANCE_LIMITS,
  combineProgramAllowances,
  combinationTooLarge,
  credentialValueProblem,
} = require('../../shared/contracts/program-allowances');

const { createPolicyEnvironment } = require('./tool-policy-environment');
const { createPolicySetupLists } = require('./tool-policy-setup-lists');
const { createPolicyWorkspaceMove } = require('./tool-policy-workspace-move');
const { createPolicyGrantMove } = require('./tool-policy-grant-move');
const { readFileWithRetry } = require('./rename-with-retry');
const { writeFileAtomic } = require('./atomic-write');
const { grantedHosts } = require('../../shared/runtime/granted-hosts');
const {
  MAX_WORKSPACE_HOSTS,
  MAX_GLOBAL_HOSTS,
  MAX_WORKSPACE_READ_FOLDERS,
  MAX_GLOBAL_READ_FOLDERS,
  normalizeReadFolders,
  MAX_KNOWN_WORKSPACES,
  MAX_AUTO_CHATS,
  defaultPayload,
  chatKey,
  withAutoChat,
  normalizeWorkspaceRoots,
  sameCommandRule,
  normalizePolicyPayload,
  failSafePayload,
  policyVersionOf,
  allRules,
} = require('../../application/permissions/tool-policy-rules');
const { KEY_ALWAYS_DURABLE } = require('../../shared/contracts/safe-storage-key');

const POLICY_FILENAME = 'tool-policy.json';
const POLICY_KEY_FILENAME = 'tool-policy.key';
const POLICY_FILE_VERSION = 1;
const HMAC_KEY_BYTES = 32;

const INTEGRITY = TOOL_POLICY_INTEGRITY;

/**
 * What `keyToVerify` returns for a key that is not made yet (#1060): it matches
 * no signature, as a key made at that moment would not.
 */
const KEY_NOT_MADE_YET = Symbol('key not made yet');

/** Thrown by `loadKey` when the key file exists but cannot be read (#512). */
class PolicyKeyUnreadableError extends Error {
  /** @param {{ message?: string } | null | undefined} cause  the error that stopped the read */
  constructor(cause) {
    super(`The key of the permission rules could not be read: ${cause?.message || cause}`);
    this.code = 'POLICY_KEY_UNREADABLE';
  }
}

/**
 * What the policy file holds, after normalising.
 *
 * @typedef {import('../../shared/contracts/tool-permissions').PermissionRule} PermissionRule
 * @typedef {import('../../shared/contracts/tool-permissions').ToolPermissionMode} ToolPermissionMode
 * @typedef {import('../../shared/contracts/program-allowances').ProgramAllowance} ProgramAllowance
 * @typedef {import('../../shared/contracts/message').Message} Message
 * @typedef {(typeof TOOL_POLICY_INTEGRITY)[keyof typeof TOOL_POLICY_INTEGRITY]} PolicyIntegrity
 * @typedef {import('../../application/permissions/tool-policy-rules').PolicyPayload} PolicyPayload
 * @typedef {import('../../application/permissions/tool-policy-rules').ReadFolder} ReadFolder
 *
 * What a read of the file makes of it: the payload (the fail-safe one on a
 * check that failed) and what the check found. `missing` has no payload yet.
 * @typedef {{ payload: null, integrity: 'missing' }
 *   | { payload: PolicyPayload, integrity: Exclude<PolicyIntegrity, 'missing'> }} LoadedPolicy
 *
 * A receipt of the user-confirmation port, redeemed by identity (#980).
 * @typedef {unknown} Receipt
 *
 * What a read hands out: the payload without its housekeeping, the version
 * approvals bind to, and what the integrity check found.
 * @typedef {object} PolicySnapshot
 * @property {ToolPermissionMode} mode
 * @property {PermissionRule[]} rules  the global and every workspace's rules
 * @property {PermissionRule[]} globalRules
 * @property {Record<string, PermissionRule[]>} workspaceRules
 * @property {string[]} sensitivePathPatterns
 * @property {string[]} unsandboxedWorkspaces
 * @property {ProgramAllowance[]} programAllowances
 * @property {Record<string, ProgramAllowance[]>} workspaceProgramAllowances
 * @property {import('../../shared/contracts/workspace-environment').EnvironmentVariable[]} environment
 * @property {Record<string, import('../../shared/contracts/workspace-environment').EnvironmentVariable[]>} workspaceEnvironment
 * @property {Record<string, ToolPermissionMode>} workspaceModes
 * @property {Record<string, string[]>} workspaceHosts
 * @property {string[]} globalHosts
 * @property {Record<string, ReadFolder[]>} workspaceReadFolders
 * @property {ReadFolder[]} globalReadFolders
 * @property {boolean} newWorkspaceSandboxOff
 * @property {Record<string, import('../../application/permissions/tool-policy-rules').SetupListRecord>} setupLists
 *   what the user has seen of each workspace's setup list (#1584)
 * @property {string} policyVersion
 * @property {PolicyIntegrity} integrity
 * @property {boolean} encryptionAvailable
 * @property {boolean} legacyWriteMigrated
 * @property {number} revision
 *
 * What a change answers: the new state, or the old one with the refusal.
 * `unchanged` is a change that turned out to be none.
 * @typedef {PolicySnapshot & { ok: true, unchanged?: true }} PolicyChanged
 * @typedef {PolicySnapshot & { ok: false, error: Message }} PolicyRefused
 * @typedef {PolicyChanged | PolicyRefused} PolicyChange
 *
 * What an updater gets next to the draft, and what it hands back: `null` to
 * write the draft, `{ error }` to refuse, `{ unchanged }` to write nothing.
 * @typedef {{ encryptionAvailable: boolean, integrity: PolicyIntegrity }} UpdateContext
 * @typedef {{ error?: Message, unchanged?: boolean } | null} UpdateOutcome
 * @typedef {(draft: PolicyPayload, context: UpdateContext) => UpdateOutcome | Promise<UpdateOutcome>} PolicyUpdater
 */

/**
 * @param {{
 *   userDataPath: string,
 *   secretStore: import('../../application/ports/secret-store-port').SecretStorePort,
 *   safeStorageKey?: import('../../shared/contracts/safe-storage-key').SafeStorageKeyDurability,
 *   fs: typeof import('fs/promises'),
 *   path: typeof import('path'),
 *   crypto: typeof import('crypto'),
 *   uiPrefsPath?: string | null,
 *   log?: { warn?: (...args: unknown[]) => void } | null,
 *   now?: () => number,
 *   confirmationReceipts?: { redeem: (receipt: unknown, action: string, subject?: string) => boolean },
 * }} deps
 */
function createToolPolicyStore({
  userDataPath,
  secretStore,
  /** When ciphertext may reach the disk (#1060); without it, at once. */
  safeStorageKey = KEY_ALWAYS_DURABLE,
  fs,
  path,
  crypto,
  uiPrefsPath = null,
  log = console,
  now = () => Date.now(),
  /** Redeems the receipts of the user-confirmation port (#980); without it, no loosening. */
  confirmationReceipts = NO_RECEIPTS,
}) {
  /** @type {Promise<Buffer | null> | null} */
  let keyPromise = null;
  /** @type {Promise<unknown>} */
  let writeChain = Promise.resolve();
  /**
   * The re-encryption of the key this store started (#1406): pending, or done
   * and successful. Null before one was needed and after one failed.
   * @type {Promise<boolean> | null}
   */
  let reEncryption = null;
  /** What `idle()` waits for: the last re-encryption started, failed or not. */
  /** @type {Promise<unknown>} */
  let backgroundWork = Promise.resolve();

  function policyPath() {
    return path.join(userDataPath, POLICY_FILENAME);
  }

  function keyPath() {
    return path.join(userDataPath, POLICY_KEY_FILENAME);
  }

  function encryptionAvailable() {
    try {
      return secretStore.isEncryptionAvailable() === true;
    } catch {
      return false;
    }
  }

  /**
   * Lädt (oder erzeugt) den HMAC-Schlüssel; null ohne safeStorage.
   *
   * Only a key that was read and turns out unusable counts as lost and is
   * replaced (concept §7). A key file that exists but cannot be read — a
   * Windows lock, a permission — throws instead (#512): replacing it would
   * void the signature for good and drop every loosening with it. A failure
   * is not cached, so the next call tries again.
   */
  async function loadKey() {
    if (!encryptionAvailable()) return null;
    if (!keyPromise) {
      const pending = readOrCreateKey();
      keyPromise = pending;
      pending.then(
        (key) => { if (!key && keyPromise === pending) keyPromise = null; },
        () => { if (keyPromise === pending) keyPromise = null; }
      );
    }
    return keyPromise;
  }

  async function readOrCreateKey() {
    const stored = await readStoredKey();
    if (stored) return stored;
    // The new key is stored encrypted. On a fresh Windows profile that waits
    // until the key behind safeStorage is on disk itself (#1060): a crash in
    // between would leave a key file nothing can decrypt, and every policy
    // signed with it would fail its check on the next start.
    await safeStorageKey.whenDurable();
    const key = crypto.randomBytes(HMAC_KEY_BYTES);
    try {
      const encrypted = (await secretStore.encryptString(key.toString('hex'))).toString('base64');
      await fs.mkdir(path.dirname(keyPath()), { recursive: true });
      // Temp + rename (#1013): a key cut off halfway would leave a policy
      // that can never be verified again.
      await writeFileAtomic(fs, keyPath(), encrypted, { mode: 0o600 });
    } catch (error) {
      log?.warn?.(`[tool-policy] Schlüssel konnte nicht gespeichert werden: ${error?.message || error}`);
      return null;
    }
    return key;
  }

  /**
   * The stored key; null when there is none or it does not decrypt. A key file
   * that is there but cannot be read throws (#512).
   */
  async function readStoredKey() {
    let raw;
    try {
      raw = await readFileWithRetry(fs, keyPath());
    } catch (error) {
      if (error?.code !== 'ENOENT') throw new PolicyKeyUnreadableError(error);
      return null;
    }
    try {
      const cipherText = Buffer.from(raw.trim(), 'base64');
      const { plainText, shouldReEncrypt } = typeof secretStore.decryptWithStatus === 'function'
        ? await secretStore.decryptWithStatus(cipherText)
        : { plainText: await secretStore.decryptString(cipherText), shouldReEncrypt: false };
      const key = Buffer.from(plainText, 'hex');
      if (key.length === HMAC_KEY_BYTES) {
        if (shouldReEncrypt) startReEncryption(plainText);
        return key;
      }
    } catch {
      /* unusable: the caller makes a new one */
    }
    return null;
  }

  /**
   * Starts the re-encryption of the key in the background, once per store:
   * while one is pending or has succeeded, a further read that also asks for
   * it starts no second write of the same file.
   *
   * @param {string} hexKey
   */
  function startReEncryption(hexKey) {
    if (reEncryption) return;
    const pending = reEncryptKey(hexKey);
    reEncryption = pending;
    backgroundWork = pending;
    pending.then((ok) => { if (!ok && reEncryption === pending) reEncryption = null; });
  }

  /**
   * Writes the key again under the current key of the keychain, when Electron
   * says the stored ciphertext should be (#1406): a rotated key, or one of
   * another security level. The key itself stays the same, and so does every
   * signature made with it.
   *
   * No retry beyond the one the atomic write already makes for Windows'
   * transient locks (#1588), by decision: a lost re-encryption is harmless.
   * The old file is left as it was and still decrypts, the key and every
   * signature hold, and the next read of the key file — at the latest the next
   * start — asks for the re-encryption again and tries anew. A retry loop here
   * would add a background writer to the key file for no gain.
   *
   * @param {string} hexKey
   * @returns {Promise<boolean>} whether the key was written; never rejects.
   */
  async function reEncryptKey(hexKey) {
    try {
      await safeStorageKey.whenDurable();
      const encrypted = (await secretStore.encryptString(hexKey)).toString('base64');
      await writeFileAtomic(fs, keyPath(), encrypted, { mode: 0o600 });
      return true;
    } catch (error) {
      log?.warn?.(`[tool-policy] The key could not be encrypted again: ${error?.message || error}`);
      return false;
    }
  }

  /**
   * Resolves once the work the store started on its own in the background —
   * the re-encryption of the key (#1406) — has finished, whether it wrote the
   * file or not. For tests, so they wait for the write itself instead of
   * reading the key file while it is renamed over (#1588).
   *
   * @returns {Promise<void>}
   */
  async function idle() {
    await backgroundWork;
  }

  /**
   * The key a stored signature is checked with. Only a stored key can match
   * it; a new one never would. So while making one would have to wait for the
   * key behind safeStorage (#1060), the check does not: it fails as it would
   * with the new key, and the next change makes the key.
   */
  /** @returns {Promise<Buffer | null | typeof KEY_NOT_MADE_YET>} */
  async function keyToVerify() {
    if (!encryptionAvailable() || !safeStorageKey.wouldWait()) return loadKey();
    return (await readStoredKey()) || KEY_NOT_MADE_YET;
  }

  /** @param {unknown} payload */
  function serializePayload(payload) {
    return JSON.stringify(payload);
  }

  /**
   * @param {Buffer} key
   * @param {string} serialized
   */
  function sign(key, serialized) {
    return crypto.createHmac('sha256', key).update(serialized).digest('hex');
  }

  /**
   * @param {unknown} a
   * @param {unknown} b
   */
  function signaturesEqual(a, b) {
    if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
    try {
      return crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
    } catch {
      return false;
    }
  }

  async function detectLegacyWrite() {
    if (!uiPrefsPath) return false;
    try {
      const raw = await fs.readFile(uiPrefsPath, 'utf8');
      const data = JSON.parse(raw);
      return !!data && typeof data === 'object' && Object.prototype.hasOwnProperty.call(data, 'allowWorkspaceWrite');
    } catch {
      return false;
    }
  }

  /**
   * Liest die Datei und prüft die Signatur. Liefert `{ payload, integrity }`;
   * bei `invalid`/`unsigned` ist payload bereits die Fail-safe-Fassung.
   *
   * @returns {Promise<LoadedPolicy>}
   */
  async function loadFromDisk() {
    let raw;
    try {
      raw = await readFileWithRetry(fs, policyPath());
    } catch (error) {
      if (error && error.code === 'ENOENT') return { payload: null, integrity: INTEGRITY.MISSING };
      // There but unreadable (#512): not the fail-safe of a broken file. The
      // payload grants nothing, and `update` refuses to write over it.
      log?.warn?.(`[tool-policy] Policy-Datei nicht lesbar: ${error?.message || error}`);
      return { payload: failSafePayload(null), integrity: INTEGRITY.UNREADABLE };
    }
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return { payload: failSafePayload(null), integrity: INTEGRITY.INVALID };
    }
    if (!parsed || typeof parsed !== 'object' || parsed.version !== POLICY_FILE_VERSION || !parsed.payload) {
      return { payload: failSafePayload(parsed?.payload), integrity: INTEGRITY.INVALID };
    }
    let key;
    try {
      key = await keyToVerify();
    } catch (error) {
      log?.warn?.(`[tool-policy] ${error?.message || error}`);
      return { payload: failSafePayload(parsed.payload), integrity: INTEGRITY.UNREADABLE };
    }
    if (!key) {
      // Ohne Schlüssel lässt sich nichts verifizieren: Fail-safe, aber Sperren
      // und Muster bleiben wirksam.
      return { payload: failSafePayload(parsed.payload), integrity: INTEGRITY.UNSIGNED };
    }
    if (typeof parsed.signature !== 'string' || !parsed.signature) {
      return { payload: failSafePayload(parsed.payload), integrity: INTEGRITY.UNSIGNED };
    }
    const expected = key === KEY_NOT_MADE_YET ? null : sign(key, serializePayload(parsed.payload));
    if (!signaturesEqual(expected, parsed.signature)) {
      log?.warn?.('[tool-policy] Signatur der Policy-Datei ungültig; Fail-safe aktiv.');
      return { payload: failSafePayload(parsed.payload), integrity: INTEGRITY.INVALID };
    }
    return { payload: normalizePolicyPayload(parsed.payload), integrity: INTEGRITY.OK };
  }

  /** @param {PolicyPayload} payload */
  async function writeToDisk(payload) {
    const target = policyPath();
    const key = await loadKey();
    const serialized = serializePayload(payload);
    const file = { version: POLICY_FILE_VERSION, payload, signature: key ? sign(key, serialized) : null };
    await fs.mkdir(path.dirname(target), { recursive: true });
    // Reads of the same file run all the time (every state refresh), and on
    // Windows one of them can hold the target for a moment — the rename retries.
    await writeFileAtomic(fs, target, JSON.stringify(file), { mode: 0o600 });
  }

  /**
   * @param {PolicyPayload} payload
   * @param {PolicyIntegrity} integrity
   * @returns {PolicySnapshot}
   */
  function snapshot(payload, integrity) {
    return {
      mode: payload.mode,
      rules: allRules(payload),
      globalRules: payload.globalRules,
      workspaceRules: payload.workspaceRules,
      sensitivePathPatterns: payload.sensitivePathPatterns,
      unsandboxedWorkspaces: payload.unsandboxedWorkspaces,
      programAllowances: payload.programAllowances,
      workspaceProgramAllowances: payload.workspaceProgramAllowances,
      environment: payload.environment,
      workspaceEnvironment: payload.workspaceEnvironment,
      workspaceModes: payload.workspaceModes,
      workspaceHosts: payload.workspaceHosts,
      globalHosts: payload.globalHosts,
      workspaceReadFolders: payload.workspaceReadFolders,
      globalReadFolders: payload.globalReadFolders,
      newWorkspaceSandboxOff: payload.newWorkspaceSandboxOff,
      setupLists: payload.setupLists,
      policyVersion: policyVersionOf(payload, integrity),
      integrity,
      encryptionAvailable: encryptionAvailable(),
      legacyWriteMigrated: payload.legacyWriteMigrated,
      revision: payload.revision,
    };
  }

  /**
   * Runs `work` after every write already under way. A failed one reaches its
   * own caller and does not hold up the next.
   *
   * @template T
   * @param {() => Promise<T>} work
   * @returns {Promise<T>}
   */
  function enqueue(work) {
    const task = writeChain.then(work);
    writeChain = task.catch(() => {});
    return task;
  }

  /** Aktueller Stand; legt beim ersten Aufruf eine Standard-Policy an. */
  async function read() {
    const loaded = await loadFromDisk();
    if (loaded.integrity !== INTEGRITY.MISSING) return snapshot(loaded.payload, loaded.integrity);
    // The defaults need no file yet. While the key that signs it would wait
    // for the key behind safeStorage (#1060), a later read or the first
    // change makes the file, rather than every read in the meantime waiting.
    if (encryptionAvailable() && safeStorageKey.wouldWait()) {
      return snapshot(await firstPayload(), INTEGRITY.OK);
    }
    return createDefaults();
  }

  /** The policy of a profile that has none yet. */
  async function firstPayload() {
    const payload = defaultPayload();
    payload.legacyWriteMigrated = await detectLegacyWrite();
    payload.updatedAt = now();
    return payload;
  }

  /**
   * Writes the default policy, in the same queue as every change, and looks
   * again first: a change stored since the read that found no file must not be
   * overwritten with the defaults (#1667).
   */
  function createDefaults() {
    return enqueue(async () => {
      const loaded = await loadFromDisk();
      if (loaded.integrity !== INTEGRITY.MISSING) return snapshot(loaded.payload, loaded.integrity);
      const payload = await firstPayload();
      try {
        await writeToDisk(payload);
      } catch (error) {
        log?.warn?.(`[tool-policy] Policy konnte nicht angelegt werden: ${error?.message || error}`);
      }
      const key = await loadKey().catch(() => null);
      return snapshot(payload, key ? INTEGRITY.OK : INTEGRITY.UNSIGNED);
    });
  }

  /**
   * Serialisierte Änderung: liest den (fail-safe geprüften) Stand, wendet den
   * Updater an, erhöht die Revision und schreibt signiert zurück.
   *
   * @param {PolicyUpdater} updater
   * @returns {Promise<PolicyChange>}
   */
  function update(updater) {
    return enqueue(/** @returns {Promise<PolicyChange>} */ async () => {
      const loaded = await loadFromDisk();
      // Nothing is written over a file that could not be read (#512): its
      // blocks would be gone for good, under a fresh signature.
      if (loaded.integrity === INTEGRITY.UNREADABLE) {
        return { ok: false, error: createMessage('permissions.error.policyUnreadable'), ...snapshot(loaded.payload, loaded.integrity) };
      }
      const base = loaded.integrity === INTEGRITY.MISSING ? defaultPayload() : loaded.payload;
      const draft = normalizePolicyPayload(JSON.parse(JSON.stringify(base)));
      const result = await updater(draft, { encryptionAvailable: encryptionAvailable(), integrity: loaded.integrity });
      if (result && result.error) return { ok: false, error: result.error, ...snapshot(base, loaded.integrity) };
      // Nothing to change after all: no new revision, nothing written.
      if (result && result.unchanged) return { ok: true, unchanged: true, ...snapshot(base, loaded.integrity) };
      const next = normalizePolicyPayload(draft);
      next.revision = base.revision + 1;
      next.updatedAt = now();
      await writeToDisk(next);
      const key = await loadKey().catch(() => null);
      return { ok: true, ...snapshot(next, key ? INTEGRITY.OK : INTEGRITY.UNSIGNED) };
    });
  }

  /**
   * Whether a loosening was confirmed by a person at the machine (#980). The
   * receipt is spent either way.
   *
   * @param {Receipt} confirmation
   * @param {string} action
   * @param {string} [subject]
   */
  function confirmedBy(confirmation, action, subject) {
    return confirmationReceipts.redeem(confirmation, action, subject) === true;
  }

  /** @returns {{ error: Message }} */
  function notConfirmed() {
    return { error: createMessage('permissions.error.notConfirmed') };
  }

  /**
   * The mode the user picks for the chat on screen (#211). "Auto" needs a
   * receipt bound to that chat (#980), and the chat is remembered as
   * confirmed; any other mode forgets it again.
   *
   * With `workspaceRoot` the pick becomes that workspace's default as well
   * (#1337): the user's choice outweighs "Auto is for one chat only". The one
   * receipt covers both — the dialog it came from names the folder.
   *
   * @param {unknown} rawMode
   * @param {{ confirmation?: Receipt, chatId?: unknown, workspaceRoot?: unknown }} [options]
   */
  async function setMode(rawMode, { confirmation = null, chatId = null, workspaceRoot = null } = {}) {
    const mode = normalizeToolPermissionMode(rawMode);
    const chat = chatKey(chatId);
    const root = typeof workspaceRoot === 'string' && workspaceRoot ? workspaceRoot : null;
    return update((draft, { encryptionAvailable: enc }) => {
      if (mode === TOOL_PERMISSION_MODES.AUTO) {
        if (!enc) return { error: createMessage('permissions.error.autoNeedsEncryption') };
        if (!confirmedBy(confirmation, CONFIRMATION_ACTIONS.MODE_AUTO, chat || '')) return notConfirmed();
        if (chat) draft.autoChats = withAutoChat(draft.autoChats, chat);
      } else if (chat) {
        draft.autoChats = draft.autoChats.filter((id) => id !== chat);
      }
      draft.mode = mode;
      if (root && mode === DEFAULT_TOOL_PERMISSION_MODE) delete draft.workspaceModes[root];
      else if (root) draft.workspaceModes[root] = mode;
      return null;
    });
  }

  /**
   * The mode of a chat coming on screen (#211), applied without a prompt.
   * "Auto" only where it was confirmed before, both signed in this file: for
   * this chat, or as the default of the workspace on screen (#413) — a chat
   * that got "Auto" from that default is remembered as confirmed.
   *
   * @param {unknown} rawMode
   * @param {{ chatId?: unknown, workspaceRoot?: unknown }} [options]
   */
  async function restoreMode(rawMode, { chatId = null, workspaceRoot = null } = {}) {
    const mode = normalizeToolPermissionMode(rawMode);
    const chat = chatKey(chatId);
    return update((draft, { encryptionAvailable: enc }) => {
      if (mode === TOOL_PERMISSION_MODES.AUTO) {
        if (!enc) return { error: createMessage('permissions.error.autoNeedsEncryption') };
        const byChat = !!chat && draft.autoChats.includes(chat);
        const byWorkspace = typeof workspaceRoot === 'string' && !!workspaceRoot
          && draft.workspaceModes[workspaceRoot] === TOOL_PERMISSION_MODES.AUTO;
        if (!byChat && !byWorkspace) return notConfirmed();
        if (chat && !byChat) draft.autoChats = withAutoChat(draft.autoChats, chat);
      }
      draft.mode = mode;
      return null;
    });
  }

  /**
   * Result carries `ruleId`: the new rule's, or that of the command rule it repeats (#121).
   *
   * @param {unknown} rawRule
   * @param {{ confirmation?: Receipt }} [options]
   */
  async function addRule(rawRule, { confirmation = null } = {}) {
    /** @type {string | null} */
    let ruleId = null;
    const result = await update((draft, { encryptionAvailable: enc }) => {
      const fields = isRecord(rawRule) ? rawRule : {};
      const id = typeof fields.id === 'string' && fields.id.trim() ? fields.id.trim() : crypto.randomUUID();
      const rule = normalizePermissionRule({ ...fields, id, createdAt: now() });
      if (!rule) return { error: createMessage('permissions.error.invalidRule') };
      if (rule.effect === PERMISSION_RULE_EFFECTS.ALLOW && !enc) {
        return { error: createMessage('permissions.error.allowNeedsEncryption') };
      }
      if (rule.effect === PERMISSION_RULE_EFFECTS.ALLOW
        && !confirmedBy(confirmation, CONFIRMATION_ACTIONS.ALLOW_RULE, permissionRuleSubject(rule))) {
        return notConfirmed();
      }
      if (allRules(draft).some((existing) => existing.id === rule.id)) {
        return { error: createMessage('permissions.error.ruleIdTaken') };
      }
      // Two cards for the same command, both answered with "always", make one
      // rule, not two identical rows in the settings.
      const same = isCommandRule(rule)
        ? (draft.workspaceRules[rule.root] || []).find((existing) => sameCommandRule(existing, rule))
        : null;
      if (same) {
        ruleId = same.id;
        return null;
      }
      ruleId = rule.id;
      if (rule.scope === PERMISSION_RULE_SCOPES.GLOBAL) {
        draft.globalRules.push(rule);
      } else {
        draft.workspaceRules[rule.root] = [...(draft.workspaceRules[rule.root] || []), rule];
      }
      return null;
    });
    return result.ok ? { ...result, ruleId } : result;
  }

  /**
   * Taking a block away needs a receipt for that rule (#980); an allow rule goes freely.
   *
   * @param {unknown} ruleId
   * @param {{ confirmation?: Receipt }} [options]
   */
  async function removeRule(ruleId, { confirmation = null } = {}) {
    const id = typeof ruleId === 'string' ? ruleId.trim() : '';
    return update((draft) => {
      if (!id) return { error: createMessage('permissions.error.ruleIdMissing') };
      const target = allRules(draft).find((rule) => rule.id === id);
      if (target?.effect === PERMISSION_RULE_EFFECTS.DENY
        && !confirmedBy(confirmation, CONFIRMATION_ACTIONS.REMOVE_BLOCK, id)) {
        return notConfirmed();
      }
      let removed = false;
      const before = draft.globalRules.length;
      draft.globalRules = draft.globalRules.filter((rule) => rule.id !== id);
      removed = draft.globalRules.length !== before;
      for (const root of Object.keys(draft.workspaceRules)) {
        const list = draft.workspaceRules[root];
        const filtered = list.filter((rule) => rule.id !== id);
        if (filtered.length !== list.length) removed = true;
        if (filtered.length === 0) delete draft.workspaceRules[root];
        else draft.workspaceRules[root] = filtered;
      }
      return removed ? null : { error: createMessage('permissions.error.ruleNotFound') };
    });
  }

  /**
   * Effekt einer Regel (für die native Bestätigung beim Löschen von Sperren).
   *
   * @param {string} ruleId
   */
  async function findRule(ruleId) {
    const state = await read();
    return state.rules.find((rule) => rule.id === ruleId) || null;
  }

  /**
   * Adding patterns tightens; dropping one needs a receipt for exactly those dropped (#514, #980).
   *
   * @param {unknown} rawPatterns
   * @param {{ confirmation?: Receipt }} [options]
   */
  async function setSensitivePathPatterns(rawPatterns, { confirmation = null } = {}) {
    return update((draft) => {
      const next = normalizeSensitivePathPatterns(rawPatterns);
      const removed = draft.sensitivePathPatterns.filter((pattern) => !next.includes(pattern));
      if (removed.length > 0
        && !confirmedBy(confirmation, CONFIRMATION_ACTIONS.REMOVE_SENSITIVE_PATTERNS, removedPatternsSubject(removed))) {
        return notConfirmed();
      }
      draft.sensitivePathPatterns = next;
      return null;
    });
  }

  /**
   * Switches the sandbox of the execution tools off or back on for one
   * workspace (#357). Off needs `safeStorage`, like every other loosening,
   * and a receipt for that root (#980).
   *
   * @param {unknown} root
   * @param {unknown} enabled
   * @param {{ confirmation?: Receipt }} [options]
   */
  async function setWorkspaceSandbox(root, enabled, { confirmation = null } = {}) {
    return update((draft, { encryptionAvailable: enc }) => {
      if (typeof root !== 'string' || !root) return { error: createMessage('permissions.error.noWorkspace') };
      const others = draft.unsandboxedWorkspaces.filter((entry) => entry !== root);
      if (enabled === true) {
        draft.unsandboxedWorkspaces = others;
        rememberWorkspace(draft, root);
        return null;
      }
      if (!enc) return { error: createMessage('permissions.error.sandboxOffNeedsEncryption') };
      if (!confirmedBy(confirmation, CONFIRMATION_ACTIONS.SANDBOX_OFF, root)) return notConfirmed();
      draft.unsandboxedWorkspaces = [...others, root];
      rememberWorkspace(draft, root);
      return null;
    });
  }

  /**
   * Whether the sandbox is switched off for this workspace (#357).
   *
   * @param {unknown} root
   */
  async function isWorkspaceSandboxDisabled(root) {
    if (typeof root !== 'string' || !root) return false;
    const state = await read();
    return state.unsandboxedWorkspaces.includes(root);
  }

  /**
   * The mode new chats in one workspace start with (#413). `smart` removes the
   * entry. `auto` needs `safeStorage`, like every other loosening, and a
   * receipt for that root unless it is the default already (#980).
   *
   * @param {unknown} root
   * @param {unknown} rawMode
   * @param {{ confirmation?: Receipt }} [options]
   */
  async function setWorkspaceMode(root, rawMode, { confirmation = null } = {}) {
    return update((draft, { encryptionAvailable: enc }) => {
      if (typeof root !== 'string' || !root) return { error: createMessage('permissions.error.noWorkspace') };
      const mode = normalizeToolPermissionMode(rawMode);
      if (mode !== rawMode) return { error: createMessage('permissions.error.unknownMode') };
      if (mode === DEFAULT_TOOL_PERMISSION_MODE) {
        delete draft.workspaceModes[root];
        return null;
      }
      if (mode === TOOL_PERMISSION_MODES.AUTO && !enc) {
        return { error: createMessage('permissions.error.autoNeedsEncryption') };
      }
      if (mode === TOOL_PERMISSION_MODES.AUTO && draft.workspaceModes[root] !== TOOL_PERMISSION_MODES.AUTO
        && !confirmedBy(confirmation, CONFIRMATION_ACTIONS.WORKSPACE_AUTO, root)) {
        return notConfirmed();
      }
      draft.workspaceModes[root] = mode;
      return null;
    });
  }

  /**
   * The default mode of one workspace; `smart` when it has none (#413).
   *
   * @param {unknown} root
   * @returns {Promise<ToolPermissionMode>}
   */
  async function readWorkspaceMode(root) {
    if (typeof root !== 'string' || !root) return DEFAULT_TOOL_PERMISSION_MODE;
    const state = await read();
    return state.workspaceModes[root] || DEFAULT_TOOL_PERMISSION_MODE;
  }

  /**
   * The allowances of one scope (#1119): a workspace's own, or those for every workspace (null).
   *
   * @param {PolicyPayload} draft
   * @param {string | null} root
   * @returns {ProgramAllowance[]}
   */
  function allowanceList(draft, root) {
    return root ? draft.workspaceProgramAllowances[root] || [] : draft.programAllowances;
  }

  /**
   * @param {PolicyPayload} draft
   * @param {string | null} root
   * @param {ProgramAllowance[]} list
   */
  function setAllowanceList(draft, root, list) {
    if (!root) draft.programAllowances = list;
    else if (list.length > 0) draft.workspaceProgramAllowances[root] = list;
    else delete draft.workspaceProgramAllowances[root];
  }

  /**
   * Stores a program allowance (#408) for one workspace (`root`) or for every
   * workspace (`root` null, #1119), replacing the entry of the same program
   * in that scope or — when the dialog changed the program or the scope — the
   * one it was opened for (`replacePath` in `replaceRoot`). Widening needs
   * `safeStorage` and a receipt for the program in its scope (#980); only
   * taking rights away works without — and moving an allowance from every
   * workspace to one of them takes rights away, the other way round does not.
   *
   * `secrets` brings the values of the entry's new credentials by id
   * (#1262); they are encrypted here. A credential without one keeps the
   * value stored for the entry it replaces.
   *
   * @param {unknown} rawEntry
   * @param {{ root?: string | null, replacePath?: string | null, replaceRoot?: string | null, confirmation?: Receipt,
   *   secrets?: Record<string, string> | null }} [options]
   */
  async function setProgramAllowance(rawEntry, { root = null, replacePath = null, replaceRoot = root, confirmation = null, secrets = null } = {}) {
    /** @type {Record<string, string>} */
    const newSecrets = isRecord(secrets) ? /** @type {Record<string, string>} */ (secrets) : {};
    // Ciphertext reaches the disk only once the key behind it is there (#1060).
    if (Object.keys(newSecrets).length > 0 && encryptionAvailable()) await safeStorageKey.whenDurable();
    return update(async (draft, { encryptionAvailable: enc }) => {
      const entry = normalizeProgramAllowance(rawEntry);
      if (!entry) return { error: createMessage('permissions.allowance.error.invalid') };
      if (root !== null && (typeof root !== 'string' || !root)) return { error: createMessage('permissions.error.noWorkspace') };
      const fromRoot = replacePath && typeof replaceRoot === 'string' && replaceRoot ? replaceRoot : (replacePath ? null : root);
      let previous = replacePath ? allowanceList(draft, fromRoot).find((other) => other.path === replacePath) || null : null;
      let previousRoot = previous ? fromRoot : root;
      if (!previous) previous = allowanceList(draft, root).find((other) => other.path === entry.path) || null;
      if (!previous) previousRoot = root;
      const narrowing = !!previous && isNarrowing(previous, entry) && (previousRoot === root || previousRoot === null);
      if (!enc && !narrowing) {
        return { error: createMessage('permissions.allowance.error.needsEncryption') };
      }
      if (!narrowing && !confirmedBy(confirmation, CONFIRMATION_ACTIONS.PROGRAM_ALLOWANCE, programAllowanceSubject(entry.path, root))) {
        return notConfirmed();
      }
      const inPlace = !!previous && previousRoot === root;
      // Another entry for the same program in this scope gives way to this one.
      const kept = allowanceList(draft, root).filter((other) => other === previous || other.path !== entry.path);
      if (!inPlace && kept.length >= PROGRAM_ALLOWANCE_LIMITS.MAX_ENTRIES) {
        return { error: createMessage('permissions.allowance.error.tooMany', { max: PROGRAM_ALLOWANCE_LIMITS.MAX_ENTRIES }) };
      }
      // Added up with the allowance of the other scope (#1119), it must stay
      // one allowance's worth: a run never gets more, so it must not be cut.
      const partners = root
        ? [draft.programAllowances.find((other) => other.path === entry.path && other !== previous)]
        : Object.values(draft.workspaceProgramAllowances).map((list) => list.find((other) => other.path === entry.path && other !== previous));
      if (partners.some((other) => combinationTooLarge(entry, other))) {
        return {
          error: createMessage('permissions.allowance.error.combinedTooLarge', {
            maxDomains: PROGRAM_ALLOWANCE_LIMITS.MAX_DOMAINS,
            maxFolders: PROGRAM_ALLOWANCE_LIMITS.MAX_WRITE_PATHS,
            maxCredentials: PROGRAM_ALLOWANCE_LIMITS.MAX_CREDENTIALS,
            maxVariables: PROGRAM_ALLOWANCE_LIMITS.MAX_VARIABLES,
          }),
        };
      }
      // A credential keeps the value stored for the entry it came from, or
      // brings a new one (#1262) — never the id of another allowance's value.
      for (const credential of entry.credentials) {
        if (Object.hasOwn(newSecrets, credential.id)) {
          const value = typeof newSecrets[credential.id] === 'string' ? newSecrets[credential.id].trim() : '';
          if (credentialValueProblem(value) !== null) return { error: createMessage('permissions.allowance.error.invalid') };
          try {
            draft.allowanceSecrets[credential.id] = (await secretStore.encryptString(value)).toString('base64');
          } catch {
            // The keychain refused: said as missing encryption, and nothing is written.
            return { error: createMessage('permissions.allowance.error.needsEncryption') };
          }
        } else if (!previous?.credentials.some((other) => other.id === credential.id)) {
          return { error: createMessage('permissions.allowance.error.invalid') };
        }
      }
      if (previous && !inPlace) {
        setAllowanceList(draft, previousRoot, allowanceList(draft, previousRoot).filter((other) => other !== previous));
      }
      // An edited entry keeps its place in the list; a new one goes last.
      setAllowanceList(draft, root, inPlace ? kept.map((other) => (other === previous ? entry : other)) : [...kept, entry]);
      return null;
    });
  }

  /**
   * Takes a program allowance away (#408) — a tightening, never refused. `root` null: every workspace.
   *
   * @param {string} programPath
   * @param {{ root?: string | null }} [options]
   */
  async function removeProgramAllowance(programPath, { root = null } = {}) {
    return update((draft) => {
      setAllowanceList(draft, root || null, allowanceList(draft, root || null).filter((entry) => entry.path !== programPath));
      return null;
    });
  }

  /**
   * The allowances a run in `root` gets: those for every workspace and the
   * workspace's own, added up per program (#1119). Without a root only the
   * global ones. A store that cannot be read has none (#408).
   *
   * @param {string | null} [root]
   */
  async function readProgramAllowances(root = null) {
    const state = await read();
    const own = typeof root === 'string' && root ? state.workspaceProgramAllowances?.[root] : [];
    return combineProgramAllowances(state.programAllowances, own);
  }

  /**
   * The payload with its secrets, as far as it was signed: what a failed
   * check leaves holds no allowance, and so no credential either.
   *
   * @returns {Promise<PolicyPayload | null>}
   */
  async function loadSecrets() {
    const loaded = await loadFromDisk();
    return loaded.integrity === INTEGRITY.OK ? loaded.payload : null;
  }

  /** @param {string} cipher */
  async function decrypt(cipher) {
    try {
      return await secretStore.decryptString(Buffer.from(cipher, 'base64'));
    } catch {
      // Another keychain's ciphertext: the caller names the variable as unavailable.
      return null;
    }
  }

  /**
   * The variables a run of `programPath` in `root` gets (#1262): the
   * credentials of its allowances there — global and own added up — whose
   * name and id the approved plan names, decrypted. A value that cannot be
   * decrypted (another keychain, a locked one) is left out and named in
   * `unavailable`, so the run can say why the program is not signed in.
   *
   * Only for the run's environment and for masking its output: the values
   * are never logged and never leave main.
   *
   * @param {string} programPath
   * @param {{ root?: string | null, approved?: Array<{ name: string, id: string }> }} [options]
   * @returns {Promise<{ env: Record<string, string>, unavailable: string[] }>}
   */
  async function readAllowanceCredentials(programPath, { root = null, approved = [] } = {}) {
    /** @type {Record<string, string>} */
    const env = {};
    /** @type {string[]} */
    const unavailable = [];
    const payload = await loadSecrets();
    if (!payload || !Array.isArray(approved) || approved.length === 0) return { env, unavailable };
    const own = typeof root === 'string' && root ? payload.workspaceProgramAllowances[root] : [];
    const entry = combineProgramAllowances(payload.programAllowances, own).find((other) => other.path === programPath);
    for (const credential of entry?.credentials || []) {
      if (!approved.some((other) => other?.id === credential.id && other?.name === credential.name)) continue;
      const value = Object.hasOwn(payload.allowanceSecrets, credential.id) ? await decrypt(payload.allowanceSecrets[credential.id]) : null;
      if (value) env[credential.name] = value;
      else unavailable.push(credential.name);
    }
    return { env, unavailable };
  }

  /**
   * Every stored credential value, decrypted (#1262) — for the list of
   * Snotra's own secrets, which no tool result may carry (concept §5).
   *
   * @returns {Promise<string[]>}
   */
  async function readAllowanceSecretValues() {
    const payload = await loadSecrets();
    if (!payload) return [];
    /** @type {string[]} */
    const out = [];
    for (const cipher of Object.values(payload.allowanceSecrets)) {
      const value = await decrypt(cipher);
      if (value) out.push(value);
    }
    return out;
  }

  /**
   * Keeps hosts open for every run in one workspace (#946) — what a
   * connection card offered, confirmed by the user for that root (#980). A
   * loosening, so it needs `safeStorage`. Hosts already kept are no error.
   *
   * @param {unknown} root
   * @param {unknown} rawHosts
   * @param {{ confirmation?: Receipt }} [options]
   */
  async function addWorkspaceHosts(root, rawHosts, { confirmation = null } = {}) {
    return update((draft, { encryptionAvailable: enc }) => {
      if (typeof root !== 'string' || !root) return { error: createMessage('permissions.error.noWorkspace') };
      const hosts = grantedHosts(rawHosts);
      if (hosts.length === 0) return { error: createMessage('permissions.workspaceHosts.error.invalid') };
      if (!enc) return { error: createMessage('permissions.workspaceHosts.error.needsEncryption') };
      if (!confirmedBy(confirmation, CONFIRMATION_ACTIONS.WORKSPACE_HOSTS, root)) return notConfirmed();
      const kept = draft.workspaceHosts[root] || [];
      const next = [...kept, ...hosts.filter((host) => !kept.includes(host))];
      if (next.length > MAX_WORKSPACE_HOSTS) {
        return { error: createMessage('permissions.workspaceHosts.error.tooMany', { max: MAX_WORKSPACE_HOSTS }) };
      }
      draft.workspaceHosts[root] = next;
      return null;
    });
  }

  /**
   * Closes one host of a workspace again (#946) — a tightening, never refused.
   *
   * @param {unknown} root
   * @param {string} host
   */
  async function removeWorkspaceHost(root, host) {
    return update((draft) => {
      if (typeof root !== 'string' || !root) return { error: createMessage('permissions.error.noWorkspace') };
      const next = (draft.workspaceHosts[root] || []).filter((entry) => entry !== host);
      if (next.length > 0) draft.workspaceHosts[root] = next;
      else delete draft.workspaceHosts[root];
      return null;
    });
  }

  /**
   * Keeps hosts open for every run in every workspace (#1119). Only the
   * settings offer it, never a connection card, and only the forms a card
   * would offer: `host:port` or one level of `*.` above a host, never a
   * shared domain. A loosening: `safeStorage` and a receipt for exactly these
   * hosts.
   *
   * @param {unknown} rawHosts
   * @param {{ confirmation?: Receipt }} [options]
   */
  async function addGlobalHosts(rawHosts, { confirmation = null } = {}) {
    return update((draft, { encryptionAvailable: enc }) => {
      const hosts = grantedHosts(rawHosts);
      if (hosts.length === 0) return { error: createMessage('permissions.workspaceHosts.error.invalid') };
      if (!enc) return { error: createMessage('permissions.workspaceHosts.error.needsEncryption') };
      if (!confirmedBy(confirmation, CONFIRMATION_ACTIONS.GLOBAL_HOSTS, globalHostsSubject(hosts))) return notConfirmed();
      const next = [...draft.globalHosts, ...hosts.filter((host) => !draft.globalHosts.includes(host))];
      if (next.length > MAX_GLOBAL_HOSTS) {
        return { error: createMessage('permissions.globalHosts.error.tooMany', { max: MAX_GLOBAL_HOSTS }) };
      }
      draft.globalHosts = next;
      return null;
    });
  }

  /**
   * Closes a host kept open everywhere (#1119) — a tightening, never refused.
   *
   * @param {string} host
   */
  async function removeGlobalHost(host) {
    return update((draft) => {
      draft.globalHosts = draft.globalHosts.filter((entry) => entry !== host);
      return null;
    });
  }

  /**
   * Keeps files or folders outside the open folder readable without a card
   * (#1461) — and, since #1519, writable — for one workspace (`root`) or for
   * every one (`root` null). A loosening: `safeStorage` and a receipt for
   * exactly these paths, that access and that scope. Whether a path may be
   * granted at all, and for writing in particular, is the caller's check
   * (outside-access); this only stores.
   *
   * One call keeps one access, so the receipt names exactly what it opened.
   * A path already kept is no error: the call replaces its entry, which is
   * how a folder is raised from reading to writing and lowered back again.
   *
   * @param {unknown} rawFolders  `{ path, file?, write? }` entries, all of one access
   * @param {{ root?: string|null, confirmation?: Receipt }} [options]
   */
  async function addReadFolders(rawFolders, { root = null, confirmation = null } = {}) {
    return update((draft, { encryptionAvailable: enc }) => {
      if (root !== null && (typeof root !== 'string' || !root)) return { error: createMessage('permissions.error.noWorkspace') };
      const folders = normalizeReadFolders(rawFolders, Number.MAX_SAFE_INTEGER);
      if (folders.length === 0 || !Array.isArray(rawFolders) || folders.length !== rawFolders.length) {
        return { error: createMessage('permissions.readFolders.error.invalid') };
      }
      // Mixed access in one call would leave the receipt saying less than the
      // call does; the callers never mix.
      const writes = folders.filter((f) => f.write === true).length;
      if (writes !== 0 && writes !== folders.length) return { error: createMessage('permissions.readFolders.error.invalid') };
      if (!enc) return { error: createMessage('permissions.readFolders.error.needsEncryption') };
      const subject = readFoldersSubject(folders.map((f) => f.path), root, writes > 0 ? 'write' : 'read');
      if (!confirmedBy(confirmation, CONFIRMATION_ACTIONS.READ_FOLDERS, subject)) return notConfirmed();
      const kept = root ? draft.workspaceReadFolders[root] || [] : draft.globalReadFolders;
      const next = [
        ...kept.map((entry) => folders.find((f) => f.path === entry.path) || entry),
        ...folders.filter((f) => !kept.some((other) => other.path === f.path)),
      ];
      const max = root ? MAX_WORKSPACE_READ_FOLDERS : MAX_GLOBAL_READ_FOLDERS;
      if (next.length > max) return { error: createMessage('permissions.readFolders.error.tooMany', { max }) };
      if (root) draft.workspaceReadFolders[root] = next;
      else draft.globalReadFolders = next;
      return null;
    });
  }

  /**
   * Takes one read folder away again (#1461) — a tightening, never refused.
   *
   * @param {string} folderPath
   * @param {{ root?: string|null }} [options]
   */
  async function removeReadFolder(folderPath, { root = null } = {}) {
    return update((draft) => {
      if (root !== null && (typeof root !== 'string' || !root)) return { error: createMessage('permissions.error.noWorkspace') };
      if (!root) {
        draft.globalReadFolders = draft.globalReadFolders.filter((f) => f.path !== folderPath);
        return null;
      }
      const next = (draft.workspaceReadFolders[root] || []).filter((f) => f.path !== folderPath);
      if (next.length > 0) draft.workspaceReadFolders[root] = next;
      else delete draft.workspaceReadFolders[root];
      return null;
    });
  }

  /**
   * A kept folder from writing back to reading (#1691) — a tightening, never refused.
   *
   * @param {string} folderPath
   * @param {{ root?: string|null }} [options]
   */
  async function lowerReadFolder(folderPath, { root = null } = {}) {
    return update((draft) => {
      if (root !== null && (typeof root !== 'string' || !root)) return { error: createMessage('permissions.error.noWorkspace') };
      const kept = root ? draft.workspaceReadFolders[root] || [] : draft.globalReadFolders;
      for (const entry of kept) if (entry.path === folderPath) delete entry.write;
      return null;
    });
  }

  /**
   * Every root the policy holds anything for.
   *
   * @param {PolicyPayload} draft
   */
  function rootsWithSettings(draft) {
    return [
      ...draft.unsandboxedWorkspaces,
      ...Object.keys(draft.workspaceRules),
      ...Object.keys(draft.workspaceModes),
      ...Object.keys(draft.workspaceHosts),
      ...Object.keys(draft.workspaceProgramAllowances),
      ...Object.keys(draft.workspaceReadFolders),
      ...Object.keys(draft.workspaceEnvironment),
    ];
  }

  /**
   * While new workspaces start without the sandbox (#1119), a folder whose
   * sandbox setting was decided — by hand or by that default — is known, so
   * it is not taken for a new one again.
   *
   * @param {PolicyPayload} draft
   * @param {unknown} root
   */
  function rememberWorkspace(draft, root) {
    if (draft.newWorkspaceSandboxOff !== true || typeof root !== 'string' || !root) return;
    draft.knownWorkspaces = [...draft.knownWorkspaces.filter((entry) => entry !== root), root].slice(-MAX_KNOWN_WORKSPACES);
  }

  /**
   * @param {PolicyPayload} payload
   * @param {string} root
   */
  function isKnownWorkspace(payload, root) {
    return payload.knownWorkspaces.includes(root) || rootsWithSettings(payload).includes(root);
  }

  /**
   * Whether folders opened for the first time start with the sandbox on
   * (#1119). Off is a loosening: `safeStorage` and a receipt. Every folder
   * there is at that moment — `knownRoots`, the folders Snotra has opened,
   * and every folder the policy holds something for — keeps its setting.
   * On again forgets that list; folders that started without the sandbox in
   * the meantime keep their setting too.
   *
   * @param {unknown} enabled
   * @param {{ confirmation?: Receipt, knownRoots?: unknown }} [options]
   */
  async function setNewWorkspaceSandbox(enabled, { confirmation = null, knownRoots = [] } = {}) {
    return update((draft, { encryptionAvailable: enc }) => {
      if (enabled === true) {
        if (!draft.newWorkspaceSandboxOff) return { unchanged: true };
        draft.newWorkspaceSandboxOff = false;
        draft.knownWorkspaces = [];
        return null;
      }
      if (draft.newWorkspaceSandboxOff) return { unchanged: true };
      if (!enc) return { error: createMessage('permissions.error.sandboxOffNeedsEncryption') };
      if (!confirmedBy(confirmation, CONFIRMATION_ACTIONS.NEW_WORKSPACE_SANDBOX_OFF, '')) return notConfirmed();
      draft.newWorkspaceSandboxOff = true;
      draft.knownWorkspaces = normalizeWorkspaceRoots([
        ...(Array.isArray(knownRoots) ? knownRoots : []),
        ...rootsWithSettings(draft),
      ]).slice(-MAX_KNOWN_WORKSPACES);
      return null;
    });
  }

  /**
   * A folder was opened (#1119). While new workspaces start without the
   * sandbox, a folder not known yet gets its sandbox switched off — written
   * out, so it shows in the settings and keeps that setting when the default
   * changes again. The default itself was confirmed and is signed; without
   * `safeStorage` the folder simply stays isolated. Nothing is written for a
   * folder that is known, or while the default is on.
   *
   * @param {string | null} root
   */
  async function noteWorkspaceOpened(root) {
    if (typeof root !== 'string' || !root) return { ok: true, changed: false };
    const loaded = await loadFromDisk();
    if (!loaded.payload || loaded.payload.newWorkspaceSandboxOff !== true || isKnownWorkspace(loaded.payload, root)) {
      return { ok: true, changed: false };
    }
    const result = await update((draft, { encryptionAvailable: enc }) => {
      if (draft.newWorkspaceSandboxOff !== true || isKnownWorkspace(draft, root) || !enc) return { unchanged: true };
      draft.unsandboxedWorkspaces = [...draft.unsandboxedWorkspaces.filter((entry) => entry !== root), root];
      rememberWorkspace(draft, root);
      return null;
    });
    return { ...result, changed: result.ok === true && !('unchanged' in result) };
  }

  /**
   * "Reset sandbox for this workspace" (#1119): the sandbox back on, its own
   * programs and hosts gone. What applies in every workspace stays. Only
   * takes rights away.
   *
   * @param {unknown} root
   */
  async function resetWorkspaceSandbox(root) {
    return update((draft) => {
      if (typeof root !== 'string' || !root) return { error: createMessage('permissions.error.noWorkspace') };
      draft.unsandboxedWorkspaces = draft.unsandboxedWorkspaces.filter((entry) => entry !== root);
      delete draft.workspaceProgramAllowances[root];
      delete draft.workspaceHosts[root];
      delete draft.workspaceReadFolders[root];
      // What was seen of its setup list goes with the grants (#1584): the list asks again.
      delete draft.setupLists[root];
      rememberWorkspace(draft, root);
      return null;
    });
  }

  /**
   * "Reset the sandbox everywhere" (#1119): on in every workspace and in new
   * ones, every program and host allowance gone, the global ones included.
   * Only takes rights away, so it needs no receipt; the settings ask anyway,
   * because it is broad.
   */
  async function resetSandboxEverywhere() {
    return update((draft) => {
      draft.unsandboxedWorkspaces = [];
      draft.programAllowances = [];
      draft.workspaceProgramAllowances = {};
      draft.workspaceHosts = {};
      draft.globalHosts = [];
      draft.workspaceReadFolders = {};
      draft.globalReadFolders = [];
      draft.newWorkspaceSandboxOff = false;
      draft.knownWorkspaces = [];
      return null;
    });
  }

  // "Reset workspace rules" is the workspace's whole policy: the sandbox
  // opt-out (#357), the default mode (#413), the hosts kept open (#946) and
  // its own program allowances (#1119) go with the rules. When blocks or "Always ask" go too, that is a loosening
  // and needs a receipt for the root (#514, #980).
  /**
   * @param {unknown} root
   * @param {{ confirmation?: Receipt }} [options]
   */
  async function resetWorkspaceRules(root, { confirmation = null } = {}) {
    return update((draft) => {
      if (typeof root === 'string' && root) {
        const losesProtection = (draft.workspaceRules[root] || []).some((rule) => rule.effect === PERMISSION_RULE_EFFECTS.DENY)
          || draft.workspaceModes[root] === TOOL_PERMISSION_MODES.ASK_ALL;
        if (losesProtection && !confirmedBy(confirmation, CONFIRMATION_ACTIONS.RESET_WORKSPACE, root)) return notConfirmed();
        delete draft.workspaceRules[root];
        draft.unsandboxedWorkspaces = draft.unsandboxedWorkspaces.filter((entry) => entry !== root);
        delete draft.workspaceModes[root];
        delete draft.workspaceHosts[root];
        delete draft.workspaceProgramAllowances[root];
        delete draft.workspaceReadFolders[root];
        delete draft.workspaceEnvironment[root];
        delete draft.setupLists[root];
        rememberWorkspace(draft, root);
      }
      return null;
    });
  }

  /**
   * The widest action: always asked, so always a receipt (#514, #980).
   *
   * @param {{ confirmation?: Receipt }} [options]
   */
  async function resetAll({ confirmation = null } = {}) {
    return update((draft) => {
      if (!confirmedBy(confirmation, CONFIRMATION_ACTIONS.RESET_ALL, '')) return notConfirmed();
      const fresh = defaultPayload();
      draft.mode = fresh.mode;
      draft.globalRules = [];
      draft.workspaceRules = {};
      draft.sensitivePathPatterns = [];
      draft.unsandboxedWorkspaces = [];
      draft.programAllowances = [];
      draft.workspaceProgramAllowances = {};
      draft.environment = [];
      draft.workspaceEnvironment = {};
      draft.workspaceModes = {};
      draft.workspaceHosts = {};
      draft.globalHosts = [];
      draft.workspaceReadFolders = {};
      draft.globalReadFolders = [];
      draft.newWorkspaceSandboxOff = false;
      draft.knownWorkspaces = [];
      draft.autoChats = [];
      draft.setupLists = {};
      draft.legacyWriteMigrated = false;
      return null;
    });
  }

  async function clearLegacyMigrationNotice() {
    return update((draft) => {
      draft.legacyWriteMigrated = false;
      return null;
    });
  }

  // Environment variables for every run (#1560), under the store's rules.
  const environment = createPolicyEnvironment({ update, read, confirmedBy });
  // A workspace's setup list accepted (#1584), under the store's rules.
  const setupLists = createPolicySetupLists({ update, confirmedBy, now });
  // A workspace's grants carried to the folder it was moved to (#1585), under the store's rules.
  const workspaceMove = createPolicyWorkspaceMove({ update, confirmedBy, path });
  // A grant for every workspace handed to one of them (#1691): only tightens.
  const grantMove = createPolicyGrantMove({ update });

  return {
    INTEGRITY,
    getPolicyPath: policyPath,
    getKeyPath: keyPath,
    read,
    setMode,
    restoreMode,
    addRule,
    removeRule,
    findRule,
    setSensitivePathPatterns,
    setWorkspaceSandbox,
    isWorkspaceSandboxDisabled,
    setWorkspaceMode,
    readWorkspaceMode,
    setProgramAllowance,
    removeProgramAllowance,
    readProgramAllowances,
    readAllowanceCredentials,
    readAllowanceSecretValues,
    setEnvironmentVariable: environment.setEnvironmentVariable,
    removeEnvironmentVariable: environment.removeEnvironmentVariable,
    readEnvironment: environment.readEnvironment,
    addWorkspaceHosts,
    removeWorkspaceHost,
    addGlobalHosts,
    removeGlobalHost,
    addReadFolders,
    removeReadFolder,
    lowerReadFolder,
    acceptSetupList: setupLists.acceptSetupList,
    grantLike: setupLists.grantLike,
    setupListRecordOf: setupLists.recordOf,
    moveWorkspace: workspaceMove.moveWorkspace,
    moveGrantToWorkspace: grantMove.moveGrantToWorkspace,
    setNewWorkspaceSandbox,
    noteWorkspaceOpened,
    resetWorkspaceSandbox,
    resetSandboxEverywhere,
    resetWorkspaceRules,
    resetAll,
    clearLegacyMigrationNotice,
    idle,
  };
}

module.exports = {
  createToolPolicyStore,
  POLICY_FILENAME,
  POLICY_KEY_FILENAME,
  POLICY_FILE_VERSION,
  INTEGRITY,
  MAX_WORKSPACE_HOSTS,
  MAX_GLOBAL_HOSTS,
  MAX_AUTO_CHATS,
};
