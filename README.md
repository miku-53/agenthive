<div align="center">

# 🐝 AgentHive 群智蜂巢

### 多智能体自主任务平台 · Multi-Agent Autonomous Task Platform

**下达一个目标，六个智能体自己分工把活干完。**
规划 → 检索 → 可视化 → 沙箱验证 → 成稿 → 质检，全程实时可视化、可观测、可追溯。

[![CI](https://img.shields.io/badge/CI-GitHub_Actions-2088ff)](.github/workflows/ci.yml)
![Node](https://img.shields.io/badge/node-%E2%89%A518-brightgreen)
![Dependencies](https://img.shields.io/badge/runtime_dependencies-0-8b5cf6)
![Tests](https://img.shields.io/badge/tests-76_passing-3ecf8e)
![License](https://img.shields.io/badge/license-MIT-blue)

</div>

---

## 🤖 100% AI 全流程开发声明

**本仓库是「AI 自主完成一个完整软件项目」的实证成果。**

| 环节 | 执行者 |
|---|---|
| 需求分析 / 选题决策 | AI |
| 架构设计 / 技术选型 | AI |
| 全部编码（后端 + 前端 + 工具 + 检索引擎） | AI |
| 测试设计与实现（56 项，含模糊测试与 UI 自动化） | AI |
| Bug 定位与修复 / 性能与安全加固 | AI |
| 文档 / README / CI / 部署方案 | AI |
| 人类参与 | 下达目标、回复「继续」 |

> 技术栈：DeepSeek GLM（模型）× DeepSeek Harness（Agent 运行环境）。全过程无人工写码，提交历史即证据。

## ✨ 它能做什么

在「任务台」下达目标（例如 *写一份《2027 年 AI 智能体技术趋势调研报告》*），然后围观：

```
🗺️ 规划师 ──▶ 🔍 研究员 ×2（⚡并行）──▶ 📊 分析师 ──▶ 🛠️ 工程师 ──▶ ✍️ 写手 ──▶ ✅ 审校
              黑板模式消息总线 · 全程工具审计 · 审校不合格自动触发修复回路
```

- **🚀 任务台** — 目标进来，报告出去：计划清单（Manus 式勾选 + 并行标记）、智能体消息总线、工具调用时间线、报告流式生成、五项质检评分、一键下载 `.md`
- **💬 对话** — 快速问答，先检索语料再回答，附来源
- **🧰 工具箱** — MCP 风格注册中心 + **Try-it 控制台**：按 JSON Schema 自动生成表单，直接执行任意工具
- **📈 轨迹** — OpenTelemetry 风格的 span 瀑布图 + 参数 JSON 展开（Agent 可观测性）

## 🧭 广域并行研究（Wide Research）· 借鉴 Manus

给一组对象，**每个对象派一名独立上下文的研究员并行摸底**，再汇总成对比表：

```
分别调研 MCP、RAG、智能体、端侧小模型
      ↓ 规划师自动识别 4 个对象（顿号 / 编号 / 多行列表都认）
🔍研究员·MCP  🔍研究员·RAG  🔍研究员·智能体  🔍研究员·端侧小模型   ← ⚡ 并行，互不污染上下文
      ↓ 各自成卡（笔记带对象归属）
📊 广域覆盖图 → ✍️ 对象总览对比表 + 逐个对象要点 → 🛠️ 文档QA → ✅ 审校
```

- **对象总览对比表**：`对象 | 覆盖 | 核心要点 | 来源`
- **覆盖诚实**：语料没有的对象如实标注「未覆盖」，不臆造
- **覆盖图**：按对象统计命中笔记数一眼看出谁有料谁没有
- 前端：示例卡「🧭 4 个对象 · 并行摸底」一键体验；计划区显示研究对象 chips

## 🆕 v3 竞赛版：五条主线

| 主线 | 落地 |
|---|---|
| **协议原生互操作** | ① **MCP Server 模式**：`POST /mcp`（JSON-RPC 2.0），任何 MCP 客户端可调用我们的 6 个工具；② **A2A 代理卡**：`/.well-known/agent.json` 暴露能力，`POST /a2a/tasks` 接受其他 agent 的任务委托 |
| **真大脑** | 大模型全链路接管：规划（JSON mode）、研究（查询扩展）、创作（直接起草成稿）、对话（工具循环）；**本地模型自动探测**（Ollama 等，探测到即插即用）；离线引擎永远兜底 |
| **人在回路（HITL）** | 审批门：写手动笔前暂停，弹出成稿计划等你**批准或给修改意见**，意见融入成稿；首页一键开关（`HITL_GATE` / 界面复选框） |
| **自我进化** | 知识库自写回：每次任务的审校复盘自动蒸馏为 learned 语料条目（Voyager 式技能库），下次同类任务检索即受益 |
| **可评测** | `npm run eval`：标准目标集跑完整流水线，输出评分对比报告（`data/eval-report.md`）；离线模式即确定性基线，配大模型重跑得对照组 |

### 互操作示例

```bash
# 把我们的工具挂进任意 MCP 客户端（Claude Desktop / Cline 等）
# mcp 配置：{ "url": "http://localhost:3210/mcp" }（Streamable HTTP）

# 其他 agent 把任务委托给我们
curl -X POST http://localhost:3210/a2a/tasks -H "Content-Type: application/json" \
  -d '{"goal":"写一份项目方案书"}'
```

## 🌟 创新点（每条附 30 秒自证动作）

| # | 创新点 | 30 秒自证 |
|---|---|---|
| 1 | **自我进化闭环（可见 improvement curve）**：任务复盘自动蒸馏为教训写回语料；后续任务检索并应用历史教训；评分曲线持续可见 | 跑两次相同目标的任务 → 第二次消息总线出现「自我进化闭环：应用了 N 条历史教训」；🧬 进化 tab 看曲线与教训库 |
| 2 | **双模式自动降级（永不翻车）**：离线引擎全功能可跑；大模型 Key 错误/断网自动降级并播报 | `.env` 故意填错 Key 重启 → 任务照常完成，消息总线提示降级 |
| 3 | **协议原生互操作**：自身既是 MCP Server（工具可被任何 MCP 客户端调用）又是 A2A Agent（可被其他 agent 委托任务） | MCP 客户端填 `http://localhost:3210/mcp`；或 curl `/a2a/tasks` 拿回完整报告 |
| 4 | **全链路可观测 + 完整回放**：span 瀑布、Prometheus 指标、历史任务还原消息总线/笔记/图表 | 📈 轨迹 tab 看瀑布；侧栏点任意历史任务看完整回放 |
| 5 | **人在回路 HITL**：写手动笔前暂停等批准/修改意见，意见融入成稿 | 首页勾选「暂停等我确认」→ 跑任务 → 审批模态出现 |
| 6 | **回归测试网即护城河**：77+ 测试含对抗用例（空字节 DoS、SSE chunk 死循环、假 DOM 前端验收、模糊测试） | `npm test` 全绿；clone 者跑同一套测试会当场红 |
| 7 | **零依赖全栈**：后端仅 Node 原生模块，前端原生 JS，无构建步骤 | `node server/index.js` 一条命令起全栈 |
| 8 | **AI 端到端交付证据**：需求/架构/编码/测试/部署全 AI 完成，人类仅下达目标 | git 提交历史与 README 作者声明 |

## 🧭 边界与状态（诚实清单）

| 边界 | 状态 |
|---|---|
| 离线无语义理解（同义词/别名瞎） | ✅ 已缓解：同义词/别名对称扩展（查询侧+索引侧），81 测试含别名回归 |
| 评测宽松无区分度 | ✅ 已加严：审校增覆盖广度 ≥3 主题域、引用密度 ≥5 两条硬指标 |
| 离线创作只给框架非成稿 | 🟡 半解决：示例驱动半成品稿（每类工件附可直接替换的示例句）+ 本地 Ollama 自动接 LLM 成稿；真正个性化成稿仍需模型 |
| 零依赖下无真向量检索 | ✅ 条件性解决：向量适配器自动接模型 embedding（本地 Ollama 等 /v1/embeddings）做 RRF 混合检索；无模型自动落回 BM25+同义词 |
| 多用户/并发/崩溃恢复 | ✅ 已解决：node:sqlite 内置存储（WAL 事务 + 崩溃恢复 + 多进程读），仍零第三方依赖；老 Node 自动降级 JSON；旧档案自动迁移。**水平分布式**仍属基础设施范畴（诚实残留） |

## 🧰 内置工具（MCP 风格注册中心）

| 工具 | 能力 |
|---|---|
| `knowledge_search` | BM25 中文检索（自研分词：字 + 二元组，零分词库） |
| `web_search` | 联网检索（Serper，可配置；失败自动回退内置语料并标注 simulated） |
| `calculator` | 安全计算器：词法分析 + 调度场算法，不使用 eval |
| `chart_maker` | 数据集 → SVG 图表（bar / line / pie，主题自适应） |
| `code_sandbox` | `node:vm` 隔离沙箱：无网络/文件系统，800ms 硬超时 |
| `time_now` | 时钟 |

## 🏗️ 架构

```mermaid
graph TD
    UI["原生 SPA<br/>任务台/对话/工具箱/轨迹"] -->|SSE 事件流| ORCH["编排器 Orchestrator"]
    ORCH --> P["🗺️ 规划师<br/>意图 → 计划"]
    ORCH --> R["🔍 研究员<br/>多路检索"]
    ORCH --> A["📊 分析师<br/>图表 + 量化洞察"]
    ORCH --> E["🛠️ 工程师<br/>vm 沙箱校验"]
    ORCH --> W["✍️ 写手<br/>流式成稿"]
    ORCH --> V["✅ 审校<br/>五项质检 + 修复回路"]
    R & A & E & W --> REG["MCP 风格工具注册中心"]
    REG --> K[("BM25 语料库")]
    REG --> LLM["大模型 API（可选）"]
    ORCH --> STORE[("任务档案<br/>事件溯源")]
```

**双模式永不翻车**：所有认知环节都有离线引擎兜底（无 Key / 断网 / 接口异常时自动降级），配置 `LLM_API_KEY` 后规划、成稿、评审无缝切换为大模型驱动。

## 🚀 快速开始（30 秒）

```bash
node server/index.js   # Node ≥ 18；零第三方依赖，无需 npm install
```

打开 <http://localhost:3210>。Windows 下直接双击 `启动AgentHive.bat`。

可选增强 —— 复制 `.env.example` 为 `.env`：

```ini
LLM_API_KEY=sk-...        # DeepSeek 等任意 OpenAI 兼容服务
SERPER_API_KEY=...        # 研究员真实联网检索
LAN=true                  # 局域网可访问
```

### 去哪接 API（四种来源，任选）

| 来源 | 操作 |
|---|---|
| **界面向导（最简单）** | 点左下角状态胶囊或首页「接入大模型」横幅 → 粘贴 Key → 测试并接入（可勾选写入 .env） |
| **DeepSeek 云端** | [platform.deepseek.com](https://platform.deepseek.com) 注册 → API Keys → 创建；任意 OpenAI 兼容服务（SiliconFlow / Moonshot / 智谱 / OpenRouter…）在向导里填服务地址即可 |
| **本地 Ollama（免费）** | `ollama pull qwen2.5:7b`；启动自动探测，向导里也可手动扫描 |
| **系统环境变量** | `DEEPSEEK_API_KEY` 或 `LLM_API_KEY`，启动自动识别 |

三种状态的关系：离线引擎是**兜底与评测基线**（永不翻车）；接模型是**增强**；模型异常**自动降级回离线**。

## 🧪 测试（76 项，全绿）

```bash
npm test
```

单元（计算器 / 图表 / 沙箱隔离 / 注册中心 / 规划师）→ 集成（离线任务端到端）→ API 全链路（SSE 事件流 / 归档回放）→ **模糊测试**（坏 JSON / emoji 目标 / 括号炸弹 / 并发 / 客户端中断 / 路径穿越 / 空字节 DoS）→ **UI 假 DOM 测试场**（真实前端代码 × 真实后端的自动化验收）。

## 📦 部署

见 [deploy/部署指南.md](deploy/部署指南.md)：本机 / 局域网 / Render 公网 / Docker。上线验收清单与常见问题都在里面。

## 📄 文档

- [需求文档](docs/01-需求文档.md)
- [技术方案](docs/02-技术方案.md)（含并行编排、事件协议、安全设计）
- [演示脚本与答辩要点](docs/03-演示脚本与答辩要点.md)

## 🔭 Roadmap

- [ ] 桥接真实 MCP Server（协议适配层已就绪）
- [ ] 向量检索升级（`rag/index.js` 接口已预留）
- [ ] 多智能体真正并发收尾后的任务依赖 DAG
- [ ] 知识库可视化编辑后台

## License

[MIT](LICENSE) · 语料库中的数字为教学示意数据（已标注），替换 `data/corpus/*.json` 即可接入真实资料。
