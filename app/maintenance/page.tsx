import Link from "next/link";
import { MaintenanceWorkspace } from "./maintenance-workspace";

export default function MaintenancePage() {
  return (
    <main className="catalog-page">
      <header className="catalog-header">
        <div>
          <p className="eyebrow">Phase 07 / Operate with evidence</p>
          <h1>质量、成本与数据维护</h1>
          <p>
            管理模型与提示词版本、检查缓存和调用账本、比较质量快照，并执行可审计的
            导出、备份或显式确认删除。
          </p>
        </div>
        <Link href="/">返回研究总览</Link>
      </header>
      <MaintenanceWorkspace />
    </main>
  );
}
