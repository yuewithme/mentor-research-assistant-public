"use client";

import { useEffect, useState } from "react";

type Mentor = {
  id: string;
  name: string;
  institution: string;
};

type Profile = {
  overallSummary: string;
  currentFocus: string;
  researchStyle: string;
  facts: string[];
  analyses: string[];
  inferences: string[];
  opportunities: string[];
  uncertainties: string[];
  timeline: Array<{ year: number; event: string; paperIds: string[] }>;
  completedPaperCount: number;
  totalTokens: number;
};

type Theme = {
  id: string;
  name: string;
  description: string;
  startYear: number;
  lastActiveYear: number;
  trend: string;
  confidence: number;
  papers: Array<{ id: string; title: string; year: number | null }>;
};

type ProfilePayload = {
  profile: Profile | null;
  themes: Theme[];
  paperIndex?: Record<string, { title: string; year: number | null }>;
  currentCompletedPaperCount: number;
  stale: boolean;
  message?: string;
};

export function ProfileManager() {
  const [mentors, setMentors] = useState<Mentor[]>([]);
  const [mentorId, setMentorId] = useState("");
  const [payload, setPayload] = useState<ProfilePayload | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("选择一位导师查看画像。");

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

  async function loadProfile(selectedMentor: string) {
    if (!selectedMentor) return;
    const response = await fetch(`/api/mentors/${selectedMentor}/profile`);
    const value = (await response.json()) as ProfilePayload;
    if (!response.ok) throw new Error(value.message ?? "画像读取失败");
    setPayload(value);
  }

  async function selectMentor(value: string) {
    setMentorId(value);
    setPayload(null);
    if (!value) return;
    try {
      await loadProfile(value);
      setMessage("");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "画像读取失败");
    }
  }

  async function generateProfile() {
    if (!mentorId) return;
    setBusy(true);
    try {
      const response = await fetch(`/api/mentors/${mentorId}/profile`, {
        method: "POST",
      });
      const value = (await response.json()) as {
        themeCount?: number;
        completedPaperCount?: number;
        passCount?: number;
        message?: string;
      };
      if (!response.ok) throw new Error(value.message ?? "画像生成失败");
      setMessage(
        `已用 ${value.passCount ?? 1} 轮分析生成 ${value.themeCount ?? 0} 个主题，覆盖 ${
          value.completedPaperCount ?? 0
        } 篇论文。`,
      );
      await loadProfile(mentorId);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "画像生成失败");
    } finally {
      setBusy(false);
    }
  }

  const profile = payload?.profile;

  return (
    <div className="profile-layout">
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
          <button
            disabled={!mentorId || busy || (payload?.currentCompletedPaperCount ?? 0) < 2}
            onClick={generateProfile}
            type="button"
          >
            {profile ? "重新生成画像" : "生成研究画像"}
          </button>
        </div>
        <p role="status">
          {message ||
            (payload?.stale
              ? "发现新的精读论文，当前画像需要更新。"
              : `已完成精读 ${payload?.currentCompletedPaperCount ?? 0} 篇。`)}
        </p>
      </section>

      {!profile && (
        <section className="catalog-panel profile-empty">
          <strong>等待研究画像</strong>
          <p>至少完成2篇论文精读。超过30篇时，系统会自动分批分析后再合并。</p>
        </section>
      )}

      {profile && (
        <>
          <section className="profile-summary">
            <article>
              <p className="eyebrow">整体研究概览</p>
              <h2>{profile.overallSummary}</h2>
            </article>
            <article>
              <span>当前重点</span>
              <p>{profile.currentFocus}</p>
              <span>研究风格</span>
              <p>{profile.researchStyle}</p>
            </article>
          </section>

          <section className="catalog-panel">
            <div className="catalog-panel-title">
              <span>01</span>
              <div><h2>研究主题</h2><p>{payload?.themes.length ?? 0} 个可追溯主题</p></div>
            </div>
            <div className="theme-grid">
              {payload?.themes.map((theme) => (
                <article key={theme.id}>
                  <div>
                    <span>{theme.startYear}—{theme.lastActiveYear}</span>
                    <span>{theme.trend} · {theme.confidence}%</span>
                  </div>
                  <h3>{theme.name}</h3>
                  <p>{theme.description}</p>
                  <ul>
                    {theme.papers.map((paper) => (
                      <li key={paper.id}>{paper.year ?? "—"} · {paper.title}</li>
                    ))}
                  </ul>
                </article>
              ))}
            </div>
          </section>

          <section className="catalog-panel">
            <div className="catalog-panel-title">
              <span>02</span>
              <div><h2>研究时间线</h2><p>事件由论文年份与内容共同支持</p></div>
            </div>
            <div className="profile-timeline">
              {profile.timeline.map((item, index) => (
                <article key={`${item.year}-${index}`}>
                  <time>{item.year}</time>
                  <div>
                    <strong>{item.event}</strong>
                    <p>
                      {item.paperIds
                        .map((paperId) => payload?.paperIndex?.[paperId]?.title)
                        .filter(Boolean)
                        .join(" / ")}
                    </p>
                  </div>
                </article>
              ))}
            </div>
          </section>

          <section className="profile-evidence-grid">
            <ProfileList title="事实" items={profile.facts} className="facts" />
            <ProfileList title="跨论文分析" items={profile.analyses} className="analysis" />
            <ProfileList title="谨慎推测" items={profile.inferences} className="inference" />
            <ProfileList title="可参与切入点" items={profile.opportunities} className="opportunity" />
          </section>

          {!!profile.uncertainties.length && (
            <section className="catalog-panel uncertainty-panel">
              <h2>仍不确定的部分</h2>
              <ul>{profile.uncertainties.map((item) => <li key={item}>{item}</li>)}</ul>
            </section>
          )}
        </>
      )}
    </div>
  );
}

function ProfileList({
  title,
  items,
  className,
}: {
  title: string;
  items: string[];
  className: string;
}) {
  return (
    <article className={`catalog-panel profile-list ${className}`}>
      <h2>{title}</h2>
      <ul>{items.map((item) => <li key={item}>{item}</li>)}</ul>
    </article>
  );
}
