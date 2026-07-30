export default function Home() {
  const papers = [
    { title: "Vision-Language Models for Scientific Discovery", year: 2026, status: "已精读", evidence: 18 },
    { title: "Grounded Multimodal Reasoning with Sparse Supervision", year: 2025, status: "解析中", evidence: 0 },
    { title: "Reliable Representation Learning under Distribution Shift", year: 2024, status: "待处理", evidence: 0 },
  ];

  return (
    <main className="app-shell">
      <aside className="sidebar">
        <a className="brand" href="#overview" aria-label="寻迹首页">
          <span className="brand-mark">寻</span>
          <span>
            <strong>寻迹</strong>
            <small>Mentor Intelligence</small>
          </span>
        </a>
        <nav aria-label="主要导航">
          <a className="nav-item active" href="#overview"><span>01</span>研究总览</a>
          <a className="nav-item" href="/mentors"><span>02</span>导师与论文</a>
          <a className="nav-item" href="/analysis"><span>03</span>精读队列</a>
          <a className="nav-item" href="/profiles"><span>04</span>研究画像</a>
          <a className="nav-item" href="/questions"><span>05</span>问题候选</a>
          <a className="nav-item" href="/drafts"><span>06</span>邮件草稿</a>
          <a className="nav-item" href="/discover"><span>07</span>发现导师</a>
          <a className="nav-item" href="/maintenance"><span>08</span>质量与维护</a>
        </nav>
        <div className="safety-note">
          <span>人工审核模式</span>
          <p>系统不会发送邮件，所有第一人称内容均由你确认。</p>
        </div>
      </aside>

      <section className="workspace" id="overview">
        <header className="topbar">
          <div>
            <p className="eyebrow">导师研究档案 / ZJU-AI-001</p>
            <h1>从论文全集，到真正值得问的问题</h1>
          </div>
          <div className="top-actions">
            <span className="system-status"><i /> AI接口待配置</span>
            <a className="primary-action" href="/mentors">导入导师</a>
          </div>
        </header>

        <section className="mentor-hero">
          <div className="mentor-identity">
            <div className="avatar">陈</div>
            <div>
              <div className="label-row">
                <span>示例档案</span>
                <span>身份可信度 96%</span>
              </div>
              <h2>陈启明 教授</h2>
              <p>浙江大学 · 人工智能研究所</p>
              <div className="tags">
                <span>多模态学习</span>
                <span>可信AI</span>
                <span>AI for Science</span>
              </div>
            </div>
          </div>
          <div className="completion-ring" aria-label="论文分析完成度35%">
            <strong>35%</strong>
            <span>全量分析</span>
          </div>
        </section>

        <section className="metrics" aria-label="处理指标">
          <article><span>已发现论文</span><strong>86</strong><small>3个来源交叉验证</small></article>
          <article><span>全文可得</span><strong>72</strong><small>83.7% 全文覆盖</small></article>
          <article><span>已完成精读</span><strong>30</strong><small>累计 426 条证据</small></article>
          <article><span>待审核问题</span><strong>12</strong><small>首封邮件推荐 3 条</small></article>
        </section>

        <div className="content-grid">
          <section className="panel paper-panel" id="papers">
            <div className="panel-heading">
              <div><p className="eyebrow">Corpus pipeline</p><h3>论文处理队列</h3></div>
              <button type="button" className="text-button">查看全部 86 篇 →</button>
            </div>
            <div className="paper-list">
              {papers.map((paper, index) => (
                <article className="paper-row" key={paper.title}>
                  <span className="paper-index">{String(index + 1).padStart(2, "0")}</span>
                  <div className="paper-main">
                    <h4>{paper.title}</h4>
                    <p>{paper.year} · 与导师身份匹配 · 版本已合并</p>
                  </div>
                  <span className={`paper-status status-${paper.status}`}>
                    {paper.status}
                  </span>
                  <small>{paper.evidence ? `${paper.evidence} 条证据` : "—"}</small>
                </article>
              ))}
            </div>
          </section>

          <section className="panel focus-panel" id="reading">
            <div className="panel-heading">
              <div><p className="eyebrow">Evidence first</p><h3>本轮精读</h3></div>
              <span className="live-dot">处理中</span>
            </div>
            <div className="reading-card">
              <span className="reading-label">核心研究问题</span>
              <p>如何让视觉语言模型在科学图表与专业术语密集的场景中保持可验证推理？</p>
              <div className="evidence-card">
                <strong>证据 #12</strong>
                <p>第 6 页 · §3.2 · Figure 2</p>
                <span>置信度 94%</span>
              </div>
            </div>
            <div className="progress-block">
              <div><span>章节解析</span><b>8 / 11</b></div>
              <div className="progress-track"><i /></div>
              <small>任务可中断恢复 · 已缓存当前结果</small>
            </div>
          </section>
        </div>

        <section className="panel timeline-panel">
          <div className="panel-heading">
            <div><p className="eyebrow">Research trajectory</p><h3>研究脉络预览</h3></div>
            <span className="muted">需完成更多论文后生成正式画像</span>
          </div>
          <div className="timeline">
            <div><time>2022</time><i /><strong>鲁棒表征学习</strong><p>从分布偏移问题切入</p></div>
            <div><time>2024</time><i /><strong>可信多模态</strong><p>扩展至跨模态对齐</p></div>
            <div><time>2026</time><i /><strong>AI for Science</strong><p>聚焦科学发现中的可验证推理</p></div>
          </div>
        </section>
      </section>
    </main>
  );
}
