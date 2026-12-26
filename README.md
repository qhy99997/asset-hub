# Asset Hub

将两个开源 3D 资产 MCP 合并为单一自包含 `asset-hub` Antigravity 插件与统一 MCP 服务：

- **免登录 CC0/CC-BY 资源库**（进程内集成 [`codepawl/asset-gate`](https://github.com/codepawl/asset-gate)，MIT）：Poly Haven（HDRI/PBR/模型）、ambientCG（PBR）、Kenney、Quaternius、Smithsonian、SimReady 等。
- **Quixel Megascans & Fab.com**（托管 [`GuangminJu/fab-megascans-mcp`](https://github.com/GuangminJu/fab-megascans-mcp) 子进程，MIT）：检索、看缩略图、查已入库资产、按需下载免费或已拥有资源。
- **统一入口工具**：`asset_hub_status`、`asset_unified_search`。

## 目录结构

```text
asset-hub/
├── plugin.json                 # Antigravity 插件清单
├── mcp_config.json             # 使用 ${PLUGIN_ROOT} 的 MCP 服务配置
├── package.json                # Node >= 20 ESM 包定义
├── server.mjs                  # 统一 stdio JSON-RPC 2.0 MCP 网关
├── skills/asset-hub/SKILL.md   # Agent 资产路由与 Godot/Blender 准备规范
└── vendor/
    ├── asset-gate/             # Git Submodule (codepawl/asset-gate)
    └── fab-megascans-mcp/      # Git Submodule (GuangminJu/fab-megascans-mcp)
```

## 安装与快速开始

需要 Node.js `>= 20.0.0`（两个上游子模块均为零额外安装即可运行）。

```powershell
# Windows PowerShell：克隆（含子模块）到 Antigravity 全局插件目录
git clone --recursive https://github.com/qhy99997/asset-hub.git "$env:USERPROFILE\.gemini\config\plugins\asset-hub"
```

```bash
# macOS / Linux
git clone --recursive https://github.com/qhy99997/asset-hub.git ~/.gemini/config/plugins/asset-hub
```

如果克隆时未加 `--recursive`，可在插件目录内补拉子模块：

```powershell
git submodule update --init --recursive
```

### 给 AI Agent 的自动配置步骤
1. 检查 `node -v`（需 `>= 20`），用 `--recursive` 克隆至 `~/.gemini/config/plugins/asset-hub`（已存在则执行 `git submodule update --init --recursive`）。
2. 无需执行 `npm install`；可发送 MCP `initialize` 验证 `node server.mjs` 正常启动。
3. 提示用户在 Antigravity 的 **Plugins** 页面启用 **Asset Hub**（`asset-gate` 免登录立即可用；如需使用 Fab/Megascans，请引导用户完成下方一次手动登录）。

## 首次登录 Fab（仅需一次）

`asset-gate` 免登录立即可用。若要启用 `fab_*` 工具搜索与下载个人 Fab 仓库资产，请任选一种方式同步登录态：

1. **浏览器扩展一键同步**（推荐）：
   - 在 Chrome / Edge 打开 `chrome://extensions`（或 `edge://extensions`），开启**开发者模式** → **加载已解压的扩展程序** → 选择插件目录下的：
     `<PLUGIN_ROOT>/vendor/fab-megascans-mcp/extension`
   - 若未注册 Native Host，先运行：
     ```powershell
     node "<PLUGIN_ROOT>/vendor/fab-megascans-mcp/dist/cli.mjs" register-extension
     ```
   - 点击扩展图标 → **Sync Fab Session**。
2. **命令行独立登录窗口**：
   ```powershell
   node "<PLUGIN_ROOT>/vendor/fab-megascans-mcp/dist/cli.mjs" login --browser-window
   ```

## MCP 工具列表

| 类别 | 工具名 |
| :--- | :--- |
| 统一入口 | `asset_hub_status`、`asset_unified_search` |
| 免登录 CC0/CC-BY | `search_assets`、`get_asset`、`list_sources`、`find_elsewhere` |
| Fab / Quixel Megascans | `fab_auth_status`、`fab_login`、`fab_search`、`fab_library`、`fab_inspect`、`fab_download`、`fab_cache_list` |
