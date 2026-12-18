# Numa

极简个人口算速成训练应用（Web + Android APK），采用本地毫秒级高精度出题引擎与多模型 AI 薄弱点诊断规划。

---

## 下载与安装（Android APK）

前往 GitHub Releases 获取最新安装包：

- **最新版下载**：[Releases · Latest](https://github.com/CraLy1245/Numa/releases/latest)（下载 `Numa-v*.apk` 直接安装）

> - 从 **`v1.1.0`** 起改用固定签名证书打包正式版 Release APK，支持在 OPPO 等 Android 设备上**直接覆盖升级**并保留本地数据。
> - **若您在 Android 上使用 Karing VPN 访问 Google AI Studio**：`v1.2.0` 内置纯 TCP 原生网络插件（`NumaHttp`），自动规避 WebView QUIC 漏流，并自动探测 Karing（`3066`/`3067`）、Clash（`7890`）、v2rayNG（`10809`/`10808`）等本机代理端口；如遇到地区限制（如香港节点），请切换到美国、日本或新加坡节点，也可在「设置 → 一键网络诊断」逐步排查直连与代理端口。

---

## 核心特性

- **本地毫秒级出题与自适应算法引擎**
  - 覆盖 **L1–L6** 阶梯难度、**23 个**细分口算题型；采用 **Hamilton 最大余数分层配额**、**同型反扎堆交错**与 **6 题滑动窗交换律去重**，并结合历史弱项做**自适应倾角抽题**。
  - 基于 `decimal.js` 进行精确数值校验，支持自动判定切题与手动确认两种模式；切换应用或退回后台自动暂停单题计时并实时保存草稿。
- **逐题输入路径追踪与多轮深度复盘**
  - 毫秒级捕获每一次数字、小数点、退格（`⌫`）、清空（`C`）与提交（`✓`）轨迹，自动区分首键思考耗时、输入耗时、退格自纠与 6 类错因模式。
  - 统计页支持「多轮深度复盘与习惯画像」及逐题回放，对比早期与近期正确率/耗时趋势、P50/P90 稳定性比及末段耐力变化，结合指数衰减 + Empirical Bayes 掌控分与遗忘曲线复刷队列。
- **AI 深度诊断与专属技巧课堂（`AI 技巧课堂`）**
  - 原生适配 **Google AI Studio (Gemini)** REST 接口（Android 走纯 TCP + 自动代理通道，支持 DeepSeek `deepseek-flash` / `max` 思考等 8 家预设与动态思考档位）。
  - 内置全 23 题型离线速算锦囊，更可让 AI 结合你的真实错题与按键路径定制微课、分步拆解算式并开启多轮追问答疑。
- **极简双主题与双写持久化**
  - 支持浅色模式与 OLED 纯黑（`#000000`）深色模式，`localStorage` + `IndexedDB` 本地双写保存记录、课程与 API Key，支持备份导入导出、清空记录与恢复出厂设置。

---

## 本地开发与测试

```bash
# 安装依赖
npm install --legacy-peer-deps

# 启动本地开发服务器 (http://localhost:3000)
npm run dev

# TypeScript 类型检查
npm run lint

# 运行本地题库与 AI 协议单元测试
npx tsx --test src/engine/numa.test.ts

# 构建生产版本
npm run build
```

---

## 版本规范与自动 APK Release

> **重要规范：每次更新代码或修复问题准备发布时，必须同步递增 `package.json` 中的 `version` 版本号！**

版本号遵循标准 SemVer（`MAJOR.MINOR.PATCH`）：

```bash
# 修复问题 / 小幅优化 (例如 1.1.0 -> 1.1.1)
npm version patch --no-git-tag-version

# 新增功能 / 界面迭代 (例如 1.1.0 -> 1.2.0)
npm version minor --no-git-tag-version
```

### 自动化构建与发布流程

仓库通过 [`.github/workflows/build-apk.yml`](.github/workflows/build-apk.yml) 实现版本化 APK 自动发布：

1. **解析版本号**：工作流读取 `package.json` 中的 `version`，校验 SemVer 格式并自动换算单调递增的 Android `versionCode`（`MAJOR * 10000 + MINOR * 100 + PATCH`）。
2. **固定证书签名与原生补丁**：构建 Web 产物后同步 Capacitor Android 工程，注入 Numa 自适应图标、启用 `allowBackup` / `singleTask` / 返回键退至后台，并使用仓库 Secrets 中的固定签名证书构建 `app-release.apk`。
3. **自动创建 Release**：当推送至 `main` 分支（或推送 `v*` 标签 / 手动触发）且 GitHub 上尚不存在 `v<version>` Release 时，自动创建 **`Numa v<version>`** Release 并直接附带 `Numa-v<version>.apk` 与自动生成的更新说明；若当前版本 Release 已存在则自动跳过，避免重复覆盖。

---

## 更新日志

### `v1.2.3`

- **双模式压缩 AI 分析（默认单次低耗）**：将 AI 诊断拆分为「单次分析（默认）」与「全部复盘」双模式；「单次分析」仅上传最近 1 组练习与极简基线差值；「全部复盘」通过 [`buildCompressedDiagnosisPayload`](src/engine/analytics.ts) 将全量历史按早/中/近期分期为 $O(1)$ 有界负载（50 组千题负载压缩在 `1,000` Token 内），并同步精简精讲与选题提示词，支持实时展示输入 Token 预估与实际消耗。
- **DeepSeek 默认省流关闭思考与输出上限锁定**：更新 [`resolveTaskThinkingMode`](src/engine/aiService.ts) 与 [`resolveMaxOutputTokens`](src/engine/aiService.ts)，DeepSeek（含自定义与硅基流动渠道下的 `deepseek-flash` / `deepseek-v4`）在默认 `auto` 档位全任务显式发送 `thinking: { type: 'disabled' }`（并在兼容网关返回 400 时回退 `reasoning_effort: 'none'`），同时为所有请求显式传入有界 `max_tokens` / `maxOutputTokens`，杜绝服务端 64K 默认额度跑满。
- **底部导航与分页切换丝滑升级**：移除主导航与 [`PagedViewport`](src/components/PagedViewport.tsx) 懒挂载，4 大主页面与子分页全量预挂载配合三态方向性水平交错滑移与微缩放（`--ease-dock`），升级 [`BottomNav`](src/components/BottomNav.tsx) 弹簧胶囊指示器与图标微抬反馈，并在设置页加入后台可见性拦截防止首屏触发模型抓取请求。

### `v1.2.2`

- **AI 精讲解析加固与 DeepSeek 配额控制**：重写 [`stripThinkingTags`](src/engine/aiService.ts) 与 `repairJsonText`，修复 `<think>` 未闭合、未转义换行/制表符、尾随逗号与 LaTeX 符号（`\times` / `\div`）引起的解析失败，并兼容常见包装节点与驼峰别名；移除 `max_tokens: 2048` 截断上限并按任务分级限制 DeepSeek 思考额度（`test`/`quick`/`chat` 默认关闭，`lesson` 最高 `low`）。
- **AI 智能推荐攻克题型与主题适配选择器**：「选择攻克题型」改为 AI/算法三级优先级推荐（实时 AI 推荐 > 诊断推荐 > 基线算法）并支持「AI 推荐」一键刷新；移除系统原生 `<select>`，自研兼容浅色与纯黑深色模式的六阶（L1–L6）折叠选型器，并在设置页使用紧凑分段控件切换代理协议。
- **AI 诊断算法升级**：引入分题型基准预期耗时 [`TAG_EXPECTED_MS`](src/engine/analytics.ts)、异常耗时 Winsorize 截断、双衰减 Empirical Bayes 掌握度评估、前置技能瓶颈追踪、ZPD 进阶前沿识别与跨难度归一化速度趋势。
- **UI 精简与切页流畅度提升**：修复「统计分析」4 分页下 `复盘` 徽标被截断成 `复...` 的问题；全面消除横向滚动条与各处呼吸光效 / 炫光阴影；采用惰性 keep-alive 双层叠加切页替代重挂载硬切换，保持 Recharts 图表与滚动位置不闪断。

### `v1.2.1`

- **单屏分页架构重构**：锁定外层 `h-dvh` 视口并消除主界面长距离上下滑动，将「训练」「计划」「统计」「设置」与「训练结算」重构为顶部分段胶囊分页视图，支持点击切换、键盘方向键及横向滑动手势切页；长列表（题型掌握度、待消灭队列、错题、历史诊断档案与答题回放）全面采用紧凑翻页器浏览。
- **动态物理与光学质感升级**：新增随标签与阶段达标状态流转的顶部环境光晕、玻璃质感卡片高光棱线（specular rim）、指针/触控径向扫光与主按钮微扫光，兼容浅色与 OLED 纯黑深色模式并支持 `prefers-reduced-motion`。
- **导航与答题反馈强化**：底部导航升级为磨砂胶囊底座与滑动钴蓝微光束并展示后台诊断状态点与待消灭角标；做题页新增随对错脉动的算式光晕、发光光标、数字弹入动效及类玻璃键帽反馈。

### `v1.2.0`

- **逐题输入路径与计算习惯分析**：记录做题期间每一次数字、小数点、退格、清空与提交动作（含毫秒时间戳、首键思考耗时、键入期耗时与自纠标记），自动识别 6 类常见错因并在结算页、复盘列表与 AI 诊断中还原完整按键轨迹。
- **多轮深度复盘系统**：统计页新增「多轮深度复盘与习惯画像」卡片及「复盘」标签页，呈现跨轮次正确率/速度对比、P50/P90 稳定性比、末段耐力变化、做题风格分类（先冲后改型/谨慎复核型/稳健直觉型）与错因分布。
- **Android 原生纯 TCP 通道与 Karing VPN 深度适配**：新增 Capacitor `NumaHttp` 原生插件，绕过 WebView UDP/QUIC 漏流并自动探测 Karing（`3066`/`3067`）、Clash（`7890`）、v2rayNG（`10809`/`10808`）与 NekoBox（`2080`）本地端口，支持手动代理预设与「一键网络诊断」。
- **AI 技巧课堂（`AI 技巧课堂`）**：内置覆盖全部 23 项 L1–L6 题型的离线速算锦囊，支持结合真实做题与输入轨迹生成 AI 个性化微课与多轮追问答疑，错题旁可一键直达对应专项教学与 10 题特训。
- **核心算法升级**：出题器采用 Hamilton 最大余数分层配额、反扎堆交错与 6 题滑动窗交换律去重，并支持基于历史弱项倾角加权；分析引擎引入指数衰减 + Empirical Bayes 掌控度评分，以及中位耗时基线 + 遗忘曲线优先级复刷队列。

### `v1.1.0`

- **固定签名与专属图标**：新增极简黑白渐变几何 `N` + 钴蓝圆点应用图标（Web/PWA 与 Android 自适应图标），改用持久化 Release 签名证书编译 `Numa-v1.1.0.apk`，支持 OPPO/Android 后续版本直接覆盖安装。
- **Karing VPN 与 Gemini 兼容性修复**：关闭全局 `CapacitorHttp` 拦截以恢复 Chromium WebView 原生网络栈与 TUN 分流兼容（保留 CORS 失效原生回退），新增 `User location is not supported`（如香港节点）与代理规则中文排障提示，`pageSize` 优化为 `100`。
- **DeepSeek `max` 与动态思考调节**：DeepSeek 预设升级至 `deepseek-flash` 并适配 `关闭 / 低 / 高 / 极致 (max)` 思考档位；按所选厂商与模型动态渲染思考选项，补全 Gemini 2.5 `24576`（`Max`）与 Gemini 4 `XHIGH` 等档位。
- **防重复诊断与真机后台保活**：无新练习时不重复新建 AI 诊断档案，提供「用当前模型覆盖重算」与 `测连通` 服务端实际模型（`modelVersion`/`model`）及耗时证明；AI 诊断任务、做题进度草稿与退后台暂停计时全程持久化。
- **双引擎数据保护与恢复出厂**：启用 `localStorage` + `IndexedDB` 本地双写与 `allowBackup="true"`；设置页保留「清空训练与诊断记录」并新增「恢复出厂设置（重置全部数据与配置）」。

### `v1.0.0`

- **版本与自动化发布**：确立 `SemVer` 版本管理规范，设置页底部展示当前版本号，新增 GitHub Actions 自动注入 `versionCode`/`versionName` 并发布 `Numa-v1.0.0.apk` Release。
- **Google AI Studio 原生支持与思考调节**：切换至原生 `/v1beta/models/...:generateContent` 协议，修复思考模型测试超限问题，新增思考深度调节与自动抓取可用模型列表。
- **界面聚合与动效打磨**：重构「训练」「计划」「统计」「设置」四大标签页结构，减少冗余卡片并引入柔和呼吸光标、阻尼晃动及平滑折叠展开动效。
