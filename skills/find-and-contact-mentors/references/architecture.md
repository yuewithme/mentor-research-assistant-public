# Skill architecture

## What is the Skill?

The Skill is a control policy executed by Codex. It is not the Web
application, database, parser, or model gateway. It decides what evidence is
required, which state transition is safe, and what final research conclusions
or writing are acceptable.

## Package structure

| Component | Responsibility |
|---|---|
| `SKILL.md` | Control policy, state machine, human gates, exception gates |
| `references/architecture.md` | Component boundaries and artifact contracts |
| `references/project-integration.md` | API, CLI, persistence, and resume adapter |
| `references/quality-gates.md` | Acceptance rules for identity, evidence, reasoning, and email |
| `scripts/fetch_mentor_context.mjs` | Read-only context projection from application data |
| `agents/openai.yaml` | User-facing name, description, and default invocation |

## Runtime layers

| Layer | Owner | Responsibility |
|---|---|---|
| Decision | Codex + Skill | Interpret evidence, select transitions, write final artifacts |
| Orchestration | Skill state machine + `mentorctl` | Order stages, checkpoint, resume, reconcile ambiguous calls |
| Evidence services | Academic sources, PDF parser, application API | Collect metadata, parse documents, validate references |
| Persistence | D1/R2 or scoped local storage | Store structured state, PDFs, readings, evidence, and review artifacts |

Data flows upward; decisions flow downward:

```text
sources / PDFs
      ↓
evidence services
      ↓
validated artifacts in storage
      ↓
Codex + Skill decision
      ↓
next workflow command or human review package
```

The Web UI is a review surface over stored artifacts. Qwen or another model is
an optional extraction helper. Neither replaces the Codex decision layer.

## Artifact contracts

| Artifact | Must contain |
|---|---|
| `SearchScope` | location, institution, department, keywords, exclusions |
| `VerifiedMentor` | official affiliation, corroborating identity, sources, confidence |
| `CanonicalPublicationCatalog` | attribution, version links, sources, full-text status |
| `FieldPlan` | coherent fields, date ranges, eligible papers, selection evidence |
| `VerifiedPaperReading` | PDF hash, page count, structured reading, page evidence |
| `ResearchProfile` | themes, timeline, paper links, facts/analysis/hypotheses separation |
| `OutreachQuestion` | evidence, hypothesis, failure mode, answerability, risk scores |
| `ReviewPackage` | exact recipient, subject, body, sentence bases, unresolved fields |

Artifacts, not prose completion, advance the workflow. A failed contract stops
the transition.

## Human-control model

Normal gates:

1. choose one verified research field;
2. review the exact final email.

All other pauses are exceptions caused by missing or conflicting evidence.
Email sending is outside the core pipeline and requires explicit approval of
the exact recipient, subject, and body.
