import Link from "next/link";
import { ProfileManager } from "./profile-manager";

export default function ProfilesPage() {
  return (
    <main className="catalog-page">
      <header className="catalog-header">
        <div>
          <p className="eyebrow">Phase 03 / Research trajectory</p>
          <h1>导师研究画像</h1>
          <p>
            基于已完成的全部论文卡片分层聚类。事实、跨论文分析和推测分开显示，
            每个主题都能回溯到原论文。
          </p>
        </div>
        <Link href="/">返回研究总览</Link>
      </header>
      <ProfileManager />
    </main>
  );
}
