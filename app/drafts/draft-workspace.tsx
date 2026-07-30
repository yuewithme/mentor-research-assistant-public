"use client";

import { useEffect, useState } from "react";

type Mentor = { id: string; name: string; institution: string };
type Template = {
  id: string;
  name: string;
  language: string;
  subjectInstructions: string;
  bodyInstructions: string;
};
type Basis = {
  sentence: string;
  sourceType: string;
  sourceIds: string[];
  explanation: string;
};
type Draft = {
  id: string;
  subject: string;
  body: string;
  sentenceBases: Basis[];
  factualWarnings: string[];
  firstPersonWarnings: string[];
  reviewStatus: string;
  contactStatus: string;
  generationVersion: number;
};

const emptyProfile = {
  name: "",
  currentRole: "",
  learningGoals: "",
  researchInterests: "",
  skills: "",
  projects: "",
  weeklyTimeCommitment: "",
  portfolioLinks: "",
  collaborationPreferences: "",
  constraints: "",
};

export function DraftWorkspace() {
  const [mentors, setMentors] = useState<Mentor[]>([]);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [mentorId, setMentorId] = useState("");
  const [templateId, setTemplateId] = useState("");
  const [profile, setProfile] = useState(emptyProfile);
  const [newTemplate, setNewTemplate] = useState({
    name: "",
    subjectInstructions: "",
    bodyInstructions: "",
  });
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [edit, setEdit] = useState({ subject: "", body: "" });
  const [activeDraftId, setActiveDraftId] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("先保存真实的个人学习资料。");

  useEffect(() => {
    Promise.all([
      fetch("/api/mentors").then((response) => response.json()),
      fetch("/api/email-templates").then((response) => response.json()),
      fetch("/api/user-profile").then((response) => response.json()),
    ])
      .then(([mentorData, templateData, profileData]) => {
        setMentors(mentorData.mentors ?? []);
        setTemplates(templateData.templates ?? []);
        setTemplateId(templateData.templates?.[0]?.id ?? "");
        const value = profileData.profile;
        if (value) {
          setProfile({
            name: value.name,
            currentRole: value.currentRole,
            learningGoals: value.learningGoals,
            researchInterests: value.researchInterests.join("，"),
            skills: value.skills.join("，"),
            projects: value.projects
              .map(
                (item: { name: string; description: string; url?: string }) =>
                  [item.name, item.description, item.url].filter(Boolean).join(" | "),
              )
              .join("\n"),
            weeklyTimeCommitment: value.weeklyTimeCommitment,
            portfolioLinks: value.portfolioLinks.join("\n"),
            collaborationPreferences: value.collaborationPreferences,
            constraints: value.constraints,
          });
          setMessage("个人资料已载入。所有第一人称经历只能来自这里。");
        }
      })
      .catch(() => setMessage("初始化数据读取失败。"));
  }, []);

  function splitList(value: string) {
    return value
      .split(/[，,\n]/)
      .map((item) => item.trim())
      .filter(Boolean);
  }

  async function saveProfile() {
    setBusy(true);
    try {
      const projects = profile.projects
        .split("\n")
        .map((line) => line.split("|").map((item) => item.trim()))
        .filter((parts) => parts[0] && parts[1])
        .map(([name, description, url]) => ({
          name,
          description,
          ...(url ? { url } : {}),
        }));
      const response = await fetch("/api/user-profile", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          ...profile,
          researchInterests: splitList(profile.researchInterests),
          skills: splitList(profile.skills),
          projects,
          portfolioLinks: profile.portfolioLinks
            .split("\n")
            .map((item) => item.trim())
            .filter(Boolean),
        }),
      });
      if (!response.ok) throw new Error("个人资料保存失败，请检查链接格式。");
      setMessage("个人资料已保存。AI 不得生成资料之外的第一人称经历。");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "个人资料保存失败");
    } finally {
      setBusy(false);
    }
  }

  async function loadDrafts(selectedMentor = mentorId) {
    if (!selectedMentor) return;
    const response = await fetch(`/api/mentors/${selectedMentor}/draft`);
    const value = (await response.json()) as { drafts?: Draft[] };
    if (!response.ok) throw new Error("草稿读取失败");
    const rows = value.drafts ?? [];
    setDrafts(rows);
    selectDraft(rows[0]);
  }

  function selectDraft(draft?: Draft) {
    setActiveDraftId(draft?.id ?? "");
    setEdit({ subject: draft?.subject ?? "", body: draft?.body ?? "" });
  }

  async function selectMentor(value: string) {
    setMentorId(value);
    setDrafts([]);
    selectDraft();
    if (!value) return;
    try {
      await loadDrafts(value);
      setMessage("");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "草稿读取失败");
    }
  }

  async function generateDraft() {
    if (!mentorId || !templateId) return;
    setBusy(true);
    try {
      const response = await fetch(`/api/mentors/${mentorId}/draft`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ templateId }),
      });
      const value = (await response.json()) as { message?: string };
      if (!response.ok) throw new Error(value.message ?? "邮件草稿生成失败");
      await loadDrafts();
      setMessage("草稿已通过自动事实核查；仍需你逐句审核。");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "邮件草稿生成失败");
    } finally {
      setBusy(false);
    }
  }

  async function createTemplate() {
    setBusy(true);
    try {
      const response = await fetch("/api/email-templates", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...newTemplate, language: "zh-CN" }),
      });
      const value = (await response.json()) as {
        template?: Template;
        message?: string;
      };
      if (!response.ok || !value.template) {
        throw new Error(value.message ?? "模板创建失败");
      }
      setTemplates((current) => [...current, value.template as Template]);
      setTemplateId(value.template.id);
      setNewTemplate({ name: "", subjectInstructions: "", bodyInstructions: "" });
      setMessage("自定义模板已创建并选中。");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "模板创建失败");
    } finally {
      setBusy(false);
    }
  }

  async function updateDraft(payload: Record<string, string>) {
    if (!activeDraftId) return;
    setBusy(true);
    try {
      const response = await fetch(`/api/drafts/${activeDraftId}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      const value = (await response.json()) as {
        draft?: Draft;
        message?: string;
      };
      if (!response.ok) throw new Error(value.message ?? "草稿更新失败");
      await loadDrafts();
      setMessage(
        payload.contactStatus === "sent_manual"
          ? "已记录为你在外部邮箱手动发送；系统没有执行发信。"
          : "草稿状态已更新。",
      );
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "草稿更新失败");
    } finally {
      setBusy(false);
    }
  }

  const active = drafts.find((draft) => draft.id === activeDraftId);

  return (
    <div className="draft-layout">
      <section className="catalog-panel profile-form">
        <div className="panel-heading">
          <div>
            <p className="eyebrow">Your verified facts</p>
            <h3>个人学习资料</h3>
          </div>
          <span>不是研究生申请档案</span>
        </div>
        <div className="profile-form-grid">
          <label>
            姓名
            <input
              value={profile.name}
              onChange={(event) => setProfile({ ...profile, name: event.target.value })}
            />
          </label>
          <label>
            当前身份
            <input
              value={profile.currentRole}
              onChange={(event) =>
                setProfile({ ...profile, currentRole: event.target.value })
              }
            />
          </label>
          <label className="wide">
            学习目标
            <textarea
              value={profile.learningGoals}
              onChange={(event) =>
                setProfile({ ...profile, learningGoals: event.target.value })
              }
            />
          </label>
          <label>
            研究兴趣（逗号分隔）
            <input
              value={profile.researchInterests}
              onChange={(event) =>
                setProfile({ ...profile, researchInterests: event.target.value })
              }
            />
          </label>
          <label>
            已有技能（逗号分隔）
            <input
              value={profile.skills}
              onChange={(event) => setProfile({ ...profile, skills: event.target.value })}
            />
          </label>
          <label className="wide">
            真实项目（每行：名称 | 描述 | 可选URL）
            <textarea
              value={profile.projects}
              onChange={(event) => setProfile({ ...profile, projects: event.target.value })}
            />
          </label>
          <label>
            每周可投入时间
            <input
              value={profile.weeklyTimeCommitment}
              onChange={(event) =>
                setProfile({ ...profile, weeklyTimeCommitment: event.target.value })
              }
            />
          </label>
          <label>
            作品链接（每行一个）
            <textarea
              value={profile.portfolioLinks}
              onChange={(event) =>
                setProfile({ ...profile, portfolioLinks: event.target.value })
              }
            />
          </label>
          <label>
            期望的指导方式
            <textarea
              value={profile.collaborationPreferences}
              onChange={(event) =>
                setProfile({
                  ...profile,
                  collaborationPreferences: event.target.value,
                })
              }
            />
          </label>
          <label>
            约束与边界
            <textarea
              value={profile.constraints}
              onChange={(event) =>
                setProfile({ ...profile, constraints: event.target.value })
              }
            />
          </label>
        </div>
        <button disabled={busy || !profile.name} onClick={saveProfile} type="button">
          保存个人资料
        </button>
      </section>

      <section className="catalog-panel draft-toolbar">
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
        <label>
          邮件模板
          <select value={templateId} onChange={(event) => setTemplateId(event.target.value)}>
            {templates.map((template) => (
              <option key={template.id} value={template.id}>
                {template.name}
              </option>
            ))}
          </select>
        </label>
        <button disabled={busy || !mentorId || !templateId} onClick={generateDraft} type="button">
          生成待审核草稿
        </button>
        <details className="template-builder">
          <summary>新建自定义模板</summary>
          <label>
            模板名称
            <input
              value={newTemplate.name}
              onChange={(event) =>
                setNewTemplate({ ...newTemplate, name: event.target.value })
              }
            />
          </label>
          <label>
            主题要求
            <textarea
              value={newTemplate.subjectInstructions}
              onChange={(event) =>
                setNewTemplate({
                  ...newTemplate,
                  subjectInstructions: event.target.value,
                })
              }
            />
          </label>
          <label>
            正文要求
            <textarea
              value={newTemplate.bodyInstructions}
              onChange={(event) =>
                setNewTemplate({
                  ...newTemplate,
                  bodyInstructions: event.target.value,
                })
              }
            />
          </label>
          <button
            disabled={
              busy ||
              !newTemplate.name ||
              !newTemplate.subjectInstructions ||
              !newTemplate.bodyInstructions
            }
            onClick={createTemplate}
            type="button"
          >
            保存模板
          </button>
        </details>
        <p role="status">{message}</p>
      </section>

      <div className="draft-columns">
        <aside className="catalog-panel draft-list">
          <h3>草稿历史</h3>
          {drafts.map((draft) => (
            <button
              className={draft.id === activeDraftId ? "active" : ""}
              key={draft.id}
              onClick={() => selectDraft(draft)}
              type="button"
            >
              <strong>{draft.subject}</strong>
              <span>
                v{draft.generationVersion} · {draft.reviewStatus} · {draft.contactStatus}
              </span>
            </button>
          ))}
          {!drafts.length && <p>尚无草稿。</p>}
        </aside>

        <section className="catalog-panel draft-editor">
          {active ? (
            <>
              <div className="panel-heading">
                <div>
                  <p className="eyebrow">Review before using</p>
                  <h3>草稿编辑器</h3>
                </div>
                <span>{active.reviewStatus}</span>
              </div>
              <label>
                主题
                <input
                  value={edit.subject}
                  onChange={(event) => setEdit({ ...edit, subject: event.target.value })}
                />
              </label>
              <label>
                正文
                <textarea
                  className="draft-body"
                  value={edit.body}
                  onChange={(event) => setEdit({ ...edit, body: event.target.value })}
                />
              </label>
              {[...active.factualWarnings, ...active.firstPersonWarnings].map((warning) => (
                <p className="draft-warning" key={warning}>
                  {warning}
                </p>
              ))}
              <div className="draft-actions">
                <button
                  disabled={busy}
                  onClick={() =>
                    updateDraft({
                      subject: edit.subject,
                      body: edit.body,
                      changeNote: "用户在草稿编辑器中修改",
                    })
                  }
                  type="button"
                >
                  保存修改
                </button>
                <button
                  disabled={busy}
                  onClick={() => updateDraft({ reviewStatus: "reviewed" })}
                  type="button"
                >
                  标记为已审核
                </button>
                <button
                  disabled={busy || active.reviewStatus !== "reviewed"}
                  onClick={() => updateDraft({ contactStatus: "sent_manual" })}
                  type="button"
                >
                  标记为已手动发送
                </button>
                <button
                  disabled={busy || active.contactStatus !== "sent_manual"}
                  onClick={() => updateDraft({ contactStatus: "replied" })}
                  type="button"
                >
                  标记导师已回复
                </button>
              </div>
              <details className="basis-list">
                <summary>查看每句话的生成依据（{active.sentenceBases.length}）</summary>
                {active.sentenceBases.map((basis, index) => (
                  <article key={`${basis.sentence}-${index}`}>
                    <strong>{basis.sentence}</strong>
                    <p>{basis.explanation}</p>
                    <span>
                      {basis.sourceType} · {basis.sourceIds.join("、")}
                    </span>
                  </article>
                ))}
              </details>
            </>
          ) : (
            <div className="profile-empty">
              <strong>等待待审核草稿</strong>
              <p>先在问题候选池选定一个问题，再生成邮件。</p>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
