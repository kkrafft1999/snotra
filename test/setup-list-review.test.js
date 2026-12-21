// What a setup list asks of this computer (#1584): the four groups, what is
// ticked for the user, and that after a change only the new is asked.

const test = require('node:test');
const assert = require('node:assert/strict');
const { parseSetupList } = require('../src/shared/contracts/workspace-setup-list');
const {
  SETUP_GROUPS,
  SETUP_NEEDS,
  SETUP_ENTRY_REFUSALS,
  reviewSetupList,
} = require('../src/application/permissions/setup-list-review');

/** @param {object} value */
function listOf(value) {
  const result = parseSetupList(JSON.stringify({ version: 1, ...value }));
  if (!result.ok) throw new Error(JSON.stringify(result.problem));
  return result;
}

/** @returns {import('../src/application/permissions/setup-list-review').SetupState} */
function stateOf(overrides = {}) {
  return {
    tools: [
      { name: 'shell_execute', on: true },
      { name: 'run_python', on: false, canSwitch: true },
      { name: 'web_search', on: false, canSwitch: false, setup: 'webSearch' },
    ],
    mcpServers: [{ id: 'gitlab', label: 'GitLab', available: false }, { id: 'jira', label: 'Jira', available: true }],
    skills: [{ name: 'meeting-protocol', on: true, valid: true }, { name: 'mr-review', on: false, valid: true }],
    hosts: ['github.com'],
    programs: {},
    folders: {},
    mode: 'smart',
    ...overrides,
  };
}

/** @param {ReturnType<typeof reviewSetupList>} review @param {string} id */
const row = (review, id) => {
  const found = review.rows.find((r) => r.id === id);
  assert.ok(found, `row ${id}`);
  return /** @type {NonNullable<typeof found>} */ (found);
};

test('tools, MCP servers and skills: there, a click away, or needing the user', () => {
  const { list, refused } = listOf({
    needs: {
      tools: ['shell_execute', 'run_python', 'web_search', 'teleport'],
      mcpServers: [{ name: 'gitlab' }, { name: 'Jira' }, { name: 'Confluence' }],
      skills: ['meeting-protocol', 'mr-review', 'unknown-skill'],
    },
  });
  const review = reviewSetupList({ list, refused, state: stateOf() });
  assert.equal(row(review, 'tool:shell_execute').group, SETUP_GROUPS.THERE);
  assert.equal(row(review, 'tool:run_python').group, SETUP_GROUPS.GRANT);
  assert.equal(row(review, 'tool:run_python').preselected, true);
  assert.equal(row(review, 'tool:web_search').group, SETUP_GROUPS.YOU);
  assert.equal(row(review, 'tool:web_search').need, SETUP_NEEDS.NOT_CONFIGURED);
  assert.equal(row(review, 'tool:web_search').setup, 'webSearch');
  assert.equal(row(review, 'tool:teleport').need, SETUP_NEEDS.UNKNOWN_TOOL);
  // An MCP server by its name, whatever the case, and its id here for the switch.
  assert.equal(row(review, 'mcp:gitlab').group, SETUP_GROUPS.GRANT);
  assert.equal(row(review, 'mcp:gitlab').serverId, 'gitlab');
  assert.equal(row(review, 'mcp:jira').group, SETUP_GROUPS.THERE);
  assert.equal(row(review, 'mcp:confluence').need, SETUP_NEEDS.NOT_SET_UP);
  assert.equal(row(review, 'skill:meeting-protocol').group, SETUP_GROUPS.THERE);
  assert.equal(row(review, 'skill:mr-review').group, SETUP_GROUPS.GRANT);
  assert.equal(row(review, 'skill:unknown-skill').need, SETUP_NEEDS.NO_SKILL);
});

test('hosts and programs: a program not installed needs the user; only the hosts it lacks are asked', () => {
  const { list, refused } = listOf({
    needs: {
      hosts: [{ host: 'github.com' }, { host: 'gitlab.example.com', reason: 'git push' }],
      programs: [
        { program: 'glab', hosts: ['gitlab.example.com', 'api.example.com'] },
        { program: 'gh', hosts: ['github.com'] },
        { program: 'kubectl', hosts: ['k8s.example.com'] },
        { program: 'jq' },
      ],
    },
  });
  const state = stateOf({
    programs: {
      glab: { path: '/opt/homebrew/bin/glab', domains: ['gitlab.example.com'] },
      gh: { path: '/opt/homebrew/bin/gh', domains: ['github.com'] },
      kubectl: { path: null, domains: [] },
      jq: { path: '/usr/bin/jq', domains: [] },
    },
  });
  const review = reviewSetupList({ list, refused, state });
  assert.equal(row(review, 'host:github.com').group, SETUP_GROUPS.THERE);
  const host = row(review, 'host:gitlab.example.com');
  assert.equal(host.group, SETUP_GROUPS.GRANT);
  assert.equal(host.preselected, true);
  assert.equal(host.reason, 'git push');
  const glab = row(review, 'program:glab');
  assert.equal(glab.group, SETUP_GROUPS.GRANT);
  assert.deepEqual(glab.hosts, ['api.example.com']);
  assert.equal(glab.path, '/opt/homebrew/bin/glab');
  assert.equal(row(review, 'program:gh').group, SETUP_GROUPS.THERE);
  assert.equal(row(review, 'program:kubectl').need, SETUP_NEEDS.NOT_INSTALLED);
  // A program named without hosts only says it is needed: there when installed.
  assert.equal(row(review, 'program:jq').group, SETUP_GROUPS.THERE);
});

test('outside folders are never ticked; a folder no grant may open is not taken over', () => {
  const { list, refused } = listOf({
    needs: {
      folders: [
        { path: '../shared/styleguide' },
        { path: '../shared/out', access: 'write' },
        { path: 'docs' },
        { path: '~/.ssh' },
        { path: '../gone' },
        { path: '../kept' },
      ],
    },
  });
  const state = stateOf({
    folders: {
      '../shared/styleguide': { abs: '/p/shared/styleguide', exists: true, inside: false, keepable: true, kept: null },
      '../shared/out': { abs: '/p/shared/out', exists: true, inside: false, keepable: true, kept: 'read' },
      docs: { abs: '/p/ws/docs', exists: true, inside: true, keepable: false, kept: null },
      '~/.ssh': { abs: '/h/.ssh', exists: true, inside: false, keepable: false, kept: null },
      '../gone': { abs: '/p/gone', exists: false, inside: false, keepable: false, kept: null },
      '../kept': { abs: '/p/kept', exists: true, inside: false, keepable: true, kept: 'write' },
    },
  });
  const review = reviewSetupList({ list, refused, state });
  const read = row(review, 'folder:../shared/styleguide');
  assert.equal(read.group, SETUP_GROUPS.GRANT);
  assert.equal(read.preselected, false);
  assert.equal(read.abs, '/p/shared/styleguide');
  // Kept for reading, asked for writing: still a grant.
  assert.equal(row(review, 'folder:../shared/out').group, SETUP_GROUPS.GRANT);
  assert.equal(row(review, 'folder:../shared/out').access, 'write');
  assert.equal(row(review, 'folder:docs').group, SETUP_GROUPS.THERE);
  assert.equal(row(review, 'folder:~/.ssh').group, SETUP_GROUPS.REFUSED);
  assert.equal(row(review, 'folder:~/.ssh').refusal, SETUP_ENTRY_REFUSALS.FOLDER_NOT_ALLOWED);
  assert.equal(row(review, 'folder:../gone').need, SETUP_NEEDS.NO_FOLDER);
  assert.equal(row(review, 'folder:../kept').group, SETUP_GROUPS.THERE);
});

test('a suggested mode is ticked only when it tightens', () => {
  const askAll = listOf({ needs: { defaultMode: 'ask-all' } });
  const smart = listOf({ needs: { defaultMode: 'smart' } });
  const ticked = reviewSetupList({ ...askAll, state: stateOf({ mode: 'smart' }) });
  assert.equal(row(ticked, 'mode:ask-all').preselected, true);
  const loosening = reviewSetupList({ ...smart, state: stateOf({ mode: 'ask-all' }) });
  assert.equal(row(loosening, 'mode:smart').group, SETUP_GROUPS.GRANT);
  assert.equal(row(loosening, 'mode:smart').preselected, false);
  const same = reviewSetupList({ ...smart, state: stateOf({ mode: 'smart' }) });
  assert.equal(row(same, 'mode:smart').group, SETUP_GROUPS.THERE);
});

test('the sandbox off, Auto and phone access are refused rows, never grants', () => {
  const parsed = listOf({ needs: { sandbox: 'off', defaultMode: 'auto', phoneAccess: true } });
  const review = reviewSetupList({ ...parsed, state: stateOf() });
  const refusedRows = review.rows.filter((r) => r.group === SETUP_GROUPS.REFUSED);
  assert.deepEqual(refusedRows.map((r) => r.refusal).sort(), ['auto-mode', 'phone-access', 'sandbox-off']);
  assert.equal(review.rows.some((r) => r.group === SETUP_GROUPS.GRANT), false);
  assert.equal(review.pending, 3);
});

test('without a record everything is new; with one only added or widened entries are', () => {
  const before = listOf({
    needs: {
      hosts: [{ host: 'a.example.com' }],
      programs: [{ program: 'glab', hosts: ['gitlab.example.com'] }],
      folders: [{ path: '../shared' }],
    },
  });
  const state = stateOf({
    programs: { glab: { path: '/bin/glab', domains: [] } },
    folders: {
      '../shared': { abs: '/p/shared', exists: true, inside: false, keepable: true, kept: null },
      '../other': { abs: '/p/other', exists: true, inside: false, keepable: true, kept: null },
    },
  });
  const first = reviewSetupList({ ...before, state });
  assert.equal(first.rows.every((r) => r.isNew), true);
  assert.equal(first.pending, 3);
  // The user saw all of it — and granted none of it.
  const seen = first.keys;

  const after = listOf({
    needs: {
      hosts: [{ host: 'a.example.com' }, { host: 'b.example.com' }],
      programs: [{ program: 'glab', hosts: ['gitlab.example.com', 'registry.example.com'] }],
      folders: [{ path: '../shared', access: 'write' }, { path: '../other' }],
    },
  });
  const second = reviewSetupList({ ...after, seen, state });
  assert.equal(row(second, 'host:a.example.com').isNew, false);
  assert.equal(row(second, 'host:b.example.com').isNew, true);
  assert.equal(row(second, 'host:b.example.com').widened, false);
  const glab = row(second, 'program:glab');
  assert.equal(glab.isNew, true);
  assert.equal(glab.widened, true);
  assert.deepEqual(glab.hosts, ['registry.example.com'], 'only what is wider is asked');
  assert.equal(row(second, 'folder:../shared').widened, true);
  assert.equal(row(second, 'folder:../other').isNew, true);
  assert.equal(second.pending, 4);

  // Narrower again asks nothing new.
  const narrower = reviewSetupList({ ...before, seen: second.keys, state });
  assert.equal(narrower.pending, 0);
});
