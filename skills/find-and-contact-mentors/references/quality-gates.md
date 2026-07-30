# Quality gates

## Discovery and identity

- Check current official faculty pages.
- Source affiliation, department, title, official page, and public contact.
- Require an official source plus a corroborating identity signal.
- Keep same-name conflicts separate.
- State coverage and source failures.

## Publications and readings

- Require exact-author attribution, not incidental coauthor matching.
- Do not silently merge DOI or title conflicts.
- Link versions without double-counting.
- Record full-text status, PDF hash, page count, and source.
- Check parsed ordering and representative rendered pages.
- Ground key claims in verbatim page evidence.
- Keep facts, Codex analysis, and uncertainty distinct.
- Do not invent figure meaning from OCR text.

## Technical reasoning

- Preserve special-case versus replacement relationships.
- Keep multi-view distinct from multi-modal.
- Keep parameters distinct from computation and latency.
- Keep image-plane, camera-view, and BEV representations distinct.
- Do not treat channel reweighting as spatial transformation.
- Do not invent a risk that contradicts reported results.
- Mark cross-paper connections as hypotheses unless directly tested.
- State a credible failure mechanism and controlled experiment.

## Email

- Use the verified surname plus `老师` or `教授`, following the user's chosen
  tone consistently.
- Preserve placeholders for unknown student facts.
- Do not claim personal reading, implementation, or achievement without proof.
- Make research understanding the main body and center it on one anchor paper
  rather than a catalog of all selected papers.
- Use the order: paper understanding, specific uncertainty, the student's
  tentative reasoning and failure mechanism, then the mentor-facing question.
- Put the student's reasoning before the final question; do not merely hand the
  unresolved problem to the mentor.
- Include visible original reflection, exactly one question mark, and a
  low-pressure close.
- Close the only question with a humble accuracy check such as
  `不知道这样的理解是否准确？`
- Do not use graduate-application framing unless requested.
- Keep status `draft` / `not_contacted` until the user explicitly approves the
  exact recipients, subject, and final body. After approval, sending is
  permitted; record sent status only after tool confirmation.

### Approved Chinese undergraduate outreach structure

Use this structure as the default for this user's future mentor emails:

1. Subject: `一位本科生关于{具体研究方向}的请教`.
2. Greeting: `{姓氏}教授您好！冒昧发信打扰了。`
3. Self-introduction: state name, university and year, current city or
   internship, verified technical experience, and a modest description of
   current ability.
4. Discovery context: when true, say that AI assisted literature search, while
   making clear that the student subsequently studied and organized the work.
5. Research paragraph: explain one anchor paper and at most one related paper
   in ordinary language, then state the cross-paper connection.
6. Original idea: give the student's tentative mechanism, expected benefit,
   and one credible failure risk before asking one focused question.
7. Close: offer to start from reproduction or a small controlled experiment,
   acknowledge the student's learning stage, request correction only if
   convenient, and end with a short well-wish and signature.

Use this self-introduction pattern, replacing only verified fields:

`我叫{姓名}，目前是{学校}{年级}学生，正在{城市}{实习或学习状态}。我有一些{真实技术经历}实践，也接触并使用过{真实工具或模型范围}，具备一定的{相关能力}基础。我对{按导师当前方向调整的兴趣领域}很感兴趣。在利用AI辅助检索相关前沿论文时，我关注到您团队的研究，并进一步学习和整理了相关工作。`

Keep the following stable across mentors unless the user's facts change:

- name, university, year, location, internship, verified experience, and
  capability wording;
- transparent disclosure that AI assisted discovery when applicable;
- modest tone, willingness to reproduce work, and low-pressure close.

Adapt these fields for every mentor:

- honorific, research-interest sentence, paper titles, technical explanation,
  hypothesis, failure risk, and final question.

Avoid vague or inflated claims such as `大量前沿模型使用经验` or `能力很强`.
Prefer concrete, modest wording such as `有一些开发实践` and `具备一定基础`.
Do not repeat transition phrases such as `于是` or `萌生` throughout the
message. Prefer a natural progression from identity to reading, reflection,
question, and possible next step.

### Send procedure

Before sending, read the saved draft and verify the exact recipient, subject,
and full body against the user's approved version. Send the existing draft
once, then read the resulting message and require a `SENT` label or equivalent
tool confirmation. Never retry a non-idempotent send after an ambiguous result
without first checking sent mail for a duplicate.
