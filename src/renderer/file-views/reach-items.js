// What the lists of *Tools & data* have in common (#1691): what the workspace
// and every workspace were let reach, the switch of a tool in this workspace,
// and the way from one workspace to all of them and back.

import { t } from '../i18n.js';
import { isCancelledResult } from '../state/tool-permissions.js';

export const LOCK_ICON = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" focusable="false"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>';
export const FOLDER_ICON = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" focusable="false"><path d="M4 20a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2Z"/></svg>';
const line = (paths) => `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" focusable="false">${paths}</svg>`;
export const FILE_ICON = line('<path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8Z"/><path d="M14 3v5h5"/>');
export const PROGRAM_ICON = line('<path d="m5 7 5 5-5 5M12 19h7"/>');
export const HOST_ICON = line('<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.5 3.5 5.5 3.5 9s-1 6.500-3.500 9c-2.500-2.500-3.500-5.500-3.500-9s1-6.500 3.500-9Z"/>');
/** One workspace, where the globe is every one. */
export const HOME_ICON = line('<path d="M4 11.5 12 4.5l8 7V20a1 1 0 0 1-1 1h-4.5v-6h-5v6H5a1 1 0 0 1-1-1Z"/>');
export const VARIABLE_ICON = line('<path d="M8 4c-2 0-2 2-2 4s0 3-2 4c2 1 2 2 2 4s0 4 2 4M16 4c2 0 2 2 2 4s0 3 2 4c-2 1-2 2-2 4s0 4-2 4"/>');

/** A dialog the user closed is no failure. */
export const cancellable = (answer) => (isCancelledResult(answer) ? { ...answer, cancelled: true } : answer);

/** The preview's lists follow what an approval card or the settings changed. */
export const followPermissions = (context, reload) => context.api.onToolPermissionsChanged?.(() => reload());

/** What the lists are read from. */
export async function readReach({ api, workspaceRoot }) {
  const [overview, config] = await Promise.all([
    api.getSandboxOverview(),
    api.getChatConfiguration({ invokedSkills: [], scope: 'workspace' }),
  ]);
  const here = (overview?.workspaces ?? []).find((entry) => entry?.root === workspaceRoot) ?? null;
  return { overview, config, here, homeDir: overview?.homeDir ?? '' };
}

/** *Allow in every workspace* for one of this workspace's grants; main asks natively. */
export function everywhereLink({ api, workspaceRoot }, kind, key, name, label = 'fileView.grant.promote') {
  return {
    label: t(label),
    async run() {
      const answer = cancellable(await api.makeGrantGlobal({ kind, key, root: workspaceRoot }));
      return answer?.ok ? { ...answer, said: () => t('fileView.grant.promoted', { name }) } : answer;
    },
  };
}

/**
 * The way back: a grant for every workspace, from now on only in the open one.
 * Asked about in its row, since the other workspaces lose it. An empty list
 * where no workspace is open to keep it.
 */
export function thisRoomLinks({ api, workspaceRoot }, kind, key, name, label = 'fileView.grant.keepHere') {
  if (!workspaceRoot) return [];
  return [{
    label: t(label),
    confirm: t('fileView.grant.keepHere.ask'),
    confirmLabel: t('fileView.grant.keepHere.yes'),
    async run() {
      const answer = await api.makeGrantLocal({ kind, key, root: workspaceRoot });
      return answer?.ok ? { ...answer, said: () => t('fileView.grant.keptHere', { name }) } : answer;
    },
  }];
}

/** A removal that holds for every workspace is asked about first. */
export function everywhereRemoval(name, remove) {
  return {
    removeLabel: t('fileView.grant.remove'),
    confirm: t('fileView.grant.removeEverywhere'),
    confirmLabel: t('fileView.grant.remove'),
    async remove() {
      const answer = cancellable(await remove());
      return answer?.ok ? { ...answer, said: () => t('fileView.grant.removed', { name }) } : answer;
    },
  };
}

/**
 * The switch of some tools: what they are in this workspace. Flipping it sets
 * that for this workspace only, and back to as everywhere where that is it.
 */
export function toolSwitchItem({ api, workspaceRoot }, { key, name, description, members }) {
  const scopes = members.map((tool) => tool.scope);
  const isOn = (scope) => scope === 'everywhere' || scope === 'here';
  const named = (scope) => members.filter((tool) => tool.scope === scope).map((tool) => tool.name);
  const lines = [];
  if (scopes.includes('offHere')) lines.push(t('fileView.grant.offHere'));
  else if (scopes.includes('here')) lines.push(t('fileView.grant.onHere'));
  else if (scopes.includes('off')) lines.push(t('fileView.grant.offEverywhere'));
  return {
    key: `tools:${key}`,
    name,
    plainName: true,
    description,
    lines,
    on: scopes.every(isOn),
    disabled: !scopes.every((scope) => isOn(scope) || scope === 'off' || scope === 'offHere'),
    switchLabel: t('fileView.grant.switch', { name }),
    async toggle(on) {
      const steps = on
        ? [['inherit', named('offHere')], ['here', named('off')]]
        : [['offHere', named('everywhere')], ['inherit', named('here')]];
      for (const [scope, names] of steps) {
        if (!names.length) continue;
        const answer = await api.setWorkspaceScope({ root: workspaceRoot, kind: 'tools', names, scope });
        if (!answer?.ok) return cancellable(answer);
      }
      return { ok: true };
    },
  };
}
