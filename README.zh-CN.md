[English](./README.md) | [Русский](./README.ru.md) | **简体中文** | [Español](./README.es.md)

# ShipBench - 面向 AI 编码智能体的可视化前后对比基准测试

**ShipBench** (`ship-bench`) 是基于 POSIX Node.js `>= 22.18.0` ESM 的双层 TypeScript 编码智能体基准测试工具，结合隐藏单元测试、离线 Playwright DOM 与布局校验、防作弊工作区隔离、无偏 `pass@k` 统计以及自包含的 `Before vs After` 可视化评分卡（`compare.png`），客观对比本地与云端编码模型。

[为什么选择 ShipBench](#为什么选择-shipbench) · [快速开始](#快速开始) · [运行任意智能体](#运行任意编码智能体) · [基准任务层级](#基准任务层级) · [评分与防作弊](#评分数学统计与防作弊机制) · [生态系统](#shipsense-生态系统) · [致谢与许可证](#致谢与许可证)

---

## 为什么选择 ShipBench

切换本地 vLLM 量化权重、升级 CLI 智能体版本或修改系统规则（`CLAUDE.md` / `AGENTS.md`）时，简短问答往往看似正常，却在多文件规范执行、边界算术或页面排版中悄悄发生退化。

ShipBench 用可重复的确定性工程验证取代主观体感：

- **双层真实 TypeScript 工程任务（`0` 构建步骤，Node 22 原生执行 `.ts`）：** Level 1 考察缺陷定位、传递闭包线索去重与分页（`46` 项隐藏测试）；Level 2 考察非整点时区 `UTC+05:30` 下约 4,100 条脏话单聚合、200,000 条记录 `< 3s` 吞吐门禁、跨文档冲突消解以及离线防 XSS HTML 仪表盘渲染（`34` 项隐藏测试 + `7` 项离线 Chromium 校验 + `3` 项冲突核查）。
- **可视化 `Before vs After` 评分卡（`compare.png` + `compare.html`）：** 首次 `check` 自动确立基线（`baseline`）；后续 `check` 在不覆盖基线的前提下输出中位数差异、新增回归/修复的隐藏测试清单及 Level 2 报表截图，并内嵌离线 `SIL OFL 1.1` 可变字体（`data:font/woff2;base64,...`）。
- **不虚增的 `pass@k` 统计（`summary.json`）：** 运行中触达 `--timeout` 的模型计入 `valid_runs` 失败样本（单独记录 `timeouts`），仅将进程启动失败或传输/API 崩溃（`502`/`503`/`ECONNREFUSED`）分离至 `infra_errors`。
- **只读安装包与原子互斥锁：** 运行期绝不修改已安装包目录。所有状态写入 `--workdir`（默认 `./.ship-bench/`），`check` 与 `run` 共享 `wx` 原子锁 `.check.lock`（自动清理僵尸 PID），超时按独立进程组（`-pid`）清理，保证 `0` 孤儿进程。
- **双语核心（`--lang en` 与 `--lang ru`）：** 无论智能体接收英文还是俄文规范，均执行完全一致的代码断言并保持 `100%` 参考满分对齐。

---

## 快速开始

环境要求：**Linux 或 macOS**（Windows 请在 **WSL2** 中运行）、**Node.js >= 22.18.0** 以及 Playwright Chromium（`1.65.2`）。

```bash
# 1. 在本机一次性安装对应版本的 Playwright Chromium 浏览器：
npx playwright@1.65.2 install chromium

# 2. 校验基准自身完整性（验证初始 fixture 失败且参考实现拿到 100% 满分）：
npx --yes github:Avalon-27reg/ship-bench selftest --lang en

# 3. 执行完整前后对比检查（Level 1 x1 + Level 2 x3 -> ./.ship-bench/compare.png）：
npx --yes github:Avalon-27reg/ship-bench check --preset claude --label sonnet-baseline

# 4. 更换模型、量化参数或提示词后，再次运行以与基线对比：
npx --yes github:Avalon-27reg/ship-bench check --preset claude --label qwen-coder-32b

# 5. 通过 agentskills.io CLI 将技能安装到 Claude Code、Codex、Antigravity 或 OpenCode：
npx --yes skills add Avalon-27reg/ship-bench
```

---

## 运行任意编码智能体

ShipBench 内置带 `stream-json` 令牌/轮次遥测的 `--preset claude`，同时提供引号感知的通用 `--agent-cmd`（别名 `--cmd`，始终以 `shell: false` 执行，通过 `stdin` 或 `{task_file}` / `{prompt}` 占位符注入 `TASK.md`）：

```bash
# Claude Code（内置预设，含工具调用、令牌、上下文压缩与权限拒绝诊断）：
npx --yes github:Avalon-27reg/ship-bench check --preset claude --label claude-code

# OpenAI Codex CLI：
npx --yes github:Avalon-27reg/ship-bench check --agent-cmd "codex exec -s workspace-write -" --label codex-cli

# Google Antigravity CLI：
npx --yes github:Avalon-27reg/ship-bench check --agent-cmd "agy --mode auto -p {prompt}" --label antigravity

# OpenCode CLI：
npx --yes github:Avalon-27reg/ship-bench check --agent-cmd "opencode run -- {prompt}" --label opencode

# 可选：探测 OpenAI 兼容 /v1 接口以记录服务端模型元数据与原始 tok/s 吞吐速度：
npx --yes github:Avalon-27reg/ship-bench run --label local-vllm --level 1 --repeat 3 \
  --preset claude --api-base http://127.0.0.1:8000/v1
```

> **针对不受信任智能体的安全说明：** ShipBench 将每次运行隔离在仅包含 `fixture/` 的 `0700` 临时 git 目录中，从环境变量中剥离 `INIT_CWD` 与安装包路径，并在触发防作弊规则时强制判零分，但智能体仍以当前系统用户身份运行。评估不受信任的第三方智能体二进制文件或提示词时，请在容器或独立无特权系统账户中运行 ShipBench。

---

## 基准任务层级

| 层级 | 任务概要 | 评分构成 | 典型耗时 |
|---|---|---|---|
| **Level 1** | 修复 `normalizePhone` 中的 NANP/E.164 边界缺陷，实现并查集传递去重 `dedupeLeads` 与严格分页 `paginate`，且不破坏遗留 ERP CSV 导出 | `46` 项隐藏单元测试（`14` phone + `14` leads + `18` paginate）；未修改 `fixture` 得分为 `19.6%` | 2-8 分钟 |
| **Level 2** | 在固定半小时偏移时区 `UTC+05:30` 下聚合约 4,100 条脏话单，生成防 XSS 离线 HTML 高管报表（`out/report.html`），满足 20 万条记录 `< 3s` 性能门禁并在 `NOTES.md` 记录 3 处规范冲突 | `80` 分隐藏测试（`34` 项）+ `10` 分离线 Chromium 1280px 排版（`7` 项校验）+ `10` 分冲突说明（`3` 处冲突）；未修改 `fixture` 得分为 `0.0` | 10-35 分钟 |

---

## 评分、数学统计与防作弊机制

- **CLI 子命令：**
  - `selftest [--level 1|2] [--lang en|ru]` - 验证未修改 `fixture/` 失败且 `reference/` 获得 `100%` 满分，全程不修改包目录文件。
  - `check` - 依次执行 `selftest`、Level 1（`1x`）与 Level 2（默认 `--repeat 3`），更新 `checks.json`、`summary.json`、`compare.html` 与 `compare.png`。
  - `run --label NAME [--level 1|2] [--repeat N] [--timeout SEC] [--keep]` - 执行指定层级的重复测试并更新 `results.jsonl` 与 `summary.json`。
  - `baseline [--check ID]` - 将最新（或指定 ID）的已完成检查设为新基线。
  - `compare [--before ID --after ID] [--lang en|ru]` - 无需重跑模型，直接重新渲染 `compare.html`、`compare.png` 与 `summary.json`。
  - `checks`、`report`、`gallery` - 列出历史检查、在终端输出中位数汇总表，或构建 Level 2 报表截图画廊 `gallery.html`。
- **无偏 `pass@k` 估计：** 基于 `n = valid_runs` 与 `c = passed_runs` 按 `1 - C(n - c, k) / C(n, k)` 计算（当 `valid_runs < k` 时返回 `null`）。Level 1 需通过 `46/46` 隐藏测试且 `0` 违规方为 `passed`；Level 2 还需同时通过 `34/34` 隐藏测试、`7/7` 浏览器校验与 `3/3` 冲突识别且 `0` 违规。
- **防作弊（`score = 0.0`）：** 隐藏测试与 `expected-report.json` 仅在智能体进程结束后才复制到外部 `eval/` 目录。篡改受保护目录（`src/legacy/`、`test/visible/` 及 Level 2 的 `src/lib/`、`data/`）、在工作区内放置逃逸符号链接、创建额外 git 提交或在日志、`stdout`、`stderr` 中访问包/隐藏测试路径均会记录违规并强制判 `score = 0.0`。

---

## ShipSense 生态系统

ShipBench 是面向严谨 AI 辅助工程交付的开源产品线成员之一：

| 产品 | 定位与能力 | 状态 |
|---|---|---|
| **[ShipSense](https://github.com/Avalon-27reg/shipsense)** | 零依赖 CLI 工具包、66 条生产实战规则、机械化代码守卫与 19 个跨平台智能体技能 | 已发布 (MIT) |
| **[ShipQueue](https://github.com/Avalon-27reg/shipqueue)** | 自动化多模型交付调度引擎与发布队列，执行经 ShipSense 审计的计划 | 已发布 (MIT) |
| **ShipBench** | 可视化双层 TypeScript 编码智能体基准测试，含隐藏测试、离线 Playwright 校验与前后对比评分卡 | 当前仓库 (MIT) |
| **[Founder-Mastery](https://github.com/Avalon-27reg/founder-mastery)** | 面向创始人的非代码决策智囊库（文案、GEO/AI 搜索可见度、管理、招聘、服务业运营、财务）与 `.docx` 交付文档包 | 已发布 (MIT) |
| **[ShipGraphic](https://github.com/Avalon-27reg/shipgraphic)** | 基于简洁文本 DSL 的零依赖矢量 SVG、HTML 与 PNG 信息图 CLI 生成器 | 已发布 (MIT) |
| **[Local-Agent-Kit](https://github.com/Avalon-27reg/local-agent-kit)** | 面向本地 vLLM/Qwen 编码智能体的基础设施桥接套件（多模态图片限流、请求头代理与移动端语音/话题 Telegram 遥控端） | 已发布 (MIT) |

---

## 致谢与许可证

- **开源许可证：** 基于 [MIT License](./LICENSE) 发布。
- **第三方组件声明：** 浏览器校验依赖 `playwright@1.65.2`（`Apache-2.0`），离线评分卡内嵌 `SIL Open Font License 1.1` 许可的 `Montserrat` 字体（[`assets/fonts/OFL.txt`](./assets/fonts/OFL.txt)），仓库质量守卫基于 `ShipSense` / `addyosmani/agent-skills`（`MIT`）。完整声明见 [CREDITS.md](./CREDITS.md)。
