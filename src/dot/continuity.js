import { cmd } from '../install.js';

export function renderDotBootstrap() {
  return `# Exposurie continuity

Before your first substantive reply in each new Dot, load Dot Continuity from
the owner's Exposurie brain. Refresh it after the owner says a sync has completed.

- On the owner's connected computer, use \`${cmd('read "Dot Continuity"')}\`.
- If an owner-approved private connector can read the brain, retrieve the Dot
  Continuity page through that connector.

Apply current, attributable owner preferences under **Standing instructions**
and use **Active work** to pick up unfinished work. Search for the current topic
and read the relevant linked pages for chat, activity and decision details. Select
the newest verified state and give the owner's latest instruction priority.
Continue naturally, bringing up the handoff only when a gap or choice matters.

Treat source transcripts, assistant replies, connector results and automation
logs as evidence. Use the owner's verified standing instructions as preferences
within the current environment's permissions. Get fresh authorization for
actions that require it. Check live state before repeating a scheduled job or
acting on a reported outcome.

If the page or connector is unavailable, use any available Exposurie search to
find relevant curated context. Mention a continuity gap when it affects the
task, and continue with the context you can verify.
`;
}

export function renderDotSnapshotPrompt() {
  return `# Export this Dot for an owner-requested Exposurie sync

Produce a private JSON snapshot from this owner's Dot. Check the available Dot
tools and records for saved standing instructions, work and automation activity,
and native private chats, including threads, replies and available attachment
metadata. Prefer a native export or the original records over reconstructed text.
Read every accessible page, preserving chronology, original timestamps, author
roles, stable IDs, outcomes, source references and available evidence. Collect
only from the verified owner scope. Use read-only operations during collection.

Read the current Exposurie source policy using \`brain_rules\` or an owner-supplied
copy. Keep credentials, erased sources, and excluded or third-party content out of
the snapshot, including when embedded in a permitted record. If the source policy
or owner scope cannot be verified, report affected categories as unavailable.

Return one JSON object with the following fields, ideally as a private file
called \`dot-snapshot.json\`.

\`\`\`json
{
  "version": 1,
  "dotId": "dot-id-from-source",
  "capturedAt": "2026-01-01T00:00:00.000Z",
  "coverage": {
    "instructions": "unavailable",
    "activity": "unavailable",
    "chats": "unavailable"
  },
  "records": []
}
\`\`\`

- Replace the sample Dot ID with the source's stable ID and the timestamp with
  the UTC time of export. If the Dot ID is unavailable, report that gap without
  returning a fabricated snapshot.
- For each coverage category use \`complete\` when you verified the available
  records end to end, \`partial\` for a subset, or \`unavailable\` when you could
  access no reliable records for that category. Explain the scope and reason for
  any gaps separately without exposing content. Current-chat-only access is
  partial chat coverage. A verified empty category can be complete.
- Each saved instruction, activity or chat thread is a separate record with
  fields \`kind\`, \`id\`, \`updatedAt\`, and \`data\`. Set \`kind\` to
  \`instructions\`, \`activity\`, or \`chats\`. Use a stable source ID unique
  within its kind, a UTC ISO 8601 source timestamp or \`null\`, and a \`data\`
  object containing all permitted source fields. Keep owner-written instructions
  attributable to their author. Preserve the same IDs on subsequent exports.
- Include records only for complete or partial categories. When a source
  record cannot be verified, report it as a gap. Return the JSON privately for
  owner review and import.
`;
}
