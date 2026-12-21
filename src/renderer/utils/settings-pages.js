import { t } from '../i18n.js';

/**
 * How the interface names a settings page (#1119): the pages of the base kit
 * sit in the group All workspaces (#1583, before: Tools), so their name
 * carries it — "All workspaces › Autonomy", as the dialog's heading and the
 * manual's menu paths say it. The other pages go by their own name.
 */
const PAGE_GROUPS = Object.freeze({
  workspaces: 'workspaces',
  security: 'workspaces',
  sandbox: 'workspaces',
  memory: 'workspaces',
});

/** "All workspaces › Security", or "Models" for a page outside a group. */
export function settingsPageName(panel) {
  const name = t(`settings.nav.${panel}`);
  const group = PAGE_GROUPS[panel];
  return group ? `${t(`settings.nav.group.${group}`)} › ${name}` : name;
}

/** "Settings › All workspaces › Security". */
export function settingsMenuPath(panel) {
  return `${t('settings.title')} › ${settingsPageName(panel)}`;
}
