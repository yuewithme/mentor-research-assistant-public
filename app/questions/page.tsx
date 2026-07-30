import Link from "next/link";
import { QuestionManager } from "./question-manager";

export default function QuestionsPage() {
  return (
    <main className="catalog-page">
      <header className="catalog-header">
        <div>
          <p className="eyebrow">Phase 04 / Question quality</p>
          <h1>问题候选池</h1>
          <p>
            问题必须引用真实论文证据，并单独评估正文已回答风险、理解错误风险、
            回答成本和首封邮件适用度。
          </p>
        </div>
        <Link href="/">返回研究总览</Link>
      </header>
      <QuestionManager />
    </main>
  );
}
