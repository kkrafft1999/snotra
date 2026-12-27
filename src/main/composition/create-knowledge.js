'use strict';

/**
 * The adapters of the knowledge concept (#1275, #1276, #1278, #1319) in one
 * place: what is read into the prompt (AGENTS.md, rules files), what writes
 * knowledge (`remember`), the snapshots around a command, and the journal of
 * the agent's changes behind *Settings › Knowledge*. No cache, no watcher: a
 * changed file applies with the next message.
 */

const { createProjectInstructionsAdapter } = require('../adapters/project-instructions-adapter');
const { createRulesAdapter } = require('../adapters/rules-adapter');
const { createKnowledgeFilesAdapter } = require('../adapters/knowledge-files-adapter');
const { createKnowledgeWriterAdapter } = require('../adapters/knowledge-writer-adapter');
const { createKnowledgeJournal } = require('../services/knowledge-journal');
const { createSystemPromptMove } = require('../services/system-prompt-move');

/**
 * @param {Object} deps
 * @param {typeof import('fs/promises')} deps.fs
 * @param {typeof import('path')} deps.path
 * @param {typeof import('os')} deps.os
 * @param {string} deps.userDataPath
 * @param {import('../../application/ports/memory-port').MemoryPort} deps.memory
 * @param {() => string|undefined} deps.getLocale
 * @param {(workspaceRoot: string|null) => Promise<boolean>} deps.isSelfMemoryAllowed
 * @param {(workspaceRoot: string|null) => Promise<boolean>} [deps.isGlobalMemoryUsed]
 * @param {import('../ports/ui-prefs-store-port').UiPrefsStorePort} deps.uiPrefsStore
 * @param {ReturnType<typeof import('../services/app-notices').createAppNotices>|null} [deps.notices]
 * @param {((absPath: string) => Promise<void>)|null} [deps.trashItem]
 */
function createKnowledge({ fs, path, os, userDataPath, memory, getLocale, isSelfMemoryAllowed, isGlobalMemoryUsed, uiPrefsStore, notices = null, trashItem = null }) {
  const journal = createKnowledgeJournal({
    fs,
    path,
    file: path.join(userDataPath, 'knowledge-journal.json'),
    homeDir: os.homedir(),
  });
  return {
    journal,
    systemPrompt: createSystemPromptMove({ fs, path, homeDir: os.homedir(), uiPrefsStore, notices }),
    projectInstructions: createProjectInstructionsAdapter({ fs, path, os }),
    rules: createRulesAdapter({ fs, path, os }),
    knowledgeFiles: createKnowledgeFilesAdapter({ fs, path, homeDir: os.homedir(), journal }),
    knowledgeWriter: createKnowledgeWriterAdapter({ fs, path, os, memory, getLocale, isSelfMemoryAllowed, isGlobalMemoryUsed, journal, moveToTrash: trashItem }),
  };
}

module.exports = { createKnowledge };
