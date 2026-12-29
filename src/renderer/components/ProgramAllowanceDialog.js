import contracts from '../generated/contracts.js';
import { programLabel, tildePath } from '../utils/program-allowance-view.js';
import { isCancelledResult } from '../state/tool-permissions.js';
import { onLocaleChange, t, tMessage } from '../i18n.js';

const {
  parseDomainInput,
  credentialNameProblem,
  credentialValueProblem,
  variableNameProblem,
  variableValueProblem,
  isRedirectVariable,
  suggestedCredentialName,
  CREDENTIAL_NAME_PROBLEMS,
  CREDENTIAL_VALUE_PROBLEMS,
  VARIABLE_VALUE_PROBLEMS,
  PROGRAM_ALLOWANCE_LIMITS,
} = contracts;

const WARNING_ICON =
  '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4"/><path d="M12 17h.01"/></svg>';

const REMOVE_ICON =
  '<svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M3.47 3.47a.75.75 0 0 1 1.06 0L8 6.94l3.47-3.47a.75.75 0 1 1 1.06 1.06L9.06 8l3.47 3.47a.75.75 0 1 1-1.06 1.06L8 9.06l-3.47 3.47a.75.75 0 0 1-1.06-1.06L6.94 8 3.47 4.53a.75.75 0 0 1 0-1.06z"/></svg>';

/** How long typing in the program field waits before asking main (ms). */
const RESOLVE_DELAY_MS = 300;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = text;
  return node;
}

/**
 * The dialog that adds or edits a program allowance (#408) — opened from
 * the kit's list *Commands* (#1696), where the allowances stand.
 *
 * "Applies to" chooses the scope: the workspace the page shows, preselected,
 * or every workspace, the deliberate choice. Without a workspace to offer
 * only every workspace is possible. Main resolves the program and checks
 * every folder itself and asks in a native dialog before anything widens the
 * sandbox; the dialog here only helps to fill it in. A cancelled native
 * dialog leaves the form open and as it was.
 *
 * Credentials (#1262) are write-only: a saved one comes back as its variable
 * and an id, never its value. It can be renamed, replaced with a new value,
 * or removed; a typed value lives in this dialog only until it is saved or
 * closed.
 */
export function initProgramAllowanceDialog({ api, toolPermissions }) {
  const overlay = document.getElementById('program-allowance-overlay');
  const dialog = document.getElementById('dialog-program-allowance');
  const dialogTitle = document.getElementById('dialog-program-allowance-title');
  const btnClose = document.getElementById('btn-program-allowance-close');
  const btnCancel = document.getElementById('btn-program-allowance-cancel');
  const btnSave = document.getElementById('btn-program-allowance-save');
  const formError = document.getElementById('allowance-form-error');
  const fieldProgram = document.getElementById('allowance-field-program');
  const programStatus = document.getElementById('allowance-program-status');
  // A helper script (#1418): the switch, what it means, and a changed file.
  const scriptRow = document.getElementById('allowance-script-row');
  const fieldScript = /** @type {HTMLInputElement|null} */ (document.getElementById('allowance-field-script'));
  const scriptWarning = document.getElementById('allowance-script-warning');
  const scriptChanged = document.getElementById('allowance-script-changed');
  const scopeWorkspace = document.getElementById('allowance-scope-workspace');
  const scopeGlobal = document.getElementById('allowance-scope-global');
  const scopeRoot = document.getElementById('allowance-scope-root');
  const scopeDesc = document.getElementById('allowance-scope-desc');
  const fieldDomains = document.getElementById('allowance-field-domains');
  const domainsInvalid = document.getElementById('allowance-domains-invalid');
  const folderList = document.getElementById('allowance-folder-list');
  const foldersNone = document.getElementById('allowance-folders-none');
  const btnFolderAdd = document.getElementById('btn-allowance-folder-add');
  // The folders and files the program may read (#1538).
  const readList = document.getElementById('allowance-read-list');
  const readsNone = document.getElementById('allowance-reads-none');
  const btnReadAdd = document.getElementById('btn-allowance-read-add');
  const btnReadAddFile = document.getElementById('btn-allowance-read-add-file');
  const trustdGroup = document.getElementById('allowance-trustd-group');
  const fieldTrustd = document.getElementById('allowance-field-trustd');
  const credentialList = document.getElementById('allowance-credential-list');
  const credentialsHead = document.getElementById('allowance-credentials-head');
  const credentialsWarning = document.getElementById('allowance-credentials-warning');
  const credentialsError = document.getElementById('allowance-credentials-error');
  const btnCredentialAdd = document.getElementById('btn-allowance-credential-add');
  // Plain variables (#1554): name and value, both visible.
  const variableList = document.getElementById('allowance-variable-list');
  const variablesHead = document.getElementById('allowance-variables-head');
  const variablesError = document.getElementById('allowance-variables-error');
  const btnVariableAdd = document.getElementById('btn-allowance-variable-add');
  // One row per right (#1558): the <details> that opens it, and the span that
  // says what is set while it is closed.
  const permDomains = document.getElementById('allowance-perm-domains');
  const permFolders = document.getElementById('allowance-perm-folders');
  const permReads = document.getElementById('allowance-perm-reads');
  const permVariables = document.getElementById('allowance-variables-group');
  const permCredentials = document.getElementById('allowance-credentials-group');
  const summaryDomains = document.getElementById('allowance-summary-domains');
  const summaryFolders = document.getElementById('allowance-summary-folders');
  const summaryReads = document.getElementById('allowance-summary-reads');
  const summaryTrustd = document.getElementById('allowance-summary-trustd');
  const summaryVariables = document.getElementById('allowance-summary-variables');
  const summaryCredentials = document.getElementById('allowance-summary-credentials');

  if (!overlay || !dialog || !toolPermissions) {
    return { open() {}, close() {}, isOpen: () => false };
  }

  /** The entry the dialog edits and the scope it lives in; null while adding. */
  let editing = null;
  /** The workspace "This workspace" means here, or null when there is none. */
  let workspace = null;
  let folders = [];
  /** What the program may read outside the open folder (#1538). */
  let reads = [];
  /**
   * The credential rows: `id` is set for one that is saved, `replacing` while
   * a saved one gets a new value, `value` is what was typed.
   * @type {Array<{ key: number, name: string, id: string|null, replacing: boolean, value: string }>}
   */
  let credentials = [];
  let credentialKey = 0;
  /** The row and field that refused the save, marked until it is edited. */
  let credentialError = null;
  /**
   * The plain variable rows (#1554): name and value as typed.
   * @type {Array<{ key: number, name: string, value: string }>}
   */
  let variables = [];
  let variableKey = 0;
  /** The variable row and field that refused the save. */
  let variableError = null;
  let lastFocus = null;
  let saving = false;
  let resolveTimer = null;
  let resolveSeq = 0;
  /** Called with main's answer once an allowance is stored. */
  let onSaved = null;
  let onClosed = null;
  /** Last answer for the program field: {state: 'hint'|'checking'|'found'|'error', text}. */
  let programState = { state: 'hint', text: '' };
  /** What main said the program field is (#1418): a script with interpreter and fingerprint, or one that could be. */
  let programInfo = null;

  const state = () => toolPermissions.get() || {};
  const homeDir = () => (typeof state().homeDir === 'string' ? state().homeDir : '');
  const isMac = () => state().platform === 'darwin';

  function setText(node, text) {
    if (!node) return;
    node.textContent = text || '';
    node.classList.toggle('hidden', !text);
  }

  /** Whatever went wrong on the way to main shows as the form's error. */
  function showFailure(error) {
    saving = false;
    btnSave.disabled = false;
    setText(formError, error?.message || t('settings.instant.failed'));
  }

  function renderProgramStatus() {
    if (!programStatus) return;
    const { state: kind, text } = programState;
    programStatus.textContent = kind === 'hint' ? t('allowanceDialog.program.hint') : text;
    programStatus.classList.toggle('error', kind === 'error');
    renderScript();
  }

  /** The program field's text for what main found: a program, or a helper script and its interpreter. */
  function foundText(info) {
    return info?.script
      ? t('allowanceDialog.program.script', {
        interpreter: programLabel(info.script.interpreter),
        path: tildePath(info.path, homeDir()),
      })
      : t('allowanceDialog.program.found', { path: tildePath(info?.path || '', homeDir()) });
  }

  /**
   * The helper-script switch (#1418): offered for a script that could also run
   * as a program; a file that cannot be executed is a script without asking.
   * The warning stands whenever the entry is a script.
   */
  function renderScript() {
    const found = programState.state === 'found' && programInfo;
    const offered = !!found && programInfo.scriptCapable === true && (fieldScript?.checked === true || !programInfo.script);
    // The class, not the attribute: the switch row's own display would win over `hidden`.
    scriptRow?.classList.toggle('hidden', !offered);
    scriptWarning?.classList.toggle('hidden', !(found && programInfo.script));
    const before = editing?.entry?.script?.sha256;
    const changed = !!found && !!before && !!programInfo.script && programInfo.path === editing.entry.path
      && programInfo.script.sha256 !== before;
    setText(scriptChanged, changed ? t('allowanceDialog.script.changed') : '');
  }

  /**
   * One list of paths with a remove button each: the folders the program may
   * write in, and since #1538 the ones it may read. Both lists look and
   * behave the same; only the label of the remove button says which it is.
   *
   * @param {{ list: Element|null, none: Element|null, add: Element|null,
   *   paths: string[], removeKey: string, set: (next: string[]) => void }} view
   */
  function renderPathList({ list, none, add, paths, removeKey, set }) {
    if (!list) return;
    list.replaceChildren();
    for (const folder of paths) {
      const item = el('li', 'allowance-folder');
      const label = el('span', 'allowance-folder__path', tildePath(folder, homeDir()));
      label.title = folder;
      const remove = el('button', 'allowance-folder__remove');
      remove.type = 'button';
      remove.innerHTML = REMOVE_ICON;
      remove.setAttribute('aria-label', t(removeKey, { folder: tildePath(folder, homeDir()) }));
      remove.addEventListener('click', () => {
        const at = paths.indexOf(folder);
        set(paths.filter((other) => other !== folder));
        const buttons = list.querySelectorAll('.allowance-folder__remove');
        (buttons[Math.min(at, buttons.length - 1)] || add)?.focus();
      });
      item.append(label, remove);
      list.append(item);
    }
    if (none) none.hidden = paths.length > 0;
    renderSummaries();
  }

  function renderFolders() {
    renderPathList({
      list: folderList,
      none: foldersNone,
      add: btnFolderAdd,
      paths: folders,
      removeKey: 'allowanceDialog.folders.remove',
      set: (next) => {
        folders = next;
        renderFolders();
      },
    });
  }

  /** The folders and files the program may read (#1538). */
  function renderReads() {
    renderPathList({
      list: readList,
      none: readsNone,
      add: btnReadAdd,
      paths: reads,
      removeKey: 'allowanceDialog.reads.remove',
      set: (next) => {
        reads = next;
        renderReads();
      },
    });
  }

  function focusVariable(key, field) {
    const node = variableList?.querySelector(`[data-variable="${key}"] [data-field="${field}"]`);
    node?.focus();
  }

  function showVariableError(refusal) {
    variableError = refusal ? { key: refusal.key, field: refusal.field } : null;
    setText(variablesError, refusal?.error || '');
  }

  function clearVariableError(key, field, input) {
    if (variableError?.key !== key || variableError.field !== field) return;
    showVariableError(null);
    input.setAttribute('aria-invalid', 'false');
    input.removeAttribute('aria-describedby');
  }

  /**
   * One row per plain variable (#1554): the name, the value, and under both
   * a note where the sandbox sets that variable itself.
   */
  function renderVariables() {
    if (!variableList) return;
    variableList.replaceChildren();
    for (const row of variables) {
      const item = el('li', 'allowance-credential');
      item.dataset.variable = String(row.key);

      const nameInput = el('input', 'modal-input modal-input--mono allowance-credential__name');
      const nameRefused = variableError?.key === row.key && variableError.field === 'name';
      nameInput.type = 'text';
      nameInput.value = row.name;
      nameInput.dataset.field = 'name';
      nameInput.autocomplete = 'off';
      nameInput.spellcheck = false;
      nameInput.placeholder = 'TMPDIR';
      nameInput.maxLength = PROGRAM_ALLOWANCE_LIMITS.MAX_CREDENTIAL_NAME_CHARS;
      nameInput.setAttribute('aria-label', t('allowanceDialog.variables.name'));
      nameInput.setAttribute('aria-invalid', nameRefused ? 'true' : 'false');
      if (nameRefused) nameInput.setAttribute('aria-describedby', 'allowance-variables-error');
      nameInput.addEventListener('input', () => {
        row.name = nameInput.value;
        clearVariableError(row.key, 'name', nameInput);
        // The note and the labels follow the name as it is typed.
        renderVariableNote(item, row);
        relabelVariable(item, row);
        renderSummaries();
      });

      const valueInput = el('input', 'modal-input modal-input--mono allowance-variable__value');
      const valueRefused = variableError?.key === row.key && variableError.field === 'value';
      valueInput.type = 'text';
      valueInput.value = row.value;
      valueInput.dataset.field = 'value';
      valueInput.autocomplete = 'off';
      valueInput.spellcheck = false;
      valueInput.placeholder = t('allowanceDialog.variables.valuePlaceholder');
      valueInput.maxLength = PROGRAM_ALLOWANCE_LIMITS.MAX_VARIABLE_VALUE_CHARS;
      valueInput.setAttribute('aria-invalid', valueRefused ? 'true' : 'false');
      if (valueRefused) valueInput.setAttribute('aria-describedby', 'allowance-variables-error');
      valueInput.addEventListener('input', () => {
        row.value = valueInput.value;
        clearVariableError(row.key, 'value', valueInput);
        renderSummaries();
      });

      const remove = el('button', 'allowance-folder__remove allowance-credential__remove');
      remove.type = 'button';
      remove.innerHTML = REMOVE_ICON;
      remove.dataset.field = 'remove';
      remove.addEventListener('click', () => {
        const at = variables.indexOf(row);
        variables = variables.filter((other) => other !== row);
        if (variableError?.key === row.key) showVariableError(null);
        renderVariables();
        const next = variables[Math.min(at, variables.length - 1)];
        if (next) focusVariable(next.key, 'remove');
        else btnVariableAdd?.focus();
      });

      item.append(nameInput, valueInput, remove);
      renderVariableNote(item, row);
      relabelVariable(item, row);
      variableList.append(item);
    }
    if (variablesHead) variablesHead.hidden = variables.length === 0;
    if (btnVariableAdd) btnVariableAdd.hidden = variables.length >= PROGRAM_ALLOWANCE_LIMITS.MAX_VARIABLES;
    renderSummaries();
  }

  /** What the sandbox sets itself is said under the row it is set in. */
  function renderVariableNote(item, row) {
    const existing = item.querySelector('[data-field="note"]');
    const name = row.name.trim();
    if (!isRedirectVariable(name)) {
      existing?.remove();
      item.querySelector('[data-field="value"]')?.removeAttribute('aria-describedby');
      return;
    }
    const text = t('allowanceDialog.variables.redirect', { name: name.toUpperCase() });
    const note = existing || el('p', 'modal-hint allowance-credential__note allowance-variable__note');
    note.dataset.field = 'note';
    note.id = `allowance-variable-note-${row.key}`;
    note.textContent = text;
    if (!existing) item.append(note);
    item.querySelector('[data-field="value"]')?.setAttribute('aria-describedby', note.id);
  }

  /** The labels that name the variable, after it was typed. */
  function relabelVariable(item, row) {
    const name = row.name.trim();
    item.querySelector('[data-field="value"]')?.setAttribute('aria-label', name
      ? `${t('allowanceDialog.variables.value')} ${name}`
      : t('allowanceDialog.variables.value'));
    item.querySelector('[data-field="remove"]')?.setAttribute('aria-label', name
      ? t('allowanceDialog.variables.remove', { name })
      : t('allowanceDialog.variables.removeUnnamed'));
  }

  function addVariable() {
    if (variables.length >= PROGRAM_ALLOWANCE_LIMITS.MAX_VARIABLES) return;
    variableKey += 1;
    variables = [...variables, { key: variableKey, name: '', value: '' }];
    renderVariables();
    focusVariable(variableKey, 'name');
  }

  /**
   * What the dialog sends for its variables, or the first row it refuses:
   * the same checks main makes, so the field can be pointed at.
   */
  function collectVariables() {
    const out = [];
    const seen = new Set();
    for (const row of variables) {
      const name = row.name.trim();
      const nameProblem = variableNameProblem(name);
      if (nameProblem === CREDENTIAL_NAME_PROBLEMS.EMPTY) {
        return { error: t('permissions.allowance.error.variableNameEmpty'), key: row.key, field: 'name' };
      }
      if (nameProblem === CREDENTIAL_NAME_PROBLEMS.RESERVED) {
        return { error: t('permissions.allowance.error.variableNameReserved', { name }), key: row.key, field: 'name' };
      }
      if (nameProblem) return { error: t('permissions.allowance.error.credentialNameInvalid', { name }), key: row.key, field: 'name' };
      if (seen.has(name)) return { error: t('permissions.allowance.error.credentialNameTwice', { name }), key: row.key, field: 'name' };
      seen.add(name);
      const value = row.value.trim();
      const valueProblem = variableValueProblem(value);
      if (valueProblem) {
        const key = {
          [VARIABLE_VALUE_PROBLEMS.EMPTY]: 'permissions.allowance.error.variableValueEmpty',
          [VARIABLE_VALUE_PROBLEMS.LONG]: 'permissions.allowance.error.variableValueLong',
        }[valueProblem] || 'permissions.allowance.error.variableValueInvalid';
        return {
          error: t(key, { name, max: PROGRAM_ALLOWANCE_LIMITS.MAX_VARIABLE_VALUE_CHARS }),
          key: row.key,
          field: 'value',
        };
      }
      out.push({ name, value });
    }
    return { variables: out };
  }

  /** The rows of rights, in the order they stand in. */
  function permRows() {
    return [permDomains, permFolders, permReads, trustdGroup, permVariables, permCredentials].filter(Boolean);
  }

  /**
   * What a closed row says (#1558): the first entry in full, and a pill with
   * how many more there are. The first entry is what identifies an allowance
   * at a glance — "3 folders" would not.
   *
   * @param {Element|null} node   the summary's span
   * @param {string[]} entries    what is set, already written for the eye
   */
  function renderSummary(node, entries) {
    if (!node) return;
    node.replaceChildren();
    if (entries.length === 0) {
      node.append(el('span', null, t('allowanceDialog.summary.none')));
      return;
    }
    const first = el('span', 'allowance-perm__path', entries[0]);
    first.title = entries[0];
    node.append(first);
    if (entries.length > 1) {
      node.append(el('span', 'allowance-perm__more', t('allowanceDialog.summary.more', { count: entries.length - 1 })));
    }
  }

  /** Certificates: the warning colour, with the words — never the colour alone. */
  function renderTrustdSummary() {
    if (!summaryTrustd) return;
    summaryTrustd.replaceChildren();
    if (fieldTrustd?.checked !== true) {
      summaryTrustd.append(el('span', null, t('allowanceDialog.summary.off')));
      return;
    }
    const badge = el('span', 'allowance-perm__badge');
    badge.innerHTML = WARNING_ICON;
    badge.append(document.createTextNode(t('allowanceDialog.summary.trustd')));
    summaryTrustd.append(badge);
  }

  function domainLines() {
    return fieldDomains.value.split('\n').map((line) => line.trim()).filter(Boolean);
  }

  function renderSummaries() {
    renderSummary(summaryDomains, domainLines());
    renderSummary(summaryFolders, folders.map((path) => tildePath(path, homeDir())));
    renderSummary(summaryReads, reads.map((path) => tildePath(path, homeDir())));
    renderTrustdSummary();
    renderSummary(summaryVariables, variables.map((row) => {
      const name = row.name.trim() || t('allowanceDialog.variables.name');
      return row.value.trim() ? `${name}=${row.value.trim()}` : name;
    }));
    renderSummary(summaryCredentials, credentials.map((row) => row.name.trim() || t('allowanceDialog.credentials.name')));
  }

  function credentialRowLabel(row) {
    return row.name.trim() || null;
  }

  function focusCredential(key, field) {
    const node = credentialList?.querySelector(`[data-credential="${key}"] [data-field="${field}"]`);
    node?.focus();
  }

  /** One row per credential: the variable, then the value or its saved state. */
  function renderCredentials() {
    if (!credentialList) return;
    credentialList.replaceChildren();
    for (const row of credentials) {
      const name = credentialRowLabel(row);
      const item = el('li', 'allowance-credential');
      item.dataset.credential = String(row.key);

      const nameInput = el('input', 'modal-input modal-input--mono allowance-credential__name');
      const nameRefused = credentialError?.key === row.key && credentialError.field === 'name';
      nameInput.type = 'text';
      nameInput.value = row.name;
      nameInput.dataset.field = 'name';
      nameInput.autocomplete = 'off';
      nameInput.spellcheck = false;
      nameInput.placeholder = 'GH_TOKEN';
      nameInput.maxLength = PROGRAM_ALLOWANCE_LIMITS.MAX_CREDENTIAL_NAME_CHARS;
      nameInput.setAttribute('aria-label', t('allowanceDialog.credentials.name'));
      nameInput.setAttribute('aria-invalid', nameRefused ? 'true' : 'false');
      if (nameRefused) nameInput.setAttribute('aria-describedby', 'allowance-credentials-error');
      nameInput.addEventListener('input', () => {
        row.name = nameInput.value;
        clearCredentialError(row.key, 'name', nameInput);
        // The buttons speak of the variable; keep their names in step.
        relabelCredential(item, row);
      });

      const value = el('div', 'allowance-credential__value');
      const saved = !!row.id && !row.replacing;
      if (saved) {
        const masked = el('span', 'allowance-credential__masked', '••••••••');
        masked.setAttribute('aria-hidden', 'true');
        const replace = el('button', 'btn-secondary allowance-credential__action', t('allowanceDialog.credentials.replace'));
        replace.type = 'button';
        replace.dataset.field = 'replace';
        replace.addEventListener('click', () => {
          row.replacing = true;
          row.value = '';
          renderCredentials();
          focusCredential(row.key, 'value');
        });
        value.append(masked, replace);
      } else {
        // Not mono: it only ever shows dots, and its placeholder reads as a sentence.
        const valueInput = el('input', 'modal-input allowance-credential__secret');
        const valueRefused = credentialError?.key === row.key && credentialError.field === 'value';
        valueInput.type = 'password';
        valueInput.value = row.value;
        valueInput.dataset.field = 'value';
        valueInput.autocomplete = 'off';
        valueInput.spellcheck = false;
        valueInput.placeholder = t('allowanceDialog.credentials.valuePlaceholder');
        valueInput.maxLength = PROGRAM_ALLOWANCE_LIMITS.MAX_SECRET_CHARS + 64;
        valueInput.setAttribute('aria-invalid', valueRefused ? 'true' : 'false');
        if (valueRefused) valueInput.setAttribute('aria-describedby', 'allowance-credentials-error');
        valueInput.addEventListener('input', () => {
          row.value = valueInput.value;
          clearCredentialError(row.key, 'value', valueInput);
        });
        value.append(valueInput);
        if (row.id) {
          const keep = el('button', 'btn-secondary allowance-credential__action', t('allowanceDialog.credentials.keep'));
          keep.type = 'button';
          keep.dataset.field = 'keep';
          keep.addEventListener('click', () => {
            row.replacing = false;
            row.value = '';
            if (credentialError?.key === row.key) showCredentialError(null);
            renderCredentials();
            focusCredential(row.key, 'replace');
          });
          value.append(keep);
        }
      }

      const remove = el('button', 'allowance-folder__remove allowance-credential__remove');
      remove.type = 'button';
      remove.innerHTML = REMOVE_ICON;
      remove.dataset.field = 'remove';
      remove.addEventListener('click', () => {
        const at = credentials.indexOf(row);
        credentials = credentials.filter((other) => other !== row);
        if (credentialError?.key === row.key) showCredentialError(null);
        renderCredentials();
        const next = credentials[Math.min(at, credentials.length - 1)];
        if (next) focusCredential(next.key, 'remove');
        else btnCredentialAdd?.focus();
      });

      item.append(nameInput, value, remove);
      if (saved) {
        const note = el('p', 'modal-hint allowance-credential__note', t('allowanceDialog.credentials.saved'));
        note.id = `allowance-credential-note-${row.key}`;
        item.append(note);
      }
      relabelCredential(item, row);
      credentialList.append(item);
    }
    const any = credentials.length > 0;
    if (credentialsHead) credentialsHead.hidden = !any;
    // The guidance comes with the first token, before one is pasted.
    if (credentialsWarning) credentialsWarning.hidden = !any;
    if (btnCredentialAdd) btnCredentialAdd.hidden = credentials.length >= PROGRAM_ALLOWANCE_LIMITS.MAX_CREDENTIALS;
    renderSummaries();
  }

  /** The labels that name the variable, after it was typed. */
  function relabelCredential(item, row) {
    const name = credentialRowLabel(row);
    const valueInput = item.querySelector('[data-field="value"]');
    valueInput?.setAttribute('aria-label', name
      ? `${t('allowanceDialog.credentials.value')} ${name}`
      : t('allowanceDialog.credentials.value'));
    const replace = item.querySelector('[data-field="replace"]');
    if (replace) {
      replace.setAttribute('aria-label', t('allowanceDialog.credentials.replace.label', { name: name || '' }));
      replace.setAttribute('aria-describedby', `allowance-credential-note-${row.key}`);
    }
    item.querySelector('[data-field="keep"]')?.setAttribute('aria-label', t('allowanceDialog.credentials.keep.label', { name: name || '' }));
    item.querySelector('[data-field="remove"]')?.setAttribute('aria-label', name
      ? t('allowanceDialog.credentials.remove', { name })
      : t('allowanceDialog.credentials.removeUnnamed'));
  }

  /**
   * A refused row is said right under the rows, where the focus goes — the
   * form's error at the top may be scrolled out of sight by then.
   */
  function showCredentialError(refusal) {
    credentialError = refusal ? { key: refusal.key, field: refusal.field } : null;
    setText(credentialsError, refusal?.error || '');
  }

  function clearCredentialError(key, field, input) {
    if (credentialError?.key !== key || credentialError.field !== field) return;
    showCredentialError(null);
    input.setAttribute('aria-invalid', 'false');
    input.removeAttribute('aria-describedby');
  }

  function addCredential() {
    if (credentials.length >= PROGRAM_ALLOWANCE_LIMITS.MAX_CREDENTIALS) return;
    const suggested = suggestedCredentialName(fieldProgram.value.trim());
    const name = suggested && !credentials.some((row) => row.name.trim() === suggested) ? suggested : '';
    credentialKey += 1;
    credentials = [...credentials, { key: credentialKey, name, id: null, replacing: false, value: '' }];
    renderCredentials();
    // With the variable proposed, the token is what is left to type.
    focusCredential(credentialKey, name ? 'value' : 'name');
  }

  /**
   * What the dialog sends for its credentials, or the first row it refuses:
   * the same checks main makes, so the field can be pointed at.
   */
  function collectCredentials() {
    const out = [];
    const seen = new Set();
    for (const row of credentials) {
      const name = row.name.trim();
      const nameProblem = credentialNameProblem(name);
      if (nameProblem === CREDENTIAL_NAME_PROBLEMS.EMPTY) {
        return { error: t('permissions.allowance.error.credentialNameEmpty'), key: row.key, field: 'name' };
      }
      if (nameProblem === CREDENTIAL_NAME_PROBLEMS.RESERVED) {
        return { error: t('permissions.allowance.error.credentialNameReserved', { name }), key: row.key, field: 'name' };
      }
      if (nameProblem) return { error: t('permissions.allowance.error.credentialNameInvalid', { name }), key: row.key, field: 'name' };
      if (seen.has(name)) return { error: t('permissions.allowance.error.credentialNameTwice', { name }), key: row.key, field: 'name' };
      seen.add(name);
      if (row.id && !row.replacing) {
        out.push({ name, id: row.id });
        continue;
      }
      const valueProblem = credentialValueProblem(row.value);
      if (valueProblem) {
        const key = {
          [CREDENTIAL_VALUE_PROBLEMS.EMPTY]: 'permissions.allowance.error.credentialValueEmpty',
          [CREDENTIAL_VALUE_PROBLEMS.SHORT]: 'permissions.allowance.error.credentialValueShort',
          [CREDENTIAL_VALUE_PROBLEMS.LONG]: 'permissions.allowance.error.credentialValueLong',
        }[valueProblem] || 'permissions.allowance.error.credentialValueInvalid';
        return {
          error: t(key, { name, min: PROGRAM_ALLOWANCE_LIMITS.MIN_SECRET_CHARS, max: PROGRAM_ALLOWANCE_LIMITS.MAX_SECRET_CHARS }),
          key: row.key,
          field: 'value',
        };
      }
      out.push({ name, value: row.value.trim() });
    }
    return { credentials: out };
  }

  /**
   * "This workspace" names the folder, or says it needs one (#1119). Since
   * #1558 the control is a segment, so what the choice means stands next to
   * it in one line instead of under each option.
   */
  function renderScope() {
    if (!scopeWorkspace || !scopeGlobal) return;
    scopeWorkspace.disabled = !workspace;
    if (!workspace) scopeGlobal.checked = true;
    const onWorkspace = !!workspace && scopeWorkspace.checked;
    if (scopeRoot) {
      scopeRoot.textContent = onWorkspace ? workspace.label : '';
      scopeRoot.title = onWorkspace ? workspace.root : '';
      scopeRoot.hidden = !onWorkspace;
    }
    if (scopeDesc) {
      const text = !workspace
        ? t('allowanceDialog.scope.workspaceNone')
        : t(onWorkspace ? 'allowanceDialog.scope.workspaceDesc' : 'allowanceDialog.scope.allDesc');
      scopeDesc.textContent = onWorkspace ? `— ${text}` : text;
    }
  }

  function renderDialogTexts() {
    dialogTitle.textContent = editing
      ? t('allowanceDialog.title.edit', { program: programLabel(editing.entry.path) })
      : t('allowanceDialog.title.add');
    renderProgramStatus();
    renderFolders();
    renderReads();
    renderVariables();
    renderCredentials();
    renderScope();
    renderSummaries();
    showInvalidDomains(false);
  }

  function showInvalidDomains(force) {
    const parsed = parseDomainInput(fieldDomains.value);
    const text = parsed.invalid.length > 0 ? t('allowanceDialog.domains.invalid', { domains: parsed.invalid.join(', ') }) : '';
    // While typing, only a fix is reported at once; a new complaint waits for
    // the field to be left, so a half-typed host is not called wrong.
    if (force || !text || !domainsInvalid.classList.contains('hidden')) setText(domainsInvalid, text);
    fieldDomains.setAttribute('aria-invalid', text && !domainsInvalid.classList.contains('hidden') ? 'true' : 'false');
    return parsed;
  }

  function scheduleResolve() {
    clearTimeout(resolveTimer);
    const text = fieldProgram.value.trim();
    if (!text) {
      programState = { state: 'hint', text: '' };
      programInfo = null;
      renderProgramStatus();
      return;
    }
    programState = { state: 'checking', text: t('allowanceDialog.program.checking') };
    renderProgramStatus();
    resolveTimer = setTimeout(() => resolveNow(text).catch(showFailure), RESOLVE_DELAY_MS);
  }

  async function resolveNow(text) {
    const seq = ++resolveSeq;
    let result = null;
    try {
      result = typeof api?.resolveAllowanceProgram === 'function'
        ? await api.resolveAllowanceProgram(text, fieldScript?.checked === true)
        : null;
    } catch {
      // No answer is drawn like a refusal below: the field says it is unavailable.
      result = null;
    }
    // An answer to an older spelling must not overwrite the current one.
    if (seq !== resolveSeq || overlay.classList.contains('hidden')) return;
    programInfo = result?.ok ? { path: result.path, scriptCapable: result.scriptCapable === true, script: result.script || null } : null;
    programState = result?.ok
      ? { state: 'found', text: foundText(programInfo) }
      : { state: 'error', text: tMessage(result?.error) || t('permissions.allowance.error.unavailable') };
    renderProgramStatus();
  }

  /**
   * Opens the dialog.
   *
   * @param {object} [options]
   * @param {object|null} [options.entry]        the allowance to edit; null adds one
   * @param {string|null} [options.entryRoot]    the workspace the edited entry belongs to; null: every workspace
   * @param {'workspace'|'global'} [options.scope]  the preselected scope of a new entry
   * @param {{root: string, label: string}|null} [options.workspace]  what "This workspace" means
   * @param {(result: object) => void} [options.onSaved]
   * @param {() => void} [options.onClosed]  saved or not
   */
  function open({ entry = null, entryRoot = null, scope = 'workspace', workspace: offered = null, onSaved: saved = null, onClosed: closed = null } = {}) {
    editing = entry ? { entry, root: entryRoot || null } : null;
    workspace = offered && typeof offered.root === 'string' && offered.root ? offered : null;
    onSaved = typeof saved === 'function' ? saved : null;
    onClosed = typeof closed === 'function' ? closed : null;
    lastFocus = document.activeElement;
    saving = false;
    btnSave.disabled = false;
    setText(formError, '');
    setText(domainsInvalid, '');
    fieldProgram.value = entry ? entry.path : '';
    fieldDomains.value = entry ? entry.domains.join('\n') : '';
    folders = entry ? [...entry.writePaths] : [];
    reads = entry && Array.isArray(entry.readPaths) ? [...entry.readPaths] : [];
    credentials = (Array.isArray(entry?.credentials) ? entry.credentials : []).map((credential) => {
      credentialKey += 1;
      return { key: credentialKey, name: credential.name, id: credential.id, replacing: false, value: '' };
    });
    showCredentialError(null);
    variables = (Array.isArray(entry?.variables) ? entry.variables : []).map((variable) => {
      variableKey += 1;
      return { key: variableKey, name: variable.name, value: variable.value };
    });
    showVariableError(null);
    fieldTrustd.checked = entry?.trustd === true;
    if (trustdGroup) trustdGroup.hidden = !isMac();
    const preselect = editing ? (editing.root ? 'workspace' : 'global') : scope;
    if (scopeWorkspace && scopeGlobal) {
      scopeWorkspace.checked = preselect === 'workspace';
      scopeGlobal.checked = preselect !== 'workspace';
    }
    if (fieldScript) fieldScript.checked = !!entry?.script;
    programInfo = entry ? { path: entry.path, scriptCapable: !!entry.script, script: entry.script || null } : null;
    programState = entry
      ? { state: 'found', text: foundText(programInfo) }
      : { state: 'hint', text: '' };
    renderDialogTexts();
    // Adding a program is a form — there is nothing to summarise yet, so every
    // row stands open. Editing one is an overview: it opens closed (#1558).
    for (const row of permRows()) row.open = !entry;
    // A script is read again at once: a changed file is said before saving (#1418).
    if (entry?.script) resolveNow(entry.path).catch(() => { /* the stored state stays shown */ });
    overlay.classList.remove('hidden');
    overlay.setAttribute('aria-hidden', 'false');
    queueMicrotask(() => (entry ? permDomains?.querySelector('summary') : fieldProgram)?.focus());
  }

  /** `focusTarget` wins over the element the dialog was opened from. */
  function close(focusTarget = null) {
    clearTimeout(resolveTimer);
    resolveSeq += 1;
    overlay.classList.add('hidden');
    overlay.setAttribute('aria-hidden', 'true');
    editing = null;
    onSaved = null;
    // A typed token stays nowhere once the dialog is gone.
    credentials = [];
    showCredentialError(null);
    credentialList?.replaceChildren();
    variables = [];
    showVariableError(null);
    variableList?.replaceChildren();
    try {
      const target = focusTarget || lastFocus;
      if (target?.isConnected) target.focus();
    } catch {
      /* the element may be gone by now */
    }
    const closed = onClosed;
    onClosed = null;
    closed?.();
  }

  /**
   * One path picked natively and checked by main before it joins a list
   * (#408, #1538). Main decides what may be picked; the dialog only says
   * which list asked and whether it wants a file.
   *
   * @param {{ access: 'read'|'write', file?: boolean, button: Element|null,
   *   has: (p: string) => boolean, add: (p: string) => void }} request
   */
  async function pickPath({ access, file = false, button, has, add }) {
    setText(formError, '');
    let result = null;
    try {
      result = typeof api?.chooseAllowanceFolder === 'function'
        ? await api.chooseAllowanceFolder({ access, file })
        : null;
    } catch {
      // Drawn below as the form's error: the picker is unavailable.
      result = null;
    }
    if (isCancelledResult(result)) {
      button?.focus();
      return;
    }
    if (!result?.ok) {
      setText(formError, tMessage(result?.error) || t('permissions.allowance.error.unavailable'));
      button?.focus();
      return;
    }
    if (!has(result.path)) add(result.path);
    button?.focus();
  }

  /** A folder the program may read, or a single file (#1538). */
  async function addRead(file) {
    await pickPath({
      access: 'read',
      file,
      button: file ? btnReadAddFile : btnReadAdd,
      has: (p) => reads.includes(p),
      add: (p) => {
        reads = [...reads, p];
        renderReads();
      },
    });
  }

  async function addFolder() {
    await pickPath({
      access: 'write',
      button: btnFolderAdd,
      has: (p) => folders.includes(p),
      add: (p) => {
        folders = [...folders, p];
        renderFolders();
      },
    });
  }

  function chosenScope() {
    return workspace && scopeWorkspace?.checked ? { scope: 'workspace', root: workspace.root } : { scope: 'global', root: null };
  }

  async function save() {
    if (saving) return;
    setText(formError, '');
    const program = fieldProgram.value.trim();
    if (!program) {
      setText(formError, t('permissions.allowance.error.noProgram'));
      fieldProgram.focus();
      return;
    }
    const parsed = showInvalidDomains(true);
    if (parsed.invalid.length > 0) {
      // The field may sit in a closed row; what is complained about is shown.
      if (permDomains) permDomains.open = true;
      fieldDomains.focus();
      return;
    }
    const collectedVariables = collectVariables();
    if (collectedVariables.error) {
      showVariableError(collectedVariables);
      renderVariables();
      if (permVariables) permVariables.open = true;
      focusVariable(collectedVariables.key, collectedVariables.field);
      return;
    }
    const collected = collectCredentials();
    if (collected.error) {
      showCredentialError(collected);
      renderCredentials();
      if (permCredentials) permCredentials.open = true;
      focusCredential(collected.key, collected.field);
      return;
    }
    saving = true;
    btnSave.disabled = true;
    const target = chosenScope();
    const result = await toolPermissions.setProgramAllowance({
      program,
      domains: parsed.domains,
      writePaths: folders,
      readPaths: reads,
      trustd: isMac() && fieldTrustd.checked,
      credentials: collected.credentials,
      variables: collectedVariables.variables,
      script: fieldScript?.checked === true,
      scope: target.scope,
      root: target.root,
      previousPath: editing?.entry.path || null,
      previousScope: editing ? (editing.root ? 'workspace' : 'global') : undefined,
      previousRoot: editing?.root || null,
    });
    saving = false;
    btnSave.disabled = false;
    if (result?.ok) {
      const done = onSaved;
      close();
      done?.(result);
      return;
    }
    // A cancelled system dialog: the user decided, nothing to explain.
    if (isCancelledResult(result)) {
      btnSave.focus();
      return;
    }
    setText(formError, tMessage(result?.error) || t('settings.instant.failed'));
    formError.scrollIntoView?.({ block: 'nearest' });
    // Save was disabled while main checked, which dropped the focus out of
    // the dialog (CR-B13-03); the error itself is announced as an alert.
    btnSave.focus();
  }

  // Switching it asks main again: as a script the file gets an interpreter and a fingerprint.
  fieldScript?.addEventListener('change', () => {
    const text = fieldProgram.value.trim();
    if (!text) return;
    programState = { state: 'checking', text: t('allowanceDialog.program.checking') };
    renderProgramStatus();
    resolveNow(text).catch(showFailure);
  });
  btnClose?.addEventListener('click', () => close());
  btnCancel?.addEventListener('click', () => close());
  btnSave?.addEventListener('click', () => save().catch(showFailure));
  btnFolderAdd?.addEventListener('click', () => addFolder().catch(showFailure));
  btnReadAdd?.addEventListener('click', () => addRead(false).catch(showFailure));
  btnReadAddFile?.addEventListener('click', () => addRead(true).catch(showFailure));
  btnCredentialAdd?.addEventListener('click', addCredential);
  btnVariableAdd?.addEventListener('click', addVariable);
  fieldProgram?.addEventListener('input', scheduleResolve);
  fieldTrustd?.addEventListener('change', renderTrustdSummary);
  scopeWorkspace?.addEventListener('change', renderScope);
  scopeGlobal?.addEventListener('change', renderScope);
  fieldDomains?.addEventListener('input', () => {
    showInvalidDomains(false);
    renderSummaries();
  });
  fieldDomains?.addEventListener('blur', () => showInvalidDomains(true));
  // Escape closes only this dialog, not Settings or the workspace page
  // underneath. Since #1583 the dialog sits outside Settings, so it keeps
  // the Tab key in a circle itself rather than relying on Settings' cage.
  dialog.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      close();
      return;
    }
    if (event.key !== 'Tab') return;
    const items = [...dialog.querySelectorAll(
      'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])',
    )].filter((node) => node.getClientRects().length > 0 && !node.closest('[hidden], .hidden'));
    if (items.length === 0) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      event.stopPropagation();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      event.stopPropagation();
      first.focus();
    }
  });

  onLocaleChange(() => {
    if (!overlay.classList.contains('hidden')) renderDialogTexts();
  });

  return {
    open,
    close: () => {
      if (!overlay.classList.contains('hidden')) close();
    },
    isOpen: () => !overlay.classList.contains('hidden'),
  };
}
