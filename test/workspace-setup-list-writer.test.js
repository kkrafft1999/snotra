// *Also add to the setup list* (#1584): what the approval card's tick writes
// into the folder's `.agents/workspace.json`. The list is the folder's own
// file, often under Git — it keeps what it has, gains what was granted, and
// is never replaced by something it would not read back as.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { createSetupListWriter } = require('../src/main/services/workspace-setup-list-writer');
const { parseSetupList, isSetupListId, SETUP_LIST_LIMITS } = require('../src/shared/contracts/workspace-setup-list');
const { removeTempDir } = require('./helpers/temp-dir');

async function setup(t) {
  const base = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'snotra-setup-writer-')));
  t.after(() => removeTempDir(base));
  const home = path.join(base, 'home');
  const root = path.join(home, 'projects', 'garden-planner');
  await fs.mkdir(root, { recursive: true });
  /** @type {any[]} */
  const written = [];
  const writer = createSetupListWriter({ fs, path, crypto, homeDir: home, onWritten: (write) => written.push(write) });
  const file = path.join(root, '.agents', 'workspace.json');
  return { base, home, root, writer, file, written };
}

const read = async (file) => JSON.parse(await fs.readFile(file, 'utf8'));
const sha = (text) => crypto.createHash('sha256').update(Buffer.from(text, 'utf8')).digest('hex');

test('a folder without a list gets one: version, an id, its name and the grant', async (t) => {
  const { root, writer, file } = await setup(t);
  const written = await writer.add(root, { hosts: ['api.open-meteo.com'] });
  assert.equal(written.ok, true);
  const text = await fs.readFile(file, 'utf8');
  const list = JSON.parse(text);
  assert.deepEqual(Object.keys(list), ['version', 'id', 'name', 'needs']);
  assert.equal(list.version, 1);
  assert.equal(isSetupListId(list.id), true);
  assert.equal(written.id, list.id);
  assert.equal(list.name, 'garden-planner');
  assert.deepEqual(list.needs, { hosts: [{ host: 'api.open-meteo.com' }] });
  assert.equal(parseSetupList(text).ok, true, 'it reads back as a list');
  assert.equal(written.hash, sha(text), 'the hash is the file\'s, as the review computes it');
  assert.ok(written.added.length > 0, 'what it added is what the author has seen');
  assert.equal(text.endsWith('\n'), true);
});

test('an existing list keeps every key and reason, and gains only what is new', async (t) => {
  const { root, writer, file } = await setup(t);
  await fs.mkdir(path.dirname(file));
  const before = {
    version: 1,
    id: 'ws_3f9c2a71b0e4d5c6',
    name: 'Garden planner',
    purpose: 'Plan the beds',
    needs: {
      tools: ['shell_execute'],
      hosts: [{ host: 'api.open-meteo.com', reason: 'Weather' }],
      programs: [{ program: 'curl', hosts: ['api.open-meteo.com'], reason: 'Fetch forecasts' }],
      folders: [{ path: '../garden-photos', reason: 'Photos of the beds' }],
    },
  };
  await fs.writeFile(file, JSON.stringify(before, null, 2));
  const written = await writer.add(root, {
    hosts: ['api.open-meteo.com', 'tiles.example.com'],
    programs: [{ program: 'curl', hosts: ['tiles.example.com'] }, { program: 'glab', hosts: ['gitlab.example.com'] }],
    folders: [{ path: path.join(root, '..', 'garden-photos'), access: 'write' }],
  });
  assert.equal(written.ok, true);
  const after = await read(file);
  assert.equal(after.id, 'ws_3f9c2a71b0e4d5c6', 'the id it had');
  assert.equal(after.purpose, 'Plan the beds');
  assert.deepEqual(after.needs.tools, ['shell_execute']);
  assert.deepEqual(after.needs.hosts, [{ host: 'api.open-meteo.com', reason: 'Weather' }, { host: 'tiles.example.com' }]);
  assert.deepEqual(after.needs.programs, [
    { program: 'curl', hosts: ['api.open-meteo.com', 'tiles.example.com'], reason: 'Fetch forecasts' },
    { program: 'glab', hosts: ['gitlab.example.com'] },
  ]);
  assert.deepEqual(after.needs.folders, [{ path: '../garden-photos', reason: 'Photos of the beds', access: 'write' }]);
});

test('every write is told with what the file held before, for the check after a command', async (t) => {
  const { root, writer, file, written } = await setup(t);
  await writer.add(root, { hosts: ['api.open-meteo.com'] });
  const first = await fs.readFile(file, 'utf8');
  await writer.add(root, { hosts: ['tiles.example.com'] });
  assert.deepEqual(written, [
    { workspaceRoot: root, path: '.agents/workspace.json', from: null, to: first },
    { workspaceRoot: root, path: '.agents/workspace.json', from: first, to: await fs.readFile(file, 'utf8') },
  ]);
  await fs.writeFile(file, '{ broken');
  await writer.add(root, { hosts: ['x.example.com'] });
  assert.equal(written.length, 2, 'nothing written, nothing told');
});

test('a list without an id gets one right after its version', async (t) => {
  const { root, writer, file } = await setup(t);
  await fs.mkdir(path.dirname(file));
  await fs.writeFile(file, JSON.stringify({ version: 1, name: 'Garden', needs: {} }));
  const written = await writer.add(root, { hosts: ['api.open-meteo.com'] });
  assert.equal(written.ok, true);
  const after = await read(file);
  assert.deepEqual(Object.keys(after), ['version', 'id', 'name', 'needs']);
  assert.equal(after.id, written.id);
});

test('a folder is named relative to the workspace, or under the home folder', async (t) => {
  const { base, home, root, writer, file } = await setup(t);
  assert.equal(writer.listPathOf(root, path.join(root, '..', 'shared')), '../shared');
  assert.equal(writer.listPathOf(root, path.join(home, 'Documents', 'styleguide')), '~/Documents/styleguide');
  const elsewhere = path.join(base, 'volume', 'archive');
  assert.equal(writer.listPathOf(root, elsewhere), '../../../volume/archive', 'outside home: relative still names it');
  const written = await writer.add(root, { folders: [{ path: path.join(home, 'Documents', 'styleguide'), access: 'read' }] });
  assert.equal(written.ok, true);
  assert.deepEqual((await read(file)).needs.folders, [{ path: '~/Documents/styleguide', access: 'read' }]);
});

test('a list that cannot be read is left alone, not replaced', async (t) => {
  const { root, writer, file } = await setup(t);
  await fs.mkdir(path.dirname(file));
  await fs.writeFile(file, '{ "version": 1, "needs": ');
  const written = await writer.add(root, { hosts: ['api.open-meteo.com'] });
  assert.equal(written.ok, false);
  assert.equal(written.error.key, 'setupList.error.broken');
  assert.equal(await fs.readFile(file, 'utf8'), '{ "version": 1, "needs": ');
});

test('a list past its limits stays as it is', async (t) => {
  const { root, writer, file } = await setup(t);
  await fs.mkdir(path.dirname(file));
  const hosts = Array.from({ length: SETUP_LIST_LIMITS.MAX_HOSTS }, (_, i) => ({ host: `h${i}.example.com` }));
  const text = JSON.stringify({ version: 1, id: 'ws_3f9c2a71b0e4d5c6', needs: { hosts } }, null, 2);
  await fs.writeFile(file, text);
  const written = await writer.add(root, { hosts: ['one-more.example.com'] });
  assert.equal(written.ok, false);
  assert.equal(written.error.key, 'setupList.error.full');
  assert.equal(await fs.readFile(file, 'utf8'), text);
});

test('a list that leads out of the workspace is not written through', { skip: process.platform === 'win32' }, async (t) => {
  const { base, root, writer } = await setup(t);
  const outside = path.join(base, 'outside');
  await fs.mkdir(outside);
  await fs.writeFile(path.join(outside, 'workspace.json'), JSON.stringify({ version: 1, needs: {} }));
  await fs.symlink(outside, path.join(root, '.agents'));
  const written = await writer.add(root, { hosts: ['api.open-meteo.com'] });
  assert.equal(written.ok, false);
  assert.equal(written.error.key, 'setupList.error.unwritable');
  assert.deepEqual(await read(path.join(outside, 'workspace.json')), { version: 1, needs: {} });
});
