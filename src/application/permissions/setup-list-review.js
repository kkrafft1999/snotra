'use strict';

/**
 * What a setup list asks of this computer (#1584, concept section 5): each
 * entry of `.agents/workspace.json` in one of four groups —
 *
 *  - `there`   *Already there*: the workspace has it; nothing to do.
 *  - `grant`   *Needs your approval*: one click of the user's gives it — a
 *              host, a program's hosts, an outside folder, a tool, an MCP
 *              server or a skill switched on here, a default mode.
 *  - `you`     *Needs you*: no click here can give it — a program not
 *              installed, an MCP server not set up, a folder that is not
 *              there, a tool this Snotra does not have.
 *  - `refused` *Not taken over*: what no list may ask for, and what a list
 *              asks for that may never be granted from one.
 *
 * Pure: the state of this computer comes in as plain data, read in main.
 * Nothing here grants; it only says what a grant would be.
 *
 * Whether an entry is *new* depends on the keys the user has seen (the
 * record in the signed policy): an entry is new when one of its asks has a
 * key not seen yet. Without a record every entry is new. Only new entries
 * are asked about again — an added entry, or one that wants more.
 */

const { SETUP_ENTRY_KINDS, setupListEntries, refusalKey } = require('../../shared/contracts/workspace-setup-list');

/** The four groups, in the order the dialog shows them. */
const SETUP_GROUPS = Object.freeze({
  GRANT: 'grant',
  YOU: 'you',
  REFUSED: 'refused',
  THERE: 'there',
});

/** Why an entry needs the user rather than a click. */
const SETUP_NEEDS = Object.freeze({
  /** The program is not on this computer's PATH. */
  NOT_INSTALLED: 'not-installed',
  /** No MCP server of that name is set up. */
  NOT_SET_UP: 'not-set-up',
  /** No skill of that name, or one that cannot be read. */
  NO_SKILL: 'no-skill',
  /** The tool needs something first: a key, an image model (`setup` says which). */
  NOT_CONFIGURED: 'not-configured',
  /** This Snotra has no tool of that name. */
  UNKNOWN_TOOL: 'unknown-tool',
  /** The folder is not there on this computer. */
  NO_FOLDER: 'no-folder',
});

/** Why an entry of a list is not taken over, beyond what the contract refuses. */
const SETUP_ENTRY_REFUSALS = Object.freeze({
  /** A folder no grant may open: a location with credentials, the home folder, Snotra's own storage. */
  FOLDER_NOT_ALLOWED: 'folder-not-allowed',
});

/**
 * @typedef {import('../../shared/contracts/workspace-setup-list').SetupList} SetupList
 * @typedef {import('../../shared/contracts/workspace-setup-list').SetupRefusal} SetupRefusal
 * @typedef {import('../../shared/contracts/workspace-setup-list').SetupEntry} SetupEntry
 *
 * @typedef {Object} SetupToolState
 * @property {string} name
 * @property {boolean} on        offered in this workspace
 * @property {boolean} [canSwitch]  off, and *On here only* would switch it on
 * @property {string|null} [setup]  what it needs first, when it cannot be switched on
 *
 * @typedef {Object} SetupProgramState
 * @property {string|null} path   where the name resolves on this computer; null: not installed
 * @property {string[]} domains   what the allowances for that path give it already, in this workspace
 *
 * @typedef {Object} SetupFolderState
 * @property {string|null} abs    where the list's path leads on this computer
 * @property {boolean} exists
 * @property {boolean} inside     within the workspace folder: needs no grant
 * @property {boolean} keepable   a grant may open it at that access
 * @property {'read'|'write'|null} kept  what a kept folder gives it already
 *
 * @typedef {Object} SetupState
 * @property {SetupToolState[]} tools
 * @property {Array<{ id: string, label: string, available: boolean }>} mcpServers
 * @property {Array<{ name: string, on: boolean, valid: boolean }>} skills
 * @property {string[]} hosts     kept open in this workspace, its own and the base kit's
 * @property {Record<string, SetupProgramState>} programs  by the list's program name
 * @property {Record<string, SetupFolderState>} folders    by the list's path
 * @property {string} mode        the workspace's default mode now
 *
 * @typedef {Object} SetupRow
 * @property {string} id
 * @property {string} kind
 * @property {string} name
 * @property {string} reason
 * @property {string} group       a SETUP_GROUPS value
 * @property {boolean} isNew      one of its asks was not seen yet
 * @property {boolean} widened    seen before, and now asking for more
 * @property {boolean} preselected  ticked when the dialog opens
 * @property {string[]} asks      every key the entry asks under
 * @property {string[]} hosts     a program's hosts it does not have yet (all of them in `there`)
 * @property {'read'|'write'} [access]  a folder's
 * @property {string} [abs]       a folder's path on this computer
 * @property {string} [path]      a program's path on this computer
 * @property {string} [need]      in `you`: a SETUP_NEEDS value
 * @property {string|null} [setup]  in `you` for a tool: what it needs first
 * @property {string} [refusal]   in `refused`: a SETUP_REFUSALS or SETUP_ENTRY_REFUSALS value
 * @property {string} [field]     in `refused`: where in the list
 * @property {string} [serverId]  an MCP server's id here, when there is one
 *
 * @typedef {Object} SetupReview
 * @property {SetupRow[]} rows    every entry and refusal of the list
 * @property {number} pending     new rows in `grant`, `you` or `refused`: what the dialog asks about
 * @property {string[]} keys      every key the list asks under now: what a review records as seen
 */

/**
 * @param {string} kind
 * @param {Partial<SetupRow> & { id: string, name: string, group: string, asks: string[] }} fields
 * @param {Set<string>|null} seen
 * @returns {SetupRow}
 */
function rowOf(kind, fields, seen) {
  const unseen = fields.asks.filter((key) => !seen || !seen.has(key));
  return {
    kind,
    reason: '',
    hosts: [],
    preselected: false,
    ...fields,
    isNew: unseen.length > 0,
    widened: !!seen && unseen.length > 0 && unseen.length < fields.asks.length,
  };
}

/**
 * Whether a mode suggested by a list tightens what the workspace has now:
 * *Always ask* where it had *Smart* or *Auto*, *Smart* where it had *Auto*.
 *
 * @param {string} current
 * @param {string} suggested
 */
function tightens(current, suggested) {
  if (suggested === 'ask-all') return current !== 'ask-all';
  return suggested === 'smart' && current === 'auto';
}

/**
 * @param {SetupEntry} entry
 * @param {SetupState} state
 * @param {Set<string>|null} seen
 * @returns {SetupRow}
 */
function reviewEntry(entry, state, seen) {
  const { id, kind, name, reason, asks } = entry;
  const base = { id, name, reason, asks };
  switch (kind) {
    case SETUP_ENTRY_KINDS.TOOL: {
      const tool = state.tools.find((t) => t.name === name) || null;
      if (!tool) return rowOf(kind, { ...base, group: SETUP_GROUPS.YOU, need: SETUP_NEEDS.UNKNOWN_TOOL }, seen);
      if (tool.on) return rowOf(kind, { ...base, group: SETUP_GROUPS.THERE }, seen);
      if (tool.canSwitch !== true) {
        return rowOf(kind, { ...base, group: SETUP_GROUPS.YOU, need: SETUP_NEEDS.NOT_CONFIGURED, setup: tool.setup || null }, seen);
      }
      return rowOf(kind, { ...base, group: SETUP_GROUPS.GRANT, preselected: true }, seen);
    }
    case SETUP_ENTRY_KINDS.MCP_SERVER: {
      const wanted = name.toLowerCase();
      const server = state.mcpServers.find((s) => s.label.toLowerCase() === wanted)
        || state.mcpServers.find((s) => s.id.toLowerCase() === wanted)
        || null;
      if (!server) return rowOf(kind, { ...base, group: SETUP_GROUPS.YOU, need: SETUP_NEEDS.NOT_SET_UP }, seen);
      const group = server.available ? SETUP_GROUPS.THERE : SETUP_GROUPS.GRANT;
      return rowOf(kind, { ...base, group, serverId: server.id, preselected: !server.available }, seen);
    }
    case SETUP_ENTRY_KINDS.SKILL: {
      const skill = state.skills.find((s) => s.name === name) || null;
      if (!skill || !skill.valid) return rowOf(kind, { ...base, group: SETUP_GROUPS.YOU, need: SETUP_NEEDS.NO_SKILL }, seen);
      return rowOf(kind, { ...base, group: skill.on ? SETUP_GROUPS.THERE : SETUP_GROUPS.GRANT, preselected: !skill.on }, seen);
    }
    case SETUP_ENTRY_KINDS.HOST: {
      const kept = state.hosts.includes(name);
      return rowOf(kind, { ...base, group: kept ? SETUP_GROUPS.THERE : SETUP_GROUPS.GRANT, preselected: !kept }, seen);
    }
    case SETUP_ENTRY_KINDS.PROGRAM: {
      const program = state.programs[name] || { path: null, domains: [] };
      if (!program.path) {
        return rowOf(kind, { ...base, group: SETUP_GROUPS.YOU, need: SETUP_NEEDS.NOT_INSTALLED, hosts: entry.hosts }, seen);
      }
      const missing = entry.hosts.filter((host) => !program.domains.includes(host));
      if (missing.length === 0) {
        return rowOf(kind, { ...base, group: SETUP_GROUPS.THERE, path: program.path, hosts: entry.hosts }, seen);
      }
      // What is asked is what the program does not have yet, of the hosts
      // the user has not seen — a widened entry shows only what is wider.
      const unseen = missing.filter((host) => !seen || !seen.has(`program-host:${name}:${host}`));
      return rowOf(kind, {
        ...base,
        group: SETUP_GROUPS.GRANT,
        path: program.path,
        hosts: unseen.length > 0 ? unseen : missing,
        preselected: true,
      }, seen);
    }
    case SETUP_ENTRY_KINDS.FOLDER: {
      const access = entry.access === 'write' ? 'write' : 'read';
      const folder = state.folders[name] || null;
      if (!folder || !folder.abs || !folder.exists) {
        return rowOf(kind, { ...base, access, group: SETUP_GROUPS.YOU, need: SETUP_NEEDS.NO_FOLDER, ...(folder?.abs ? { abs: folder.abs } : {}) }, seen);
      }
      const covered = folder.inside || folder.kept === 'write' || (folder.kept === 'read' && access === 'read');
      if (covered) return rowOf(kind, { ...base, access, abs: folder.abs, group: SETUP_GROUPS.THERE }, seen);
      if (!folder.keepable) {
        return rowOf(kind, {
          ...base, access, abs: folder.abs, group: SETUP_GROUPS.REFUSED, refusal: SETUP_ENTRY_REFUSALS.FOLDER_NOT_ALLOWED,
        }, seen);
      }
      // Outside the folder: never ticked for the user (concept section 5).
      return rowOf(kind, { ...base, access, abs: folder.abs, group: SETUP_GROUPS.GRANT, preselected: false }, seen);
    }
    case SETUP_ENTRY_KINDS.MODE: {
      if (state.mode === name) return rowOf(kind, { ...base, group: SETUP_GROUPS.THERE }, seen);
      // Ticked only when it tightens what the workspace has.
      return rowOf(kind, { ...base, group: SETUP_GROUPS.GRANT, preselected: tightens(state.mode, name) }, seen);
    }
    default:
      return rowOf(kind, { ...base, group: SETUP_GROUPS.REFUSED }, seen);
  }
}

/**
 * @param {{ list: SetupList, refused: SetupRefusal[], seen?: string[]|null, state: SetupState }} input
 * @returns {SetupReview}
 */
function reviewSetupList({ list, refused, seen = null, state }) {
  const seenSet = Array.isArray(seen) ? new Set(seen) : null;
  const rows = setupListEntries(list).map((entry) => reviewEntry(entry, state, seenSet));
  for (const refusal of refused) {
    const key = refusalKey(refusal);
    rows.push(rowOf('refused', {
      id: key,
      name: refusal.name || '',
      group: SETUP_GROUPS.REFUSED,
      refusal: refusal.kind,
      field: refusal.field,
      asks: [key],
    }, seenSet));
  }
  const pending = rows.filter((row) => row.isNew && row.group !== SETUP_GROUPS.THERE).length;
  const keys = [...new Set(rows.flatMap((row) => row.asks))];
  return { rows, pending, keys };
}

module.exports = {
  SETUP_GROUPS,
  SETUP_NEEDS,
  SETUP_ENTRY_REFUSALS,
  reviewSetupList,
};
