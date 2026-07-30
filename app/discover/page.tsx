import Link from "next/link";
import { DiscoveryWorkspace } from "./discovery-workspace";

export default function DiscoverPage() {
  return (
    <main className="catalog-page">
      <header className="catalog-header">
        <div>
          <p className="eyebrow">Phase 06 / Scope discovery</p>
          <h1>导师发现与批量工作台</h1>
          <p>
            按地区、学校和研究方向生成带来源的候选；只有你确认后才加入导师库，
            且不会自动开始论文精读。
          </p>
        </div>
        <Link href="/">返回研究总览</Link>
      </header>
      <DiscoveryWorkspace />
    </main>
  );
}
