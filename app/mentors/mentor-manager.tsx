"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";

type Mentor = {
  id: string;
  name: string;
  institution: string;
  department: string;
  title: string;
  identityStatus: string;
  identityConfidence: number;
  researchKeywords: string[];
};

type Paper = {
  id: string;
  title: string;
  publicationYear: number | null;
  doi: string | null;
  attributionStatus: string;
  mentorIdentityConfidence: number;
  fullTextStatus: string;
};

const sampleImport = JSON.stringify(
  {
    papers: [
      {
        title: "示例论文标题",
        doi: "10.0000/example",
        publicationYear: 2026,
        authors: ["导师姓名", "合作者"],
        mentorIdentityConfidence: 85,
        versionType: "conference",
        fullTextStatus: "unknown",
      },
    ],
    source: {
      sourceType: "homepage",
      sourceUrl: "https://example.edu/publications",
      reliability: 90,
    },
  },
  null,
  2,
);

export function MentorManager() {
  const [mentors, setMentors] = useState<Mentor[]>([]);
  const [selectedMentor, setSelectedMentor] = useState<string | null>(null);
  const [papers, setPapers] = useState<Paper[]>([]);
  const [importText, setImportText] = useState(sampleImport);
  const [message, setMessage] = useState("正在连接数据库…");
  const [busy, setBusy] = useState(false);

  const loadMentors = useCallback(async () => {
    const response = await fetch("/api/mentors");
    const payload = (await response.json()) as {
      mentors?: Mentor[];
      message?: string;
    };
    if (!response.ok) throw new Error(payload.message ?? "导师列表读取失败");
    setMentors(payload.mentors ?? []);
    setMessage(payload.mentors?.length ? "" : "尚未建立导师档案。");
  }, []);

  const loadPapers = useCallback(async (mentorId: string) => {
    const response = await fetch(`/api/mentors/${mentorId}/papers`);
    const payload = (await response.json()) as {
      papers?: Paper[];
      message?: string;
    };
    if (!response.ok) throw new Error(payload.message ?? "论文列表读取失败");
    setPapers(payload.papers ?? []);
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/mentors")
      .then(async (response) => {
        const payload = (await response.json()) as {
          mentors?: Mentor[];
          message?: string;
        };
        if (!response.ok) throw new Error(payload.message ?? "导师列表读取失败");
        return payload.mentors ?? [];
      })
      .then((rows) => {
        if (cancelled) return;
        setMentors(rows);
        setMessage(rows.length ? "" : "尚未建立导师档案。");
      })
      .catch((error: Error) => {
        if (!cancelled) setMessage(error.message);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!selectedMentor) return;
    let cancelled = false;
    fetch(`/api/mentors/${selectedMentor}/papers`)
      .then(async (response) => {
        const payload = (await response.json()) as {
          papers?: Paper[];
          message?: string;
        };
        if (!response.ok) throw new Error(payload.message ?? "论文列表读取失败");
        return payload.papers ?? [];
      })
      .then((rows) => {
        if (!cancelled) setPapers(rows);
      })
      .catch((error: Error) => {
        if (!cancelled) setMessage(error.message);
      });

    return () => {
      cancelled = true;
    };
  }, [selectedMentor]);

  async function createMentor(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    const form = new FormData(event.currentTarget);
    const payload = {
      name: String(form.get("name") ?? ""),
      institution: String(form.get("institution") ?? ""),
      department: String(form.get("department") ?? ""),
      title: String(form.get("title") ?? ""),
      homepageUrl: String(form.get("homepageUrl") ?? ""),
      researchKeywords: String(form.get("keywords") ?? "")
        .split(/[,，]/)
        .map((value) => value.trim())
        .filter(Boolean),
    };

    try {
      const response = await fetch("/api/mentors", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      const result = (await response.json()) as {
        mentor?: Mentor;
        message?: string;
      };
      if (!response.ok) throw new Error(result.message ?? "导师创建失败");
      event.currentTarget.reset();
      setMessage(`已建立 ${result.mentor?.name ?? "导师"} 的档案。`);
      await loadMentors();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "导师创建失败");
    } finally {
      setBusy(false);
    }
  }

  async function importPapers() {
    if (!selectedMentor) return;
    setBusy(true);
    try {
      const payload = JSON.parse(importText) as unknown;
      const response = await fetch(`/api/mentors/${selectedMentor}/papers`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      const result = (await response.json()) as {
        summary?: { imported: number; merged: number; pendingAttribution: number };
        message?: string;
      };
      if (!response.ok) throw new Error(result.message ?? "论文导入失败");
      setMessage(
        `新增 ${result.summary?.imported ?? 0} 篇，合并 ${
          result.summary?.merged ?? 0
        } 篇，待确认 ${result.summary?.pendingAttribution ?? 0} 篇。`,
      );
      await loadPapers(selectedMentor);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "论文导入失败");
    } finally {
      setBusy(false);
    }
  }

  async function setAttribution(paperId: string, status: "confirmed" | "rejected") {
    setBusy(true);
    try {
      const response = await fetch(`/api/papers/${paperId}/attribution`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ status }),
      });
      if (!response.ok) throw new Error("论文归属更新失败");
      if (selectedMentor) await loadPapers(selectedMentor);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "论文归属更新失败");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="catalog-grid">
      <section className="catalog-panel">
        <div className="catalog-panel-title">
          <span>01</span>
          <div><h2>建立导师档案</h2><p>先确认身份，再导入论文。</p></div>
        </div>
        <form className="mentor-form" onSubmit={createMentor}>
          <label>姓名<input name="name" required placeholder="导师姓名" /></label>
          <label>学校<input name="institution" required placeholder="浙江大学" /></label>
          <label>院系<input name="department" placeholder="计算机科学与技术学院" /></label>
          <label>职称<input name="title" placeholder="教授" /></label>
          <label className="wide">个人主页<input name="homepageUrl" type="url" placeholder="https://..." /></label>
          <label className="wide">研究关键词<input name="keywords" placeholder="多模态学习，可信AI" /></label>
          <button disabled={busy} type="submit">保存导师档案</button>
        </form>
        {message && <p className="catalog-message" role="status">{message}</p>}
      </section>

      <section className="catalog-panel">
        <div className="catalog-panel-title">
          <span>02</span>
          <div><h2>选择导师</h2><p>{mentors.length} 份档案</p></div>
        </div>
        <div className="mentor-list">
          {mentors.map((mentor) => (
            <button
              className={selectedMentor === mentor.id ? "selected" : ""}
              key={mentor.id}
              onClick={() => {
                setPapers([]);
                setSelectedMentor(mentor.id);
              }}
              type="button"
            >
              <strong>{mentor.name}</strong>
              <span>{mentor.institution} · {mentor.department || "院系待补充"}</span>
              <small>{mentor.researchKeywords.join(" / ") || "研究方向待补充"}</small>
            </button>
          ))}
          {!mentors.length && <p className="empty-state">创建第一份导师档案后，论文导入区会自动启用。</p>}
        </div>
      </section>

      <section className="catalog-panel paper-import-panel">
        <div className="catalog-panel-title">
          <span>03</span>
          <div><h2>导入论文元数据</h2><p>DOI与标准化标题自动去重。</p></div>
        </div>
        <textarea
          aria-label="论文导入JSON"
          disabled={!selectedMentor || busy}
          onChange={(event) => setImportText(event.target.value)}
          spellCheck={false}
          value={importText}
        />
        <button
          disabled={!selectedMentor || busy}
          onClick={importPapers}
          type="button"
        >
          导入并合并
        </button>
      </section>

      <section className="catalog-panel paper-review-panel">
        <div className="catalog-panel-title">
          <span>04</span>
          <div><h2>论文归属确认</h2><p>低于90%置信度不会自动确认。</p></div>
        </div>
        <div className="review-list">
          {papers.map((paper) => (
            <article key={paper.id}>
              <div>
                <strong>{paper.title}</strong>
                <p>{paper.publicationYear ?? "年份未知"} · {paper.doi ?? "无DOI"}</p>
              </div>
              <span className={`attribution-${paper.attributionStatus}`}>
                {paper.attributionStatus === "confirmed" ? "已确认" : "待确认"}
                {" · "}{paper.mentorIdentityConfidence}%
              </span>
              {paper.attributionStatus === "pending" && (
                <div className="review-actions">
                  <button disabled={busy} onClick={() => setAttribution(paper.id, "confirmed")} type="button">确认</button>
                  <button disabled={busy} onClick={() => setAttribution(paper.id, "rejected")} type="button">排除</button>
                </div>
              )}
            </article>
          ))}
          {!papers.length && <p className="empty-state">尚无可审核论文。</p>}
        </div>
      </section>
    </div>
  );
}
