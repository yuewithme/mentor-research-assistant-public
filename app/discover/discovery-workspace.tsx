"use client";

import { useEffect, useState } from "react";

type Source = {
  sourceName: string;
  sourceId: string | null;
  sourceUrl: string;
  worksMatched: number;
  quality?: {
    score: number;
    reasons: string[];
  };
};
type Candidate = {
  id?: string;
  name: string;
  institution: string;
  department: string;
  researchTopics: string[];
  worksCount: number;
  citedByCount: number;
  hIndex: number;
  identityConfidence: number;
  matchScore: number;
  sourceQualityScore?: number;
  identityConflicts?: string[];
  sourceCount?: number;
  sources: Source[];
  reviewStatus?: string;
};
type Search = {
  id: string;
  institutionQuery: string;
  researchKeywords: string[];
  status: string;
  resultCount: number;
  confirmedCount: number;
  sourceErrors: string[];
  estimatedCostUsd: number;
};
type Progress = {
  mentors: number;
  papers: { total: number; completed: number };
  jobs: {
    queued: number;
    running: number;
    failed: number;
    paused: number;
    totalTokens: number;
  };
  discovery: {
    candidates: number;
    confirmed: number;
    failed: number;
    sourceErrors: number;
    estimatedCostUsdMicros: number;
  };
  costNotice: string;
};

export function DiscoveryWorkspace() {
  const [query, setQuery] = useState({
    region: "浙江杭州",
    institutionQuery: "浙江大学",
    departmentQuery: "",
    researchKeywords: "人工智能，多模态学习",
    maxCandidates: 50,
  });
  const [searches, setSearches] = useState<Search[]>([]);
  const [activeSearchId, setActiveSearchId] = useState("");
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(
    "结果仅代表当前公开数据源范围内发现的候选。",
  );

  async function loadProgress() {
    const value = (await fetch("/api/progress").then((response) =>
      response.json(),
    )) as Progress;
    setProgress(value);
  }

  async function loadSearches() {
    const value = (await fetch("/api/discovery").then((response) =>
      response.json(),
    )) as { searches?: Search[] };
    setSearches(value.searches ?? []);
  }

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      fetch("/api/discovery").then((response) => response.json()),
      fetch("/api/progress").then((response) => response.json()),
    ])
      .then(([searchData, progressData]) => {
        if (cancelled) return;
        setSearches(searchData.searches ?? []);
        setProgress(progressData as Progress);
      })
      .catch(() => {
        if (!cancelled) setMessage("进度数据读取失败。");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function loadSearch(searchId: string) {
    setActiveSearchId(searchId);
    setSelected([]);
    const response = await fetch(`/api/discovery/${searchId}`);
    const value = (await response.json()) as {
      candidates?: Candidate[];
      search?: Search;
    };
    if (!response.ok) throw new Error("候选读取失败");
    setCandidates(value.candidates ?? []);
    const errors = value.search?.sourceErrors ?? [];
    setMessage(
      errors.length
        ? `搜索已完成，但有数据源提示：${errors.join("；")}`
        : "候选已按研究匹配度排序，等待人工确认。",
    );
  }

  function keywords() {
    return query.researchKeywords
      .split(/[，,\n]/)
      .map((item) => item.trim())
      .filter(Boolean);
  }

  async function discover() {
    setBusy(true);
    try {
      const response = await fetch("/api/discovery", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...query, researchKeywords: keywords() }),
      });
      const value = (await response.json()) as {
        search?: { id: string };
        message?: string;
      };
      if (!response.ok || !value.search) {
        throw new Error(value.message ?? "导师发现失败");
      }
      await Promise.all([
        loadSearch(value.search.id),
        loadSearches(),
        loadProgress(),
      ]);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "导师发现失败");
    } finally {
      setBusy(false);
    }
  }

  async function review(action: "confirm" | "reject") {
    if (!selected.length) return;
    setBusy(true);
    try {
      const response = await fetch("/api/discovery/candidates/review", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ candidateIds: selected, action }),
      });
      const value = (await response.json()) as { message?: string };
      if (!response.ok) throw new Error(value.message ?? "批量审核失败");
      await Promise.all([
        loadSearch(activeSearchId),
        loadSearches(),
        loadProgress(),
      ]);
      setMessage(
        action === "confirm"
          ? "已加入导师库；系统没有自动导入论文或启动精读。"
          : "候选已淘汰。",
      );
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "批量审核失败");
    } finally {
      setBusy(false);
    }
  }

  function toggle(candidateId: string) {
    setSelected((current) =>
      current.includes(candidateId)
        ? current.filter((id) => id !== candidateId)
        : [...current, candidateId],
    );
  }

  return (
    <div className="discovery-layout">
      <section className="catalog-panel discovery-form">
        <label>
          地区
          <input
            value={query.region}
            onChange={(event) => setQuery({ ...query, region: event.target.value })}
          />
        </label>
        <label>
          学校 / 机构
          <input
            value={query.institutionQuery}
            onChange={(event) =>
              setQuery({ ...query, institutionQuery: event.target.value })
            }
          />
        </label>
        <label>
          院系（可选）
          <input
            value={query.departmentQuery}
            onChange={(event) =>
              setQuery({ ...query, departmentQuery: event.target.value })
            }
          />
        </label>
        <label>
          研究方向（逗号分隔）
          <input
            value={query.researchKeywords}
            onChange={(event) =>
              setQuery({ ...query, researchKeywords: event.target.value })
            }
          />
        </label>
        <label>
          候选上限
          <input
            max={100}
            min={1}
            type="number"
            value={query.maxCandidates}
            onChange={(event) =>
              setQuery({ ...query, maxCandidates: Number(event.target.value) })
            }
          />
        </label>
        <button
          disabled={busy || !query.institutionQuery || !keywords().length}
          onClick={discover}
          type="button"
        >
          从公开数据源发现
        </button>
        <p role="status">{message}</p>
      </section>

      {progress && (
        <section className="discovery-progress">
          <article><span>导师库</span><strong>{progress.mentors}</strong></article>
          <article>
            <span>论文精读</span>
            <strong>{progress.papers.completed}/{progress.papers.total}</strong>
          </article>
          <article>
            <span>任务 / 失败</span>
            <strong>{progress.jobs.running + progress.jobs.queued} / {progress.jobs.failed}</strong>
          </article>
          <article>
            <span>候选 / 已确认</span>
            <strong>{progress.discovery.candidates} / {progress.discovery.confirmed}</strong>
          </article>
          <article>
            <span>数据源估算费用</span>
            <strong>${(progress.discovery.estimatedCostUsdMicros / 1_000_000).toFixed(4)}</strong>
          </article>
          <article>
            <span>模型Token</span>
            <strong>{progress.jobs.totalTokens.toLocaleString()}</strong>
          </article>
          <p>{progress.costNotice}</p>
        </section>
      )}

      <div className="discovery-columns">
        <aside className="catalog-panel discovery-history">
          <h3>搜索记录</h3>
          {searches.map((search) => (
            <button
              className={activeSearchId === search.id ? "active" : ""}
              key={search.id}
              onClick={() => loadSearch(search.id)}
              type="button"
            >
              <strong>{search.institutionQuery}</strong>
              <span>{search.researchKeywords.join(" · ")}</span>
              <small>{search.resultCount} 候选 · {search.confirmedCount} 确认</small>
            </button>
          ))}
        </aside>

        <section className="candidate-workspace">
          <div className="candidate-actions">
            <span>已选 {selected.length} 人</span>
            <button disabled={busy || !selected.length} onClick={() => review("confirm")} type="button">
              批量确认并加入导师库
            </button>
            <button disabled={busy || !selected.length} onClick={() => review("reject")} type="button">
              批量淘汰
            </button>
            <a href="/analysis">前往精读队列（手动启动）</a>
          </div>
          <div className="candidate-list">
            {candidates.map((candidate) => (
              <article key={candidate.id ?? candidate.name}>
                <input
                  aria-label={`选择${candidate.name}`}
                  checked={Boolean(candidate.id && selected.includes(candidate.id))}
                  disabled={!candidate.id || candidate.reviewStatus !== "pending"}
                  onChange={() => candidate.id && toggle(candidate.id)}
                  type="checkbox"
                />
                <div className="candidate-main">
                  <div>
                    <h3>{candidate.name}</h3>
                    <span>{candidate.reviewStatus}</span>
                  </div>
                  <p>{candidate.institution} · {candidate.department || "院系待核实"}</p>
                  <div className="candidate-topics">
                    {candidate.researchTopics.slice(0, 6).map((topic) => (
                      <span key={topic}>{topic}</span>
                    ))}
                  </div>
                  <div className="candidate-metrics">
                    <span>匹配 {candidate.matchScore}</span>
                    <span>身份 {candidate.identityConfidence}%</span>
                    <span>来源质量 {candidate.sourceQualityScore ?? "待评估"}</span>
                    <span>论文 {candidate.worksCount}</span>
                    <span>引用 {candidate.citedByCount}</span>
                    <span>h-index {candidate.hIndex}</span>
                  </div>
                  <div className="candidate-sources">
                    {candidate.sources.map((source, index) => (
                      <a
                        href={source.sourceUrl}
                        key={`${source.sourceName}-${index}`}
                        rel="noreferrer"
                        target="_blank"
                      >
                        {source.sourceName} · {source.worksMatched} 条匹配
                        {source.quality ? ` · 质量 ${source.quality.score}` : ""}
                      </a>
                    ))}
                  </div>
                  {Boolean(candidate.identityConflicts?.length) && (
                    <p className="candidate-warning">
                      身份冲突：{candidate.identityConflicts?.join("；")}
                    </p>
                  )}
                </div>
              </article>
            ))}
            {!candidates.length && (
              <section className="catalog-panel profile-empty">
                <strong>等待候选</strong>
                <p>搜索后逐人核对身份与来源，再决定是否加入导师库。</p>
              </section>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
