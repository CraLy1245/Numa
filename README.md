# Numa

**当前版本：`v1.3.2`**

极简个人口算速成训练应用（Web / PWA + Android APK），采用本地毫秒级高精度出题引擎与多模型 AI 薄弱点诊断规划。

---

## 下载与安装（Android APK）

前往 GitHub Releases 获取最新正式版安装包：

- **最新版下载**：[Releases · Latest](https://github.com/CraLy1245/Numa/releases/latest)（下载 `Numa-v1.3.2.apk` 直接安装）

> - 正式版采用固定签名证书打包，支持在 OPPO 等 Android 设备上**直接覆盖升级**并保留本地数据。
> - **Android 代理与 Karing VPN 说明**：内置纯 TCP 原生网络插件 `NumaHttp`，规避 WebView QUIC 漏流，并自动探测 Karing（`3066` / `3067`）、Clash（`7890`）、v2rayNG（`10809` / `10808`）、NekoBox（`2080`）等本机代理端口。若遇到 Google 地区限制（如香港节点），请切换至美国、日本或新加坡节点，并可在「设置 → 网络 → 一键网络诊断」中逐步排查。

---

## 核心功能（`v1.3.2`）

- **5 栏单屏分页架构与极简三态外观**
  - 主界面分为 `训练` / `打卡` / `计划` / `统计` / `设置` 五大常驻预挂载标签页，支持方向性交错滑移与分段胶囊子分页；训练页采用顶部对齐铺满视口布局（今日指标条 + 计划主卡 + 错题/重点题型卡，以及自适应铺满视口的 L1–L6 阶梯网格），`计划` / `统计` / `设置` 将页头与分段器合为单行，并在 `≤720px` 矮屏自动收紧间距与导航高度。
  - 基于 `ResizeObserver` 的自适应分页（`useAutoPageSize`）、弹性双图与 `createPortal` 底部抽屉，确保 `360×640` / `390×780` / `412×915` 主路径均**一屏可见不下滑**；全局隐藏横纵滚动条以保持极简无噪界面；外观默认支持**跟随系统自动切换**（`prefers-color-scheme` + 切回前台重同步 + 启动前防闪烁脚本），也可手动锁定浅色或 OLED 纯黑（`#000000`）模式。
- **零延迟点击感、原生触感与增强音效**
  - 定制键盘、底部导航、分段切换器与分页器均在 `pointerdown` 瞬时触发并支持双拇指多点并发输入；全局按压控制器（`touchFeedback.ts`）绕过 Android WebView `:active` 延迟，实现 `0ms` 按下与清脆回弹；作答计时器采用 DOM Ref 直写（零 20Hz React 重渲染）。
  - Android 端内置原生 `NumaHaptics` 插件（`View.performHapticFeedback`）并禁用 WebView 原生滚动条与回弹；音效引擎升级为 `AudioContext({ latencyHint: 'interactive' })` 预渲染 `AudioBuffer` + 软限幅压缩总线与做题静默保活，提供更具辨识度的机械按键音（`tap`/`util`）、界面微触音（`ui`）、清脆 `C6 → E6` 答对和弦与手机扬声器友好的答错双顿音。
- **本地高精度自适应出题引擎（含智能心流自由练）**
  - 覆盖 **L1–L6** 六阶难度、**23 个**细分口算题型，内置 20 题摸底测试、手动选阶自由练与**智能心流自由练**（`adaptiveEngine.ts`）；采用 **Hamilton 最大余数分层配额**、**同型反扎堆交错**、**6 题滑动窗交换律去重**与历史弱项倾角加权。
  - 智能心流自由练默认开启**无尽心流模式**（同时支持 `15 / 20` 题定长局与随时「结束结算」），提供 **3 种题型范围**（全范围 `L1–L6` / 仅整数 `L1–L4` / 含小数 `L4–L6`）与 **3 档节奏**（温和护心 / 标准心流 / 积极冲高）；基于连续难度轴 `[0, 100]` 与题型内强度 `intensity ∈ [0, 1]` 执行波浪式爬坡（热身 → 爬坡 → 冲高探针 → 强制巩固喘息 → 吃力降压 / 自信收尾），结算页展示内联 SVG 心流难度轨迹卡并**无缝计入**每日打卡、统计走势、复刷队列与 AI 累计诊断（独立维护 `adaptiveProfile`，不覆盖摸底定级）。
  - 基于 `decimal.js` 精确生成与校验答案（除法全逆向整除），支持自动判定与手动确认双模式；退回后台自动暂停单题计时并实时保存草稿（含自适应运行状态）。
- **每日打卡与连续训练激励**
  - 达成每日目标题量自动打卡，支持线下口算手动补签与每日备注（持久化至双写存储与备份）；页头内联展示连续 / 最长 / 累计天数（当日未打卡前保留昨日记录），周一开头月历与选中日期明细（每页最多 2 条场次）合并为单卡一屏呈现。
  - **8 阶静态拟真金属打卡徽章（纯 SVG 矢量）**：按累计打卡天数自动升级（`1 / 7 / 14 / 30 / 60 / 100 / 200 / 365` 天，断签不降级），取消全部徽章动态效果，采用多层斜角金属倒角、立体币边、同心车削纹理与高浮雕压铸符号（`+ − × ÷ √ π ∑ ∞`，紫铜 → 幻彩曜石）；页头展示当前迷你徽章，点击打开底部徽章墙抽屉，解锁新等级时弹出静态解锁提示。
- **逐题输入路径追踪与多轮深度复盘**
  - 记录每题数字、小数点、退格（`⌫`）、清空（`C`）与提交（`✓`）毫秒轨迹，自动识别 6 类错因、首键思考耗时与自纠行为。
  - 统计页总览将**正确率走势**与**单题耗时走势**直接上下排布（取消切换按钮），一屏同步对比，并配备主题化钴蓝选中高亮（圆角聚光游标与渐变激活柱、同心高亮圆点及紧凑毛玻璃悬浮提示卡）；同时提供习惯画像（P50/P90 稳定性比、末段耐力变化、做题风格分类）、分题型双衰减 Empirical Bayes 掌握度与遗忘曲线复刷队列。
- **AI 深度诊断（累计分析 + 全部复盘）与技巧课堂**
  - 原生适配 **Google AI Studio (Gemini)** REST 接口，同时内置 DeepSeek、通义千问、智谱 GLM、Kimi、豆包、SiliconFlow 与自定义 OpenAI 兼容渠道共 **8 家预设**。
  - 诊断支持「**累计分析**（默认，自动累积待分析轮次并在底部导航显示角标）」与「**全部复盘**（$O(1)$ 早/中/近期分期压缩）」双模式，支持覆盖重算与 Token 预估/实耗展示。
  - **对齐最新 Gemini 与 DeepSeek 官方思考档位与输出上限**：支持 `gemini-helium` 五档（`MINIMAL–XHIGH`）、`gemini-4-carbon`/`argon`（`LOW/MEDIUM/HIGH`，32K 上限）、`gemini-4-neon`/`hydrogen`（`LOW–XHIGH`，64K 上限）、`gemini-3.8-flash`（`LOW–HIGH`）及 DeepSeek `deepseek-flash`/`deepseek-v4-pro` 的真实 `low / high / max` 档位（`max` 匹配 128K 输出上限，`auto` 保持默认省流关闭思考），绝不静默降级显式档位。
  - 内置全 23 题型离线速算锦囊，支持结合真实错题与输入轨迹生成 AI 个性化微课与多轮追问答疑，并提供三级推荐攻克题型（AI 推荐 > 诊断推荐 > 基线算法）。
- **本地双写持久化与备份**
  - `localStorage` + `IndexedDB` 双写保存训练记录、打卡、诊断、微课与 API Key（草稿仅存 `localStorage`，24 小时有效），支持导入导出 JSON 备份（默认剥离 API Key）、清空记录与恢复出厂设置。

---

## 本地开发与测试

```bash
# 安装依赖
npm install --legacy-peer-deps

# 启动本地开发服务器 (http://localhost:3000)
npm run dev

# TypeScript 类型检查
npm run lint

# 运行单元测试（41 个用例）
npx tsx --test src/engine/numa.test.ts

# 构建生产版本
npm run build
```

---

## 版本发布与自动构建

每次发版前需同步递增 `package.json`（及 [`SettingsView.tsx`](src/components/SettingsView.tsx) 兜底版本）的 SemVer 版本号（`MAJOR.MINOR.PATCH`）：

```bash
npm version patch --no-git-tag-version   # 修复 / 小幅优化
npm version minor --no-git-tag-version   # 新功能 / 界面迭代
```

推送至 `main` 分支后，[`.github/workflows/build-apk.yml`](.github/workflows/build-apk.yml) 会自动完成 Web 构建、Capacitor 8 工程同步、图标与 `AndroidManifest.xml` 补丁、`NumaHttpPlugin.java` 注入、固定证书 Release 签名与 `apksigner` 校验，并在尚不存在 `v<version>` Release 时自动发布 **`Numa-v<version>.apk`**。

---

## AI 开发快速预览文档

供 AI 编程助手与后续开发者快速建立全局上下文（无需重读全仓源码），详见：

- [`docs/PROJECT_GUIDE.md`](docs/PROJECT_GUIDE.md)：AI 快速预览摘要、核心不变量、目录与依赖图、数据结构字典、算法公式、AI 协议、CI/CD 流水线、修改定位速查表与已知边界。

---

## 开源协议

本项目基于 [MIT License](LICENSE) 开源。

