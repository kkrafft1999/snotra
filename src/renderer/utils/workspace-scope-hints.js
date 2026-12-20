import contracts from '../generated/contracts.js';
import { t } from '../i18n.js';
import { basenameOf } from './nativePath.js';

/**
 * The settings hold the base kit; the open workspace can add an item to it
 * (*Only here*) or leave one out (*Off here*, #1581). Where it does, the
 * settings row says so in a quiet second line, so that the base-kit switch
 * does not look like the whole truth. The scopes come from the same answer
 * the workspace page reads (`chat:getConfiguration`, settings only).
 */

/** The scopes a hint is shown for: the two that differ from the base kit. */
const HINT_SCOPES = new Set([contracts.ITEM_SCOPES.HERE, contracts.ITEM_SCOPES.OFF_HERE]);

const PIN = '<path d="M8 14.2s4.6-4.1 4.6-7.6a4.6 4.6 0 0 0-9.2 0c0 3.5 4.6 7.6 4.6 7.6z"/><circle cx="8" cy="6.6" r="1.6"/>';
const PIN_OFF = '<path d="M8 14.2s4.6-4.1 4.6-7.6a4.6 4.6 0 0 0-9.2 0c0 3.5 4.6 7.6 4.6 7.6z"/><path d="M2.2 2.2 13.8 13.8"/>';

/**
 * Where a knowledge switch of the open workspace differs from the base kit
 * (#1582): `here` when the workspace switches on what is off everywhere,
 * `offHere` when it leaves out what is on. `source` is a level, a memory
 * scope or the AGENTS.md entry as main reports them: `enabled` the base
 * kit, `workspace` the workspace's own value (`null` for none).
 *
 * @param {{ enabled?: unknown, workspace?: unknown }|null|undefined} source
 * @returns {'here'|'offHere'|null}
 */
export function switchHintScope(source) {
  if (!source || typeof source.workspace !== 'boolean') return null;
  const base = source.enabled !== false;
  if (source.workspace === base) return null;
  return source.workspace ? contracts.ITEM_SCOPES.HERE : contracts.ITEM_SCOPES.OFF_HERE;
}

/** No folder open, or the answer could not be read: nothing to hint at. */
export const NO_SCOPE_HINTS = Object.freeze({ name: '', tools: new Map(), execution: new Map(), mcpServers: new Map(), skills: new Map() });

function scopesOf(rows, key) {
  const out = new Map();
  for (const row of Array.isArray(rows) ? rows : []) {
    const name = row?.[key];
    if (typeof name === 'string' && name && HINT_SCOPES.has(row.scope)) out.set(name, row.scope);
  }
  return out;
}

/**
 * Where the open workspace differs from the base kit, by kind and name.
 *
 * @param {object} api
 * @param {string|null|undefined} root  the open folder
 * @returns {Promise<{ name: string, tools: Map<string, string>, execution: Map<string, string>, mcpServers: Map<string, string>, skills: Map<string, string> }>}
 */
export async function readWorkspaceScopeHints(api, root) {
  if (!root || typeof api?.getChatConfiguration !== 'function') return NO_SCOPE_HINTS;
  let config = null;
  try {
    config = await api.getChatConfiguration({ invokedSkills: [], scope: 'workspace' });
  } catch {
    // A hint is extra: without the answer the settings show the base kit,
    // which is what they hold anyway.
    config = null;
  }
  if (!config || config.workspaceOpen === false) return NO_SCOPE_HINTS;
  const builtIn = (Array.isArray(config.tools) ? config.tools : []).filter((tool) => !tool?.mcpServer);
  return {
    name: basenameOf(root) || root,
    // An MCP tool goes by its server, which has a hint of its own.
    tools: scopesOf(builtIn, 'name'),
    // The execution switches are known by their kind, not by a tool name.
    execution: scopesOf(builtIn, 'execution'),
    mcpServers: scopesOf(config.mcpServers, 'id'),
    // A folder skill is "only here" by nature; its settings row says so already.
    skills: scopesOf((Array.isArray(config.skills) ? config.skills : []).filter((skill) => skill?.source !== contracts.SKILL_SOURCES.WORKSPACE_AGENTS), 'name'),
  };
}

/** A stable key of the hints, so that a panel redraws only when they change. */
export function scopeHintsKey(hints) {
  const flat = (map) => [...map.entries()].sort();
  return JSON.stringify([hints.name, flat(hints.tools), flat(hints.execution), flat(hints.mcpServers), flat(hints.skills)]);
}

/**
 * The second line under a settings row, or null when the item follows the
 * base kit in the open workspace.
 *
 * @param {string|undefined} scope  `here` or `offHere`
 * @param {string} name  the workspace's name
 * @returns {HTMLElement|null}
 */
export function scopeHintElement(scope, name) {
  if (!HINT_SCOPES.has(scope) || !name) return null;
  const line = document.createElement('span');
  line.className = 'settings-scope-hint';
  line.dataset.scope = scope;
  line.innerHTML = `<svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${scope === 'here' ? PIN : PIN_OFF}</svg>`;
  const words = document.createElement('span');
  words.textContent = t(`settings.workspaceScope.${scope}`, { name });
  line.append(words);
  line.title = t(`settings.workspaceScope.${scope}.title`, { name });
  return line;
}

/**
 * The second line under the interpreter field (#1582): the open workspace
 * runs Python with an interpreter of its own, whatever the field says.
 *
 * @param {string} name  the workspace's name
 * @param {string} path  the interpreter it uses
 * @returns {HTMLElement|null}
 */
export function interpreterHintElement(name, path) {
  if (!name || !path) return null;
  const line = scopeHintElement(contracts.ITEM_SCOPES.HERE, name);
  if (!line) return null;
  line.classList.add('settings-scope-hint--interpreter');
  line.querySelector('span').textContent = t('settings.workspaceSetting.python', { name, path });
  line.title = t('settings.workspaceSetting.python.title', { name });
  return line;
}
