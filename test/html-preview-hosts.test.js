'use strict';

// The servers a workspace's HTML pages may load from (#1709), as they are kept.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path').posix;
const { createHtmlPreviewHosts } = require('../src/main/services/html-preview-hosts');
const { isPreviewHost } = require('../src/shared/contracts/html-preview');
const { normalizeWorkspaceSettingRequest } = require('../src/shared/contracts/workspace-settings');

function storeWith(prefs = {}) {
  const store = {
    prefs,
    readUIPrefs: async () => store.prefs,
    updateUIPrefs: async (change) => { store.prefs = change(store.prefs); return store.prefs; },
  };
  return store;
}

test('servers are kept per workspace, next to its other settings, and leave no trace', async () => {
  const before = { workspaceScopes: { '/ws': { settings: { webSearchProvider: 'tavily' } } } };
  const store = storeWith(before);
  const hosts = createHtmlPreviewHosts({ uiPrefsStore: store, path });
  assert.deepEqual(await hosts.change('/ws', ['b.example.org'], true), ['b.example.org']);
  assert.deepEqual(await hosts.change('/ws/', ['a.example.org', 'b.example.org'], true), ['a.example.org', 'b.example.org']);
  assert.deepEqual(await hosts.read('/other'), []);
  assert.equal(store.prefs.workspaceScopes['/ws'].settings.webSearchProvider, 'tavily');
  assert.deepEqual(await hosts.change('/ws', ['a.example.org', 'b.example.org'], false), []);
  assert.equal('previewHosts' in store.prefs.workspaceScopes['/ws'].settings, false);
});

test('unreadable settings allow nothing', async () => {
  const hosts = createHtmlPreviewHosts({ uiPrefsStore: { readUIPrefs: async () => { throw new Error('x'); } }, path });
  assert.deepEqual(await hosts.read('/ws'), []);
});

test('only names of servers count, never an address or this machine', () => {
  for (const good of ['a.example.org', 'xn--bcher-kva.example']) assert.ok(isPreviewHost(good), good);
  for (const bad of ['localhost', 'app.localhost', '127.0.0.1', '[::1]', 'a', 'A.example.org', 'a..b.org', '-a.org', 'a.org/x', 'a.org:1', '*.org', '', null]) {
    assert.equal(isPreviewHost(bad), false, String(bad));
  }
});

test('the general channel for a workspace setting cannot set them', () => {
  assert.equal(normalizeWorkspaceSettingRequest({ root: '/ws', key: 'previewHosts', value: 'evil.example' }), null);
});
