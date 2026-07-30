# Application adapter

Read this file only when the mentor-research-assistant application or
`mentorctl` is available. The application implements storage and workflow
commands; it does not replace the Skill's research judgment.

## Read model

Default local base URL: `http://127.0.0.1:3000`.

- `GET /api/health`
- `GET /api/mentors/{mentorId}`
- `GET /api/export/mentors/{mentorId}`
- `GET /api/mentors/{mentorId}/profile`
- `GET /api/mentors/{mentorId}/questions`
- `GET /api/mentors/{mentorId}/draft`
- `GET /api/user-profile`

The mentor export contains sources, papers, documents, readings, evidence,
profiles/themes, questions, drafts, and revisions. It excludes PDF binaries.
Use `scripts/fetch_mentor_context.mjs` for a read-only projection of the
selected question and relevant readings.

## Workflow commands

`mentorctl workflow` provides persisted transitions and replay protection:

1. `init` and `discover` create the scope and candidates.
2. `review-candidates` persists Codex identity decisions.
3. `collect-papers` exports an attribution worksheet.
4. `import-papers` accepts only Codex-approved records.
5. `workflow import-field-plan` stores the Codex field artifact.
6. `workflow choose-field` records the only normal mid-run user choice and
   locks three classic plus three recent papers.
7. `import-reading` accepts only the locked paper IDs and validated artifacts.
8. Enforce `all six must complete before profile generation`; only then run
   profile, question, and draft commands.

Qwen may remain for optional bulk extraction. Treat its output as an untrusted
intermediate artifact. Codex owns identity, paper interpretation, cross-paper
analysis, question selection, factual review, and final writing.

## Final artifact import

Use `POST /api/mentors/{mentorId}/codex-review` to persist:

- one evidence-separated research profile;
- exactly one first-email-safe question;
- one sentence-grounded review draft.

The endpoint is idempotent by mentor and prompt version. It rejects unknown
paper/evidence IDs, validates the review package, and always writes
`draft / not_contacted`. It does not accept a send state.

## Resume and reconciliation

Run `mentorctl workflow status` and continue the recorded next safe action.
Completed steps must return a resumed result instead of repeating external
calls.

If a request may have reached the server but its response was lost, reconcile
server state before clearing the pending step. Never blindly replay paid or
non-idempotent actions.

## Repository boundary

Never commit `.env`, PDFs, personal profiles, real mentor cases, email drafts,
sent-email records, parser artifacts, local workflow state, or context packets.
