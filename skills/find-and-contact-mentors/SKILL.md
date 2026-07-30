---
name: find-and-contact-mentors
description: "Run the complete evidence-grounded mentor outreach workflow with Codex as the primary reasoning agent: discover mentors from a geographic, institutional, departmental, and research scope; verify identity; collect and deduplicate publications; obtain legal full text; inspect and read papers; build mentor research profiles; develop original technical reflections and one answerable question; and draft a respectful email for human review. Use when the user asks to find professors or mentors, deeply understand a mentor's work, build mentor profiles, perform broad mentor outreach, or replace other LLMs in the mentor-research-assistant workflow."
---

# Find and Contact Mentors

Use Codex for all decisions and final reasoning. Treat the mentor assistant
application as infrastructure for storage, PDF parsing, evidence, checkpoints,
and UI—not as the authority on identity, paper meaning, questions, or email
quality.

Produce review-only drafts by default. Send an email only after the user
explicitly approves the exact recipients, subject, and final body.

In a normal run, require only two user decisions: choose one research field,
then review the final email. Resolve mentor identity, paper attribution, paper
selection, question selection, and intermediate analysis autonomously; surface
them only when an explicit exception prevents safe continuation.

## Start or resume

When running inside the mentor-research-assistant repository:

1. Inspect the local application and run `mentorctl workflow status` when a
   workflow state file already exists.
2. Continue from the recorded next safe action instead of repeating completed
   external calls.
3. Preserve existing user changes and keep real mentor data, personal profiles,
   PDFs, parser artifacts, and drafts outside Git.
4. Use small, intentional commits and run the narrowest relevant checks for
   code changes.

For a full run, read:

- [references/project-integration.md](references/project-integration.md)
- [references/quality-gates.md](references/quality-gates.md)

Ask only for missing information that would materially change the result.
Useful scope includes region, institution, department, research keywords, user
identity, interests, skills, projects, and weekly availability. Keep unknown
personal fields as placeholders.

## Discover and verify mentors

Browse current sources. Treat database results as leads, not truth. Prioritize
official university/faculty pages, official personal or lab pages, ORCID,
stable author identifiers, DBLP, OpenAlex, Crossref, field indexes, and official
publisher or conference pages.

Build candidates with aliases, affiliation, title, research areas, official
page, public contact, identifiers, evidence URLs, and confidence. Require an
official affiliation plus a corroborating identity signal. Reject name-only or
incidental-coauthor matches. Keep conflicts separate and report search coverage.

## Build the publication catalog

Combine sources and deduplicate by DOI, repository ID, normalized title,
authors, year, and version relationship. Preserve attribution evidence, source
URLs, retrieval time, conflicts, and full-text status: `available`,
`abstract_only`, `unavailable`, or `unknown`.

Say “all publicly identifiable publications” unless completeness is proven.
Only confirmed mentors proceed to full analysis.

## Pause once for a research field

Cluster the confirmed publication catalog into coherent research fields before
reading PDFs. Give each field a concise name, description, date range, and
paper count. Pause once and ask the user to choose exactly one field.

After the user chooses, continue without asking them to review a paper list.
Within that field, select three classic papers and three papers from the latest
three calendar years. Rank classic papers by traceable impact and
representativeness; rank recent papers by recency, continuity, reproducibility,
and relevance. Require confirmed attribution and lawful full text, and record
the reason and evidence URLs for every selection.

Pause again only for an exception: fewer than three eligible classic papers,
fewer than three eligible recent papers, unresolved attribution, unavailable
lawful full text, damaged or truncated PDF, or failed evidence validation.

## Obtain and inspect full text

Use lawful public or user-provided copies of the six selected papers only. For
each PDF:

1. record URL, SHA-256, size, and page count;
2. parse layout with the configured Paddle service when useful;
3. render representative pages and compare authors, equations, figures, tables,
   and page order;
4. fail closed on truncation, page gaps, text-free output, or identity mismatch.

Use the PDF skill when available. OCR/layout assists reading but is not the
final interpretation.

## Read papers with Codex

Do not delegate final understanding to another LLM unless the user explicitly
asks. Existing Qwen output may assist bulk extraction, but Codex must verify and
rewrite retained content against the paper.

For each of the six full-text papers, produce the problem, motivation, exact method,
assumptions, experiment design, results, contributions, limitations, future
work, plain/technical summaries, uncertainty, and page-grounded verbatim
evidence. Never label metadata or abstract reading as full-text reading.

## Build the mentor profile

Across the six completed readings in the selected field, create a
year-supported timeline,
identify recurring problems and methods, and find student-sized reproduction or
ablation opportunities. Separate paper facts, cross-paper analysis, hypotheses,
and unknowns. Do not infer personality or supervision style. State corpus
limits.

## Develop one outreach question

Generate candidates, then automatically retain the highest-scoring eligible
one without another user pause. It must be grounded, not already answered,
connected to a concrete mechanism or cross-paper interface, supported by a
testable hypothesis and credible failure mechanism, answerable briefly, and
contain one question mark. Prefer a controlled ablation or boundary question
over a broad request for advice.

## Draft and review the email

Use [references/quality-gates.md](references/quality-gates.md).
For Chinese undergraduate outreach, follow the approved reusable structure in
that reference. Preserve verified identity, education, experience, and skills;
adapt the research-interest sentence, papers, and technical question to the
mentor's current direction.

For a Chinese university student contacting a senior Chinese mentor:

- use a verified surname plus the user's chosen `老师` or `教授`;
- preserve unknown identity placeholders;
- center the research paragraph on one anchor paper and use at most one or two
  related papers to develop the question instead of listing all six summaries;
- follow this rhetorical order: paper understanding, the specific point of
  uncertainty, the student's tentative reasoning, then a request for the
  mentor to correct that reasoning;
- write 3–5 substantive sentences of paper understanding, then 2–3 sentences
  of original, clearly marked reflection before the final question;
- include one testable hypothesis, one credible risk, and one question;
- end the only interrogative sentence with a humble check such as
  “不知这样的理解是否准确？” while preserving the selected question's substance;
- request guidance only if convenient;
- never claim personal reading or implementation without user-profile evidence;
- avoid flattery, biography summaries, “拜师”, “求带”, and reply pressure.

Run a second factual review against readings and evidence. Return the critique,
subject, full draft, selected question, evidence used, and fields to fill.

## Persist safely

Persist only in the scoped project. Never store credentials in logs or
checkpoints. Leave email as `draft` / `not_contacted` until the user explicitly
approves the exact message for sending. After a confirmed send, record the
actual sent/contacted status; never mark a message sent without tool
confirmation.

After each atomic project change, run targeted checks, update checkpoint and
worklog, create an intentional Git commit, push with the retry script, and
record checks in the pull request.
