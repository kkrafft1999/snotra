// The folders Snotra reaches, in the preview (#1691): one list of those it may
// read and change, one of those it may only read. The workspace's own folder is
// the first of the former and cannot be taken away; further ones are added and
// removed here, for this workspace or for every one. Main picks a folder with
// the system's dialog and confirms whatever it widens.

import contracts from '../generated/contracts.js';
import { t } from '../i18n.js';
import { createListView } from './list-view.js';
import { tildePath } from '../utils/program-allowance-view.js';
import { GRANT_KINDS, fileGroupName, fileGroupOf, toolsOf } from '../utils/workspace-page-view.js';
import {
  FOLDER_ICON, LOCK_ICON, cancellable, everywhereLink, everywhereRemoval, followPermissions, readReach, toolSwitchItem,
} from './reach-items.js';

const { KNOWLEDGE_REF_KINDS } = contracts;

/** The groups of file tools that go with each list. */
const GROUPS = { write: ['write', 'other'], read: ['read'] };

async function add(context, scope) {
  const { api, workspaceRoot, knowledge } = context;
  return cancellable(await api.addReadFolder({
    scope, root: scope === 'workspace' ? workspaceRoot : null, write: knowledge.source === 'write',
  }));
}

function hereItem(context, folder, homeDir) {
  const { api, workspaceRoot } = context;
  const name = tildePath(folder.path, homeDir);
  return {
    key: `here:${folder.path}`,
    name,
    lines: folder.file ? [t('workspacePage.data.file')] : [],
    on: null,
    icon: FOLDER_ICON,
    links: [everywhereLink(context, GRANT_KINDS.FOLDER, folder.path, name)],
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

function everyItem(context, folder, homeDir) {
  const name = tildePath(folder.path, homeDir);
  return {
    key: `all:${folder.path}`,
    name,
    lines: folder.file ? [t('workspacePage.data.file')] : [],
    on: null,
    icon: FOLDER_ICON,
    ...everywhereRemoval(name, () => context.api.removeReadFolder(folder.path, { scope: 'global', root: null })),
  };
}

export const foldersView = createListView({
  id: 'folders',
  kind: KNOWLEDGE_REF_KINDS.FOLDERS,
  prefix: 'folders',
  settings: { panel: 'security' },
  follow: followPermissions,

  async load(context) {
    const { overview, config, here, homeDir } = await readReach(context);
    if (!overview) return null;
    const write = context.knowledge.source === 'write';
    const mine = (folders) => (folders ?? []).filter((folder) => typeof folder?.path === 'string' && Boolean(folder.write) === write);
    const workspace = write
      ? [{ key: 'workspace', name: tildePath(context.workspaceRoot, homeDir), lines: [t('fileView.folders.fixed')], on: null, icon: LOCK_ICON }]
      : [];
    const tools = toolsOf(config, 'files');
    const switches = GROUPS[context.knowledge.source]
      .map((group) => [group, tools.filter((tool) => fileGroupOf(tool) === group)])
      .filter(([, members]) => members.length > 0)
      .map(([group, members]) => toolSwitchItem(context, {
        key: group, name: fileGroupName(group), description: members.map((tool) => tool.name).join(', '), members,
      }));
    return {
      sections: [
        { title: t('fileView.grant.thisRoom'), items: [...workspace, ...mine(here?.readFolders).map((folder) => hereItem(context, folder, homeDir))] },
        { title: t('fileView.grant.everyRoom'), items: mine(overview.global?.readFolders).map((folder) => everyItem(context, folder, homeDir)) },
        { title: t('fileView.folders.tools'), items: switches },
      ],
      actions: [{ label: t('fileView.folders.addEverywhere'), run: () => add(context, 'global') }],
    };
  },

  create: { direct: true, run: (context) => add(context, 'workspace') },
});
