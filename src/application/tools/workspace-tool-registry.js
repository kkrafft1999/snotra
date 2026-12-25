const { checkShellCommand } = require('../../shared/runtime/shell-command-guard');
const { resolveNetworkDomains, resolveRunDomains } = require('../../shared/runtime/sandbox-domains');
const { SANDBOX_REASONS } = require('../../shared/contracts/sandbox-reasons');
const { normalizeRunEnvironment } = require('../../shared/contracts/workspace-environment');
const { LIST_DIRECTORY_MAX_ENTRIES } = require('../../shared/contracts/list-directory');
const { formatSkillPath } = require('../../shared/runtime/skill-path');
const { LOAD_SKILL_TOOL, MAX_SKILL_BODY_CHARS } = require('../../shared/contracts/skills');
const { LOAD_RULE_TOOL, RULE_LEVELS, RULE_LEVEL_PROMPT_LABELS, RULE_LIMITS } = require('../../shared/contracts/rules');
const { KNOWLEDGE_KINDS, KNOWLEDGE_READERS, KNOWLEDGE_OPERATIONS } = require('../../shared/contracts/knowledge-write');
const { knowledgeHints, KNOWLEDGE_HINT_SENTENCES } = require('../../shared/contracts/knowledge-hints');
const {
  LOAD_MCP_TOOLS_TOOL,
  LAZY_MCP_TOOLS_THRESHOLD,
  mcpToolNotLoadedError,
} = require('../../shared/contracts/mcp');
const {
  GET_CONFIGURATION_TOOL,
  PROPOSE_CONFIG_CHANGE_TOOL,
  CONFIG_PROPOSAL_KINDS,
  MAX_PROPOSAL_REASON_CHARS,
  TOOL_OFFER_REASONS,
  TOOL_SETUPS,
  CONFIG_TOOL_GROUPS,
  isConfigToolGroup,
} = require('../../shared/contracts/chat-configuration');
const { TOOL_CATEGORIES, isToolCategory } = require('../../shared/contracts/tool-categories');
const { DELEGATE_TASK_TOOL, DELEGATED_TASK_LIMITS } = require('../../shared/contracts/delegated-task');
const {
  TOOL_APPROVAL_VERBS,
  TOOL_APPROVAL_WARNINGS,
  TOOL_EXTERNAL_SERVICES,
  TOOL_EXECUTION_KINDS,
} = require('../../shared/contracts/tool-presentation');
const { TOOL_LINE_TARGETS } = require('../../shared/presentation/tool-display');
const {
  TOOL_PREVIEW_KINDS,
  TOOL_CONTENT_SCANS,
  TOOL_FILE_EVENTS,
  assertCompleteDescriptor,
} = require('./tool-descriptor');
const { MEMORY_ORIGINS, MAX_MEMORY_ENTRY_CHARS } = require('../../shared/contracts/memory');
const {
  DEFAULT_SEARCH_RESULTS: DEFAULT_MANUAL_SEARCH_RESULTS,
  MAX_SEARCH_RESULTS: MAX_MANUAL_SEARCH_RESULTS,
} = require('../../shared/manual/manual-search');

/**
 * The model's look into the bundled manual (#947); on the desktop
 * `src/main/services/manual-lookup.js`. Each answer goes to the model as JSON.
 *
 * @typedef {Object} ManualLookup
 * @property {() => boolean} isAvailable
 * @property {(request: { query?: unknown, locale?: unknown, limit?: unknown }) => unknown} search
 * @property {(request: { slug?: unknown, anchor?: unknown, locale?: unknown }) => unknown} read
 */

/**
 * The model's look into the release history (#1191); on the desktop
 * `src/main/services/release-notes-service.js`. Each answer goes to the model
 * as JSON.
 *
 * @typedef {Object} ReleaseNotesLookup
 * @property {(request: { from?: unknown, to?: unknown, locale?: unknown }) => Promise<unknown>} read
 */
const { LOCALES, createTranslator, normalizeLocale } = require('../../shared/i18n');
const { fillUiQuotes } = require('../../shared/i18n/ui-quotes');
const { createGenerateImageTool } = require('./generate-image-tool');
const { createViewImageTool } = require('./view-image-tool');
const { createSearchChatsTool } = require('./search-chats-tool');
const { createReadChatsTool } = require('./read-chats-tool');
const {
  TOOL_RISK_CLASSES,
  PERMISSION_DENIAL_REASONS,
  isToolRiskClass,
  createPermissionDeniedToolResult,
} = require('../../shared/contracts/tool-permissions');

/**
 * @param {string[] | null | undefined} allowedNames
 */
function toAllowedNameSet(allowedNames) {
  if (allowedNames == null) return null;
  return new Set(allowedNames);
}

/**
 * @param {string[] | null | undefined} disabledNames
 */
function toDisabledNameSet(disabledNames) {
  if (!Array.isArray(disabledNames) || disabledNames.length === 0) return null;
  return new Set(disabledNames);
}

/**
 * A tool the registry holds: what a handler is called with is typed, the
 * descriptor fields beside it are checked at run time by `tool-descriptor.js`.
 *
 * @typedef {{
 *   name: string,
 *   handler: (args: any, context: import('../ports/tool-port').ToolHandlerContext) => unknown,
 *   targets?: (args: import('../ports/tool-port').ToolArguments) =>
 *     Array<{ path: unknown, kind: string, access: string, overwrite?: boolean }> | { error: string },
 *   [field: string]: any,
 * }} BuiltInTool
 *
 * Which tools the model is offered, and with what (#773). `revealedNames`
 * are the MCP tools whose schema the run has loaded with `load_tools` (#188).
 * @typedef {{ allowedNames?: string[] | null, disabledNames?: string[] | null, workspaceOpen?: boolean,
 *   skillNames?: string[] | null, ruleNames?: Array<{ name: string, level: string }> | null,
 *   revealedNames?: string[] | null, imagesAccepted?: boolean | null,
 *   delegateModels?: string[] | null, webSearchProvider?: string | null }} OfferOptions
 *
 * `webSearchProvider`: the search provider the workspace chose for itself
 * (#1691); without one web_search goes by the choice for every workspace.
 *
 * `delegateModels`: the models `delegate_task` may name for one task (#1477),
 * only where the user allowed the chat's model to pick one.
 */

/** Longest catalog line text for a deferred MCP tool, in characters (#188). */
const MAX_CATALOG_LINE_CHARS = 160;

/**
 * The text of an MCP tool's catalog line: one line, however the server wrote it.
 *
 * @param {{ catalogDescription?: unknown }} definition
 */
function catalogLineText(definition) {
  const text = typeof definition.catalogDescription === 'string'
    ? definition.catalogDescription.replace(/\s+/g, ' ').trim()
    : '';
  if (!text) return 'No description from the server.';
  return text.length > MAX_CATALOG_LINE_CHARS ? `${text.slice(0, MAX_CATALOG_LINE_CHARS - 1)}…` : text;
}

/**
 * @param {BuiltInTool[]} [initialDefinitions]
 */
function createToolRegistry(initialDefinitions = []) {
  const definitions = new Map();
  // Zur Laufzeit wechselnde Tools — heute die der MCP-Server (Issue #107).
  // Getrennt von den eingebauten, weil sie bei jeder Katalog-Aktualisierung
  // komplett ersetzt werden: ein abgeschalteter Server soll seine Tools
  // vollstaendig verlieren, nicht nur bis zum naechsten Neustart behalten.
  let dynamic = new Map();

  /**
   * Prueft und ergaenzt eine Tool-Definition.
   *
   * Zwei Leser, drei Texte — wer einen aendert, sollte wissen, wen er trifft
   * (Issue #181, seit #291 zweisprachig):
   *  - **Volltext** fuer Einstellungen › Tools, aufklappbar. Die eingebauten
   *    Tools tragen ihn als Katalogschluessel (`descriptionKey`, aufgeloest in
   *    `listCatalog()`); ein MCP-Tool hat statt dessen einen fertigen
   *    `description`-String, weil sein Text vom Server kommt.
   *  - **Kurzzeile** fuer die zugeklappte Zeile in den Einstellungen:
   *    `shortDescriptionKey` bzw. `promptDescription`. Der alte Name stammt aus
   *    einer Zeit, in der sie auch im System-Prompt stand; heute liest sie nur
   *    `listCatalog()`.
   *  - `modelDescription`: Schema-Text ausschliesslich fuer das Modell,
   *    englisch (#276). Gesetzt schlaegt er `description` in `getTools()` —
   *    und ohne festen `description`-String ist er Pflicht, sonst ginge an das
   *    Modell gar nichts mehr.
   *
   * @param {BuiltInTool} definition
   */
  function normalizeDefinition(definition) {
    const {
      name, description, descriptionKey, modelDescription,
      parameters, handler, riskClass, additionalRiskClasses,
    } = definition || {};
    const hasText = typeof description === 'string';
    const hasKey = typeof descriptionKey === 'string' && descriptionKey !== '';
    if (!name || (!hasText && !hasKey) || !parameters || typeof handler !== 'function') {
      throw new TypeError('Tool benötigt name, description bzw. descriptionKey, parameters und handler.');
    }
    // Ohne festen Text traegt allein `modelDescription` den Modell-Kanal: der
    // Katalogschluessel loest in die Sprache der Oberflaeche auf und darf dort
    // nie landen (#276/#291).
    if (!hasText && !(typeof modelDescription === 'string' && modelDescription.trim())) {
      throw new TypeError(`Tool ${name}: ohne description braucht es eine modelDescription.`);
    }
    // Ein Feld vom falschen Typ faellt sonst erst beim Anbieter auf — und dort
    // als unverstaendlicher Schema-Fehler statt als Tippfehler hier.
    if (modelDescription != null && typeof modelDescription !== 'string') {
      throw new TypeError(`Tool ${name}: modelDescription muss ein String sein.`);
    }
    // Jedes Tool trägt eine validierte Mindestklasse (Konzept §2). Es gibt
    // keinen impliziten read-Default: ohne Klasse keine Registrierung.
    if (!isToolRiskClass(riskClass)) {
      throw new TypeError(`Tool ${name} benötigt eine gültige riskClass.`);
    }
    // Weitere Mindestklassen fuer Tools, deren Wirkung sich nicht in einer
    // einzigen erschoepft (Issue #107: MCP ist zugleich `execute` und
    // `external`). Nur ergaenzend — die Grundklasse bleibt.
    const extra = Array.isArray(additionalRiskClasses) ? additionalRiskClasses : [];
    for (const cls of extra) {
      if (!isToolRiskClass(cls)) {
        throw new TypeError(`Tool ${name} hat eine ungültige zusätzliche riskClass: ${cls}.`);
      }
    }
    return {
      ...definition,
      riskClass,
      additionalRiskClasses: extra,
      // The descriptor's defaults (#1008). A built-in tool sets both and is
      // held to it in `createWorkspaceToolRegistry`; an MCP tool is "other",
      // and its group is its server.
      category: isToolCategory(definition.category) ? definition.category : TOOL_CATEGORIES.OTHER,
      configGroup: isConfigToolGroup(definition.configGroup) ? definition.configGroup : CONFIG_TOOL_GROUPS.OTHER,
      // Standard true: die Datei-Tools haben ohne Ordner keinen Bezugspunkt.
      // Tools ohne Ordnerbezug (Websuche) setzen false und werden dem Modell
      // auch ohne geoeffneten Projektordner angeboten (Issue #96).
      requiresWorkspace: definition.requiresWorkspace !== false,
      // Standard false: nur `load_skill` haengt daran, dass ueberhaupt ein
      // Skill eingeschaltet ist (Issue #173).
      requiresSkills: definition.requiresSkills === true,
      // Standard false: `load_rule` has nothing to load without a rules file (#1275).
      requiresRules: definition.requiresRules === true,
      // Standard false: `view_image` hands the model an image, so it is only
      // offered while the chat's model takes images (#1478).
      requiresImageInput: definition.requiresImageInput === true,
      // Standard false: a read tool that also takes `skill:<name>/…` paths
      // (#429). Without an open folder it is still offered while a skill is
      // switched on — it then reaches the skill folders and nothing else. No
      // write tool has it: skill folders are read-only (#548).
      skillPaths: definition.skillPaths === true,
      // Standard false: Grundausstattung, die der Nutzer nicht abwaehlen kann
      // und in Einstellungen › Tools deshalb auch nicht sieht (Issue #195).
      essential: definition.essential === true,
      // Standard false: ein Schreib-Tool ohne Ziel wird abgelehnt, weil es an
      // der Pfadpruefung vorbei schriebe. `true` sagt, dass dieses Tool
      // ueberhaupt keinen Pfad aus Argumenten bildet — heute nur `remember`,
      // dessen Ziele allein im Memory-Port entstehen (Issue #166).
      pathlessWrite: definition.pathlessWrite === true,
      // Was dieses Tool beim Durchlaufen ueberspringt (Issue #182): `hidden` =
      // Eintraege mit Punkt-Praefix, `ignored` = Muster aus der .gitignore des
      // Projektroots. Steht einmal im Konventionsblock statt in jeder
      // Beschreibung — und wird von dort aus den sichtbaren Tools gebaut,
      // damit der Satz nicht behauptet, was ein abgewaehltes Tool tut.
      skips: Array.isArray(definition.skips) ? definition.skips : [],
      targets: typeof definition.targets === 'function' ? definition.targets : () => [],
      isAvailable:
        typeof definition.isAvailable === 'function' ? definition.isAvailable : () => true,
      // What the settings show as available (#1581): the base kit, without a
      // workspace's *Only here*. Without one of its own, the same as above.
      isAvailableInBaseKit:
        typeof definition.isAvailableInBaseKit === 'function' ? definition.isAvailableInBaseKit : null,
      // What an unavailable tool lacks (#773): a key, a switch, a server. A
      // function, because the answer can change at run time (switch on, but
      // no interpreter found). An MCP tool's server is its setup.
      setup: normalizeSetup(definition),
    };
  }

  /**
   * @param {BuiltInTool} definition
   */
  function normalizeSetup(definition) {
    if (typeof definition.setup === 'function') return definition.setup;
    if (typeof definition.setup === 'string' && definition.setup) return () => definition.setup;
    return () => (definition.mcp ? TOOL_SETUPS.MCP : null);
  }

  /**
   * @param {BuiltInTool} definition
   */
  function register(definition) {
    const normalized = normalizeDefinition(definition);
    if (definitions.has(normalized.name)) {
      throw new Error(`Tool bereits registriert: ${normalized.name}`);
    }
    definitions.set(normalized.name, normalized);
  }

  /**
   * Ersetzt die dynamischen Tools vollstaendig. Ein Name, den es schon fest
   * gibt, wird uebergangen — der Namensraum (`mcp__…`) schliesst das zwar aus,
   * aber ein eingebautes Tool darf nie von aussen ueberschrieben werden.
   *
   * @param {BuiltInTool[]} list
   */
  function setDynamicDefinitions(list) {
    const next = new Map();
    for (const definition of Array.isArray(list) ? list : []) {
      const normalized = normalizeDefinition(definition);
      if (definitions.has(normalized.name) || next.has(normalized.name)) continue;
      next.set(normalized.name, normalized);
    }
    dynamic = next;
  }

  /** Eingebaute und dynamische Tools in einer Liste, eingebaute zuerst. */
  function allDefinitions() {
    return [...definitions.values(), ...dynamic.values()];
  }

  // Sichtbarkeit hängt nur an den Tool-Häkchen (disabledNames) bzw. einer
  // expliziten Allowlist. Ob ein Aufruf laufen darf, entscheidet pro Aufruf
  // die Policy in der Engine (Issue #66) — nicht mehr ein globaler Schreibschalter.
  //
  // Grundsatz seit Issue #180: Was der Nutzer in den Einstellungen nicht
  // sieht, bekommt auch das Modell nicht — sonst kostet ein Schema in jeder
  // Runde Tokens, und niemand kann es abwaehlen, weil es in der Tool-Liste
  // gar nicht auftaucht. Das Gegenstueck dazu (`internal`: vor beiden
  // versteckt, nur fuer Tests ausfuehrbar) ist mit #203 entfallen, nachdem
  // sein einziger Traeger `debug_wait` weg war (#197).
  //
  // Die Grundausstattung (`essential`, Issue #195) ist die ausdrueckliche
  // Ausnahme vom Grundsatz: sie steht nicht in der Tool-Liste, geht aber
  // immer an das Modell.
  // Diese Tools sind keine Wahl des Nutzers, sondern der Zugang zu etwas, das
  // er an anderer Stelle schon eingeschaltet hat — `load_skill` ist der
  // einzige Weg zur Anleitung eines eingeschalteten Skills, `list_directory`
  // der einzige Weg in einen geoeffneten Ordner. Abgewaehlt kosteten sie kein
  // Schema mehr, dafuer aber ein Vielfaches an anderer Stelle: ohne
  // `load_skill` liegt jede Skill-Anleitung wieder voll im Prompt
  // (chat-engine.js), ohne `list_directory` raet das Modell Pfade und liest
  // sich durch Fehlschlaege. Ein altes Haekchen aus den Einstellungen bleibt
  // gespeichert, wirkt hier aber nicht mehr — wird ein Tool spaeter wieder
  // abwaehlbar, gilt es unveraendert weiter.
  //
  // That holds in every place that asks — what the model is offered, what the
  // policy decides, what `execute` lets through — so they all ask here (#552).
  /**
   * @param {string} name
   * @param {string[] | null | undefined} disabledNames
   */
  function isSwitchedOff(name, disabledNames) {
    const disabled = toDisabledNameSet(disabledNames);
    if (!disabled || !disabled.has(name)) return false;
    return getDefinition(name)?.essential !== true;
  }

  /**
   * @param {{ [field: string]: any }} definition
   * @param {Pick<OfferOptions, 'webSearchProvider'>} [where]
   */
  function isConfigured(definition, where = {}) {
    try {
      return definition.isAvailable(where) === true;
    } catch {
      return false;
    }
  }

  /**
   * Why a tool is not offered to the model, or `null` when it is. The one
   * place that decides it: what the model gets (`getTools`) and what the
   * composer indicator and `get_configuration` report (#773) must not drift
   * apart, or the indicator would call a tool on that the model never sees.
   *
   * @param {{ name: string, [field: string]: any }} definition
   * @param {OfferOptions} [options]
   */
  function whyNotOffered(definition, {
    allowedNames,
    disabledNames,
    workspaceOpen = true,
    skillNames = null,
    ruleNames = null,
    imagesAccepted = null,
    webSearchProvider = null,
  } = {}) {
    // Kein `skillNames` heisst „nicht gesagt" und nicht „keine" — sonst waeren
    // alle Aufrufer ohne Skill-Kontext (Tests, Katalog) ploetzlich skilllos.
    const skillsAvailable = skillNames === null || (Array.isArray(skillNames) && skillNames.length > 0);
    // Said, and not empty: only then are there skill folders without a workspace.
    const skillsSwitchedOn = Array.isArray(skillNames) && skillNames.length > 0;
    const allowed = toAllowedNameSet(allowedNames);
    // Die Haekchen des Nutzers gelten nicht fuer die Grundausstattung; eine
    // programmatische Allowlist (Tests, kuenftige Modi) schon — sie ist
    // keine Einstellung, sondern eine Zusicherung des Aufrufers.
    if (allowed && !allowed.has(definition.name)) return TOOL_OFFER_REASONS.NOT_ALLOWED;
    if (isSwitchedOff(definition.name, disabledNames)) return TOOL_OFFER_REASONS.SWITCHED_OFF;
    // Tools, die eine Konfiguration brauchen (Issue #63: Schluessel fuer
    // die Websuche), werden dem Modell ohne sie gar nicht erst gezeigt —
    // besser als ein Aufruf, der zur Laufzeit scheitert.
    if (!isConfigured(definition, { webSearchProvider })) return TOOL_OFFER_REASONS.NOT_CONFIGURED;
    // Ohne Ordner bleiben nur die Tools ohne Ordnerbezug uebrig (Issue #96),
    // and the read tools while there are skill folders to reach (#429).
    if (workspaceOpen === false
      && definition.requiresWorkspace !== false
      && !(definition.skillPaths === true && skillsSwitchedOn)) {
      return TOOL_OFFER_REASONS.NO_FOLDER;
    }
    // Ohne eingeschalteten Skill hat `load_skill` nichts zu laden und
    // kostet nur ein Schema in jeder Anfrage (Issue #173).
    if (!skillsAvailable && definition.requiresSkills === true) return TOOL_OFFER_REASONS.NO_SKILL;
    // The same for `load_rule` (#1275): no `ruleNames` means "not said".
    if (Array.isArray(ruleNames) && ruleNames.length === 0 && definition.requiresRules === true) {
      return TOOL_OFFER_REASONS.NO_RULE;
    }
    // A text-only model has no use for an image (#1478). No `imagesAccepted`
    // means "not said", as with `skillNames`: the catalog and the tests.
    if (imagesAccepted === false && definition.requiresImageInput === true) {
      return TOOL_OFFER_REASONS.NO_IMAGE_INPUT;
    }
    return null;
  }

  /**
   * What goes out with a request, in two parts (#188). `withSchema` is what
   * the tools field carries. `catalog` is set only when more MCP tools are on
   * than `LAZY_MCP_TOOLS_THRESHOLD`: then every one of them is a line in the
   * prompt instead, and only those the run has loaded (`revealedNames`) are
   * in `withSchema` as well; `deferred` are the others. At or below the
   * threshold nothing changes — `load_tools` stays out, every schema goes out.
   *
   * Without `load_tools` (an allowlist that leaves it out) there would be no
   * way to a schema, so then every schema goes out, as with `load_skill`
   * and the skill bodies (#173).
   *
   * @param {OfferOptions} [options]
   */
  function resolveOffer(options = {}) {
    const offered = allDefinitions().filter((definition) => whyNotOffered(definition, options) === null);
    const mcp = offered.filter((definition) => definition.mcp);
    const lazy = mcp.length > LAZY_MCP_TOOLS_THRESHOLD
      && offered.some((definition) => definition.name === LOAD_MCP_TOOLS_TOOL);
    if (!lazy) {
      return {
        withSchema: offered.filter((definition) => definition.name !== LOAD_MCP_TOOLS_TOOL),
        catalog: [],
        deferred: [],
      };
    }
    const revealed = new Set(Array.isArray(options.revealedNames) ? options.revealedNames : []);
    return {
      withSchema: offered.filter((definition) => !definition.mcp || revealed.has(definition.name)),
      catalog: mcp,
      deferred: mcp.filter((definition) => !revealed.has(definition.name)),
    };
  }

  /**
   * @param {OfferOptions} [options]
   */
  function getAvailableDefinitions(options = {}) {
    return resolveOffer(options).withSchema;
  }

  /**
   * The MCP tools the prompt lists but whose schema the run has not loaded
   * (#188). Calling one is refused — not as a security boundary, since
   * `load_tools` reveals any of them on request, but because the model would
   * be guessing its arguments.
   *
   * @param {OfferOptions} [options]
   */
  function listDeferredTools(options = {}) {
    return resolveOffer(options).deferred.map((definition) => definition.name);
  }

  /**
   * Every tool the user can switch, with whether the model is offered it and
   * why not (#773). The essential tools are left out, as in the settings:
   * they are not a choice (#195).
   *
   * @param {OfferOptions} [options]
   */
  function describeOffers(options = {}) {
    return allDefinitions()
      .filter((definition) => definition.essential !== true)
      .map((definition) => {
        const reason = whyNotOffered(definition, options);
        let setup = null;
        if (reason === TOOL_OFFER_REASONS.NOT_CONFIGURED) {
          try {
            setup = definition.setup() || null;
          } catch {
            setup = null;
          }
        }
        return {
          name: definition.name,
          mcpServer: definition.mcp
            ? String(definition.shortDescriptionParams?.server || definition.mcp.serverId || '')
            : null,
          group: definition.mcp ? CONFIG_TOOL_GROUPS.MCP : definition.configGroup,
          reason,
          setup,
          // Reaches the chats of other folders (#1569): on the workspace page
          // it stands with the earlier chats, not with the file tools (#1579, #1681).
          ...(definition.approval?.warning === TOOL_APPROVAL_WARNINGS.OTHER_FOLDERS ? { otherWorkspaces: /** @type {true} */ (true) } : {}),
          // Which execution tool it is (#1581): the workspace page's Python row reads it.
          ...(definition.execution ? { execution: definition.execution } : {}),
        };
      });
  }

  /**
   * Katalog für die Einstellungen (Issue #98). Liefert neben dem Volltext den
   * Kurztext als `shortDescription`: die Liste zeigt den Kurztext, den
   * Volltext klappt der Nutzer bei Bedarf auf.
   *
   * Seit #291 ist das der einzige Ort, an dem die beiden Texte entstehen — die
   * eingebauten Tools tragen Katalogschluessel, die hier in die uebergebene
   * Sprache aufgeloest werden. Ohne `locale` gilt die Voreinstellung des
   * Katalogs; der Renderer holt die Liste bei jedem Sprachwechsel neu.
   *
   * Die Grundausstattung (`essential: true`) fehlt hier: Sie geht immer an das
   * Modell, also gibt es nichts zu entscheiden, und eine Zeile ohne Wahl waere
   * nur ein taubes Haekchen (#195). Sonst gilt Katalog = Schemas (#180).
   */
  /** @param {{ locale?: string }} [options] */
  function listCatalog({ locale } = {}) {
    const t = createTranslator(locale);
    return allDefinitions()
      .filter((definition) => definition.essential !== true)
      .map((definition) => {
        const description = definition.descriptionKey
          ? t(definition.descriptionKey, definition.descriptionParams)
          : definition.description;
        const shortDescription = definition.shortDescriptionKey
          ? t(definition.shortDescriptionKey, definition.shortDescriptionParams)
          : definition.promptDescription || description;
        return {
          name: definition.name,
          description,
          shortDescription,
          riskClass: definition.riskClass,
          // The process it starts (#1008): the settings find the tool behind
          // their execution switch by it, without naming the tool.
          ...(definition.execution ? { execution: definition.execution } : {}),
        };
      });
  }

  /**
   * @param {{ serviceName?: (where: Pick<OfferOptions, 'webSearchProvider'>) => string }} definition
   * @param {Pick<OfferOptions, 'webSearchProvider'>} where
   */
  function serviceNameOf(definition, where) {
    if (typeof definition.serviceName !== 'function') return null;
    try {
      const name = definition.serviceName(where);
      return typeof name === 'string' && name.trim() ? name.trim() : null;
    } catch {
      // A name it cannot tell is left out; the page says the generic sentence.
      return null;
    }
  }

  /**
   * What the Security page needs per tool (#448): every class a call can
   * carry, whether it is offered at all (a key, a switch) and, for an MCP
   * tool, its server. Texts in the interface language, like `listCatalog`.
   */
  /** @param {{ locale?: string, webSearchProvider?: string | null }} [options]  the provider: of the workspace asked about */
  function listRiskCatalog({ locale, webSearchProvider = null } = {}) {
    const byName = new Map(allDefinitions().map((definition) => [definition.name, definition]));
    return listCatalog({ locale }).map((entry) => {
      const definition = byName.get(entry.name);
      let available = false;
      try {
        // The base kit (#1581): Settings › Security is about every workspace.
        available = (definition.isAvailableInBaseKit || definition.isAvailable)() === true;
      } catch {
        available = false;
      }
      return {
        name: entry.name,
        shortDescription: entry.shortDescription,
        riskClasses: [definition.riskClass, ...definition.additionalRiskClasses],
        available,
        mayOverwrite: definition.mayOverwrite === true,
        // What it reaches outside, for "where it goes" on the page (#1008).
        externalService: definition.externalService || null,
        // The product name behind that service, where the user chose one (#1470).
        serviceName: serviceNameOf(definition, { webSearchProvider }),
        // The process it starts: the page finds the tool behind its
        // execution switch by it (#1219).
        execution: entry.execution || null,
        mcpServer: definition.mcp
          ? String(definition.shortDescriptionParams?.server || definition.mcp.serverId || '')
          : null,
        // The label names the server; the id matches its connection (#462).
        mcpServerId: definition.mcp ? String(definition.mcp.serverId || '') || null : null,
      };
    });
  }

  /**
   * Schemas fuer den Anbieter.
   *
   * Die Beschreibung hat zwei Leser mit gegensaetzlichen Interessen (Issue
   * #181): Das Modell bekommt sie in jeder Runde und zahlt sie in Tokens, der
   * Nutzer klappt sie in Einstellungen › Tools auf und will es genau wissen.
   * `modelDescription` trennt beide — gesetzt geht sie an das Modell, sonst
   * bleibt es bei `description`. Getrimmt geprueft, damit ein versehentlich
   * leer gelassenes Feld nicht stillschweigend eine leere Beschreibung
   * hinausschickt.
   *
   * @param {OfferOptions} [options]
   */
  function getTools(options = {}) {
    return getAvailableDefinitions(options).map((definition) => toLlmTool(definition, options));
  }

  /**
   * The schema of one tool as it goes to the model.
   *
   * @param {{ name: string, [field: string]: any }} definition
   * @param {OfferOptions} [options]
   */
  function toLlmTool(definition, options = {}) {
    return {
      type: 'function',
      function: {
        name: definition.name,
        // `description` ist hier der feste String eines MCP-Tools; die
        // eingebauten haben statt dessen einen Katalogschluessel, der niemals
        // an das Modell geht — deshalb verlangt `normalizeDefinition` dort
        // eine `modelDescription` (#291).
        description: definition.modelDescription?.trim() || definition.description,
        // Ein Tool darf sein Schema je Anfrage schaerfen (Issue #173:
        // `load_skill` traegt die eingeschalteten Skills als enum).
        parameters:
          typeof definition.parametersFor === 'function'
            ? definition.parametersFor(options)
            : definition.parameters,
      },
    };
  }

  /**
   * The schema every tool in the settings would send, switched on or not
   * (#1219): what it costs is what switching it on adds to each request.
   * The essential tools are left out, as in `listCatalog`.
   */
  function listToolSchemas() {
    return allDefinitions()
      .filter((definition) => definition.essential !== true)
      .map((definition) => ({
        name: definition.name,
        mcpServerId: definition.mcp ? String(definition.mcp.serverId || '') || null : null,
        schema: toLlmTool(definition),
      }));
  }

  /** Namen einer Liste als Aufzaehlung: „a, b und c". */
  // Verbindet mit „and": die Namen stehen im Konventionsblock, und der geht an
  // das Modell, nicht auf den Bildschirm (Issue #276).
  /**
   * @param {string[]} names
   */
  function joinNames(names) {
    if (names.length <= 1) return names.join('');
    return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
  }

  /**
   * Konventionsblock fuer den System-Prompt (Issue #182).
   *
   * Hier stand bis #182 eine Prosa-Liste aller Tool-Namen, die ausschliesslich
   * wiederholte, was ohnehin als Schema im `tools`-Feld der Anfrage steht.
   * Alle fuenf Provider uebergeben die Tools nativ; keiner haengt an der
   * Prosa-Fassung. Gemessen am 2026-09-18 (o200k, 14 sichtbare Tools):
   * 2.191 → 867 Zeichen, 541 → 191 Token, also rund 350 Token je Runde.
   *
   * Was bleibt, ist das, was fuer die Tools **als Gruppe** gilt und nirgendwo
   * sonst steht. Zwei Bedingungen dafuer:
   *
   *  1. Der Block ist **nie leer**, sobald ein Tool sichtbar ist. Sein
   *     Rueckgabewert ist fuer die Engine zugleich das Signal „es gibt Tools":
   *     `buildNoWorkspaceSystemPrompt` liefert bei leerem Block gar nichts
   *     mehr — samt `TOOL_RESULTS_ARE_DATA_RULE`. Ein leerer Block waere also
   *     kein Sparen, sondern ein Sicherheitsverlust. Deshalb die
   *     unbedingte erste Zeile.
   *  2. Der Block ist **beschreibend, nicht pauschal**. `include_hidden` gibt
   *     es nur an drei Tools, `.gitignore` gilt nur fuer die rekursiven. Ein
   *     Satz wie „alle Tools ueberspringen versteckte Dateien" waere falsch —
   *     und damit schlimmer als die Doppelung, die er ersetzt. Die Saetze
   *     werden deshalb aus den tatsaechlich sichtbaren Tools gebaut und
   *     nennen sie beim Namen; ein abgewaehltes Tool taucht nicht auf.
   *
   * @param {OfferOptions} [options]
   */
  function buildSystemPrompt(options = {}) {
    const { withSchema: available, catalog } = resolveOffer(options);
    if (available.length === 0) return '';

    const parts = ['Your tools are listed with their full schema in the tools field of this request.'];

    // Ohne Datei-Tools waeren Pfad- und Groessenregel sinnlos — ohne geoeffneten
    // Ordner stehen nur die Tools ohne Ordnerbezug zur Verfuegung (Issue #96).
    if (available.some((definition) => definition.requiresWorkspace !== false)) {
      parts.push(
        options.workspaceOpen === false
          // Without a folder the read tools are here only for the skill
          // folders (#429, #548) — a relative path has nothing to be relative to.
          ? 'No folder is open, so the read tools reach only the folders of the switched-on ' +
            'skills, as "skill:<name>/<path>"; they handle files up to 2 MB and report an ' +
            'error beyond that.'
          : 'Paths for the file tools are relative to the folder root ' +
            '("" or "." for the root, "src/index.js" for a file); ' +
            'they handle files up to 2 MB and report an error beyond that. ' +
            // Outside the open folder (#792, step 4): asked about on a card.
            'A file or folder outside it can be given as an absolute path or starting with "~/"; ' +
            'the user is then asked on a card before the call, and may refuse.'
      );
    }

    // Aus den sichtbaren Tools gebaut statt fest verdrahtet (Bedingung 2).
    const skipsHidden = available.filter((definition) => definition.skips.includes('hidden'));
    const skipsIgnored = available.filter((definition) => definition.skips.includes('ignored'));
    if (skipsHidden.length > 0) {
      let sentence = `${joinNames(skipsHidden.map((d) => d.name))} skip hidden entries (dot prefix)`;
      if (skipsIgnored.length > 0) {
        sentence +=
          `, ${joinNames(skipsIgnored.map((d) => d.name))} additionally skip everything excluded by ` +
          'the .gitignore of the project root; .git is always left out';
      }
      parts.push(
        // Ohne diesen Hinweis ist ein leeres Ergebnis nicht von „gibt es
        // nicht" zu unterscheiden — eine stille Falschantwort ohne
        // Selbstkorrektur, die teuerste Fehlerklasse (Issue #183).
        `${sentence}. An empty result can therefore mean that there are matches ` +
          'but they were skipped.'
      );
    }
    if (available.some((definition) => definition.parameters?.properties?.include_hidden)) {
      parts.push('Where a tool has the include_hidden parameter, true adds the hidden entries.');
    }

    // Comments the user left in the Markdown preview (#1388) are CriticMarkup
    // in the file. Said once, so that "work through the comments" needs no
    // tool of its own — and so that an addressed comment is taken out, as
    // decided in the issue, instead of being left behind as resolved.
    if (available.some((definition) => definition.name === 'edit_file' || definition.name === 'apply_patch')) {
      parts.push(
        'In Markdown files, {==passage==}{>>Name, YYYY-MM-DD: comment<<} is a comment the user left ' +
          'on that passage. Once you have addressed one, remove its markup — both parts, keeping the ' +
          'passage as revised; leave the comments you did not address as they are.'
      );
    }

    // A tool that is off is not in the list at all, so the model reads its
    // absence as a limit of language models ("I can't browse the web") and
    // never thinks of get_configuration (#916). One sentence per request, not
    // the full listing #773 rejected for its cost.
    if (available.some((definition) => definition.name === GET_CONFIGURATION_TOOL)) {
      parts.push(
        'Tools and skills can be switched off or still need setting up, and then they are not ' +
          `in your list. Before you tell the user that something is not possible, call "${GET_CONFIGURATION_TOOL}".`
      );
    }

    // Many MCP tools on (#188): one line each instead of a schema. Every one
    // of them, loaded or not, so that the prompt stays the same all run.
    if (catalog.length > 0) {
      parts.push(
        'More MCP tools are switched on than are worth sending in full with every request, so they '
          + 'are listed here with one line each. Before you call one, load it with '
          + `"${LOAD_MCP_TOOLS_TOOL}" — several names at once if you need several; its schema is then `
          + 'in the tools field from your next step on. A tool you have not loaded cannot be called.\n'
          + catalog.map((definition) => `- ${definition.name}: ${catalogLineText(definition)}`).join('\n')
      );
    }

    // Hier stand bis #268 ein Vorbehalt gegen Schreib-Tools („nutze sie
    // zurueckhaltend"). Er hat das Gegenteil bewirkt: Manche Modelle haben
    // daraufhin gar nicht mehr geschrieben, auch auf ausdrueckliche Bitte
    // nicht — eine Bremse fuer gefragte statt fuer ungefragte Schreibvorgaenge.
    // Vor ungewollten Schreibvorgaengen schuetzt ohnehin nicht der Prompt,
    // sondern die Freigabe je Aufruf (Konzept §6/§7) — Code, den das Modell
    // nicht umdeuten kann. Kein Ersatzsatz: jede Formulierung mit demselben
    // Beigeschmack traegt dasselbe Risiko.
    return parts.join('\n');
  }

  /** Every definition, built-in first — for the descriptor test (#1008). */
  function listDefinitions() {
    return allDefinitions();
  }

  /**
   * Definition eines Tools (für Planer und Adapter); null bei unbekanntem Namen.
   *
   * @param {string} name
   */
  function getDefinition(name) {
    return definitions.get(name) || dynamic.get(name) || null;
  }

  /**
   * @param {string} name
   * @param {import('../ports/tool-port').ToolArguments | null | undefined} args
   * @param {import('../ports/tool-port').ToolHandlerContext & { allowedNames?: string[] | null }} [context]
   */
  async function execute(name, args, context = {}) {
    const definition = getDefinition(name);
    if (!definition) {
      return JSON.stringify({ error: `Unknown tool: ${name}` });
    }
    // Defense in depth (Issue #66): kein Handler ohne vorherige Freigabe durch
    // die Policy. Die Engine setzt approved erst nach allow/Nutzerfreigabe.
    if (context.approved !== true) {
      return createPermissionDeniedToolResult({ reason: PERMISSION_DENIAL_REASONS.NOT_APPROVED });
    }
    const allowed = toAllowedNameSet(context.allowedNames);
    if (allowed && !allowed.has(name)) {
      return JSON.stringify({ error: `Tool is not enabled: ${name}` });
    }
    // A tool the prompt only lists runs once its schema is loaded (#188).
    // Asked here and not only in the engine: whatever calls `execute`, an
    // unloaded tool does not run on arguments guessed without its schema.
    if (listDeferredTools({
      allowedNames: context.allowedNames,
      disabledNames: context.disabledNames,
      revealedNames: context.revealedNames,
      webSearchProvider: context.webSearchProvider,
    }).includes(name)) {
      return JSON.stringify({ error: mcpToolNotLoadedError(name) });
    }
    if (isSwitchedOff(name, context.disabledNames)) {
      return JSON.stringify({
        // English sentence, quoted page in the interface language (#294/#276).
        error: fillUiQuotes(normalizeLocale(context.locale), `Tool is switched off: ${name}. The user can enable it under "{menu:settings.security}".`),
      });
    }
    if (definition.isAvailable({ webSearchProvider: context.webSearchProvider }) !== true) {
      return JSON.stringify({
        // The search key and the image model are set up under Tools; the
        // execution tools are switched on under Security (#449).
        error: fillUiQuotes(
          normalizeLocale(context.locale),
          `Tool is not configured: ${name}. See "{menu:${definition.setupPage === 'tools' ? 'settings.tools' : 'settings.security'}}".`
        ),
      });
    }
    return definition.handler(args || {}, context);
  }

  initialDefinitions.forEach(register);

  return {
    register,
    setDynamicDefinitions,
    getTools,
    buildSystemPrompt,
    listCatalog,
    listToolSchemas,
    listRiskCatalog,
    describeOffers,
    listDefinitions,
    getDefinition,
    isSwitchedOff,
    listDeferredTools,
    execute,
  };
}

/**
 * The domain parameter both execution tools share (#329). What the model
 * lists here is what the approval card shows and what the sandbox allows.
 */
const NETWORK_DOMAINS_PARAMETER = Object.freeze({
  type: 'array',
  items: { type: 'string' },
  description:
    'Domains the run may reach when it is isolated, e.g. ["api.github.com"]. Host names only; '
    + '"*.example.com" covers subdomains. Leave it out when no network is needed. The user sees '
    + 'the list on the approval card.',
});

/** Why a program allowance stayed off, as the model reads it (#408). */
/** @type {Readonly<Record<string, string>>} */
const ALLOWANCE_SKIP_TEXT = Object.freeze({
  compound: 'the command does more than run the program: no chaining, pipes, input redirection or variables in front; '
    + 'output may only be redirected at the end of the line (> file, 2> file, 2>&1)',
  expansion: 'the command uses $ or backticks, so what runs is only known after the shell expanded it',
  otherFile: 'the command starts a different file of that name, not the one the user allowed',
  redirectOutside: 'the output is redirected into a file outside the project folder; redirect it into the project folder or /dev/null',
  redirectSecrets: 'the allowance hands over credentials, and a file would keep what the output masking hides; '
    + 'drop the redirection into a file',
  scriptChanged: 'the helper script has changed since the user confirmed it; only the user can confirm the new content, '
    + 'by saving the allowance again in Settings — do not try to work around it',
  otherInterpreter: 'the command starts the helper script with another program than the interpreter the user confirmed; '
    + 'start it as `<interpreter> <script> [arguments]` with the confirmed interpreter',
});

/**
 * Isolation state of a finished run, as the model reads it (#329), with the
 * program allowance of the approved plan (#408): which extra rights the run
 * had, or why the one for its program did not apply.
 *
 * @param {{ isolated?: boolean, domains?: string[], writePaths?: string[], readPaths?: string[], trustd?: boolean, reason?: string } | null | undefined} isolation
 * @param {import('../ports/tool-port').ToolPlan['sandbox'] | null} [sandboxPlan]
 * @param {{ set?: string[], unavailable?: string[] } | null} [credentials]  the allowance's
 *   variables the run got, by name (#1262)
 */
function describeIsolationForModel(isolation, sandboxPlan = null, credentials = null) {
  if (!isolation) return null;
  if (isolation.isolated) {
    /** @type {Record<string, unknown>} */
    const out = { isolated: true, network_domains: Array.isArray(isolation.domains) ? isolation.domains : [] };
    const granted = sandboxPlan?.allowance;
    const skipped = sandboxPlan?.allowanceSkipped;
    if (granted) {
      /** @type {Record<string, unknown>} */
      const allowance = {
        program: granted.program,
        // A helper script (#1418): what it starts shares these rights.
        ...(granted.script ? { helper_script: true } : {}),
        write_paths: Array.isArray(isolation.writePaths) ? isolation.writePaths : [],
        // What it may read outside the open folder (#1538): named here so a
        // run shows whether the allowance's read folders took effect (#1549).
        read_paths: Array.isArray(isolation.readPaths) ? isolation.readPaths : [],
        macos_certificate_check: isolation.trustd === true,
      };
      // The model should use the token, not try to sign in or print it (#1262).
      const set = Array.isArray(credentials?.set) ? credentials.set : [];
      const unavailable = Array.isArray(credentials?.unavailable) ? credentials.unavailable : [];
      if (set.length > 0) {
        allowance.environment_variables = set;
        allowance.credential_note = 'These variables were set from the user\'s allowance. '
          + 'Their values are masked in the output; do not try to print them or to sign in instead.';
      }
      if (unavailable.length > 0) {
        allowance.credentials_not_set = unavailable;
        allowance.credentials_not_set_note = 'Snotra could not read the stored value of these '
          + 'variables, so the run went without them. The user can enter the token again in the program\'s allowance.';
      }
      out.program_allowance = allowance;
    } else if (skipped && ALLOWANCE_SKIP_TEXT[skipped.reason]) {
      out.program_allowance_not_applied = `The user's allowance for ${skipped.program} did not apply: `
        + `${ALLOWANCE_SKIP_TEXT[skipped.reason]}. Run the program on its own to get it.`;
    }
    return out;
  }
  // The user's own choice (#357): the model should not report sandbox limits
  // that are not there, nor ask for the sandbox to be switched off.
  return isolation.reason === SANDBOX_REASONS.WORKSPACE
    ? { isolated: false, reason: 'The user switched the sandbox off for this workspace.' }
    : { isolated: false };
}

/**
 * Whether the approved plan runs without sandbox (#357). Only the planner
 * decides that — a call without a plan stays isolated.
 *
 * @param {import('../ports/tool-port').ToolPlan | null | undefined} plan
 */
function sandboxDisabledByPlan(plan) {
  return plan?.sandbox?.disabled === true;
}

/**
 * The environment variables a run starts with (#1560): only from the
 * approved plan, which read them for the folder the call was planned in —
 * never from the store at run time, where a folder switch could have put
 * another workspace's.
 *
 * @param {{ sandbox?: { environment?: unknown } } | null | undefined} plan
 * @returns {Array<{ name: string, value: string }>}
 */
function environmentOfPlan(plan) {
  return normalizeRunEnvironment(plan?.sandbox?.environment).map(({ name, value }) => ({ name, value }));
}

/**
 * The arguments of `remember` as a request to the knowledge writer (#1276).
 * Only what is declared as requested counts as requested (#553).
 *
 * @param {any} args
 * @param {string|null|undefined} workspaceRoot
 * @returns {import('../ports/knowledge-writer-port').KnowledgeWriteRequest}
 */
function rememberRequest(args, workspaceRoot) {
  const text = (/** @type {unknown} */ value) => (typeof value === 'string' && value.trim() ? value.trim() : undefined);
  return {
    // Before #1276 there was no kind: a call without one is a fact, as it was.
    kind: text(args?.kind) || KNOWLEDGE_KINDS.FACT,
    scope: text(args?.scope) || '',
    workspaceRoot: workspaceRoot ?? null,
    text: typeof args?.text === 'string' ? args.text : '',
    body: typeof args?.body === 'string' ? args.body : undefined,
    topic: text(args?.topic),
    description: text(args?.description),
    // Given or not makes a difference for an existing rules file (#1495).
    always: typeof args?.always === 'boolean' ? args.always : undefined,
    remove: args?.remove === true,
    origin: args?.origin === MEMORY_ORIGINS.REQUESTED ? MEMORY_ORIGINS.REQUESTED : MEMORY_ORIGINS.SELF,
    replaces: text(args?.replaces),
    replacesIn: text(args?.replaces_in),
  };
}

/**
 * Die eingebauten Tools.
 *
 * Zu den Beschreibungsfeldern siehe `normalizeDefinition`. Seit #183 stehen
 * die Konventionen, die fuer mehrere Tools zugleich gelten — Pfade, versteckte
 * Eintraege, .gitignore, die 2-MB-Grenze — einmal im Konventionsblock des
 * System-Prompts statt an rund 30 Stellen in den Schemas. Grenzen sagt das
 * Schema selbst (`default`, `maximum`, `maxItems`, `maxLength`) statt einer
 * Prosa-Klammer daneben. Gemessen am 2026-09-18 (o200k, 16 Tools):
 * 16.900 → 15.421 Zeichen, 4.062 → 3.696 Token, rund 366 Token je Runde.
 *
 * Seit #184 gilt fuer die `modelDescription` der teuersten Schemata die
 * Leitregel: **Name und Typ tragen die Bedeutung, die Beschreibung nur noch
 * das, was daraus nicht folgt.** Gestrichen ist, wofuer ein zweiter Traeger
 * existiert — allen voran die Fehlermeldungen von `fs-service.js`, die ihre
 * eigene Grammatik woertlich zurueckgeben. Der Preis ist dann hoechstens eine
 * zusaetzliche Runde, nicht eine falsche Antwort. Was ohne zweiten Traeger
 * still falsch antworten wuerde, bleibt stehen: der gitignore-Hinweis im
 * Konventionsblock und der Ersparnis-Satz an `read_file_lines`. Gemessen am
 * 2026-09-18 (o200k, 16 Tools): 15.421 → 13.935 Zeichen,
 * 3.696 → 3.326 Token, rund 370 Token je Runde.
 *
 * Der Volltext bleibt dabei unangetastet — er ist der Aufklapptext in
 * Einstellungen › Tools und die einzige Stelle, an der ein Nutzer erfaehrt,
 * was ein Tool wirklich tut. Er ist deshalb laenger als die
 * `modelDescription` daneben und laenger als die Kurzzeile, die in den
 * Einstellungen darueber steht — beides gehoert nach einer Kuerzung einmal
 * angesehen. Seit #291 stehen beide zweisprachig im Katalog
 * (`tools.desc.<name>`, `tools.short.<name>`); hier bleiben nur die
 * Schluessel.
 *
 * @param {{
 *   fsService: import('../ports/file-tools-port').FileToolsPort,
 *   webSearch?: import('../ports/web-search-port').WebSearchPort | null,
 *   pythonRunner?: (import('../ports/code-execution-port').CodeExecutionPort
 *     & { setupNeeded?: () => string | undefined }) | null,
 *   urlFetch?: import('../ports/url-fetch-port').UrlFetchPort | null,
 *   shellRunner?: (import('../ports/shell-execution-port').ShellExecutionPort
 *     & { setupNeeded?: () => string | undefined }) | null,
 *   memory?: import('../ports/memory-port').MemoryPort | null,
 *   rules?: import('../ports/rules-port').RulesPort | null,
 *   knowledgeWriter?: import('../ports/knowledge-writer-port').KnowledgeWriterPort | null,
 *   documentText?: { runExtractDocumentTextTool: (args: import('../ports/tool-port').ToolArguments,
 *     workspaceRoot: string | null | undefined, options: object) => Promise<string> } | null,
 *   imageGeneration?: import('../ports/image-generation-port').ImageGenerationPort | null,
 *   imageProcessing?: import('../ports/image-processing-port').ImageProcessingPort | null,
 *   imageStore?: import('../ports/tool-image-store-port').ToolImageStorePort | null,
 *   configuration?: { describeForModel: (input: { workspaceRoot?: string | null, chatSkillNames: string[],
 *     overrides?: import('../../shared/contracts/chat-configuration').ChatConfigOverrides | null,
 *     canPropose: boolean }) => Promise<unknown> } | null,
 *   manual?: ManualLookup | null,
 *   releaseNotes?: ReleaseNotesLookup | null,
 *   chats?: import('../ports/chat-search-port').ChatSearchPort | null,
 * }} deps
 */
function createWorkspaceToolRegistry({
  fsService,
  webSearch = null,
  pythonRunner = null,
  urlFetch = null,
  shellRunner = null,
  memory = null,
  /** Writes facts and rules for `remember` (#1276), see knowledge-writer-adapter.js. */
  knowledgeWriter = null,
  /** Reads the rules files for `load_rule` (#1275), see rules-adapter.js. */
  rules = null,
  documentText = null,
  imageGeneration = null,
  /** Cuts and scales an image for `view_image` (#1478), see image-processing-adapter.js. */
  imageProcessing = null,
  /** Keeps the image `view_image` showed with the chat (#1478), see chat-attachment-store.js. */
  imageStore = null,
  /** Reads the chat's skills and tools for `get_configuration` (#773). */
  configuration = null,
  /** Searches and reads the bundled user manual (#947), see manual-lookup.js. */
  manual = null,
  /** Reads the notes of the releases (#1191), see release-notes-service.js. */
  releaseNotes = null,
  /** Searches and reads the open workspace's earlier chats (#1315), see chat-search-service.js. */
  chats = null,
}) {
  /** @type {BuiltInTool[]} */
  const builtIn = [
    {
      name: 'list_directory',
      // Descriptor (#1008): see tool-descriptor.js.
      category: TOOL_CATEGORIES.LIST,
      configGroup: CONFIG_TOOL_GROUPS.READ,
      display: { key: 'tools.line.listDirectory', target: TOOL_LINE_TARGETS.PATH },
      broadListing: true,
      // Reaches skill folders too, and so works without an open folder (#429).
      skillPaths: true,
      riskClass: TOOL_RISK_CLASSES.READ,
      // Grundausstattung (Issue #195): Ohne einen Blick in den Ordner raet das
      // Modell Pfade — das kostet mehr Runden und mehr Tokens als das Schema.
      essential: true,
      skips: ['hidden'],
      targets: (args) => [{ path: args.relative_path ?? '', kind: 'tree', access: 'read' }],
      descriptionKey: 'tools.desc.list_directory',
      modelDescription:
        `Lists the files and subfolders of a directory, folders first. At most ${LIST_DIRECTORY_MAX_ENTRIES} entries; `
        + 'a longer list is cut and marked `truncated` with the number of `entries_hidden` — '
        + 'then narrow down to a subfolder or use find_files.',
      shortDescriptionKey: 'tools.short.list_directory',
      parameters: {
        type: 'object',
        properties: {
          relative_path: {
            type: 'string',
            // Ordner-Startpunkt, kein Dateipfad: ein Datei-Beispiel waere hier
            // irrefuehrender als gar keins (Issue #183).
            description: 'Starting folder; empty or "." = the whole project.',
          },
        },
      },
      handler: (args, { workspaceRoot, skillRoots, outsideRoots, sensitivity }) =>
        fsService.runListDirectoryTool(args, workspaceRoot, { skillRoots, outsideRoots, sensitivity }),
    },
    {
      name: LOAD_RULE_TOOL,
      // Descriptor (#1008): see tool-descriptor.js.
      category: TOOL_CATEGORIES.RULE,
      configGroup: CONFIG_TOOL_GROUPS.OTHER,
      display: { key: 'tools.line.loadRule', target: TOOL_LINE_TARGETS.RULE_NAME },
      riskClass: TOOL_RISK_CLASSES.READ,
      // The global rules need no open folder, and the model names no path: the
      // rules port decides where a rule lies, so there is nothing for a card.
      requiresWorkspace: false,
      requiresRules: true,
      // The only way to the body of a rule from the catalogue — like
      // `load_skill`, not something the user can untick (#195).
      essential: true,
      targets: () => [],
      isAvailable: () => rules !== null,
      descriptionKey: 'tools.desc.load_rule',
      modelDescription:
        'Loads a rule from the rules files. The prompt lists each rule with the situation it applies '
        + 'to — before each step that matches one, not only before you start, fetch it with this tool '
        + 'and follow it. Do not guess what a rule says.',
      shortDescriptionKey: 'tools.short.load_rule',
      parameters: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'Name of the rule, exactly as in the list of rules.' },
          scope: {
            type: 'string',
            enum: [RULE_LEVELS.WORKSPACE, RULE_LEVELS.USER],
            description: '"workspace" for a rule marked "project", "user" for one marked "global".',
          },
        },
        required: ['name', 'scope'],
      },
      // The rules of this request as an enum, as with `load_skill` (#173).
      /** @param {{ ruleNames?: unknown }} [context] */
      parametersFor: ({ ruleNames } = {}) => {
        const names = Array.isArray(ruleNames)
          ? [...new Set(ruleNames.map((entry) => entry?.name).filter((name) => typeof name === 'string' && name))]
          : [];
        return {
          type: 'object',
          properties: {
            name: {
              type: 'string',
              description: 'Name of the rule, exactly as in the list of rules.',
              ...(names.length > 0 ? { enum: names } : {}),
            },
            scope: {
              type: 'string',
              enum: [RULE_LEVELS.WORKSPACE, RULE_LEVELS.USER],
              description: '"workspace" for a rule marked "project", "user" for one marked "global".',
            },
          },
          required: ['name', 'scope'],
        };
      },
      handler: async (args, { workspaceRoot, ruleNames } = {}) => {
        if (!rules) return JSON.stringify({ error: 'Rules files are not available in this installation.' });
        const name = typeof args?.name === 'string' ? args.name.trim() : '';
        const level = args?.scope === RULE_LEVELS.USER ? RULE_LEVELS.USER : RULE_LEVELS.WORKSPACE;
        // Only what the prompt listed: a rule switched off or shadowed is not there to load.
        const listed = Array.isArray(ruleNames) ? ruleNames : [];
        if (!listed.some((entry) => entry?.name === name && entry?.level === level)) {
          const known = listed.map((entry) => `${entry.name} (${entry.level})`).join(', ');
          return JSON.stringify({ error: `There is no rule "${name}" at the level "${level}". Rules: ${known || 'none'}.` });
        }
        try {
          const rule = await rules.loadRule({ workspaceRoot, name, level });
          if (!rule) return JSON.stringify({ error: `The rule "${name}" could not be read; it may have been removed.` });
          return JSON.stringify({
            rule: rule.name,
            level: RULE_LEVEL_PROMPT_LABELS[rule.level],
            applies_when: rule.description,
            body: rule.truncated ? `${rule.body}\n… [truncated]` : rule.body,
          });
        } catch (error) {
          return JSON.stringify({ error: error?.message || 'The rule could not be read.' });
        }
      },
    },
    {
      name: LOAD_SKILL_TOOL,
      // Descriptor (#1008): see tool-descriptor.js.
      category: TOOL_CATEGORIES.SKILL,
      configGroup: CONFIG_TOOL_GROUPS.OTHER,
      display: { key: 'tools.line.loadSkill', target: TOOL_LINE_TARGETS.SKILL_NAME },
      riskClass: TOOL_RISK_CLASSES.READ,
      // Ein Skill-Verzeichnis liegt nicht im Projektordner — die Anleitung
      // eines eingeschalteten Skills ist auch ohne geöffneten Ordner lesbar
      // (Issue #173). Ohne eingeschalteten Skill gibt es nichts zu laden,
      // dann bleibt das Tool weg.
      requiresWorkspace: false,
      requiresSkills: true,
      // Grundausstattung (Issue #195): der einzige Weg zur Anleitung eines
      // eingeschalteten Skills. Abgewaehlt liegt jede Anleitung wieder voll im
      // Prompt (chat-engine.js) — Sparen am Schema, Zahlen am Body.
      essential: true,
      // Über denselben „skill:“-Pfad wie jede andere Skill-Datei: so gelten
      // Wurzel-Auflösung, Ausbruchsprüfung und Freigabekarte unverändert, und
      // im Verlauf steht „Skill <name>“ statt eines nackten Dateipfads (#61).
      targets: (args) => {
        const name = typeof args.name === 'string' ? args.name.trim() : '';
        if (!name) return { error: 'name is required.' };
        return [{ path: formatSkillPath(name, 'SKILL.md'), kind: 'file', access: 'read' }];
      },
      descriptionKey: 'tools.desc.load_skill',
      modelDescription:
        'Loads the full instructions of a skill that is switched on. The prompt carries only a '
        + 'short description per skill — if it matches what is at hand, fetch the instructions '
        + 'with this tool before you start on the task, and then follow them. Do not guess what '
        + 'a set of instructions might say.',
      shortDescriptionKey: 'tools.short.load_skill',
      parameters: {
        type: 'object',
        properties: {
          name: {
            type: 'string',
            description: 'Name of the skill, exactly as in the list of skills that are switched on.',
          },
        },
        required: ['name'],
      },
      // Die eingeschalteten Skills stehen je Anfrage als `enum` im Schema.
      // Gemessen mit llama3.1:8b und 18 Skills (Issue #173): ohne enum erfindet
      // das Modell Namen („notizen", „Teams-Nachricht") und laedt nichts; mit
      // enum waehlt es ausschliesslich echte Namen. Die Pruefung selbst haengt
      // nicht daran — `runLoadSkillTool` loest den Namen ohnehin gegen die
      // eingeschalteten Skills auf, und `parameters` bleibt als Grundschema
      // ohne Anfragezustand stehen, damit die Argumentpruefung stabil bleibt.
      /** @param {{ skillNames?: unknown }} [context] */
      parametersFor: ({ skillNames } = {}) => {
        const names = Array.isArray(skillNames) ? skillNames.filter((n) => typeof n === 'string' && n) : [];
        return {
          type: 'object',
          properties: {
            name: {
              type: 'string',
              description: 'Name of the skill, exactly as in the list of skills that are switched on.',
              ...(names.length > 0 ? { enum: names } : {}),
            },
          },
          required: ['name'],
        };
      },
      handler: (args, { workspaceRoot, skillRoots }) =>
        fsService.runLoadSkillTool(args, workspaceRoot, { skillRoots }),
    },
    {
      name: LOAD_MCP_TOOLS_TOOL,
      // Descriptor (#1008): see tool-descriptor.js.
      category: TOOL_CATEGORIES.OTHER,
      configGroup: CONFIG_TOOL_GROUPS.OTHER,
      display: { key: 'tools.line.loadTools', target: TOOL_LINE_TARGETS.NONE },
      // Reads nothing but the registry's own schemas: `read`, no target.
      riskClass: TOOL_RISK_CLASSES.READ,
      requiresWorkspace: false,
      // Like `load_skill` (#195): not a choice, but the way to tools the user
      // switched on elsewhere. Offered only while more MCP tools are on than
      // `LAZY_MCP_TOOLS_THRESHOLD` (#188); see `resolveOffer`.
      essential: true,
      targets: () => [],
      descriptionKey: 'tools.desc.load_tools',
      modelDescription:
        'Loads the full schema of MCP tools that the prompt lists with one line each. Pass the '
        + 'names exactly as listed; the schemas are then in the tools field from your next step on.',
      shortDescriptionKey: 'tools.short.load_tools',
      parameters: {
        type: 'object',
        properties: {
          names: {
            type: 'array',
            items: { type: 'string' },
            description: 'Names of the tools, exactly as listed in the prompt.',
          },
        },
        required: ['names'],
      },
      // The registry answers which names are listed; the engine puts their
      // schemas into the next request (#188).
      handler: (args, { disabledNames } = {}) => {
        const listed = new Set(registry.listDeferredTools({ disabledNames }));
        /** @type {string[]} */
        const asked = Array.isArray(args.names)
          ? [...new Set(args.names.filter((/** @type {unknown} */ name) => typeof name === 'string' && name !== ''))]
          : [];
        if (listed.size === 0) {
          return JSON.stringify({ error: 'There is nothing to load: every tool already has its schema in the tools field.' });
        }
        const loaded = asked.filter((name) => listed.has(name));
        const unknown = asked.filter((name) => !listed.has(name));
        if (loaded.length === 0) {
          return JSON.stringify({ error: 'None of these is listed in the prompt. Use the names exactly as listed.', unknown });
        }
        return JSON.stringify({ loaded, ...(unknown.length > 0 ? { unknown } : {}) });
      },
    },
    {
      name: 'read_file_text',
      // Descriptor (#1008): see tool-descriptor.js.
      category: TOOL_CATEGORIES.READ,
      configGroup: CONFIG_TOOL_GROUPS.READ,
      display: { key: 'tools.line.readFileText', target: TOOL_LINE_TARGETS.PATH },
      contentScan: TOOL_CONTENT_SCANS.SOURCE,
      fileEvents: TOOL_FILE_EVENTS.READ,
      // Reaches skill folders too, and so works without an open folder (#429).
      skillPaths: true,
      riskClass: TOOL_RISK_CLASSES.READ,
      targets: (args) => [{ path: args.relative_path, kind: 'file', access: 'read' }],
      descriptionKey: 'tools.desc.read_file_text',
      modelDescription: 'Reads the text content of a file as UTF-8.',
      shortDescriptionKey: 'tools.short.read_file_text',
      parameters: {
        type: 'object',
        properties: {
          relative_path: {
            type: 'string',
            description: 'File path, e.g. "src/app.js".',
          },
          max_characters: {
            type: 'integer',
            default: 32000,
            maximum: 200000,
            description: 'Maximum number of characters in the returned text.',
          },
        },
        required: ['relative_path'],
      },
      handler: (args, { workspaceRoot, skillRoots, outsideRoots }) =>
        fsService.runReadFileTextTool(args, workspaceRoot, { skillRoots, outsideRoots }),
    },
    {
      name: 'read_file_lines',
      // Descriptor (#1008): see tool-descriptor.js.
      category: TOOL_CATEGORIES.READ,
      configGroup: CONFIG_TOOL_GROUPS.READ,
      display: { key: 'tools.line.readFileLines', target: TOOL_LINE_TARGETS.LINE_RANGE },
      contentScan: TOOL_CONTENT_SCANS.SOURCE,
      fileEvents: TOOL_FILE_EVENTS.READ,
      // Reaches skill folders too, and so works without an open folder (#429).
      skillPaths: true,
      riskClass: TOOL_RISK_CLASSES.READ,
      targets: (args) => [{ path: args.relative_path, kind: 'file', access: 'read' }],
      descriptionKey: 'tools.desc.read_file_lines',
      // Der Satz zur Token-Ersparnis bleibt ausdruecklich stehen (Issue #184):
      // er kostet 9 Token, eine unnoetige Volllesung dieser Datei kostet ueber
      // 10.000. Der Verweis auf search_in_files faellt weg — das Zeilenformat
      // steht in der Antwort selbst.
      modelDescription:
        'Reads a slice of a text file: either a line range (start_line/end_line, 1-based, ' +
        'inclusive) or a byte range (start_byte/length). In line mode each line is prefixed with ' +
        'its number and a tab. Cheaper in tokens than read_file_text when only part of the file ' +
        'is needed.',
      shortDescriptionKey: 'tools.short.read_file_lines',
      parameters: {
        type: 'object',
        properties: {
          relative_path: {
            type: 'string',
            description: 'File path, e.g. "src/app.js".',
          },
          start_line: {
            type: 'integer',
            default: 1,
            description: 'First line (1-based).',
          },
          end_line: {
            type: 'integer',
            // Der Standard haengt an start_line und laesst sich nicht als
            // `default` ausdruecken — bleibt deshalb Prosa (Issue #183).
            description: 'Last line, inclusive (default start_line + 199, at most 1000 per call).',
          },
          start_byte: {
            type: 'integer',
            // Der Byte-Modus ist ein echter zweiter Modus, kein Beiwerk
            // (fs-service.js:1083-1114) — er bleibt im Parametersatz, und die
            // Unvereinbarkeit steht hier einmal statt an beiden Modi (#184).
            description: 'Byte offset (0-based); the second mode, cannot be combined with start_line/end_line.',
          },
          length: {
            type: 'integer',
            default: 16000,
            maximum: 32000,
            description: 'Number of bytes from start_byte.',
          },
        },
        required: ['relative_path'],
      },
      handler: (args, { workspaceRoot, skillRoots, outsideRoots }) =>
        fsService.runReadFileLinesTool(args, workspaceRoot, { skillRoots, outsideRoots }),
    },
    {
      name: 'search_in_files',
      // Descriptor (#1008): see tool-descriptor.js.
      category: TOOL_CATEGORIES.SEARCH,
      configGroup: CONFIG_TOOL_GROUPS.READ,
      display: { key: 'tools.line.searchInFiles', target: TOOL_LINE_TARGETS.SEARCH_QUERY },
      contentScan: TOOL_CONTENT_SCANS.OUTPUT,
      broadListing: true,
      // Reaches skill folders too, and so works without an open folder (#429).
      skillPaths: true,
      riskClass: TOOL_RISK_CLASSES.READ,
      skips: ['hidden', 'ignored'],
      targets: (args) => [{ path: args.relative_path ?? '', kind: 'tree', access: 'read' }],
      descriptionKey: 'tools.desc.search_in_files',
      // Ohne die Randbedingungen (binaer, zu gross, 10.000 Zeichen je Zeile,
      // 5-s-Zeitbudget): Sie aendern die Wahl des Tools nicht, und wo sie
      // greifen, meldet sich die Suche selbst — das Zeitbudget als Fehler,
      // die Ueberspringer ueber den Hinweis im Konventionsblock (#184).
      modelDescription:
        'Searches text files recursively for a string or regular expression and returns only ' +
        'the matching lines with line number and context — instead of whole files.',
      shortDescriptionKey: 'tools.short.search_in_files',
      parameters: {
        type: 'object',
        properties: {
          query: {
            // Kein `maxLength: 256` (Issue #183): Die Grenze gilt nur fuer
            // regulaere Ausdruecke (`validateRegexPattern`), nicht fuer die
            // woertliche Suche. Als Schema-Keyword wuerde sie lange
            // Suchtexte verbieten, die tatsaechlich erlaubt sind.
            type: 'string',
            // Laengen- und Komplexitaetsgrenze stehen woertlich in den
            // Fehlermeldungen von `validateRegexPattern`
            // (search-line-matcher.js:55/113) — ein abgelehntes Muster kostet
            // eine Runde, der Vorabtext kostet jede Runde (#184).
            description: 'Search string; with is_regex=true a regular expression in JavaScript syntax.',
          },
          is_regex: {
            type: 'boolean',
            default: false,
            description: 'true to read query as a regular expression (otherwise a literal search).',
          },
          relative_path: {
            type: 'string',
            description: 'Starting folder or a single file; empty or "." = the whole project.',
          },
          context_lines: {
            type: 'integer',
            default: 2,
            maximum: 10,
            description: 'Context lines before and after each matching line.',
          },
          max_results: {
            type: 'integer',
            default: 50,
            maximum: 200,
            description: 'Maximum number of hits.',
          },
          case_sensitive: {
            type: 'boolean',
            default: false,
            description: 'true to match case.',
          },
          include: {
            type: 'string',
            description: 'Glob pattern (gitignore syntax); search matching files only, e.g. "*.js" or "src/**/*.md".',
          },
          exclude: {
            type: 'string',
            description: 'Glob pattern (gitignore syntax); skip matching files and folders, e.g. "dist" or "*.min.js".',
          },
          include_hidden: {
            type: 'boolean',
            default: false,
            description: 'true to include hidden entries in the search.',
          },
        },
        required: ['query'],
      },
      // The signal lets Stop end a long search at once (#644).
      handler: (args, { workspaceRoot, skillRoots, outsideRoots, sensitivity, abortSignal }) =>
        fsService.runSearchInFilesTool(args, workspaceRoot, { skillRoots, outsideRoots, sensitivity, abortSignal }),
    },
    {
      name: 'find_files',
      // Descriptor (#1008): see tool-descriptor.js.
      category: TOOL_CATEGORIES.SEARCH,
      configGroup: CONFIG_TOOL_GROUPS.READ,
      display: { key: 'tools.line.findFiles', target: TOOL_LINE_TARGETS.FILE_PATTERN },
      broadListing: true,
      // Reaches skill folders too, and so works without an open folder (#429).
      skillPaths: true,
      riskClass: TOOL_RISK_CLASSES.READ,
      skips: ['hidden', 'ignored'],
      targets: (args) => [{ path: args.relative_path ?? '', kind: 'tree', access: 'read' }],
      descriptionKey: 'tools.desc.find_files',
      // Die Muster-Syntax stand doppelt — hier und am Parameter `pattern`,
      // der sie ohnehin tragen muss. Sie bleibt dort, die Beschreibung sagt
      // nur noch, wofuer man das Tool nimmt (#184).
      modelDescription:
        'Finds files and folders recursively by glob pattern and returns the paths only — ' +
        'one call instead of many list_directory rounds.',
      shortDescriptionKey: 'tools.short.find_files',
      parameters: {
        type: 'object',
        properties: {
          pattern: {
            type: 'string',
            description:
              'Glob pattern in gitignore syntax (*, ?, **, [abc], [a-z], [!x]), e.g. "*.md", "src/**/*.js", ' +
              '"*.[jt]s" or "components/" (folders only); patterns containing / are anchored at the project root.',
          },
          relative_path: {
            type: 'string',
            description: 'Starting folder; empty or "." = the whole project.',
          },
          max_results: {
            type: 'integer',
            default: 100,
            maximum: 500,
            description: 'Maximum number of paths returned.',
          },
          include_hidden: {
            type: 'boolean',
            default: false,
            description: 'true to include hidden entries in the results.',
          },
        },
        required: ['pattern'],
      },
      handler: (args, { workspaceRoot, skillRoots, outsideRoots, sensitivity, abortSignal }) =>
        fsService.runFindFilesTool(args, workspaceRoot, { skillRoots, outsideRoots, sensitivity, abortSignal }),
    },
    {
      name: 'stat_path',
      // Descriptor (#1008): see tool-descriptor.js.
      category: TOOL_CATEGORIES.CHECK,
      configGroup: CONFIG_TOOL_GROUPS.READ,
      display: { key: 'tools.line.statPath', target: TOOL_LINE_TARGETS.PATH },
      // Reaches skill folders too, and so works without an open folder (#429).
      skillPaths: true,
      riskClass: TOOL_RISK_CLASSES.READ,
      targets: (args) => [{ path: args.relative_path, kind: 'any', access: 'read' }],
      descriptionKey: 'tools.desc.stat_path',
      modelDescription:
        'Returns metadata about a path without reading the file: existence, type (file/folder), ' +
        'size in bytes, modification time (ISO 8601) and, on request, the line count. Cheap in ' +
        'tokens for deciding whether and how to read before reading — e.g. read_file_lines instead ' +
        'of read_file_text for large files.',
      shortDescriptionKey: 'tools.short.stat_path',
      parameters: {
        type: 'object',
        properties: {
          relative_path: {
            type: 'string',
            description: 'Path to a file or folder; "." = the project root.',
          },
          include_line_count: {
            type: 'boolean',
            default: false,
            description: 'true to additionally return the line count for text files.',
          },
        },
        required: ['relative_path'],
      },
      handler: (args, { workspaceRoot, skillRoots, outsideRoots }) =>
        fsService.runStatPathTool(args, workspaceRoot, { skillRoots, outsideRoots }),
    },
    {
      name: 'outline_file',
      // Descriptor (#1008): see tool-descriptor.js.
      category: TOOL_CATEGORIES.READ,
      configGroup: CONFIG_TOOL_GROUPS.READ,
      display: { key: 'tools.line.outlineFile', target: TOOL_LINE_TARGETS.PATH },
      contentScan: TOOL_CONTENT_SCANS.SOURCE,
      fileEvents: TOOL_FILE_EVENTS.READ,
      // Reaches skill folders too, and so works without an open folder (#429).
      skillPaths: true,
      riskClass: TOOL_RISK_CLASSES.READ,
      targets: (args) => [{ path: args.relative_path, kind: 'file', access: 'read' }],
      descriptionKey: 'tools.desc.outline_file',
      modelDescription:
        'Returns the outline of a file with line numbers without reading its content: for ' +
        'Markdown the headings (levels 1-6), for code the function, method, class and type ' +
        'signatures (level derived from indentation, generic heuristic). A cheap map for then ' +
        'reading just the relevant section with read_file_lines.',
      shortDescriptionKey: 'tools.short.outline_file',
      parameters: {
        type: 'object',
        properties: {
          relative_path: {
            type: 'string',
            description: 'File path, e.g. "docs/concept.md".',
          },
          max_depth: {
            type: 'integer',
            // Standard ist „alle Ebenen" und damit keine Zahl — bleibt Prosa.
            description: 'Entries up to this level only (1 = top level only). Default: all levels.',
          },
          max_entries: {
            type: 'integer',
            default: 200,
            maximum: 1000,
            description: 'Maximum number of entries; beyond that truncated=true is reported.',
          },
        },
        required: ['relative_path'],
      },
      handler: (args, { workspaceRoot, skillRoots, outsideRoots }) =>
        fsService.runOutlineFileTool(args, workspaceRoot, { skillRoots, outsideRoots }),
    },
    {
      name: 'extract_document_text',
      // Descriptor (#1008): see tool-descriptor.js.
      category: TOOL_CATEGORIES.READ,
      configGroup: CONFIG_TOOL_GROUPS.READ,
      display: { key: 'tools.line.extractDocumentText', target: TOOL_LINE_TARGETS.PATH },
      contentScan: TOOL_CONTENT_SCANS.DECODED,
      fileEvents: TOOL_FILE_EVENTS.READ,
      // Reaches skill folders too, and so works without an open folder (#429).
      skillPaths: true,
      riskClass: TOOL_RISK_CLASSES.READ,
      targets: (args) => [{ path: args.relative_path, kind: 'file', access: 'read' }],
      // Without the extractor there is nothing to read with (#42).
      isAvailable: () => documentText !== null,
      descriptionKey: 'tools.desc.extract_document_text',
      // The window is the token goal (#42): the answer carries page count and
      // sheet list, so the description only has to name the knobs.
      modelDescription:
        'Extracts the text of a PDF, DOCX, XLSX or PPTX file, a window of max_characters at a ' +
        'time; continue with next_start_character. PDF pages and PPTX slides come marked, XLSX ' +
        'rows tab-separated with row numbers and column letters.',
      shortDescriptionKey: 'tools.short.extract_document_text',
      parameters: {
        type: 'object',
        properties: {
          relative_path: {
            type: 'string',
            description: 'File path, e.g. "contracts/offer.pdf".',
          },
          pages: {
            type: 'string',
            description: 'PDF pages or PPTX slides, e.g. "3", "2-5", "1-3,8", "10-". Default: from the start.',
          },
          sheet: {
            type: 'string',
            description: 'XLSX sheet name. Default: the first visible sheet.',
          },
          range: {
            type: 'string',
            description: 'XLSX cells, e.g. "A1:F200", "B:D", "5:40".',
          },
          start_character: {
            type: 'integer',
            default: 0,
            description: 'Offset into the selected text.',
          },
          max_characters: {
            type: 'integer',
            default: 16000,
            maximum: 100000,
            description: 'Maximum number of characters in the returned text.',
          },
        },
        required: ['relative_path'],
      },
      handler: (args, { workspaceRoot, skillRoots, outsideRoots, abortSignal }) => {
        if (!documentText) {
          return JSON.stringify({ error: 'Reading documents is not available in this installation.' });
        }
        return documentText.runExtractDocumentTextTool(args, workspaceRoot, { skillRoots, outsideRoots, abortSignal });
      },
    },
    {
      name: 'list_directory_tree',
      // Descriptor (#1008): see tool-descriptor.js.
      category: TOOL_CATEGORIES.LIST,
      configGroup: CONFIG_TOOL_GROUPS.READ,
      display: { key: 'tools.line.listDirectoryTree', target: TOOL_LINE_TARGETS.PATH },
      broadListing: true,
      // Reaches skill folders too, and so works without an open folder (#429).
      skillPaths: true,
      riskClass: TOOL_RISK_CLASSES.READ,
      skips: ['hidden', 'ignored'],
      targets: (args) => [{ path: args.relative_path ?? '', kind: 'tree', access: 'read' }],
      descriptionKey: 'tools.desc.list_directory_tree',
      // Ohne die Erklaerung der Breitensuche, ohne "folgt keinen Symlinks" und
      // ohne die Beschreibung des Baumformats — Einrueckung und "/" liest man
      // an der Antwort ab. "[+N]" bleibt: es ist das einzige Zeichen dafuer,
      // dass der Baum unvollstaendig ist (#184).
      modelDescription:
        'Returns a compact recursive folder tree in one call instead of many list_directory ' +
        'rounds. "[+N]" after a folder means: N direct entries are not shown (max_depth or ' +
        'max_entries reached).',
      shortDescriptionKey: 'tools.short.list_directory_tree',
      parameters: {
        type: 'object',
        properties: {
          relative_path: {
            type: 'string',
            description: 'Starting folder; empty or "." = the whole project.',
          },
          max_depth: {
            type: 'integer',
            default: 3,
            maximum: 10,
            description: 'Maximum depth (1 = direct entries only). Deeper folders appear with [+N].',
          },
          max_entries: {
            type: 'integer',
            default: 200,
            maximum: 1000,
            description: 'Maximum number of entries shown; beyond that truncated=true.',
          },
          include_hidden: {
            type: 'boolean',
            default: false,
            description: 'true to show hidden entries as well.',
          },
        },
      },
      handler: (args, { workspaceRoot, skillRoots, outsideRoots, sensitivity }) =>
        fsService.runListDirectoryTreeTool(args, workspaceRoot, { skillRoots, outsideRoots, sensitivity }),
    },
    {
      name: 'write_file_text',
      // Descriptor (#1008): see tool-descriptor.js.
      category: TOOL_CATEGORIES.WRITE,
      configGroup: CONFIG_TOOL_GROUPS.WRITE,
      display: { key: 'tools.line.writeFileText', target: TOOL_LINE_TARGETS.WRITTEN_PATH },
      preview: TOOL_PREVIEW_KINDS.TEXT,
      approval: { warning: TOOL_APPROVAL_WARNINGS.OVERWRITE },
      fileEvents: TOOL_FILE_EVENTS.WRITE_ARGS,
      // Overwriting a file without a copy in the trash is `delete` (planner);
      // the Security page lists this tool in that row as well (#448).
      mayOverwrite: true,
      targets: (args) => [{ path: args.relative_path, kind: 'file', access: 'write', overwrite: true }],
      descriptionKey: 'tools.desc.write_file_text',
      modelDescription:
        'Creates or overwrites a text file (UTF-8). Missing intermediate folders are created ' +
        'automatically. Replaces any existing content entirely.',
      shortDescriptionKey: 'tools.short.write_file_text',
      parameters: {
        type: 'object',
        properties: {
          relative_path: {
            type: 'string',
            description: 'Path to the target file, e.g. "docs/new.md".',
          },
          content: {
            type: 'string',
            description: 'The complete new text content of the file.',
          },
        },
        required: ['relative_path', 'content'],
      },
      riskClass: TOOL_RISK_CLASSES.WRITE,
      handler: (args, { workspaceRoot, outsideRoots, knowledgePaths, recovery, onWritten }) =>
        fsService.runWriteFileTextTool(args, workspaceRoot, { outsideRoots, knowledgePaths, recovery, onWritten }),
    },
    {
      name: 'edit_file',
      // Descriptor (#1008): see tool-descriptor.js.
      category: TOOL_CATEGORIES.WRITE,
      configGroup: CONFIG_TOOL_GROUPS.WRITE,
      display: { key: 'tools.line.editFile', target: TOOL_LINE_TARGETS.WRITTEN_PATH },
      preview: TOOL_PREVIEW_KINDS.REPLACE,
      fileEvents: TOOL_FILE_EVENTS.WRITE,
      targets: (args) => [{ path: args.relative_path, kind: 'file', access: 'write' }],
      descriptionKey: 'tools.desc.edit_file',
      // Die Eindeutigkeitsregel samt "inklusive Einrueckung und
      // Zeilenumbruechen" steht woertlich in den beiden Fehlermeldungen
      // (fs-service.js:1288/1293) und am Parameter `old_string` — sie muss
      // nicht zusaetzlich in jeder Runde mitgeschickt werden (#184).
      modelDescription:
        'Replaces one specific passage in a text file: old_string is replaced by new_string, ' +
        'without rewriting the whole file.',
      shortDescriptionKey: 'tools.short.edit_file',
      parameters: {
        type: 'object',
        properties: {
          relative_path: {
            type: 'string',
            description: 'File path, e.g. "src/app.js".',
          },
          old_string: {
            type: 'string',
            description: 'The exact text to replace; must occur exactly once in the file.',
          },
          new_string: {
            type: 'string',
            description: 'The new text; an empty string deletes the passage.',
          },
          replace_all: {
            type: 'boolean',
            default: false,
            description: 'true to replace every occurrence (otherwise the match must be unique).',
          },
        },
        required: ['relative_path', 'old_string', 'new_string'],
      },
      riskClass: TOOL_RISK_CLASSES.WRITE,
      handler: (args, { workspaceRoot, outsideRoots, knowledgePaths, onWritten }) =>
        fsService.runEditFileTool(args, workspaceRoot, { outsideRoots, knowledgePaths, onWritten }),
    },
    {
      name: 'apply_patch',
      // Descriptor (#1008): see tool-descriptor.js.
      category: TOOL_CATEGORIES.WRITE,
      configGroup: CONFIG_TOOL_GROUPS.WRITE,
      display: { key: 'tools.line.applyPatch', target: TOOL_LINE_TARGETS.WRITTEN_PATH },
      preview: TOOL_PREVIEW_KINDS.DIFF,
      fileEvents: TOOL_FILE_EVENTS.WRITE,
      // A patch that cannot be read comes back as `{ error }`, which the planner
      // turns into the refusal; mapping over it would end in a TypeError.
      targets: (args) => {
        const targets = fsService.listApplyPatchTargets(args);
        return Array.isArray(targets) ? targets.map((p) => ({ path: p, kind: 'file', access: 'write' })) : targets;
      },
      descriptionKey: 'tools.desc.apply_patch',
      // Ohne die Atomaritaets- und Rollback-Prosa (Issue #184): Sie aendert
      // die Wahl des Tools nicht und nicht die Form des Aufrufs. Was das
      // Modell dabei verliert, bekommt es im Fehlerfall zurueck — die Datei
      // ist dann unveraendert, und die Meldung sagt, welcher Schritt bzw.
      // Hunk gescheitert ist. Der Preis ist hoechstens eine zusaetzliche
      // Runde, nicht eine falsche Antwort.
      //
      // Stehen bleibt, was das Modell *vorher* wissen muss: die zwei Modi,
      // der Verweis auf edit_file und die drei Dinge, die apply_patch nicht
      // kann — sonst baut es einen Patch, den der Parser grundsaetzlich
      // ablehnt (fs-service.js:657/661).
      modelDescription:
        'Changes existing text files with several related edits in one call — either as a list ' +
        'of replacements (edits, all in the same file) or as a unified diff (patch, across several ' +
        'files). For a single replacement edit_file is simpler. apply_patch cannot create files ' +
        '(use write_file_text), delete them or rename them.',
      shortDescriptionKey: 'tools.short.apply_patch',
      parameters: {
        type: 'object',
        properties: {
          relative_path: {
            type: 'string',
            description: 'File path, e.g. "src/app.js". Only in edits mode; in patch mode the paths are in the diff.',
          },
          edits: {
            type: 'array',
            maxItems: 50,
            description:
              'Replacements in relative_path, applied in order — each step sees the result of the ' +
              'previous one. Cannot be combined with patch.',
            items: {
              type: 'object',
              properties: {
                old_string: {
                  type: 'string',
                  description: 'The exact text to replace; must be unique at the time this step runs.',
                },
                new_string: {
                  type: 'string',
                  description: 'The new text; an empty string deletes the passage.',
                },
                replace_all: {
                  type: 'boolean',
                  default: false,
                  description: 'true to replace every occurrence in this step.',
                },
              },
              required: ['old_string', 'new_string'],
            },
          },
          patch: {
            type: 'string',
            // Ohne die ausbuchstabierte Diff-Grammatik: Der Parser gibt sie im
            // Fehlerfall woertlich zurueck — Hunk-Kopf (fs-service.js:540),
            // Rumpfzeilen (:588), Dateikopf (:638/:696). Die Toleranz bei den
            // Zeilennummern bleibt, weil sie kein Fehler meldet: ohne sie
            // liest das Modell Dateien neu, die es nicht neu lesen muss (#184).
            // Since #771 the parser also reads a bare "@@", wrong hunk counts
            // and OpenAI's "*** Begin Patch" format, so the hunk grammar was
            // measured again and still left out: with the tolerance no patch
            // call failed either way (bench/tool-accuracy, 2026-10-06).
            description:
              'Unified diff as text: per file "--- old"/"+++ new", followed by "@@ …" hunks. The line ' +
              'numbers may be slightly off, the context must match exactly. Cannot be combined ' +
              'with edits.',
          },
        },
      },
      riskClass: TOOL_RISK_CLASSES.WRITE,
      handler: (args, { workspaceRoot, outsideRoots, knowledgePaths, onWritten }) =>
        fsService.runApplyPatchTool(args, workspaceRoot, { outsideRoots, knowledgePaths, onWritten }),
    },
    {
      name: 'run_python',
      // Descriptor (#1008): see tool-descriptor.js.
      category: TOOL_CATEGORIES.EXEC,
      configGroup: CONFIG_TOOL_GROUPS.EXEC,
      display: { key: 'tools.line.runPython', target: TOOL_LINE_TARGETS.CODE_LINES },
      preview: TOOL_PREVIEW_KINDS.CODE,
      approval: { warning: TOOL_APPROVAL_WARNINGS.PYTHON },
      execution: TOOL_EXECUTION_KINDS.PYTHON,
      // Hoechste Stufe im Berechtigungskonzept: ausgefuehrter Code umgeht die
      // Workspace-Grenze grundsaetzlich, weil nicht Snotra die Dateizugriffe
      // macht, sondern der Interpreter. `execute` ist weder sitzungs- noch
      // dauerhaft freigebbar (Konzept §6/§7) — es wird jedes Mal gefragt, und
      // die Freigabe-Karte zeigt den vollstaendigen Quelltext.
      riskClass: TOOL_RISK_CLASSES.EXECUTE,
      targets: () => [],
      isAvailable: () => pythonRunner?.isAvailable() === true,
      isAvailableInBaseKit: () => (typeof pythonRunner?.isAvailableInBaseKit === 'function'
        ? pythonRunner.isAvailableInBaseKit()
        : pythonRunner?.isAvailable()) === true,
      // Off by default; once on, the interpreter still has to be found (#773).
      setup: () => pythonRunner?.setupNeeded?.() || TOOL_SETUPS.PYTHON,
      descriptionKey: 'tools.desc.run_python',
      modelDescription:
        'Runs a Python 3 program and returns stdout, stderr and the exit code. The working '
        + 'directory is the open project folder, so open(\'data.csv\') works directly. Use this '
        + 'tool instead of calculating or guessing: analysing files, conversions, reshaping data, '
        + 'checking regular expressions or data formats. Every call is a fresh script — there is '
        + 'no state between two calls, and only the standard library is guaranteed to be present. '
        + 'No pip install. On macOS and Linux the program usually runs isolated: it can write only '
        + 'inside the project folder and a temporary directory, cannot read credential stores, and '
        + 'has no network unless you list the domains it needs in network_domains. What the sandbox '
        + 'refused is listed in stderr under <sandbox_blocked>, and the user sees the same list; when '
        + 'the run failed, a refused write or read is put to the user, and if they allow it the program runs a second time '
        + '(sandbox_decision in the result). Tell the user instead of working around a refusal. The result '
        + 'says whether the run was isolated.',
      shortDescriptionKey: 'tools.short.run_python',
      parameters: {
        type: 'object',
        properties: {
          code: {
            type: 'string',
            description:
              'The complete program. Print results with print() — the return value of the last '
              + 'expression is not shown.',
          },
          stdin: {
            type: 'string',
            description: 'Optional input made available to the program on standard input.',
          },
          argv: {
            type: 'array',
            description: 'Optional arguments; available to the program via sys.argv[1:].',
            items: { type: 'string' },
          },
          network_domains: NETWORK_DOMAINS_PARAMETER,
          timeout_ms: {
            type: 'integer',
            default: 10000,
            maximum: 120000,
            description: 'Time limit in milliseconds.',
          },
        },
        required: ['code'],
      },
      handler: async (args, { workspaceRoot, abortSignal, plan, onSandboxBlocked, sandboxGrants, onSandboxNetworkAsk } = {}) => {
        if (!pythonRunner) {
          return JSON.stringify({ error: 'Running Python is not available in this installation.' });
        }
        const result = await pythonRunner.run({
          code: args?.code,
          stdin: args?.stdin,
          argv: args?.argv,
          timeoutMs: args?.timeout_ms,
          cwd: workspaceRoot || undefined,
          workspaceRoot: workspaceRoot || undefined,
          networkDomains: resolveNetworkDomains(TOOL_EXECUTION_KINDS.PYTHON, args),
          sandboxDisabled: sandboxDisabledByPlan(plan),
          // The workspace's environment variables (#1560), as the card showed them.
          environment: environmentOfPlan(plan),
          sandboxGrants: sandboxGrants || null,
          onSandboxNetworkAsk: onSandboxNetworkAsk || null,
          abortSignal,
        });
        if ('error' in result) return JSON.stringify({ error: result.error });
        /** @type {Record<string, unknown>} */
        const out = {
          stdout: result.stdout,
          stderr: result.stderr,
          exit_code: result.exitCode,
          duration_ms: result.durationMs,
        };
        const sandbox = describeIsolationForModel(result.isolation);
        if (sandbox) out.sandbox = sandbox;
        // The model reads the refusals in stderr; the tool row gets the list (#792).
        if (result.sandboxBlocked) onSandboxBlocked?.(result.sandboxBlocked);
        if (result.timedOut) {
          out.timed_out = true;
          out.note = 'The program was stopped when the time limit ran out.';
        }
        if (result.aborted) {
          out.aborted = true;
          out.note = 'The program was cancelled.';
        }
        if (result.truncated) out.truncated = true;
        return JSON.stringify(out);
      },
    },
    {
      name: 'shell_execute',
      // Descriptor (#1008): see tool-descriptor.js.
      category: TOOL_CATEGORIES.EXEC,
      configGroup: CONFIG_TOOL_GROUPS.EXEC,
      display: { key: 'tools.line.shellExecute', target: TOOL_LINE_TARGETS.COMMAND },
      preview: TOOL_PREVIEW_KINDS.SHELL,
      approval: { verb: TOOL_APPROVAL_VERBS.SHELL, warning: TOOL_APPROVAL_WARNINGS.SHELL },
      execution: TOOL_EXECUTION_KINDS.SHELL,
      // Wie run_python die hoechste Stufe — und die weitreichendere: ein
      // Shell-Befehl kann alles, was der angemeldete Nutzer kann, und kennt
      // keine Workspace-Grenze. `execute` ist weder sitzungs- noch dauerhaft
      // freigebbar (Konzept §6/§7); die Karte zeigt Befehl, Shell und
      // Arbeitsordner (Issue #102). The one exception is a single exact
      // command line the user remembered for this workspace (#121) — a
      // command rule, never the class or the tool as a whole.
      riskClass: TOOL_RISK_CLASSES.EXECUTE,
      targets: () => [],
      isAvailable: () => shellRunner?.isAvailable() === true,
      isAvailableInBaseKit: () => (typeof shellRunner?.isAvailableInBaseKit === 'function'
        ? shellRunner.isAvailableInBaseKit()
        : shellRunner?.isAvailable()) === true,
      setup: () => shellRunner?.setupNeeded?.() || TOOL_SETUPS.SHELL,
      descriptionKey: 'tools.desc.shell_execute',
      modelDescription:
        'Runs a command in the operating system shell (macOS/Linux in the user\'s login shell, '
        + 'Windows in PowerShell or cmd.exe) and returns stdout, stderr and the exit code. That '
        + 'covers everything the user would do in a terminal: git status, npm run build, docker ps, '
        + 'an installed CLI tool. The working directory is the open project folder or a subfolder '
        + 'of it. One command per call and no state between two calls: a cd only takes effect '
        + 'within the same command (chain with && instead, or set cwd). Not interactive — there is '
        + 'no terminal, so waiting on a prompt runs into the time limit; use non-interactive flags '
        + 'and pass input via stdin. Background processes and servers meant to outlive the call are '
        + 'not possible. Recursive force-deletes, disk operations and rewriting git history are '
        + 'blocked. On macOS and Linux commands usually run isolated: writes only inside the project '
        + 'folder and a temporary directory (caches are redirected there), no access to credential '
        + 'stores, and no network except the domains listed in network_domains — pip and npm installs '
        + 'get their registry automatically. Programs the user has given an allowance in Settings '
        + '(Program allowances) get its domains, folders, token (such as GH_TOKEN for gh) and environment variables (such as TMPDIR) '
        + 'by themselves, but only when the command runs the program on its own: no chaining, pipes, $ or a VAR=value in front — '
        + 'a variable the program needs belongs on its allowance or in the workspace\'s environment variables, both set by the user. Its output may be redirected at the end '
        + 'of the line into a file of the project folder (> out.json, 2> out.err, 2>&1), which keeps a '
        + 'large output out of the conversation; read or process the file afterwards. A helper script with an allowance '
        + '(such as a skill script that starts several of those programs) gets it the same way, run as '
        + '<interpreter> <script> [arguments] or on its own, and everything it starts shares it. What the sandbox refused — a write, a read of a protected '
        + 'location, a connection — is listed in stderr under <sandbox_blocked>, and the user sees the same list. '
        + 'For a refused write or read in a run that failed the user is asked right away; if they allow it, the command runs a second '
        + 'time and sandbox_decision in the result says so. Do not work around a refusal with another location, '
        + 'tool, environment variable or setting: tell the user what was blocked. A host the task needs may go '
        + 'into network_domains of a new call. On macOS Google Chrome and the other browser apps cannot run in the '
        + 'sandbox; chrome-headless-shell (Playwright keeps it under ~/Library/Caches/ms-playwright, Puppeteer under '
        + '~/.cache/puppeteer) can, for files in the project folder and without network: MAC_CHROMIUM_TMPDIR="$TMPDIR" '
        + '<it> --no-sandbox --use-mock-keychain --user-data-dir="$TMPDIR/chrome" --screenshot=out.png or '
        + '--print-to-pdf=out.pdf file://<absolute path>. The result says whether the '
        + 'run was isolated and whether an allowance applied. Every run needs the user\'s approval, '
        + 'unless the user has allowed exactly this command line for the project folder.',
      shortDescriptionKey: 'tools.short.shell_execute',
      parameters: {
        type: 'object',
        properties: {
          command: {
            type: 'string',
            description:
              'The complete command line exactly as it would be typed in a terminal, e.g. '
              + '"git status --short". Chain several steps with &&.',
          },
          cwd: {
            type: 'string',
            description:
              'Optional subfolder to use as the working directory (e.g. "frontend"). '
              + 'Without it the command runs in the project folder.',
          },
          stdin: {
            type: 'string',
            description: 'Optional input made available to the command on standard input.',
          },
          network_domains: NETWORK_DOMAINS_PARAMETER,
          timeout_ms: {
            type: 'integer',
            default: 30000,
            maximum: 300000,
            description: 'Time limit in milliseconds.',
          },
        },
        required: ['command'],
      },
      handler: async (args, { workspaceRoot, abortSignal, plan, onSandboxBlocked, sandboxGrants, onSandboxNetworkAsk } = {}) => {
        if (!shellRunner) {
          return JSON.stringify({ error: 'Running shell commands is not available in this installation.' });
        }
        // Doppelt geprueft: der Planer lehnt gesperrte Wirkungen schon vor der
        // Freigabekarte ab, hier faengt es jeden Weg ohne Planer ab.
        const guard = checkShellCommand(args?.command);
        if (guard.blocked) return JSON.stringify({ error: guard.reason, blocked: true });
        const relativeCwd = typeof args?.cwd === 'string' ? args.cwd.trim() : '';
        const resolved = await fsService.resolveToolPath(workspaceRoot, relativeCwd);
        if (resolved.error) return JSON.stringify({ error: resolved.error });
        // A program allowance (#408) comes only from the approved plan: the
        // line starts with the allowed file's absolute path, and the run gets
        // the allowance's domains, folders and trustd — what the card named.
        const allowance = plan?.sandbox?.allowance || null;
        const result = await shellRunner.run({
          command: allowance?.command || args?.command,
          stdin: args?.stdin,
          timeoutMs: args?.timeout_ms,
          cwd: resolved.absPath,
          workspaceRoot: workspaceRoot || undefined,
          networkDomains: resolveRunDomains(TOOL_EXECUTION_KINDS.SHELL, args, allowance),
          programAllowance: allowance
            ? {
              writePaths: allowance.writePaths,
              // What it may read outside the open folder (#1538). Dropped here
              // until #1549, so no allowance ever opened a protected read.
              readPaths: Array.isArray(allowance.readPaths) ? allowance.readPaths : [],
              trustd: allowance.trustd === true,
              // Names and ids of its credentials (#1262); the runner reads the values.
              path: allowance.path,
              root: plan?.sandbox?.root || null,
              credentials: Array.isArray(allowance.credentials) ? allowance.credentials : [],
              // Its plain variables (#1554), as the card showed them.
              variables: Array.isArray(allowance.variables) ? allowance.variables : [],
              // A helper script (#1418): what it starts may be gh or glab.
              ...(allowance.script ? { script: true } : {}),
            }
            : null,
          sandboxDisabled: sandboxDisabledByPlan(plan),
          // The workspace's environment variables (#1560), as the card showed them.
          environment: environmentOfPlan(plan),
          sandboxGrants: sandboxGrants || null,
          onSandboxNetworkAsk: onSandboxNetworkAsk || null,
          abortSignal,
        });
        if ('error' in result) {
          return JSON.stringify(result.blocked ? { error: result.error, blocked: true } : { error: result.error });
        }
        /** @type {Record<string, unknown>} */
        const out = {
          stdout: result.stdout,
          stderr: result.stderr,
          exit_code: result.exitCode,
          duration_ms: result.durationMs,
          // Womit der Befehl lief, gehoert ins Ergebnis: das Modell soll
          // Syntaxfehler der falschen Shell zuordnen koennen (Issue #102).
          shell: result.shell,
          cwd: relativeCwd || '.',
        };
        const sandbox = describeIsolationForModel(result.isolation, plan?.sandbox, result.credentials);
        if (sandbox) out.sandbox = sandbox;
        // The model reads the refusals in stderr; the tool row gets the list (#792).
        if (result.sandboxBlocked) onSandboxBlocked?.(result.sandboxBlocked);
        if (result.timedOut) {
          out.timed_out = true;
          out.note = 'The command was stopped when the time limit ran out.';
        }
        if (result.aborted) {
          out.aborted = true;
          out.note = 'The command was cancelled.';
        }
        if (result.truncated) out.truncated = true;
        return JSON.stringify(out);
      },
    },
    {
      name: 'web_search',
      // Descriptor (#1008): see tool-descriptor.js.
      category: TOOL_CATEGORIES.OTHER,
      configGroup: CONFIG_TOOL_GROUPS.WEB,
      display: { key: 'tools.line.webSearch', target: TOOL_LINE_TARGETS.QUERY },
      externalService: TOOL_EXTERNAL_SERVICES.WEB_SEARCH,
      // Which search provider that is right now (#1470).
      /** @param {{ webSearchProvider?: string | null }} [where] */
      serviceName: ({ webSearchProvider } = {}) => (typeof webSearch?.providerName === 'function' ? webSearch.providerName(webSearchProvider) : ''),
      setupPage: 'tools',
      // Erstes Tool, das den Rechner verlaesst: Klasse 'external'. Damit fragt
      // die Policy im Modus „Intelligent" vor jeder Suche nach (Issue #66) —
      // die Suchanfrage selbst ist der Inhalt, der nach draussen geht.
      riskClass: TOOL_RISK_CLASSES.EXTERNAL,
      // Eine Internetsuche hat keinen Bezugspunkt im Dateisystem (Issue #96).
      requiresWorkspace: false,
      targets: () => [],
      /** @param {{ webSearchProvider?: string | null }} [where] */
      isAvailable: ({ webSearchProvider } = {}) => webSearch?.isConfigured(webSearchProvider) === true,
      setup: TOOL_SETUPS.WEB_SEARCH,
      descriptionKey: 'tools.desc.web_search',
      modelDescription:
        'Searches the web and returns a compact list of hits (title, URL, short excerpt, date '
        + 'where available) — not whole pages. Use it for anything more recent than your knowledge '
        + 'cut-off or anything you are asked to back up: versions, prices, news, error messages, '
        + 'standards. The query leaves the machine and goes to an external search service.',
      shortDescriptionKey: 'tools.short.web_search',
      parameters: {
        type: 'object',
        properties: {
          query: {
            type: 'string',
            maxLength: 400,
            description: 'Search query in natural language or as keywords.',
          },
          max_results: {
            type: 'integer',
            default: 5,
            maximum: 10,
            description: 'Maximum number of hits.',
          },
          language: {
            type: 'string',
            description:
              'Optional language hint for the search, e.g. "de" or "en". Without it the search service decides.',
          },
        },
        required: ['query'],
      },
      handler: async (args, { abortSignal, locale, webSearchProvider } = {}) => {
        if (!webSearch) {
          return JSON.stringify({ error: 'Web search is not available in this installation.' });
        }
        const result = await webSearch.search({
          query: args?.query,
          maxResults: args?.max_results,
          language: args?.language,
          ...(webSearchProvider ? { provider: webSearchProvider } : {}),
          abortSignal,
        });
        if (!result?.ok) {
          // Die Meldung geht ans Modell und ist englisch (#276); eine darin
          // zitierte Einstellungsseite folgt der Oberflaeche (#294).
          return JSON.stringify({ error: fillUiQuotes(normalizeLocale(locale), result?.error || 'The search failed.') });
        }
        // Keine Treffer ist ein gueltiges Ergebnis, kein Fehler — das Modell
        // soll die Anfrage umformulieren duerfen, statt abzubrechen.
        /** @type {Record<string, unknown>} */
        const out = { query: result.query, count: result.results.length, results: result.results };
        if (result.answer) out.answer = result.answer;
        return JSON.stringify(out);
      },
    },
    {
      name: 'fetch_url',
      // Descriptor (#1008): see tool-descriptor.js.
      category: TOOL_CATEGORIES.OTHER,
      configGroup: CONFIG_TOOL_GROUPS.WEB,
      display: { key: 'tools.line.fetchUrl', target: TOOL_LINE_TARGETS.HOST },
      externalService: TOOL_EXTERNAL_SERVICES.FETCH_URL,
      // Wie web_search eine Klasse 'external': der Abruf verlaesst den Rechner,
      // und der gelesene Text kommt von einem Fremden (Issue #95).
      riskClass: TOOL_RISK_CLASSES.EXTERNAL,
      // Eine Webadresse hat keinen Bezugspunkt im Dateisystem (Issue #96).
      requiresWorkspace: false,
      targets: () => [],
      isAvailable: () => urlFetch !== null,
      descriptionKey: 'tools.desc.fetch_url',
      modelDescription:
        'Fetches exactly one http(s) address and returns the readable text of the page as '
        + 'Markdown-like prose, truncated to the requested length. Meant as a companion to '
        + 'web_search: find the address there, read the page in one piece here. Local and private '
        + 'addresses are rejected, as is anything that is not text (PDF, images, downloads). The '
        + 'request leaves the machine.',
      shortDescriptionKey: 'tools.short.fetch_url',
      parameters: {
        type: 'object',
        properties: {
          url: {
            type: 'string',
            description: 'Complete http or https address, e.g. "https://example.org/changelog".',
          },
          max_characters: {
            type: 'integer',
            default: 20000,
            maximum: 100000,
            description: 'Maximum number of characters in the returned text.',
          },
        },
        required: ['url'],
      },
      handler: async (args, { abortSignal } = {}) => {
        if (!urlFetch) {
          return JSON.stringify({ error: 'Fetching web pages is not available in this installation.' });
        }
        const result = await urlFetch.fetchUrl({
          url: args?.url,
          maxCharacters: args?.max_characters,
          abortSignal,
        });
        if (!result?.ok) {
          return JSON.stringify({ error: result?.error || 'The page could not be read.' });
        }
        /** @type {Record<string, unknown>} */
        const out = { url: result.url, text: result.text };
        if (result.title) out.title = result.title;
        if (result.truncated) out.truncated = true;
        return JSON.stringify(out);
      },
    },
    createGenerateImageTool({ fsService, imageGeneration }),
    createViewImageTool({ fsService, imageProcessing, imageStore }),
    {
      name: 'remember',
      // Descriptor (#1008): see tool-descriptor.js.
      category: TOOL_CATEGORIES.WRITE,
      configGroup: CONFIG_TOOL_GROUPS.WRITE,
      display: { key: 'tools.line.remember', target: TOOL_LINE_TARGETS.MEMORY_SCOPE },
      preview: TOOL_PREVIEW_KINDS.MEMORY,
      // A write, and one that goes along with every later request: the card
      // asks in every mode (#1276), see `knowledgeWrite`.
      riskClass: TOOL_RISK_CLASSES.WRITE,
      // The global level needs no open folder; without one the writer refuses
      // only `workspace` and `team` (#166, #1276).
      requiresWorkspace: false,
      // The model names no path: it picks a kind and a reader, and where they
      // point only the knowledge writer decides. Nothing for the path check.
      targets: () => [],
      pathlessWrite: true,
      // A knowledge file (#1276, #1319): a card in every mode, never covered by
      // a stored allowance, showing what the writer will do.
      knowledgeWrite: true,
      /** @param {any} args @param {{ workspaceRoot?: string|null }} [context] */
      describeKnowledge: (args, { workspaceRoot } = {}) => (knowledgeWriter
        ? knowledgeWriter.describe(rememberRequest(args, workspaceRoot))
        : null),
      isAvailable: () => memory !== null || knowledgeWriter !== null,
      descriptionKey: 'tools.desc.remember',
      // Who reads it is the user's call, not the model's (#416): the question
      // is stated here, since the skill is loaded only when the model decides to.
      // Kept short: the schema goes along with every request, and a local
      // model's budget is small (#1276). The details are in `snotra-memory`.
      modelDescription:
        'Remembers something for every later conversation. kind: "fact" (true or false), "rule" (can be '
        + 'followed or broken; phrase it "When …, …" and give a topic and a description) or "instruction" (a '
        + 'procedure: the whole skill in body, with topic and description). scope = who reads it: '
        + '"user" (only the user, every folder), "workspace" (Snotra in this folder), "team" (every tool here, '
        + 'via AGENTS.md). Ask the user who should read it before the call, unless they said so or no folder is '
        + 'open. A rule without text changes its file: description/always, replaces removes an entry, remove the '
        + 'file. Never passwords or keys. Load the skill "snotra-memory" before first use.',
      shortDescriptionKey: 'tools.short.remember',
      parameters: {
        type: 'object',
        properties: {
          kind: {
            type: 'string',
            enum: [KNOWLEDGE_KINDS.FACT, KNOWLEDGE_KINDS.RULE, KNOWLEDGE_KINDS.INSTRUCTION],
            description: 'What it is: steps, followed-or-broken, true-or-false. Store nothing only true now.',
          },
          scope: {
            type: 'string',
            enum: [KNOWLEDGE_READERS.USER, KNOWLEDGE_READERS.WORKSPACE, KNOWLEDGE_READERS.TEAM],
            description: 'Who reads it, as the user chose — ask them before the call.',
          },
          text: {
            type: 'string',
            maxLength: MAX_MEMORY_ENTRY_CHARS,
            description: 'One thought, understandable without this conversation; a rule as "When …, …".',
          },
          topic: { type: 'string', description: 'rule: the rules file name (a-z, 0-9, -); instruction: the skill name.' },
          body: { type: 'string', maxLength: MAX_SKILL_BODY_CHARS, description: 'instruction: the whole skill as it should read — it replaces the version before it.' },
          description: { type: 'string', maxLength: RULE_LIMITS.DESCRIPTION_CHARS, description: 'rule: when the file applies; required for a new file, changes an existing one.' },
          always: { type: 'boolean', description: 'rule: it applies in every turn; for an existing file, give it only to change it.' },
          remove: { type: 'boolean', description: 'rule, without text: removes the whole rules file named by topic.' },
          origin: {
            type: 'string',
            enum: ['requested', 'self'],
            description: 'Truthfully: "requested" when the user asked for it, otherwise "self".',
          },
          replaces: { type: 'string', description: 'Optional: exact text of an entry at this level that this one replaces; a rule without text removes it.' },
          replaces_in: { type: 'string', description: 'With replaces: "memory", "agents" or a rules file topic.' },
        },
        // `text` for a fact or a rule, `body` for a procedure: the writer checks which.
        required: ['kind', 'scope', 'origin'],
      },
      handler: async (args, { workspaceRoot } = {}) => {
        const request = rememberRequest(args, workspaceRoot);
        // Without a writer — an installation or a test with the memory port
        // alone — a fact for the user or the folder still goes into memory.
        /** @type {Pick<import('../ports/knowledge-writer-port').KnowledgeWriterPort, 'write'>|null} */
        const writer = knowledgeWriter || (memory && request.kind === KNOWLEDGE_KINDS.FACT
          && (request.scope === KNOWLEDGE_READERS.USER || request.scope === KNOWLEDGE_READERS.WORKSPACE)
          ? { write: async () => ({ kind: request.kind, ...(await memory.remember({ scope: request.scope, text: request.text, origin: request.origin, workspaceRoot: request.workspaceRoot })) }) }
          : null);
        if (!writer) {
          return JSON.stringify({ error: 'Remembering is not available in this installation.' });
        }
        try {
          const saved = await writer.write(request);
          // A rules file changed or removed without a new entry (#1495): say what happened, not "remembered".
          if (saved.operation && saved.operation !== KNOWLEDGE_OPERATIONS.ADD) {
            return JSON.stringify({
              ok: true,
              kind: saved.kind,
              scope: saved.scope,
              file: saved.file,
              changed: saved.operation,
              ...(saved.text ? { removed_entry: saved.text } : {}),
            });
          }
          const hints = knowledgeHints({ kind: request.kind, text: request.text }).map((id) => KNOWLEDGE_HINT_SENTENCES[id]);
          // The file goes back with the result, so that the chat says *where*
          // it went — that is the difference between this folder and all.
          return JSON.stringify({
            ok: true,
            kind: saved.kind,
            scope: saved.scope,
            file: saved.file,
            remembered: saved.text,
            ...(saved.replaced ? { replaced: saved.replaced } : {}),
            // Hints, never refusals (#1277): the model may re-sort with replaces.
            ...(hints.length > 0 ? { hints } : {}),
          });
        } catch (error) {
          return JSON.stringify({ error: error?.message || 'The entry could not be saved.' });
        }
      },
    },
    {
      name: 'search_manual',
      // Descriptor (#1008): see tool-descriptor.js.
      category: TOOL_CATEGORIES.MANUAL,
      configGroup: CONFIG_TOOL_GROUPS.READ,
      display: { key: 'tools.line.searchManual', target: TOOL_LINE_TARGETS.QUERY },
      // Reads the manual that ships with the app — no file of the user, no
      // network, nothing that changes: `read`, and so never a card (#947).
      riskClass: TOOL_RISK_CLASSES.READ,
      requiresWorkspace: false,
      targets: () => [],
      isAvailable: () => Boolean(manual?.isAvailable()),
      descriptionKey: 'tools.desc.search_manual',
      modelDescription:
        'Searches Snotra\'s own user manual — the one that ships with this app version — and returns '
        + 'the best pages with the section the words were found in, an excerpt and the page\'s address '
        + 'on docs.snotra-ai.dev. Use it for questions about Snotra itself that need more than an '
        + 'overview: the steps to do something, where a setting is and what it does, what a dialog '
        + 'or card means, why something does not work. Search with the words the manual would use '
        + '(the names of menus and settings); every word has to occur on a page. Then read the best '
        + 'hit with read_manual_page instead of answering from the excerpt, and give the user the link — '
        + 'in Snotra a click on it opens that page of the bundled manual.',
      shortDescriptionKey: 'tools.short.search_manual',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'A few words, as the manual would say them.' },
          locale: {
            type: 'string',
            enum: [...LOCALES],
            description: 'Language of the manual. Defaults to the language of the app.',
          },
          limit: {
            type: 'integer',
            minimum: 1,
            maximum: MAX_MANUAL_SEARCH_RESULTS,
            description: `How many pages, at most (default ${DEFAULT_MANUAL_SEARCH_RESULTS}).`,
          },
        },
        required: ['query'],
      },
      handler: async (args, { locale } = {}) => {
        if (!manual?.isAvailable()) {
          return JSON.stringify({ error: 'The manual is not part of this installation.' });
        }
        try {
          return JSON.stringify(manual.search({ query: args.query, locale: args.locale ?? locale, limit: args.limit }));
        } catch (error) {
          return JSON.stringify({ error: error?.message || 'The manual could not be searched.' });
        }
      },
    },
    {
      name: 'read_manual_page',
      // Descriptor (#1008): see tool-descriptor.js.
      category: TOOL_CATEGORIES.MANUAL,
      configGroup: CONFIG_TOOL_GROUPS.READ,
      display: { key: 'tools.line.readManualPage', target: TOOL_LINE_TARGETS.MANUAL_PAGE },
      riskClass: TOOL_RISK_CLASSES.READ,
      requiresWorkspace: false,
      targets: () => [],
      isAvailable: () => Boolean(manual?.isAvailable()),
      descriptionKey: 'tools.desc.read_manual_page',
      modelDescription:
        'Reads a page of Snotra\'s own user manual as Markdown — the whole page, or with `anchor` only '
        + 'that section and what is below it. Take `slug` and `anchor` from search_manual; the page\'s '
        + 'address on docs.snotra-ai.dev works as `slug` too. Links in the page are addresses on '
        + 'docs.snotra-ai.dev, screenshots appear as their description. A long page comes back cut, '
        + 'with `truncated` and the list of its sections — then read the section you need. Answer '
        + 'from what the page says, use the menu paths as it writes them, and link the page.',
      shortDescriptionKey: 'tools.short.read_manual_page',
      parameters: {
        type: 'object',
        properties: {
          slug: { type: 'string', description: 'The page, e.g. "safety/sandbox", as search_manual names it.' },
          anchor: { type: 'string', description: 'A section of the page, as search_manual names it. Optional.' },
          locale: {
            type: 'string',
            enum: [...LOCALES],
            description: 'Language of the manual. Defaults to the language of the app.',
          },
        },
        required: ['slug'],
      },
      handler: async (args, { locale } = {}) => {
        if (!manual?.isAvailable()) {
          return JSON.stringify({ error: 'The manual is not part of this installation.' });
        }
        try {
          return JSON.stringify(manual.read({ slug: args.slug, anchor: args.anchor, locale: args.locale ?? locale }));
        } catch (error) {
          return JSON.stringify({ error: error?.message || 'The manual page could not be read.' });
        }
      },
    },
    {
      name: 'list_release_notes',
      // Descriptor (#1008): see tool-descriptor.js.
      category: TOOL_CATEGORIES.OTHER,
      configGroup: CONFIG_TOOL_GROUPS.READ,
      display: { key: 'tools.line.listReleaseNotes', target: TOOL_LINE_TARGETS.NONE },
      // Asks GitHub for the public release list — the request of the update
      // check, to the same host, with nothing of the user's in it — and
      // changes nothing: `read`, and so never a card (#1191).
      riskClass: TOOL_RISK_CLASSES.READ,
      requiresWorkspace: false,
      targets: () => [],
      isAvailable: () => Boolean(releaseNotes),
      descriptionKey: 'tools.desc.list_release_notes',
      modelDescription:
        'Reads what the releases of Snotra changed for the user: per version its number, date, link and '
        + 'the notes written for the user, in the language of the app. Use it for every question about '
        + 'versions or changes — "what has changed since 1.24.0?", "what is new in my version?", '
        + '"is there a newer version and what does it bring?", "when did Snotra learn X?" — and answer from '
        + 'what it returns, never from memory. `from` is exclusive, `to` inclusive. Without `to` it is the '
        + 'installed version (`installedVersion` in the result); "latest" is the newest release. Without '
        + '`from` only the release `to` itself comes back. Group the answer (new, better, fixed), name '
        + 'the version numbers, and link the manual page where a feature is described. Releases listed '
        + 'under `versionsWithoutUserNotes` have no notes for users: say so, do not invent changes. '
        + 'An `error` means the history could not be read (offline): tell the user, do not guess. '
        + 'The request goes to GitHub and carries nothing of the conversation.',
      shortDescriptionKey: 'tools.short.list_release_notes',
      parameters: {
        type: 'object',
        properties: {
          from: {
            type: 'string',
            description: 'Version after which to list, exclusive, e.g. "1.24.0". Optional.',
          },
          to: {
            type: 'string',
            description: 'Last version to list, inclusive, e.g. "1.27.1", or "latest". Defaults to the installed version.',
          },
          locale: {
            type: 'string',
            enum: [...LOCALES],
            description: 'Language of the notes. Defaults to the language of the app.',
          },
        },
        required: [],
      },
      handler: async (args, { locale } = {}) => {
        if (!releaseNotes) return JSON.stringify({ error: 'The release history is not available.' });
        try {
          return JSON.stringify(await releaseNotes.read({ from: args.from, to: args.to, locale: args.locale ?? locale }));
        } catch (error) {
          return JSON.stringify({ error: error?.message || 'The release history could not be read.' });
        }
      },
    },
    createSearchChatsTool({ chats }),
    createReadChatsTool({ chats }),
    {
      name: GET_CONFIGURATION_TOOL,
      // Descriptor (#1008): see tool-descriptor.js.
      category: TOOL_CATEGORIES.OTHER,
      configGroup: CONFIG_TOOL_GROUPS.READ,
      display: { key: 'tools.line.getConfiguration', target: TOOL_LINE_TARGETS.NONE },
      // Reads Snotra's own settings, no file and nothing outside: `read`
      // (#773). It changes nothing — switching stays with the user.
      riskClass: TOOL_RISK_CLASSES.READ,
      requiresWorkspace: false,
      targets: () => [],
      isAvailable: () => configuration !== null,
      descriptionKey: 'tools.desc.get_configuration',
      modelDescription:
        'Reads which skills and tools this chat has: every skill with its state (on/off) and a '
        + 'short description, the tools that are on, and the tools that are off with the reason '
        + 'and the settings page that changes it. Call it before you tell the user that something '
        + 'is not possible or not available, when something fails, or when the user asks what is '
        + 'switched on — a tool that is off is missing from your list, so its absence does not mean '
        + 'Snotra cannot do it. The tool list of the current request is authoritative: an earlier '
        + 'result may be outdated once the user changed a setting, so call it again rather than '
        + 'relying on it. It cannot switch anything; only the user can.',
      shortDescriptionKey: 'tools.short.get_configuration',
      parameters: { type: 'object', properties: {} },
      handler: async (_args, { workspaceRoot, skillRoots, configOverrides = null, disabledNames = [] } = {}) => {
        if (!configuration) {
          return JSON.stringify({ error: 'The configuration cannot be read in this installation.' });
        }
        try {
          // Skills on in this run — the settings' plus those invoked with
          // "/name" — so a chat-only skill is reported as on (#124); what
          // this chat switched on a card comes with it (#774).
          const chatSkillNames = Array.isArray(skillRoots) ? skillRoots.map((entry) => entry?.name) : [];
          return JSON.stringify(await configuration.describeForModel({
            workspaceRoot,
            chatSkillNames,
            overrides: configOverrides,
            // Whether the answer may point to a proposal: not when its tool is off.
            canPropose: !(Array.isArray(disabledNames) && disabledNames.includes(PROPOSE_CONFIG_CHANGE_TOOL)),
          }));
        } catch (error) {
          return JSON.stringify({ error: error?.message || 'The configuration could not be read.' });
        }
      },
    },
    {
      name: PROPOSE_CONFIG_CHANGE_TOOL,
      // Descriptor (#1008): see tool-descriptor.js.
      category: TOOL_CATEGORIES.OTHER,
      configGroup: CONFIG_TOOL_GROUPS.READ,
      display: { key: 'tools.line.proposeConfig', target: TOOL_LINE_TARGETS.CONFIG_PROPOSAL },
      // The call itself changes nothing: it puts a card in front of the user,
      // and only the click switches — for this chat (#774), or for the
      // workspace where the thing is off in it (#1684). The card is the
      // approval, so the class is `read` and no second card asks first.
      riskClass: TOOL_RISK_CLASSES.READ,
      requiresWorkspace: false,
      targets: () => [],
      isAvailable: () => configuration !== null,
      descriptionKey: 'tools.desc.propose_config_change',
      modelDescription:
        'Asks the user to switch a skill or tool on or off for this chat only. The user sees a card '
        + 'with what the skill or tool does and decides; you never switch anything yourself. Use it '
        + 'when a skill or tool that is off (see get_configuration) would clearly help with what the '
        + 'user asked, or when one that is on stands in the way of it. What get_configuration reports '
        + 'as off in this workspace — a tool, a skill or an MCP server — you can ask for as well: the '
        + 'card then offers to switch it on for the workspace. Give the name exactly as '
        + 'get_configuration lists it, and one sentence of reason addressed to the user. Accepted, '
        + 'the change applies from your next step on; declined, carry on without it and do not '
        + 'propose the same change again in this chat. A tool that still needs setting up (a key, a '
        + 'program) cannot be switched on this way — point the user to its settings page instead.',
      shortDescriptionKey: 'tools.short.propose_config_change',
      parameters: {
        type: 'object',
        properties: {
          kind: { type: 'string', enum: Object.values(CONFIG_PROPOSAL_KINDS), description: 'skill or tool; mcp_server only for a server that is off in this workspace' },
          name: { type: 'string', description: 'The skill, tool or MCP server, as get_configuration names it.' },
          enable: { type: 'boolean', description: 'true to switch it on, false to switch it off' },
          reason: {
            type: 'string',
            maxLength: MAX_PROPOSAL_REASON_CHARS,
            description: 'One sentence for the user: why this chat needs the change.',
          },
        },
        required: ['kind', 'name', 'enable', 'reason'],
      },
      // The chat engine answers the call: it needs the chat, the card and the
      // run's tool list, none of which a handler has. Reached only where no
      // engine stands in between.
      handler: async () => JSON.stringify({ error: 'A change can only be proposed in a chat.' }),
    },
    {
      name: DELEGATE_TASK_TOOL,
      // Descriptor (#1008): see tool-descriptor.js.
      category: TOOL_CATEGORIES.OTHER,
      configGroup: CONFIG_TOOL_GROUPS.OTHER,
      display: { key: 'tools.line.delegateTask', target: TOOL_LINE_TARGETS.TASK_TITLE },
      // Starting a sub-agent touches nothing by itself (#264): every step it
      // takes goes through the chat's policy as its own call, with its own
      // card where one is due. So the start itself asks nothing.
      riskClass: TOOL_RISK_CLASSES.READ,
      requiresWorkspace: false,
      targets: () => [],
      descriptionKey: 'tools.desc.delegate_task',
      modelDescription:
        'Hands a self-contained job to a sub-agent and returns only its final answer. The sub-agent '
        + 'works in the same folder with the same tools and permissions as you, but it does not see '
        + 'this conversation: the prompt has to say everything it needs — the goal, the files or '
        + 'places to look at, what to leave alone, and what its answer should contain. Use it for '
        + 'broad work whose intermediate results you do not need yourself — searching many files, '
        + 'reading a dozen documents to find the relevant one, collecting facts from several pages — '
        + 'so that their output stays out of this conversation. Do not use it for a single read or '
        + 'a quick question, and not for a change the user should follow step by step. Several '
        + 'delegate_task calls in one answer run at the same time, '
        + `${DELEGATED_TASK_LIMITS.PARALLEL} at most, the rest as soon as one ends — so split `
        + 'independent work into separate tasks and ask for them together; work that needs another '
        + 'task\'s result goes into a later answer. With background set, a long task runs on while the '
        + 'conversation goes on, and its answer comes back later. A sub-agent cannot start tasks of its own. Its answer is cut to '
        + `${DELEGATED_TASK_LIMITS.RESULT_CHARS} characters, so ask for a concise result.`,
      shortDescriptionKey: 'tools.short.delegate_task',
      parameters: {
        type: 'object',
        properties: {
          title: {
            type: 'string',
            maxLength: DELEGATED_TASK_LIMITS.TITLE_CHARS,
            description: 'A short name for the task, shown to the user, e.g. "Find calls of fetch_url without a timeout".',
          },
          prompt: {
            type: 'string',
            maxLength: DELEGATED_TASK_LIMITS.PROMPT_CHARS,
            description: 'The complete job for the sub-agent, including what its answer should contain.',
          },
          background: {
            type: 'boolean',
            description: 'Optional: true runs the task in the background. The call then returns at once, the '
              + 'user can go on chatting, and the answer arrives later as a message of its own. Use it for '
              + 'long jobs whose result is not needed for your next reply; leave it out when you need the '
              + 'answer to go on.',
          },
        },
        required: ['title', 'prompt'],
      },
      // The models the user allowed a task to pick (#1477), as an enum; the
      // parameter is not there at all while they allowed none.
      /** @param {{ delegateModels?: unknown }} [context] */
      parametersFor: ({ delegateModels } = {}) => {
        const names = Array.isArray(delegateModels)
          ? [...new Set(delegateModels.filter((name) => typeof name === 'string' && name))]
          : [];
        return {
          type: 'object',
          properties: {
            title: {
              type: 'string',
              maxLength: DELEGATED_TASK_LIMITS.TITLE_CHARS,
              description: 'A short name for the task, shown to the user, e.g. "Find calls of fetch_url without a timeout".',
            },
            prompt: {
              type: 'string',
              maxLength: DELEGATED_TASK_LIMITS.PROMPT_CHARS,
              description: 'The complete job for the sub-agent, including what its answer should contain.',
            },
            background: {
              type: 'boolean',
              description: 'Optional: true runs the task in the background. The call then returns at once, the '
                + 'user can go on chatting, and the answer arrives later as a message of its own. Use it for '
                + 'long jobs whose result is not needed for your next reply; leave it out when you need the '
                + 'answer to go on.',
            },
            ...(names.length > 0
              ? {
                  model: {
                    type: 'string',
                    enum: names,
                    description: 'Optional: the model this task runs on. Leave it out to use the one the '
                      + 'user set for tasks. Pick a smaller model for simple searching and reading, a '
                      + 'stronger one for a task that needs careful judgement.',
                  },
                }
              : {}),
          },
          required: ['title', 'prompt'],
        };
      },
      // The chat engine runs the sub-agent: it needs the chat, its model and
      // its policy, none of which a handler has. Reached only where no engine
      // stands in between — or inside a sub-agent, which may not nest.
      handler: async () => JSON.stringify({ error: 'A task can only be delegated from a chat.' }),
    },
  ];
  // A built-in tool registers only with a complete descriptor (#1008): its
  // category, line, preview and card all come from it, nowhere else.
  const registry = createToolRegistry(builtIn.map(assertCompleteDescriptor));
  return registry;
}

module.exports = {
  createToolRegistry,
  createWorkspaceToolRegistry,
};
