"use client";

import { ChangeEvent, useEffect, useState } from "react";

type Mentor = {
  id: string;
  name: string;
  institution: string;
};

type Paper = {
  id: string;
  title: string;
  attributionStatus: string;
  fullTextStatus: string;
  readingStatus: string;
};

type Job = {
  id: string;
  paperTitle: string;
  status: string;
  attemptCount: number;
  progressCurrent: number;
  progressTotal: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  lastError: string | null;
};

export function AnalysisManager() {
  const [mentors, setMentors] = useState<Mentor[]>([]);
  const [mentorId, setMentorId] = useState("");
  const [papers, setPapers] = useState<Paper[]>([]);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("选择一位导师开始。");

  useEffect(() => {
    let cancelled = false;
    fetch("/api/mentors")
      .then(async (response) => {
        const payload = (await response.json()) as { mentors?: Mentor[]; message?: string };
        if (!response.ok) throw new Error(payload.message ?? "导师列表读取失败");
        return payload.mentors ?? [];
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

  async function refresh(selectedMentor = mentorId) {
    if (!selectedMentor) return;
    const [papersResponse, jobsResponse] = await Promise.all([
      fetch(`/api/mentors/${selectedMentor}/papers`),
      fetch(`/api/mentors/${selectedMentor}/analysis-jobs`),
    ]);
    const paperPayload = (await papersResponse.json()) as { papers?: Paper[]; message?: string };
    const jobPayload = (await jobsResponse.json()) as { jobs?: Job[]; message?: string };
    if (!papersResponse.ok) throw new Error(paperPayload.message ?? "论文读取失败");
    if (!jobsResponse.ok) throw new Error(jobPayload.message ?? "任务读取失败");
    setPapers(paperPayload.papers ?? []);
    setJobs(jobPayload.jobs ?? []);
  }

  async function selectMentor(value: string) {
    setMentorId(value);
    setPapers([]);
    setJobs([]);
    try {
      await refresh(value);
      setMessage("");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "数据读取失败");
    }
  }

  async function uploadPdf(paperId: string, event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    setBusy(true);
    try {
      const form = new FormData();
      form.set("file", file);
      const response = await fetch(`/api/papers/${paperId}/file`, {
        method: "POST",
        body: form,
      });
      const payload = (await response.json()) as {
        document?: { pageCount: number; sizeBytes: number };
        message?: string;
      };
      if (!response.ok) throw new Error(payload.message ?? "PDF上传失败");
      setMessage(`PDF已保存并识别 ${payload.document?.pageCount ?? 0} 页。`);
      await refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "PDF上传失败");
    } finally {
      setBusy(false);
      event.target.value = "";
    }
  }

  async function createJobs() {
    if (!mentorId) return;
    setBusy(true);
    try {
      const response = await fetch(`/api/mentors/${mentorId}/analysis-jobs`, {
        method: "POST",
      });
      const payload = (await response.json()) as {
        eligibility?: { confirmedWithFullText: number; queued: number };
        message?: string;
      };
      if (!response.ok) throw new Error(payload.message ?? "任务创建失败");
      setMessage(
        `符合条件 ${payload.eligibility?.confirmedWithFullText ?? 0} 篇，新建任务 ${
          payload.eligibility?.queued ?? 0
        } 个。`,
      );
      await refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "任务创建失败");
    } finally {
      setBusy(false);
    }
  }

  async function controlJob(jobId: string, action: "pause" | "resume" | "retry") {
    setBusy(true);
    try {
      const response = await fetch(`/api/jobs/${jobId}/control`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action }),
      });
      if (!response.ok) throw new Error("任务状态更新失败");
      await refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "任务状态更新失败");
    } finally {
      setBusy(false);
    }
  }

  async function runQueue() {
    const runnable = jobs.filter((job) => job.status === "queued");
    if (!runnable.length) {
      setMessage("当前没有可运行任务。");
      return;
    }
    setBusy(true);
    let completed = 0;
    try {
      for (const job of runnable) {
        setMessage(`正在精读：${job.paperTitle}`);
        const response = await fetch(`/api/jobs/${job.id}/run`, { method: "POST" });
        const payload = (await response.json()) as { message?: string };
        if (!response.ok) throw new Error(payload.message ?? "精读任务失败");
        completed += 1;
      }
      setMessage(`本轮完成 ${completed} 篇论文精读。`);
    } catch (error) {
      setMessage(
        `${completed} 篇已完成；${error instanceof Error ? error.message : "任务中断"}。可稍后继续。`,
      );
    } finally {
      await refresh();
      setBusy(false);
    }
  }

  async function controlMentor(action: "pause" | "resume") {
    if (!mentorId) return;
    setBusy(true);
    try {
      const response = await fetch(`/api/mentors/${mentorId}/analysis-control`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const payload = (await response.json()) as {
        updated?: number;
        message?: string;
      };
      if (!response.ok) throw new Error(payload.message ?? "导师任务状态更新失败");
      setMessage(
        `${action === "pause" ? "暂停" : "恢复"}当前导师 ${payload.updated ?? 0} 个任务。`,
      );
      await refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "导师任务状态更新失败");
    } finally {
      setBusy(false);
    }
  }

  const eligiblePapers = papers.filter(
    (paper) => paper.attributionStatus === "confirmed",
  );
  const completedJobs = jobs.filter((job) => job.status === "completed").length;
  const totalTokens = jobs.reduce((sum, job) => sum + job.totalTokens, 0);

  return (
    <div className="analysis-layout">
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
          <button disabled={!mentorId || busy} onClick={createJobs} type="button">
            创建全量精读任务
          </button>
          <button disabled={!jobs.length || busy} onClick={runQueue} type="button">
            从检查点继续
          </button>
          <button disabled={!jobs.length || busy} onClick={() => controlMentor("pause")} type="button">
            暂停当前导师
          </button>
          <button disabled={!jobs.some((job) => job.status === "paused") || busy} onClick={() => controlMentor("resume")} type="button">
            恢复当前导师
          </button>
        </div>
        <p role="status">{message}</p>
      </section>

      <section className="analysis-stats">
        <article><span>已确认论文</span><strong>{eligiblePapers.length}</strong></article>
        <article><span>已完成任务</span><strong>{completedJobs}/{jobs.length}</strong></article>
        <article><span>累计Token</span><strong>{totalTokens.toLocaleString()}</strong></article>
        <article><span>并发上限</span><strong>2</strong></article>
      </section>

      <div className="analysis-columns">
        <section className="catalog-panel">
          <div className="catalog-panel-title">
            <span>01</span>
            <div><h2>全文准备</h2><p>仅确认归属的PDF可进入精读。</p></div>
          </div>
          <div className="document-list">
            {eligiblePapers.map((paper) => (
              <article key={paper.id}>
                <div>
                  <strong>{paper.title}</strong>
                  <p>全文：{paper.fullTextStatus} · 精读：{paper.readingStatus}</p>
                </div>
                <label className="file-button">
                  {paper.fullTextStatus === "available" ? "替换PDF" : "上传PDF"}
                  <input
                    accept="application/pdf,.pdf"
                    disabled={busy}
                    onChange={(event) => uploadPdf(paper.id, event)}
                    type="file"
                  />
                </label>
              </article>
            ))}
            {!eligiblePapers.length && (
              <p className="empty-state">请先在导师档案页确认论文归属。</p>
            )}
          </div>
        </section>

        <section className="catalog-panel">
          <div className="catalog-panel-title">
            <span>02</span>
            <div><h2>精读任务</h2><p>失败和暂停任务都可恢复。</p></div>
          </div>
          <div className="job-list">
            {jobs.map((job) => (
              <article key={job.id}>
                <div className="job-topline">
                  <strong>{job.paperTitle}</strong>
                  <span className={`job-${job.status}`}>{job.status}</span>
                </div>
                <p>尝试 {job.attemptCount} 次 · {job.totalTokens.toLocaleString()} tokens</p>
                <div className="job-progress"><i style={{ width: `${job.progressCurrent * 100}%` }} /></div>
                {job.lastError && <small>{job.lastError}</small>}
                <div className="review-actions">
                  {job.status === "queued" && (
                    <button disabled={busy} onClick={() => controlJob(job.id, "pause")} type="button">暂停</button>
                  )}
                  {job.status === "paused" && (
                    <button disabled={busy} onClick={() => controlJob(job.id, "resume")} type="button">恢复</button>
                  )}
                  {["failed", "needs_config"].includes(job.status) && (
                    <button disabled={busy} onClick={() => controlJob(job.id, "retry")} type="button">重试</button>
                  )}
                </div>
              </article>
            ))}
            {!jobs.length && <p className="empty-state">尚未创建精读任务。</p>}
          </div>
        </section>
      </div>
    </div>
  );
}
