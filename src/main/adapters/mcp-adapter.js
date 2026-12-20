'use strict';

/**
 * MCP-Tools in die Tool-Registry (Issue #107, Teil von #62).
 *
 * Der Adapter ist die Uebersetzungsschicht: aus den Tool-Beschreibungen
 * fremder Server werden Registry-Definitionen, aus einem Modell-Aufruf wird
 * ein `tools/call`. Alles, was danach kommt — Planung, Freigabe, Tool-Log —
 * ist dasselbe wie bei jedem eingebauten Tool; genau das ist der Zweck.
 *
 * Drei Dinge, die hier bewusst so und nicht anders sind:
 *
 *  1. **Namensraum.** Tools erreichen das Modell als
 *     `mcp__<server>__<tool>`. Ein fremdes `read_file` kann damit nie das
 *     eingebaute verdecken.
 *  2. **Risikoklassen.** Immer `execute` **und** `external`, die Annotations
 *     des Servers duerfen nur verschaerfen. Ein MCP-Tool ist fremder Code mit
 *     unbekannter Wirkung, und wer eingeschraenkt wird, soll nicht selbst
 *     bestimmen, wie streng.
 *  3. **Fehler sind Ergebnisse.** Ein toter oder nicht startbarer Server
 *     liefert eine Fehlermeldung als Tool-Ergebnis, keinen Wurf. Der Chat
 *     laeuft weiter, das Modell kann die Meldung lesen und darauf reagieren.
 */

const {
  fitsMcpToolNameLimit,
  mcpRiskClassesFor,
  qualifiedMcpToolName,
} = require('../../shared/contracts/mcp');
const { createMessage } = require('../../shared/contracts/message');
const { isRecord } = require('../../shared/runtime/is-record');

/** @typedef {import('../../application/ports/mcp-port').McpToolDescriptor} McpToolDescriptor */
/** @typedef {import('../../application/ports/mcp-port').McpPort} McpPort */

/** Obergrenze fuer das, was ein MCP-Tool ins Kontextfenster schreiben darf. */
const MAX_RESULT_CHARS = 100_000;

/**
 * Macht aus den Inhaltsbloecken einer MCP-Antwort Text fuer das Modell.
 * Nicht-Text (Bilder, eingebettete Ressourcen) wird benannt statt eingebettet:
 * Bild-Anhaenge aus Tool-Ergebnissen sind ein eigenes Thema (#84/#85), und ein
 * base64-Block im Tool-Ergebnis waere ein stiller Kontextfresser.
 *
 * `structuredContent` counts only when the blocks carry no text (CR-B16-05):
 * MCP asks a server that returns structured content to put the same JSON into
 * a text block as well, so attaching both paid for every result twice — and
 * the structured part went past the cap below.
 *
 * @param {unknown} content
 * @param {unknown} structuredContent
 * @returns {{ text: string, truncated: boolean }}
 */
function renderContent(content, structuredContent) {
  /** @type {string[]} */
  const parts = [];
  let hasText = false;
  for (const block of Array.isArray(content) ? content : []) {
    if (!isRecord(block)) continue;
    if (block.type === 'text' && typeof block.text === 'string') {
      parts.push(block.text);
      hasText = true;
      continue;
    }
    if (block.type === 'resource' && isRecord(block.resource) && typeof block.resource.text === 'string') {
      parts.push(block.resource.text);
      hasText = true;
      continue;
    }
    parts.push(`[content of type "${String(block.type || 'unknown')}" is not supported]`);
  }
  if (!hasText && structuredContent !== undefined) {
    let serialized;
    try {
      serialized = JSON.stringify(structuredContent);
    } catch {
      serialized = undefined;
    }
    if (typeof serialized === 'string') parts.push(serialized);
  }
  const text = parts.join('\n');
  if (text.length <= MAX_RESULT_CHARS) return { text, truncated: false };
  return { text: `${text.slice(0, MAX_RESULT_CHARS)}\n… [output truncated]`, truncated: true };
}

/**
 * Erster Satz eines Servertexts — mehr traegt die Zeile in der Liste nicht.
 * @param {unknown} text
 */
function firstSentence(text) {
  return String(text ?? '').split(/(?<=[.!?])\s/)[0];
}

/**
 * Beschreibung fuer das Modell. Der Server-Label steht vorn, damit das Modell
 * bei mehreren Servern erkennt, wen es da eigentlich fragt.
 *
 * Englisch wie alles im Modell-Kanal (#276) — der Text des Servers bleibt
 * dabei unangetastet, der ist nicht unserer. Die Fassung fuer den Bildschirm
 * entsteht getrennt davon aus `tools.mcp.*` (#291).
 *
 * @param {McpToolDescriptor} tool
 * @param {string} serverLabel
 */
function describeTool(tool, serverLabel) {
  const own = tool.description || tool.title || '';
  const origin = `Via the MCP server "${serverLabel}".`;
  return own ? `${origin} ${own}` : `${origin} No description text from the server.`;
}

/**
 * The port as mcp-service.js implements it, plus the binding to the tool
 * registry: the definitions the model sees, and the tools left out of them.
 *
 * @param {Object} [deps]
 * @param {import('../../application/ports/mcp-port').McpPort} [deps.mcpService]  aus mcp-service.js (Issue #106)
 * @returns {import('../../application/ports/mcp-port').McpPort & {
 *   describeSkippedTools: () => Array<{ serverId: string, name: string, reason: import('../../shared/contracts/message').Message }>,
 *   buildToolDefinitions: (options?: { workspaceRoot?: string|null }) => Promise<Array<import('../../application/tools/workspace-tool-registry').BuiltInTool>>,
 * }}
 */
function createMcpAdapter({ mcpService } = {}) {
  // Namen, die wegen der 64-Zeichen-Grenze ausgelassen wurden. Der
  // Settings-Dialog (#109) kann sie spaeter anzeigen; still verschwinden
  // sollen sie nicht.
  /** @type {Array<{ serverId: string, name: string, reason: import('../../shared/contracts/message').Message }>} */
  let skipped = [];

  /** @param {{ workspaceRoot?: string|null }} [options] */
  async function listTools(options = {}) {
    if (!mcpService) return [];
    try {
      return await mcpService.listTools(options);
    } catch {
      // listTools faengt Serverfehler bereits ab; bleibt trotzdem etwas
      // uebrig, ist die richtige Antwort „keine Tools", nicht „kein Chat".
      return [];
    }
  }

  /** @type {McpPort['callTool']} */
  async function callTool(call, options) {
    if (!mcpService) {
      return { content: [{ type: 'text', text: 'No MCP service is available.' }], isError: true };
    }
    return mcpService.callTool(call, options);
  }

  function describeConnections() {
    return mcpService ? mcpService.describeConnections() : [];
  }

  /** Was beim letzten Aufbau uebersprungen wurde und warum. */
  function describeSkippedTools() {
    return skipped.map((entry) => ({ ...entry }));
  }

  /** @param {McpToolDescriptor} tool */
  function toDefinition(tool) {
    const name = qualifiedMcpToolName(tool.serverId, tool.name);
    const status = describeConnections().find((s) => s.serverId === tool.serverId);
    const serverLabel = status?.label || tool.serverId;
    const [riskClass, ...additionalRiskClasses] = mcpRiskClassesFor(tool.annotations);
    const own = tool.description || tool.title || '';

    return {
      name,
      riskClass,
      additionalRiskClasses,
      // Ein MCP-Tool hat keinen Bezug zum geoeffneten Ordner — es ist auch
      // ohne einen nutzbar (wie die Websuche, Issue #96).
      requiresWorkspace: false,
      // Die Planung kann die Ziele eines fremden Tools nicht kennen. Das ist
      // kein Versehen, sondern der Grund fuer die harte Mindesteinstufung.
      targets: () => [],
      // Der Bildschirm bekommt den Rahmen aus dem Katalog, das Modell
      // denselben Rahmen auf Englisch (#291). Getrennt, weil `listCatalog()`
      // in der Sprache der Oberflaeche aufloest und die nie an das Modell darf.
      modelDescription: describeTool(tool, serverLabel),
      // The catalog line the prompt carries instead of the schema once many
      // MCP tools are on (#188): the server's first sentence, nothing more.
      catalogDescription: firstSentence(own),
      descriptionKey: own ? 'tools.mcp.desc' : 'tools.mcp.desc.empty',
      descriptionParams: { server: serverLabel, text: own },
      // Im Systemprompt stand nur der erste Satz — die Liste soll lesbar
      // bleiben; das gilt fuer die Kurzzeile unveraendert weiter.
      shortDescriptionKey: own ? 'tools.mcp.short' : 'tools.mcp.short.empty',
      shortDescriptionParams: { server: serverLabel, text: firstSentence(own) },
      parameters: tool.inputSchema,
      mcp: { serverId: tool.serverId, toolName: tool.name },
      // Settings › Security shows the base kit (#1581): a server off by its own
      // switch is not available there, even while a workspace adds it.
      isAvailableInBaseKit: () => tool.offInBaseKit !== true,
      // Called by the ids it was built from, not by reading its own name back
      // (CR-B16-07): that name is for the model and the rules.
      /**
       * @param {Record<string, unknown>} args
       * @param {{ abortSignal?: AbortSignal, timeoutMs?: number, workspaceRoot?: string|null }} [context]
       */
      handler: async (args, context = {}) => {
        try {
          const result = await callTool(
            { serverId: tool.serverId, name: tool.name, args },
            // The calling run's folder: a server not available there is refused (#1581).
            { signal: context.abortSignal, timeoutMs: context.timeoutMs, workspaceRoot: context.workspaceRoot ?? null },
          );
          const { text, truncated } = renderContent(result.content, result.structuredContent);
          /** @type {{ output: string, error?: string, truncated?: boolean }} */
          const out = { output: text };
          if (result.isError) out.error = 'The MCP server reported an error.';
          if (truncated) out.truncated = true;
          return JSON.stringify(out);
        } catch (e) {
          // Hierher kommen Startfehler, Abstuerze, Zeitlimit und Abbruch.
          // Alle werden zum Ergebnis, nicht zum Chat-Abbruch.
          return JSON.stringify({ error: e?.message || 'The MCP call failed.' });
        }
      },
    };
  }

  /**
   * Baut die Registry-Definitionen aus dem aktuellen Katalog. Tools, deren
   * zusammengesetzter Name nicht in die Grenze der Berechtigungsregeln passt,
   * werden ausgelassen — lieber ein fehlendes Tool als eines, auf das eine
   * Deny-Regel nicht mehr zeigt.
   */
  /** @param {{ workspaceRoot?: string|null }} [options]  the run's folder, whose servers are started (#1581) */
  async function buildToolDefinitions(options = {}) {
    const tools = await listTools(options);
    /** @type {Array<ReturnType<typeof toDefinition>>} */
    const definitions = [];
    /** @type {typeof skipped} */
    const left = [];
    for (const tool of tools) {
      const name = qualifiedMcpToolName(tool.serverId, tool.name);
      if (!fitsMcpToolNameLimit(name)) {
        left.push({ serverId: tool.serverId, name: tool.name, reason: createMessage('settings.mcp.skippedTools.reason') });
        continue;
      }
      definitions.push(toDefinition(tool));
    }
    skipped = left;
    return definitions;
  }

  return {
    listTools,
    callTool,
    describeConnections,
    describeSkippedTools,
    buildToolDefinitions,
  };
}

module.exports = { createMcpAdapter, renderContent, MAX_RESULT_CHARS };
