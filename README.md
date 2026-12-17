# Numa

极简个人口算速成训练应用（Web + Android APK），采用本地毫秒级高精度出题引擎与多模型 AI 薄弱点诊断规划。

---

## 下载与安装（Android APK）

前往 GitHub Releases 获取最新安装包：

- **最新版下载**：[Releases · Latest](https://github.com/CraLy1245/Numa/releases/latest)（下载 `Numa-v*.apk` 直接安装）

> Android APK 内置 `CapacitorHttp` 原生网络通道，可直接直连 Google AI Studio、DeepSeek 等接口，不受网页端浏览器 CORS 限制。

---

## 核心特性

- **本地毫秒级出题引擎**
  - 覆盖 **L1–L6** 阶梯难度、**23 个**细分口算题型（20/100 以内进退位加减、表内与整十乘除、多位数运算、小数精确运算及整数小数综合混算）。
  - 基于 `decimal.js` 进行精确数值校验，避免浮点误差；支持自动判定切题与手动确认两种模式。
- **智能错题与卡顿复刷**
  - 自动归集所有历史错题与单题耗时超过同题型均值 `1.5×` 的「卡顿题」，在专项复刷中答对即自动移出队列。
- **多模型 AI 深度诊断（BYOK）**
  - 原生适配 **Google AI Studio (Gemini)** REST 接口（支持 `x-goog-api-key`、自动剥离 `thought` 块及版本级思考预算参数），同时兼容 **DeepSeek、通义千问、智谱 GLM、Kimi、字节豆包、硅基流动** 与任意 OpenAI 兼容接口。
  - **5 档思考深度调节**：支持 `默认 / 关闭 / 低 / 中 / 高` 实时调节，并在不支持特定思考参数时自动回退。
  - **自动抓取模型列表**：填入 API Key 后防抖自动拉取可用对话模型，支持关键字搜索与一键切换。
  - 所有 API Key 仅存储在本地设备 `localStorage`，不经过任何第三方中转。
- **极简双主题与交互体验**
  - 支持浅色模式与 OLED 纯黑（`#000000`）深色模式，搭配 `JetBrains Mono` 等宽数字排版、自定义防误触数字键盘、克制微动效与本地 JSON 脱敏备份导入/导出。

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
# 修复问题 / 小幅优化 (例如 1.0.0 -> 1.0.1)
npm version patch --no-git-tag-version

# 新增功能 / 界面迭代 (例如 1.0.0 -> 1.1.0)
npm version minor --no-git-tag-version
```

### 自动化构建与发布流程

仓库通过 [`.github/workflows/build-apk.yml`](.github/workflows/build-apk.yml) 实现版本化 APK 自动发布：

1. **解析版本号**：工作流读取 `package.json` 中的 `version`，校验 SemVer 格式并自动换算单调递增的 Android `versionCode`（`MAJOR * 10000 + MINOR * 100 + PATCH`）。
2. **注入版本并打包**：构建 Web 产物后同步 Capacitor Android 工程，将 `versionName` 与 `versionCode` 自动写入 `android/app/build.gradle`，打包输出 `Numa-v<version>.apk`。
3. **自动创建 Release**：当推送至 `main` 分支（或推送 `v*` 标签 / 手动触发）且 GitHub 上尚不存在 `v<version>` Release 时，自动创建 **`Numa v<version>`** Release 并直接附带 `Numa-v<version>.apk` 与自动生成的更新说明；若当前版本 Release 已存在则自动跳过，避免重复覆盖。

---

## 更新日志

### `v1.0.0`

- **版本与自动化发布**：确立 `SemVer` 版本管理规范，设置页底部展示当前版本号，新增 GitHub Actions 自动注入 `versionCode`/`versionName` 并发布 `Numa-v1.0.0.apk` Release。
- **Google AI Studio 原生支持与思考调节**：切换至原生 `/v1beta/models/...:generateContent` 协议，修复思考模型测试超限问题，新增 5 档思考深度调节与自动抓取可用模型列表。
- **界面聚合与动效打磨**：重构「训练」「计划」「统计」「设置」四大标签页结构，减少冗余卡片并引入柔和呼吸光标、阻尼晃动及平滑折叠展开动效。
