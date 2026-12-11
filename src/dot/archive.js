import { createHash, randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import {
  closeSync, constants, fsyncSync, fstatSync, linkSync, lstatSync, mkdirSync,
  openSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync,
} from 'node:fs';
import { join } from 'node:path';

const kinds = ['instructions', 'activity', 'chats'];
const coverageStates = ['complete', 'partial', 'unavailable'];
const digestPattern = /^[a-f0-9]{64}$/;
const decoder = new TextDecoder('utf-8', { fatal: true });
const digest = bytes => createHash('sha256').update(bytes).digest('hex');

function object(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function hasKeys(value, keys) {
  return object(value) && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
}

function validId(id) {
  return typeof id === 'string' && id.trim().length > 0 && id.length <= 256 && !/[\x00-\x1f\x7f]/.test(id);
}

function instant(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(value)) return null;
  const time = new Date(value);
  if (!Number.isFinite(time.getTime())) return null;
  const normalized = value.replace(/(?:\.(\d{1,3}))?Z$/, (_, fraction) => `.${(fraction || '').padEnd(3, '0')}Z`);
  return time.toISOString() === normalized ? normalized : null;
}

function validCoverage(coverage) {
  return hasKeys(coverage, kinds) && kinds.every(kind => coverageStates.includes(coverage[kind]));
}

function validRecord(record, fields) {
  return hasKeys(record, fields) && kinds.includes(record.kind) && validId(record.id) &&
    (record.updatedAt === null || Boolean(instant(record.updatedAt)));
}

function uniqueRecords(records, coverage) {
  const seen = new Set();
  for (const record of records) {
    const key = JSON.stringify([record.kind, record.id]);
    if (seen.has(key) || coverage[record.kind] === 'unavailable') return false;
    seen.add(key);
  }
  return true;
}

// Sort object keys recursively so formatting and property order do not create a new revision.
function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (object(value)) {
    const entries = Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonicalJson(value[key])}`);
    return `{${entries.join(',')}}`;
  }
  return JSON.stringify(value);
}

function parseJson(bytes) {
  return JSON.parse(decoder.decode(bytes), (_, value) => {
    if (typeof value === 'number' && (!Number.isFinite(value) || (Number.isInteger(value) && !Number.isSafeInteger(value)))) {
      throw new Error('Encode integers outside JavaScript’s safe range as strings.');
    }
    return value;
  });
}

function readRegular(path) {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    if (!fstatSync(fd).isFile()) throw new Error('The Dot archive requires regular JSON files.');
    return readFileSync(fd);
  } finally {
    closeSync(fd);
  }
}

function directory(path, create, isPrivate = false) {
  let entry;
  try {
    entry = lstatSync(path);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    if (!create) return null;
    try { mkdirSync(path, { mode: 0o700 }); }
    catch (mkdirError) { if (mkdirError.code !== 'EEXIST') throw mkdirError; }
    entry = lstatSync(path);
  }
  if (!entry.isDirectory() || (isPrivate && (entry.mode & 0o077) !== 0)) {
    throw new Error('The Dot archive requires real local directories, with owner-only access to raw/.dots and its subdirectories.');
  }
  return path;
}

function checkGitIgnore(vault) {
  const git = args => spawnSync('git', args, { cwd: vault, encoding: 'utf8' });
  const root = git(['rev-parse', '--is-inside-work-tree']);
  if (root.error?.code === 'ENOENT' || (root.status === 128 && /not a git repository/.test(root.stderr))) return;
  if (root.status !== 0 || root.stdout.trim() !== 'true') throw new Error('Could not verify Git privacy for the Dot archive.');
  const ignored = git(['check-ignore', '-q', '--', 'raw/.dots/__archive_privacy_check__.json']);
  const tracked = git(['ls-files', '--', 'raw/.dots']);
  if (ignored.status !== 0 || tracked.status !== 0 || tracked.stdout.length > 0) {
    throw new Error('Ignore /raw/.dots/ in the vault’s .gitignore and ensure the archive has no tracked files before importing.');
  }
}

function archivePaths(vault, create = false) {
  const root = realpathSync(vault);
  const rawPath = join(root, 'raw');
  const archivePath = join(rawPath, '.dots');
  const raw = directory(rawPath, false);
  let archive = raw && directory(archivePath, false, true);
  if (create) {
    checkGitIgnore(root);
    if (!raw) directory(rawPath, true);
    if (!archive) archive = directory(archivePath, true, true);
  }
  return {
    root: archive,
    records: archive && directory(join(archive, 'records'), create, true),
    snapshots: archive && directory(join(archive, 'snapshots'), create, true),
  };
}

function loadSnapshot(path, index) {
  let snapshot;
  try { snapshot = parseJson(readRegular(path)); }
  catch { throw new Error(`Dot snapshot ${index} must be a readable UTF-8 JSON file with safe numbers.`); }
  if (!hasKeys(snapshot, ['version', 'dotId', 'capturedAt', 'coverage', 'records']) || snapshot.version !== 1 ||
      !validId(snapshot.dotId) || !instant(snapshot.capturedAt) || !validCoverage(snapshot.coverage) || !Array.isArray(snapshot.records)) {
    throw new Error(`Dot snapshot ${index} has invalid metadata or coverage.`);
  }
  if (!snapshot.records.every(record => validRecord(record, ['kind', 'id', 'updatedAt', 'data']) && object(record.data)) ||
      !uniqueRecords(snapshot.records, snapshot.coverage)) {
    throw new Error(`Dot snapshot ${index} has invalid, duplicate or unavailable records.`);
  }
  return snapshot;
}

function publishJson(directoryPath, hash, bytes) {
  const path = join(directoryPath, `${hash}.json`);
  const verifyExisting = () => {
    if (!readRegular(path).equals(bytes)) throw new Error('A private Dot archive object differs from its recorded content.');
    return false;
  };
  try { return verifyExisting(); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  const temp = join(directoryPath, `.write-${randomUUID()}`);
  const handle = openSync(temp, 'wx', 0o600);
  try {
    try {
      writeFileSync(handle, bytes);
      fsyncSync(handle);
    } finally {
      closeSync(handle);
    }
    try { linkSync(temp, path); }
    catch (error) {
      if (error.code !== 'EEXIST') throw error;
      return verifyExisting();
    }
    return true;
  } finally {
    rmSync(temp, { force: true });
  }
}

export function archiveDotSnapshots(vault, files) {
  if (!Array.isArray(files) || !files.length) throw new Error('Supply one or more reviewed Dot snapshot files.');
  const snapshots = files.map((file, index) => loadSnapshot(file, index + 1));
  const paths = archivePaths(vault, true);
  let snapshotsAdded = 0;
  let recordsAdded = 0;
  for (const snapshot of snapshots) {
    const records = [];
    for (const { kind, id, updatedAt, data } of snapshot.records) {
      const ref = { kind, id, updatedAt: updatedAt === null ? null : instant(updatedAt) };
      const bytes = Buffer.from(canonicalJson({ version: 1, dotId: snapshot.dotId, ...ref, data }));
      const hash = digest(bytes);
      if (publishJson(paths.records, hash, bytes)) recordsAdded++;
      records.push({ ...ref, sha256: hash });
    }
    records.sort((a, b) => a.sha256.localeCompare(b.sha256));
    const manifest = Buffer.from(canonicalJson({
      version: 1, dotId: snapshot.dotId, capturedAt: instant(snapshot.capturedAt), coverage: snapshot.coverage, records,
    }));
    if (publishJson(paths.snapshots, digest(manifest), manifest)) snapshotsAdded++;
  }
  return { snapshotsAdded, recordsAdded };
}

function archivedJson(directoryPath, hash) {
  const bytes = readRegular(join(directoryPath, `${hash}.json`));
  if (digest(bytes) !== hash) throw new Error('A private Dot archive checksum failed.');
  return parseJson(bytes);
}

function loadIndex(vault) {
  const paths = archivePaths(vault);
  const snapshots = [];
  if (paths.snapshots) {
    for (const name of readdirSync(paths.snapshots).sort()) {
      const hash = name.endsWith('.json') ? name.slice(0, -5) : null;
      if (!hash || !digestPattern.test(hash)) continue;
      const snapshot = archivedJson(paths.snapshots, hash);
      if (!hasKeys(snapshot, ['version', 'dotId', 'capturedAt', 'coverage', 'records']) || snapshot.version !== 1 ||
          !validId(snapshot.dotId) || !instant(snapshot.capturedAt) || !validCoverage(snapshot.coverage) ||
          !Array.isArray(snapshot.records) || !snapshot.records.every(ref =>
            validRecord(ref, ['kind', 'id', 'updatedAt', 'sha256']) && typeof ref.sha256 === 'string' && digestPattern.test(ref.sha256)) ||
          !uniqueRecords(snapshot.records, snapshot.coverage)) {
        throw new Error('A private Dot archive manifest is invalid.');
      }
      snapshots.push(snapshot);
    }
  }
  const dots = new Map();
  const revisions = new Map();
  for (const snapshot of snapshots.sort((a, b) => b.capturedAt.localeCompare(a.capturedAt))) {
    if (!dots.has(snapshot.dotId)) {
      dots.set(snapshot.dotId, { dotId: snapshot.dotId, capturedAt: snapshot.capturedAt, coverage: snapshot.coverage });
    }
    const { dotId, capturedAt } = snapshot;
    for (const ref of snapshot.records) {
      if (!revisions.has(ref.sha256)) revisions.set(ref.sha256, { ...ref, dotId, capturedAt });
    }
  }
  return { paths, snapshots, dots: [...dots.values()], revisions: [...revisions.values()] };
}

function pageOptions(options) {
  const { offset = 0, limit = 25 } = options;
  if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isInteger(limit) || limit < 1 || limit > 100) {
    throw new Error('Dot archive paging requires a non-negative integer offset and a limit of 1 through 100.');
  }
  return { offset, limit };
}

export function dotArchiveStatus(vault, options = {}) {
  const { offset, limit } = pageOptions(options);
  const { paths, dots, snapshots, revisions } = loadIndex(vault);
  return {
    archive: paths.root ? 'raw/.dots' : null,
    snapshots: snapshots.length,
    records: revisions.length,
    totalDots: dots.length,
    offset,
    limit,
    dots: dots.slice(offset, offset + limit),
  };
}

function includeData(path, ref) {
  const record = archivedJson(path, ref.sha256);
  if (!hasKeys(record, ['version', 'dotId', 'kind', 'id', 'updatedAt', 'data']) ||
      record.version !== 1 || record.dotId !== ref.dotId || record.kind !== ref.kind || record.id !== ref.id ||
      record.updatedAt !== ref.updatedAt || !object(record.data)) {
    throw new Error('A private Dot archive record does not match its manifest.');
  }
  return { ...ref, data: record.data };
}

export function readDotCaptureManifests(vault) {
  return loadIndex(vault).snapshots;
}

function currentRecords({ paths, revisions, snapshots }, filter) {
  const records = [];
  const seen = new Set();
  for (const ref of revisions) {
    const key = JSON.stringify([ref.dotId, ref.kind, ref.id]);
    if (seen.has(key)) continue;
    seen.add(key);
    if (filter(ref, snapshots)) records.push(includeData(paths.records, ref));
  }
  return records;
}

export function readCurrentDotRecords(vault, { filter = () => true } = {}) {
  return currentRecords(loadIndex(vault), filter);
}

export function readDotStagingSource(vault, { filter = () => true } = {}) {
  const index = loadIndex(vault);
  return { manifests: index.snapshots, records: currentRecords(index, filter) };
}

export function readDotArchive(vault, options = {}) {
  const { dotId, kind, id, revision } = options;
  const { offset, limit } = pageOptions(options);
  if ((dotId !== undefined && !validId(dotId)) || (kind !== undefined && !kinds.includes(kind)) ||
      (id !== undefined && !validId(id)) || (revision !== undefined && (typeof revision !== 'string' || !digestPattern.test(revision)))) {
    throw new Error('Invalid Dot history filter.');
  }
  const { paths, revisions } = loadIndex(vault);
  const filtered = revisions.filter(record => (!dotId || record.dotId === dotId) && (!kind || record.kind === kind) &&
    (!id || record.id === id) && (!revision || record.sha256 === revision));
  const page = filtered.slice(offset, offset + limit);
  const records = id || revision ? page.map(ref => includeData(paths.records, ref)) : page;
  return { total: filtered.length, offset, limit, records };
}
