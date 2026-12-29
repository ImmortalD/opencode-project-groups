# Session Manager · OpenCode Desktop 会话管理

在 OpenCode Desktop 侧栏按项目和状态整理会话，切回未发送的草稿，批量处理搜索结果，或在长会话中直接跳到某一次提问。

界面支持简体中文和英文，跟随 Desktop 的语言。插件 ID 为 `session-manager`，npm 包名为 `opencode-project-groups`。目标 GUI contract 为 `1.22`，已在 Desktop 2.6.7 上通过离屏回放。

[使用与维护指南](https://github.com/ImmortalD/opencode-project-groups/blob/main/docs/session-sidebar-review.md) · [源码仓库](https://github.com/ImmortalD/opencode-project-groups)

## 安装

从 npm 安装已发布的版本：

```sh
opencode plugin add opencode-project-groups
```

也可手动安装仓库中的版本：将整个 `gui` 文件夹复制到 `~/.config/opencode/plugins/`，重命名为 `session-manager`，确保 `session-manager/plugin.toml` 存在。两种方式选一种。切换前将旧副本移到插件目录之外备份，避免重复加载。

1. 在 **设置 → 扩展 → 插件** 中找到 **Session Manager**，确认来源和权限后启用。插件仅申请 `server-write`，用于同步已读、重命名、移动、归档、删除会话和创建独立对话的临时目录。
2. 打开 **设置 → 会话管理**，在「排序与显示」「项目图标」「会话导航」中调整偏好。英文界面的设置页名为 **Session Manager**。

> **从「会话分组」升级：** 插件 ID 从 `project-groups` 变为 `session-manager`。Desktop 可能要求重新授权。旧 ID 下的偏好设置、输入状态和计时记录不会自动迁移。升级前建议记下自定义设置。

## 常用操作

| 目标 | 操作 |
| --- | --- |
| 查看任务进度 | 「运行中」显示执行中的会话；「未读」同时收录待处理和错误会话。主会话等待授权或回答时暂停计时，仅子代理等待且主会话仍执行时继续计时。 |
| 整理会话 | 「项目」按项目展开，「最近」合并各项目的会话，「对话」收录独立会话。拖动分组、项目或会话调整顺序；右键会话可置顶、重命名或归档。 |
| 恢复草稿 | 从原生入口或插件的「＋」新建草稿，点击侧栏中的草稿切回原标签。文字和附件由 Desktop 保留，铅笔图标表示有未发送内容。 |
| 定位项目目录 | 在 Windows 上右键本机项目，选择「在文件资源管理器中显示」。资源管理器会在父目录中选中项目文件夹，双击即可进入。远程项目可使用「复制路径」。 |
| 自定义侧栏 | 分组齿轮可调整排序、时间筛选和分页。设置页还可调整统计项顺序、图标、数字和文字，修改项目徽标、状态颜色或关闭运行中动画。 |

### 按标题搜索和批量处理

1. 在侧栏顶部输入会话标题关键词。`Cc` 区分大小写，`W` 全词匹配，`.*` 使用正则表达式。
2. 悬停分组或项目标题，点击「批量选择」。也可以先进入批量模式再搜索。全选只覆盖当前范围内已展开、已加载的匹配项。
3. 右键计数行或列表，选择标为已读、标为未读、归档或删除。修改搜索条件会取消不再匹配的勾选，清空搜索不会恢复这些勾选。折叠项目会保留已有勾选，提交前请核对已选数量。
4. 选择右键菜单「删除」下方的「退出」，或在批量区域按 `Esc`。退出后保留最新搜索条件。

**删除不可撤销。** 选中草稿时无法批量归档；删除草稿会关闭原生标签并丢弃未发送的文字和附件。未发送草稿的改名、置顶、标记和手动位置仅在当前窗口有效。发送首条消息后，正式会话继承置顶和手动位置。

### 在长会话中查找提问

- **浏览：** 悬停正文左侧的横杆预览问答，左键跳转，右键打开提问列表。也可将鼠标移到左上角的 `☰ 2/3` 展开列表，移出后自动收起。
- **搜索：** 点击列表顶部的放大镜，输入提问正文关键词，或输入 `91` 精确定位第 91 问。按 `Enter` 跳转到首个匹配项。筛选保留原始序号和总数。
- **连续跳转：** 固定列表后可在提问搜索框和会话输入框之间切换。拖动顶部计数区域移动浮窗，拖动四边或四角调整大小。
- **收起：** `−` 解除固定并原位最小化；`×` 隐藏本次会话的入口。要更改默认行为，打开 **设置 → 会话管理 → 会话导航 → 默认显示最小化入口**。关闭此项后仍可右键横杆打开列表。

## 开发

Desktop 直接加载当前包 `./gui-experimental` 导出的 `gui/plugin.toml` 及 TS/TSX 源码，无需构建。开发和测试使用 Node.js 24，以下命令在源码仓库根目录执行：

```sh
npm ci
npm run check
npm run check:contract
npm run format:check
npm test
npm pack --dry-run
```

`npm test` 执行单元和集成测试，两者也可分别运行 `npm run test:unit`、`npm run test:integration`。`npm run test:e2e` 需要本机 Desktop，使用临时配置串行回放，可通过 `OPENCODE_DESKTOP` 指定可执行文件。`npm run test:all` 运行上述三组测试。

`npm run test:performance` 可单独运行批量提交次数、侧栏缓存和设置预览的回归测试。各项指标和测量范围见 [性能记录](docs/sidebar-cpu-optimization.md)。

发布包包含整个 `gui/`，请将测试数据放入 `tests/fixtures/`，开发工具放入 `scripts/`。发布前会自动运行开发 SDK 和目标 contract 的类型检查、单元测试及集成测试。兼容性 SDK 和 Prettier 仅用于开发。

发布前请同步 `package.json` 和 `gui/plugin.toml` 的版本。`npm pack` 生成的压缩包可以解压后用 Desktop 的 `--plugin-dir` 指向 `package/gui` 验证。`opencode plugin add` 接受 npm 包名或 Git 来源，不接受本地 `.tgz`。

本地交互示例：用浏览器打开 `docs/session-sidebar.html` 查看侧栏和设置，打开 `docs/question-navigator.html` 体验提问导航。两者使用示例数据。
