"use client";

import { useEffect, useState } from "react";

type Mentor = { id: string; name: string; institution: string };
type Paper = { id: string; title: string; readingStatus: string };
type Configuration = {
  workflow: string;
  modelName: string;
  inputCostUsdMicrosPerMillion: number;
  outputCostUsdMicrosPerMillion: number;
};
type Prompt = { workflow: string; version: string; regenerateLabel: string };
type Metric = {
  key: string;
  label: string;
  numerator: number;
  denominator: number;
  percentage: number;
  passed: boolean;
};
type Quality = {
  current: {
    metrics: Metric[];
    overallScore: number;
    passedCount: number;
    totalCount: number;
    notes: string[];
  };
  snapshots: Array<{ id: string; overallScore: number; createdAt: string }>;
};
type Diagnostics = {
  totals: {
    calls: number;
    failedCalls: number;
    inputTokens: number;
    outputTokens: number;
    estimatedCostUsdMicros: number;
    cacheHits: number;
    cacheEntries: number;
    errors: number;
  };
  calls: Array<{
    id: string;
    workflow: string;
    modelName: string;
    promptVersion: string;
    status: string;
    cacheHit: boolean;
    totalTokens: number;
    durationMs: number;
    createdAt: string;
  }>;
  logs: Array<{
    id: string;
    level: string;
    event: string;
    message: string;
    createdAt: string;
  }>;
};

export function MaintenanceWorkspace() {
  const [mentors, setMentors] = useState<Mentor[]>([]);
  const [mentorId, setMentorId] = useState("");
  const [papers, setPapers] = useState<Paper[]>([]);
  const [configurations, setConfigurations] = useState<Configuration[]>([]);
  const [prompts, setPrompts] = useState<Prompt[]>([]);
  const [quality, setQuality] = useState<Quality | null>(null);
  const [diagnostics, setDiagnostics] = useState<Diagnostics | null>(null);
  const [confirmation, setConfirmation] = useState("");
  const [backupAcknowledged, setBackupAcknowledged] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("正在读取运行状态。");

  async function refreshOperationalData() {
    const [settingsData, qualityData, diagnosticsData] = await Promise.all([
      fetch("/api/maintenance/settings").then((response) => response.json()),
      fetch("/api/quality").then((response) => response.json()),
      fetch("/api/maintenance/diagnostics").then((response) => response.json()),
    ]);
    setConfigurations(settingsData.configurations ?? []);
    setPrompts(settingsData.prompts ?? []);
    setQuality(qualityData as Quality);
    setDiagnostics(diagnosticsData as Diagnostics);
  }

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      fetch("/api/mentors").then((response) => response.json()),
      fetch("/api/maintenance/settings").then((response) => response.json()),
      fetch("/api/quality").then((response) => response.json()),
      fetch("/api/maintenance/diagnostics").then((response) => response.json()),
    ])
      .then(([mentorData, settingsData, qualityData, diagnosticsData]) => {
        if (cancelled) return;
        setMentors(mentorData.mentors ?? []);
        setConfigurations(settingsData.configurations ?? []);
        setPrompts(settingsData.prompts ?? []);
        setQuality(qualityData as Quality);
        setDiagnostics(diagnosticsData as Diagnostics);
        setMessage("运行状态已更新。");
      })
      .catch(() => {
        if (!cancelled) setMessage("维护数据读取失败。");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function selectMentor(value: string) {
    setMentorId(value);
    setConfirmation("");
    setBackupAcknowledged(false);
    if (!value) {
      setPapers([]);
      return;
    }
    const payload = (await fetch(`/api/mentors/${value}/papers`).then((response) =>
      response.json(),
    )) as { papers?: Paper[] };
    setPapers(payload.papers ?? []);
  }

  function updateConfiguration(
    workflow: string,
    updates: Partial<Configuration>,
  ) {
    setConfigurations((current) =>
      current.map((item) =>
        item.workflow === workflow ? { ...item, ...updates } : item,
      ),
    );
  }

  async function saveConfiguration(configuration: Configuration) {
    setBusy(true);
    try {
      const response = await fetch("/api/maintenance/settings", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(configuration),
      });
      if (!response.ok) throw new Error("模型配置保存失败");
      setMessage(`${configuration.workflow} 模型配置已保存。`);
      await refreshOperationalData();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "模型配置保存失败");
    } finally {
      setBusy(false);
    }
  }

  async function runQualitySnapshot() {
    setBusy(true);
    try {
      const response = await fetch("/api/quality", { method: "POST" });
      if (!response.ok) throw new Error("质量快照生成失败");
      await refreshOperationalData();
      setMessage("新的质量快照已保存，可与历史分数持续比较。");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "质量快照生成失败");
    } finally {
      setBusy(false);
    }
  }

  async function regenerate(kind: "profile" | "questions" | "draft") {
    if (!mentorId) return;
    setBusy(true);
    try {
      const path =
        kind === "profile"
          ? `/api/mentors/${mentorId}/profile`
          : kind === "questions"
            ? `/api/mentors/${mentorId}/questions`
            : `/api/mentors/${mentorId}/draft`;
      const response = await fetch(path, {
        method: "POST",
        ...(kind === "draft"
          ? {
              headers: { "content-type": "application/json" },
              body: JSON.stringify({}),
            }
          : {}),
      });
      const payload = (await response.json()) as { message?: string };
      if (!response.ok) throw new Error(payload.message ?? "重新生成失败");
      setMessage("已按当前模型与提示词版本生成新结果。");
      await refreshOperationalData();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "重新生成失败");
    } finally {
      setBusy(false);
    }
  }

  async function reanalyzePaper(paperId: string) {
    setBusy(true);
    try {
      const response = await fetch("/api/maintenance/reanalyze", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ paperId }),
      });
      const payload = (await response.json()) as { cachePolicy?: string };
      if (!response.ok) throw new Error("重新精读任务创建失败");
      setMessage(payload.cachePolicy ?? "重新精读任务已创建。");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "任务创建失败");
    } finally {
      setBusy(false);
    }
  }

  async function deleteMentor() {
    if (!mentorId) return;
    setBusy(true);
    try {
      const response = await fetch(`/api/maintenance/mentors/${mentorId}`, {
        method: "DELETE",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ confirmation, backupAcknowledged }),
      });
      const payload = (await response.json()) as { message?: string };
      if (!response.ok) throw new Error(payload.message ?? "删除失败");
      setMentors((current) => current.filter((mentor) => mentor.id !== mentorId));
      setMentorId("");
      setPapers([]);
      setConfirmation("");
      setBackupAcknowledged(false);
      setMessage(payload.message ?? "导师数据已删除。");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "删除失败");
    } finally {
      setBusy(false);
    }
  }

  const selectedMentor = mentors.find((mentor) => mentor.id === mentorId);

  return (
    <div className="maintenance-layout">
      <p className="maintenance-status" role="status">{message}</p>

      <section className="catalog-panel">
        <div className="panel-heading">
          <div><p className="eyebrow">Model routing</p><h3>模型与提示词版本</h3></div>
          <span>单价由你配置，不猜测实时价格</span>
        </div>
        <div className="model-config-grid">
          {configurations.map((configuration) => (
            <article key={configuration.workflow}>
              <strong>{configuration.workflow}</strong>
              <label>
                模型
                <input
                  value={configuration.modelName}
                  onChange={(event) =>
                    updateConfiguration(configuration.workflow, {
                      modelName: event.target.value,
                    })
                  }
                />
              </label>
              <label>
                输入 $ / 百万Token
                <input
                  min={0}
                  step="0.01"
                  type="number"
                  value={configuration.inputCostUsdMicrosPerMillion / 1_000_000}
                  onChange={(event) =>
                    updateConfiguration(configuration.workflow, {
                      inputCostUsdMicrosPerMillion: Math.round(
                        Number(event.target.value) * 1_000_000,
                      ),
                    })
                  }
                />
              </label>
              <label>
                输出 $ / 百万Token
                <input
                  min={0}
                  step="0.01"
                  type="number"
                  value={configuration.outputCostUsdMicrosPerMillion / 1_000_000}
                  onChange={(event) =>
                    updateConfiguration(configuration.workflow, {
                      outputCostUsdMicrosPerMillion: Math.round(
                        Number(event.target.value) * 1_000_000,
                      ),
                    })
                  }
                />
              </label>
              <button disabled={busy} onClick={() => saveConfiguration(configuration)} type="button">
                保存
              </button>
            </article>
          ))}
        </div>
        <div className="prompt-registry">
          {prompts.map((prompt) => (
            <span key={prompt.workflow}>
              <b>{prompt.workflow}</b> {prompt.version}
            </span>
          ))}
        </div>
      </section>

      <section className="quality-diagnostics-grid">
        <article className="catalog-panel">
          <div className="panel-heading">
            <div><p className="eyebrow">Regression metrics</p><h3>质量快照</h3></div>
            <strong>{quality?.current.overallScore ?? 0}</strong>
          </div>
          <div className="quality-metrics">
            {quality?.current.metrics.map((metric) => (
              <div key={metric.key}>
                <span>{metric.label}</span>
                <b className={metric.passed ? "passed" : ""}>
                  {metric.percentage}% ({metric.numerator}/{metric.denominator})
                </b>
              </div>
            ))}
          </div>
          {quality?.current.notes.map((note) => <p key={note}>{note}</p>)}
          <button disabled={busy} onClick={runQualitySnapshot} type="button">
            保存当前质量快照
          </button>
          <small>历史快照 {quality?.snapshots.length ?? 0} 个</small>
        </article>

        <article className="catalog-panel">
          <div className="panel-heading">
            <div><p className="eyebrow">Operations ledger</p><h3>调用、缓存与错误</h3></div>
          </div>
          <div className="diagnostic-metrics">
            <span>模型调用 <b>{diagnostics?.totals.calls ?? 0}</b></span>
            <span>失败调用 <b>{diagnostics?.totals.failedCalls ?? 0}</b></span>
            <span>缓存命中 <b>{diagnostics?.totals.cacheHits ?? 0}</b></span>
            <span>缓存条目 <b>{diagnostics?.totals.cacheEntries ?? 0}</b></span>
            <span>输入Token <b>{diagnostics?.totals.inputTokens.toLocaleString() ?? 0}</b></span>
            <span>输出Token <b>{diagnostics?.totals.outputTokens.toLocaleString() ?? 0}</b></span>
            <span>
              估算费用 <b>${((diagnostics?.totals.estimatedCostUsdMicros ?? 0) / 1_000_000).toFixed(4)}</b>
            </span>
            <span>错误日志 <b>{diagnostics?.totals.errors ?? 0}</b></span>
          </div>
          <details>
            <summary>最近调用与错误</summary>
            {diagnostics?.calls.slice(0, 10).map((call) => (
              <p key={call.id}>
                {call.workflow} · {call.modelName} · {call.promptVersion} ·
                {call.cacheHit ? " cache" : ` ${call.totalTokens} tokens`} · {call.status}
              </p>
            ))}
            {diagnostics?.logs.slice(0, 10).map((log) => (
              <p key={log.id}>{log.level} · {log.event} · {log.message}</p>
            ))}
          </details>
        </article>
      </section>

      <section className="catalog-panel regeneration-panel">
        <div className="panel-heading">
          <div><p className="eyebrow">Selective regeneration</p><h3>增量更新与选择性重算</h3></div>
        </div>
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
        <div className="regeneration-actions">
          <button disabled={busy || !mentorId} onClick={() => regenerate("profile")} type="button">
            重新生成画像
          </button>
          <button disabled={busy || !mentorId} onClick={() => regenerate("questions")} type="button">
            重新生成问题
          </button>
          <button disabled={busy || !mentorId} onClick={() => regenerate("draft")} type="button">
            生成新邮件草稿
          </button>
          {mentorId && (
            <a href={`/api/export/mentors/${mentorId}`}>导出当前导师完整JSON</a>
          )}
          <a href="/api/maintenance/backup">下载全量数据备份</a>
        </div>
        <div className="reanalyze-list">
          {papers.map((paper) => (
            <article key={paper.id}>
              <span>{paper.title} · {paper.readingStatus}</span>
              <button disabled={busy} onClick={() => reanalyzePaper(paper.id)} type="button">
                按当前版本重新精读
              </button>
            </article>
          ))}
        </div>
        <p>
          论文导入与任务创建按ID和状态跳过旧结果；相同 PDF + 模型 + 提示词版本
          直接命中缓存，避免重复付费。
        </p>
      </section>

      <section className="catalog-panel danger-zone">
        <div>
          <p className="eyebrow">Destructive action</p>
          <h3>永久删除导师数据</h3>
          <p>请先下载备份，再输入导师姓名。删除包含数据库关联记录与R2中的PDF对象。</p>
        </div>
        <label>
          输入 “{selectedMentor?.name ?? "导师姓名"}”
          <input
            disabled={!selectedMentor}
            value={confirmation}
            onChange={(event) => setConfirmation(event.target.value)}
          />
        </label>
        <label className="backup-check">
          <input
            checked={backupAcknowledged}
            disabled={!selectedMentor}
            onChange={(event) => setBackupAcknowledged(event.target.checked)}
            type="checkbox"
          />
          我已下载或明确放弃备份，并理解应用内不可恢复
        </label>
        <button
          disabled={
            busy ||
            !selectedMentor ||
            confirmation !== selectedMentor.name ||
            !backupAcknowledged
          }
          onClick={deleteMentor}
          type="button"
        >
          永久删除所选导师
        </button>
      </section>
    </div>
  );
}
