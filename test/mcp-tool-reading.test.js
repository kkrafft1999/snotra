'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { isReadingMcpTool, READING_WORDS } = require('../src/shared/contracts/mcp-tool-reading');

/** @param {string[]} names @param {boolean} expected @param {string} [serverId] */
function all(names, expected, serverId) {
  for (const name of names) assert.equal(isReadingMcpTool(name, serverId), expected, `${name} on ${serverId}`);
}

test('a name that starts with a reading word reads (#1685)', () => {
  for (const word of READING_WORDS) all([word, `${word}_things`, `${word}Things`, `${word}-things`], true);
  all(['fetch', 'fetch_page', 'getIssue', 'GetIssue', 'getHTMLPage', 'GET_ISSUE', 'list.files', 'search/code', 'get_v2_user'], true);
  all(['list_deleted_items', 'get_last_updated', 'list_created_issues', 'list_updates', 'get_dataset', 'list_open_issues'], true);
});

test('a second word that changes something makes it writing', () => {
  all([
    'get_and_delete', 'getAndDelete', 'get-and-delete', 'read_write', 'readWrite', 'read_write_file', 'search_replace',
    'searchAndReplace', 'list_delete', 'listDelete', 'find_and_modify', 'get_or_create', 'get_then_purge', 'read_and_archive',
    'get_set', 'search_and_send', 'list_mark_done', 'read_to_file', 'count_reset', 'find_overwrite', 'get_batchdelete',
    'get2delete', 'getDELETE', 'getADelete', 'getDElete', 'GETandDELETE', 'get.delete', 'get/delete', 'view_run',
  ], false);
});

test('an unknown word at the start is writing, whatever comes behind it', () => {
  all([
    'delete_get', 'do_get', 'create_issue', 'issue_get', 'user_list', 'bulk_get', 'safe_read', 'query', 'query_get', 'run_query',
    'check_mail', 'export_list', 'status', 'git_fetch', 'x_fetch', 'str_replace_based_edit', 'echo', '1get',
  ], false);
});

test('a word that only contains a reading word is not one', () => {
  all(['getaway', 'getissue', 'getanddelete', 'listen', 'listing', 'reader', 'readiness', 'research', 'finder', 'counter', 'forget_user',
    'spread_news', 'budget', 'widget_move', 'already_read', 'thread', 'target_get', 'viewer'], false);
});

test("the server's or a product's own name may stand before the reading word", () => {
  all(['jira_get_issue', 'jiraGetIssue', 'confluence_search', 'drive_search', 'API-get-user', 'web_search'], true, 'x');
  all(['acme_get_order', 'acme-crm.list_customers', 'crm_find'], true, 'acme-crm');
  all(['acme_get_order', 'crm_find'], false, 'other');
  all(['acme_get_order'], false);
  all(['jira_create_issue', 'jira_get_and_delete', 'jira_issue_get', 'jira_fetch', 'API-post-search'], false, 'jira');
});

test('a server cannot make a changing word harmless by being called so', () => {
  all(['delete_get_all', 'delete_list'], false, 'delete');
  all(['write_read'], false, 'read-write');
});

test('pull requests, merge requests and commits are things, but only right behind the reading word', () => {
  all(['get_pull_request', 'list_pull_requests', 'getMergeRequest', 'get_merge_request_changes', 'get_commit', 'list_commits',
    'get_pull_request_files', 'github_get_pull_request'], true);
  all(['get_pull_request_merge', 'get_pull', 'list_merge', 'get_commit_push', 'get_changes_commit', 'merge_pull_request',
    'get_pull_request_and_merge', 'commit_get', 'get_commit_commit', 'get_pull_request_pull'], false);
});

test('other languages are writing: nothing in them is recognised', () => {
  all(['lesen', 'suche_termine', 'hole_liste', 'lire_fichier', 'buscar', 'listar', 'loesche_datei', 'supprimer'], false);
  all(['get_loeschen', 'read_schreiben', 'list_supprimer', 'get_borrar', 'find_und_ersetze'], false);
});

test('a character outside plain ASCII is writing, also one that looks like a letter', () => {
  all(['get_l\u00f6schen', 'g\u0435t_issue', 'get_\u0434elete', 'get\u200b_issue', 'get issue', 'get_issue ', 'get\nissue', 'get:issue', '\u8aad\u3080'], false);
});

test('anything that is no name is writing', () => {
  for (const value of [undefined, null, '', 7, {}, [], ['get'], '_', '___', '123', '.']) assert.equal(isReadingMcpTool(value), false);
  assert.equal(isReadingMcpTool('get_issue', { id: 'x' }), true);
});
