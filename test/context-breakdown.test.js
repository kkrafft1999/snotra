// Aufschlüsselung des Kontextfensters (Issue #174).
//
// Die Anbieter liefern nur eine Gesamtzahl. Hier wird geprueft, dass die
// geschaetzte Verteilung darauf aufgeht und dass die Anzeige „echt" und
// „geschaetzt" nicht verwechseln kann.

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  CONTEXT_PART_GROUPS,
  CONTEXT_CONTENT_KINDS,
  charsPerTokenProfile,
  estimateTokensFromChars,
  createContextBreakdown,
  normalizeContextBreakdown,
  groupContextParts,
} = require('../src/shared/contracts/context-breakdown');

function part(overrides) {
  return {
    id: 'x',
    group: CONTEXT_PART_GROUPS.SYSTEM,
    label: 'Teil',
    chars: 400,
    contentKind: CONTEXT_CONTENT_KINDS.PROSE,
    ...overrides,
  };
}

test('JSON-Schemas zaehlen dichter als Fliesstext', () => {
  // Der Kern von Issue #169: „1 Token ≈ 4 Zeichen" macht Tool-Schemas um
  // Faktor zwei zu billig. 1000 Zeichen Schema muessen deutlich mehr Tokens
  // ergeben als 1000 Zeichen Prosa.
  const prose = estimateTokensFromChars(1000, CONTEXT_CONTENT_KINDS.PROSE);
  const json = estimateTokensFromChars(1000, CONTEXT_CONTENT_KINDS.JSON);
  assert.equal(prose, 250);
  assert.ok(json > prose * 1.5, `${json} sollte deutlich ueber ${prose} liegen`);
  assert.equal(estimateTokensFromChars(0, CONTEXT_CONTENT_KINDS.PROSE), 0);
  // Etwas ist nie nichts: eine Zeile mit Inhalt faellt nicht auf 0 Tokens.
  assert.equal(estimateTokensFromChars(1, CONTEXT_CONTENT_KINDS.PROSE), 1);
});

test('die Zeilen summieren sich exakt auf die echte Zahl des Anbieters', () => {
  const breakdown = createContextBreakdown({
    parts: [
      part({ id: 'a', chars: 1234 }),
      part({ id: 'b', chars: 777, contentKind: CONTEXT_CONTENT_KINDS.JSON }),
      part({ id: 'c', chars: 51 }),
    ],
    promptTokens: 9999,
  });

  assert.equal(breakdown.scaled, true);
  assert.equal(breakdown.promptTokens, 9999);
  assert.equal(breakdown.total, 9999);
  const sum = breakdown.parts.reduce((acc, row) => acc + row.tokens, 0);
  assert.equal(sum, 9999, 'Rundungsrest muss beim groessten Posten landen');
  const shares = breakdown.parts.reduce((acc, row) => acc + row.share, 0);
  assert.ok(Math.abs(shares - 1) < 1e-9);
});

test('ohne Usage des Anbieters bleiben die rohen Schaetzungen stehen', () => {
  const breakdown = createContextBreakdown({
    parts: [part({ chars: 800 })],
    promptTokens: 0,
  });
  assert.equal(breakdown.scaled, false);
  assert.equal(breakdown.promptTokens, 0);
  assert.equal(breakdown.total, 200);
  assert.equal(breakdown.parts[0].tokens, 200);
});

test('leere Bausteine fallen raus, statt Nullzeilen zu erzeugen', () => {
  const breakdown = createContextBreakdown({
    parts: [part({ id: 'leer', chars: 0 }), part({ id: 'voll', chars: 100 })],
    promptTokens: 50,
  });
  assert.deepEqual(breakdown.parts.map((row) => row.id), ['voll']);
});

test('normalizeContextBreakdown weist unbrauchbare Eingaben ab', () => {
  for (const input of [null, undefined, 42, {}, { parts: [] }, { parts: [{ tokens: 0 }] }]) {
    assert.equal(normalizeContextBreakdown(input), null, JSON.stringify(input));
  }
  // `scaled` ohne echte Zahl waere eine Luege — die Normalisierung dreht es zurueck.
  const faked = normalizeContextBreakdown({
    scaled: true,
    promptTokens: 0,
    estimatedTokens: 10,
    parts: [{ id: 'a', group: 'system', label: 'A', tokens: 10, chars: 40 }],
  });
  assert.equal(faked.scaled, false);
  assert.equal(faked.total, 10);
  assert.equal(faked.parts[0].share, 1);
});

test('Gruppen kommen in fester Folge, teuerste Zeile zuerst', () => {
  const breakdown = createContextBreakdown({
    parts: [
      part({ id: 'verlauf', group: CONTEXT_PART_GROUPS.HISTORY, chars: 100 }),
      part({ id: 'klein', group: CONTEXT_PART_GROUPS.SKILLS, chars: 100, skillName: 'klein' }),
      part({ id: 'gross', group: CONTEXT_PART_GROUPS.SKILLS, chars: 4000, skillName: 'gross' }),
      part({ id: 'system', group: CONTEXT_PART_GROUPS.SYSTEM, chars: 200 }),
    ],
    promptTokens: 1100,
  });

  const groups = groupContextParts(breakdown);
  assert.deepEqual(groups.map((g) => g.group), ['system', 'skills', 'history']);
  assert.deepEqual(groups[1].parts.map((row) => row.id), ['gross', 'klein']);
  assert.equal(groups[1].tokens, groups[1].parts[0].tokens + groups[1].parts[1].tokens);
  // Gruppen ohne Zeilen tauchen nicht auf.
  assert.ok(!groups.some((g) => g.group === 'tools'));
});

test('keine Zeile verschwindet, wenn der Anbieter eine winzige Zahl meldet', () => {
  // Ein lokaler Server meldete im Handlauf 11 Prompt-Tokens fuer einen Prompt
  // mit acht Bausteinen. Ohne Untergrenze runden sieben davon auf 0 und
  // fallen aus der Liste — samt der Skills, wegen derer man hinsieht.
  const parts = Array.from({ length: 8 }, (_, i) =>
    part({ id: `p${i}`, chars: i === 0 ? 40000 : 200 })
  );
  const breakdown = createContextBreakdown({ parts, promptTokens: 11 });

  assert.equal(breakdown.parts.length, 8);
  assert.ok(breakdown.parts.every((row) => row.tokens >= 1));
  assert.equal(breakdown.parts.reduce((sum, row) => sum + row.tokens, 0), 11);
});

/* ── Teiler je Anbieter (Issue #178) ───────────────────────────────────────── */

// Messung vom 2026-09-18 (gpt-tokenizer, o200k_base) ueber alle eingebauten
// Tool-Schemas dieses Repos. Die Zahl ist die Messlatte: Das o200k-Profil muss
// sie auf ~10 % genau treffen, sonst zeigt die Aufschluesselung wieder eine
// Tool-Zeile, an der man sich nicht orientieren kann.
const O200K_TOOL_SCHEMA_CHARS = 17210;
const O200K_TOOL_SCHEMA_TOKENS = 4154;

test('gleiche Zeichenzahl, je nach Tokenizer-Profil eine andere Schaetzung (#178)', () => {
  const chars = O200K_TOOL_SCHEMA_CHARS;
  const lokal = estimateTokensFromChars(chars, CONTEXT_CONTENT_KINDS.JSON, 'local');
  const openai = estimateTokensFromChars(chars, CONTEXT_CONTENT_KINDS.JSON, 'o200k');

  assert.ok(lokal > openai * 1.5, `${lokal} (lokal) muss deutlich ueber ${openai} (OpenAI) liegen`);
  // Ohne Profil bleibt es beim konservativen Standardprofil — genau das, was
  // alle Aufrufer ohne Anbieter-Kontext (Tests, Altlasten) erwarten duerfen.
  assert.equal(estimateTokensFromChars(chars, CONTEXT_CONTENT_KINDS.JSON), lokal);
  // An unknown name is no profile either; which providers have none is the
  // register's business (provider-capabilities.test.js).
  assert.equal(estimateTokensFromChars(chars, CONTEXT_CONTENT_KINDS.JSON, 'anthropic'), lokal);
  assert.deepEqual(charsPerTokenProfile('toString'), charsPerTokenProfile('local'));
});

test('die OpenAI-Schaetzung trifft die Tokenizer-Messung auf 10 % (#178)', () => {
  const geschaetzt = estimateTokensFromChars(
    O200K_TOOL_SCHEMA_CHARS,
    CONTEXT_CONTENT_KINDS.JSON,
    'o200k'
  );
  const abweichung = Math.abs(geschaetzt - O200K_TOOL_SCHEMA_TOKENS) / O200K_TOOL_SCHEMA_TOKENS;
  assert.ok(abweichung <= 0.1, `${geschaetzt} statt ${O200K_TOOL_SCHEMA_TOKENS} (${abweichung})`);

  // Der alte globale Teiler 2,3 lag um rund 80 % daneben — das ist der Fehler,
  // den Issue #178 behebt; er darf nicht unbemerkt zurueckkommen.
  const alt = estimateTokensFromChars(
    O200K_TOOL_SCHEMA_CHARS,
    CONTEXT_CONTENT_KINDS.JSON,
    'local'
  );
  assert.ok(alt / O200K_TOOL_SCHEMA_TOKENS > 1.5);
});

test('das Anbieter-Profil verschiebt Gewichte, nicht die Gesamtzahl (#178)', () => {
  const parts = [
    part({
      id: 'tools',
      group: CONTEXT_PART_GROUPS.TOOLS,
      chars: 17210,
      contentKind: CONTEXT_CONTENT_KINDS.JSON,
    }),
    part({
      id: 'verlauf',
      group: CONTEXT_PART_GROUPS.HISTORY,
      chars: 17210,
      contentKind: CONTEXT_CONTENT_KINDS.PROSE,
    }),
  ];
  const toolTokens = (breakdown) => breakdown.parts.find((row) => row.id === 'tools').tokens;

  const lokal = createContextBreakdown({ parts, promptTokens: 10000, tokenizerProfile: 'local' });
  const openai = createContextBreakdown({ parts, promptTokens: 10000, tokenizerProfile: 'o200k' });

  // Skaliert wird weiterhin auf 100 % der echten Zahl — beide Male.
  for (const breakdown of [lokal, openai]) {
    assert.equal(breakdown.scaled, true);
    assert.equal(breakdown.total, 10000);
    assert.equal(
      breakdown.parts.reduce((sum, row) => sum + row.tokens, 0),
      10000
    );
  }

  // Bei OpenAI wiegen gleich viele Zeichen JSON und Prosa fast gleich schwer,
  // beim lokalen Profil dominiert das JSON — genau der Unterschied, der die
  // Anzeige bisher in die Irre gefuehrt hat.
  assert.ok(toolTokens(lokal) > toolTokens(openai));
  assert.ok(Math.abs(toolTokens(openai) - 5000) < 250, `${toolTokens(openai)}`);
  assert.ok(toolTokens(lokal) > 6000, `${toolTokens(lokal)}`);
});

test('the rows add up to the total, and none is driven to zero (#532)', () => {
  const parts = Array.from({ length: 61 }, (_, index) => ({
    id: `p${index}`,
    group: 'system',
    label: `p${index}`,
    chars: index === 0 ? 40_000 : 40,
  }));
  for (const promptTokens of [61, 75, 200, 9_999]) {
    const breakdown = createContextBreakdown({ parts, promptTokens });
    assert.equal(breakdown.scaled, true);
    assert.equal(breakdown.parts.reduce((sum, part) => sum + part.tokens, 0), promptTokens, `${promptTokens}`);
    assert.ok(breakdown.parts.every((part) => part.tokens >= 1), `${promptTokens}`);
    assert.ok(Math.abs(breakdown.parts.reduce((sum, part) => sum + part.share, 0) - 1) < 1e-9);
  }
});

test('fewer tokens than rows keep the estimate instead of scaling to it (#532)', () => {
  const parts = Array.from({ length: 61 }, (_, index) => ({ id: `p${index}`, group: 'system', label: `p${index}`, chars: 400 }));
  const breakdown = createContextBreakdown({ parts, promptTokens: 30 });
  assert.equal(breakdown.scaled, false);
  assert.equal(breakdown.total, breakdown.estimatedTokens);
  assert.equal(breakdown.parts.length, 61);
  assert.equal(breakdown.parts.reduce((sum, part) => sum + part.tokens, 0), breakdown.total);
});

test('a tool schema is counted as it is sent and estimated as JSON (#1219)', () => {
  const { toolDefinitionChars, estimateToolDefinitionTokens, estimateTokensFromChars } = require('../src/shared/contracts/context-breakdown');
  const schema = { type: 'function', function: { name: 'read_file', description: 'Reads a file.', parameters: { type: 'object' } } };
  const chars = JSON.stringify(schema).length;
  assert.equal(toolDefinitionChars(schema), chars);
  assert.equal(estimateToolDefinitionTokens(schema, 'o200k'), estimateTokensFromChars(chars, CONTEXT_CONTENT_KINDS.JSON, 'o200k'));
  // The local tokenizer packs JSON tighter: more tokens for the same schema.
  assert.ok(estimateToolDefinitionTokens(schema, 'local') > estimateToolDefinitionTokens(schema, 'o200k'));
  assert.equal(toolDefinitionChars(null), 2);
  const circular = {};
  circular.self = circular;
  assert.equal(toolDefinitionChars(circular), 0);
});

// Das Budget des Verlaufs (#1555): Die Anfrage traegt mit, wie voll es war
// und was dafuer wegbleiben musste.
const {
  HISTORY_BUDGET_CHARS_PER_TOKEN,
  historyBudgetTokens,
  historyBudgetLevel,
  normalizeContextBudget,
} = require('../src/shared/contracts/context-breakdown');

const budgetPart = {
  id: 'history',
  group: CONTEXT_PART_GROUPS.HISTORY,
  label: 'Verlauf',
  chars: 400,
  contentKind: CONTEXT_CONTENT_KINDS.PROSE,
};

test('historyBudgetLevel warnt ab 75 % und wird ab 90 % kritisch (#1555)', () => {
  assert.equal(historyBudgetLevel(0, 50_000), 'ok');
  assert.equal(historyBudgetLevel(37_499, 50_000), 'ok');
  assert.equal(historyBudgetLevel(37_500, 50_000), 'warn');
  assert.equal(historyBudgetLevel(44_999, 50_000), 'warn');
  assert.equal(historyBudgetLevel(45_000, 50_000), 'critical');
  assert.equal(historyBudgetLevel(60_000, 50_000), 'critical');
});

test('ohne brauchbares Budget gibt es keine Stufe (#1555)', () => {
  assert.equal(historyBudgetLevel(100, 0), 'ok');
  assert.equal(historyBudgetLevel('viel', 50_000), 'ok');
  assert.equal(normalizeContextBudget(null), null);
  assert.equal(normalizeContextBudget({ usedChars: 10 }), null);
});

test('der Anteil deckelt bei 1, die Zahlen bleiben Zeichen (#1555)', () => {
  const budget = normalizeContextBudget({ chars: 1000, usedChars: 2500, dropped: 2, shortened: 1 });
  assert.equal(budget.share, 1);
  assert.equal(budget.usedChars, 2500);
  assert.equal(budget.level, 'critical');
  assert.equal(budget.dropped, 2);
  assert.equal(budget.shortened, 1);
});

test('vier Zeichen stehen fuer ein Token, ueberall gleich (#1555)', () => {
  assert.equal(HISTORY_BUDGET_CHARS_PER_TOKEN, 4);
  assert.equal(historyBudgetTokens(200_000), 50_000);
  assert.equal(historyBudgetTokens(0), 0);
  assert.equal(historyBudgetTokens('x'), 0);
});

test('das Budget reist mit der Aufschluesselung ueber IPC (#1555)', () => {
  const made = createContextBreakdown({
    parts: [budgetPart],
    promptTokens: 120,
    budget: { chars: 200_000, usedChars: 190_000, dropped: 3, shortened: 4 },
  });
  assert.equal(made.budget.level, 'critical');
  const overWire = normalizeContextBreakdown(JSON.parse(JSON.stringify(made)));
  assert.deepEqual(overWire.budget, made.budget);
});

test('eine Runde ohne Budget traegt keines (#1555)', () => {
  const made = createContextBreakdown({ parts: [budgetPart], promptTokens: 120 });
  assert.equal(made.budget, null);
  assert.equal(normalizeContextBreakdown(JSON.parse(JSON.stringify(made))).budget, null);
});

// A step chosen after the last request (#1565): the counter shows the history
// that went out then against the budget the chat has now.
const { projectContextBudget } = require('../src/shared/contracts/context-breakdown');

test('projectContextBudget weighs the last request against the step chosen since (#1565)', () => {
  const last = { chars: 200_000, usedChars: 160_000, dropped: 2, shortened: 1 };

  const same = projectContextBudget(last, 200_000);
  assert.deepEqual(same, normalizeContextBudget(last), 'the same step: the last request as it was');
  assert.deepEqual(projectContextBudget(last, null), normalizeContextBudget(last), 'no step of its own: the default it ran under');

  const larger = projectContextBudget(last, 500_000);
  assert.deepEqual(
    { chars: larger.chars, usedChars: larger.usedChars, level: larger.level },
    { chars: 500_000, usedChars: 160_000, level: 'ok' },
  );
  assert.equal(larger.dropped, 2, 'what the last request left out stays its own fact');

  const smaller = projectContextBudget(last, 40_000);
  assert.deepEqual(
    { chars: smaller.chars, usedChars: smaller.usedChars, share: smaller.share, level: smaller.level },
    { chars: 40_000, usedChars: 40_000, share: 1, level: 'critical' },
    'main sends no more than the budget: full, and the oldest stay behind',
  );

  assert.equal(projectContextBudget(null, 500_000), null, 'no request yet, nothing to weigh');
});
