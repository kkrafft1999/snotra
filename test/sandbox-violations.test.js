// What the sandbox refused, parsed from the runtime's violation lines (#792):
// the three dialects (Seatbelt, Linux observer, proxy), folding cache writes
// into their folder, and the text the model reads instead of the raw lines.

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  KINDS,
  MAX_ENTRIES,
  parseViolationLine,
  summarizeViolations,
  describeForModel,
} = require('../src/main/services/sandbox-violations');

const HOME = '/Users/me';

test('parseViolationLine: a Seatbelt write names the path and the process', () => {
  assert.deepEqual(parseViolationLine('node(4711) deny(1) file-write-create /Users/me/Library/Caches/prisma/x'), {
    kind: KINDS.WRITE,
    operation: 'file-write-create',
    process: 'node',
    target: '/Users/me/Library/Caches/prisma/x',
  });
});

test('parseViolationLine: a path with spaces and a process name with spaces stay whole', () => {
  const p = parseViolationLine('Code Helper(12) deny(1) file-write-data /Users/me/Library/Application Support/x y');
  assert.equal(p.kind, KINDS.WRITE);
  assert.equal(p.process, 'Code Helper');
  assert.equal(p.target, '/Users/me/Library/Application Support/x y');
});

test('parseViolationLine: a Seatbelt read is a protected location', () => {
  const p = parseViolationLine('npm(9) deny(1) file-read-data /Users/me/.npmrc');
  assert.equal(p.kind, KINDS.READ);
  assert.equal(p.target, '/Users/me/.npmrc');
});

test('parseViolationLine: a Seatbelt network-outbound to an address bypassed the proxy', () => {
  const p = parseViolationLine('psql(77) deny(1) network-outbound 10.0.0.5:5432');
  assert.equal(p.kind, KINDS.DIRECT);
  assert.equal(p.target, '10.0.0.5:5432');
});

test('parseViolationLine: a Seatbelt network-outbound to the sandbox\'s own proxy is no bypass (#1164)', () => {
  const proxyPorts = [49283];
  for (const target of ['remote:*:49283', '*:49283', '127.0.0.1:49283', 'localhost:49283', '[::1]:49283', '::ffff:127.0.0.1:49283']) {
    assert.equal(parseViolationLine(`curl(5120) deny(1) network-outbound ${target}`, { proxyPorts }).kind, KINDS.OTHER, target);
  }
  // Another port on the same wildcard, another host on the proxy's port, or no proxy known: a bypass as before.
  assert.equal(parseViolationLine('curl(5120) deny(1) network-outbound remote:*:5432', { proxyPorts }).kind, KINDS.DIRECT);
  assert.equal(parseViolationLine('nc(1) deny(1) network-outbound 10.0.0.5:49283', { proxyPorts }).kind, KINDS.DIRECT);
  assert.equal(parseViolationLine('curl(5120) deny(1) network-outbound remote:*:49283').kind, KINDS.DIRECT);
});

test('summarizeViolations: the proxy\'s own port alone is nothing to report (#1164)', () => {
  assert.equal(summarizeViolations(['curl(5120) deny(1) network-outbound remote:*:49283'], { proxyPorts: [49283] }), null);
});

test('parseViolationLine: a Seatbelt network-outbound to a socket path is no connection to a host', () => {
  assert.equal(parseViolationLine('x(1) deny(1) network-outbound /private/var/run/foo.sock').kind, KINDS.OTHER);
});

test('parseViolationLine: other Seatbelt operations are kept as such', () => {
  const p = parseViolationLine('go(3) deny(1) mach-lookup com.apple.trustd.agent');
  assert.equal(p.kind, KINDS.OTHER);
  assert.equal(p.operation, 'mach-lookup');
  assert.equal(p.target, 'com.apple.trustd.agent');
});

test('parseViolationLine: the proxy dialect carries host, port and reason', () => {
  assert.deepEqual(parseViolationLine('deny network-outbound download.pytorch.org:443 (host is not on the allow list)'), {
    kind: KINDS.NETWORK,
    target: 'download.pytorch.org:443',
    operation: 'network-outbound',
    reason: 'host is not on the allow list',
  });
});

test('parseViolationLine: a refused HTTP request is reduced to its host', () => {
  const p = parseViolationLine('deny http-request GET https://api.example.com/v1/x?… (blocked by rule)');
  assert.equal(p.kind, KINDS.NETWORK);
  assert.equal(p.target, 'api.example.com:443');
  assert.equal(p.operation, 'http-request GET');
  assert.equal(p.reason, 'blocked by rule');
});

test('parseViolationLine: the Linux observer reports write intents', () => {
  const p = parseViolationLine('deny openat /home/me/.cache/pip/http/a');
  assert.equal(p.kind, KINDS.WRITE);
  assert.equal(p.target, '/home/me/.cache/pip/http/a');
  assert.equal(p.operation, 'openat');
});

test('summarizeViolations: an observed Linux write the run was allowed is no refusal', () => {
  const lines = [
    'deny openat /tmp/ws/inside.txt',
    'deny openat /home/me/outside.txt',
    'x(1) deny(1) file-write-create /tmp/ws/seatbelt-denied',
  ];
  const s = summarizeViolations(lines, { homeDir: HOME, isPermittedWrite: (p) => p.startsWith('/tmp/ws/') });
  assert.deepEqual(s.entries.map((e) => e.target), ['/home/me/outside.txt', '/tmp/ws/seatbelt-denied'],
    'Seatbelt reports refusals, not attempts: it is never filtered');
  assert.deepEqual(s.raw, [lines[1], lines[2]]);
  assert.equal(summarizeViolations([lines[0]], { isPermittedWrite: () => true }), null);
});

test('parseViolationLine: a folder named with a slash at the end is the same folder', () => {
  assert.equal(parseViolationLine('deny mkdirat /tmp/x/granted/').target, '/tmp/x/granted');
  assert.equal(parseViolationLine('mkdir(1) deny(1) file-write-create /Users/me/x/').target, '/Users/me/x');
  assert.equal(parseViolationLine('deny mkdirat /').target, '/');
});

test('parseViolationLine: empty input is nothing, unknown text is kept as other', () => {
  assert.equal(parseViolationLine(''), null);
  assert.equal(parseViolationLine('   '), null);
  assert.deepEqual(parseViolationLine('something odd'), { kind: KINDS.OTHER, target: '', operation: 'something odd' });
});

test('summarizeViolations: no lines, no summary', () => {
  assert.equal(summarizeViolations([]), null);
  assert.equal(summarizeViolations(undefined), null);
  assert.equal(summarizeViolations(['', '  ']), null);
});

test('summarizeViolations: a cache full of files folds into the program\'s cache folder', () => {
  const lines = [];
  for (let i = 0; i < 40; i += 1) {
    lines.push(`pip(5) deny(1) file-write-create ${HOME}/Library/Caches/pip/http-v2/${i % 7}/${i}/body`);
  }
  const s = summarizeViolations(lines, { homeDir: HOME });
  assert.equal(s.entries.length, 1);
  assert.deepEqual(s.entries[0], {
    kind: KINDS.WRITE,
    target: `${HOME}/Library/Caches/pip/http-v2`,
    folder: true,
    count: 40,
    operations: ['file-write-create'],
  });
  assert.equal(s.total, 40);
});

test('summarizeViolations: two programs under ~/Library/Caches stay apart', () => {
  const s = summarizeViolations([
    `a(1) deny(1) file-write-create ${HOME}/Library/Caches/prisma/engines/1`,
    `a(1) deny(1) file-write-create ${HOME}/Library/Caches/prisma/engines/2`,
    `b(2) deny(1) file-write-data ${HOME}/Library/Caches/other/file`,
  ], { homeDir: HOME });
  assert.deepEqual(s.entries.map((e) => [e.target, e.count, !!e.folder]), [
    [`${HOME}/Library/Caches/other/file`, 1, false],
    [`${HOME}/Library/Caches/prisma/engines`, 2, true],
  ]);
});

test('summarizeViolations: single files in the home folder are not folded into the home folder', () => {
  const s = summarizeViolations([
    `x(1) deny(1) file-write-create ${HOME}/.a`,
    `x(1) deny(1) file-write-create ${HOME}/.b`,
  ], { homeDir: HOME });
  assert.deepEqual(s.entries.map((e) => e.target), [`${HOME}/.a`, `${HOME}/.b`]);
});

test('summarizeViolations: repeated lines count once per resource, with every operation', () => {
  const s = summarizeViolations([
    `x(1) deny(1) file-write-create ${HOME}/out.txt`,
    `x(1) deny(1) file-write-data ${HOME}/out.txt`,
    'deny network-outbound example.com:443 (host is not on the allow list)',
    'deny network-outbound example.com:443 (host is not on the allow list)',
  ], { homeDir: HOME });
  assert.equal(s.entries.length, 2);
  assert.deepEqual(s.entries[0].operations, ['file-write-create', 'file-write-data']);
  assert.equal(s.entries[1].kind, KINDS.NETWORK);
  assert.equal(s.entries[1].count, 2);
  assert.equal(s.entries[1].reason, 'host is not on the allow list');
});

test('summarizeViolations: entries are ordered write, read, network, direct', () => {
  const s = summarizeViolations([
    'psql(7) deny(1) network-outbound 10.0.0.5:5432',
    'deny network-outbound a.example:443 (host is not on the allow list)',
    'x(1) deny(1) file-read-data /Users/me/.npmrc',
    'x(1) deny(1) file-write-create /Users/me/x',
  ], { homeDir: HOME });
  assert.deepEqual(s.entries.map((e) => e.kind), [KINDS.WRITE, KINDS.READ, KINDS.NETWORK, KINDS.DIRECT]);
});

test('summarizeViolations: the system queries every Seatbelt run makes are left out', () => {
  const noise = [
    'sh(1) deny(1) sysctl-read kern.iossupportversion',
    'curl(2) deny(1) system-info vfs.disk-space',
    'curl(2) deny(1) mach-lookup com.apple.SystemConfiguration.configd',
  ];
  assert.equal(summarizeViolations(noise, { homeDir: HOME }), null);
  const s = summarizeViolations([...noise, 'cat(3) deny(1) file-read-data /Users/me/.ssh/config'], { homeDir: HOME });
  assert.equal(s.entries.length, 1);
  assert.equal(s.total, 1);
  assert.deepEqual(s.raw, ['cat(3) deny(1) file-read-data /Users/me/.ssh/config']);
});

test('summarizeViolations: more resources than fit are counted, not listed', () => {
  const lines = [];
  for (let i = 0; i < MAX_ENTRIES + 5; i += 1) lines.push(`deny network-outbound h${i}.example:443 (host is not on the allow list)`);
  const s = summarizeViolations(lines, { homeDir: HOME });
  assert.equal(s.entries.length, MAX_ENTRIES);
  assert.equal(s.moreEntries, 5);
  assert.equal(s.total, MAX_ENTRIES + 5);
  assert.equal(s.raw.length, MAX_ENTRIES + 5);
});

test('describeForModel: one line per resource and the instruction not to work around it', () => {
  const s = summarizeViolations([
    `pip(5) deny(1) file-write-create ${HOME}/Library/Caches/pip/a/1`,
    `pip(5) deny(1) file-write-create ${HOME}/Library/Caches/pip/b/2`,
    'deny network-outbound download.pytorch.org:443 (host is not on the allow list)',
  ], { homeDir: HOME });
  const text = describeForModel(s);
  assert.match(text, /^<sandbox_blocked>\n/);
  assert.match(text, /\n<\/sandbox_blocked>$/);
  assert.match(text, /- write outside the workspace: \/Users\/me\/Library\/Caches\/pip\/ \(2 paths\)/);
  assert.match(text, /- connection to a host outside network_domains: download\.pytorch\.org:443 \(host is not on the allow list\)/);
  assert.match(text, /Do not work around it/);
  assert.match(text, /network_domains of a new call/);
});

test('describeForModel: Google Chrome refused points to chrome-headless-shell (#1474)', () => {
  // What Chrome 159 is refused first when started headless in the sandbox.
  const s = summarizeViolations([
    `Google Chrome(812) deny(1) file-write-create ${HOME}/Library/Application Support/Google/Chrome-headless/scoped_dirhTPkyW`,
    'Google Chrome(812) deny(1) mach-lookup com.apple.windowserver.active',
  ], { homeDir: HOME });
  assert.equal(s.chromium, true);
  const text = describeForModel(s);
  assert.match(text, /Do not work around it/);
  assert.match(text, /Google Chrome and the other browser apps \(Chromium, Edge, Brave\) cannot run in the sandbox at all/);
  assert.match(text, /chrome-headless-shell can, for files in the project folder \(no network\)/);
  assert.match(text, /MAC_CHROMIUM_TMPDIR="\$TMPDIR" <path to chrome-headless-shell> --no-sandbox --use-mock-keychain --user-data-dir="\$TMPDIR\/chrome"/);
  assert.match(text, /~\/Library\/Caches\/ms-playwright[^]*~\/\.cache\/puppeteer/);
  assert.match(text, /If it is not installed, or the task needs the network or the user's own browser profile, tell the user instead\.\n<\/sandbox_blocked>$/);
});

test('describeForModel: cut-short names, the headless shell and other Chromium browsers count (#1474)', () => {
  for (const line of [
    `Google Chrome He(813) deny(1) file-read-data ${HOME}/Library/Application Support/Google/Chrome/Local State`,
    `chrome-headless-(814) deny(1) file-write-create /private/var/folders/xy/T/.org.chromium.Chromium.LY8uHx`,
    `Chromium(815) deny(1) file-read-data ${HOME}/Library/Keychains/login.keychain-db`,
    `Microsoft Edge(816) deny(1) file-read-data ${HOME}/Library/Application Support/Microsoft Edge/Local State`,
    `Brave Browser H(817) deny(1) file-read-data ${HOME}/Library/Keychains/login.keychain-db`,
    'chrome-headless-(818) deny(1) network-outbound remote:*:443',
  ]) {
    const s = summarizeViolations([line], { homeDir: HOME });
    assert.equal(s.chromium, true, line);
    assert.match(describeForModel(s), /chrome-headless-shell can/, line);
  }
});

test('describeForModel: no browser note for other programs or refused system services alone (#1474)', () => {
  for (const lines of [
    // gh reading its token from the keychain needs an allowance's credential, not a browser.
    [`gh(901) deny(1) file-read-data ${HOME}/Library/Keychains/login.keychain-db`],
    // A script reading Chrome's cookies is just what the protection is for.
    [`python3.12(902) deny(1) file-read-data ${HOME}/Library/Application Support/Google/Chrome/Default/Cookies`],
    // Chrome's crash handler is no browser, and a proxy line names no process.
    [`chrome_crashpad_handler(903) deny(1) file-write-create ${HOME}/Library/Application Support/Google/Chrome/Crashpad/x`],
    ['deny network-outbound www.google.com:443 (host is not on the allow list)'],
    // A headless shell that works is refused system services on every run; they are not listed.
    ['x(1) deny(1) file-write-create /Users/me/x', 'chrome-headless-(904) deny(1) mach-lookup com.apple.pasteboard.1'],
  ]) {
    const s = summarizeViolations(lines, { homeDir: HOME });
    assert.equal(s.chromium, undefined, lines.join(' | '));
    assert.doesNotMatch(describeForModel(s), /chrome-headless-shell/, lines.join(' | '));
  }
});

test('describeForModel: without a network refusal it does not mention network_domains', () => {
  const text = describeForModel(summarizeViolations(['x(1) deny(1) file-write-create /Users/me/x'], { homeDir: HOME }));
  assert.doesNotMatch(text, /network_domains of a new call/);
  assert.equal(describeForModel(null), '');
});
