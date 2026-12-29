// Readiness per workspace in the switcher (#1579): "ready", or how many
// things are missing. The count has to match the list on top of the
// workspace page, or the switcher says "1 missing" and the page "Nothing is
// missing here".

const test = require('node:test');
const assert = require('node:assert/strict');
const { importRenderer, setupRendererDom } = require('./helpers/dom.js');

const ROOT = '/Users/u/customer-portal';
const OTHER = '/Users/u/proposal-utilities';
const THIRD = '/Users/u/garden-planner';
const GLAB = '/opt/homebrew/bin/glab';
const GIT = '/usr/bin/git';
const UV = '/Users/u/.local/bin/uv';

function overview() {
  return {
    homeDir: '/Users/u',
    global: { programs: [{ path: GIT, domains: [], writePaths: [] }], hosts: [], readFolders: [] },
    workspaces: [
      { root: ROOT, programs: [{ path: GLAB, domains: [], writePaths: [] }], hosts: [], readFolders: [] },
      { root: OTHER, programs: [{ path: UV, domains: [], writePaths: [] }], hosts: [], readFolders: [] },
    ],
  };
}

function catalog(failed) {
  return {
    servers: [{ id: 'atlassian', label: 'Atlassian', enabled: true }],
    connections: [{ serverId: 'atlassian', state: failed ? 'failed' : 'ready', error: failed ? 'refused' : undefined, toolCount: 3 }],
  };
}

async function load(t) {
  const dom = setupRendererDom();
  t.after(dom.cleanup);
  const view = await importRenderer('utils', 'workspace-page-view.js');
  const { createWorkspaceReadiness } = await importRenderer('utils', 'workspace-readiness.js');
  return { ...view, createWorkspaceReadiness };
}

test('each workspace counts its own programs and what holds everywhere (#1579)', async (t) => {
  const { countWorkspaceGaps, programPathsOfRoots } = await load(t);
  assert.deepEqual(programPathsOfRoots(overview(), [ROOT, THIRD]).sort(), [GIT, GLAB].sort(), 'another workspace\'s programs are not asked about');

  const files = { [GLAB]: 'missing', [GIT]: 'executable', [UV]: 'executable' };
  let counts = countWorkspaceGaps({ overview: overview(), catalog: catalog(false), files }, [ROOT, OTHER, THIRD]);
  assert.deepEqual([...counts], [[ROOT, 1], [OTHER, 0], [THIRD, 0]]);

  // A server that failed and a program missing everywhere count in every workspace.
  counts = countWorkspaceGaps({ overview: overview(), catalog: catalog(true), files: { ...files, [GIT]: 'missing' } }, [ROOT, OTHER, THIRD]);
  assert.deepEqual([...counts], [[ROOT, 3], [OTHER, 2], [THIRD, 2]]);

  // No file check: nothing is claimed missing.
  counts = countWorkspaceGaps({ overview: overview(), catalog: null, files: null }, [ROOT]);
  assert.deepEqual([...counts], [[ROOT, 0]]);
});

test('the open workspace\'s count is what its lists say does not work (#1579)', async (t) => {
  const { countWorkspaceGaps, describeWorkspacePage } = await load(t);
  for (const failed of [false, true]) {
    for (const files of [
      { [GLAB]: 'missing', [GIT]: 'missing' },
      { [GLAB]: 'executable', [GIT]: 'missing' },
      { [GLAB]: 'executable', [GIT]: 'executable' },
    ]) {
      const sources = { overview: overview(), catalog: catalog(failed), files };
      const page = describeWorkspacePage(sources, { root: ROOT, homeDir: '/Users/u' });
      const broken = page.kinds.flatMap((kind) => kind.sections).flatMap((section) => section.rows).filter((row) => row.notInstalled || row.failedConnection);
      assert.equal(countWorkspaceGaps(sources, [ROOT]).get(ROOT), broken.length, JSON.stringify({ failed, files }));
    }
  }
});

test('the reader asks main in parts it takes and says nothing when no source answers (#1579)', async (t) => {
  const { createWorkspaceReadiness } = await load(t);
  const contracts = (await importRenderer('generated', 'contracts.js')).default;
  const many = Array.from({ length: contracts.MAX_PROGRAM_FILE_CHECKS + 5 }, (_, i) => ({ path: `/opt/bin/tool${i}`, domains: [], writePaths: [] }));
  const parts = [];
  const api = {
    getSandboxOverview: async () => ({ global: { programs: many }, workspaces: [] }),
    getMcpCatalog: async () => null,
    checkProgramFiles: async (paths) => {
      parts.push(paths.length);
      return { ok: true, files: Object.fromEntries(paths.map((p) => [p, p.endsWith('tool3') ? 'missing' : 'executable'])) };
    },
  };
  const counts = await createWorkspaceReadiness({ api }).read([ROOT]);
  assert.deepEqual(parts, [contracts.MAX_PROGRAM_FILE_CHECKS, 5]);
  assert.equal(counts.get(ROOT), 1);

  const silent = createWorkspaceReadiness({
    api: { getSandboxOverview: async () => { throw new Error('gone'); }, getMcpCatalog: async () => null },
  });
  t.mock.method(console, 'warn', () => {});
  assert.equal(await silent.read([ROOT]), null);
  assert.deepEqual([...(await silent.read([]))], [], 'no workspace, nothing to ask');
});
