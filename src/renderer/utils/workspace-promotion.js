import contracts from '../generated/contracts.js';
import { mcpServerPayload } from './mcp-server-payload.js';

const { EXECUTION_TOOL_PREFS, SKILL_STATUS, WORKSPACE_SCOPE_CHOICES, WORKSPACE_SCOPE_KINDS } = contracts;

/**
 * *Make available everywhere* for a tool, an MCP server or one of the user's
 * skills that a workspace has *Only here* (#1583, concept section 2, rule 5):
 * switched on in the base kit, then the workspace's own entry dropped, so it
 * follows the base kit like any other item.
 *
 * Both steps go through the paths the settings use, so main decides as it
 * does there: an execution tool switched on for every workspace is
 * confirmed natively (#1104), an MCP server keeps its command and secrets
 * untouched, a skill is bound to the right list (#576). A tool whose switch
 * was not confirmed stays *Only here* and is named in `notConfirmed`.
 *
 * Should the second step fail, the item is on in the base kit and still
 * listed for the workspace — on either way, nothing more than intended.
 *
 * @param {object} options
 * @param {any} options.api
 * @param {string} options.root
 * @param {string} options.kind  a WORKSPACE_SCOPE_KINDS value
 * @param {string[]} options.names
 * @returns {Promise<{ ok: boolean, error?: unknown, notConfirmed?: string[] }>}
 */
export async function promoteScopeItems({ api, root, kind, names }) {
  const wanted = (Array.isArray(names) ? names : []).filter((name) => typeof name === 'string' && name);
  if (!root || wanted.length === 0) return { ok: false };
  let done = wanted;
  const notConfirmed = [];
  let step;
  if (kind === WORKSPACE_SCOPE_KINDS.TOOLS) {
    step = await switchToolsOn(api, wanted);
    done = step.done;
    notConfirmed.push(...step.notConfirmed);
  } else if (kind === WORKSPACE_SCOPE_KINDS.MCP_SERVERS) {
    step = await switchServersOn(api, wanted);
  } else if (kind === WORKSPACE_SCOPE_KINDS.SKILLS) {
    step = await switchSkillsOn(api, wanted);
  } else {
    return { ok: false };
  }
  if (!step.ok) return { ok: false, error: step.error, ...(notConfirmed.length ? { notConfirmed } : {}) };
  if (done.length === 0) return { ok: true, notConfirmed };
  // A server that only reads here still only reads here (#1685): what becomes the same everywhere is that it is on.
  const scope = kind === WORKSPACE_SCOPE_KINDS.MCP_SERVERS ? WORKSPACE_SCOPE_CHOICES.FOLLOW : WORKSPACE_SCOPE_CHOICES.INHERIT;
  const answer = await api.setWorkspaceScope({ root, kind, names: done, scope });
  if (!answer?.ok) return { ok: false, error: answer?.error };
  return { ok: true, ...(notConfirmed.length ? { notConfirmed } : {}) };
}

/** The base kit's tool switches: off-list and execution switches, as *Settings* writes them. */
async function switchToolsOn(api, names) {
  const prefs = await api.getUIPrefs();
  const disabled = Array.isArray(prefs?.disabledTools) ? prefs.disabledTools : [];
  const patch = { disabledTools: disabled.filter((name) => !names.includes(name)) };
  const execution = new Map();
  for (const name of names) {
    const pref = Object.prototype.hasOwnProperty.call(EXECUTION_TOOL_PREFS, name) ? EXECUTION_TOOL_PREFS[name] : null;
    if (!pref) continue;
    patch[pref] = true;
    execution.set(pref, name);
  }
  const saved = await api.setUIPrefs(patch);
  if (!saved || typeof saved !== 'object') return { ok: false, done: [], notConfirmed: [] };
  const refused = (Array.isArray(saved.notConfirmed) ? saved.notConfirmed : [])
    .map((pref) => execution.get(pref))
    .filter(Boolean);
  return { ok: true, done: names.filter((name) => !refused.includes(name)), notConfirmed: refused };
}

/**
 * An MCP server's switch for every workspace, with everything else as stored.
 *
 * @param {any} api
 * @param {string} id
 * @param {boolean} enabled
 * @returns {Promise<{ ok: boolean, error?: unknown }>}
 */
export async function switchServerEverywhere(api, id, enabled) {
  const catalog = await api.getMcpCatalog();
  const server = (Array.isArray(catalog?.servers) ? catalog.servers : []).find((entry) => entry?.id === id);
  if (!server) return { ok: false };
  if ((server.enabled === true) === enabled) return { ok: true };
  const answer = await api.saveMcpServer(mcpServerPayload(server, { enabled }));
  return answer?.ok ? { ok: true } : { ok: false, error: answer?.errors?.[0] || answer?.error };
}

/**
 * The way back from *Make available everywhere* for an MCP server (#1691): on
 * in this workspace, then off for every one. In that order, so that a second
 * step that fails takes the server from nobody. *Read only* stays as it is.
 *
 * @param {{ api: any, root: string, id: string }} options
 * @returns {Promise<{ ok: boolean, error?: unknown }>}
 */
export async function keepServerHere({ api, root, id }) {
  const answer = await api.setWorkspaceScope({
    root, kind: WORKSPACE_SCOPE_KINDS.MCP_SERVERS, names: [id], scope: WORKSPACE_SCOPE_CHOICES.HERE,
  });
  if (!answer?.ok) return { ok: false, error: answer?.error };
  return switchServerEverywhere(api, id, false);
}

async function switchServersOn(api, ids) {
  for (const id of ids) {
    const step = await switchServerEverywhere(api, id, true);
    if (!step.ok) return step;
  }
  return { ok: true };
}

/** The base kit's selection plus the skills: what *Settings › Knowledge* would store with them ticked. */
async function switchSkillsOn(api, names) {
  const catalog = await api.getSkillCatalog();
  // An unreadable catalogue is not an empty selection (CR-B14-06): nothing is written then.
  if (!Array.isArray(catalog?.skills)) return { ok: false };
  const ticked = new Set(catalog.skills.filter((skill) => skill?.status === SKILL_STATUS.ACTIVE).map((skill) => skill.name));
  for (const name of names) ticked.add(name);
  const saved = await api.setUIPrefs({ activeSkills: [...ticked] });
  return saved && typeof saved === 'object' ? { ok: true } : { ok: false };
}
