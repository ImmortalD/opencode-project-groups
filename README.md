# Session Manager · OpenCode Desktop 会话管理

OpenCode Desktop 侧栏插件，按运行状态、未读状态、正在输入状态和项目整理会话，支持按目录隐藏、搜索、批量管理与历史提问导航。

界面跟随 Desktop 的语言，支持简体中文和英文。已在 Desktop 2.6.7 验证，使用 GUI contract `1.22`。

## 安装

从 npm 安装发布版：

```sh
opencode plugin add opencode-project-groups
```

在 Desktop 的「设置 → 扩展 → 插件」中确认来源和权限。`server-write` 用于管理会话，`process` 用于在 Windows 文件资源管理器中打开目录。

手动安装时，将仓库中的 `gui` 文件夹复制到 `~/.config/opencode/plugins/`，并重命名为 `session-manager`。切换到 npm 安装前，请把旧副本移到插件目录之外备份，避免重复加载。

从「会话分组」升级时，插件 ID 从 `project-groups` 变为 `session-manager`。Desktop 可能要求重新授权，旧 ID 下的偏好设置、输入状态和计时记录不会由插件自动迁移。

## 开发

Desktop 直接加载当前包 `./gui-experimental` 导出的 `gui/plugin.toml` 及 TS/TSX 源码，无需构建。开发和测试使用 Node.js 24，以下命令在源码仓库根目录执行：

```sh
npm ci
npm run check
npm test
npm pack --dry-run
```

`npm test` 执行单元和集成测试，两者也可分别运行 `npm run test:unit`、`npm run test:integration`。`npm run test:e2e` 需要本机 Desktop，使用临时配置串行回放，可通过 `OPENCODE_DESKTOP` 指定可执行文件。`npm run test:all` 运行上述三组测试。

发布包包含整个 `gui/`，请将测试数据放入 `tests/fixtures/`，开发工具放入 `scripts/`。发布前会自动运行类型检查、单元测试和集成测试。

发布前请同步 `package.json` 和 `gui/plugin.toml` 的版本。`npm pack` 生成的压缩包可以解压后用 Desktop 的 `--plugin-dir` 指向 `package/gui` 验证。`opencode plugin add` 接受 npm 包名或 Git 来源，不接受本地 `.tgz`。

[使用与维护指南](https://github.com/ImmortalD/opencode-project-groups/blob/main/docs/session-sidebar-review.md) · [源码仓库](https://github.com/ImmortalD/opencode-project-groups)
