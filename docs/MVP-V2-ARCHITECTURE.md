# MVP v2 架构与实施顺序

## 目标边界

- 输入地区、学校和研究方向，形成可审核的导师候选集。
- 聚合导师论文，保留来源、归属置信度和全文可得状态。
- Codex 先对论文目录聚类；用户只选择一次研究领域。
- 领域选定后自动选择同领域3篇经典论文和3篇近三年论文，不设置论文名单
  审核关卡。
- 只有获得并解析全文后，才生成“精读”结果和带页码证据。
- 聚合论文卡片形成导师研究画像，再生成问题和邮件草稿。
- 邮件永远只生成草稿；用户审核后自行发送。
- Web 与 CLI 使用同一套应用服务和持久化状态，任务可恢复、可重试。

## 信息流

```mermaid
flowchart LR
    A["范围：地区 / 学校 / 方向"] --> B["导师发现与 Codex 身份核验"]
    B --> C["论文多源聚合与作者归属"]
    C --> D["Codex 研究领域聚类"]
    D --> E{"用户选择一个领域"}
    E --> F["自动选择 3 篇经典 + 3 篇近期论文"]
    F --> G{"6 篇均有合法全文且归属明确？"}
    G -- "否" --> X["异常暂停：报告缺口"]
    G -- "是" --> H["远程 PDF 解析：PaddleOCR PP-StructureV3"]
    H --> I["带页码章节 / 表格 / 图片引用"]
    I --> J["Codex 全文精读与逐页证据复核"]
    J --> K["同领域研究路线与论文卡片"]
    K --> L["Codex 自动选择一个问题"]
    L --> M["Codex 邮件草稿与二次事实审校"]
    M --> N["用户审核、编辑并手动发送"]
    N --> O["手动记录联系状态和回复"]
```

## 模块

| 模块 | 主职责 | MVP 技术选择 |
|---|---|---|
| Web 控制台 | 处理身份异常、选择领域、查看任务、编辑草稿 | 现有 Next/Vinext |
| `mentorctl` | 供用户和 Codex 操作工作流 | TypeScript + Commander + Zod |
| Codex Skill | 全流程决策、全文理解、研究思考与最终写作 | `$find-and-contact-mentors` |
| 应用 API | Web/CLI 共用命令与查询 | 现有 Route Handlers |
| Codex 审核产物导入 | 持久化画像、一个问题和待审核草稿 | `POST /api/mentors/{mentorId}/codex-review` |
| 任务状态机 | 幂等、重试、断点和进度 | 现有 D1 表，逐步加入 lease/checkpoint |
| 文件存储 | PDF 与解析产物 | R2 |
| 学术发现 | 导师与论文候选 | 院校官网 + ROR + OpenAlex；Crossref/DBLP/arXiv 补充 |
| 全文获取 | 开放全文和手工上传 | OpenAlex OA/Unpaywall/arXiv/CORE/OpenAIRE |
| 文档解析 | 布局、OCR、页码、公式和表格 | 云端 PaddleOCR 3.7 / PP-StructureV3；GROBID 后续补引文结构 |
| 可选模型网关 | 批量结构化抽取，不作为最终权威 | Qwen/OpenAI-compatible + Zod |

Crossref 仅用于 DOI 和出版元数据补全，不承担全文精读。`CROSSREF_MAILTO`
用于 polite pool 和问题联系，不是收件地址；未配置时仍可运行，但请求优先级较低。

### 多源质量与冲突规则

- OpenAlex 提供作者标识、机构、主题、计量和开放全文线索，是广覆盖主源。
- Crossref 提供出版方注册的 DOI 和出版元数据，是 DOI/版本补全主源。
- DBLP 是计算机领域的开放补源；其搜索结果不声明当前任职机构，因此单源结果保持较低作者归属置信度并等待审核。
- 每条来源分别计算权威性、身份依据、范围匹配、新鲜度和冲突惩罚，保存总分与可读原因；不再按来源名称硬编码一个不可解释的可靠度。
- ORCID 相同或“姓名 + 机构”一致且标识不冲突时才合并导师；同名但 ORCID 不同者强制拆分并显示冲突。
- 论文优先按 DOI 合并；无 DOI 时才使用标题指纹。同标题但 DOI 冲突的记录不会自动合并。
- `POST /api/mentors/:mentorId/papers/collect` 并行聚合可用来源并返回覆盖报告。单个来源失败不会丢弃其他结果；Codex 核验作者归属，只有无法消解的冲突才请求用户处理。
- 覆盖报告统一表述为“当前来源与配置上限内发现的全部记录”，不声称获得导师的绝对完整论文全集。
- `mentorctl workflow import-field-plan` 保存 Codex 生成的领域候选及证据摘要；
  `choose-field` 是正常流程中唯一的研究中断，确认后按分数自动选择3篇经典
  与3篇近期论文。未入选论文不能进入该批精读，6篇未读齐时不能生成画像。

## 模型路由

| 工作流 | 默认方案 | 思考模式 |
|---|---|---|
| 导师发现、身份核验 | Codex Skill + 官方来源 | Codex 复核 |
| 抓取、去重、规则评分 | 应用规则 + Codex 冲突复核 | 无 |
| 领域聚类与3+3选篇 | Codex 评分 + 应用确定性校验 | 仅领域由用户选择 |
| PDF OCR/布局 | 远程 `PP-StructureV3`，经 SSH 隧道调用 | 无 |
| 批量结构化抽取 | 可选 `qwen3.7-plus` | 仅生成待复核中间产物 |
| 论文精读 | Codex Skill 对照 PDF、解析页与证据 | Codex |
| 导师画像 | Codex Skill | Codex |
| 问题生成与复核 | Codex Skill | Codex |
| 邮件草稿与事实审校 | Codex Skill | Codex |
| 嵌入/重排 | 数据量达到阈值后再引入 | 后续评估 |

Qwen 输出不得直接进入导师画像、问题或邮件。现存 Qwen 产物作为不可信
初稿，由 Codex 对照全文和逐页证据决定保留、修正或丢弃。

Codex 完成复核后，通过 `codex-review` 接口一次性导入画像、一个首封邮件
问题和逐句依据草稿。接口会再次验证论文/证据引用、问题风险、称呼、逐句
依据和问号数量；重复提交同一提示词版本时覆盖原产物，不创建重复草稿。
接口只写入 `draft / not_contacted`，不接受发送状态。

## 环境变量

规范变量为：

```dotenv
LLM_PROVIDER=qwen
LLM_API_KEY=
LLM_BASE_URL=https://dashscope.aliyuncs.com/compatible-mode/v1
LLM_MODEL=qwen3.7-plus
LLM_ENABLE_THINKING=
OPENALEX_API_KEY=
CROSSREF_MAILTO=
PADDLEOCR_BASE_URL=http://127.0.0.1:18100/api/parser
PADDLEOCR_API_KEY=
PADDLEOCR_PARSER_VERSION=3.7.0
PADDLEOCR_TIMEOUT_SECONDS=900
```

迁移期间继续兼容 `ADVISOR_API_LLM_*` 和 `OPENAI_*`。优先级为：
`LLM_*`、`ADVISOR_API_LLM_*`、`OPENAI_*`。

## 独立交付阶段

1. 阶段 8：Qwen 模型网关与环境变量兼容。
2. 阶段 9：`mentorctl` CLI 骨架、JSON 输出、稳定退出码和只读诊断。
3. 阶段 10：本地 Docling 解析器、解析产物契约和 Qwen 全文精读。
4. 阶段 11：导师/论文多源聚合扩展与来源质量评分。
5. 阶段 12：端到端 CLI 编排、恢复、人工审核门和小规模真实验收。
6. 阶段 13：用云端 PaddleOCR PP-StructureV3 替换本地 Docling 运行依赖。
7. 阶段 15：加入单一领域选择关卡、同领域3篇经典＋3篇近期论文自动精读计划。

每个阶段均独立测试、提交、推送并通过 Pull Request 验收。
