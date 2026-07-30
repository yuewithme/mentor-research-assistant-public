"use client";

import { useEffect, useState } from "react";

type Mentor = { id: string; name: string; institution: string };

type Question = {
  id: string;
  questionType: string;
  questionText: string;
  userEditedText: string | null;
  initialReasoning: string;
  answerStatus: string;
  alreadyAnsweredRisk: number;
  understandingErrorRisk: number;
  answerEffort: string;
  firstEmailScore: number;
  reviewStatus: string;
  selectedForEmail: boolean;
  firstEmailEligible: boolean;
  sourcePapers: Array<{ id: string; title: string; year: number | null }>;
};

const typeLabels: Record<string, string> = {
  clarification: "澄清",
  method_choice: "方法选择",
  experiment_design: "实验设计",
  limitation: "局限性",
  cross_paper: "跨论文",
  future_research: "后续研究",
  participation: "实际参与",
};

export function QuestionManager() {
  const [mentors, setMentors] = useState<Mentor[]>([]);
  const [mentorId, setMentorId] = useState("");
  const [questions, setQuestions] = useState<Question[]>([]);
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("选择一位导师开始。");

  useEffect(() => {
    let cancelled = false;
    fetch("/api/mentors")
      .then(async (response) => {
        const value = (await response.json()) as { mentors?: Mentor[]; message?: string };
        if (!response.ok) throw new Error(value.message ?? "导师列表读取失败");
        return value.mentors ?? [];
      })
      .then((rows) => {
        if (!cancelled) setMentors(rows);
      })
      .catch((error: Error) => {
        if (!cancelled) setMessage(error.message);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function loadQuestions(selectedMentor = mentorId) {
    if (!selectedMentor) return;
    const response = await fetch(`/api/mentors/${selectedMentor}/questions`);
    const value = (await response.json()) as { questions?: Question[]; message?: string };
    if (!response.ok) throw new Error(value.message ?? "问题读取失败");
    const rows = value.questions ?? [];
    setQuestions(rows);
    setEdits(
      Object.fromEntries(
        rows.map((question) => [
          question.id,
          question.userEditedText ?? question.questionText,
        ]),
      ),
    );
  }

  async function selectMentor(value: string) {
    setMentorId(value);
    setQuestions([]);
    if (!value) return;
    try {
      await loadQuestions(value);
      setMessage("");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "问题读取失败");
    }
  }

  async function generateQuestions() {
    if (!mentorId) return;
    setBusy(true);
    try {
      const response = await fetch(`/api/mentors/${mentorId}/questions`, {
        method: "POST",
      });
      const value = (await response.json()) as {
        summary?: { total: number; firstEmailEligible: number; answered: number };
        message?: string;
      };
      if (!response.ok) throw new Error(value.message ?? "问题生成失败");
      setMessage(
        `生成 ${value.summary?.total ?? 0} 个问题，推荐首封邮件 ${
          value.summary?.firstEmailEligible ?? 0
        } 个，正文已回答 ${value.summary?.answered ?? 0} 个。`,
      );
      await loadQuestions();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "问题生成失败");
    } finally {
      setBusy(false);
    }
  }

  async function updateQuestion(
    questionId: string,
    payload: {
      reviewStatus?: "kept" | "rejected";
      userEditedText?: string;
      selectedForEmail?: boolean;
    },
  ) {
    setBusy(true);
    try {
      const response = await fetch(`/api/questions/${questionId}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!response.ok) throw new Error("问题更新失败");
      await loadQuestions();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "问题更新失败");
    } finally {
      setBusy(false);
    }
  }

  const recommended = questions.filter((question) => question.firstEmailEligible);
  const selected = questions.find((question) => question.selectedForEmail);

  return (
    <div className="question-layout">
      <section className="catalog-panel analysis-toolbar">
        <label>
          导师
          <select value={mentorId} onChange={(event) => selectMentor(event.target.value)}>
            <option value="">请选择导师</option>
            {mentors.map((mentor) => (
              <option key={mentor.id} value={mentor.id}>
                {mentor.name} · {mentor.institution}
              </option>
            ))}
          </select>
        </label>
        <div className="analysis-actions">
          <button disabled={!mentorId || busy} onClick={generateQuestions} type="button">
            生成问题候选
          </button>
        </div>
        <p role="status">
          {message ||
            `共 ${questions.length} 个问题；推荐 ${recommended.length} 个；${
              selected ? "已选择首封邮件问题" : "尚未选择首封邮件问题"
            }。`}
        </p>
      </section>

      <section className="question-summary">
        <article><span>问题总数</span><strong>{questions.length}</strong></article>
        <article><span>首次联系推荐</span><strong>{recommended.length}</strong></article>
        <article><span>已保留</span><strong>{questions.filter((item) => item.reviewStatus === "kept").length}</strong></article>
        <article><span>正文已回答</span><strong>{questions.filter((item) => item.answerStatus === "answered").length}</strong></article>
      </section>

      <section className="question-list">
        {questions.map((question) => (
          <article
            className={`question-card ${question.firstEmailEligible ? "recommended" : ""} ${
              question.reviewStatus === "rejected" ? "rejected" : ""
            }`}
            key={question.id}
          >
            <div className="question-card-top">
              <div>
                <span>{typeLabels[question.questionType] ?? question.questionType}</span>
                {question.firstEmailEligible && <b>首封推荐</b>}
                {question.selectedForEmail && <b>已选用</b>}
              </div>
              <strong>{question.firstEmailScore}</strong>
            </div>
            <textarea
              aria-label="问题内容"
              disabled={busy || question.reviewStatus === "rejected"}
              onChange={(event) =>
                setEdits((current) => ({
                  ...current,
                  [question.id]: event.target.value,
                }))
              }
              value={edits[question.id] ?? question.questionText}
            />
            <p className="question-reasoning">{question.initialReasoning}</p>
            <div className="question-risks">
              <span>正文已回答风险 <b>{question.alreadyAnsweredRisk}%</b></span>
              <span>理解错误风险 <b>{question.understandingErrorRisk}%</b></span>
              <span>回答成本 <b>{question.answerEffort}</b></span>
              <span>判断 <b>{question.answerStatus}</b></span>
            </div>
            <div className="question-sources">
              {question.sourcePapers.map((paper) => (
                <span key={paper.id}>{paper.year ?? "—"} · {paper.title}</span>
              ))}
            </div>
            <div className="question-actions">
              <button
                disabled={busy || question.reviewStatus === "rejected"}
                onClick={() =>
                  updateQuestion(question.id, {
                    userEditedText: edits[question.id] ?? question.questionText,
                  })
                }
                type="button"
              >
                保存修改
              </button>
              <button
                disabled={busy}
                onClick={() => updateQuestion(question.id, { reviewStatus: "kept" })}
                type="button"
              >
                保留
              </button>
              <button
                disabled={busy}
                onClick={() => updateQuestion(question.id, { selectedForEmail: true })}
                type="button"
              >
                用于首封邮件
              </button>
              <button
                disabled={busy}
                onClick={() => updateQuestion(question.id, { reviewStatus: "rejected" })}
                type="button"
              >
                淘汰
              </button>
            </div>
          </article>
        ))}
        {!questions.length && (
          <section className="catalog-panel profile-empty">
            <strong>等待问题候选</strong>
            <p>先完成导师研究画像，再生成经过正文已回答检测的问题。</p>
          </section>
        )}
      </section>
    </div>
  );
}
