import Link from "next/link";
import { MentorManager } from "./mentor-manager";

export default function MentorsPage() {
  return (
    <main className="catalog-page">
      <header className="catalog-header">
        <div>
          <p className="eyebrow">Phase 01 / Identity & corpus</p>
          <h1>导师档案与论文全集</h1>
          <p>
            每条导师和论文信息都保留来源。低置信度论文必须人工确认后，才能进入精读队列。
          </p>
        </div>
        <Link href="/">返回研究总览</Link>
      </header>
      <MentorManager />
    </main>
  );
}
