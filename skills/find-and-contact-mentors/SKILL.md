---
name: find-and-contact-mentors
description: "Run an evidence-grounded mentor discovery and outreach workflow with Codex as the decision engine: find and verify mentors, resolve publication identity, select and read lawful full text, build a research profile, develop one answerable technical question, and prepare a review-only email. Use when the user asks to find professors or mentors, understand a mentor's research, build mentor profiles, prepare high-quality outreach, or operate the mentor-research-assistant application."
---

# Find and Contact Mentors

## Operating contract

Treat this Skill as the decision and control layer. Codex owns identity
judgment, paper attribution, paper meaning, cross-paper reasoning, question
selection, and final writing.

Treat the mentor assistant application as evidence infrastructure. It stores
artifacts, parses PDFs, enforces state transitions, exposes review surfaces,
and supports recovery; it is not the authority on research meaning.

In a normal run, require only two user decisions:

1. choose one research field after the publication catalog is verified;
2. review the exact recipient, subject, and final email body.

Fail closed when evidence is insufficient. Produce a review-only draft by
default. Send an email only after the user explicitly approves the exact
recipient, subject, and final body.

## Load only the required resources

- Read [references/architecture.md](references/architecture.md) to understand
  component ownership, artifacts, and state transitions.
- When the application or `mentorctl` is available, read
  [references/project-integration.md](references/project-integration.md).
- Before accepting readings, profiles, questions, or email text, read
  [references/quality-gates.md](references/quality-gates.md).

## Runtime state machine

Move forward by producing a validated artifact at each stage:

| Stage | Required output | Normal transition |
|---|---|---|
| Scope | `SearchScope` | discover candidates |
| Identity | `VerifiedMentor[]` | build catalogs |
| Catalog | `CanonicalPublicationCatalog` | cluster fields |
| Field | `FieldPlan` | user chooses one field |
| Selection | locked `3 classic + 3 recent` set | obtain full text |
| Evidence | six `VerifiedPaperReading` artifacts | synthesize |
| Synthesis | `ResearchProfile` + one `OutreachQuestion` | draft |
| Review | `ReviewPackage` | user reviews exact email |

Do not skip stages. Do not use an artifact downstream when its validation
status is incomplete or ambiguous.

## Discover and verify mentors

Ask only for missing scope that would materially change the search: region,
institution, department, research keywords, exclusions, user interests,
skills, projects, and availability. Preserve unknown personal fields as
placeholders.

Browse current sources. Treat database results as leads, not truth. Prioritize
official faculty, personal, and lab pages; corroborate with ORCID, stable author
IDs, DBLP, OpenAlex, Crossref, field indexes, or official publisher pages.

Require an official affiliation plus one corroborating identity signal. Record
aliases, institution, department, title, research areas, official page, public
contact, identifiers, evidence URLs, retrieval time, and confidence. Reject
name-only or incidental-coauthor matches. Keep conflicts separate.

## Build the publication catalog

Combine sources and deduplicate by DOI, repository ID, normalized title,
authors, year, and version relationship. Preserve attribution evidence,
conflicts, source URLs, and full-text status:

- `available`
- `abstract_only`
- `unavailable`
- `unknown`

Say “all publicly identifiable publications” unless completeness is proven.
Only confirmed mentors proceed.

## Pause once for a research field

Cluster the verified catalog into coherent fields with a name, description,
date range, and paper count. Pause once and ask the user to choose exactly one
field.

After the choice, select three classic papers and three papers from the latest
three calendar years without asking them to review a paper list. Rank classic
papers by traceable impact and representativeness. Rank recent papers by
recency, continuity, reproducibility, relevance, and lawful full-text
availability. Record every selection reason and evidence URL.

## Obtain and inspect full text

Use only lawful public or user-provided copies of the locked six-paper set.
For each PDF:

1. record URL, SHA-256, size, and page count;
2. parse page-preserving layout when useful;
3. inspect representative pages for identity, ordering, equations, figures,
   and tables;
4. reject truncation, gaps, text-free output, or identity mismatch.

OCR and layout extraction assist reading; they do not determine meaning.

## Read papers with Codex

Do not delegate final understanding to another model unless the user asks.
Qwen or other model output may assist extraction, but Codex must verify and
rewrite retained content against the paper.

For each paper, produce the problem, motivation, method, assumptions,
experiment design, results, contributions, limitations, future work,
plain/technical summaries, uncertainty, and page-grounded verbatim evidence.
Never label metadata or abstract reading as full-text reading.

## Build the mentor profile

Across the six completed readings, create a year-supported timeline, recurring
problems and methods, cross-paper relationships, and student-sized
reproduction or ablation opportunities. Separate paper facts, cross-paper
analysis, hypotheses, and unknowns. State corpus limits. Do not infer
personality or supervision style.

## Develop one outreach question

Generate candidates, then retain the highest-scoring eligible question without
another user pause. Require concrete paper evidence, a mechanism or cross-paper
interface, a testable hypothesis, a credible failure mode, and a controlled
experiment or boundary condition. Reject questions already answered by the
papers. Keep exactly one question mark.

## Draft and review the email

Follow the approved reusable structure in
[references/quality-gates.md](references/quality-gates.md). Center the email on
one anchor paper and at most one or two related papers. Use this order:

1. paper understanding;
2. the specific uncertainty;
3. the user's tentative mechanism, expected benefit, and failure risk;
4. one focused request for correction.

Preserve only verified user facts. Never invent reading, implementation, or
achievement claims. Run a second evidence review and return the critique,
subject, full draft, selected question, evidence used, and fields to fill.

## Exception gates

Pause outside the two normal user decisions only when safe continuation is
impossible:

- unresolved mentor identity or paper attribution;
- fewer than three eligible classic or three eligible recent papers;
- unavailable lawful full text;
- damaged, truncated, or mismatched PDF;
- failed evidence validation;
- no eligible first-email question;
- ambiguous result from a non-idempotent external action.

Report the failed artifact, evidence collected, and exact recovery action.

## Persist safely

When the application is present, inspect `mentorctl workflow status` and resume
from the recorded next safe action. Do not replay an ambiguous external call
until its server-side effect is reconciled.

Keep real mentor data, profiles, PDFs, parser artifacts, drafts, and credentials
outside Git. Persist email as `draft / not_contacted` until approval. Record a
sent state only after the email tool confirms the exact message was sent.
