import { t } from '../i18n.js';

/**
 * What the approval card says about a program allowance (#408), and how a path
 * is written there and in the kit's lists.
 */

/** `/Users/me/x` → `~/x`; anything outside the home folder stays as it is. */
export function tildePath(value, homeDir = '') {
  if (typeof value !== 'string') return '';
  if (!homeDir) return value;
  if (value === homeDir) return '~';
  return value.startsWith(`${homeDir}/`) ? `~${value.slice(homeDir.length)}` : value;
}

/**
 * `~/…` for a path the sandbox reported (#792). Seatbelt reports the
 * resolved path, so a home under `/var` or `/tmp` (macOS links them into
 * `/private`) comes back as `/private/var/…`.
 */
export function sandboxPath(target, homeDir = '') {
  const shown = tildePath(target, homeDir);
  if (shown !== target || !/^\/(var|tmp)\//.test(homeDir)) return shown;
  return tildePath(target, `/private${homeDir}`);
}

/** File name of a program path. */
export function programLabel(programPath) {
  return typeof programPath === 'string' ? programPath.split('/').pop() || programPath : '';
}

const SKIP_KEYS = Object.freeze({
  compound: 'approval.allowance.skipped.compound',
  expansion: 'approval.allowance.skipped.expansion',
  otherFile: 'approval.allowance.skipped.otherFile',
  redirectOutside: 'approval.allowance.skipped.redirectOutside',
  redirectSecrets: 'approval.allowance.skipped.redirectSecrets',
  scriptChanged: 'approval.allowance.skipped.scriptChanged',
  otherInterpreter: 'approval.allowance.skipped.otherInterpreter',
});

/**
 * What the approval card says about a program allowance, or null. Applied:
 * a bold prefix and what the run gets besides the domains, which already
 * stand under "Network". Skipped: one sentence why it stays off.
 */
export function describeAllowanceOnCard(isolation, { homeDir = '' } = {}) {
  if (!isolation || isolation.isolated !== true) return null;
  const settingsLabel = t('approval.allowance.settings');
  const granted = isolation.allowance;
  if (granted && typeof granted.program === 'string' && granted.program) {
    const folders = (Array.isArray(granted.writePaths) ? granted.writePaths : [])
      .map((folder) => tildePath(folder, homeDir));
    const params = { folders: folders.join(', ') };
    let key = 'approval.allowance.domainsOnly';
    if (folders.length > 0 && granted.trustd) key = 'approval.allowance.both';
    else if (folders.length > 0) key = 'approval.allowance.foldersOnly';
    else if (granted.trustd) key = 'approval.allowance.trustdOnly';
    // The run gets these variables from the allowance (#1262).
    const credentials = Array.isArray(granted.credentials) ? granted.credentials.filter((name) => typeof name === 'string' && name) : [];
    // What it may read (#1538) gets a sentence of its own: reading and
    // writing are never folded into one phrase.
    const reads = (Array.isArray(granted.readPaths) ? granted.readPaths : [])
      .map((folder) => tildePath(folder, homeDir));
    // The variables it sets (#1554), with their values: a path the run is
    // pointed at is nothing to keep from the person approving it.
    const variables = (Array.isArray(granted.variables) ? granted.variables : [])
      .filter((variable) => variable && typeof variable.name === 'string' && variable.name)
      .map((variable) => `${variable.name}=${tildePath(String(variable.value ?? ''), homeDir)}`);
    const extras = [
      ...(reads.length > 0 ? [t('approval.allowance.reads', { folders: reads.join(', ') })] : []),
      ...(credentials.length > 0 ? [t('approval.allowance.credentials', { names: credentials.join(', ') })] : []),
      ...(variables.length > 0 ? [t('approval.allowance.variables', { variables: variables.join(', ') })] : []),
    ];
    // "Its domains are listed under Network" says nothing true for a run
    // with no domains at all — an allowance that only sets a variable (#1554).
    const noDomains = !(Array.isArray(isolation.domains) && isolation.domains.length > 0);
    const lead = key === 'approval.allowance.domainsOnly' && noDomains && extras.length > 0 ? [] : [t(key, params)];
    const text = [...lead, ...extras].join(' ');
    return {
      kind: 'applied',
      prefix: granted.script === true
        ? t('approval.allowance.prefixScript', { program: granted.program, interpreter: granted.interpreter || '' })
        : t('approval.allowance.prefix', { program: granted.program }),
      text,
      settingsLabel,
    };
  }
  const skipped = isolation.allowanceSkipped;
  if (skipped && SKIP_KEYS[skipped.reason] && typeof skipped.program === 'string') {
    return { kind: 'skipped', prefix: '', text: t(SKIP_KEYS[skipped.reason], { program: skipped.program }), settingsLabel };
  }
  return null;
}
