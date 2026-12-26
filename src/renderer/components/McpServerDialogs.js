import contracts from '../generated/contracts.js';
import { t, tPlural, tMessage, onLocaleChange } from '../i18n.js';
import { NOT_ISOLATED_ICON } from '../utils/mcp-connection-view.js';

const {
  MCP_CONNECTION_STATES, MCP_TRANSPORTS, MCP_ISOLATION_REASONS, parseMcpServersBlock, toMcpServerInput,
  normalizeMcpSandbox, isMcpContainerCommand, registryHostsFor, WORKSPACE_SCOPE_CHOICES, WORKSPACE_SCOPE_KINDS,
} = contracts;

/**
 * Where a local server runs (#1272): what its status says, or — before main
 * sent one — what its settings say. Null for a remote server.
 *
 * @param {any} server
 * @param {any} connection
 * @returns {{ isolated: boolean, reason: string, refusedHosts: string[], refusedFiles: Array<{ kind: string, target: string }> } | null}
 */
export function isolationOf(server, connection) {
  if (!server || server.transport === MCP_TRANSPORTS.HTTP) return null;
  if (connection?.isolation) return connection.isolation;
  const sandbox = normalizeMcpSandbox(server.sandbox);
  const empty = { refusedHosts: [], refusedFiles: [] };
  if (!sandbox.enabled) return { isolated: false, reason: MCP_ISOLATION_REASONS.OFF, ...empty };
  if (isMcpContainerCommand(server.command)) return { isolated: false, reason: MCP_ISOLATION_REASONS.CONTAINER, ...empty };
  return { isolated: true, reason: '', ...empty };
}

/**
 * The two dialogs of the MCP servers (#109, #110): one server, new or to be
 * edited, and the import of a pasted configuration. They open from the lists
 * of the kit (#1696), which show the servers and their state.
 *
 * A change takes effect at once through main: the list of servers is main's,
 * the secrets lie there, and a connection test needs what is stored anyway.
 *
 * Secret env values never come back to the renderer. A stored one shows as a
 * placeholder; left alone it goes out as `{ keep: true }` instead of a value
 * this side does not know. The headers of a remote server (#341) work the
 * same way.
 *
 * A server is a local process or a remote endpoint (#341). The form shows the
 * fields of the chosen transport and sends only those, so editing a remote
 * server never turns it into a local one.
 */

const CLOSE_ICON_HTML =
  '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M3.47 3.47a.75.75 0 0 1 1.06 0L8 6.94l3.47-3.47a.75.75 0 1 1 1.06 1.06L9.06 8l3.47 3.47a.75.75 0 1 1-1.06 1.06L8 9.06l-3.47 3.47a.75.75 0 0 1-1.06-1.06L6.94 8 3.47 4.53a.75.75 0 0 1 0-1.06z"/></svg>';

/** Platzhalter für ein gespeichertes Geheimnis — nie der echte Wert. */
const SECRET_PLACEHOLDER = '••••••••••••';

/**
 * Argumente stehen im Formular als eine Zeile, intern sind es einzelne
 * Werte. Read like a command line (CR-B14-03): whitespace separates, double
 * or single quotes hold an argument together and may sit next to other text
 * (`--from="mein paket"`), `""` is an empty argument. Inside double quotes
 * `\"` and `\\` are escapes and any other backslash is literal; outside
 * quotes a backslash is always literal, so a Windows path needs no quoting.
 * An unclosed quote runs to the end of the line.
 */
export function splitArgs(text) {
  const source = typeof text === 'string' ? text : '';
  const out = [];
  let current = '';
  let started = false;
  let i = 0;
  while (i < source.length) {
    const ch = source[i];
    if (/\s/.test(ch)) {
      if (started) out.push(current);
      current = '';
      started = false;
      i += 1;
    } else if (ch === '"') {
      started = true;
      i += 1;
      while (i < source.length && source[i] !== '"') {
        if (source[i] === '\\' && (source[i + 1] === '"' || source[i + 1] === '\\')) i += 1;
        current += source[i];
        i += 1;
      }
      i += 1;
    } else if (ch === "'") {
      started = true;
      const close = source.indexOf("'", i + 1);
      const stop = close === -1 ? source.length : close;
      current += source.slice(i + 1, stop);
      i = stop + 1;
    } else {
      started = true;
      current += ch;
      i += 1;
    }
  }
  if (started) out.push(current);
  return out;
}

/**
 * Rückweg für die Anzeige — so, dass `splitArgs` genau dieselbe Liste
 * zurückliest: an empty argument and one with whitespace or a quote is put
 * in double quotes, with `"` and every backslash that would read as an
 * escape escaped.
 */
export function joinArgs(args) {
  return (Array.isArray(args) ? args : [])
    .map((arg) => {
      const value = String(arg);
      if (value !== '' && !/[\s"']/.test(value)) return value;
      let quoted = '';
      for (let i = 0; i < value.length; i += 1) {
        const ch = value[i];
        const next = value[i + 1];
        if (ch === '"') quoted += '\\"';
        else if (ch === '\\' && (next === undefined || next === '"' || next === '\\')) quoted += '\\\\';
        else quoted += ch;
      }
      return `"${quoted}"`;
    })
    .join(' ');
}


function isRemote(server) {
  return server?.transport === MCP_TRANSPORTS.HTTP;
}

/** What the list and the import preview show under a server's name. */
export function endpointLine(server) {
  return isRemote(server) ? server.url || '' : `${server.command || ''} ${joinArgs(server.args)}`.trim();
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** Tab runs in a circle inside a dialog. */
function keepTabInside(dialog, event) {
  if (event.key !== 'Tab') return;
  const items = [...dialog.querySelectorAll('button, input, textarea, select, [tabindex]:not([tabindex="-1"])')]
    .filter((node) => !node.disabled && node.closest('.hidden, [hidden]') === null);
  if (items.length === 0) return;
  const last = items[items.length - 1];
  if (event.shiftKey && document.activeElement === items[0]) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    items[0].focus();
  }
}

export function initMcpServerDialogs({ api }) {
  const overlay = document.getElementById('mcp-server-overlay');
  const dialog = document.getElementById('dialog-mcp-server');
  const dialogTitle = document.getElementById('dialog-mcp-server-title');
  const btnClose = document.getElementById('btn-mcp-server-close');
  const btnCancel = document.getElementById('btn-mcp-server-cancel');
  const btnSave = document.getElementById('btn-mcp-server-save');
  const btnTest = document.getElementById('btn-mcp-server-test');
  const btnDelete = document.getElementById('btn-mcp-server-delete');
  const fieldId = document.getElementById('mcp-field-id');
  const fieldLabel = document.getElementById('mcp-field-label');
  const fieldCommand = document.getElementById('mcp-field-command');
  const fieldArgs = document.getElementById('mcp-field-args');
  const fieldCwd = document.getElementById('mcp-field-cwd');
  const envList = document.getElementById('mcp-env-list');
  const btnEnvAdd = document.getElementById('btn-mcp-env-add');
  const transportChoice = document.getElementById('mcp-field-transport');
  const fieldsStdio = document.getElementById('mcp-fields-stdio');
  const fieldsHttp = document.getElementById('mcp-fields-http');
  const fieldUrl = document.getElementById('mcp-field-url');
  const headerList = document.getElementById('mcp-header-list');
  const btnHeaderAdd = document.getElementById('btn-mcp-header-add');
  const endpointHint = document.getElementById('mcp-endpoint-hint');
  const fieldSandbox = document.getElementById('mcp-field-sandbox');
  const sandboxState = document.getElementById('mcp-sandbox-state');
  const sandboxDetails = document.getElementById('mcp-sandbox-details');
  const hostList = document.getElementById('mcp-host-list');
  const fieldHost = document.getElementById('mcp-field-host');
  const btnHostAdd = document.getElementById('btn-mcp-host-add');
  const hostError = document.getElementById('mcp-host-error');
  const folderList = document.getElementById('mcp-folder-list');
  const btnFolderAdd = document.getElementById('btn-mcp-folder-add');
  const folderError = document.getElementById('mcp-folder-error');

  /**
   * The two lists of name/value rows. Same row, same rules for secrets —
   * only the words, the hint and the button that adds one differ.
   */
  const ROW_KINDS = {
    env: {
      list: envList,
      addButton: btnEnvAdd,
      hintId: 'mcp-env-hint',
      placeholder: 'NAME',
      nameLabel: 'mcpDialog.env.name',
      valueLabel: 'mcpDialog.env.value',
      removeLabel: 'mcpDialog.env.remove',
    },
    headers: {
      list: headerList,
      addButton: btnHeaderAdd,
      hintId: 'mcp-header-hint',
      placeholder: 'Authorization',
      nameLabel: 'mcpDialog.headers.name',
      valueLabel: 'mcpDialog.headers.value',
      removeLabel: 'mcpDialog.headers.remove',
    },
  };
  const formError = document.getElementById('mcp-form-error');
  const testResult = document.getElementById('mcp-test-result');
  const testHint = document.getElementById('mcp-test-hint');

  const importOverlay = document.getElementById('mcp-import-overlay');
  const importDialog = document.getElementById('dialog-mcp-import');
  const btnImportClose = document.getElementById('btn-mcp-import-close');
  const btnImportCancel = document.getElementById('btn-mcp-import-cancel');
  const btnImportApply = document.getElementById('btn-mcp-import-apply');
  const importInput = document.getElementById('mcp-import-input');
  const importError = document.getElementById('mcp-import-error');
  const importAnnouncer = document.getElementById('mcp-import-announcer');
  const importCount = document.getElementById('mcp-import-count');
  const importList = document.getElementById('mcp-import-list');
  const importSkipped = document.getElementById('mcp-import-skipped');
  const importNote = document.getElementById('mcp-import-note');

  let servers = [];
  let connections = [];
  /** Der gerade bearbeitete Server; null = neu anlegen. */
  let editing = null;
  /** The dialog's sandbox settings as edited (#1272); saved with the form. */
  let sandboxDraft = { enabled: true, hosts: [], folders: [] };
  /** The workspace a new server is only for, or null: `{ root }`. */
  let onlyFor = null;
  /** Told when a dialog closes, whether or not something was saved: the list behind it reads anew. */
  let onDialogClosed = null;
  let onImportClosed = null;
  /**
   * Counts the openings and closings of each dialog. A request remembers the
   * count it started under; an answer that arrives under another one belongs
   * to an earlier dialog and is dropped there (CR-B14-04) — a slow test must
   * not write into the next server's dialog, a slow save not close it.
   */
  let dialogGeneration = 0;
  let importGeneration = 0;
  /** A request of the server dialog is running; its actions are inert. */
  let dialogBusy = false;
  let importBusy = false;
  /**
   * The form as it was opened, i.e. as it is stored. *Test connection* tests
   * the stored server, so it waits while the form says something else
   * (CR-B14-09).
   */
  let storedFormState = '';
  let formUnsaved = false;
  /** The kind of import error last said out loud (see refreshImportPreview). */
  let announcedImportError = null;
  /** Erkannte Kandidaten des Import-Dialogs, in der Reihenfolge der Anzeige. */
  let importCandidates = [];
  /** Kennungen der abgewaehlten Kandidaten — abwaehlen ueberlebt das Neulesen. */
  let importUnchecked = new Set();

  function connectionOf(id) {
    return connections.find((entry) => entry.serverId === id) || null;
  }

  function setError(node, message) {
    if (!node) return;
    node.textContent = message || '';
    node.classList.toggle('hidden', !message);
  }

  function adopt(result) {
    servers = Array.isArray(result?.servers) ? result.servers : [];
    connections = Array.isArray(result?.connections) ? result.connections : [];
  }

  /** The servers as main has them now; false when they cannot be read. */
  async function load() {
    try {
      const catalog = await api.getMcpCatalog();
      if (!Array.isArray(catalog?.servers)) return false;
      adopt(catalog);
      return true;
    } catch (err) {
      console.warn('[mcp] the servers could not be read:', err?.message ?? err);
      return false;
    }
  }

  // --- Unterdialog -------------------------------------------------------

  /**
   * One environment variable. A stored secret never comes back: it shows as
   * a placeholder and goes out as `keep` until the user types a new value
   * (CR-B14-02). Focus alone changes nothing — the field empties for typing
   * and fills again on blur when nothing was typed. While the stored value is
   * kept, its name and its "secret" box are locked: renaming it or storing it
   * in plain text needs the value, which this side does not know.
   */
  function secretRow(kindName, entry = { key: '', secret: true, hasValue: false, value: '' }) {
    const kind = ROW_KINDS[kindName];
    const stored = entry.secret === true && entry.hasValue === true;
    const row = el('div', 'mcp-env-row');

    const key = el('input', 'modal-input modal-input--mono mcp-env-row__key');
    key.type = 'text';
    key.value = entry.key || '';
    key.placeholder = kind.placeholder;
    key.autocomplete = 'off';
    key.spellcheck = false;
    key.setAttribute('aria-label', t(kind.nameLabel));

    const value = el('input', 'modal-input modal-input--mono mcp-env-row__value');
    value.autocomplete = 'off';
    value.spellcheck = false;
    value.setAttribute('aria-label', t(kind.valueLabel));

    const opts = el('div', 'mcp-env-row__opts');
    const secretLabel = el('label', 'mcp-env-row__secret');
    const secret = el('input');
    secret.type = 'checkbox';
    secret.checked = entry.secret !== false;
    secretLabel.append(secret, el('span', null, t('mcpDialog.env.secret')));
    opts.append(secretLabel);

    // A value meant to be secret is masked while it is typed.
    const syncMask = () => { value.type = secret.checked ? 'password' : 'text'; };
    secret.addEventListener('change', syncMask);

    function setKept(kept) {
      if (kept) {
        value.dataset.keep = 'true';
        value.value = SECRET_PLACEHOLDER;
        key.value = entry.key;
        secret.checked = true;
        syncMask();
      } else {
        delete value.dataset.keep;
      }
      key.readOnly = kept;
      secret.disabled = kept;
      // The hint below the list says why both are locked.
      for (const node of [key, secret]) {
        if (kept) node.setAttribute('aria-describedby', kind.hintId);
        else node.removeAttribute('aria-describedby');
      }
    }

    if (stored) {
      row.dataset.storedKey = entry.key;
      value.placeholder = t('mcpDialog.env.keptPlaceholder');
      setKept(true);
      value.addEventListener('focus', () => {
        if (value.dataset.keep === 'true') value.value = '';
      });
      value.addEventListener('input', () => {
        if (value.dataset.keep === 'true' && value.value !== '') setKept(false);
      });
      value.addEventListener('blur', () => {
        if (value.value === '') setKept(true);
      });
    } else {
      value.value = entry.value || '';
      syncMask();
    }

    const remove = el('button', 'settings-dialog__icon-close');
    remove.type = 'button';
    remove.innerHTML = CLOSE_ICON_HTML;
    remove.setAttribute('aria-label', t(kind.removeLabel));
    remove.addEventListener('click', () => {
      // The pressed button goes with its row; the focus moves to the next
      // row, else the previous one, else "Add variable" (CR-B14-07).
      const neighbour = row.nextElementSibling || row.previousElementSibling;
      row.remove();
      (neighbour?.querySelector('.mcp-env-row__key') || kind.addButton)?.focus();
      updateUnsaved();
    });
    opts.append(remove);

    row.append(key, value, opts);
    return row;
  }

  function readRows(list) {
    const env = {};
    for (const row of list?.querySelectorAll('.mcp-env-row') || []) {
      const key = row.querySelector('.mcp-env-row__key');
      const value = row.querySelector('.mcp-env-row__value');
      const secret = row.querySelector('.mcp-env-row__secret input');
      // A stored secret with an empty field is unchanged — also while the
      // field still has the focus and its blur has not run yet. It goes out
      // under the name it is stored under.
      const unchanged = value?.value === ''
        || (value?.dataset.keep === 'true' && value.value === SECRET_PLACEHOLDER);
      if (row.dataset.storedKey && unchanged) {
        env[row.dataset.storedKey] = { secret: true, keep: true };
        continue;
      }
      const name = String(key?.value || '').trim();
      if (!name) continue;
      env[name] = { secret: secret?.checked === true, value: String(value?.value ?? '') };
    }
    return env;
  }

  /**
   * Die Tool-Namen eines Servers: bevorzugt die der laufenden Verbindung,
   * sonst der gespeicherte Katalog der letzten Verbindung. Ohne beides bleibt
   * die Liste leer — dann war der Server noch nie erreichbar.
   */
  function knownToolsOf(server) {
    const connection = connectionOf(server?.id);
    const live = connection?.state === MCP_CONNECTION_STATES.READY ? connection.toolNames || [] : [];
    if (live.length > 0) return live;
    return Array.isArray(server?.knownTools) ? server.knownTools : [];
  }

  /**
   * Test, Save and Remove take no second press while a request runs. They are
   * marked `aria-disabled` rather than disabled: a disabled button loses the
   * focus to the top of the window (CR-B13-03). Cancel stays live — it is how
   * a slow test is left behind.
   */
  function setDialogBusy(busy) {
    dialogBusy = busy;
    syncDialogActions();
  }

  function syncDialogActions() {
    const inert = [
      [btnSave, dialogBusy],
      [btnDelete, dialogBusy],
      [btnTest, dialogBusy || formUnsaved],
    ];
    for (const [button, off] of inert) {
      if (off) button?.setAttribute('aria-disabled', 'true');
      else button?.removeAttribute('aria-disabled');
    }
    // The hint says why Test waits; it is the button's description meanwhile.
    testHint?.classList.toggle('hidden', !formUnsaved);
    if (formUnsaved) btnTest?.setAttribute('aria-describedby', 'mcp-test-hint');
    else btnTest?.removeAttribute('aria-describedby');
  }

  function readEnv() {
    return readRows(envList);
  }

  function readHeaders() {
    return readRows(headerList);
  }

  function selectedTransport() {
    const checked = transportChoice?.querySelector('input:checked');
    return checked?.value === MCP_TRANSPORTS.HTTP ? MCP_TRANSPORTS.HTTP : MCP_TRANSPORTS.STDIO;
  }

  function setTransport(transport) {
    for (const input of transportChoice?.querySelectorAll('input') || []) {
      input.checked = input.value === transport;
    }
    syncTransport();
  }

  /** Only the fields of the chosen transport are on screen; the others keep what was typed. */
  function syncTransport() {
    const remote = selectedTransport() === MCP_TRANSPORTS.HTTP;
    fieldsHttp?.classList.toggle('hidden', !remote);
    fieldsStdio?.classList.toggle('hidden', remote);
  }

  /**
   * Saving another address or another transport switches the server off and
   * forgets its tools (#341). The form says so before it happens.
   */
  function endpointChanges() {
    if (!editing) return false;
    const transport = selectedTransport();
    if (transport !== (editing.transport || MCP_TRANSPORTS.STDIO)) return true;
    return transport === MCP_TRANSPORTS.HTTP && String(fieldUrl?.value || '').trim() !== (editing.url || '');
  }

  /** The notice goes in when it applies and out when it no longer does. */
  function showEndpointNotice(show) {
    if (!endpointHint || show === (endpointHint.childElementCount > 0)) return;
    if (!show) {
      endpointHint.replaceChildren();
      return;
    }
    const box = el('div', 'settings-mcp-warning');
    const mark = el('span', 'settings-mcp-warning__mark', '!');
    mark.setAttribute('aria-hidden', 'true');
    box.append(mark, el('p', null, t('mcpDialog.endpoint.changed')));
    endpointHint.replaceChildren(box);
  }

  /** One entry of the host or folder list, with its Remove button. */
  function sandboxItem(text, onRemove, note = '') {
    const item = el('li', 'mcp-sandbox__item');
    item.append(el('code', null, text));
    if (note) item.append(el('span', 'mcp-sandbox__from', note));
    if (onRemove) {
      const remove = el('button', 'btn-secondary btn-compact', t('mcpDialog.sandbox.remove'));
      remove.type = 'button';
      remove.setAttribute('aria-label', t('mcpDialog.sandbox.remove.label', { name: text }));
      remove.disabled = !sandboxDraft.enabled;
      remove.addEventListener('click', () => {
        onRemove();
        renderSandbox();
        // The list was redrawn: the focus goes to where the entry was.
        (fieldHost && hostList?.contains(item) ? fieldHost : btnFolderAdd)?.focus();
        updateUnsaved();
      });
      item.append(remove);
    }
    return item;
  }

  /** The Sandbox section of the dialog, from `sandboxDraft` and the command as typed. */
  function renderSandbox() {
    if (!fieldSandbox) return;
    const command = String(fieldCommand.value || '').trim();
    const container = isMcpContainerCommand(command);
    fieldSandbox.checked = sandboxDraft.enabled;
    const isolated = sandboxDraft.enabled && !container;
    sandboxState.replaceChildren();
    const line = el('p', isolated ? 'modal-hint' : 'modal-hint mcp-sandbox__warning');
    if (!isolated) line.insertAdjacentHTML('afterbegin', NOT_ISOLATED_ICON);
    line.append(el('span', null, t(isolated
      ? 'mcpDialog.sandbox.hint'
      : container ? 'mcpDialog.sandbox.containerHint' : 'mcpDialog.sandbox.offHint')));
    sandboxState.append(line);
    sandboxDetails.classList.toggle('mcp-sandbox__details--off', !isolated);

    const registry = registryHostsFor(command, readArgs());
    const launcher = command.split(/[\\/]/).pop() || command;
    hostList.replaceChildren();
    for (const host of registry) {
      hostList.append(sandboxItem(host, null, t('mcpDialog.sandbox.registryFor', { command: launcher })));
    }
    for (const host of sandboxDraft.hosts) {
      if (registry.includes(host)) continue;
      hostList.append(sandboxItem(host, () => {
        sandboxDraft = { ...sandboxDraft, hosts: sandboxDraft.hosts.filter((h) => h !== host) };
      }));
    }
    if (hostList.childElementCount === 0) hostList.append(el('li', 'mcp-sandbox__empty', t('mcpDialog.sandbox.noHosts')));
    folderList.replaceChildren();
    for (const folder of sandboxDraft.folders) {
      folderList.append(sandboxItem(folder, () => {
        sandboxDraft = { ...sandboxDraft, folders: sandboxDraft.folders.filter((f) => f !== folder) };
      }));
    }
    if (folderList.childElementCount === 0) folderList.append(el('li', 'mcp-sandbox__empty', t('mcpDialog.sandbox.noFolders')));
    for (const control of [fieldHost, btnHostAdd, btnFolderAdd]) {
      if (control) control.disabled = !sandboxDraft.enabled;
    }
  }

  /** Adds what the host field says, or names why not. */
  function addHost(text = fieldHost?.value) {
    const typed = String(text || '').trim();
    setError(hostError, '');
    if (!typed) return false;
    const errors = [];
    const checked = normalizeMcpSandbox({ hosts: [...sandboxDraft.hosts, typed] }, errors);
    if (errors.length > 0) {
      setError(hostError, errors.some((e) => e.key === 'mcp.error.sandboxTooManyHosts')
        ? tMessage(errors[0])
        : t('mcpDialog.sandbox.hostInvalid', { name: typed }));
      return false;
    }
    sandboxDraft = { ...sandboxDraft, hosts: checked.hosts };
    if (fieldHost) fieldHost.value = '';
    renderSandbox();
    updateUnsaved();
    return true;
  }

  /** A folder picked natively and checked in main like a program allowance's (#408). */
  async function addFolder() {
    if (dialogBusy || typeof api.chooseAllowanceFolder !== 'function') return;
    setError(folderError, '');
    const generation = dialogGeneration;
    let result = null;
    try {
      result = await api.chooseAllowanceFolder();
    } catch {
      // A rejected call picks nothing; the message below says so.
      result = null;
    }
    if (generation !== dialogGeneration) return;
    if (!result?.ok) {
      if (result?.code !== 'cancelled' || !result) setError(folderError, tMessage(result?.error) || t('settings.mcp.saveFailed'));
      return;
    }
    const checked = normalizeMcpSandbox({ folders: [...sandboxDraft.folders, result.path] });
    sandboxDraft = { ...sandboxDraft, folders: checked.folders };
    renderSandbox();
    updateUnsaved();
    btnFolderAdd?.focus();
  }

  function formState() {
    const transport = selectedTransport();
    return JSON.stringify(transport === MCP_TRANSPORTS.HTTP
      ? [fieldLabel.value, transport, fieldUrl.value, readHeaders()]
      : [fieldLabel.value, transport, fieldCommand.value, fieldArgs.value, fieldCwd.value, readEnv(), sandboxDraft]);
  }

  /** Test only applies to a stored server whose form shows what is stored. */
  function updateUnsaved() {
    formUnsaved = Boolean(editing) && formState() !== storedFormState;
    showEndpointNotice(endpointChanges());
    syncDialogActions();
  }

  function openDialog(server, { addHost: hostToAdd = '', only = null, onClosed = null } = {}) {
    dialogGeneration += 1;
    setDialogBusy(false);
    editing = server || null;
    onlyFor = server ? null : only;
    onDialogClosed = onClosed;
    setError(formError, '');
    if (testResult) testResult.replaceChildren();

    dialogTitle.textContent = t(server ? 'mcpDialog.title.edit' : onlyFor ? 'mcpDialog.title.addHere' : 'mcpDialog.title.add');
    fieldId.value = server?.id || '';
    fieldId.disabled = Boolean(server);
    fieldLabel.value = server?.label || '';
    setTransport(isRemote(server) ? MCP_TRANSPORTS.HTTP : MCP_TRANSPORTS.STDIO);
    fieldCommand.value = server?.command || '';
    fieldArgs.value = joinArgs(server?.args);
    fieldCwd.value = server?.cwd || '';
    envList.replaceChildren();
    for (const entry of server?.env || []) envList.append(secretRow('env', entry));
    if (fieldUrl) fieldUrl.value = server?.url || '';
    headerList?.replaceChildren();
    for (const entry of server?.headers || []) headerList?.append(secretRow('headers', entry));
    btnDelete.classList.toggle('hidden', !server);
    btnTest.classList.toggle('hidden', !server);
    sandboxDraft = normalizeMcpSandbox(server?.sandbox);
    setError(hostError, '');
    setError(folderError, '');
    if (fieldHost) fieldHost.value = '';
    renderSandbox();
    storedFormState = formState();
    // "Allow host…" on a row (#1272): the refused host is in the list, unsaved.
    if (hostToAdd) addHost(hostToAdd);
    updateUnsaved();

    overlay.classList.remove('hidden');
    overlay.setAttribute('aria-hidden', 'false');
    queueMicrotask(() => (hostToAdd ? btnSave : server ? fieldLabel : fieldId).focus());
  }

  function closeDialog() {
    const wasOpen = !overlay.classList.contains('hidden');
    dialogGeneration += 1;
    formUnsaved = false;
    setDialogBusy(false);
    overlay.classList.add('hidden');
    overlay.setAttribute('aria-hidden', 'true');
    editing = null;
    if (!wasOpen) return;
    const closed = onDialogClosed;
    onDialogClosed = null;
    closed?.();
  }

  /** The arguments as typed — or exactly as stored when the line was not edited. */
  function readArgs() {
    if (editing && fieldArgs.value === joinArgs(editing.args)) return [...(editing.args || [])];
    return splitArgs(fieldArgs.value);
  }

  /**
   * Runs one request of the server dialog: inert while it runs, its answer
   * dropped once the dialog has moved on. A rejection counts as no answer.
   * Returns `{ stale, result }`.
   */
  async function dialogRequest(call) {
    const generation = dialogGeneration;
    setDialogBusy(true);
    let result = null;
    try {
      result = await call();
    } catch (err) {
      console.warn('[mcp] a request of the server dialog failed:', err?.message ?? err);
      result = null;
    }
    const stale = generation !== dialogGeneration;
    if (!stale) setDialogBusy(false);
    return { stale, result };
  }

  async function save() {
    if (dialogBusy) return;
    // Only the chosen transport's fields go out; what was typed into the
    // other ones stays in the form, not in the configuration.
    const endpoint = selectedTransport() === MCP_TRANSPORTS.HTTP
      ? { transport: MCP_TRANSPORTS.HTTP, url: String(fieldUrl?.value || '').trim(), headers: readHeaders() }
      : {
        transport: MCP_TRANSPORTS.STDIO,
        command: String(fieldCommand.value || '').trim(),
        args: readArgs(),
        cwd: String(fieldCwd.value || '').trim(),
        env: readEnv(),
        sandbox: sandboxDraft,
      };
    const payload = {
      id: String(fieldId.value || '').trim().toLowerCase(),
      label: String(fieldLabel.value || '').trim(),
      ...endpoint,
      // One for a single workspace is set up unused, and then switched on there.
      enabled: editing ? editing.enabled : !onlyFor,
      disabledTools: [],
      knownTools: knownToolsOf(editing),
      // "Add server" never replaces an existing one; main refuses a taken id
      // (CR-B14-03). Editing — and the import, which says "replaces" — do.
      ...(editing ? {} : { create: true }),
    };
    const only = onlyFor;
    const { stale, result } = await dialogRequest(async () => {
      const saved = await api.saveMcpServer?.(payload);
      if (!saved?.ok || !only) return saved;
      const here = await Promise.resolve(api.setWorkspaceScope({
        root: only.root, kind: WORKSPACE_SCOPE_KINDS.MCP_SERVERS, names: [payload.id], scope: WORKSPACE_SCOPE_CHOICES.HERE,
      })).catch((err) => {
        console.warn('[mcp] the new server could not be switched on in the workspace:', err?.message ?? err);
        return null;
      });
      if (here?.ok) return saved;
      // Not on here after all: it goes again, and saving once more is a new try.
      await api.deleteMcpServer?.(payload.id);
      return { ok: false, error: here?.error };
    });
    // What was saved is saved, also when the dialog that asked is gone. Only
    // that dialog is closed or told why not.
    if (result?.ok) adopt(result);
    if (stale) return;
    if (result?.ok) {
      closeDialog();
      return;
    }
    setError(formError, tMessage(result?.errors?.[0]) || tMessage(result?.error) || t('settings.mcp.saveFailed'));
  }

  async function remove() {
    if (!editing || dialogBusy) return;
    const id = editing.id;
    const { stale, result } = await dialogRequest(() => api.deleteMcpServer?.(id));
    if (result?.ok) adopt(result);
    if (stale) return;
    if (result?.ok) {
      closeDialog();
      return;
    }
    setError(formError, tMessage(result?.errors?.[0]) || tMessage(result?.error) || t('settings.mcp.deleteFailed'));
  }

  async function test() {
    if (!editing || !testResult || dialogBusy || formUnsaved) return;
    const id = editing.id;
    testResult.replaceChildren(el('p', 'mcp-test__pending', t('mcpDialog.test.running')));
    const { stale, result } = await dialogRequest(() => api.testMcpServer?.(id));
    if (stale) return;
    testResult.replaceChildren();
    if (!result?.ok || !result.status) {
      testResult.append(el('p', 'mcp-test__fail', tMessage(result?.error) || t('mcpDialog.test.failed')));
      return;
    }
    const status = result.status;
    if (status.state === MCP_CONNECTION_STATES.READY) {
      const count = result.tools?.length ?? 0;
      testResult.append(el('p', 'mcp-test__ok', tPlural('mcpDialog.test.ok', count)));
      if (count > 0) testResult.append(el('p', 'mcp-test__tools', result.tools.join(', ')));
    } else {
      testResult.append(el('p', 'mcp-test__fail', tMessage(status.error) || t('mcpDialog.test.noAnswer')));
      if (status.stderr) testResult.append(el('pre', null, status.stderr));
    }
    await load();
  }

  // --- Import (Issue #110) -----------------------------------------------
  //
  // Variant B of the import mockup: the input field
  // bleibt stehen, die Vorschau waechst darunter mit. Gelesen wird ausschliesslich der eingefuegte Text —
  // es wird keine fremde Konfigurationsdatei geoeffnet.
  //
  // Geparst wird im Renderer, gespeichert wird ueber denselben Weg wie ein
  // von Hand eingetragener Server. Die Vorschau ist damit nur eine Ansicht;
  // die Hoheit ueber Gueltigkeit und Geheimnisse bleibt im Main-Prozess.

  /** Ein Hinweis unter der Vorschauzeile, optional mit Marke davor. */
  function importNoteRow(text, badge = null, warn = false) {
    const row = el('li', 'mcp-import__note');
    if (badge) {
      row.append(el('span', `mcp-import__badge${warn ? ' mcp-import__badge--warn' : ''}`, badge));
    }
    row.append(el('span', null, text));
    return row;
  }

  /**
   * Die Hinweise einer Zeile. Was eine Entscheidung verlangt — ein Server
   * wuerde ersetzt, ein Wert ist noch ein Platzhalter — bekommt die auffaellige
   * Marke; der Rest bleibt ruhig.
   */
  function importNotesFor(candidate) {
    const notes = [];
    if (candidate.conflict) {
      notes.push(importNoteRow(
        t('mcpImport.candidate.duplicate', { id: candidate.id }), t('mcpImport.candidate.replaces'), true));
    }
    if (candidate.cwd) notes.push(importNoteRow(t('mcpImport.candidate.cwd', { cwd: candidate.cwd })));
    // Environment variables of a local server, headers of a remote one —
    // the same rules for both (#341).
    const values = [...(candidate.env || []), ...(candidate.headers || [])];
    const secrets = values.filter((entry) => entry.secret).map((entry) => entry.key);
    if (secrets.length > 0) {
      notes.push(importNoteRow(
        tPlural('mcpImport.candidate.secrets', secrets.length, { names: secrets.join(', ') }), t('mcpImport.candidate.secret')));
    }
    // Encrypted is the default, so what is not encrypted has to be said —
    // a `DATABASE_URL` can carry a password without looking like a secret
    // (CR-B14-02). An empty value has its own note below.
    const plain = values.filter((entry) => !entry.secret && entry.value !== '').map((entry) => entry.key);
    if (plain.length > 0) {
      notes.push(importNoteRow(
        tPlural('mcpImport.candidate.plainValues', plain.length, { names: plain.join(', ') }), t('mcpImport.candidate.plain')));
    }
    // A placeholder or a missing value has to be dealt with before the server
    // is switched on — that is what the loud mark is for. Recognised by the
    // key, not by the wording (issue #293).
    for (const note of candidate.notes) {
      const warn = note?.key === 'mcpImport.note.envPlaceholder'
        || note?.key === 'mcpImport.note.envValueEmpty';
      notes.push(importNoteRow(tMessage(note), warn ? t('mcpImport.candidate.check') : null, warn));
    }
    return notes;
  }

  function renderImportPreview() {
    if (!importList) return;
    importList.replaceChildren();

    for (const candidate of importCandidates) {
      const row = el('li', 'mcp-import__row');

      const check = document.createElement('input');
      check.type = 'checkbox';
      check.className = 'mcp-import__check';
      check.checked = !importUnchecked.has(candidate.id);
      check.setAttribute('aria-label', t('mcpImport.candidate.apply', { name: candidate.label }));
      check.addEventListener('change', () => {
        if (check.checked) importUnchecked.delete(candidate.id);
        else importUnchecked.add(candidate.id);
        updateImportApply();
      });
      row.append(check);

      const main = el('div', null);
      const head = el('div', null);
      head.append(el('span', 'mcp-import__name', candidate.label));
      // Der Name darf alles sein, die Kennung nicht — beide zeigen, sonst
      // ueberrascht spaeter der Tool-Namensraum.
      head.append(el('span', 'mcp-import__id', candidate.id));
      main.append(head);
      main.append(el('div', 'mcp-import__cmd', endpointLine(candidate)));

      const notes = importNotesFor(candidate);
      if (notes.length > 0) {
        const list = el('ul', 'mcp-import__notes');
        for (const note of notes) list.append(note);
        main.append(list);
      }
      row.append(main);
      importList.append(row);
    }

    importNote?.classList.toggle('hidden', importCandidates.length === 0);
  }

  function renderImportSkipped(skippedEntries) {
    if (!importSkipped) return;
    importSkipped.replaceChildren();
    importSkipped.classList.toggle('hidden', skippedEntries.length === 0);
    if (skippedEntries.length === 0) return;

    importSkipped.append(el('h4', null,
      tPlural('mcpImport.skipped', skippedEntries.length)));
    const list = el('ul', null);
    for (const entry of skippedEntries) {
      const item = el('li', null);
      item.append(el('strong', null, entry.name));
      item.append(document.createTextNode(` — ${tMessage(entry.reason)}`));
      list.append(item);
    }
    importSkipped.append(list);
  }

  function selectedImportCandidates() {
    return importCandidates.filter((candidate) => !importUnchecked.has(candidate.id));
  }

  /** While the import saves, its button is inert but keeps the focus. */
  function setImportBusy(busy) {
    importBusy = busy;
    if (busy) btnImportApply?.setAttribute('aria-disabled', 'true');
    else btnImportApply?.removeAttribute('aria-disabled');
  }

  function updateImportApply() {
    if (!btnImportApply) return;
    const count = selectedImportCandidates().length;
    btnImportApply.disabled = count === 0;
    btnImportApply.textContent = count === 0
      ? t('mcpImport.apply')
      : tPlural('mcpImport.apply.count', count);
  }

  /** Bei jeder Eingabe neu lesen — der Block ist klein, das kostet nichts. */
  function refreshImportPreview() {
    const text = importInput?.value ?? '';
    const result = parseMcpServersBlock(text, { existingIds: servers.map((server) => server.id) });

    importCandidates = result.candidates;
    // Abgewaehlte Kennungen, die es nicht mehr gibt, vergessen.
    importUnchecked = new Set([...importUnchecked].filter(
      (id) => importCandidates.some((candidate) => candidate.id === id)));

    // Ein leeres Feld ist kein Fehler, sondern der Ausgangszustand.
    const error = text.trim() ? result.errors[0] || null : null;
    setError(importError, error ? tMessage(error) : '');
    importInput?.setAttribute('aria-invalid', error ? 'true' : 'false');
    // The line is rewritten on every keystroke, so it is no live region
    // itself. What is said out loud is a change of the kind of error — a
    // JSON position that moves along with the cursor is not news (CR-B14-09).
    const kind = error?.key || null;
    if (kind !== announcedImportError) {
      announcedImportError = kind;
      announceImport(error ? tMessage(error) : '');
    }
    if (importCount) {
      const gefunden = result.candidates.length;
      const gesamt = gefunden + result.skipped.length;
      importCount.textContent = gesamt === 0
        ? ''
        : gefunden === gesamt
          ? tPlural('mcpImport.count.all', gefunden)
          : tPlural('mcpImport.count.partial', gefunden, { total: gesamt });
    }
    renderImportPreview();
    renderImportSkipped(result.skipped);
    updateImportApply();
  }

  function announceImport(message) {
    if (importAnnouncer) importAnnouncer.textContent = message || '';
  }

  function openImport({ onClosed = null } = {}) {
    importGeneration += 1;
    setImportBusy(false);
    onImportClosed = onClosed;
    if (importInput) importInput.value = '';
    importCandidates = [];
    importUnchecked = new Set();
    announcedImportError = null;
    announceImport('');
    setError(importError, '');
    refreshImportPreview();
    importOverlay?.classList.remove('hidden');
    importOverlay?.setAttribute('aria-hidden', 'false');
    queueMicrotask(() => importInput?.focus());
  }

  function closeImport() {
    const wasOpen = importOverlay ? !importOverlay.classList.contains('hidden') : false;
    importGeneration += 1;
    setImportBusy(false);
    importOverlay?.classList.add('hidden');
    importOverlay?.setAttribute('aria-hidden', 'true');
    if (!wasOpen) return;
    const closed = onImportClosed;
    onImportClosed = null;
    closed?.();
  }

  /**
   * Uebernimmt die angehakten Kandidaten — einen nach dem anderen, ueber
   * denselben Speicherweg wie ein von Hand eingetragener Server.
   *
   * Ein Fehlschlag bricht nicht ab: Die uebrigen sind unabhaengig voneinander,
   * und ein halb durchgelaufener Import, der nichts sagt, waere schlimmer als
   * einer, der nennt, was nicht ging.
   */
  async function applyImport() {
    const auswahl = selectedImportCandidates();
    if (auswahl.length === 0 || importBusy) return;

    const generation = importGeneration;
    setImportBusy(true);
    const gescheitert = [];
    let letztes = null;

    for (const candidate of auswahl) {
      let result = null;
      try {
        result = await api.saveMcpServer?.(toMcpServerInput(candidate));
      } catch (err) {
        console.warn('[mcp] an imported server could not be saved:', err?.message ?? err);
        result = null;
      }
      if (result?.ok) letztes = result;
      else gescheitert.push(`${candidate.label}: ${tMessage(result?.errors?.[0]) || tMessage(result?.error) || t('mcpImport.failed.unknown')}`);
    }

    if (letztes) adopt(letztes);
    // Closed or reopened meanwhile: what went through is in the list, the
    // report belonged to the dialog that is gone (CR-B14-04).
    if (generation !== importGeneration) return;
    setImportBusy(false);
    if (gescheitert.length === 0) {
      closeImport();
      return;
    }
    // Was durchging, ist gespeichert und steht in der Liste; der Dialog bleibt
    // offen, damit der Rest nicht unbemerkt verloren geht.
    //
    // Erst neu lesen, dann melden: Die Vorschau setzt die Fehlerzeile aus dem
    // Parse-Ergebnis und wuerde eine vorher gesetzte Meldung gleich wieder
    // loeschen. Nebenbei stehen die eben gespeicherten Server jetzt als
    // „ersetzt" da, was sie ab sofort ja auch sind.
    refreshImportPreview();
    const report = t('mcpImport.failed', { details: gescheitert.join(' · ') });
    setError(importError, report);
    announceImport(report);
  }

  btnClose?.addEventListener('click', closeDialog);
  btnCancel?.addEventListener('click', closeDialog);
  btnSave?.addEventListener('click', save);
  btnDelete?.addEventListener('click', remove);
  btnTest?.addEventListener('click', test);
  dialog?.addEventListener('input', updateUnsaved);
  dialog?.addEventListener('change', updateUnsaved);
  btnImportClose?.addEventListener('click', closeImport);
  btnImportCancel?.addEventListener('click', closeImport);
  btnImportApply?.addEventListener('click', applyImport);
  importInput?.addEventListener('input', refreshImportPreview);
  // Einfuegen meldet sich vor dem Aktualisieren des Feldes — deshalb erst im
  // naechsten Tick lesen, sonst sieht die Vorschau den alten Stand.
  importInput?.addEventListener('paste', () => queueMicrotask(refreshImportPreview));
  importDialog?.addEventListener('keydown', (event) => {
    keepTabInside(importDialog, event);
    if (event.key !== 'Escape') return;
    event.stopPropagation();
    closeImport();
  });
  for (const kindName of Object.keys(ROW_KINDS)) {
    const { list, addButton } = ROW_KINDS[kindName];
    addButton?.addEventListener('click', () => {
      const row = secretRow(kindName);
      list.append(row);
      row.querySelector('input')?.focus();
    });
  }
  transportChoice?.addEventListener('change', syncTransport);
  // The sandbox section (#1272): the registry and the container note follow
  // the command as it is typed.
  fieldCommand?.addEventListener('input', renderSandbox);
  fieldArgs?.addEventListener('input', renderSandbox);
  fieldSandbox?.addEventListener('change', () => {
    sandboxDraft = { ...sandboxDraft, enabled: fieldSandbox.checked };
    renderSandbox();
  });
  btnHostAdd?.addEventListener('click', () => {
    if (addHost()) fieldHost?.focus();
  });
  fieldHost?.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    addHost();
  });
  btnFolderAdd?.addEventListener('click', addFolder);
  dialog?.addEventListener('keydown', (event) => {
    keepTabInside(dialog, event);
    if (event.key !== 'Escape') return;
    event.stopPropagation();
    closeDialog();
  });

  // Language change (epic #277): the import preview is built entirely here,
  // out of reach of `applyTranslations`.
  onLocaleChange(() => {
    renderImportPreview();
    renderSandbox();
    if (endpointHint?.childElementCount) {
      endpointHint.replaceChildren();
      showEndpointNotice(true);
    }
  });

  return {
    /**
     * The dialog of one server, or of a new one without an id; `only` sets a
     * new one up for that workspace alone. False when the server is gone or
     * the list cannot be read.
     *
     * @param {{ id?: string, addHost?: string, only?: { root: string }|null, onClosed?: () => void }} [request]
     */
    async open({ id = '', addHost: host = '', only = null, onClosed = null } = {}) {
      if (!(await load())) return false;
      const server = id ? servers.find((entry) => entry.id === id) : null;
      if (id && !server) return false;
      openDialog(server, { addHost: host, only, onClosed });
      return true;
    },
    /** The import of a pasted configuration. @param {{ onClosed?: () => void }} [request] */
    async openImport({ onClosed = null } = {}) {
      if (!(await load())) return false;
      openImport({ onClosed });
      return true;
    },
    close() {
      closeDialog();
      closeImport();
    },
  };
}
