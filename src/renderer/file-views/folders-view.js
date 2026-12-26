// The folders and files outside the workspace that Snotra may use, in the
// preview (#1691): one list for this workspace, one for every one, which the
// workspace's names in one line on top (#1696). Each entry
// has a switch for how far it goes, *Read only* or *Read & write*. The
// workspace's own folder is the first of its list and stays as it is. Main
// picks with the system's dialog and confirms whatever widens. The tools behind
// it are named in words below the list.

import contracts from '../generated/contracts.js';
import { t, tPlural } from '../i18n.js';
import { createListView } from './list-view.js';
import { tildePath } from '../utils/program-allowance-view.js';
import { FILE_TOOL_GROUPS, GRANT_KINDS, fileGroupName, fileGroupOf, toolsOf } from '../utils/workspace-page-view.js';
import {
  FILE_ICON, FOLDER_ICON, LOCK_ICON, cancellable, everywhereRemoval, everywhereSign, followPermissions, readReach,
  thisRoomSigns, toolSwitchItem,
} from './reach-items.js';
import { alsoHere } from './room-switches.js';

const { KNOWLEDGE_REF_KINDS } = contracts;

/** Which grants a list is about, in main's words. */
function scopeOf({ knowledge, workspaceRoot }) {
  return knowledge.source === 'workspace' ? { scope: 'workspace', root: workspaceRoot } : { scope: 'global', root: null };
}

/** Read only to begin with; the switch says more. */
const add = async (context, file) => cancellable(await context.api.addReadFolder({ ...scopeOf(context), write: false, file }));

const isInside = (parent, path) => path !== parent && path.startsWith(/[\\/]$/.test(parent) ? parent : `${parent}${parent.includes('\\') ? '\\' : '/'}`);

function accessOf(context, folder, name) {
  return {
    on: folder.write === true,
    text: t(folder.write ? 'fileView.folders.access.write' : 'fileView.folders.access.read'),
    label: t('fileView.folders.access.switch', { name }),
    // What may not be written to anyway can still be taken back to reading.
    disabled: folder.writeLocked === true && !folder.write,
    set: async (write) => cancellable(await context.api.setReadFolderAccess({ ...scopeOf(context), path: folder.path, write })),
  };
}

/** @param {object[]} everything  every grant that holds here, to say where a wider one decides */
function folderItem(context, folder, homeDir, everything) {
  const { api, workspaceRoot } = context;
  const name = tildePath(folder.path, homeDir);
  const locked = folder.writeLocked === true && !folder.write;
  const wider = !folder.write && !locked ? everything.find((other) => other.write && !other.file && isInside(other.path, folder.path)) : null;
  const lines = [];
  if (locked) lines.push(t('fileView.folders.locked'));
  if (wider) lines.push(t('fileView.folders.wider', { name: tildePath(wider.path, homeDir) }));
  const item = {
    key: `${context.knowledge.source}:${folder.path}`,
    name,
    iconLabel: t(folder.file ? 'workspacePage.data.file' : 'workspacePage.data.folder'),
    lines,
    on: null,
    icon: folder.file ? FILE_ICON : FOLDER_ICON,
    access: accessOf(context, folder, name),
  };
  if (context.knowledge.source !== 'workspace') {
    return {
      ...item,
      tools: thisRoomSigns(context, GRANT_KINDS.FOLDER, folder.path, name),
      ...everywhereRemoval(name, () => api.removeReadFolder(folder.path, { scope: 'global', root: null })),
    };
  }
  return {
    ...item,
    // A sign like the bin's: the row has its words and its switch already.
    tools: everywhereSign(context, GRANT_KINDS.FOLDER, folder.path, name),
    removeLabel: t('fileView.grant.remove'),
    async remove() {
      const answer = await api.removeReadFolder(folder.path, { scope: 'workspace', root: workspaceRoot });
      if (!answer?.ok) return answer;
      return {
        ok: true,
        said: () => t('fileView.grant.removed', { name }),
        undo: async () => cancellable(await api.restoreReadFolders({ root: workspaceRoot, paths: [folder.path] })),
      };
    },
  };
}

/** The workspace's own folder: always there, always both. */
function ownFolder({ workspaceRoot }, homeDir) {
  const name = tildePath(workspaceRoot, homeDir);
  return {
    key: 'workspace',
    name,
    lines: [t('fileView.folders.fixed')],
    on: null,
    icon: LOCK_ICON,
    access: { on: true, text: t('fileView.folders.access.write'), label: t('fileView.folders.access.switch', { name }), disabled: true },
  };
}

/** The tools in words, a group each; in a workspace's list with the way to switch one off or on here. */
function toolNotes(context, config) {
  const tools = toolsOf(config, 'files');
  const here = context.knowledge.source === 'workspace';
  const items = FILE_TOOL_GROUPS
    .map((group) => [group, tools.filter((tool) => fileGroupOf(tool) === group)])
    .filter(([, members]) => members.length > 0)
    .map(([group, members]) => {
      const name = fileGroupName(group);
      const item = toolSwitchItem(context, { key: group, name, description: members.map((tool) => tool.name).join(', '), members });
      const action = item.on ? 'off' : 'on';
      return {
        key: group,
        name,
        text: item.description,
        state: here ? item.lines[0] ?? '' : '',
        link: here && !item.disabled
          ? { label: t(`fileView.folders.tools.${action}`), ariaLabel: t(`fileView.folders.tools.${action}.label`, { name }), run: () => item.toggle(!item.on) }
          : null,
      };
    });
  return items.length ? { title: t('fileView.folders.tools'), items } : null;
}

export const foldersView = createListView({
  id: 'folders',
  kind: KNOWLEDGE_REF_KINDS.FOLDERS,
  prefix: 'folders',
  settings: { panel: 'sandbox' },
  follow: followPermissions,

  async load(context) {
    const { overview, config, here, homeDir } = await readReach(context);
    if (!overview) return null;
    const known = (folders) => (folders ?? []).filter((folder) => typeof folder?.path === 'string');
    const mine = known(here?.readFolders);
    const every = known(overview.global?.readFolders);
    const inRoom = context.knowledge.source === 'workspace';
    const item = (folder) => folderItem(context, folder, homeDir, inRoom ? [...mine, ...every] : every);
    const also = inRoom ? alsoHere(context, KNOWLEDGE_REF_KINDS.FOLDERS, every.length ? [tPlural('fileView.global.folders.count', every.length)] : []) : null;
    return {
      sections: inRoom ? [
        { key: 'also', items: also ? [also] : [] },
        { key: 'own', own: true, title: t('fileView.folders.own'), items: [ownFolder(context, homeDir), ...mine.map(item)] },
      ] : [{ key: 'own', items: every.map(item) }],
      moreAdds: [{ label: t('fileView.folders.addFile'), run: () => add(context, true) }],
      notes: toolNotes(context, config),
    };
  },

  create: { direct: true, run: (context) => add(context, false) },
});
