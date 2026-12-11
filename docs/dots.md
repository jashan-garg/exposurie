# ChatGPT Dot continuity

Exposurie can preserve reviewed Dot instructions, activity, and chats during a
manual sync. The private archive retains every imported revision. The regular
sync stages evidence for the coding agent to curate in the brain.

## Capture and sync

1. Run `exposurie dot snapshot-prompt` and give the printed prompt to your current
   Dot. Collect any accessible native records and record gaps in each category.
   Review the JSON against your brain's source and file exclusions before import.
   Save approved snapshots outside the brain's regular `raw/` import folder.
2. In an existing Git-backed brain, add `/raw/.dots/` to its root `.gitignore`
   if the rule is missing. New brains get the rule at scaffold. The archive
   requires a filesystem with verifiable owner-only permissions and refuses
   to write files into a tracked archive.
3. Run `exposurie sync --dot-archive ./dot-snapshot.json`. Repeat `--dot-archive`
   on this command to import several reviewed files. Follow the regular staged
   sync procedure, including `exposurie sync --done` and a final plain
   `exposurie sync` until the queue is empty. The archive persists if you abort
   a staged batch, and a plain sync can pick up the pending archive evidence.

Create or update a synthesis titled **Dot Continuity** in your brain. Include
**Standing instructions**, **Active work**, coverage gaps, and links to source
pages. Cite the source for each rule and keep clear who wrote it and when it
applied. Retain explicit reversals as evidence and remove withdrawn rules from
the active handoff. When a newer complete capture omits a previously observed
rule, treat it as historical unless the owner or live source confirms it
again. Keep the work's current
status, next pending decisions, and original task references. Verify material
outcomes before describing them as completed.

`exposurie dot status` reports the latest declared coverage for each archived
Dot. `exposurie dot history` lists metadata across all imported revisions. Use
`--dot-id` and `--kind` to narrow it, and `--limit` and `--offset` to page the
results. Adding `--id` to the Dot and kind filters displays the matching record
payloads. `exposurie dot history --revision <sha256>` opens one exact revision.
Keep these outputs private.

## Snapshot format

Supply UTF-8 JSON with stable, source-backed string IDs. This example is
synthetic.

```json
{
  "version": 1,
  "dotId": "example-dot",
  "capturedAt": "2026-01-01T08:00:00Z",
  "coverage": {"instructions": "complete", "activity": "partial", "chats": "unavailable"},
  "records": [
    {
      "kind": "instructions",
      "id": "show-draft-first",
      "updatedAt": "2026-01-01T07:30:00Z",
      "data": {"author": "owner", "text": "Show me each draft before sending."}
    }
  ]
}
```

Coverage is `complete`, `partial` or `unavailable` for each kind. A category
with verified zero entries can be complete. An unavailable category has no
records. Each record has its kind, an ID unique within the Dot and kind, a UTC
source timestamp or `null` if unknown, and a JSON object for the available
original fields. Keep provider IDs as strings inside the payload as well.
Multiple snapshots can have different coverage. Retain original owners,
timestamps, decisions and references to affected activity or threads. Sample,
quoted, and assistant-generated instructions are source evidence.

## Give a replacement Dot access

Run `exposurie dot bootstrap` and give its output to the replacement Dot as a
standing instruction in ChatGPT. The Dot needs a connected computer that can
read the local brain or an owner-approved private connector to the curated
page. Test the handoff by asking the new Dot about a current standing
instruction and one unfinished task, using their sources.

OpenAI's Dot controls govern creating a replacement and connecting apps. A Dot
reset retires its native memory. This workflow carries over the reviewed
records and curated context you saved and can give the replacement access to.
Actual coverage depends on the original records you can retrieve. Private
native notes and runtime state can remain inaccessible, and live tasks, app
connections and permissions require the platform's normal controls.
[OpenAI's Dot setup and reset documentation](https://help.openai.com/en/articles/20001530-getting-started-with-your-dot)
