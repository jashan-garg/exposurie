import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const BIN = join(ROOT, 'bin', 'exposurie.js');
const SENTINEL = 'Review the draft with me before publishing.';

function fixture(t) {
  const home = mkdtempSync(join(tmpdir(), 'exposurie-dot-test-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const env = { ...process.env, HOME: home, USERPROFILE: home, APPDATA: join(home, 'AppData', 'Roaming'), LOCALAPPDATA: join(home, 'AppData', 'Local') };
  const vault = join(home, 'brain');
  function invoke(cwd, ...args) {
    const result = spawnSync(process.execPath, [BIN, ...args], { env, cwd, encoding: 'utf8' });
    assert.ifError(result.error);
    assert.equal(result.stderr, '');
    return result;
  }
  const run = (...args) => invoke(home, ...args);
  const result = run('scaffold');
  assert.ok(existsSync(vault), result.stdout);
  function snapshot(name, data) {
    const path = join(home, name);
    writeFileSync(path, JSON.stringify(data), { mode: 0o600 });
    return path;
  }
  return { vault, run, snapshot, runFromRepository: (...args) => invoke(ROOT, ...args) };
}

function asJson(result, code = 0) {
  assert.equal(result.status, code, result.stdout);
  return JSON.parse(result.stdout);
}

function capture(at = '2026-01-01T08:00:00Z', text = SENTINEL) {
  return {
    version: 1,
    dotId: 'example-dot',
    capturedAt: at,
    coverage: { instructions: 'complete', activity: 'partial', chats: 'partial' },
    records: [
      { kind: 'instructions', id: 'draft-review', updatedAt: at, data: { author: 'owner', text } },
      { kind: 'activity', id: 'notes-task', updatedAt: null, data: { status: 'awaiting-review' } },
      { kind: 'chats', id: 'draft-chat', updatedAt: null, data: { messages: [{ author: 'owner', text: 'Use the project notes.' }] } },
    ],
  };
}

test('Dot prompts are copy-ready Markdown, with structured output when requested', t => {
  const { run } = fixture(t);
  const prompt = run('dot', 'bootstrap');
  assert.equal(prompt.status, 0);
  assert.match(prompt.stdout, /^# Exposurie continuity\n/);
  assert.match(prompt.stdout, /exposurie read "Dot Continuity"/);
  assert.doesNotMatch(prompt.stdout, /EXIT 0|pages ·/);
  const snapshot = asJson(run('dot', 'snapshot-prompt', '--json'));
  assert.match(snapshot.prompt, /"coverage":/);
  assert.match(snapshot.prompt, /source policy/);
  assert.match(snapshot.prompt, /unavailable/);
  assert.equal(run('dot', 'bootstrap', '--kind', 'activity').status, 2);
  assert.equal(run('dot', 'history', '--id', 'draft-review').status, 2);
});

test('manual sync archives and stages reviewed records, then resumes after abort', async t => {
  const { vault, run, snapshot, runFromRepository } = fixture(t);
  const file = snapshot('reviewed snapshot.json', capture());

  const help = run('sync', '--dot-archive', file, '--help');
  assert.equal(help.status, 0);
  assert.equal(asJson(run('dot', 'status', '--json')).archive, null);
  assert.equal(asJson(run('sync', '--done', '--dot-archive', file, '--json'), 2).exit, 2);
  assert.equal(asJson(run('dot', 'status', '--json')).archive, null);

  const staged = asJson(runFromRepository('sync', '--dot-archive', file, '--json'));
  assert.equal(staged.fromDot, 4);
  assert.deepEqual(staged.dotArchive, { snapshotsAdded: 1, recordsAdded: 3 });
  const contents = readFileSync(join(staged.dir, 'conversations.md'), 'utf8');
  assert.match(contents, /\*\*DOT RECORD:\*\*/);
  assert.match(contents, /"status": "awaiting-review"/);
  assert.match(contents, /"kind": "coverage"/);
  assert.ok(contents.includes(SENTINEL));
  assert.doesNotMatch(contents, /\*\*THEM:\*\*/);
  assert.match(readFileSync(join(staged.dir, 'MANIFEST.md'), 'utf8'), /dot\/native\/instructions/);
  assert.equal(execFileSync('git', ['ls-files', '--', 'raw/.dots'], { cwd: vault, encoding: 'utf8' }), '');
  assert.equal(asJson(run('sync', '--abort', '--json')).exit, 0);
  assert.equal(asJson(run('dot', 'status', '--json')).snapshots, 1);
  assert.equal(asJson(run('sync', '--json')).fromDot, 4);

  await new Promise(resolve => setTimeout(resolve, 40));
  writeFileSync(join(vault, 'wiki', 'syntheses', 'Dot Continuity.md'), '# Dot Continuity\n\n## Standing instructions\n\nReview drafts before publishing.\n');
  assert.equal(asJson(run('sync', '--done', '--json')).advanced, true);
  assert.equal(asJson(run('sync', '--json')).staged, 0);
  assert.match(run('read', 'Dot Continuity').stdout, /Review drafts before publishing/);
});

test('the archive keeps revisions, restricts their output, and obeys an explicit vault', t => {
  const { vault, run, snapshot } = fixture(t);
  const first = snapshot('first.json', capture());
  const next = snapshot('next.json', capture('2026-01-02T08:00:00Z', 'Send drafts to me for review.'));
  const bad = snapshot('bad.json', { ...capture(), records: [{ kind: 'other' }] });

  assert.equal(run('sync', '--at', join(vault, 'typo'), '--dot-archive', first).status, 2);
  assert.equal(run('sync', '--dot-archive', first, '--dot-archive', bad).status, 1);
  assert.equal(asJson(run('dot', 'status', '--json')).archive, null);

  const result = asJson(run('sync', '--at', vault, '--dot-archive', first, '--dot-archive', next, '--json'));
  assert.deepEqual(result.dotArchive, { snapshotsAdded: 2, recordsAdded: 4 });
  const history = asJson(run('dot', 'history', '--dot-id', 'example-dot', '--kind', 'instructions', '--json'));
  assert.equal(history.total, 2);
  assert.ok(history.records.every(record => !Object.hasOwn(record, 'data')));
  const { sha256 } = history.records.at(-1);
  const exact = asJson(run('dot', 'history', '--revision', sha256, '--json'));
  assert.equal(exact.total, 1);
  assert.equal(exact.records[0].data.text, SENTINEL);
  const page = asJson(run('dot', 'history', '--limit', '1', '--offset', '1', '--json'));
  assert.equal(page.total, 4);
  assert.equal(page.records.length, 1);
});

test('an existing Git brain has to ignore the private archive', t => {
  const { vault, run, snapshot } = fixture(t);
  const file = snapshot('reviewed.json', capture());
  writeFileSync(join(vault, '.gitignore'), 'unrelated\n');
  const rejected = run('sync', '--dot-archive', file);
  assert.equal(rejected.status, 1);
  assert.match(rejected.stdout, /Ignore \/raw\/\.dots\//);
  assert.equal(asJson(run('dot', 'status', '--json')).archive, null);
});

test('a complete capture records that an earlier instruction is absent while preserving history', t => {
  const { run, snapshot } = fixture(t);
  const first = snapshot('first.json', capture());
  const next = snapshot('newer.json', {
    ...capture('2026-01-02T08:00:00Z'),
    coverage: { instructions: 'complete', activity: 'unavailable', chats: 'unavailable' },
    records: [],
  });
  const stage = asJson(run('sync', '--dot-archive', first, '--dot-archive', next, '--json'));
  const evidence = readFileSync(join(stage.dir, 'conversations.md'), 'utf8');
  assert.match(evidence, /"missingFromCompleteCapture": \[\s+"draft-review"/);
  assert.match(evidence, /"reconciliation": "missing-from-complete-capture"/);
  const oldInstruction = asJson(run('dot', 'history', '--dot-id', 'example-dot', '--kind', 'instructions', '--id', 'draft-review', '--json'));
  assert.equal(oldInstruction.records[0].data.text, SENTINEL);
});
