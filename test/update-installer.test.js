// Installation der geladenen Version (Issue #232).
//
// Der echte Tausch laesst sich nicht testen — er ersetzt das laufende
// Programm. Pruefbar ist dafuer alles, was davor entscheidet: welche Befehle
// mit welchen Pfaden laufen, was die Helferskripte enthalten, und vor allem,
// dass ein Fehler die laufende Installation unangetastet laesst.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { translateMessage } = require('../src/shared/i18n');
const { removeTempDir } = require('./helpers/temp-dir');

// Main hands over keys since #353; the German wording is checked through the
// catalogue.
const de = (message) => translateMessage('de', message);

const {
  createUpdateInstaller,
  buildMacRelaunchScript,
  buildLinuxAppImageScript,
  buildLinuxDirScript,
  buildWindowsSwapScript,
  buildWindowsLaunchCommand,
  encodePowerShell,
  ereEscape,
  listForeignEntries,
  macTargetBundlePath,
  readAsarPackageJson,
  shQuote,
  psQuote,
} = require('../src/main/services/update-installer');

/** A temp folder that is removed when the test `t` ends, passed or failed. */
function makeTempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'snotra-inst-test-'));
  t.after(() => removeTempDir(dir));
  return dir;
}

/**
 * A real `resources/app.asar` in a package folder, packed by @electron/asar
 * the way the release build packs it (#569).
 */
async function writeAppAsar(packageDir, pkg = { productName: 'Snotra Agent', version: '1.13.0' }) {
  const asar = require('@electron/asar');
  const src = fs.mkdtempSync(path.join(os.tmpdir(), 'snotra-asar-src-'));
  try {
    await fsp.writeFile(path.join(src, 'package.json'), JSON.stringify({ name: 'snotra', ...pkg }));
    await fsp.mkdir(path.join(src, 'src', 'main'), { recursive: true });
    await fsp.writeFile(path.join(src, 'src', 'main', 'index.js'), "'use strict';\n");
    await fsp.mkdir(path.join(packageDir, 'resources'), { recursive: true });
    await asar.createPackage(src, path.join(packageDir, 'resources', 'app.asar'));
  } finally {
    await removeTempDir(src);
  }
}

/** The folder the Windows installer has PowerShell unpack the release ZIP into. */
function extractDestination(args) {
  const [, dest] = args[args.length - 1].match(/ExtractToDirectory\('(?:[^']|'')*', '((?:[^']|'')*)'\)/);
  return dest.replace(/''/g, "'");
}

/** The script inside a `-EncodedCommand` call, and the result file it names. */
function decodeLauncher(args) {
  const text = Buffer.from(args[args.indexOf('-EncodedCommand') + 1], 'base64').toString('utf16le');
  return { text, resultFile: text.match(/^\$result {2}= '([^']+)'$/m)[1] };
}

/**
 * Installer, der keine echten Befehle ausfuehrt, aber alle mitschreibt. The
 * Windows launcher reports a started helper unless `onQuiet` says otherwise.
 */
function makeInstaller({ onRun, onQuiet } = {}) {
  const runs = [];
  const launches = [];
  const quiets = [];
  const installer = createUpdateInstaller({
    getPid: () => 4242,
    run: async (cmd, args) => {
      runs.push({ cmd, args });
      if (onRun) return onRun(cmd, args);
      return '';
    },
    spawnDetached: (cmd, args, options) => { launches.push({ cmd, args, options }); },
    runQuiet: async (cmd, args, options) => {
      quiets.push({ cmd, args, options });
      if (onQuiet) return onQuiet(cmd, args, options);
      // PowerShell's UTF-8 comes with a byte order mark.
      await fsp.writeFile(decodeLauncher(args).resultFile, '\uFEFF{"ok":true,"pid":77}');
      return 0;
    },
  });
  return { installer, runs, launches, quiets };
}

test('Pfade werden fuer beide Skriptsprachen sicher eingebettet', () => {
  assert.equal(shQuote("/Apps/Kon's App.app"), `'/Apps/Kon'\\''s App.app'`);
  assert.equal(psQuote("C:\\Kon's App"), "'C:\\Kon''s App'");
});

const POSIX_FILES = Object.freeze({
  version: '1.8.0',
  logFile: '/home/k/.config/Snotra AI/update-install.log',
  statusFile: '/home/k/.config/Snotra AI/update-install-failed.json',
  pendingFile: '/home/k/.config/Snotra AI/update-install-pending.json',
});

/** `a` comes before `b` in `text`, and both are there. */
function assertOrder(text, ...parts) {
  let at = -1;
  for (const part of parts) {
    const next = text.indexOf(part, at + 1);
    assert.ok(next > at, `"${part}" should follow the previous step`);
    at = next;
  }
}

// What the scripts do is run for real in update-installer-posix.test.js
// (#1003); here only what they are built from.
test('the macOS helper waits, starts the new bundle, and deletes the backup only once it has started', () => {
  const script = buildMacRelaunchScript({
    pid: 99,
    appBundlePath: '/Applications/Snotra AI.app',
    targetBundlePath: '/Applications/Snotra Agent.app',
    backupPath: '/Applications/.snotra-old-1.app',
    workDir: '/tmp/snotra-update',
    ...POSIX_FILES,
  });
  assert.match(script, /^#!\/bin\/sh\npid=99\n/);
  assert.ok(script.includes(`logfile=${shQuote(POSIX_FILES.logFile)}`));
  assert.ok(script.includes(`pending=${shQuote(POSIX_FILES.pendingFile)}`));
  assert.ok(script.includes("app='/Applications/Snotra AI.app'"), 'a rollback puts the old bundle at its old path');
  assert.ok(script.includes("target='/Applications/Snotra Agent.app'"));
  assert.ok(script.includes("pattern='/Applications/Snotra Agent\\.app/Contents/'"), 'pkill matches the path literally');
  assertOrder(script, 'if ! wait_for_quit', 'announce_start', 'open -W -n "$target"', 'if await_start',
    'rm -rf "$backup"', 'confirmed', 'stop_new', 'record start', 'if roll_back', 'open "$app"');
});

test('the AppImage helper keeps the old file until the new one has started', () => {
  const script = buildLinuxAppImageScript({
    pid: 7,
    appImagePath: '/home/k/Apps/Snotra.AppImage',
    stagedPath: '/home/k/Apps/Snotra.AppImage.new-1',
    backupPath: '/home/k/Apps/Snotra.AppImage.old-1',
    workDir: '/tmp/snotra-update',
    ...POSIX_FILES,
  });
  assert.ok(script.includes("image='/home/k/Apps/Snotra.AppImage'"));
  assert.ok(script.includes("backup='/home/k/Apps/Snotra.AppImage.old-1'"));
  assertOrder(script, 'if ! wait_for_quit', 'mv -f "$image" "$backup"', 'mv -f "$staged" "$image"',
    'chmod 755 "$image"', 'announce_start', '"$image" >/dev/null 2>&1 &', 'if await_start "$child"',
    'rm -f "$backup"', 'confirmed', 'stop_new "$child"', 'record start', 'mv -f "$backup" "$image"', 'exec "$image"');
});

test('the Linux folder helper puts the old version back when either move or the start fails', () => {
  const script = buildLinuxDirScript({
    pid: 7,
    installDir: '/home/k/apps/snotra-ai',
    stagedDir: '/home/k/apps/.snotra-new-1',
    backupDir: '/home/k/apps/.snotra-old-1',
    workDir: '/tmp/snotra-update',
    binaryName: 'Snotra Agent',
    previousBinaryName: 'Snotra AI',
    ...POSIX_FILES,
  });
  assert.ok(script.includes("bin='/home/k/apps/snotra-ai/Snotra Agent'"));
  assert.ok(script.includes("oldbin='/home/k/apps/snotra-ai/Snotra AI'"), 'a rollback starts the old name (#794)');
  // Der Rueckweg muss im Fehlerzweig stehen, sonst steht der Nutzer ohne App da.
  assert.match(script, /if ! out=\$\(mv "\$staged" "\$install" 2>&1\); then\n {2}mv "\$backup" "\$install"\n/);
  assertOrder(script, 'if ! wait_for_quit', 'mv "$install" "$backup"', 'mv "$staged" "$install"',
    'announce_start', '"$bin" >/dev/null 2>&1 &', 'if await_start "$child"', 'rm -rf "$backup"', 'confirmed',
    'stop_new "$child"', 'record start', 'rm -rf "$install"', 'mv "$backup" "$install"', 'relaunch_old');
});

test('a time-out of the helper is given in seconds and checked in steps of 0.2 seconds', () => {
  const script = buildLinuxDirScript({
    pid: 7, installDir: '/a/app', stagedDir: '/a/.new', backupDir: '/a/.old', workDir: '/w',
    ...POSIX_FILES, quitSeconds: 3, startSeconds: 2,
  });
  assert.match(script, /\[ "\$i" -ge 15 \] && return 1/);
  assert.match(script, /if \[ "\$i" -ge 10 \]; then\n {6}reason='the new version did not start within 2 seconds'/);
  assert.ok(script.includes("record swap 'the app did not quit within 3 seconds'"));
});

test('ereEscape makes a path a literal pattern for pkill', () => {
  assert.equal(ereEscape('/A (1)/x.app/C+[d]{e}|f^$*?\\'), '/A \\(1\\)/x\\.app/C\\+\\[d\\]\\{e\\}\\|f\\^\\$\\*\\?\\\\');
});

const WINDOWS_SCRIPT_ARGS = Object.freeze({
  pid: 1234,
  installDir: 'C:\\Users\\k\\Snotra Agent',
  stagedDir: 'C:\\Users\\k\\.snotra-new-1\\Snotra Agent-win32-x64',
  stageRoot: 'C:\\Users\\k\\.snotra-new-1',
  backupDir: 'C:\\Users\\k\\.snotra-old-1',
  workDir: 'C:\\Temp\\snotra-update',
  logFile: 'C:\\Users\\k\\AppData\\Roaming\\Snotra Agent\\update-install.log',
  statusFile: 'C:\\Users\\k\\AppData\\Roaming\\Snotra Agent\\update-install-failed.json',
  pendingFile: 'C:\\Users\\k\\AppData\\Roaming\\Snotra Agent\\update-install-pending.json',
  startedFile: 'C:\\Temp\\snotra-update\\helper-started',
  version: '1.13.0',
});

test('das Windows-Skript wartet auf den Prozess und macht den Tausch rueckgaengig', () => {
  const script = buildWindowsSwapScript(WINDOWS_SCRIPT_ARGS);
  assert.match(script, /\$procId {2}= 1234/);
  assert.match(script, /Get-Process -Id \$procId/);
  assert.match(script, /Move-WithRetry \$install \$backup/);
  assert.match(script, /} catch \{\n {4}Move-WithRetry \$backup \$install\n {4}throw/);
  assert.match(script, /\$exe {5}= Join-Path \$install 'Snotra Agent\.exe'/);
  assert.match(script, /\$new = Start-Process -FilePath \$exe -PassThru/);
});

// #442: The app is usually started from its own folder, and a folder that is
// some process's working directory cannot be renamed on Windows.
test('das Windows-Skript arbeitet ausserhalb des App-Ordners', () => {
  const script = buildWindowsSwapScript(WINDOWS_SCRIPT_ARGS);
  const setLocation = script.indexOf('Set-Location -LiteralPath (Split-Path -Parent $install)');
  assert.ok(setLocation > 0);
  assert.ok(setLocation < script.indexOf('Move-WithRetry $install $backup'));
});

test('das Windows-Skript versucht jeden Zug mehrmals, bevor es aufgibt', () => {
  const script = buildWindowsSwapScript(WINDOWS_SCRIPT_ARGS);
  assert.match(script, /function Move-WithRetry\(\[string\]\$from, \[string\]\$to\)/);
  assert.match(script, /if \(\$i -ge 40\) \{ throw \}/);
  assert.match(script, /Start-Sleep -Milliseconds 500/);
  // Every move of a folder goes through the retry, none around it.
  assert.doesNotMatch(script.replace(/function Move-WithRetry[\s\S]*?\n\}\n/, ''), /Move-Item/);
});

// #654: the launcher holds the app back until the script demonstrably runs.
test('the Windows script reports that it runs before it waits for the app', () => {
  const script = buildWindowsSwapScript(WINDOWS_SCRIPT_ARGS);
  assert.match(script, /\$started = 'C:\\Temp\\snotra-update\\helper-started'/);
  const report = script.indexOf('Set-Content -LiteralPath $started -Value $PID');
  assert.ok(report > 0);
  assert.ok(report < script.indexOf('while ((Get-Date) -lt $deadline)'));
});

const LAUNCH_ARGS = Object.freeze({
  script: 'C:\\Users\\Kon Rad\\AppData\\Local\\Temp\\snotra-update\\swap.ps1',
  cwd: "C:\\Users\\k\\Kon's tools",
  outputFile: 'C:\\Users\\k\\AppData\\Roaming\\Snotra Agent\\update-install-output.log',
  startedFile: 'C:\\Temp\\snotra-update\\helper-started',
  resultFile: 'C:\\Temp\\snotra-update\\helper-launch.json',
});

// #654: a child of the app dies with the app; a process the child starts does not.
test('the Windows launcher starts the swap script as a process of its own and waits for its report', () => {
  const text = buildWindowsLaunchCommand(LAUNCH_ARGS);
  assert.ok(text.includes(
    "Start-Process -FilePath 'powershell.exe' -ArgumentList '-NoProfile -NonInteractive -ExecutionPolicy Bypass"
      + ' -WindowStyle Hidden -File "C:\\Users\\Kon Rad\\AppData\\Local\\Temp\\snotra-update\\swap.ps1"\'',
  ));
  assert.ok(text.includes(" -WorkingDirectory 'C:\\Users\\k\\Kon''s tools' "));
  assert.match(text, /-RedirectStandardError \$output -PassThru/);
  assert.match(text, /while \(-not \(Test-Path -LiteralPath \$started\)\)/);
  assert.match(text, /Write-Result @\{ ok = \$true; pid = \$p\.Id \}/);
});

test('the Windows launcher reports a helper that ends early or never answers, and stops the latter', () => {
  const text = buildWindowsLaunchCommand({ ...LAUNCH_ARGS, timeoutSeconds: 12 });
  const early = text.slice(text.indexOf('if ($p.HasExited)'), text.indexOf('if ((Get-Date) -gt $deadline)'));
  assert.match(early, /Get-Content -LiteralPath \$output -Raw/);
  assert.match(early, /throw \('the helper ended before it started \(exit code '/);
  const late = text.slice(text.indexOf('if ((Get-Date) -gt $deadline)'));
  assert.match(late, /Stop-Process -Id \$p\.Id -Force/);
  assert.match(late, /within 12 seconds/);
  assert.match(text, /\} catch \{\n {2}Write-Result @\{ ok = \$false; error = \$_\.Exception\.Message\.Trim\(\) \}\n\}/);
});

test('a PowerShell script for -EncodedCommand is UTF-16LE in base64', () => {
  assert.equal(encodePowerShell('ä\n'), Buffer.from([0xe4, 0x00, 0x0a, 0x00]).toString('base64'));
});

test('ein gescheiterter Tausch wird protokolliert, gemeldet und startet die alte Version', () => {
  const script = buildWindowsSwapScript(WINDOWS_SCRIPT_ARGS);
  assert.match(script, /\$log {5}= 'C:\\Users\\k\\AppData\\Roaming\\Snotra Agent\\update-install\.log'/);
  assert.match(script, /\$status {2}= 'C:\\Users\\k\\AppData\\Roaming\\Snotra Agent\\update-install-failed\.json'/);
  assert.match(script, /\$version = '1\.13\.0'/);
  const record = script.slice(script.indexOf('function Write-Failure'), script.indexOf('function Start-PreviousVersion'));
  assert.match(record, /Write-Log \('update failed: ' \+ \$reason\)/);
  assert.match(record, /stage = \$step; error = \$reason; log = \$log/);
  assert.match(record, /ConvertTo-Json \| Set-Content -LiteralPath \$status -Encoding UTF8/);
  assert.match(record, /Remove-Item -LiteralPath \$pending/);
  const previous = script.slice(script.indexOf('function Start-PreviousVersion'), script.indexOf('function Stop-NewVersion'));
  assert.match(previous, /if \(Test-Path -LiteralPath \$oldExe\) \{[\s\S]*Start-Process -FilePath \$oldExe/);
  const failure = script.slice(script.indexOf('} catch {\n  Write-Failure'), script.indexOf('  exit 1'));
  assert.match(failure, /Write-Failure 'swap' \$_\.Exception\.Message/);
  assert.match(failure, /Remove-Item -LiteralPath \$stage -Recurse/);
  assert.match(failure, /Start-PreviousVersion/);
  // The rollback leaves the backup alone: it is the old version again.
  assert.doesNotMatch(failure, /Remove-Item -LiteralPath \$backup/);
});

// #1067: the backup goes only once the new version has removed the pending record.
test('the Windows script keeps the backup until the new version confirms its start', () => {
  const script = buildWindowsSwapScript({ ...WINDOWS_SCRIPT_ARGS, startSeconds: 7 });
  assert.match(script, /\$pending = 'C:\\Users\\k\\AppData\\Roaming\\Snotra Agent\\update-install-pending\.json'/);
  const announce = script.indexOf('Set-Content -LiteralPath $pending -Encoding ASCII');
  const launch = script.indexOf('$new = Start-Process -FilePath $exe -PassThru');
  const cleanup = script.indexOf('Remove-Item -LiteralPath $backup -Recurse');
  assert.ok(announce > 0 && announce < launch, 'the record is there before the new version starts');
  assert.ok(launch < cleanup, 'the backup goes after the start');
  const wait = script.slice(launch, script.indexOf("if ($reason -ne '')"));
  assert.match(wait, /while \(Test-Path -LiteralPath \$pending\)/);
  assert.match(wait, /'the new version ended before it had started \(exit code ' \+ \$code/);
  assert.match(wait, /\$code = if \(\$byId\) \{ 'unknown' \} else \{ \$new\.ExitCode \}/);
  assert.match(wait, /'the new version did not start within 7 seconds'/);
  // What the user kept in the folder moves only once the new version runs.
  assert.ok(script.indexOf('foreach ($name in $carry)') > script.indexOf("if ($reason -ne '')"));
});

// #1426: Windows refused the handle of a process that ran, and the catch
// around the whole wait rolled back a version that had started.
test('the Windows script rolls back only when Start-Process fails, not when the handle is refused', () => {
  const script = buildWindowsSwapScript(WINDOWS_SCRIPT_ARGS);
  const launch = script.indexOf('$new = Start-Process -FilePath $exe -PassThru');
  const start = script.slice(script.lastIndexOf('try {', launch), script.indexOf('if ($new) {', launch));
  assert.match(start, /^try \{\n {2}\$new = Start-Process -FilePath \$exe -PassThru\n\} catch \{\n {2}\$reason = 'the new version could not be started: '/);
  const wait = script.slice(script.indexOf('if ($new) {', launch), script.indexOf("if ($reason -ne '')"));
  assert.match(wait, /try \{ \$null = \$new\.Handle \} catch \{\n {4}\$byId = \$true/);
  assert.match(wait, /try \{ \$ended = \$new\.HasExited \} catch \{\n {8}\$byId = \$true/);
  assert.match(wait, /if \(\$byId\) \{ \$ended = -not \(Get-Process -Id \$new\.Id -ErrorAction SilentlyContinue\) \}/);
  assert.doesNotMatch(wait, /could not be started/, 'nothing after the start reads as a failed start');
});

test('a Windows version that does not start is stopped, swapped back and reported as stage start', () => {
  const script = buildWindowsSwapScript(WINDOWS_SCRIPT_ARGS);
  const failed = script.slice(script.indexOf("if ($reason -ne '')"), script.indexOf('$keepBackup = $false'));
  assert.match(failed, /if \(\$new\) \{ Stop-NewVersion \$new \}/);
  assert.match(failed, /Write-Failure 'start' \$reason/);
  assert.match(failed, /Move-WithRetry \$install \$staged\n {4}Move-WithRetry \$backup \$install/);
  assert.match(failed, /Start-PreviousVersion\n {2}exit 1/);
  assert.doesNotMatch(failed, /Remove-Item -LiteralPath \$backup/);
  const stop = script.slice(script.indexOf('function Stop-NewVersion'), script.indexOf('Set-Location'));
  assert.match(stop, /CloseMainWindow\(\)/);
  assert.match(stop, /Stop-Process -Id \$proc\.Id -Force/);
});

test('ein gelungener Tausch raeumt auf und loescht eine alte Fehlermeldung', () => {
  const script = buildWindowsSwapScript(WINDOWS_SCRIPT_ARGS);
  const success = script.slice(script.indexOf('$keepBackup = $false'));
  assert.match(success, /Remove-Item -LiteralPath \$status -Force/);
  assert.match(success, /Remove-Item -LiteralPath \$stage -Recurse/);
  assert.match(success, /Remove-Item -LiteralPath \$work -Recurse/);
  assert.match(success, /if \(\$keepBackup\) \{[\s\S]*\} else \{\n {2}Remove-Item -LiteralPath \$backup -Recurse/);
});

test('fremde Eintraege im App-Ordner ziehen in den neuen Ordner mit', () => {
  const none = buildWindowsSwapScript(WINDOWS_SCRIPT_ARGS);
  assert.match(none, /\$carry {3}= @\(\)/);
  const some = buildWindowsSwapScript({
    ...WINDOWS_SCRIPT_ARGS,
    carryOver: ['Snotra Agent-win32-x64-1.12.0.zip', "Kon's notes.txt"],
  });
  assert.match(some, /\$carry {3}= @\('Snotra Agent-win32-x64-1\.12\.0\.zip', 'Kon''s notes\.txt'\)/);
  assert.match(some, /Move-WithRetry \(Join-Path \$backup \$name\) \(Join-Path \$install \$name\)/);
  // What cannot be carried over keeps the backup instead of vanishing with it.
  assert.match(some, /catch \{ \$keepBackup = \$true;/);
});

test('listForeignEntries findet, was das neue Paket nicht mitbringt, ohne auf Gross-/Kleinschreibung zu achten', async (t) => {
  const dir = makeTempDir(t);
  const installDir = path.join(dir, 'app');
  const packageDir = path.join(dir, 'pkg');
  await fsp.mkdir(path.join(installDir, 'resources'), { recursive: true });
  await fsp.mkdir(path.join(packageDir, 'Resources'), { recursive: true });
  for (const name of ['Snotra Agent.exe', 'ffmpeg.dll', 'Snotra Agent-win32-x64-1.12.0.zip', 'notes.txt']) {
    await fsp.writeFile(path.join(installDir, name), '');
  }
  for (const name of ['snotra agent.exe', 'FFMPEG.dll', 'vulkan-1.dll']) {
    await fsp.writeFile(path.join(packageDir, name), '');
  }
  assert.deepEqual(
    (await listForeignEntries(installDir, packageDir)).sort(),
    ['Snotra Agent-win32-x64-1.12.0.zip', 'notes.txt'],
  );
});

/**
 * A Windows install with POSIX paths: an app folder holding the ZIP it came
 * in, and an Expand-Archive stand-in that unpacks a package with a top-level
 * folder, as electron-forge packs it.
 */
async function prepareWindowsInstall(t) {
  const dir = makeTempDir(t);
  const installDir = path.join(dir, 'tools', 'Snotra Agent-win32-x64');
  await fsp.mkdir(installDir, { recursive: true });
  await fsp.writeFile(path.join(installDir, 'Snotra Agent.exe'), 'old');
  await fsp.writeFile(path.join(installDir, 'Snotra Agent-win32-x64-1.12.0.zip'), 'zip');
  const zip = path.join(dir, 'new.zip');
  await fsp.writeFile(zip, 'zip');
  const onRun = async (cmd, args) => {
    const dest = extractDestination(args);
    await fsp.mkdir(path.join(dest, 'Snotra Agent-win32-x64'), { recursive: true });
    await fsp.writeFile(path.join(dest, 'Snotra Agent-win32-x64', 'Snotra Agent.exe'), 'new');
    await writeAppAsar(path.join(dest, 'Snotra Agent-win32-x64'));
    return '';
  };
  const options = {
    filePath: zip,
    version: '1.13.0',
    target: { kind: 'windows-dir', canSelfUpdate: true, installDir },
    workDir: path.join(dir, 'work'),
    logFile: path.join(dir, 'userData', 'update-install.log'),
    statusFile: path.join(dir, 'userData', 'update-install-failed.json'),
    pendingFile: path.join(dir, 'userData', 'update-install-pending.json'),
  };
  return { dir, installDir, onRun, options };
}

test('Windows: der Helfer startet im uebergeordneten Ordner und bekommt Protokoll, Status und Mitbringsel', async (t) => {
  if (process.platform === 'win32') return t.skip('braucht POSIX-Pfade');
  const { dir, onRun, options } = await prepareWindowsInstall(t);
  const { workDir, logFile, statusFile, pendingFile } = options;
  const { installer, runs, launches, quiets } = makeInstaller({ onRun });
  const res = await installer.install(options);

  assert.deepEqual(res, { ok: true, relaunching: true, logFile });
  assert.equal(runs[0].cmd, 'powershell.exe');
  assert.equal(launches.length, 0, 'nothing is spawned detached on Windows');
  assert.equal(quiets.length, 1);
  assert.equal(quiets[0].cmd, 'powershell.exe');
  assert.deepEqual(quiets[0].options, { cwd: path.join(dir, 'tools') });
  const { text } = decodeLauncher(quiets[0].args);
  assert.ok(text.includes(`-File "${path.join(workDir, 'swap.ps1')}"`));
  assert.ok(text.includes(`$output  = ${psQuote(path.join(dir, 'userData', 'update-install-output.log'))}`));
  assert.ok(text.includes(`$started = ${psQuote(path.join(workDir, 'helper-started'))}`));

  const script = await fsp.readFile(path.join(workDir, 'swap.ps1'), 'utf8');
  assert.ok(script.includes(`$log     = ${psQuote(logFile)}`));
  assert.ok(script.includes(`$status  = ${psQuote(statusFile)}`));
  assert.ok(script.includes(`$pending = ${psQuote(pendingFile)}`));
  assert.ok(script.includes(`$started = ${psQuote(path.join(workDir, 'helper-started'))}`));
  assert.ok(script.includes("$version = '1.13.0'"));
  assert.ok(script.includes("$carry   = @('Snotra Agent-win32-x64-1.12.0.zip')"));
  assert.match(script, /\$staged {2}= '[^']*\.snotra-new-\d+\/Snotra Agent-win32-x64'/);
  assert.match(script, /\$stage {3}= '[^']*\.snotra-new-\d+'/);
});

/** After a failed helper start nothing may be left beside the app folder. */
async function assertUntouched(dir, installDir) {
  assert.deepEqual(await fsp.readdir(path.join(dir, 'tools')), ['Snotra Agent-win32-x64'], 'the staged folder is gone');
  assert.equal(await fsp.readFile(path.join(installDir, 'Snotra Agent.exe'), 'utf8'), 'old');
}

// #1424: Expand-Archive is whichever one PSModulePath turns up, and one from
// PowerShell 7 unpacked nothing without failing. .NET unpacks instead, and a
// failure ends the command instead of passing for an empty archive.
test('Windows: the ZIP is unpacked without Expand-Archive, and a failure to unpack is reported as such (#1424)', async (t) => {
  if (process.platform === 'win32') return t.skip('needs POSIX paths');
  const { dir, installDir, options } = await prepareWindowsInstall(t);
  const { installer, runs, quiets } = makeInstaller({
    onRun: async (cmd, args) => {
      // Half unpacked when it fails.
      await fsp.mkdir(extractDestination(args), { recursive: true });
      await fsp.writeFile(path.join(extractDestination(args), 'Snotra Agent.exe'), 'half');
      throw Object.assign(new Error('powershell.exe failed: the disk is full'), {
        userMessage: { key: 'update.error.commandFailed', params: { command: 'powershell.exe', output: 'the disk is full' } },
      });
    },
  });

  const res = await installer.install(options);

  assert.deepEqual(res, {
    ok: false,
    error: { key: 'update.error.commandFailed', params: { command: 'powershell.exe', output: 'the disk is full' } },
  });
  const command = runs[0].args[runs[0].args.length - 1];
  assert.doesNotMatch(command, /Expand-Archive/);
  assert.match(command, /^\$ErrorActionPreference = 'Stop'; /);
  assert.match(command, /\[System\.IO\.Compression\.ZipFile\]::ExtractToDirectory\('[^']+new\.zip', '[^']+\.snotra-new-\d+'\)$/);
  assert.equal(quiets.length, 0, 'no helper is started');
  await assertUntouched(dir, installDir);
});

// #654: as long as the app is still running, a helper that did not start can
// be reported instead of leaving the user with a closed app and the old version.
test('Windows: a helper that does not start is reported, and the app stays as it is', async (t) => {
  if (process.platform === 'win32') return t.skip('needs POSIX paths');
  const { dir, installDir, onRun, options } = await prepareWindowsInstall(t);
  const { installer } = makeInstaller({
    onRun,
    onQuiet: async (cmd, args) => {
      await fsp.writeFile(decodeLauncher(args).resultFile, JSON.stringify({
        ok: false, error: 'the helper ended before it started (exit code 1). Running scripts is disabled.',
      }));
      return 0;
    },
  });
  const res = await installer.install(options);

  assert.equal(res.ok, false);
  assert.equal(de(res.error), 'Der Update-Helfer ließ sich nicht starten: the helper ended before it started (exit code 1). Running scripts is disabled.');
  await assertUntouched(dir, installDir);
});

test('Windows: a launcher that leaves no result counts as failed, a stale one from before is not used', async (t) => {
  if (process.platform === 'win32') return t.skip('needs POSIX paths');
  const { dir, installDir, onRun, options } = await prepareWindowsInstall(t);
  await fsp.mkdir(options.workDir, { recursive: true });
  await fsp.writeFile(path.join(options.workDir, 'helper-started'), '1');
  await fsp.writeFile(path.join(options.workDir, 'helper-launch.json'), '{"ok":true,"pid":1}');
  const seen = [];
  const { installer } = makeInstaller({
    onRun,
    onQuiet: async () => {
      seen.push(fs.existsSync(path.join(options.workDir, 'helper-started')),
        fs.existsSync(path.join(options.workDir, 'helper-launch.json')));
      return 1;
    },
  });
  const res = await installer.install(options);

  assert.deepEqual(seen, [false, false], 'both files of the earlier attempt are removed before the launch');
  assert.equal(res.ok, false);
  assert.match(de(res.error), /the launcher ended with exit code 1 and left no result/);
  await assertUntouched(dir, installDir);
});

test('Windows: a launcher that cannot be spawned is reported', async (t) => {
  if (process.platform === 'win32') return t.skip('needs POSIX paths');
  const { dir, installDir, onRun, options } = await prepareWindowsInstall(t);
  const { installer } = makeInstaller({
    onRun,
    onQuiet: async () => { throw new Error('spawn powershell.exe ENOENT'); },
  });
  const res = await installer.install(options);

  assert.equal(res.ok, false);
  assert.match(de(res.error), /nicht starten: spawn powershell\.exe ENOENT$/);
  await assertUntouched(dir, installDir);
});

test('eine PID wird als Zahl eingesetzt, nie als Text', () => {
  const script = buildMacRelaunchScript({
    pid: '99; rm -rf /',
    appBundlePath: '/A/B.app',
    backupPath: '/A/C.app',
    workDir: '/tmp/x',
  });
  assert.match(script, /pid=NaN/);
  assert.doesNotMatch(script, /rm -rf \/\n/);
});

test('ohne geladene Datei passiert nichts', async (t) => {
  const { installer, runs, launches } = makeInstaller();
  const result = await installer.install({
    filePath: path.join(os.tmpdir(), 'gibt-es-nicht.dmg'),
    version: '1.8.0',
    target: { kind: 'macos-bundle', canSelfUpdate: true, appBundlePath: '/Applications/X.app' },
    workDir: makeTempDir(t),
  });
  assert.equal(result.ok, false);
  assert.match(de(result.error), /nicht mehr da/);
  assert.deepEqual(runs, []);
  assert.deepEqual(launches, []);
});

test('ein Ziel ohne Selbst-Update nennt seinen Grund und fasst nichts an', async (t) => {
  const workDir = makeTempDir(t);
  const filePath = path.join(workDir, 'snotra.deb');
  await fsp.writeFile(filePath, 'x');
  const { installer, launches } = makeInstaller();

  const result = await installer.install({
    filePath,
    version: '1.8.0',
    target: { kind: 'linux-package', canSelfUpdate: false, reason: 'Braucht Administratorrechte.' },
    workDir,
  });
  assert.deepEqual(result, { ok: false, error: 'Braucht Administratorrechte.' });
  assert.deepEqual(launches, []);
});

test('macOS: mounten, herauskopieren, pruefen, tauschen, neu starten', async (t) => {
  if (process.platform !== 'darwin') return t.skip('nur auf macOS sinnvoll');

  const root = makeTempDir(t);
  const appsDir = path.join(root, 'Applications');
  const workDir = path.join(root, 'work');
  const appBundlePath = path.join(appsDir, 'Snotra Agent.app');
  await fsp.mkdir(appBundlePath, { recursive: true });
  await fsp.writeFile(path.join(appBundlePath, 'alt.txt'), 'alte Version');
  const filePath = path.join(root, 'snotra.dmg');
  await fsp.writeFile(filePath, 'dmg');

  // hdiutil/ditto/plutil werden ersetzt: attach legt ein Schein-Bundle an,
  // ditto kopiert es, plutil meldet die erwarteten Werte.
  const { installer, runs, launches } = makeInstaller({
    onRun: async (cmd, args) => {
      if (cmd.endsWith('hdiutil') && args[0] === 'attach') {
        const mount = args[args.indexOf('-mountpoint') + 1];
        await fsp.mkdir(path.join(mount, 'Snotra Agent.app'), { recursive: true });
        return '';
      }
      if (cmd.endsWith('ditto')) {
        await fsp.cp(args[0], args[1], { recursive: true });
        return '';
      }
      if (cmd.endsWith('plutil')) {
        return JSON.stringify({ CFBundleIdentifier: 'dev.snotra-ai.app', CFBundleShortVersionString: '1.8.0' });
      }
      return '';
    },
  });

  const result = await installer.install({
    filePath,
    version: '1.8.0',
    target: { kind: 'macos-bundle', canSelfUpdate: true, appBundlePath },
    workDir,
  });

  assert.deepEqual(result, { ok: true, relaunching: true, logFile: path.join(root, 'snotra-update.log') });
  const commands = runs.map((r) => path.basename(r.cmd));
  assert.deepEqual(commands, ['hdiutil', 'ditto', 'hdiutil', 'plutil', 'xattr']);
  assert.ok(!runs[0].args.includes('-noverify'), 'the DMG checks its own checksums (#569)');
  assert.equal(runs[2].args[0], 'detach', 'das Image muss wieder ausgehaengt werden');

  // Am Ort der alten App steht jetzt die neue, die alte liegt als Sicherung daneben.
  assert.equal(fs.existsSync(path.join(appBundlePath, 'alt.txt')), false);
  const backups = (await fsp.readdir(appsDir)).filter((n) => n.startsWith('.snotra-old-'));
  assert.equal(backups.length, 1);
  assert.equal(fs.existsSync(path.join(appsDir, backups[0], 'alt.txt')), true);

  assert.equal(launches.length, 1);
  assert.equal(launches[0].cmd, '/bin/sh');
  const script = await fsp.readFile(launches[0].args[0], 'utf8');
  assert.match(script, /pid=4242/);
  assert.match(script, /open /);
});

test('macOS: eine fremde Bundle-Kennung stoppt vor dem Tausch', async (t) => {
  if (process.platform !== 'darwin') return t.skip('nur auf macOS sinnvoll');

  const root = makeTempDir(t);
  const appsDir = path.join(root, 'Applications');
  const workDir = path.join(root, 'work');
  const appBundlePath = path.join(appsDir, 'Snotra Agent.app');
  await fsp.mkdir(appBundlePath, { recursive: true });
  await fsp.writeFile(path.join(appBundlePath, 'alt.txt'), 'alte Version');
  const filePath = path.join(root, 'snotra.dmg');
  await fsp.writeFile(filePath, 'dmg');

  const { installer, launches } = makeInstaller({
    onRun: async (cmd, args) => {
      if (cmd.endsWith('hdiutil') && args[0] === 'attach') {
        await fsp.mkdir(path.join(args[args.indexOf('-mountpoint') + 1], 'Fremd.app'), { recursive: true });
        return '';
      }
      if (cmd.endsWith('ditto')) { await fsp.cp(args[0], args[1], { recursive: true }); return ''; }
      if (cmd.endsWith('plutil')) return JSON.stringify({ CFBundleIdentifier: 'com.fremd.app' });
      return '';
    },
  });

  const result = await installer.install({
    filePath,
    version: '1.8.0',
    target: { kind: 'macos-bundle', canSelfUpdate: true, appBundlePath },
    workDir,
  });

  assert.equal(result.ok, false);
  assert.match(de(result.error), /nicht Snotra Agent/);
  // A key for the dialog (#353), worded in English when English is on.
  assert.deepEqual(result.error, { key: 'update.error.wrongApp', params: { id: 'com.fremd.app' } });
  assert.equal(translateMessage('en', result.error), 'The downloaded program is not Snotra Agent (identifier com.fremd.app).');
  // Entscheidend: die laufende Installation steht unveraendert da.
  assert.equal(fs.existsSync(path.join(appBundlePath, 'alt.txt')), true);
  assert.deepEqual((await fsp.readdir(appsDir)).sort(), ['Snotra Agent.app']);
  assert.deepEqual(launches, []);
});

test('macOS: die falsche Version im Paket stoppt ebenfalls vor dem Tausch', async (t) => {
  if (process.platform !== 'darwin') return t.skip('nur auf macOS sinnvoll');

  const root = makeTempDir(t);
  const appBundlePath = path.join(root, 'Applications', 'Snotra Agent.app');
  await fsp.mkdir(appBundlePath, { recursive: true });
  const filePath = path.join(root, 'snotra.dmg');
  await fsp.writeFile(filePath, 'dmg');

  const { installer } = makeInstaller({
    onRun: async (cmd, args) => {
      if (cmd.endsWith('hdiutil') && args[0] === 'attach') {
        await fsp.mkdir(path.join(args[args.indexOf('-mountpoint') + 1], 'Snotra Agent.app'), { recursive: true });
        return '';
      }
      if (cmd.endsWith('ditto')) { await fsp.cp(args[0], args[1], { recursive: true }); return ''; }
      if (cmd.endsWith('plutil')) {
        return JSON.stringify({ CFBundleIdentifier: 'dev.snotra-ai.app', CFBundleShortVersionString: '1.2.3' });
      }
      return '';
    },
  });

  const result = await installer.install({
    filePath,
    version: '1.8.0',
    target: { kind: 'macos-bundle', canSelfUpdate: true, appBundlePath },
    workDir: path.join(root, 'work'),
  });
  assert.equal(result.ok, false);
  assert.match(de(result.error), /meldet Version 1\.2\.3, erwartet war 1\.8\.0/);
});

test('Linux-Ordner: ein Archiv ohne Programmdatei wird nicht eingespielt', async (t) => {
  if (process.platform === 'win32') return t.skip('braucht POSIX-Pfade');

  const root = makeTempDir(t);
  const installDir = path.join(root, 'apps', 'snotra-ai');
  await fsp.mkdir(installDir, { recursive: true });
  const workDir = path.join(root, 'work');
  const filePath = path.join(root, 'snotra.tar.gz');
  await fsp.writeFile(filePath, 'tar');

  const { installer, launches } = makeInstaller({
    onRun: async (cmd, args) => {
      if (cmd === 'tar') {
        // Entpackt einen Ordner ohne die erwartete Programmdatei.
        await fsp.mkdir(path.join(args[args.indexOf('-C') + 1], 'snotra-ai-1.8.0'), { recursive: true });
        return '';
      }
      return '';
    },
  });

  const result = await installer.install({
    filePath,
    version: '1.8.0',
    target: { kind: 'linux-dir', canSelfUpdate: true, installDir },
    workDir,
  });
  assert.equal(result.ok, false);
  assert.match(de(result.error), /fehlt „Snotra Agent“/);
  assert.deepEqual(launches, [], 'ohne gepruefte Dateien wird kein Helfer gestartet');
});

test('the minimal test archive is a real asar, and the reader reads it (#569)', async (t) => {
  const asar = require('@electron/asar');
  const { writeMinimalAsar } = require('./helpers/asar.js');
  const dir = makeTempDir(t);
  const file = path.join(dir, 'app.asar');
  writeMinimalAsar(file, { 'LICENSE': 'Apache-2.0', 'package.json': '{"productName":"Snotra Agent","version":"3.0.1"}' });
  // @electron/asar lists with the platform's separator.
  const listed = asar.listPackage(file, { isPack: false }).map((entry) => entry.replace(/\\/g, '/')).sort();
  assert.deepEqual(listed, ['/LICENSE', '/package.json']);
  assert.equal(asar.extractFile(file, 'package.json').toString(), '{"productName":"Snotra Agent","version":"3.0.1"}');
  assert.equal(readAsarPackageJson(file).version, '3.0.1');
});

test('readAsarPackageJson reads package.json from a packed archive (#569)', async (t) => {
  const dir = makeTempDir(t);
  await writeAppAsar(dir, { productName: 'Snotra Agent', version: '2.4.6' });
  const pkg = readAsarPackageJson(path.join(dir, 'resources', 'app.asar'));
  assert.equal(pkg.productName, 'Snotra Agent');
  assert.equal(pkg.version, '2.4.6');

  const garbage = path.join(dir, 'garbage.asar');
  await fsp.writeFile(garbage, Buffer.alloc(64, 0xff));
  assert.throws(() => readAsarPackageJson(garbage), /implausible archive header/);
  const short = path.join(dir, 'short.asar');
  await fsp.writeFile(short, Buffer.alloc(4));
  assert.throws(() => readAsarPackageJson(short), /truncated archive/);
});

// #569: a package that is not the announced version would be installed, found
// "newer" again after the restart and offered for ever.
for (const [label, pkg, pattern] of [
  ['another version', { productName: 'Snotra Agent', version: '1.12.9' }, /meldet Version 1\.12\.9, erwartet war 1\.13\.0/],
  ['another app', { productName: 'Something Else', version: '1.13.0' }, /nicht Snotra Agent \(Kennung Something Else\)/],
]) {
  test(`Windows: a package with ${label} stops before the swap`, async (t) => {
    if (process.platform === 'win32') return t.skip('braucht POSIX-Pfade');
    const dir = makeTempDir(t);
    const installDir = path.join(dir, 'tools', 'Snotra Agent-win32-x64');
    await fsp.mkdir(installDir, { recursive: true });
    await fsp.writeFile(path.join(installDir, 'Snotra Agent.exe'), 'old');
    const zip = path.join(dir, 'new.zip');
    await fsp.writeFile(zip, 'zip');

    const { installer, launches } = makeInstaller({
      onRun: async (cmd, args) => {
        const dest = extractDestination(args);
        await fsp.mkdir(dest, { recursive: true });
        await fsp.writeFile(path.join(dest, 'Snotra Agent.exe'), 'new');
        await writeAppAsar(dest, pkg);
        return '';
      },
    });
    const res = await installer.install({
      filePath: zip,
      version: '1.13.0',
      target: { kind: 'windows-dir', canSelfUpdate: true, installDir },
      workDir: path.join(dir, 'work'),
    });

    assert.equal(res.ok, false);
    assert.match(de(res.error), pattern);
    assert.deepEqual(launches, [], 'no helper for an unverified package');
    const left = (await fsp.readdir(path.join(dir, 'tools'))).filter((n) => n.startsWith('.snotra-new-'));
    assert.deepEqual(left, [], 'the unpacked package is removed again');
  });
}

test('Linux-Ordner: a package with another version is not swapped in (#569)', async (t) => {
  if (process.platform === 'win32') return t.skip('braucht POSIX-Pfade');
  const root = makeTempDir(t);
  const installDir = path.join(root, 'apps', 'snotra-ai');
  await fsp.mkdir(installDir, { recursive: true });
  const filePath = path.join(root, 'snotra.tar.gz');
  await fsp.writeFile(filePath, 'tar');

  const { installer, launches } = makeInstaller({
    onRun: async (cmd, args) => {
      if (cmd !== 'tar') return '';
      const pkgDir = path.join(args[args.indexOf('-C') + 1], 'snotra-ai-1.8.0');
      await fsp.mkdir(pkgDir, { recursive: true });
      await fsp.writeFile(path.join(pkgDir, 'Snotra Agent'), 'bin');
      await writeAppAsar(pkgDir, { productName: 'Snotra Agent', version: '1.7.9' });
      return '';
    },
  });
  const result = await installer.install({
    filePath,
    version: '1.8.0',
    target: { kind: 'linux-dir', canSelfUpdate: true, installDir },
    workDir: path.join(root, 'work'),
  });
  assert.equal(result.ok, false);
  assert.match(de(result.error), /meldet Version 1\.7\.9, erwartet war 1\.8\.0/);
  assert.deepEqual(launches, []);
  assert.deepEqual((await fsp.readdir(path.join(root, 'apps'))).filter((n) => n.startsWith('.snotra-')), []);
});

test('Linux-AppImage: die neue Datei wird danebengelegt, nicht sofort getauscht', async (t) => {
  if (process.platform === 'win32') return t.skip('braucht POSIX-Rechte');

  const root = makeTempDir(t);
  const appImagePath = path.join(root, 'Snotra.AppImage');
  await fsp.writeFile(appImagePath, 'alt');
  const workDir = path.join(root, 'work');
  const filePath = path.join(root, 'neu.AppImage');
  await fsp.writeFile(filePath, 'neu');

  const { installer, launches } = makeInstaller();
  const result = await installer.install({
    filePath,
    version: '1.8.0',
    target: { kind: 'linux-appimage', canSelfUpdate: true, appImagePath },
    workDir,
  });

  assert.deepEqual(result, { ok: true, relaunching: true, logFile: path.join(root, 'snotra-update.log') });
  assert.equal(await fsp.readFile(appImagePath, 'utf8'), 'alt', 'erst das Helferskript tauscht');
  const staged = (await fsp.readdir(root)).find((n) => n.startsWith('Snotra.AppImage.new-'));
  assert.ok(staged, 'die neue Datei liegt bereit');
  assert.equal((await fsp.stat(path.join(root, staged))).mode & 0o777, 0o755);
  assert.equal(launches.length, 1);
});

test('fehlende Schreibrechte werden erklaert, nicht durchgereicht', async (t) => {
  if (process.platform === 'win32' || process.getuid?.() === 0) {
    return t.skip('braucht POSIX-Rechte und einen Nicht-root-Nutzer');
  }
  const root = makeTempDir(t);
  const appsDir = path.join(root, 'Applications');
  const appBundlePath = path.join(appsDir, 'Snotra Agent.app');
  await fsp.mkdir(appBundlePath, { recursive: true });
  const filePath = path.join(root, 'snotra.dmg');
  await fsp.writeFile(filePath, 'dmg');
  await fsp.chmod(appsDir, 0o500);

  const { installer, runs } = makeInstaller();
  let result;
  try {
    result = await installer.install({
      filePath,
      version: '1.8.0',
      target: { kind: 'macos-bundle', canSelfUpdate: true, appBundlePath },
      workDir: path.join(root, 'work'),
    });
  } finally {
    // Writable again here, not in an after hook: those run in the order they
    // were added, so the removal from makeTempDir would come first and fail
    // on the read-only folder.
    await fsp.chmod(appsDir, 0o700);
  }

  assert.equal(result.ok, false);
  assert.match(de(result.error), /Keine Schreibrechte/);
  assert.deepEqual(runs, [], 'ohne Schreibrecht wird gar nicht erst gemountet');
});

// #794: the app was renamed from Snotra AI to Snotra Agent (#795). The updater
// takes a package under either name, and a bundle on a Mac takes the name it
// has in the disk image. The tests run from the app's own name to the other.
const { APP_NAME, PRODUCT_NAMES } = require('../src/main/app-identity');
const OTHER_NAME = PRODUCT_NAMES.find((name) => name !== APP_NAME);

test('macTargetBundlePath gives a bundle of ours the name it has in the disk image (#794)', () => {
  const none = () => false;
  assert.equal(macTargetBundlePath('/Applications/Snotra AI.app', 'Snotra Agent.app', none), '/Applications/Snotra Agent.app');
  assert.equal(macTargetBundlePath('/Applications/Snotra Agent.app', 'Snotra Agent.app', none), '/Applications/Snotra Agent.app');
  // Going back keeps working the same way.
  assert.equal(macTargetBundlePath('/Applications/Snotra Agent.app', 'Snotra AI.app', none), '/Applications/Snotra AI.app');
});

test('macTargetBundlePath keeps the path of a bundle the user named, or when the new name is taken (#794)', () => {
  const none = () => false;
  assert.equal(macTargetBundlePath('/Applications/Snotra Test.app', 'Snotra Agent.app', none), '/Applications/Snotra Test.app');
  assert.equal(macTargetBundlePath('/Applications/Snotra AI.app', 'Something.app', none), '/Applications/Snotra AI.app');
  const taken = (p) => p === '/Applications/Snotra Agent.app';
  assert.equal(macTargetBundlePath('/Applications/Snotra AI.app', 'Snotra Agent.app', taken), '/Applications/Snotra AI.app');
});

test('macOS: a bundle under the other name replaces ours and takes that name (#794)', async (t) => {
  if (process.platform !== 'darwin') return t.skip('only meaningful on macOS');
  const root = makeTempDir(t);
  const appsDir = path.join(root, 'Applications');
  const appBundlePath = path.join(appsDir, `${APP_NAME}.app`);
  await fsp.mkdir(appBundlePath, { recursive: true });
  await fsp.writeFile(path.join(appBundlePath, 'old.txt'), 'old');
  const filePath = path.join(root, 'snotra.dmg');
  await fsp.writeFile(filePath, 'dmg');

  const { installer, launches } = makeInstaller({
    onRun: async (cmd, args) => {
      if (cmd.endsWith('hdiutil') && args[0] === 'attach') {
        const mount = args[args.indexOf('-mountpoint') + 1];
        await fsp.mkdir(path.join(mount, `${OTHER_NAME}.app`), { recursive: true });
        await fsp.writeFile(path.join(mount, `${OTHER_NAME}.app`, 'new.txt'), 'new');
      }
      if (cmd.endsWith('ditto')) await fsp.cp(args[0], args[1], { recursive: true });
      if (cmd.endsWith('plutil')) {
        return JSON.stringify({ CFBundleIdentifier: 'dev.snotra-ai.app', CFBundleShortVersionString: '1.17.0' });
      }
      return '';
    },
  });
  const result = await installer.install({
    filePath,
    version: '1.17.0',
    target: { kind: 'macos-bundle', canSelfUpdate: true, appBundlePath },
    workDir: path.join(root, 'work'),
  });

  assert.deepEqual(result, { ok: true, relaunching: true, logFile: path.join(root, 'snotra-update.log') });
  const entries = (await fsp.readdir(appsDir)).sort();
  const backup = entries.find((name) => name.startsWith('.snotra-old-'));
  assert.deepEqual(entries, [backup, `${OTHER_NAME}.app`].sort());
  assert.match(backup, /^\.snotra-old-\d+\.app$/, 'the old bundle waits as the backup the helper removes');
  assert.equal(await fsp.readFile(path.join(appsDir, `${OTHER_NAME}.app`, 'new.txt'), 'utf8'), 'new');
  const script = await fsp.readFile(launches[0].args[0], 'utf8');
  assert.ok(script.includes(`target=${shQuote(path.join(appsDir, `${OTHER_NAME}.app`))}`));
  assert.ok(script.includes(`app=${shQuote(appBundlePath)}`), 'a rollback puts the old one back under its name');
  assert.ok(script.includes(`backup=${shQuote(path.join(appsDir, backup))}`));
});

test('Windows: a package under the other name is installed and started under that name (#794)', async (t) => {
  if (process.platform === 'win32') return t.skip('needs POSIX paths');
  const dir = makeTempDir(t);
  const installDir = path.join(dir, 'tools', `${APP_NAME}-win32-x64`);
  await fsp.mkdir(installDir, { recursive: true });
  await fsp.writeFile(path.join(installDir, `${APP_NAME}.exe`), 'old');
  const zip = path.join(dir, 'new.zip');
  await fsp.writeFile(zip, 'zip');
  const { installer, quiets } = makeInstaller({
    onRun: async (cmd, args) => {
      const dest = extractDestination(args);
      const pkgDir = path.join(dest, `${OTHER_NAME}-win32-x64`);
      await fsp.mkdir(pkgDir, { recursive: true });
      await fsp.writeFile(path.join(pkgDir, `${OTHER_NAME}.exe`), 'new');
      await writeAppAsar(pkgDir, { productName: OTHER_NAME, version: '1.17.0' });
      return '';
    },
  });
  const workDir = path.join(dir, 'work');
  const res = await installer.install({
    filePath: zip,
    version: '1.17.0',
    target: { kind: 'windows-dir', canSelfUpdate: true, installDir },
    workDir,
  });

  assert.equal(res.ok, true, JSON.stringify(res));
  assert.equal(quiets.length, 1);
  const script = await fsp.readFile(path.join(workDir, 'swap.ps1'), 'utf8');
  assert.ok(script.includes(`$exe     = Join-Path $install '${OTHER_NAME}.exe'`));
  assert.ok(script.includes(`$oldExe  = Join-Path $install '${APP_NAME}.exe'`), 'a rollback starts the old name');
  assert.match(script, /if \(Test-Path -LiteralPath \$oldExe\) \{\n {4}Write-Log 'starting the previous version again'\n {4}Start-Process -FilePath \$oldExe/);
  assert.match(script, /\$new = Start-Process -FilePath \$exe -PassThru/);
});

test('Linux-Ordner: a package under the other name is swapped in and started under that name (#794)', async (t) => {
  if (process.platform === 'win32') return t.skip('needs POSIX paths');
  const root = makeTempDir(t);
  const installDir = path.join(root, 'apps', 'snotra-ai');
  await fsp.mkdir(installDir, { recursive: true });
  const filePath = path.join(root, 'snotra.tar.gz');
  await fsp.writeFile(filePath, 'tar');
  const { installer, launches } = makeInstaller({
    onRun: async (cmd, args) => {
      if (cmd !== 'tar') return '';
      const pkgDir = path.join(args[args.indexOf('-C') + 1], 'snotra-1.17.0');
      await fsp.mkdir(pkgDir, { recursive: true });
      await fsp.writeFile(path.join(pkgDir, OTHER_NAME), 'bin');
      await writeAppAsar(pkgDir, { productName: OTHER_NAME, version: '1.17.0' });
      return '';
    },
  });
  const result = await installer.install({
    filePath,
    version: '1.17.0',
    target: { kind: 'linux-dir', canSelfUpdate: true, installDir },
    workDir: path.join(root, 'work'),
  });

  assert.deepEqual(result, { ok: true, relaunching: true, logFile: path.join(root, 'snotra-update.log') });
  const script = await fsp.readFile(launches[0].args[0], 'utf8');
  assert.ok(script.includes(`bin=${shQuote(path.join(installDir, OTHER_NAME))}`));
});

test('Windows: staging folders an earlier attempt left behind are removed, nothing else (#914)', async (t) => {
  if (process.platform === 'win32') return t.skip('braucht POSIX-Pfade');
  const dir = makeTempDir(t);
  const tools = path.join(dir, 'tools');
  const installDir = path.join(tools, 'Snotra Agent-win32-x64');
  await fsp.mkdir(installDir, { recursive: true });
  await fsp.writeFile(path.join(installDir, 'Snotra Agent.exe'), 'old');
  // What a failed install up to 1.20.1 left: the archive and nothing else.
  await writeAppAsar(path.join(tools, '.snotra-new-1760000000000'));
  await fsp.mkdir(path.join(tools, '.snotra-new-1760000000001.app'));
  // Not ours to remove.
  for (const name of ['.snotra-old-1760000000000', '.snotra-new-notes', 'other-tool']) {
    await fsp.mkdir(path.join(tools, name));
  }
  const zip = path.join(dir, 'new.zip');
  await fsp.writeFile(zip, 'zip');

  // This attempt fails as well: the archive brings an app.asar, but no program.
  const { installer, launches } = makeInstaller({
    onRun: async (cmd, args) => {
      const dest = extractDestination(args);
      await writeAppAsar(dest);
      return '';
    },
  });
  const res = await installer.install({
    filePath: zip,
    version: '1.13.0',
    target: { kind: 'windows-dir', canSelfUpdate: true, installDir },
    workDir: path.join(dir, 'work'),
  });

  assert.equal(res.ok, false);
  assert.match(de(res.error), /fehlt „Snotra Agent\.exe“/);
  assert.deepEqual(launches, []);
  assert.deepEqual((await fsp.readdir(tools)).sort(), [
    '.snotra-new-notes', '.snotra-old-1760000000000', 'Snotra Agent-win32-x64', 'other-tool',
  ]);
});
