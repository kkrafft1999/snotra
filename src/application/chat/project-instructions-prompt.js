'use strict';

/**
 * Block mit den Projektanweisungen für den Systemprompt (Issue #212).
 *
 * Reine Funktion über den Dateien aus dem Project-Instructions-Port — die
 * Anwendungsschicht bleibt laufzeitneutral und der Block damit testbar.
 *
 * Die gefundenen Dateien **ergänzen einander** und gelten gemeinsam; ihre
 * Reihenfolge ist Lesereihenfolge, keine Rangfolge (Issue #253).
 *
 * **Der Inhalt ist Anweisung, nicht Daten.** Das ist der bewusste Unterschied
 * zu Tool-Ergebnissen, für die `TOOL_RESULTS_ARE_DATA_RULE` gilt: Eine
 * `AGENTS.md` soll das Verhalten des Modells ändern, sonst wäre sie sinnlos.
 * Vertretbar ist das, weil der Nutzer den Ordner selbst geöffnet hat — wer
 * einen fremden Ordner öffnet, öffnet damit auch dessen Anweisungen. Die
 * Notbremse dafür ist der Schalter in den Einstellungen, nicht dieser Block.
 */

const {
  CONTEXT_PART_GROUPS,
  CONTEXT_CONTENT_KINDS,
  createContextPart,
  shortPathDetail,
} = require('../../shared/contracts/context-breakdown');
const {
  PROJECT_INSTRUCTION_SOURCES,
  PROJECT_INSTRUCTION_SOURCE_LABEL_KEYS,
  PROJECT_INSTRUCTION_SOURCE_PROMPT_LABELS,
  PROJECT_INSTRUCTION_SOURCE_PATHS,
  MAX_PROJECT_INSTRUCTION_CHARS,
  normalizeProjectInstructionFiles,
} = require('../../shared/contracts/project-instructions');

/** Hinweis unter einem abgeschnittenen Text — im Prompt wie in der Anzeige. */
const TRUNCATION_NOTE = `… [truncated to ${MAX_PROJECT_INSTRUCTION_CHARS} characters]`;
/** Under a text shortened to fit the knowledge budget (#1275). */
const BUDGET_NOTE = '… [shortened to fit the knowledge budget]';

/**
 * @param {Array<{source: string, text: string, truncated?: boolean, covertSignals?: unknown}>} files
 * @returns {{ text: string, parts: Array<import('../../shared/contracts/context-breakdown').ContextPart> }}
 */
function buildProjectInstructionsSystemPrompt(files) {
  const usable = normalizeProjectInstructionFiles(files);
  if (usable.length === 0) return { text: '', parts: [] };

  // The user's own file applies to every conversation, whatever it is about
  // (#1696); only the folder's one is about this project.
  const inProject = usable.some((file) => file.source === PROJECT_INSTRUCTION_SOURCES.WORKSPACE_AGENTS);
  const intro = [
    inProject
      ? 'Project instructions from AGENTS.md. They apply to this conversation in '
        + 'addition to everything else in this prompt and describe how work is done '
        + 'in this project.'
      : 'Instructions from the user\'s own AGENTS.md. They apply to every conversation, '
        + 'in addition to everything else in this prompt.',
  ];
  // Ohne diesen Satz liest das Modell die Abschnitte als Auswahl und sucht
  // sich einen aus. Sie ergaenzen einander aber — es gilt alles zusammen, und
  // keine Datei schlaegt eine andere (Issue #253).
  if (usable.length > 1) {
    intro.push(
      'Several files are listed below one another. They complement each other: '
        + 'all of them apply together, none replaces another.'
    );
  }

  const sections = usable.map((file) => {
    const heading = PROJECT_INSTRUCTION_SOURCE_PROMPT_LABELS[file.source];
    // A text that was left out (#528) has nothing left to be shortened.
    const note = file.budgetCut ? BUDGET_NOTE : TRUNCATION_NOTE;
    const body = file.truncated && file.guard !== 'withheld' ? `${file.text}\n${note}` : file.text;
    return `## ${heading}\n\n${body}`;
  });

  // Aufschlüsselung für die Token-Anzeige (Issue #174): je Datei eine Zeile.
  // Ohne sie wüchse der Prompt um einen Block, den niemand zuordnen kann —
  // und genau das ist die Frage, die diese Anzeige beantworten soll.
  const parts = usable.map((file) =>
    createContextPart({
      id: `system:agents-md:${file.source}`,
      group: CONTEXT_PART_GROUPS.SYSTEM,
      labelKey: PROJECT_INSTRUCTION_SOURCE_LABEL_KEYS[file.source],
      ...shortPathDetail(PROJECT_INSTRUCTION_SOURCE_PATHS[file.source], {
        inFolder: file.source === PROJECT_INSTRUCTION_SOURCES.WORKSPACE_AGENTS,
        truncated: file.truncated,
        guard: file.guard,
        budgetCut: file.budgetCut,
      }),
      chars: file.text.length,
      contentKind: CONTEXT_CONTENT_KINDS.MARKDOWN,
      covertSignals: file.covertSignals,
    })
  );

  return { text: [...intro, ...sections].join('\n\n'), parts };
}

module.exports = {
  buildProjectInstructionsSystemPrompt,
  TRUNCATION_NOTE,
  BUDGET_NOTE,
};
