# mentorctl

`mentorctl` 是供用户、脚本和 Codex 调用导师助手 API 的机器可读 CLI。
不会发送邮件，也不会绕过 Web 端或 CLI 的人工审核门。

## 运行

```powershell
npm run mentorctl -- doctor
npm run mentorctl -- mentors list --institution 浙江大学
npm run mentorctl -- progress
```

安装当前包后，也可以直接运行：

```powershell
mentorctl doctor
```

默认 API 地址是 `http://127.0.0.1:3000`。可通过环境变量或全局参数覆盖：

```powershell
$env:MENTOR_API_BASE_URL = "https://your-private-deployment.example"
npm run mentorctl -- doctor

npm run mentorctl -- --base-url http://127.0.0.1:8787 progress
```

## 输出协议

业务命令成功时，stdout 只写入一行 JSON：

```json
{"ok":true,"command":"doctor","data":{"baseUrl":"http://127.0.0.1:3000","status":"ok","service":"mentor-research-assistant","emailSendingEnabled":false}}
```

业务错误写入 stderr，格式为：

```json
{"ok":false,"error":{"code":"network_error","message":"Could not reach the mentor assistant API.","details":{"baseUrl":"http://127.0.0.1:3000"}}}
```

帮助和版本信息遵循常规 CLI 文本格式。

## 稳定退出码

| 退出码 | 含义 |
|---:|---|
| 0 | 成功 |
| 2 | 命令或参数错误 |
| 3 | 本地配置错误 |
| 4 | 网络连接错误 |
| 5 | API 错误或响应契约不匹配 |
| 70 | 未预期的内部错误 |

CLI 不输出鉴权密钥、模型密钥、服务端堆栈或底层网络异常详情。

## 可恢复的端到端工作流

状态文件只保存公开范围、业务 ID、步骤结果摘要和下一动作，不保存 API
密钥、PDF 正文或完整模型输出。已完成步骤再次运行时返回
`"resumed": true`，不会重复调用 API。

每次外部调用前，CLI 先写入 `pendingStep`。如果请求可能已经到达服务端但响应
因断线丢失，后续重跑会返回 `workflow_reconciliation_required`，不会猜测性
重放。先通过 Web/API 检查服务端是否完成；只有确认可以安全重试后才清除：

```powershell
npm run mentorctl -- workflow reconcile `
  --state .project/local/zju-ai.json `
  --confirm "CLEAR PENDING STEP FOR RETRY"
```

付费画像、问题和草稿步骤尤其不能在未核对服务端状态时直接解锁重试。

```powershell
# 1. 初始化范围
npm run mentorctl -- workflow init `
  --state .project/local/zju-ai.json `
  --region 浙江杭州 `
  --institution 浙江大学 `
  --department 计算机学院 `
  --keywords "人工智能,多模态学习" `
  --max-candidates 20

# 2. 发现导师；断线后可原命令重跑
npm run mentorctl -- workflow discover `
  --state .project/local/zju-ai.json

# 3. Codex 交叉核验候选后确认或淘汰；身份冲突才询问用户
npm run mentorctl -- workflow review-candidates `
  --state .project/local/zju-ai.json `
  --ids "candidate-id-1,candidate-id-2" `
  --action confirm

# 4. 聚合论文并生成归属核验工作表
npm run mentorctl -- workflow collect-papers `
  --state .project/local/zju-ai.json `
  --mentor-id mentor-id `
  --output .project/local/mentor-papers-review.json
```

论文工作表初始为 `reviewedByAgent: false`，每篇为
`reviewStatus: "pending"`。Codex 根据作者标识、机构、主页和共同作者核对
归属后，将总开关改为 `true`，并把每篇状态改为 `approved`、`rejected`
或 `uncertain`。存在 `uncertain` 时停止并请求用户处理；正常情况下不需要
用户逐篇审核。

```powershell
# 5. 只导入 Codex 已确认归属的论文；不会自动启动精读
npm run mentorctl -- workflow import-papers `
  --state .project/local/zju-ai.json `
  --mentor-id mentor-id `
  --input .project/local/mentor-papers-review.json

# 6. Codex 对论文目录聚类并导入领域规划
npm run mentorctl -- workflow import-field-plan `
  --state .project/local/zju-ai.json `
  --mentor-id mentor-id `
  --input .project/local/mentor-fields.json

# 7. 唯一正常人工中断：用户选择一个研究领域
npm run mentorctl -- workflow choose-field `
  --state .project/local/zju-ai.json `
  --mentor-id mentor-id `
  --field-id multimodal-agents `
  --confirm "CHOOSE RESEARCH FIELD"
```

`choose-field` 会立即在所选领域内自动选择3篇经典论文和3篇近期论文，
返回每篇的入选角色与理由，不再要求用户审核这6篇。经典论文必须早于
规划生成年份的近三年窗口；近期论文必须位于该窗口内。只有以下异常暂停：

- 可合法获取且归属明确的经典论文不足3篇；
- 可合法获取且归属明确的近期论文不足3篇；
- PDF 损坏、解析截断或后续证据校验失败。

领域规划文件由 Codex 生成，必须包含 `generatedBy: "codex"`、领域说明、
论文角色、选择分数、选择理由、影响证据、来源 URL、全文状态和作者归属
状态。CLI 会校验文件哈希，防止领域选择后规划被静默替换。

```powershell
# 8. 对自动选出的6篇合法 PDF 运行远程 PaddleOCR，由 Codex 精读

# 9. 将同一 PDF 的解析产物和精读产物一起导入
npm run mentorctl -- workflow import-reading `
  --state .project/local/zju-ai.json `
  --paper-id paper-id `
  --parsed .project/local/paper.paddleocr.json `
  --reading .project/local/paper.reading.json `
  --confirm "IMPORT VERIFIED READING"

# 10. 6篇全部精读后，自动继续生成画像、问题和待审核草稿
npm run mentorctl -- workflow generate-profile `
  --state .project/local/zju-ai.json `
  --mentor-id mentor-id `
  --confirm "GENERATE PROFILE"

npm run mentorctl -- workflow generate-questions `
  --state .project/local/zju-ai.json `
  --mentor-id mentor-id `
  --confirm "GENERATE QUESTIONS"

npm run mentorctl -- workflow generate-draft `
  --state .project/local/zju-ai.json `
  --mentor-id mentor-id `
  --confirm "GENERATE DRAFT"
```

问题生成会自动选择首封邮件适用分最高且风险门槛合格的一条；没有合格问题
时按异常暂停，不要求用户在正常流程中审核问题候选。

最终步骤只生成 `reviewStatus` 为待审核的草稿，并返回 `emailSent: false`。
用户在 Web 中审核、编辑后自行通过邮箱发送。`mentorctl` 不提供发送命令。

查看任意时点的恢复位置：

```powershell
npm run mentorctl -- workflow status --state .project/local/zju-ai.json
```
