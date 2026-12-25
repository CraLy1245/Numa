# Numa AI 开发快速预览与架构指南

> **用途**：供 AI 编程助手与后续开发者快速建立全局上下文，避免每次改动都重新通读 2 万行源码。  
> **当前版本**：`v1.3.1`（[`README.md`](../README.md) 仅保留面向用户的最新状态）。

## 0. AI 快速预览（30 秒上下文）

- **定位**：离线优先的极简个人口算速成训练应用（Web / PWA + Capacitor 8 Android APK），核心是纯本地 `decimal.js` 出题与统计分析，AI 为可选诊断/微课/追问增强。
- **验证命令**：
  - 类型检查：`npm run lint`（`tsc --noEmit`）
  - 单元测试：`npx tsx --test src/engine/numa.test.ts`（41 个 `node:test` 用例）
  - 生产构建：`npm run build`（自动从 `package.json` 注入 `__APP_VERSION__`）
- **绝对不要破坏的核心不变量（Hard Invariants）**：
  1. **精确算术**：L5/L6 出题、权重归一化、答案校验与错因分类必须走 `decimal.js`；除法必须逆向生成保证有限整除；表达式乘除符号必须是 Unicode `×` 与 `÷`。
  2. **AI 思考档位保真**：`resolveTaskThinkingMode` **禁止**静默降级用户显式选择的档位（`minimal`/`low`/`medium`/`high`/`max`）；**唯一例外**是 DeepSeek 处于默认 `'auto'` 时返回 `'off'` 以防跑满 64K 默认额度。
  3. **Capacitor 工程不在仓库内**：没有本地 `android/` 目录，`NumaHttpPlugin.java`、`NumaHapticsPlugin.java` 与 `MainActivity.java` 均在 `.github/workflows/build-apk.yml` 中动态生成，且 `CapacitorHttp.enabled` 必须保持 `false` 以兼容 Karing TUN。
  4. **无 URL 路由（Portal 底部抽屉）**：所有视图通过 `App.tsx` 的 `TAB_ORDER`（5 个常驻 keep-alive 标签页）和 `activeDrill` 全屏接管驱动；增删主 Tab 必须同步改 `src/App.tsx` 与 `src/components/BottomNav.tsx`（`grid-cols-*` 与胶囊宽度）。因 `.numa-tab-panel` 使用 `transform` 创建了包含块，覆盖底部导航的底部抽屉与顶部提示（`TrainView` 心流自由练设置抽屉、`PlanView` 诊断参数抽屉、`CoachPanel` 全部 23 题型抽屉、`BadgeEmblem` 徽章墙抽屉与 `CheckinView` 解锁提示）必须通过 `createPortal(..., document.body)` 渲染。
  5. **双写持久化与密钥安全**：`saveNumaState` 同步写 `localStorage` 并异步镜像 IndexedDB；`ActiveDrillDraft` 仅存 `localStorage`（24h 过期，自适应模式同步保存 `adaptiveState`）；导出备份默认清空 `apiKey` 且始终剥离 `lastVerified`。
  6. **发版规范（每次推送必递增版本号）**：**每次上传/推送 `main` 时**，必须同步递增 `package.json` 的 `version`、`src/components/SettingsView.tsx` 的兜底版本字符串，以及 `README.md` / `docs/PROJECT_GUIDE.md` 中的当前版本标注；推送 `main` 后仅当 `v<version>` Release 不存在时才会自动构建发布 APK。
  7. **双文档同步**：任何涉及功能、界面布局、数据模型或架构不变量的修改，提交时必须同步更新 `README.md` 与 `docs/PROJECT_GUIDE.md`。
- **改东西直接看**：[§11 常见修改定位速查表](#11-常见修改定位速查表cookbook) 与 [§12 已知边界情况](#12-已知边界情况轻微漂移与待补测项)。

---

## 1. 项目概览与技术栈

**Numa** 是一款极简个人口算速成训练应用，同时以 Web/PWA 与 Android APK（Capacitor 8）形态发布。核心特点是**完全本地化的毫秒级高精度出题与统计引擎**，结合**可选的多模型 AI 薄弱点诊断、个性化速算微课与多轮追问**。

| 维度 | 选型 / 关键信息 |
| --- | --- |
| **前端框架** | React `19.0.1` + TypeScript `7.0.2` + Vite `8.3.0` |
| **样式与图标** | Tailwind CSS `4.3.3`（`@tailwindcss/vite`）+ `lucide-react` |
| **图表** | Recharts `3.11.3`（正确率面积图、耗时柱状图） |
| **高精度算术** | `decimal.js` `10.6.0`（全 L5/L6 生成、权重归一化、答案校验与错因分类） |
| **测试框架** | Node 内置 `node:test` + `node:assert/strict`（通过 `npx tsx --test src/engine/numa.test.ts` 运行，共 41 个用例） |
| **Android 打包** | Capacitor 8（**仓库不提交 `android/` 目录**，由 GitHub Actions 动态生成并注入图标、Manifest 补丁（含 `VIBRATE`）、原生插件 `NumaHttpPlugin.java` / `NumaHapticsPlugin.java` 及 Release 签名） |
| **字体** | `Plus Jakarta Sans` + 中文字体回退；数字与公式使用 `JetBrains Mono` |
| **主题** | 三态外观 `ThemePreference`（`system` 跟随系统自动切换 / `light` 浅色 / `dark` OLED 纯黑 `#000000`），通过 `index.html` `color-scheme` meta 与防闪烁脚本 + `prefers-color-scheme` / `visibilitychange` / `focus` 监听 + Capacitor 8 `SystemBars.setStyle` 驱动 `<html class="dark">` |
| **版本号注入** | `vite.config.ts` 读取 `package.json` 注入全局常量 `__APP_VERSION__` |

### 目录与文件清单

```text
Numa/
├── README.md                          # 面向用户的最新状态说明（v1.3.1，不含历史更新日志）
├── docs/PROJECT_GUIDE.md              # 本文档：AI 开发快速预览与完整架构手册
├── package.json                       # 版本号(1.3.1)、脚本与依赖
├── vite.config.ts                     # __APP_VERSION__ 注入、Tailwind、react/lucide 预打包、DISABLE_HMR
├── index.html                         # PWA meta、color-scheme、theme-color、防闪烁主题脚本、Google Fonts
├── public/                            # favicon.svg、icon-192/512、apple-touch-icon、manifest.webmanifest
├── assets/android/                    # Android 自适应图标 XML 与各 DPI PNG 资源
├── .github/workflows/build-apk.yml    # Capacitor 8 构建、NumaHttpPlugin/NumaHapticsPlugin 注入、隐藏 WebView 滚动条、签名与 Release
└── src/
    ├── main.tsx                       # (5行) React 挂载入口
    ├── vite-env.d.ts                  # (2行) __APP_VERSION__ 类型声明
    ├── index.css                      # 设计 Token、矮屏密度变量(<=720px)、双主题、全局隐藏滚动条、0ms 按压反馈与收紧转场类
    ├── App.tsx                        # 根状态、冷启动 IDB 恢复、系统主题监听与 SystemBars 同步、全局触控反馈安装、5 Tab keep-alive 与全部业务回调
    ├── types/
    │   └── numa.ts                    # 全局纯类型定义与数据结构字典（含 ThemePreference / ResolvedTheme 与自适应自由练类型）
    ├── engine/
    │   ├── tagCatalog.ts              # (249行) L1–L6 与 23 个细分题型静态目录
    │   ├── mathEngine.ts              # decimal.js 出题（含可选 intensity 强度分层）、Hamilton 分层、反扎堆、去重与校验
    │   ├── adaptiveEngine.ts          # 智能心流自由练纯函数状态机：连续难度标定、波浪爬坡、喘息/降压护航与稳态能力追踪
    │   ├── techniques.ts              # (272行) 全 23 题型离线速算锦囊（纯静态数据）
    │   ├── analytics.ts               # (2698行) 错因分类、EB 掌控度、多轮复盘、双模式压缩、增量判定与打卡引擎
    │   ├── aiService.ts               # (4171行) 8 家预设、思考深度映射、JSON 修复、NumaHttp 桥接与 AI 请求入口
    │   ├── storage.ts                 # localStorage + IndexedDB 双写、主题/自适应偏好与档案清洗、备份与 Demo 数据
    │   ├── sound.ts                   # 零延迟预渲染 AudioBuffer 音效合成、软限幅压缩总线、音频预热与做题静默保活
    │   ├── haptics.ts                 # NumaHaptics（原生线性马达）/ Capacitor Haptics / navigator.vibrate 触感回退
    │   ├── touchFeedback.ts           # 全局 pointerdown 即时 [data-pressed] 控制器、多指并发、滑移取消与微触音
    │   └── numa.test.ts               # 41 个核心单元与虚拟用户仿真测试
    └── components/
        ├── BottomNav.tsx              # 5 栏磨砂底部导航（响应 --numa-nav-h、pointerdown 即时切换）、弹簧指示器与角标
        ├── SegmentedPager.tsx          # 通用分段胶囊切换器（pointerdown 即时切换、支持方向键）
        ├── PagedViewport.tsx          # (122行) keep-alive 子分页弹性列容器（flex-col，保留滚动位置）
        ├── ListPager.tsx              # useAutoPageSize / usePagination Hook 与 pointerdown 紧凑翻页器
        ├── TrainView.tsx              # 训练页（三态主题快切、今日专注 / 自由练：心流主卡 + Portal 参数抽屉 + L1–L6 手动选阶网格）
        ├── BadgeEmblem.tsx            # 8 阶静态拟真金属 SVG 打卡徽章（无动态效果、多层倒角/立体币边/车削纹理）与 Portal 徽章墙抽屉
        ├── CheckinView.tsx            # 打卡页（页头静态迷你徽章与内联连续天数、静态解锁提示、今日卡、月历内嵌当日详情与 2 条分页）
        ├── DrillSession.tsx           # 全屏做题接管页（动态题列/无尽结算、难度细条与相态提示、DOM Ref 计时器、三页结算含 SVG 难度轨迹卡）
        ├── NumericKeypad.tsx          # Memoized 4 列定制数字键盘（pointerdown 多指并发输入、含跳过/确认双态）
        ├── PlanView.tsx               # (1131行) 计划页（单行页头、紧凑操作条 + Portal 参数抽屉、单条口诀轮播）
        ├── CoachPanel.tsx             # (914行) AI 技巧课堂（单行推荐芯片 + Portal 23 题型抽屉、可折叠避坑、内滚正文）
        ├── StatsView.tsx              # 统计页（单行页头、1×4 KPI、上下双图并排展示正确率/耗时走势且无切换按钮、校准行高自适应分页）
        └── SettingsView.tsx           # 设置页（单行页头、三态外观自动/浅色/纯黑、音效开关即时试听、AI 页同行左右排布与高级设置折叠区）
```

---

## 2. 模块依赖与运行架构

### 依赖拓扑

```mermaid
flowchart TD
    Types["src/types/numa.ts"]
    Catalog["src/engine/tagCatalog.ts"]
    Tech["src/engine/techniques.ts"]
    Sound["src/engine/sound.ts"]
    Haptics["src/engine/haptics.ts"]
    Math["src/engine/mathEngine.ts<br/>(+ decimal.js)"]
    Analytics["src/engine/analytics.ts<br/>(+ decimal.js)"]
    Adaptive["src/engine/adaptiveEngine.ts"]
    AI["src/engine/aiService.ts"]
    Storage["src/engine/storage.ts"]
    App["src/App.tsx"]
    Views["src/components/*"]

    Types --> Catalog
    Types --> Tech
    Types --> Math
    Types --> Analytics
    Types --> Adaptive
    Types --> AI
    Types --> Storage
    Catalog --> Math
    Catalog --> Analytics
    Catalog --> Adaptive
    Catalog --> AI
    Catalog --> Storage
    Math --> Analytics
    Math --> Adaptive
    Math --> Storage
    Tech --> AI
    Analytics --> Adaptive
    Analytics --> AI
    Analytics --> Storage
    AI --> Storage
    Storage --> App
    Analytics --> App
    Adaptive --> App
    AI --> App
    Math --> App
    Adaptive --> Views
    App --> Views
    Sound --> Views
    Haptics --> Views
    Tech --> Views
    Analytics --> Views
    AI --> Views
```

### 页面路由与全屏接管模型

项目**不使用 URL 路由**，全部主视图由 `App.tsx` 的状态驱动（`TrainView` 心流自由练设置抽屉、`PlanView` 诊断参数抽屉、`CoachPanel` 全部题型抽屉、`BadgeEmblem` 徽章墙与 `CheckinView` 解锁提示使用 `createPortal(..., document.body)` 覆盖底部导航）：

```mermaid
flowchart LR
    Boot["冷启动: loadNumaState()"] --> IDB{"localStorage为空<br/>且 IDB 有备份?"}
    IDB -- 是 --> Restore["恢复 IDB 状态<br/>然后置 storageReady=true"]
    IDB -- 否 --> Ready["storageReady=true"]
    Ready --> Shell{"activeDrill !== null ?"}
    Shell -- 是 --> Drill["全屏接管: DrillSession<br/>(隐藏 main 与 BottomNav)"]
    Shell -- 否 --> Main["5 Tab keep-alive 视口<br/>train | checkin | plan | stats | settings"]
    Main --> Banner["非 plan 页时顶部展示<br/>后台 AI 诊断状态条"]
```

---

## 3. 核心领域模型（`src/types/numa.ts`）

### 难度与题型（`LevelId` / `TagId`，共 6 阶 23 题型）

- **L1**（20 以内加减，`'integer'`）：`add_20_no_carry`、`add_20_carry`、`sub_20_no_borrow`、`sub_20_borrow`
- **L2**（100 以内加减，`'integer'`）：`add_100_no_carry`、`add_100_carry`、`sub_100_no_borrow`、`sub_100_borrow`
- **L3**（表内乘除与整十，`'integer'`）：`mul_table`、`div_table`、`mul_tens`、`div_tens`
- **L4**（多位数进阶，`'integer'`）：`mul_2x1`、`add_sub_3digit`、`mul_2x2`、`div_multi`
- **L5**（小数精确运算，`'decimal'`）：`dec_add_sub_1dp`、`dec_mul_int`、`dec_mul_dec_1dp`、`dec_div_exact`
- **L6**（整数小数混合与两步，`'mixed'`）：`mixed_int_dec_add_sub`、`mixed_int_dec_mul_div`、`mixed_two_step`

### 关键联合类型

- `InputEventKind`: `'digit' | 'decimal' | 'backspace' | 'clear' | 'submit'`
- `ErrorPatternId`: `'carry_borrow_10' | 'ones_digit_slip' | 'decimal_shift' | 'digit_transposition' | 'incomplete_input' | 'other_calc_error'`
- `SessionMode`: `'placement' | 'plan' | 'level' | 'mistakes' | 'review' | 'adaptive'`
- 自适应自由练类型：`AdaptiveScope`（`'all' | 'integer' | 'decimal_plus'`）、`AdaptivePace`（`'gentle' | 'balanced' | 'ambitious'`）、`AdaptiveSessionLength`（`'endless' | 15 | 20`）、`AdaptivePhase`（`'warmup' | 'climb' | 'challenge' | 'breather' | 'recovery' | 'finish'`）、`AdaptiveAttemptFeeling`（`'breezy' | 'flow' | 'strained' | 'struggling'`）
- `ReviewReason`: `'wrong' | 'slow' | 'both'`
- `ThinkingMode`: `'auto' | 'off' | 'minimal' | 'low' | 'medium' | 'high' | 'max'`
- `DiagnosisScope`: `'single'`（**累计分析**）| `'summary'`（**全部复盘**）
- `ProviderPresetId`: `'gemini' | 'deepseek' | 'qwen' | 'zhipu' | 'kimi' | 'doubao' | 'siliconflow' | 'custom'`
- `NetworkProxyMode`: `'auto' | 'direct' | 'custom'`
- UI 分页：
  - `TabId`: `'train' | 'checkin' | 'plan' | 'stats' | 'settings'`
  - `PlanSubTab`: `'stage' | 'diagnosis' | 'coach'`
  - `SettingsSubTab`: `'general' | 'ai' | 'network' | 'data'`

### 核心持久化结构（`NumaState`）

```ts
interface NumaState {
  settings: AppSettings;                // 主题、autoJudge、soundFeedback、defaultQuestionCount、networkProxy、adaptivePreferences
  aiConfig: AIConfig;                   // activeProvider + 8 个 ProviderConfig
  sessions: SessionRecord[];            // 全量历史练习与逐题 AttemptRecord（含 inputPath 与可选自适应元数据/adaptiveSummary）
  currentPlan: AIStagePlan;             // stage_name、daily_questions、target_accuracy、target_avg_ms、weights
  diagnoses: AIDiagnosisResult[];       // 新->旧排列；含 scope、sourceSessionId、sourceSessionIds、token/模型证明
  lessons?: AITechniqueLesson[];        // 最多保留 15 篇微课，内含 chat 多轮追问记录
  coachRecommendations?: CoachRecommendationState; // AI 推荐攻克题型（最多 5 条）
  placementCompleted: boolean;
  estimatedLevel: LevelId;
  resolvedReviewMap: Record<string, number>;       // expression -> 消灭时间戳（ms）
  checkins?: Record<string, DailyCheckinRecord>;   // local YYYY-MM-DD -> { dateKey, checkedInAt, note? }
  adaptiveProfile?: AdaptiveProfile;               // 独立稳态能力分 skillRating、uncertainty、peakRating、总题数/局数
}
```

---

## 4. 核心引擎详解

### 4.1 题型目录与离线锦囊（`tagCatalog.ts` / `techniques.ts`）

- `tagCatalog.ts` 导出 `LEVEL_CATALOG`（6 项）、`TAG_CATALOG`（23 项，含 `label`、`shortLabel`、`example`、`category`）、`ALL_TAG_IDS`、`getLevelInfo(level)`。
- `techniques.ts` 是纯静态数据叶子模块，导出 `TECHNIQUE_LIBRARY: Record<TagId, StaticTechniqueGuide>`（含 `name`、`mnemonic`、`formula`、`steps[]`、`pitfall`）和 `getTechniqueGuide(tag)`。

### 4.2 高精度出题引擎（`src/engine/mathEngine.ts`）

- **运算符号规范**：生成题目统一使用 Unicode `×` 与 `÷`（ASCII `+` 与 `-`），`canonicalExpressionKey` 严格匹配该符号。
- **精确数值与逆向整除**：
  - L5/L6 全流程使用 `Decimal`；`formatDecimalExact` 用 `toFixed()` 去尾零去尾点，避免科学计数法。
  - 所有除法题型（`div_table`、`div_tens`、`div_multi`、`dec_div_exact`、`mixed_int_dec_mul_div`）均通过“先生成商与除数再相乘”保证**有限精确整除**。
- **权重归一化 `normalizeWeights`**：过滤非法 Tag 与非正权重；为空时回退 L1/L2 进退位 4 题型均分 `0.25`；重复 Tag 用 `Decimal` 累加；前 `n-1` 项保留 4 位小数，末项取残差 `Math.max(0.001, 1 - runningSum)`。
- **分层抽题管线 `generateWeightedSession(weights, count, rng)`**：
  1. **Hamilton 最大余数分层配额（`allocateStratifiedCounts`）**：计算 `exact = w.weight * count`，先取 `floor`，余数名额按小数部分降序分配（相同小数部分随机打散）。
  2. **同型反扎堆交错（`buildAntiClumpTagSequence`）**：尽量排除 `prevTag`；**鸽笼强插**：若某题型 `remaining > floor(slotsLeft / 2)` 则强制选取防止尾部扎堆，否则按剩余量加权随机。
  3. **6 题滑动窗交换律去重（`canonicalExpressionKey`）**：仅对二元交换律 `+`、`×` 归一数字顺序；最多重试 12 次避免与上一题相同或命中最近 6 题 canonical key。
- **阶梯自由练自适应倾角 `generateLevelSession(level, count, rng, weaknessWeights?)`**：
  - 传入弱项分时，相对权重映射为 `0.6 + (weak / maxWeak) * 1.4`（锁定区间 `[0.6, 2.0]`，最大倾斜约 `3.33x`，防止弱项饿死强项）。
- **摸底测试 `generatePlacementTest`**：固定 **20 题**（L1×4、L2×4、L3×4、L4×3、L5×3、L6×2），**刻意不包含** `div_multi`、`dec_mul_dec_1dp`、`mixed_int_dec_mul_div` 3 项。
- **题型内强度支持 `generateQuestionByTag(tag, rng, intensity?)`**：
  - 不传 `intensity` 时 100% 沿用默认随机逻辑；传入 `[0, 1]` 强度值时分派至 `generateQuestionByTagWithIntensity`，在 23 个题型内分层调控数字范围、进退位复杂度、因子友好度与两步括号结构（全 L5/L6 继续走 `Decimal` 与逆向整除，不破坏单向依赖拓扑）。
- **答案校验 `isAnswerExactMatch(userInput, correctAnswer, mode)`**：
  - 正则门槛 `/^-?\d*(\.\d+)?$/`，拒绝空串、`.`、`-` 及尾随小数点（`'auto'` 下亦明确拦 `endsWith('.')`）；再通过 `new Decimal(trimmed).equals(new Decimal(correctAnswer))` 精确比对。

### 4.3 智能心流自适应引擎（`src/engine/adaptiveEngine.ts`）

- **连续难度标定 `TAG_DIFFICULTY_PROFILES`**：按真实认知负荷在 `[0, 100]` 连续轴上为全部 23 个 `TagId` 定义 `[minD, baseD, maxD]`（交叉覆盖 L2/L3 与 L4/L5 断层），支持 `all`（L1–L6）/ `integer`（L1–L4）/ `decimal_plus`（L4–L6）三种范围。
- **3 档节奏 `ADAPTIVE_PACE_CONFIG`**：`gentle`（温和护心）、`balanced`（标准心流）、`ambitious`（积极冲高），控制爬坡步长、冲高阈值、最大连探题数、强制喘息时长与稳态更新速率。
- **实时体感评估 `evaluateAdaptiveAttempt`**：结合 Winsorize 耗时比与 `selfCorrected` / 退格 / 清空 / `errorPattern` 判定 `breezy` / `flow` / `strained` / `struggling`（极快尾数/写反手滑错仅轻度缓冲 `-0.55`）。
- **6 相态波浪调控 `createAdaptiveSession` / `stepAdaptiveSession`**：`warmup` → `climb` → `challenge`（限 1–2 题探针，前置弱项降权）→ `breather`（无论对错强制回落巩固）→ `recovery`（连错或连续 3 题 `strained` 触发温柔降压）→ `finish`（定长 15/20 题局末自信收尾）；默认支持 `targetCount = null` 无尽模式。
- **冷启动与档案结算**：`resolveAdaptiveProfile` 从历史题型掌控度或 `estimatedLevel` 自动定锚（独立维护，不覆盖首页摸底定级）；`sessionPeakDifficulty` 仅记录**已作答题目**的最高难度；`finalizeAdaptiveProfile` 依据 `conqueredPeak` 更新跨局 `peakRating`（防失败探针虚高）。

### 4.4 反馈层（`sound.ts` / `haptics.ts` / `touchFeedback.ts`）

- `sound.ts`：`playFeedbackTone('tap' | 'util' | 'ui' | 'correct' | 'wrong', enabled)`，使用 `AudioContext({ latencyHint: 'interactive' })`、共享 `DynamicsCompressorNode` 软限幅总线与确定性 `synthesizeFeedbackSamples` 预渲染 `AudioBuffer`（`tap`: 3.2kHz 机械击键 + 960→260Hz 键体并带 ±2.5% 微音高浮动；`util`: 柔和低频退格/清空音；`ui`: 轻盈导航/按钮微触音；`correct`: `C6(1046.50Hz) → E6(1318.51Hz)` 谐波和弦；`wrong`: 扬声器友好双顿音）；提供 `warmUpAudio()` 首触预热与 `setAudioKeepAlive(active)` 做题期间静默保活（切后台自动停用）。
- `haptics.ts`：`triggerHaptic('selection' | 'light' | 'medium' | 'success' | 'error')`，优先调用原生 `window.Capacitor?.Plugins?.NumaHaptics.trigger`（`View.performHapticFeedback`），次选 `Capacitor.Plugins.Haptics`，最后回退 `navigator.vibrate`。
- `touchFeedback.ts`：全局 `pointerdown` 即时 `[data-pressed="true"]` 控制器（绕过 Android WebView `:active` 延迟、按 `pointerId` 支持多指并发、滑移 `>10px` 自动取消、短按保留 `55ms` 视觉闪烁），并对未标记 `data-numa-feedback="custom"|"none"` 的按钮统一触发 `'ui'` 微音与 `'selection'` 触感。

---

## 5. 分析、压缩与打卡引擎（`src/engine/analytics.ts`）

### 5.1 基准耗时与前置技能 DAG

- `LEVEL_EXPECTED_MS`：`L1:1800 / L2:2600 / L3:2200 / L4:4200 / L5:3800 / L6:5400`
- `TAG_EXPECTED_MS`：覆盖全部 23 题型的细粒度预期耗时（范围 `1400ms` ~ `6200ms`，见 `analytics.ts:30-54`）。
- `TAG_PREREQUISITES`：13 条有向依赖边（如 `mul_2x2 -> [mul_2x1, add_sub_3digit]`、`mixed_two_step -> [mixed_int_dec_add_sub, mixed_int_dec_mul_div]`），用于诊断前置技能瓶颈。

### 5.2 错因自动判定（`classifyErrorPattern`）

基于 `decimal.js` 按以下**严格优先级**返回 6 类错因之一：
1. 空/非法格式 → `incomplete_input`
2. 数值比值 `dc/du ∈ {10, 0.1, 100, 0.01}` → `decimal_shift`（`dec`）
3. `|du - dc| ∈ {10, 20, 100}` 或小数题 `diff == 1` → `carry_borrow_10`（`cb10`）
4. 整数乘法 `a × b` 差值恰好等于 `a` 或 `b`（少乘/多乘一次）→ `ones_digit_slip`（`ones`）
5. 去小数点后数字长度 ≥ 2 且重排相等 → `digit_transposition`（`swap`）
6. 小数 `diff ≤ 0.3` 或整数 `diff ≤ 2` → `ones_digit_slip`（`ones`）
7. 正确答案为输入前缀 → `incomplete_input`（`inc`）
8. 兜底 → `other_calc_error`（`calc`）

### 5.3 双衰减掌控度与弱项排序（`computeTagStats`）

- **Winsorize 耗时截断**：`clamp(durationMs, 120, max(15000, round(expectedMs * 4.5)))`，避免单题发呆污染均值与分位。
- **双衰减 Empirical Bayes 正确率**：
  - 单题权重：$w_i = 0.92^{\text{total}-1-i} \times 0.5^{\text{ageDays}/7}$（近期索引衰减 + 7 天半衰期）
  - $\text{bayesianAcc} = \frac{\sum w_i y_i + 1.8 \times 0.85}{\sum w_i + 1.8}$
- **关键衍生指标**：
  - `speedRatio = p50Ms / expectedMs`，`stabilityRatio = p90Ms / p50Ms`，`normLatency = min(2.2, p75Ms / expectedMs)`
  - `confidence`：`<3` `'low'`，`<8` `'medium'`，否则 `'high'`
  - `trend`（需 `total >= 4`，前后半段比较）
  - `weaknessScore`：综合 `(1 - bayesianAcc)*100`、慢速惩罚、犹豫率惩罚、波动惩罚与趋势修正（`declining:+6 / improving:-4`），单题首错乘 `0.85` 阻尼；返回列表按 `weaknessScore` 降序。
  - `masteryScore`：`bayesianAcc*70 + fluencyScore*22 + cleanBonus(≤8)`；若 `total < 3` 则上限封顶 `78 + total * 5`。

### 5.4 多轮深度复盘与诊断基线

- `computeMultiSessionReview(sessions)`：对比早/近期正确率与归一化速度趋势；对题量 ≥ 6 的轮次取首尾 30% 计算末段耐力变化（`fatigueAccuracyDeltaPct` / `fatigueMsDelta`）；判定做题风格：
  - `'impulsive'`（先冲后改/偏莽）：错题≥2 且错题明显快于对题，或正确率<85% + 低退格 + 首键<950ms
  - `'hesitant'`（谨慎复核）：退格率≥18%，或自纠次数达到阈值，或 `stabilityRatio ≥ 2.2`
  - `'steady'`（稳健直觉型）
- `computeDiagnosticBaseline(sessions, currentPlan)`：输出 `levelMastery`（`untested|weak|practicing|mastered`）、`prerequisiteBottlenecks`、`zpdFrontier`（`focusLevel` / `stretchTags` / `readyForAdvance`）、`baselineWeights` 与 `candidateFocusTags`。
- **题型推荐三级优先级（`computeRecommendedFocusTags`）**：`ai_coach`（AI 教练主动刷新）> `ai_diagnosis`（最新诊断推荐）> `algorithm`（基线算法）。

### 5.5 遗忘曲线复刷队列（`extractReviewQueue`）

- 按题型取耗时基线（样本 ≥ 3 用中位数，否则均值）；当题型样本 ≥ 2 且耗时 > `1.5 × baseline` 判为 `slow`。
- 若 `attempt.timestamp <= resolvedReviewMap[expression]` 则视为已消灭跳过。
- 优先级分：`(baseReason + missCount*18 + slowBonus≤25 + (selfCorrected?10:0)) * (1 + 0.12 * log2(1 + hoursAgo))`，其中 `baseReason`：`both:120 / wrong:80 / slow:30`。
- 排序：原因等级（`both > wrong > slow`）→ `priorityScore` 降序 → `lastTimestamp` 降序。

### 5.6 双模式压缩负载与增量累计分析（`90daba3` 核心变更）

| 模式 | `scope` 值 | 短码 | 分析范围 | 核心压缩策略 |
| --- | --- | --- | --- | --- |
| **累计分析（默认）** | `'single'` | `m: 's'` | 上次累计诊断之后**所有未分析的新增轮次**（`selectPendingIncrementalSessions`） | 合并批次指标 + 与批次前历史的极简差值 `d: { pn, da, dsr }`；最多 6 个弱项标签、6 条去重错题（单轮 5）、3 条慢题（单轮 2） |
| **全部复盘** | `'summary'` | `m: 'sum'` | 全量历史（$O(1)$ 有界） | 分期桶 `ep`（1 轮→`recent`；≤5 轮→`early+recent`；≥6 轮→`early+mid+recent`）、`lv` 分级矩阵、Top-5 最弱 + Top-2 最强标签，50 组千题负载控制在 ~1,000 Token 内 |

**资格与覆盖判定**（`computeDiagnosisEligibility`，两种 `scope` 独立追踪）：
- `single` 作用域通过 `sourceSessionIds`（兼容旧版 `sourceSessionId`）及 `sourceLastSessionAt ?? createdAt` 筛出未覆盖轮次：
  - 若有待分析批次：`canGenerateNew = true`，`canOverwrite = false`，`pendingSessionIds` 记录本次将打包的所有轮次。
  - 若无新增：`canGenerateNew = false`，`canOverwrite = true`；点击覆盖重算时调用 `selectSessionsForOverwriteSingle` 精准重取上次那一批轮次。
- `summary` 作用域只与 `(d.scope ?? 'summary') === 'summary'` 的最新诊断比较。

### 5.7 每日打卡引擎（`90daba3` 新增）

- `toLocalDateKey` / `shiftLocalDateKey`：本地 `YYYY-MM-DD`，日期平移锚定正午 `12:00:00` 避开夏令时边界。
- `computeCheckinSummary(sessions, checkins, dailyTarget, nowMs)`：
  - 单日状态优先级：`goal_met`（题量 ≥ `dailyTarget`）> `checked_in`（手动补签）> `practiced`（有练习未达标）> `none`。
  - `isCheckedIn = isGoalMet || Boolean(manual)`。
  - **`currentStreak` 保活逻辑**：若今日已打卡从今天倒数；若今日未打卡则从**昨天**倒数（当日结束前不中断连签）。
  - 返回 `today`、`currentStreak`、`longestStreak`、`totalCheckinDays`、`totalPracticeDays`、`dayMap` 与 `recent7Days`。
- `buildMonthlyCalendar(year, monthIndex0, dayMap, todayKey, dailyTarget)`：输出**周一开头**的整周补齐网格（`CalendarDayCell[]`）。

---

## 6. AI 服务与原生网络桥（`src/engine/aiService.ts`）

### 6.1 八大预设厂商（`PROVIDER_PRESETS`）

| `id` | 名称 | 默认 Base URL | 默认模型 |
| --- | --- | --- | --- |
| `gemini` | Google AI Studio (Gemini) | `https://generativelanguage.googleapis.com/v1beta` | `gemini-2.5-flash` |
| `deepseek` | DeepSeek | `https://api.deepseek.com` | `deepseek-flash` |
| `qwen` | 通义千问 (阿里云百炼) | `https://dashscope.aliyuncs.com/compatible-mode/v1` | `qwen-plus` |
| `zhipu` | 智谱 AI (GLM) | `https://open.bigmodel.cn/api/paas/v4` | `glm-4-flash` |
| `kimi` | 月之暗面 (Kimi) | `https://api.moonshot.cn/v1` | `moonshot-v1-8k` |
| `doubao` | 字节豆包 (火山引擎) | `https://ark.cn-beijing.volces.com/api/v3` | `""`（需填接入点 ID） |
| `siliconflow` | 硅基流动 (SiliconFlow) | `https://api.siliconflow.cn/v1` | `deepseek-ai/DeepSeek-V3` |
| `custom` | 自定义 OpenAI 格式 | `""` | `""` |

- **协议路由**：`isGeminiNativeProvider` 判断是否走 Gemini 原生 REST（`/v1beta/models/{id}:generateContent` 与 `pageSize=100` 的模型列表接口），否则走 OpenAI 兼容 `/chat/completions` 与 `/models`。`normalizeGeminiBaseUrl` 自动清洗误填的 `/openai` 或完整 `:generateContent` 后缀。

### 6.2 思考深度保真、超时与输出上限（`90daba3` 重大调整）

- **严格忠实于用户选择 `resolveTaskThinkingMode`**：**不再**针对 `test`/`quick`/`recommend`/`lesson` 静默降级用户显式选择的档位（`minimal`/`low`/`medium`/`high`/`max`）。**唯一例外**：DeepSeek（含 `deepseek-flash` / `deepseek-v4`）处于默认 `'auto'` 时返回 `'off'`，显式发送 `thinking: { type: 'disabled' }` 避免服务端默认 64K 思考额度跑满。
- **动态超时 `resolveThinkingTimeoutMs(thinkingMode, baseTimeoutMs, isTest)`**：
  - 正常任务：`max → ≥240s`、`high → ≥180s`、`medium/auto → ≥120s`。
  - 连通测试：`max → ≥75s`、`high → ≥60s`、`medium/auto → ≥40s`。
- **带思考余量的输出上限 `resolveMaxOutputTokens(task, thinkingMode, isThinkingOn, explicitBudget?, modelContext?)`**：
  - 基础正文额度：`test:64 / quick:320 / recommend:768 / lesson:1400 / chat:1024 / diagnosis_single:1600 / diagnosis_summary:2000`。
  - 若提供显式数字预算（Gemini 2.5 / Qwen / SiliconFlow）：`min(65536, baseAnswerTokens + explicitBudget)`。
  - 若传入 `modelContext`（最新官方同步输出上限）：
    - Gemini 4 Carbon / Argon：`32768`（非流式同步上限）。
    - Gemini Helium / Gemini 4 Neon / Hydrogen / Gemini 3.x：`minimal: max(base+1024,2048)`、`low: max(base+4096,8192)`、`medium: 32768`、`auto/high/max: 65536`。
    - DeepSeek（`deepseek-flash` / `deepseek-v4-pro`）：`low: max(base+4096,8192)`、`high/medium: 65536`、`max: 131072`（服务端支持最高 `393216`）。
  - 其他未匹配模型：叠加 `thinkingHeadroom`（`minimal:1024 / low:2048 / medium:6144 / high:18432 / max:26624 / auto:8192`），总上限封顶 `65536`。
- **厂商参数映射**：
  - Gemini 原生 `buildGeminiThinkingConfig`：Gemma 4 用 `MINIMAL`/`HIGH`；Gemini 2.5 用 `thinkingBudget`（最高 `24576`）；Gemini Helium 支持五档 `MINIMAL/LOW/MEDIUM/HIGH/XHIGH`；Gemini 4 Carbon/Argon 仅 `LOW/MEDIUM/HIGH`（无 `MINIMAL`/`XHIGH`）；Gemini 4 Neon/Hydrogen 等支持 `LOW/MEDIUM/HIGH/XHIGH`；Gemini 3.8 Flash 仅 `LOW/MEDIUM/HIGH`（无 `MINIMAL`）；Gemini 3 Pro Preview 仅 `LOW/HIGH`；Gemini 3.1 Pro 为 `LOW/MEDIUM/HIGH`；其余 Gemini 3 Flash/Lite 为 `MINIMAL..HIGH`。
  - OpenAI 兼容 `buildOpenAIThinkingParams`：DeepSeek（含 `custom` 下的 `deepseek-flash`/`deepseek-v4`）对齐官方 `none / low / high / max`（`auto`/`off` → `disabled`，`minimal`/`low` → `low`，`medium`/`high` → `high`，`max` → **`max`**）；Qwen/SiliconFlow 用 `enable_thinking` + `thinking_budget`；Zhipu GLM-5.2+/Kimi K3 传递 `reasoning_effort`。

### 6.3 JSON 清洗与修复管线

1. `stripThinkingTags`：剥离 `<think|thought|reasoning>...</...>` 闭合块；若标签未闭合，从首个 `{` 起保留或截断至末尾。
2. `repairJsonText`：仅在字符串字面量内转义裸换行/制表符、清理 `<0x20` 控制符、替换 LaTeX 符号（`\times→×`、`\div→÷`、`\cdot→·`、`\pm→±`、`\approx→≈`、`\neq→≠`、`\leq→≤`、`\geq→≥`）并转义非法反斜杠；字符串外移除尾随逗号。
3. `extractJsonFromModelOutput`：4 级策略（直接解析 → 反向扫描 fenced 代码块 → 反向扫描配对大括号 `extractBalancedJsonObjects` → 最外层 `{...}` 兜底）。
4. `tryParseJsonCandidate`：支持解包双重 JSON 字符串。
5. `parseAndValidateDiagnosis`：强校 `diagnosis_summary` / `next_stage`，归一化权重并将 `target_avg_ms` 夹逼到合理区间 `[max(1000, weightedExpected*0.65), min(9000, weightedExpected*1.6)]`。
6. `parseAndValidateTechniqueLesson`：自动解包 `lesson`/`data`/`result`/`technique` 外层对象并兼容驼峰/下划线常见别名。

### 6.4 Android 原生纯 TCP 通道（`NumaHttp` 插件桥）

`resilientFetch` 按优先级路由请求：
1. **`window.Capacitor?.Plugins?.NumaHttp.request`**（由 CI 注入 `NumaHttpPlugin.java`，绕过 WebView UDP/QUIC 漏流，读取 `activeNetworkProxy`，返回 `x-numa-transport` 头）：
   - `auto` 模式下按 `host` 缓存上次成功的通道；访问 Google/OpenAI/Anthropic/OpenRouter/Groq 等域名优先尝试本机已监听代理端口，再回退直连；其他域名优先直连。
   - 内置探针端口：**Karing `3066`/`3067`（HTTP/SOCKS）**、**Clash `7890`**、**v2rayNG `10809`/`10808`**、**NekoBox `2080`** 及系统代理。
2. **标准 `fetch`**；若存在 `CapacitorHttp`，WebView 请求 8s 超时后回退 `CapacitorHttp.request`。

- `diagnoseProviderNetwork`：Android 上调用 `NumaHttp.diagnose` 逐项探测直连与代理端口并识别 Google 地区限制（如香港节点 `User location is not supported`），返回 `recommendedProxy` 供前端一键应用。

### 6.5 对外异步入口一览

- `fetchProviderModels(providerId, config, signal?)`：15s 超时，Gemini 最多翻 5 页。
- `testAIConnection(config, providerId?)`：测试 `'Reply with OK.'`；DeepSeek `disabled` 报 400 时回退 `{ reasoning_effort: 'none' }` → `{}`。
- `estimateDiagnosisPromptTokens(sessions, currentPlan, scope, diagnoses)`：与真实请求同源估算系统提示 + 压缩负载 Token。
- `requestAIDiagnosis(aiConfig, sessions, currentPlan, scope, { diagnoses, overwriteLatest })`：基础超时 90s（随思考档位动态放大）；MIME/format 错误或 JSON 解析失败（非截断）时去掉格式强制重试一次，**严禁静默降级显式思考档位**。
- `requestAITechniqueLesson`（65s）、`requestAICoachRecommendations`（35s，返回 Top 3 `source:'ai_coach'`）、`requestAICoachReply`（50s，携带最近 6 条对话，每条限 320 字）：共用内部 `callAIModelText`。

---

## 7. 持久化、迁移与备份（`src/engine/storage.ts`）

- **存储键**：
  - `localStorage`: `numa_app_state_v1`（主状态）、`numa_active_drill_v1`（做题草稿，**仅写 localStorage**，24h 过期）。
  - `IndexedDB`: 库名 `numa_backup_db` (v1)、表 `state_store`、键 `primary_state`（异步镜像 `JSON.stringify(state)`）。
- **双写与冷启动恢复**：`saveNumaState` 同步写 `localStorage` 后无论成败均异步镜像至 IndexedDB；`App.tsx` 启动时若 `localStorage` 为空且 IDB 含有效数据（轮次/诊断/摸底状态/任一 API Key），自动恢复后才解锁写入门栓 `storageReady`。
- **清洗上限与迁移规则**：
  - `migrateLegacyProviderBaseUrl`：旧版 Gemini `.../v1beta/openai` 自动迁移为原生 `.../v1beta`。
  - `sanitizeLessons`：最多保留 **15** 篇；丢弃非正 Token 统计。
  - `sanitizeCoachRecommendations`：最多保留 **5** 条，过滤未知 Tag。
  - `sanitizeCheckins`：键必须匹配 `/^\d{4}-\d{2}-\d{2}$/`，`note` 截断至 **120** 字符。
  - `sanitizeAdaptivePreferences` / `sanitizeAdaptiveProfile` / `sanitizeAdaptiveSessionState`：默认偏好 `scope:'all'`、`pace:'balanced'`、`sessionLength:'endless'`；`skillRating`/`peakRating` 夹逼 `[2, 100]`；旧版备份缺失自适应字段时优雅回退；草稿恢复仅在 `mode === 'adaptive'` 时还原合法 `adaptiveState`。
  - `normalizeLoadedState`：始终合并 `PROVIDER_PRESETS` 确保新预设可见，并对 `currentPlan.weights` 重新归一化。
- **备份安全策略（`schemaVersion: 1`, `app: 'Numa'`）**：
  - 导出默认清空 `apiKey`（除非勾选 `includeApiKeys`），并始终剥离 `lastVerified`。
  - 导入时若备份不含 Key 则保留本地现有 Key；`lastVerified` 始终保留本地值不信任外部备份。

---

## 8. UI 架构、页面与设计系统

### 8.1 5 Tab 常驻 Keep-Alive 与通用容器

- `TAB_ORDER = ['train', 'checkin', 'plan', 'stats', 'settings']`（`src/App.tsx:68`）。
- 5 个主页面**全量预挂载**于 `<main>`，通过 `.numa-tab-panel[data-state="active|before|after"]` 实现 ±24px / `scale(0.985)` 方向性水平交错滑移，切换不丢失状态与滚动位置。
- `BottomNav.tsx`：5 等分磨砂胶囊（`grid-cols-5`, 指示器宽度 `20%`），高度绑定 `--numa-nav-h`（默认 `58px`，`≤720px` 矮屏收至 `50px`），带弹簧动效：
  - `打卡`：今日已打卡显示翡翠绿圆点。
  - `计划`：诊断运行/完成/报错显示状态圆点，否则若有 `pendingAnalysisCount > 0` 显示钴蓝数字角标（封顶 `99+`）。
  - `统计`：若有待消灭复刷队列显示玫红数字角标。
- `PagedViewport.tsx`：子分页 keep-alive 弹性列叠加容器（`flex flex-col`，`swipeEnabled` 默认 `false`，目前各页面均通过 `SegmentedPager` 或按钮切换，未开启横向滑动）。
- `ListPager.tsx`：`useAutoPageSize(containerRef, rowHeight, options)`（基于 `ResizeObserver` 监听固定高度外框计算每页条数）+ `usePagination(items, pageSize, resetKey)` + 支持 `compact` 模式的翻页条（总页数 ≤ 6 时展示圆点指示）。

### 8.2 各页面职责与子分页一览

| 组件 | 子分页 / 关键区域 | 核心交互与注意事项 |
| --- | --- | --- |
| **`TrainView`** | `focus`（今日专注）/ `levels`（自由练） | 页头右侧按钮在 `system` / `light` / `dark` 三态外观间循环切换；两子页均采用顶部对齐铺满视口（`numa-vp-content`）。`focus` 已摸底展示 1×4 今日指标条 + 计划主卡 + 错题/重点题型卡，未摸底展示摸底引导主卡 + L1–L6 覆盖速览；`levels` 顶部新增紧凑**「智能心流自由练」Hero 主卡**（展示稳态 `D` 值/等效阶梯/历史新高，参数芯片通过 `createPortal(..., document.body)` 打开底部抽屉配置题型范围/3 档节奏/无尽或定长 15/20 题），下方保留紧凑 `L1–L6 手动选阶`（`10/15/20`）2×3 网格与底部强化弱项/摸底快捷条。 |
| **`BadgeEmblem`** | 静态拟真金属 SVG 徽章 + Portal 底部抽屉 | 8 阶累计打卡天数徽章（`1/7/14/30/60/100/200/365` 天，断签不降级），`+ − × ÷ √ π ∑ ∞` 口算符号与紫铜→幻彩曜石材质进阶；**已移除全部动态效果**（无旋转/浮沉/扫光/闪星/光束），采用两阶段接地阴影、立体币边厚度、7 段高对比度斜角金属倒角、各向异性锥形反光、同心车削纹理、3D 半球铆珠、雕刻月桂/皇冠与高浮雕压铸符号；`BadgeWallSheet` 通过 `createPortal` 渲染，静态展示主徽章、进度条、4×2 徽章墙与解锁条件。 |
| **`CheckinView`** | 单屏双卡布局（`PagedViewport`） | 页头左侧展示静态可点击迷你徽章与等级标签，副标题内联 `连续/最长/累计` 天数；升级时（`storageReady` 守卫 + 增量 `+1` 天）触发触感/音效与 Portal 静态解锁提示（`numa-pop-in`）；今日达标自动打卡/手动补签卡片（含备注输入 `maxLength=80`）；月历标题行合并图例，格高随屏高自动切换（`.numa-cal-cell`），选中日期详情与场次列表内嵌于月历卡底部（每页最多 2 条带分页，模式标签含 `adaptive: '智练'`）。 |
| **`DrillSession`** | 作答态 / 结算三页（`summary`/`mistakes`/`traces`） | DOM Ref 直写单题计时器（零 20Hz 重渲染）、稳定输入回调、做题音频保活；自适应模式支持动态追加题列与无尽模式随时「结束结算」（清除切题定时器防二次写入），定长自适应局顶栏按 `targetCount` 显示总题数，极细顶条按当前题 `difficulty` 与相态着色（爬坡钴蓝/冲高琥珀/喘息与降压翡翠）；`visibilitychange` 后台暂停；草稿实时落盘；结算总览在自适应模式下额外渲染**内联 SVG 心流难度轨迹卡**（稳态变化、已答峰值、冲高表现与新高徽标）。 |
| **`NumericKeypad`** | Memoized 4 列定制键帽 | `pointerdown` 瞬时触发且支持多指并发；`touch-none` 杜绝滚动判别延迟；`autoJudge && !hasValue` 时确认键变为「跳过」，有值时显示「提交/确认」。 |
| **`PlanView`** | `stage` / `diagnosis` / `coach` | 单行页头合并分段胶囊与右侧上下文按钮（`coach` 页显示 `推荐` 刷新按钮，其余显示模型设置入口）。诊断页收为双行操作条（参数芯片 `● Gemini · 思考:默认 · 累计分析(N组) ▾` + 主按钮与 `ⓘ` 说明切换）；完整参数（测连通、7 档思考深度、分析模式、覆盖重算）在 `createPortal` 底部抽屉中调整；推荐芯片单行横滑；口诀改为 `1/N ‹ ›` 单条切换；归档列表接入 `useAutoPageSize`。 |
| **`CoachPanel`** | `guide`（离线锦囊）/ `lesson`（AI 精讲）/ `chat`（追问） | 顶部收为单行横向推荐芯片（`首要`/`重点`/`巩固`）+ `全部 ▾` 按钮（打开 `createPortal` 6 阶 23 题型底部抽屉）；推荐理由下移至内容卡标题下方；「常见避坑」支持折叠且在 `≤720px` 矮屏默认收起；锦囊/精讲/追问正文均在 `flex-1 min-h-0` 卡片内滚动，底部主按钮固定。 |
| **`StatsView`** | `overview` / `habits` / `tags` / `review` | 单行页头合并分段胶囊与右侧定级徽章。总览采用 1×4 紧凑 KPI 条 + **上下排布的正确率面积图与单题耗时柱状图双卡**（取消切换按钮，`flex-1 min-h-[136px]`，统一 `YAxis width={32}`，主题化钴蓝聚光游标、`activeBar` 渐变高亮、同心 `AccuracyActiveDot` 与紧凑毛玻璃 `ChartTooltip`）；习惯页指标卡与内滚洞察/错因；题型页按 L1–L6 或薄弱筛选，题型与复盘三子页（`queue`/`mistakes`/`sessions`）全部接入校准行高后的 `useAutoPageSize` 与无滚动条内滚兜底。 |
| **`SettingsView`** | `general` / `ai` / `network` / `data` | 单行页头合并分段胶囊。常规页外观支持 `自动`（跟随系统）/ `浅色` / `纯黑` 三态分段切换，按键音效开关切换时即时试听；AI 页移除冗余标题并折叠提示为 `ⓘ`，`服务商`/`API Key`/`模型名` 改为标签与输入同行左右排布，思考深度收进「高级设置」折叠区（标题展示当前档位徽章）；在 `isVisible` 且密钥≥16 位时防抖 750ms 自动拉取模型列表（跳过豆包）；网络页内置 Karing/Clash/v2rayNG 预设与「一键网络诊断」；数据页含双步内联确认的清空记录与恢复出厂。 |

### 8.3 视觉 Token 与动效（`src/index.css`）

- 浅色背景 `#F8F9FB`（外框 `#EFEFF2`）；深色背景 OLED 纯黑 `#000000`（外框 `#050507`）。
- 强调色：钴蓝 `#2563EB`（深 `#60A5FA` / `#3B82F6`）、翡翠绿（达标/打卡）、玫红（错题/警告）、琥珀黄（慢题/犹豫）。
- 响应式垂直密度变量（默认 / `@media (max-height: 720px)`）：`--numa-pad-x`、`--numa-pad-card`、`--numa-pad-card-sm`、`--numa-gap-stack`、`--numa-btn-h`、`--numa-btn-h-sm`、`--numa-pt-safe`、`--numa-pb-safe`、`--numa-nav-h`（`58px` → `50px`）；配套工具类：`.numa-px`、`.numa-card-pad`、`.numa-card-pad-sm`、`.numa-stack`、`.numa-btn-h`、`.numa-btn-h-sm`、`.numa-vp-content`、`.numa-cal-cell`（`2rem` → `1.75rem`）、`.numa-hide-short`、`.no-scrollbar`。
- 全局隐藏横纵滚动条（`*` 与 `.numa-scroll` 均 `scrollbar-width: none` / `::-webkit-scrollbar { display: none; width: 0; height: 0; }`），保留流畅触摸滚动。
- 核心动效类：`.numa-tab-panel`（收紧至 `160–200ms`）、`.numa-page-layer`（`130–180ms`）、`.numa-collapse[data-open]`（grid-row `0fr↔1fr` 展开）、`.numa-caret`、`.numa-shake`、`.numa-digit-pop`（`75ms`）、`.numa-question-in`（`130ms`）、`.numa-pop-in`、`.numa-press` 与 `.numa-btn-primary` / `.numa-keycap` / `.numa-keycap-util`（同时响应 `[data-pressed="true"]` 与 `:active`，实现 `0ms` 按下与清脆弹性回弹）。全局支持 `prefers-reduced-motion: reduce`。

---

## 9. Android 构建与自动化发布（`.github/workflows/build-apk.yml`）

- **触发**：`push` 与 `workflow_dispatch`（Node 22 + Temurin Java 21）。
- **版本换算**：读取 `package.json` 的 `MAJOR.MINOR.PATCH`，计算 `versionCode = MAJOR * 10000 + MINOR * 100 + PATCH`。
- **构建流水线**：
  1. `npm install --legacy-peer-deps` + `npm install react-is --legacy-peer-deps` + `npm run build`。
  2. 生成 `capacitor.config.json`（`appId: "com.numa.mentalmath"`，**关闭**全局 `CapacitorHttp: { enabled: false }` 以保证 WebView 兼容 TUN）。
  3. 动态安装 Capacitor 8 并 `npx cap add/sync android`。
  4. 覆盖 `assets/android/res/` 图标并删除默认 `drawable-v24/ic_launcher_foreground.xml`。
  5. 修补 `AndroidManifest.xml`：注入 `android.permission.VIBRATE`、`allowBackup="true"`、`usesCleartextTraffic="true"`、`launchMode="singleTask"`。
  6. 动态写入 `NumaHttpPlugin.java`、`NumaHapticsPlugin.java` 与 `MainActivity.java`（在 `super.onCreate` 前注册插件，初始化后禁用 WebView 原生横纵滚动条与 `OVER_SCROLL_NEVER`，返回键无历史时 `moveTaskToBack(true)`）。
  7. 从 Secrets（`ANDROID_KEYSTORE_BASE64` / `ANDROID_KEYSTORE_PASSWORD` / `ANDROID_KEY_ALIAS` / `ANDROID_KEY_PASSWORD`）解码签名证书，构建 `app-release.apk` 并用 `apksigner` 校验。
  8. 上传 Artifact；若在 `main`/`v*`/手动触发且 `v<version>` Release 尚不存在，则自动创建 GitHub Release 并附带 `Numa-v<version>.apk`。

---

## 10. 单元测试矩阵（`src/engine/numa.test.ts`，共 41 个用例）

- **出题引擎（8 项）**：23 题型 Decimal 精确验算、L1/L2 进退位不变量、L5 有限小数除法、auto/manual 校验边界、20 题摸底蓝图、加权会话与去重、分级会话隔离、Hamilton 分层/反扎堆/交换律去重/弱项倾角。
- **AI 预设、路由与思考配置（6 项）**：8 家预设与 URL 构建、Gemini 原生路由与归一化、Gemini 2.5/3/4/Gemma4 思考参数、OpenAI 兼容各厂商思考参数（含 DeepSeek `auto→disabled`）、思考选项回退与 `resolveMaxOutputTokens`、全 7 类任务显式思考档位不降级与超时缩放。
- **JSON 提取与修复（5 项）**：Markdown 围栏解析、`<think>` 剥离、Gemini/OpenAI `resolvedModel` 与 Token 提取、模型列表过滤排序、残缺 `<think>`/裸换行/LaTeX/尾逗号/双重编码/别名容错。
- **错误处理与代理（2 项）**：Karing 地区限制提示、23 题型锦囊覆盖与代理设置/备份往返。
- **分析、压缩与资格判定（9 项）**：统计与趋势/进度、复刷队列与消灭、错因分类与路径格式化、多轮复盘/Empirical Bayes/遗忘曲线排序、基线/瓶颈/ZPD/三级推荐优先级、50 组千题负载压缩上限验证（`single < 650 tok` / `summary < 1000 tok`）、`single` 与 `summary` 独立资格判定、累计增量批次筛选与覆盖重选。
- **存储、打卡、主题与反馈层（4 项）**：状态/草稿恢复与 `lastVerified` 往返、打卡连签（含昨日保活与手动补签）/周一月历网格/备份往返、三态主题（`system`/`light`/`dark`）解析/清洗/循环/备份往返、`synthesizeFeedbackSamples` 确定性波形边界/峰值/瞬态能量校验与 Node 环境下音频/触感安全空操作。
- **智能心流自适应引擎与强度参数化（7 项）**：全 23 题型在 `intensity = 0 / 0.5 / 1.0` 下 Decimal 精确验算/Unicode 符号/进退位不变量、省略 `intensity` 的确定性向后兼容、冷启动定锚/清洗/草稿 `adaptiveState` 与旧版备份兼容往返、学霸无尽局波浪爬坡与仅统计已答题 `peakDifficulty` 仿真、吃力新手降压与连续 3 题 `strained` 触发 `recovery` 及手滑快错缓冲仿真、正常心流学习者逻辑函数仿真与失手冲高强制喘息及 3 档节奏梯度对比、`integer`/`decimal_plus` 范围隔离与 15 题定长 `finish` 自信收尾。

---

## 11. 常见修改定位速查表（Cookbook）

| 需求场景 | 优先修改文件 | 联动注意 |
| --- | --- | --- |
| 新增 / 调整一个底部主 Tab | `src/App.tsx`（`TAB_ORDER` 与面板包装）、`src/components/BottomNav.tsx`（`TABS`、`grid-cols-*`、胶囊 `width`） | 确保 `TabId` 在 `src/types/numa.ts` 同步更新 |
| 新增一个口算题型 `TagId` | `src/types/numa.ts` → `tagCatalog.ts` → `mathEngine.ts` → `techniques.ts` → `analytics.ts`（`TAG_EXPECTED_MS`、`TAG_PREREQUISITES`） | 运行 `numa.test.ts` 验证 23→24 题型断言 |
| 调整打卡规则、日目标或月历样式 | `src/engine/analytics.ts`（`computeCheckinSummary` / `buildMonthlyCalendar`）、`src/components/CheckinView.tsx` | 持久化清洗在 `src/engine/storage.ts`（`sanitizeCheckins`） |
| 调整 AI 累计分析批次或覆盖逻辑 | `src/engine/analytics.ts`（`selectPendingIncrementalSessions` / `selectSessionsForOverwriteSingle` / `computeDiagnosisEligibility`） | `src/engine/aiService.ts` 与 `src/App.tsx`（`handleRunDiagnosis`）联动 |
| 调整 AI 思考档位、超时或 Token 上限 | `src/engine/aiService.ts`（`getThinkingOptionsForModel`、`resolveTaskThinkingMode`、`resolveThinkingTimeoutMs`、`resolveMaxOutputTokens`、`buildGeminiThinkingConfig`、`buildOpenAIThinkingParams`） | 更新对应单测（注意严禁静默降级显式档位） |
| 新增 AI 服务商预设 | `src/types/numa.ts`（`ProviderPresetId`）→ `src/engine/aiService.ts`（`PROVIDER_PRESETS` 及思考参数分支） | `storage.ts` 的 `normalizeLoadedState` 会自动补齐新预设 |
| 新增本机代理端口预设 | `.github/workflows/build-apk.yml`（`LOCAL_PROXY_PRESETS`）+ `src/components/SettingsView.tsx`（快捷预设按钮） | 若改原生插件，需发新版 APK 才会生效 |
| 调整做题计分、延迟或后台暂停 | `src/components/DrillSession.tsx`（`commitAttempt`、`visibilitychange`、草稿保存） | 按键路径上限目前为 `30` 步 |
| 调整卡片质感、深色配色或切页动效 | `src/index.css`（`.numa-*`、缓动变量） | 检查浅色/OLED 黑双模式及 `prefers-reduced-motion` |
| 发布新版 Android APK | `npm version patch/minor --no-git-tag-version` + 同步更新 `README.md` 与 `docs/PROJECT_GUIDE.md` → 推送至 `main` | CI 仅当 `v<version>` Release 不存在时才会发布 |

---

## 12. 已知边界情况、轻微漂移与待补测项

1. **提示词图例轻微漂移（`src/engine/aiService.ts:2971-3011`）**：`buildDiagnosisSystemPrompt` 中对压缩字段的说明将 `hb.st` 写作 `(bal/acc/spd/hes)`、`lv` 写作 `(M熟/S稳/W弱/C危)`、`bad/slow` 写作 `"t|expr|ok|in|ms|fk|bk|ep|path"`；实际 `analytics.ts` 输出为 `hb.st: bal/imp/hes`、`lv: M/P/W`、`bad/slow: tag|expr=ans[≠in]|Xs[|fkX.X][|delN][|code]`。后续优化 AI 诊断精度时可对齐图例。
2. **权重归一化微小超 1 边界（`mathEngine.ts:431-471`）**：末项残差被夹逼在 `Math.max(0.001, 1 - runningSum)`，极端舍入下归一化总和可能略大于 `1.0`（如 `1.001`）。
3. **备注长度上限差异**：`CheckinView.tsx` 输入框 `maxLength={80}`，而 `App.tsx` 与 `storage.ts` 清洗上限为 `120` 字符。
4. **反序列化浅校验**：`storage.ts` 的 `normalizeLoadedState` 对 `sessions`、`diagnoses`、`resolvedReviewMap` 仅做数组/对象级校验，不深层清洗每个子元素；`parseBackupPayload` 未强制拒绝未知 `schemaVersion`。
5. **草稿不入 IndexedDB**：`ActiveDrillDraft` 仅存 `localStorage`（24h 过期），不参与双写镜像。
6. **小数校验允许前导点**：`isAnswerExactMatch` 使用 `/^-?\d*(\.\d+)?$/`，因此 `".5"` 会被视为 `0.5` 通过，而 `"6."` 在两种模式下均被拒绝。
7. **未覆盖的单测路径**：异步网络层（`resilientFetch`、`NumaHttp` 插件桥接、`diagnoseProviderNetwork`、`fetchProviderModels`、`testAIConnection`、`requestAIDiagnosis`、`requestAITechniqueLesson`、`requestAICoachRecommendations`、`requestAICoachReply`）目前暂无 mock 单测。
