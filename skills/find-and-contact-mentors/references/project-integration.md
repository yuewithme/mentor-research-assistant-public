# Mentor assistant integration

Default local base URL: `http://127.0.0.1:3000`.

Useful read endpoints:

- `GET /api/health`
- `GET /api/mentors/{mentorId}`
- `GET /api/export/mentors/{mentorId}`
- `GET /api/mentors/{mentorId}/profile`
- `GET /api/mentors/{mentorId}/questions`
- `GET /api/mentors/{mentorId}/draft`
- `POST /api/mentors/{mentorId}/codex-review`
- `GET /api/user-profile`

The mentor export includes mentor sources, papers, documents, readings,
evidence, profiles/themes, questions, drafts, and revisions; it excludes PDF
binaries. Use `scripts/fetch_mentor_context.mjs` to reduce it to one selected
question and relevant readings.

`mentorctl workflow` supplies resumable checkpoints and the single normal
research-field gate. After catalog import, have Codex write and validate a
field plan with `workflow import-field-plan`. Ask the user to choose one field,
then run `workflow choose-field`; it automatically checkpoints three classic
and three recent papers and requires no paper-list review. The remote
Paddle parser supplies page-preserving layout extraction. Qwen may remain for
optional bulk extraction, but Codex owns identity decisions, paper
interpretation, cross-paper analysis, question selection, factual review, and
final writing.

Only the six checkpointed paper IDs may enter `workflow import-reading`, and
all six must complete before profile generation. Continue through profile,
automatic selection of one first-email-safe question, and draft generation
without asking the user again. Pause only for an explicit exception such as an
insufficient 3+3 set, unresolved attribution, unavailable full text, broken
parsing, or failed evidence validation. The user next reviews the final email.

Do not run Qwen profile/question/draft commands as final authority while this
skill is active. Treat existing Qwen artifacts as untrusted drafts.

After Codex has verified at least two full-text readings, use `codex-review`
to persist the final profile, exactly one first-email question, and the
sentence-grounded review draft. The endpoint is idempotent by mentor and
prompt version, rejects unknown paper/evidence IDs, and always leaves the
draft as `draft / not_contacted`. A connected email tool may send it only
after the user explicitly approves the exact recipients, subject, and final
body.

On resume, inspect `mentorctl workflow status`, continue the recorded next safe
action, and do not replay an ambiguous external call until its server-side
effect has been reconciled. For code changes, preserve existing work, run
targeted tests, and use intentional commits and pull requests.

Never commit `.env`, PDFs, personal profile exports, real mentor cases, email
drafts, sent-email records, parser artifacts, or local context packets.
