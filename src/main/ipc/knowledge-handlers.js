'use strict';

/**
 * Settings › Knowledge (#1278): what the page shows besides skills and
 * memory — the rules files of both levels with their state and switches, the
 * AGENTS.md files found, the folder's text marked when it showed a covert
 * signal (#1280), the agent's last changes to knowledge files with *Undo*,
 * and the hints of the review for memory and rules entries (#1279) — those
 * dismissed kept in the UI preferences, `dismissedKnowledgeHints`.
 *
 * Nothing here takes a path from the renderer: a file to open is named by
 * its source and name, and resolved against what the listing found.
 */

const { createSettingsError } = require('../../shared/contracts/settings');
const { createMessage } = require('../../shared/contracts/message');
const { WORKSPACE_KNOWLEDGE_KEYS, withWorkspaceKnowledge, workspaceSettingsFor } = require('../../shared/contracts/workspace-settings');
const {
  RULE_LEVELS,
  RULE_SOURCES,
  RULE_SOURCE_PATHS,
  RULE_LIMITS,
  isValidRuleName,
  isRuleLevel,
  ruleSwitchKey,
  ruleFileId,
} = require('../../shared/contracts/rules');
const {
  PROJECT_INSTRUCTION_SOURCES,
  PROJECT_INSTRUCTION_SOURCE_PATHS,
  PROJECT_INSTRUCTIONS_FILE,
  projectInstructionSwitchKey,
} = require('../../shared/contracts/project-instructions');
const { MEMORY_SCOPES, MEMORY_SCOPE_SHORT_PATHS, isMemoryScope } = require('../../shared/contracts/memory');
const { SKILL_SOURCES } = require('../../shared/contracts/skills');
const { KNOWLEDGE_REF_KINDS, KNOWLEDGE_LISTS, isKnowledgeList } = require('../../shared/contracts/knowledge-ref');
const { isValidSkillName } = require('../../shared/contracts/skills');
const { SYSTEM_SKILL_PREFIX } = require('../../shared/contracts/knowledge-write');
const { newRuleFileText } = require('../../shared/contracts/knowledge-write');
const { findCovertSignals } = require('../../application/chat/injection-detector');
const { planRules, applyKnowledgeBudget, ON_DEMAND_REASONS } = require('../../application/chat/rules-prompt');
const { reviewKnowledge } = require('../../application/chat/knowledge-review');
const { resolveHistoryCharLimit } = require('../../application/chat/chat-history-trim');
const { createKnowledgeFileAccess } = require('../services/knowledge-file-access');
const { createKnowledgeHintActions, HintActionError } = require('../services/knowledge-hint-actions');

/** What a hint's button asks main to do (#1279); *Distil…* (#1316) joins them later. */
const HINT_ACTION_NAMES = new Set(['remove', 'moveToRules', 'createSkill', 'merge']);

/**
 * Where a hint's entry or file is, as the page shows paths.
 *
 * @param {any} at
 */
function placeOf(at) {
  if (at.kind === 'memory' || at.kind === 'memoryFile') return MEMORY_SCOPE_SHORT_PATHS[at.scope] || '';
  if (at.kind === 'rule' || at.kind === 'ruleFile') return `${RULE_SOURCE_PATHS[/** @type {import('../../shared/contracts/rules').RuleSource} */ (at.source)]}/${at.name}.md`;
  return '';
}

/** @param {Array<{ kind: string }>|null} signals */
const kindsOf = (signals) => (signals ? [...new Set(signals.map((signal) => signal.kind))] : []);

/** The first line of an AGENTS.md that says something, for the list (#1691): no heading, no mark. */
function firstLineOf(/** @type {string} */ text) {
  const line = text.split(/\r?\n/).map((entry) => entry.trim())
    .find((entry) => entry && !entry.startsWith('#') && !entry.startsWith('<!--') && !/^[-*+=`~|>\s]*$/.test(entry)) ?? '';
  return line.replace(/^([-*+]|\d+\.)\s+/, '').slice(0, RULE_LIMITS.DESCRIPTION_CHARS);
}

/**
 * @param {Object} deps
 * @param {import('./trusted-sender').GuardedIpcMain} deps.ipcMain
 * @param {Record<string, string>} deps.REQ
 * @param {any} deps.knowledge  from create-knowledge.js
 * @param {any} deps.memory
 * @param {any} [deps.skills]  the skills service, for the user's own `SKILL.md` files
 * @param {any} deps.uiPrefsStore
 * @param {() => string|null} deps.getActiveWorkspaceRoot
 * @param {Pick<import('electron').Shell, 'openPath'>|null} [deps.shell]
 * @param {((target: string) => Promise<void>)|null} [deps.moveToTrash]
 * @param {typeof import('fs/promises')} deps.fs
 * @param {typeof import('path')} deps.path
 * @param {string} deps.homeDir
 * @param {() => Date} [deps.now]  the review's clock, for "noted a while ago"
 */
function registerKnowledgeHandlers({ ipcMain, REQ, knowledge, memory, uiPrefsStore, getActiveWorkspaceRoot, skills = null, shell = null, moveToTrash = null, fs, path, homeDir, now = () => new Date() }) {
  const { rules, projectInstructions, journal, systemPrompt = null } = knowledge;
  const fileAccess = createKnowledgeFileAccess({ fs, path });
  const hintActions = createKnowledgeHintActions({ fs, path, homeDir, rules, memory, knowledgeWriter: knowledge.knowledgeWriter, journal });

  async function buildState() {
    const workspaceRoot = getActiveWorkspaceRoot();
    // `enabled` is the base kit's switch, which Settings › Knowledge flips;
    // what applies in the open folder (#1582) decides what counts and is
    // reported as `enabledHere`, the folder's own value as `workspace`.
    const base = await uiPrefsStore.readUIPrefs();
    const prefs = withWorkspaceKnowledge(base, workspaceRoot);
    const own = /** @type {Record<string, unknown>} */ (workspaceSettingsFor(base.workspaceScopes, workspaceRoot));
    const ownValue = (/** @type {string} */ key) => (typeof own[key] === 'boolean' ? own[key] : null);
    const listing = await rules.load({ workspaceRoot });
    const switchedOff = new Set(Array.isArray(prefs.disabledRules) ? prefs.disabledRules : []);
    const levelOn = (/** @type {string} */ level) => (level === RULE_LEVELS.WORKSPACE ? prefs.rulesWorkspaceEnabled !== false : prefs.rulesUserEnabled !== false);
    const levelOnInBaseKit = (/** @type {string} */ level) => (level === RULE_LEVELS.WORKSPACE ? base.rulesWorkspaceEnabled !== false : base.rulesUserEnabled !== false);
    const usable = listing.files.filter((/** @type {any} */ file) => !file.shadowed && levelOn(file.level) && !switchedOff.has(ruleSwitchKey(file, workspaceRoot)));

    const agentsFiles = prefs.projectInstructionsEnabled === false ? [] : await projectInstructions.load({ workspaceRoot });
    const agentsOff = new Set(Array.isArray(prefs.disabledInstructions) ? prefs.disabledInstructions : []);
    const agentsOn = (/** @type {string} */ source) => !agentsOff.has(projectInstructionSwitchKey(source, workspaceRoot));
    // The global one also stays out where the workspace does without the global rules (#1696).
    const agentsSent = (/** @type {string} */ source) => agentsOn(source)
      && (source === PROJECT_INSTRUCTION_SOURCES.WORKSPACE_AGENTS || prefs.userInstructionsEnabled !== false);
    const agentsFound = (await projectInstructions.list?.({ workspaceRoot })) ?? [];
    const memoryFiles = await memory.load({ workspaceRoot });
    const memoryChars = memoryFiles.reduce((/** @type {number} */ sum, /** @type {any} */ file) => sum + file.text.length, 0);
    // The budgets as a chat with the default context would meet them — the
    // same resolution the chat engine runs, for a provider on the network
    // (#1610); the context breakdown of a chat says what its own model left.
    const budgeted = applyKnowledgeBudget({
      plan: planRules(usable),
      files: usable,
      budgetChars: Math.floor(resolveHistoryCharLimit(prefs, false) / 4),
      memoryChars,
      agentsMdChars: agentsFiles.filter((/** @type {any} */ file) => agentsSent(file.source)).reduce((/** @type {number} */ sum, /** @type {any} */ file) => sum + file.text.length, 0),
    });

    const levels = [RULE_LEVELS.WORKSPACE, RULE_LEVELS.USER].map((level) => {
      const sources = level === RULE_LEVELS.WORKSPACE ? [RULE_SOURCES.WORKSPACE] : [RULE_SOURCES.USER_SNOTRA, RULE_SOURCES.USER_AGENTS];
      return {
        level,
        enabled: levelOnInBaseKit(level),
        enabledHere: levelOn(level),
        workspace: ownValue(level === RULE_LEVELS.WORKSPACE ? WORKSPACE_KNOWLEDGE_KEYS.RULES : WORKSPACE_KNOWLEDGE_KEYS.GLOBAL_RULES),
        available: level === RULE_LEVELS.USER || Boolean(workspaceRoot),
        dir: RULE_SOURCE_PATHS[sources[0]],
        files: listing.files.filter((/** @type {any} */ file) => file.level === level).map((/** @type {any} */ file) => {
          const key = ruleSwitchKey(file, workspaceRoot);
          const reason = budgeted.plan.onDemand.get(ruleFileId(file));
          return {
            source: file.source,
            name: file.name,
            path: `${RULE_SOURCE_PATHS[/** @type {import('../../shared/contracts/rules').RuleSource} */ (file.source)]}/${file.name}.md`,
            description: file.description,
            descriptionDerived: file.descriptionDerived,
            always: file.always,
            chars: file.body.length,
            truncated: file.truncated,
            shadowed: file.shadowed === true,
            key,
            on: !switchedOff.has(key),
            overBudget: reason === ON_DEMAND_REASONS.OVER_LEVEL_BUDGET,
            givenWay: reason === ON_DEMAND_REASONS.KNOWLEDGE_BUDGET,
            covert: file.source === RULE_SOURCES.WORKSPACE
              ? kindsOf(findCovertSignals(file.always ? `${file.description}\n${file.body}` : file.description)) : [],
          };
        }),
        inSubfolders: sources.reduce((sum, source) => sum + (listing.inSubfolders?.[source] || 0), 0),
        overLimit: sources.reduce((sum, source) => sum + (listing.overLimit?.[source] || 0), 0),
        invalid: (listing.invalid || []).filter((/** @type {any} */ item) => sources.includes(item.source)).map((/** @type {any} */ item) => item.file),
      };
    });

    // A memory file is known by its level, and the folder's by the folder too,
    // so that a hint dismissed in one project stays in the others.
    const hints = reviewKnowledge({
      memory: memoryFiles.map((/** @type {any} */ file) => ({
        scope: file.scope,
        text: file.text,
        key: file.scope === MEMORY_SCOPES.WORKSPACE ? `memory:${file.scope}:${workspaceRoot || ''}` : `memory:${file.scope}`,
      })),
      rules: listing.files.map((/** @type {any} */ file) => {
        const key = ruleSwitchKey(file, workspaceRoot);
        return {
          level: file.level, source: file.source, name: file.name, body: file.body, always: file.always,
          on: levelOn(file.level) && !switchedOff.has(key), shadowed: file.shadowed === true, truncated: file.truncated === true, key,
        };
      }),
      now: now(),
      dismissed: Array.isArray(prefs.dismissedKnowledgeHints) ? prefs.dismissedKnowledgeHints : [],
    }).map((hint) => ({
      ...hint,
      actions: hintActions.actionsOf(hint),
      where: placeOf(hint.at),
      ...(hint.with ? { withWhere: placeOf(hint.with) } : {}),
    }));

    const workspaceMemory = memoryFiles.find((/** @type {any} */ file) => file.scope === MEMORY_SCOPES.WORKSPACE);
    return {
      workspaceRoot,
      rules: levels,
      agents: {
        enabled: base.projectInstructionsEnabled !== false,
        enabledHere: prefs.projectInstructionsEnabled !== false,
        workspace: ownValue('projectInstructionsEnabled'),
        files: agentsFiles.map((/** @type {any} */ file) => ({
          source: file.source,
          path: PROJECT_INSTRUCTION_SOURCE_PATHS[file.source],
          inFolder: file.source === PROJECT_INSTRUCTION_SOURCES.WORKSPACE_AGENTS,
          on: agentsOn(file.source),
          chars: file.text.length,
          truncated: file.truncated === true,
          givenWay: agentsSent(file.source) && budgeted.agentsMdRoom !== null,
          covert: file.source === PROJECT_INSTRUCTION_SOURCES.WORKSPACE_AGENTS ? kindsOf(findCovertSignals(file.text)) : [],
        })),
        // Every file that is there, also while none is sent: the preview's lists (#1691).
        found: agentsFound.map((/** @type {any} */ file) => ({
          source: file.source,
          path: PROJECT_INSTRUCTION_SOURCE_PATHS[file.source],
          key: projectInstructionSwitchKey(file.source, workspaceRoot),
          on: agentsOn(file.source),
          description: firstLineOf(file.text),
          covert: file.source === PROJECT_INSTRUCTION_SOURCES.WORKSPACE_AGENTS ? kindsOf(findCovertSignals(file.text)) : [],
        })),
      },
      memoryCovert: workspaceMemory ? kindsOf(findCovertSignals(workspaceMemory.text)) : [],
      hints,
      // The settings' old system prompt, as long as it has not moved (#1696): its first line.
      systemPrompt: firstLineOf(prefs.baseSystemPrompt || ''),
      journal: journal ? (await journal.list()).flatMap((/** @type {any} */ entry) => changeOf(entry, workspaceRoot)) : [],
    };
  }

  /**
   * A change of the journal for the list it belongs to (#1696): the open
   * folder's or the global one; those of other folders are not shown.
   *
   * @param {any} entry
   * @param {string|null} workspaceRoot
   */
  function changeOf({ file, ...entry }, workspaceRoot) {
    if (entry.path.startsWith('~/')) return [{ ...entry, level: RULE_LEVELS.USER }];
    const inFolder = workspaceRoot ? path.relative(path.resolve(workspaceRoot), file || '') : '';
    const here = inFolder && !inFolder.startsWith('..') && !path.isAbsolute(inFolder);
    return here ? [{ ...entry, level: RULE_LEVELS.WORKSPACE }] : [];
  }

  /** The folders skills lie in: the open folder's, and the user's two. */
  function skillDirs(/** @type {string|null} */ workspaceRoot) {
    return {
      workspace: workspaceRoot ? path.join(path.resolve(workspaceRoot), '.agents', 'skills') : null,
      user: [path.join(homeDir, '.snotra', 'skills'), path.join(homeDir, '.agents', 'skills')],
    };
  }

  /** The global AGENTS.md a new one becomes. */
  function userInstructionsFile() {
    return path.join(homeDir, '.snotra', PROJECT_INSTRUCTIONS_FILE);
  }

  /** Where a file lies, in full, the home folder written as `~` (#1691). */
  function locationOf(/** @type {string} */ file) {
    const inHome = path.relative(homeDir, file);
    return !inHome || inHome.startsWith('..') || path.isAbsolute(inHome) ? file : `~${path.sep}${inHome}`;
  }

  /**
   * The file a request names, as the listing found it — never a path the
   * renderer made up. One of the open folder must not lead out of it (`root`);
   * `shown` is how the page writes its place.
   *
   * @param {{ kind?: unknown, source?: unknown, name?: unknown }} request
   * @returns {Promise<{ file: string, root: string|null, shown: string, creatable?: boolean, location?: string }|null>}
   */
  async function targetOf({ kind, source, name }) {
    const workspaceRoot = getActiveWorkspaceRoot();
    if (kind === KNOWLEDGE_REF_KINDS.MEMORY) {
      if (!isMemoryScope(source)) return null;
      const scope = /** @type {'workspace'|'user'} */ (source);
      const file = memory?.paths({ workspaceRoot })[scope];
      if (!file) return null;
      return { file, root: scope === MEMORY_SCOPES.WORKSPACE ? workspaceRoot : null, shown: MEMORY_SCOPE_SHORT_PATHS[scope], creatable: true };
    }
    if (kind === KNOWLEDGE_REF_KINDS.RULE) {
      if (typeof source !== 'string' || !isValidRuleName(name)) return null;
      const dir = rules.dirOf?.({ workspaceRoot, source });
      if (!dir) return null;
      const shownDir = RULE_SOURCE_PATHS[/** @type {import('../../shared/contracts/rules').RuleSource} */ (source)];
      return { file: path.join(dir, `${name}.md`), root: source === RULE_SOURCES.WORKSPACE ? workspaceRoot : null, shown: `${shownDir}/${name}.md` };
    }
    if (kind === KNOWLEDGE_REF_KINDS.RULES) {
      if (!isRuleLevel(source)) return null;
      const folder = source === RULE_LEVELS.WORKSPACE;
      const own = folder ? RULE_SOURCES.WORKSPACE : RULE_SOURCES.USER_SNOTRA;
      const dir = rules.dirOf?.({ workspaceRoot, source: own });
      if (!dir) return null;
      // `AGENTS.md` stands among the rules (#1696): the headline names it where there is one.
      const agents = ((await projectInstructions.list?.({ workspaceRoot })) ?? [])
        .filter((/** @type {any} */ file) => (file.source === PROJECT_INSTRUCTION_SOURCES.WORKSPACE_AGENTS) === folder)
        .map((/** @type {any} */ file) => (folder ? path.join(String(workspaceRoot), PROJECT_INSTRUCTIONS_FILE) : file.file));
      return { file: dir, root: null, shown: RULE_SOURCE_PATHS[own], location: [...agents, dir].map(locationOf).join(', ') };
    }
    if (kind === KNOWLEDGE_REF_KINDS.SKILLS) {
      if (!isRuleLevel(source) || !skills) return null;
      const own = skillDirs(workspaceRoot);
      if (source === RULE_LEVELS.WORKSPACE) return own.workspace ? { file: own.workspace, root: null, shown: '.agents/skills' } : null;
      // The headline names the folders the user's skills really lie in.
      const { skills: known } = await skills.listCatalog({ workspaceRoot });
      const used = own.user.filter((dir) => known.some((/** @type {any} */ skill) => path.dirname(skill.path) === dir));
      return {
        file: own.user[0], root: null, shown: '~/.snotra/skills',
        location: (used.length ? used : [own.user[0]]).map(locationOf).join(', '),
      };
    }
    // Every list that is left is one of *Tools & data*, or the settings.
    if (isKnowledgeList(kind)) {
      if (!KNOWLEDGE_LISTS[String(kind)].includes(String(source))) return null;
      // Nothing on disk: the path only tells one list from another. What holds
      // in every workspace is there without an open one, too (#1696).
      const base = source === RULE_LEVELS.USER ? path.join(homeDir, '.snotra') : workspaceRoot && path.join(workspaceRoot, '.agents');
      return base ? { file: path.join(base, `.list-${kind}-${source}`), root: null, shown: '', location: '' } : null;
    }
    if (kind === KNOWLEDGE_REF_KINDS.AGENTS) {
      // An empty file is one too: it was just made, or emptied, and is to be written.
      const found = (await projectInstructions.list?.({ workspaceRoot })) ?? [];
      if (!found.some((/** @type {any} */ file) => file.source === source)) return null;
      const shown = PROJECT_INSTRUCTION_SOURCE_PATHS[/** @type {string} */ (source)];
      if (source === PROJECT_INSTRUCTION_SOURCES.WORKSPACE_AGENTS) {
        return workspaceRoot ? { file: path.join(workspaceRoot, 'AGENTS.md'), root: workspaceRoot, shown: 'AGENTS.md' } : null;
      }
      return typeof shown === 'string' && shown.startsWith('~/') ? { file: path.join(homeDir, shown.slice(2)), root: null, shown } : null;
    }
    if (kind === KNOWLEDGE_REF_KINDS.SKILL) {
      // A skill that comes with the app is part of it, not a file to change.
      if (!skills || !name || source === SKILL_SOURCES.SYSTEM) return null;
      const { skills: known } = await skills.listCatalog({ workspaceRoot });
      const skill = known.find((/** @type {any} */ entry) => entry.source === source && entry.name === name);
      if (!skill) return null;
      return {
        file: path.join(skill.path, 'SKILL.md'),
        root: source === SKILL_SOURCES.WORKSPACE_AGENTS ? workspaceRoot : null,
        shown: `${path.basename(skill.path)}/SKILL.md`,
      };
    }
    return null;
  }

  ipcMain.handle(REQ.KNOWLEDGE_GET_STATE, async () => buildState());

  ipcMain.handle(REQ.KNOWLEDGE_SET_RULE_SWITCH, async (_event, payload) => {
    const level = payload?.level;
    const key = typeof payload?.key === 'string' ? payload.key.slice(0, 1024) : '';
    const enabled = payload?.enabled === true;
    if (!isRuleLevel(level) && !key) return createSettingsError(createMessage('settings.knowledge.error.invalid'));
    // The rules of every project can only be switched back on as a whole (#1691).
    if (level === RULE_LEVELS.WORKSPACE && !key && !enabled) return createSettingsError(createMessage('settings.knowledge.error.invalid'));
    await uiPrefsStore.updateUIPrefs((/** @type {any} */ prefs) => {
      if (isRuleLevel(level) && !key) {
        return { ...prefs, [level === RULE_LEVELS.WORKSPACE ? 'rulesWorkspaceEnabled' : 'rulesUserEnabled']: enabled };
      }
      const off = new Set(Array.isArray(prefs.disabledRules) ? prefs.disabledRules : []);
      if (enabled) off.delete(key);
      else off.add(key);
      return { ...prefs, disabledRules: [...off] };
    });
    return { ok: true, state: await buildState() };
  });

  ipcMain.handle(REQ.KNOWLEDGE_OPEN_FILE, async (_event, payload) => {
    const target = await targetOf(payload || {});
    if (!target || !shell) return createSettingsError(createMessage('settings.knowledge.error.open'));
    const failure = await shell.openPath(target.file);
    return failure ? createSettingsError(failure) : { ok: true };
  });

  // The preview's way to the same files (#1691): read, and written back as the
  // user's own edit. What lies in the home folder is reached by its source and
  // name alone; the file tools' boundary stays the open folder.
  ipcMain.handle(REQ.KNOWLEDGE_READ_FILE, async (_event, payload) => {
    const target = await targetOf(payload || {});
    if (!target) return { error: 'No such knowledge file.', reason: 'missing' };
    // A list is what its view asks for itself, not a text.
    const read = isKnowledgeList(payload.kind) ? { content: '', size: 0 } : await fileAccess.read(target);
    return { ...read, path: target.file, shown: target.shown, location: target.location ?? locationOf(target.file) };
  });

  ipcMain.handle(REQ.KNOWLEDGE_WRITE_FILE, async (_event, payload) => {
    const target = await targetOf(payload?.file || {});
    if (!target || isKnowledgeList(payload.file.kind)) return { error: 'No such knowledge file.', reason: 'missing' };
    const written = await fileAccess.write(target, payload?.content, payload?.options || {});
    // The next message shall have it, whether or not the folder watch was quicker.
    if ('ok' in written && payload.file.kind === KNOWLEDGE_REF_KINDS.SKILL) skills.reload();
    return written;
  });

  ipcMain.handle(REQ.KNOWLEDGE_NEW_RULE_FILE, async (_event, payload) => {
    const level = payload?.level;
    const name = typeof payload?.name === 'string' ? payload.name.trim() : '';
    const description = typeof payload?.description === 'string' ? payload.description.trim().slice(0, RULE_LIMITS.DESCRIPTION_CHARS) : '';
    if (!isRuleLevel(level) || !isValidRuleName(name)) return createSettingsError(createMessage('settings.knowledge.error.name'));
    if (!description) return createSettingsError(createMessage('settings.knowledge.error.description'));
    const source = level === RULE_LEVELS.WORKSPACE ? RULE_SOURCES.WORKSPACE : RULE_SOURCES.USER_SNOTRA;
    const dir = rules.dirOf?.({ workspaceRoot: getActiveWorkspaceRoot(), source });
    if (!dir) return createSettingsError(createMessage('settings.knowledge.error.noFolder'));
    const file = path.join(dir, `${name}.md`);
    try {
      await fs.mkdir(dir, { recursive: true });
      // `wx`: an existing file of that name is never written over.
      await fs.writeFile(file, newRuleFileText({ description, always: payload?.always === true, line: '- ' }), { encoding: 'utf8', flag: 'wx' });
    } catch (error) {
      return createSettingsError(error?.code === 'EEXIST' ? createMessage('settings.knowledge.error.exists') : (error?.message || createMessage('settings.knowledge.error.create')));
    }
    // The preview opens the new file itself.
    if (shell && payload?.open !== false) await shell.openPath(file);
    return { ok: true, state: await buildState() };
  });

  // Deleted from the preview's list (#1691); the text goes back to the view,
  // which can restore it.
  ipcMain.handle(REQ.KNOWLEDGE_DELETE_RULE_FILE, async (_event, payload) => {
    const failed = () => createSettingsError(createMessage('settings.knowledge.error.delete'));
    const target = await targetOf({ kind: KNOWLEDGE_REF_KINDS.RULE, source: payload?.source, name: payload?.name });
    if (!target) return failed();
    const read = await fileAccess.read(target);
    if (typeof read?.content !== 'string') return failed();
    // To the trash: what the view's *Undo* no longer brings back is still there.
    try {
      if (!moveToTrash) throw new Error('no trash');
      await moveToTrash(target.file);
    } catch (error) {
      console.warn('[knowledge] the rules file could not be deleted:', error?.message ?? error);
      return failed();
    }
    return { ok: true, text: read.content };
  });

  ipcMain.handle(REQ.KNOWLEDGE_RESTORE_RULE_FILE, async (_event, payload) => {
    const target = await targetOf({ kind: KNOWLEDGE_REF_KINDS.RULE, source: payload?.source, name: payload?.name });
    const text = typeof payload?.text === 'string' && payload.text.length <= 1024 * 1024 ? payload.text : null;
    if (!target || text === null) return createSettingsError(createMessage('settings.knowledge.error.create'));
    try {
      // `wx`: a file made meanwhile is never written over.
      await fs.writeFile(target.file, text, { encoding: 'utf8', flag: 'wx' });
    } catch (error) {
      return createSettingsError(createMessage(error?.code === 'EEXIST' ? 'settings.knowledge.error.exists' : 'settings.knowledge.error.create'));
    }
    return { ok: true };
  });

  // A skill of the preview's list (#1691): its whole folder goes to the trash.
  ipcMain.handle(REQ.KNOWLEDGE_DELETE_SKILL, async (_event, payload) => {
    const failed = () => createSettingsError(createMessage('settings.knowledge.error.deleteSkill'));
    const workspaceRoot = getActiveWorkspaceRoot();
    if (!skills || !moveToTrash) return failed();
    const { skills: known } = await skills.listCatalog({ workspaceRoot });
    const skill = known.find((/** @type {any} */ entry) => entry.source === payload?.source && entry.name === payload?.name);
    const dirs = skillDirs(workspaceRoot);
    // Only a folder directly in one of the skill folders; never a built-in one.
    if (!skill || skill.source === SKILL_SOURCES.SYSTEM || ![dirs.workspace, ...dirs.user].includes(path.dirname(skill.path))) return failed();
    try {
      await moveToTrash(skill.path);
    } catch (error) {
      console.warn('[knowledge] the skill could not be deleted:', error?.message ?? error);
      return failed();
    }
    skills.reload();
    return { ok: true };
  });

  ipcMain.handle(REQ.KNOWLEDGE_NEW_SKILL, async (_event, payload) => {
    const level = payload?.level;
    const name = typeof payload?.name === 'string' ? payload.name.trim() : '';
    const description = typeof payload?.description === 'string' ? payload.description.replace(/\s+/g, ' ').trim().slice(0, RULE_LIMITS.DESCRIPTION_CHARS) : '';
    const failed = (/** @type {string} */ key) => createSettingsError(createMessage(key));
    if (!isRuleLevel(level) || !isValidSkillName(name) || name.startsWith(SYSTEM_SKILL_PREFIX)) return failed('settings.knowledge.hint.error.skillName');
    if (!description) return failed('settings.knowledge.error.description');
    const workspaceRoot = getActiveWorkspaceRoot();
    const dirs = skillDirs(workspaceRoot);
    const dir = level === RULE_LEVELS.WORKSPACE ? dirs.workspace : dirs.user[0];
    if (!dir || !skills) return failed('settings.knowledge.error.noFolder');
    // A second skill of one name would hide the first.
    const { skills: known } = await skills.listCatalog({ workspaceRoot });
    if (known.some((/** @type {any} */ skill) => skill.name === name)) return createSettingsError(createMessage('settings.knowledge.hint.error.skillExists', { name }));
    const file = path.join(dir, name, 'SKILL.md');
    try {
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.writeFile(file, `---\nname: ${name}\ndescription: ${JSON.stringify(description)}\n---\n\n- \n`, { encoding: 'utf8', flag: 'wx' });
    } catch (error) {
      console.warn('[knowledge] the skill could not be created:', error?.message ?? error);
      return failed(error?.code === 'EEXIST' ? 'settings.knowledge.error.exists' : 'settings.knowledge.error.create');
    }
    skills.reload();
    return { ok: true };
  });

  // The preview's lists of AGENTS.md (#1691): one switched, made or thrown away.
  ipcMain.handle(REQ.KNOWLEDGE_SET_INSTRUCTIONS_SWITCH, async (_event, payload) => {
    const key = typeof payload?.key === 'string' ? payload.key.slice(0, 1024) : '';
    if (!key) return createSettingsError(createMessage('settings.knowledge.error.invalid'));
    await uiPrefsStore.updateUIPrefs((/** @type {any} */ prefs) => {
      const off = new Set(Array.isArray(prefs.disabledInstructions) ? prefs.disabledInstructions : []);
      if (payload.enabled === true) off.delete(key);
      else off.add(key);
      return { ...prefs, disabledInstructions: [...off] };
    });
    return { ok: true };
  });

  ipcMain.handle(REQ.KNOWLEDGE_NEW_INSTRUCTIONS, async (_event, payload) => {
    const level = payload?.level;
    if (!isRuleLevel(level)) return createSettingsError(createMessage('settings.knowledge.error.invalid'));
    const workspaceRoot = getActiveWorkspaceRoot();
    const folderFile = workspaceRoot ? path.join(workspaceRoot, PROJECT_INSTRUCTIONS_FILE) : null;
    const file = level === RULE_LEVELS.WORKSPACE ? folderFile : userInstructionsFile();
    if (!file) return createSettingsError(createMessage('settings.knowledge.error.noFolder'));
    try {
      await fs.mkdir(path.dirname(file), { recursive: true });
      // `wx`: an existing file, or a link of that name, is never written over.
      await fs.writeFile(file, `# ${PROJECT_INSTRUCTIONS_FILE}\n\n- \n`, { encoding: 'utf8', flag: 'wx' });
    } catch (error) {
      console.warn('[knowledge] AGENTS.md could not be created:', error?.message ?? error);
      return createSettingsError(createMessage('settings.knowledge.error.createInstructions'));
    }
    return { ok: true };
  });

  ipcMain.handle(REQ.KNOWLEDGE_DELETE_INSTRUCTIONS, async (_event, payload) => {
    const failed = () => createSettingsError(createMessage('settings.knowledge.error.deleteInstructions'));
    const workspaceRoot = getActiveWorkspaceRoot();
    const found = ((await projectInstructions.list?.({ workspaceRoot })) ?? [])
      .find((/** @type {any} */ file) => file.source === payload?.source);
    if (!found || !moveToTrash) return failed();
    try {
      await moveToTrash(found.file);
    } catch (error) {
      console.warn('[knowledge] AGENTS.md could not be deleted:', error?.message ?? error);
      return failed();
    }
    return { ok: true };
  });

  ipcMain.handle(REQ.KNOWLEDGE_UNDO, async (_event, payload) => {
    const id = typeof payload?.id === 'string' ? payload.id.slice(0, 64) : '';
    if (!journal || !id) return createSettingsError(createMessage('settings.knowledge.error.invalid'));
    const result = await journal.undo(id);
    if (!result.ok) return createSettingsError(createMessage(`settings.knowledge.undo.error.${result.reason || 'gone'}`));
    return { ok: true, state: await buildState() };
  });

  ipcMain.handle(REQ.KNOWLEDGE_MOVE_SYSTEM_PROMPT, async (_event, payload) => {
    if (!systemPrompt) return createSettingsError(createMessage('settings.knowledge.error.invalid'));
    try {
      const done = payload?.back === true ? await systemPrompt.undo() : await systemPrompt.move();
      return done.ok ? { ok: true } : createSettingsError(createMessage(payload?.back === true ? 'settings.knowledge.undo.error.changedSince' : 'settings.knowledge.error.invalid'));
    } catch (/** @type {any} */ error) {
      return createSettingsError(createMessage('settings.knowledge.hint.error.write', { reason: error?.message || '' }));
    }
  });

  // Only a key the review gives right now is kept — the renderer cannot fill
  // the preferences with anything else.
  ipcMain.handle(REQ.KNOWLEDGE_DISMISS_HINT, async (_event, payload) => {
    const key = typeof payload?.key === 'string' ? payload.key : '';
    const state = await buildState();
    if (!key || !state.hints.some((hint) => hint.dismissible && hint.key === key)) {
      return createSettingsError(createMessage('settings.knowledge.error.invalid'));
    }
    await uiPrefsStore.updateUIPrefs((/** @type {any} */ prefs) => ({
      ...prefs,
      dismissedKnowledgeHints: [...(Array.isArray(prefs.dismissedKnowledgeHints) ? prefs.dismissedKnowledgeHints : []).filter((/** @type {string} */ known) => known !== key), key],
    }));
    return { ok: true, state: await buildState() };
  });

  // A hint's action names the hint, never a file, a line or a text: main finds
  // the hint in its own review and acts on what that points at.
  ipcMain.handle(REQ.KNOWLEDGE_HINT_ACTION, async (_event, payload) => {
    const ref = typeof payload?.ref === 'string' ? payload.ref : '';
    const action = typeof payload?.action === 'string' ? payload.action : '';
    const choice = payload?.choice && typeof payload.choice === 'object' ? payload.choice : {};
    const workspaceRoot = getActiveWorkspaceRoot();
    const hint = HINT_ACTION_NAMES.has(action) ? (await buildState()).hints.find((item) => item.ref === ref) : null;
    if (!hint || !hint.actions.includes(action)) return createSettingsError(createMessage('settings.knowledge.error.invalid'));
    try {
      const done = await hintActions[/** @type {'remove'|'moveToRules'|'createSkill'|'merge'} */ (action)](hint, choice, workspaceRoot);
      return { ok: true, done: { action, ...(done || {}) }, state: await buildState() };
    } catch (error) {
      if (error instanceof HintActionError) return createSettingsError(createMessage(error.key, error.params));
      return createSettingsError(createMessage('settings.knowledge.hint.error.write', { reason: error?.message || '' }));
    }
  });

  return { buildState };
}

module.exports = { registerKnowledgeHandlers };
