import { brokenConfig, configState, noBrainAt, pointedVault, resolveVault } from '../context.js';
import { dotArchiveStatus, readDotArchive } from '../dot/archive.js';
import { renderDotBootstrap, renderDotSnapshotPrompt } from '../dot/continuity.js';
import { ERROR, OK, USAGE } from '../exit-codes.js';
import { cmd } from '../install.js';
import { expandPath, vaultState } from '../vault.js';

const OPERATIONS = new Set(['bootstrap', 'snapshot-prompt', 'status', 'history']);
const PROMPTS = { bootstrap: renderDotBootstrap, 'snapshot-prompt': renderDotSnapshotPrompt };
const KINDS = new Set(['instructions', 'activity', 'chats']);
const HISTORY_FLAGS = ['dot-id', 'kind', 'id', 'revision', 'limit', 'offset'];
const STATUS_FLAGS = ['at', 'limit', 'offset'];

function usage(message) {
  return { code: USAGE, error: { message, fix: `RUN: ${cmd('help')}` } };
}

export function dot(values = {}, positionals = []) {
  const [operation] = positionals;
  if (positionals.length !== 1 || !OPERATIONS.has(operation)) {
    return usage('dot needs one operation: bootstrap, snapshot-prompt, status, or history.');
  }
  const flags = operation === 'history' ? ['at', ...HISTORY_FLAGS] : operation === 'status' ? STATUS_FLAGS : [];
  const invalid = Object.keys(values).find(flag => !flags.includes(flag) && flag !== 'json');
  if (invalid) return usage(`dot ${operation} does not take --${invalid}.`);

  if (PROMPTS[operation]) {
    const markdown = PROMPTS[operation]();
    return { code: OK, markdown, json: { operation, prompt: markdown } };
  }

  const dotId = values['dot-id'];
  const { id, kind, revision } = values;
  if (kind !== undefined && !KINDS.has(kind)) return usage('--kind needs instructions, activity, or chats.');
  if (id !== undefined && (!id.trim() || !dotId?.trim() || !kind)) {
    return usage('--id needs a nonempty record ID plus --dot-id and --kind.');
  }
  if (dotId !== undefined && !dotId.trim()) return usage('--dot-id needs a nonempty Dot ID.');
  if (revision !== undefined && !/^[a-f0-9]{64}$/.test(revision)) {
    return usage('--revision needs a SHA-256 digest from Dot history.');
  }
  const limit = values.limit === undefined ? undefined : Number(values.limit);
  if (limit !== undefined && (!/^\d+$/.test(values.limit) || limit < 1 || limit > 100)) {
    return usage('--limit needs a whole number between 1 and 100.');
  }
  const offset = values.offset === undefined ? undefined : Number(values.offset);
  if (offset !== undefined && (!/^\d+$/.test(values.offset) || !Number.isSafeInteger(offset))) {
    return usage('--offset needs a nonnegative whole number.');
  }

  const asked = expandPath(values.at);
  const cfg = configState();
  if (!asked && cfg.status === 'unreadable') {
    return { code: ERROR, state: { vault: null, self: 'dot', brokenPointer: true }, error: brokenConfig(cfg) };
  }
  const vault = resolveVault(values.at);
  const state = vaultState(vault, 'dot');
  if (asked && !vault) {
    const pointed = pointedVault();
    return { code: USAGE, state: vaultState(pointed, 'dot'), error: noBrainAt(asked, pointed, cmd(`dot ${operation}`)) };
  }
  if (!vault) {
    return { code: ERROR, state, error: { message: 'No brain is available for the Dot archive.', fix: `RUN: ${cmd('init')}` } };
  }
  try {
    const data = operation === 'status'
      ? dotArchiveStatus(vault, { limit, offset })
      : readDotArchive(vault, { dotId, id, kind, revision, limit, offset });
    return { code: OK, state, body: [`DOT ${operation.toUpperCase()}`, JSON.stringify(data, null, 2)], json: data };
  } catch (error) {
    return { code: ERROR, state, error: { message: error.message, fix: `Check the local archive and try ${cmd('dot status')}.` } };
  }
}
