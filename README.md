# Numa

极简个人口算速成训练应用（Web + Android APK），采用本地毫秒级高精度出题引擎与多模型 AI 薄弱点诊断规划。

---

## 下载与安装（Android APK）

前往 GitHub Releases 获取最新安装包：

- **最新版下载**：[Releases · Latest](https://github.com/CraLy1245/Numa/releases/latest)（下载 `Numa-v*.apk` 直接安装）

> - 从 **`v1.1.0`** 起改用固定签名证书打包正式版 Release APK，支持在 OPPO 等 Android 设备上**直接覆盖升级**并保留本地数据。
> - **若您此前安装了 `v1.0.0` 测试版**：请先在「设置 → 导出 JSON（勾选包含 API Key）」保存备份，卸载 `v1.0.0` 后安装 `v1.1.0` 并导入 JSON；此后所有新版本均支持无痛覆盖更新。
> - 若在 Android 上开启 **Karing VPN** 访问 Google AI Studio：请切换至美国、日本或新加坡节点（避开香港等受限地区），开启 TUN 模式并将 Numa / `generativelanguage.googleapis.com` 加入代理分流。

---

## 核心特性

- **本地毫秒级出题引擎**
  - 覆盖 **L1–L6** 阶梯难度、**23 个**细分口算题型（20/100 以内进退位加减、表内与整十乘除、多位数运算、小数精确运算及整数小数综合混算）。
  - 基于 `decimal.js` 进行精确数值校验，避免浮点误差；支持自动判定切题与手动确认两种模式。
  - **训练断点恢复与后台计时暂停**：切换应用或退回后台自动暂停单题计时并实时保存草稿。
- **智能错题与卡顿复刷**
  - 自动归集所有历史错题与单题耗时超过同题型均值 `1.5×` 的「卡顿题」，在专项复刷中答对即自动移出队列。
- **多模型 AI 深度诊断（BYOK）与实测验证**
  - 原生适配 **Google AI Studio (Gemini)** REST 接口（优先走 WebView 通道完美兼容 VPN TUN 并支持 CORS 原生回退，自动剥离 `thought` 块及地区受限诊断），同时兼容 **DeepSeek、通义千问、智谱 GLM、Kimi、字节豆包、硅基流动** 与任意 OpenAI 兼容接口。
  - **按模型动态思考档位**：DeepSeek 适配 `默认 / 关闭 / 低 / 高 / 极致 (max)`（默认模型升级为 `deepseek-flash`）；Gemini 2.5 支持最高 `24576` tokens（`Max`）与 Pro 最低 `128` 档位；Gemini 4 支持 `XHIGH`。
  - **真实模型验证与防重复归档**：`测连通` 与诊断报告均展示服务端实际响应的模型标识与耗时；无新训练记录时自动锁定新建以防档案重复，同时支持「覆盖重算」。
  - 所有记录与 API Key 同时在 `localStorage` 与 `IndexedDB` 本地双写，可在设置页单独清空记录或一键**恢复出厂设置**。
- **极简双主题与交互体验**
  - 支持浅色模式与 OLED 纯黑（`#000000`）深色模式，搭配 `JetBrains Mono` 等宽数字排版、自定义防误触数字键盘、自适应黑白几何 `N` 图标、后台切换保留与本地 JSON 导入/导出。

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
