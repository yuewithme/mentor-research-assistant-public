import Link from "next/link";
import { AnalysisManager } from "./analysis-manager";

export default function AnalysisPage() {
  return (
    <main className="catalog-page">
      <header className="catalog-header">
        <div>
          <p className="eyebrow">Phase 02 / Full-text pipeline</p>
          <h1>论文上传与精读队列</h1>
          <p>
            PDF保存在私有对象存储中。任务状态、重试次数和Token用量持久化，
            中断后可以从最后一个任务继续。
          </p>
        </div>
        <Link href="/">返回研究总览</Link>
      </header>
      <AnalysisManager />
    </main>
  );
}
