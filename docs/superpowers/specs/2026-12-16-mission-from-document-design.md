# Mission 从文件开始 · 设计

状态：captain 2026-12-16 批准做法（「好 都照你的意见作」）。上层设计：`docs/superpowers/specs/2026-12-14-mission-centered-studio-design.md`（§5.1 Mission 是什么、§5.5 Firstmate 与 Mission）。

## 1. 为什么

captain 2026-12-16 说了三件事：

- 「任务一开始应该要可以从外部 PRD、issue，或是 Confluence url、design.md 等等通用文档汇入」
- 「Mission 不是从未归档连结起来的，是从外部 PRD 和任务描述开始的」
- Confluence 怎么读，照设计者建议：贴上或导出，Studio 不碰登录。

现在新建 Mission 只能取一个名字，之后再从「未归档」把工作连进来。这个流程方向反了：一个 Mission 的起点是一份描述要做什么的文件。

## 2. 目标 / 非目标

- G1 Missions 总览的「新任务目标」默认是「从文件开始」，有四种给法：
  - GitHub issue / PR（网址或 `owner/repo#N`）；
  - 本机文件（输入路径，或用 Finder 选）；
  - 贴上的文字（例如 Confluence 页面）；
  - 其他网址。
- G2 Studio 读文件，**确定性地**起草：标题、目标、完成条件、素材。草稿可以编辑，确认后才建立。读和起草都不改任何东西。
- G3 来源文件自动成为第一个素材。来源是 PR 时，它也挂到 Mission 的 PR 列表。
- G4 原本「只取个名字」的快速建法保留，作为次要入口。
- 非目标（v1）：
  - 不登录 Confluence 或任何网站，不存 token。非 GitHub 网址不抓内容，只加成素材，并请 captain 贴上内容。
  - 不读 PDF。PDF 请复制文字贴上。
  - 不用模型起草。让 Firstmate 改写草稿是下一步（§5.5「把这句话变成新 Mission」）。
- 反目标：起草时猜内容。文件里没有的东西留空，不编；一条完成条件都抓不到，就明说抓不到。

## 3. 来源与读取

全部只在 Mac（desktop + Studio session），只读，读入上限 2 MB。

| 来源 | 怎么认 | 怎么读 |
|---|---|---|
| GitHub issue / PR | `https://github.com/o/r/(issues\|pull)/N` 或 `o/r#N` | 用 Studio 已有的 GitHub token（`findToken`：env、设置或 `gh`）调 `GET /repos/o/r/issues/N`，PR 也走这个端点。取 `title`、`body`、`html_url`，以及它是不是 PR（`pull_request` 字段）。没有 token 时回「GitHub 没连上」 |
| 本机文件 | 以 `/` 或 `~/` 开头 | 只接受一般文件。`.md .markdown .txt` 直接读；`.html .htm` 去标签，保留标题、列表、勾选框；`.docx .doc .rtf .odt` 用 macOS `textutil -convert txt`（参数向量，不经 shell）。Confluence 导出的 `.doc` 其实是 HTML，textutil 失败时改用 HTML 读法。其他副档名拒绝并说原因 |
| 贴上的文字 | textarea | 原样，按 Markdown 读 |
| 其他网址 | `http(s)://` 但不是 GitHub | 不抓，草稿只带一个 link 素材，加一句提示「Studio 不登录网站，请把内容贴上」 |

## 4. 起草规则（`src/mission-intake.ts`，纯函数，可测）

输入 `{ text, title?, source }`，输出草稿：

```
{ title, goal, done: [{ text, checked }], materials: [{ kind, ref, title }], prs: [string], notes: [string] }
```

- **title**：依序取 GitHub title、第一个 `# ` 标题、第一行非空文字，上限 120 字。
- **goal**：标题为下列之一的段落里的第一段文字：Goal、Summary、Overview、Why、Background、目标、目標、背景、摘要、概述、为什么。没有这样的段落，就取标题后第一段非标题、非列表的文字。取前 400 字，在句号处截断。
- **done**：
  - 全文的勾选框 `- [ ]` / `- [x]`；
  - 下列标题底下的列表项：Acceptance criteria、Definition of done、Done when、Success criteria、验收条件、驗收條件、完成条件、完成條件、成功标准、成功標準、DoD。
  - 去重，`[x]` 保留为已勾。每条上限 200 字，最多 30 条。
- **materials**：
  - 第一项是来源：GitHub → `pr` 或 `link`；本机文件 → `file`；网址 → `link`；贴上的文字没有来源素材。
  - 加上文中的 `http(s)` 链接，最多 20 个，去重，标题取链接文字。
- **prs**：来源是 PR 时，就是 `o/r#N`。
- **notes**：给 captain 的提示，例如「没有找到完成条件，请自己加」「这个网址 Studio 不会去读，请把内容贴上」。

Specfit 导出的 `handoff.md` 会自然吃到：它的标题、「要做什么、为什么」、验收条件都符合上面的规则。

## 5. 接口

- `POST /api/missions/intake {source}`，`source` 是下列之一：
  - `{kind:"github", ref}`
  - `{kind:"file", path}`
  - `{kind:"text", text}`
  - `{kind:"url", url}`

  回传草稿，不建立任何东西。规则：desktop + session；413 超过上限；400 来源无法辨认；404 文件或 issue 不存在；502 GitHub 读失败（固定文字，不回传原始输出）。
- `POST /api/missions` 扩充成一次建立：除了现有的 `title`、`goal`、`done`，也接受：
  - `done[]` 的元素可以是字符串，也可以是 `{text, checked}`；
  - `materials[]`，每项都过现有的 `checkRef`；
  - `prs[]`。

  全部先校验再建立，不会只建一半。

## 6. 页面

Missions 总览：

```
┌ 新任务目标 ─────────────────────────────────────────────┐
│ 从文件开始                                               │
│ [ 贴 GitHub issue/PR、文件路径或网址        ] [Finder 选] │
│ 或 [贴上文字…]                         [读取]            │
│                                       只取个名字 →       │
└─────────────────────────────────────────────────────────┘
读取后：
┌ 草稿 · 来自 acme/api#12 ─────────────────────────────────┐
│ 标题 [Ledger 迁移                                   ]   │
│ 目标 [新旧路径并行跑一周无差异                       ]   │
│ 完成条件  ☑ 新路径上线  ☑ 对账一周无差异  ☐ …  [+ 加]    │
│ 素材      ☑ acme/api#12  ☑ https://…runbook             │
│ ⚠ 没有找到完成条件…（notes）                             │
│                            [取消]  [建立任务目标]        │
└─────────────────────────────────────────────────────────┘
```

- 草稿里每一项都可以改字、取消勾选（不带入）。建立后跳到新 Mission 页。
- 「Finder 选」沿用 `pick-paths`，取第一个文件。选到资料夹就提示「请选一个文件」。
- 手机不显示这张卡（写入属于 Mac），与现在一致。
- 「未归档」不变，仍在侧栏，用来收零散工作。

## 7. 验证

- 单元：起草规则的固定样本：
  - 带勾选框的 GitHub issue；
  - 有「验收条件」段的中文 PRD；
  - Specfit `handoff.md` 的形状；
  - 只有一段话的文字；
  - HTML（Confluence 导出样本，内容通用，不含任何公司名）。
- 路由：
  - GitHub 读取用注入的 fetch，不打真网络；
  - textutil 用注入的 runner；
  - 涵盖权限（401/403）、上限、错误码。
- UI（`tests/missions-ui.mjs`）：
  1. 贴文字 → 读取 → 改标题、取消一条完成条件 → 建立；
  2. 新 Mission 页的完成条件与素材正确；
  3. 「只取个名字」仍可用；
  4. 390 px 无横向卷动，light/dark 无错误。
- 真机：用真的 GitHub issue 读一次，用 textutil 读一份 `.docx`，各一次，在 PR 里写明结果。
