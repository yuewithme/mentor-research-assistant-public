import Link from "next/link";
import { DraftWorkspace } from "./draft-workspace";

export default function DraftsPage() {
  return (
    <main className="catalog-page">
      <header className="catalog-header">
        <div>
          <p className="eyebrow">Phase 05 / Human-reviewed outreach</p>
          <h1>邮件草稿与审核</h1>
          <p>
            AI 只生成草稿并展示逐句依据。系统没有发信能力，审核后也只能标记为
            “已手动发送”。
          </p>
        </div>
        <Link href="/">返回研究总览</Link>
      </header>
      <DraftWorkspace />
    </main>
  );
}
