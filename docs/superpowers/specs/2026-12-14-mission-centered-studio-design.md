# 以 Mission 为中心的 Crew Studio（整合 Here）· 设计

状态：captain 2026-12-15 批准。
范围：Crew Studio 的信息架构与页面；Here 与 Studio 的接口。不含 Here 本身的功能改动以外的事。

## 1. 为什么做

captain 的真实工作单位不是一次 workflow 运行（Task），而是一个要做好几天、牵涉多个 Task、PR、文档和人的目标。
例如一次跨服务的迁移：几份外部文档、十几个 PR、一份 baton、一份简报、三个跨 PR 的问题、
六件要去问人的事。今天这些散在 CLI 对话、桌面上的 HTML 和脑子里；Studio 只看得到其中的 Task 和 PR。

同时，captain 最常做的输入动作是「指着某个东西说话」——这正是 Here（右 ⌥ 听写、框选、「这/那」变成素材占位符）做的事；
最看重的理解动作是「持续问到懂」——这正是审查室（Review room）做的事。

所以：Studio 以 **Mission** 为最上层；Here 是往 Mission 里放东西的最快方式；审查室是 Mission 里每一样东西「问到懂」的地方；
其他用不到的功能收起或移除。

## 2. 目标 / 非目标 / 反目标

**目标**
- G1 打开 Studio 第一眼是 Missions：每个 Mission 一眼看到目标、完成条件进度、轮到你的事、在跑的事。
- G2 一个 Mission 把它的素材（文档、PR、baton、简报、框选截图）、Task、卡片、PR、要问的人、对话放在同一页。
- G3 Here 能把一句话和框选的素材直接送进「目前的 Mission」，「这/那」成为指向素材的链接。
- G3b **一口气载入**（captain 2026-12-14）：用 Here 一句话把素材资料夹、程式目录、多个网址一起组成一个 prompt，
  送到 Studio 后建立（或补充）一个 Mission，Mission 页照这个 prompt 载入这些资源。
- G4 Mission 里任何一样东西（PR、文档、baton、发现的问题）都能一键「问到懂」：打开它的审查室，接着上次的问答继续问。
- G5 侧栏从 13 项减到 Missions + 少数入口；用不到的功能从界面和代码中移除。

**非目标**
- Here 不并入 Studio，不改成 Studio 的一部分；Here 仍是可单独销售的 macOS app（见约束 C1）。
- 不改 workflow 引擎、卡片语义、Firstmate「只提议、不批准」的规则。
- 不做 Mission 之间的依赖图、甘特图、工时统计。
- 不做多人协作的 Mission（LAN/Peers 一并移除）。

**反目标**（做出来但这样就算失败）
- Mission 页变成又一个要手动维护的看板：素材和 PR 要 captain 一条条贴进去才有内容。
- 审查室被降级成 Mission 页里的一个小弹窗，失去「接着上次继续问」的连续性。
- Here 为了接 Studio 而带上 Crew Studio 品牌或依赖，导致不能单独卖。
- 砍功能时把 captain 还在用的东西砍掉（PR 跟进、Terminals、Task 即时页）。

## 3. 约束

- C1 Here 是独立商业产品（Developer ID 签名、不上 App Store）。与 Studio 的接口必须是一个通用的「本机目标」协议，
  Studio 只是实现它的其中一个目标；Here 端不出现 Crew Studio 字样以外的特判（现在 `Convo` 已把 Crew Studio 当成一个 app 名，保留这种程度）。
- C2 Studio 是 local-first、loopback + 认证会话（`src/csrf.ts`、`src/cli-grants.ts`）。Here 写入 Studio 不能开无认证端点。
- C3 已有数据（`~/.crew-studio/data` 里的 Task R-NNN、卡片、审查室、PR watch）不能丢；迁移后都要找得到。
- C4 Live board 从固定 release 跑（`scripts/live-release.ts`）；改动走 PR，分阶段合并。
- C5 界面三语（en / zh-TW / zh-CN，`T()`），沿用现有 tokens（`public/styles.css`）、IBM Plex、侧栏 | 主区 | 右侧 Firstmate 面板的版式。
- C6 Firstmate 只提议；只有 captain 批准 dispatch 卡才会开始 Task。不变。
- C7 「问到懂」不在后台自己跑：每次提问、每次重新产生页面都由 captain 发起。界面不显示 token 计费或花费（captain 2026-12-14：「我不要 token 计费，这没有意义」）。

## 4. 做法（已比较）

| | 做法 | 得到 | 代价 |
|---|---|---|---|
| **A（选定）** | Mission 当最上层容器，现有页面收进 Mission | 重心真正改变；能顺势砍功能；Here 有明确落点 | 改动面大，要迁移已有 Task |
| B | Mission 只是 Board 上的标签 / 筛选 | 最便宜 | 重心没变，砍不掉东西，Here 没地方落 |
| C | 另做「任务面」新 app，Studio 当后台引擎 | 最彻底 | 范围最大；与「任务面是通用工具、不挂 Studio」的定位冲突 |

captain 2026-12-14 选 A，并要求保留审查室、把「持续问到懂」当重点。

## 5. 设计

### 5.1 Mission 是什么

一个要做好几天的目标，captain 写目标和完成条件。字段：

| 字段 | 说明 |
|---|---|
| `id` | `M-NN` |
| `title` / `goal` | 一句话目标，例：「支付服务迁移：新旧路径并行跑一周无差异」 |
| `done` | 完成条件清单；每条手动勾，或挂一个证据链接（PR merged、指标截图） |
| `status` | active / paused / done |
| `materials[]` | 素材，见 5.3 |
| `tasks[]` | 挂在这里的 Task（R-NNN）；Firstmate 在这个 Mission 里提议的 Task 自动挂上 |
| `prs[]` | 关心的 PR；PR watch 只是这里的一个视图 |
| `asks[]` | 要去问的事：问谁、问什么、状态（未问 / 已问 / 有答案）、答案链接。只是追踪表：captain 手动改状态、贴答案链接；Studio 不自己去问、不轮询答案（设计者决定，v1） |
| `thread` | 这个 Mission 的对话（Firstmate），见 5.5 |

`goal` 字段沿用 `intent_capture` 已有的 `goal`（`src/tools.ts`），一个 intent 可以升级为 Mission。

### 5.2 信息架构

侧栏（新）：

```
Missions
  ● 支付服务迁移        2 轮到你
  ● 搜索 v2 上线         1 轮到你
  ○ Here 上架            暂停
  + 新 Mission
—
未归类                    （没有 Mission 的 Task / PR / 卡片）
Pull requests             （追踪到上线，完整保留）
Terminals
审查室                    （全部房间；Mission 里的房间也从素材行进入）
—
⚙ 设置：Workflows · Crew · Skills · Projects · Doctor · 语言 · 主题
```

现有页面的去向：

| 现在 | 之后 |
|---|---|
| Board | Missions 总览（每个 Mission 一行：目标、完成条件 x/y、轮到你、在跑） |
| Inbox | 每个 Mission 的「轮到你」；跨 Mission 的总数在侧栏 |
| Tasks、Task 即时页 | 留着；从 Mission 的「进行中」打开 |
| Pull requests | **完整保留，留在侧栏**（captain 2026-12-14：「PR 要保留追踪到上线的功能」）：审查 → QA 实测 / 部署去测 → 上线·等谁 → 一起上线 → 已上 production → 回滚／事故、上线 brief、部署单元。从 Mission 进来时默认筛到这个 Mission，「全部」仍可看 |
| Library | Mission 的「素材」；沿用现有 `ArtifactStore`，Mission 只存引用 |
| Review room | **留着，升级**（5.4） |
| Terminals | 留在侧栏（在 Mission 外也常用） |
| Firstmate | 右侧面板，按 Mission 切换上下文（5.5） |
| Workflows、Crew、Skills、Projects、Doctor | 收进设置 |
| Peers/LAN、skins、evals/改进/回顾、packs/pack genesis、文件整理、文档导出（m8）、手机配对（m25 remote）、咖啡示范 onboarding、issue 仲裁庭（court、issue triage/eval/fix） | 移除（5.7） |

### 5.3 Mission 页

```
┌──────────────────────────────────────────────────────────────┐
│ 支付服务迁移 · M-03                          active · 完成 2/5 │
│ 目标：新旧路径并行跑一周无差异                               │
├───────────────────────┬──────────────────────────────────────┤
│ 轮到你 (2)             │ 进行中                                │
│ · 重试上限要改吗？      │ · api#1201  没人审  ↗                 │
│ · F3 重复提交怎么处理   │ · R-231 对账脚本  在跑   ↗            │
├───────────────────────┴──────────────────────────────────────┤
│ 素材                                          问到懂 = 打开审查室 │
│ 📄 迁移方案草案            外部文档    已问 4 题 · 还没懂   [问] │
│ 🧭 baton：方案 vs PR        本机 HTML   已问 0 题          [问] │
│ 🖼 框选：对账只比五个字段   Here · 14:02                   [问] │
├──────────────────────────────────────────────────────────────┤
│ 要去问的事  @reviewer：#1202 挂哪个 issue？ 未问 · …            │
└──────────────────────────────────────────────────────────────┘
```

- 「进行中」里的 PR 显示它在上线流程的哪一站（审查中 / 等 QA / 部署去测 / 上线·等谁 / 已上 production），
  数据与 Pull requests 页同一份；点开进 Pull requests 页该 PR 的上线视图。完成条件可以挂「某 PR 已上 production」当证据，到站自动打勾。
- 素材种类：外部文档/网页链接、GitHub PR/文件、本机文件（baton、简报）、Here 框选（截图 + 读到的字 + 来源网址/app）、审查室。
- 每个素材显示「问到懂」状态：已问几题、captain 是否标了「懂了」。「懂了」只有 captain 能标。
- 素材来源（设计者建议，captain 未否决）：手动加、Here 送来、Task 产物自动挂上，以及两条自动「建议加入」——
  (1) PR watch 里 captain 开过 / 审过 / 被 @ 的 PR，提到 Mission 关键词或被 Mission 素材引用的；
  (2) Mission 绑定的本机文件夹（例：`~/Desktop/migration-notes`）里新增的 HTML / Markdown。
  建议项要 captain 点一下才加入。不扫描 Claude Code session 记录。
- 需要登录的外部文档（v1，设计者建议）：素材只存链接和标题；要「问到懂」时把内容贴上 / 上传到现有的文档审查室（DOC room）。
  不读 captain 的浏览器、不存第三方凭证；内容会送给导师模型，由 captain 每次发起。
- 「轮到你」= 归到这个 Mission 的所有待决卡片 + `asks[]` 里状态为「有答案」、captain 还没确认的。
- 卡片归属（设计者决定）：Task 卡跟 Task 走；PR 跟进卡（`c.follow`）跟着该 PR 所在的 Mission（PR 在多个 Mission 就都显示）；
  在某个 Mission 的 thread 里产生、还没有 Task 的 Firstmate dispatch 卡归该 Mission；其余进「未归类」。
  授权类卡片（GitHub/CLI grant、Here 首次授权）不属于任何 Mission，显示在 Missions 总览顶部和侧栏计数里。没有任何卡片会因为拿掉 Inbox 而从界面消失。

### 5.4 审查室：持续问到懂

审查室保留现有能力（PR / 仓库目录 / 提案文档 → baton 说明页 + 导师问答、导师模型选择、语音），在 Mission 里升级为一等公民：

- **任何素材都能开房**：PR、外部文档、本机 baton/简报、Here 框选、Mission 里列出的一个发现（如「F3 重复提交」）。
  一个素材对应一间房，第二次点「问」回到同一间，问答历史接着显示。
- **问答跟着 Mission**：房间的问答摘要回写到素材行（已问 N 题、最后一问），Firstmate 在这个 Mission 里能读到这些问答（只读），
  所以 captain 在对话里不用重讲一遍。
- **用 Here 问**：在审查室里按右 ⌥ 说「这个为什么只比五个字段」，同时框住说明页上的那个节点；Here 走通用的「送到输入框」路径，
  「这个」变成框选的截图 + 读到的字，一起送进导师输入框。不把框选对回说明页的 DOM 节点（设计者决定：截图 + 读到的字足够让导师知道指的是什么，
  且不需要 Studio 特判）。Studio 收到后把截图存成这间房的附件（不依赖 Here 的 24 小时 clips 目录）。
- **「懂了」是 captain 的判断**：房间里一个按钮「我懂了」，回写素材状态；没有自动判定。
- 每次提问由 captain 发起（C7）；不显示花费。
- **Skill 怎么用在审查室**（沿用现有「解释用…」机制，`src/domain/review-room.ts` 的 pages 版本）：
  - 房间的页面由一个 skill 做：baton（内建）、Studio 技能库里的，或 captain 自己的 skill（技能页从 `~/.claude/skills` 加入，例：html-slides、eli5）。
  - 房间左栏顶部一条「解释用 [skill ▾] · v1 baton · v2 slides · 重新产生一版…」：切版本、换 skill、带指示重做；每一版都留着（skill、指示），导师回答目前显示的那一版。
  - 「重新产生一版」：选 skill、写给 skill 的指示（以 captain 名义交给 skill，与素材分开）、可「存成这个 skill 的预设」、脚本在沙盒跑或只当文字，captain 确认后才跑（C7）。
  - **Mission 层的预设**（新）：每个 Mission 可设「审查室预设：skill + 指示」（例：baton · 繁中、证据连到 GitHub 行号），这个 Mission 新开的房间第一版照它做；已有房间不动。
  - 素材行显示已有的版本（`v1 baton` `v2 slides`），一眼看出哪份素材已经有简报版。
  - 技能库本身（加入 skill、各 skill 的预设指示）留在设置 › 技能。
- 已有的路线图（判断卡 → 拆 PR → Fix with your Agent）不变，按原顺序在审查室里继续做。

### 5.5 Firstmate 与 Mission

- 右侧面板标题显示当前 Mission；切 Mission 时对话切到那个 Mission 的 thread。
- Firstmate 的上下文 = Mission 的目标、完成条件、素材清单（含审查室问答摘要）、Task/PR 状态、asks。
- Firstmate 能提议：加素材、加 ask、开 Task（dispatch 卡）、改完成条件；都要 captain 点确认。
- 在 Missions 总览（不在某个 Mission 里）时，Firstmate 能帮忙「把这句话变成新 Mission」。

### 5.6 Here ↔ Studio

Here 侧（通用，不绑 Studio）：
- 「送到」清单新增一类目标：**本机目标服务**。任何在本机注册了目标描述（名称、能收的内容类型、本机地址）的 app 都会出现；Studio 是其中之一，显示为「Crew Studio · 支付服务迁移」。
- 送出的内容：一段文字，其中「这/那」占位符引用随附的素材；每个素材 = 截图（PNG）+ 读到的字 + 来源（网址或 app/窗口名）+ 时间。

Studio 侧：
- 本机注册自己的目标描述（路径/格式由 builder 定，见 §7），列出 active 的 Mission，每个 Mission 一个目标。
- 收到后：素材写进该 Mission 的 `materials[]`；文字进该 Mission 的 thread，「这/那」渲染成指向素材的链接。
- 认证：沿用 Studio 的本机授权（C2），Here 第一次送时在 Studio 里弹一张授权卡，captain 批准后发一个只能写 Mission 素材/消息的 token。

现有路径保留：Here 仍能把文字贴进浏览器里的 Firstmate 输入框（`Convo` 的 Crew Studio 窗口匹配）。

**一口气载入（资源 prompt）**

captain 说：「把这个资料夹、这个程式目录、还有这三个网址，做成支付服务迁移的 Mission」，说的同时指着 Finder 里的资料夹、
终端机或编辑器、浏览器里的三个分页（或框住它们）。

Here 侧（通用）：
- 「这/那」除了截图 + 读到的字，还能解析成**资源引用**：Finder 项目 → 本机路径；终端机 / 编辑器 → 工作目录（是 git 仓库就带上 remote）；
  浏览器分页 → 网址。一个「这三个网址」可以对应多次指向或一次框住多个分页，每个分页一条。
- 产出一个**资源 prompt**：一句话 + 资源清单（种类、路径或网址、标题、来源 app），填写面板里可以逐条删改后再送。
  这个格式是通用的，任何本机目标都能收（Studio 只是其一）；没有本机目标时，复制成纯文字 prompt 贴到任何 agent。

Studio 侧：
- 收到资源 prompt 后，在 Firstmate 里生成一张「建立 Mission」提议卡：标题、目标、完成条件草稿 + 资源清单；captain 确认后才建立
  （或选「加到现有 Mission」）。
- Mission 页逐条载入资源，每条显示载入状态：
  - 资料夹 → 绑定为 Mission 的监看资料夹；已有的 HTML / Markdown 列为「建议加入」。
  - 程式目录 → 一条代码素材；「问到懂」时开成审查室的目录（DIR）房间；是 git 仓库时，这个仓库的 PR 进入 PR 建议来源。
  - GitHub PR 网址 → 加进 `prs[]`，追踪到上线。
  - 需要登录的文档 / 一般网址 → 链接素材（v1 只存链接和标题，见 5.3）。
- 载入失败（路径不存在、网址打不开、仓库没注册）在那一条上显示原因，不影响其他条。

### 5.7 移除清单

分两步：第一步从界面拿掉（侧栏、设置、路由），代码留一个 release；第二步删代码、删测试、删数据目录读取。

| 移除 | 代码（主要） | 理由 |
|---|---|---|
| Peers / LAN | `public/lan.js`、`src/lan/*` | 单人使用，没有板对板协作 |
| skins | `public/skins.js`、`skins/*` | 另一套 UI，和 Mission 方向重复 |
| evals / 改进 / 回顾 | `public/m6.js`、`src/evals.ts`、`improve.ts`、`retro.ts` | 低使用 |
| packs / pack genesis | `public/m7.js`、`pack-genesis.js`、`src/packs.ts`、`pack-genesis.ts` | 低使用 |
| 文件整理 | `src/fileorg.ts` | 与 Mission 无关的示范 workflow |
| 文档导出 | `public/m8.js`、`src/docpdf.ts`、`docrender.ts` | 低使用 |
| 手机配对 | `public/m25.js` 的 remote 部分、`src/remote/` | 低使用 |
| 咖啡示范 onboarding | `src/domain/coffee-kit.ts`（只删示范；`src/media-library.ts` 保留——Library/`src/m3.ts`、生成图片、影片任务都依赖它） | 新手流程改为「建第一个 Mission」 |
| issue 仲裁庭 / triage | `public/court.js`、`issues.js`、`src/issue-*.ts` | 低使用 |
| Inbox 页 | `#/inbox` 路由 | 并入「轮到你」 |

保留但收进设置：Workflows、Crew、Skills、Projects（注册仓库仍是 coding workflow 需要的）、Doctor。

### 5.8 迁移

- 已有 Task、卡片、PR watch、审查室全部进「未归类」，不自动猜归属。
- Missions 总览顶上一行：「未归类有 N 个 Task、M 个 PR，拖进 Mission 或让 Firstmate 提议归类」。Firstmate 的归类提议要 captain 逐条确认。
- 审查室房间 id 不变；挂进 Mission 只是加引用。

### 5.9 分阶段

1. Mission 数据与 Missions 总览、Mission 页（素材、进行中、轮到你、asks），未归类。
2. 审查室接 Mission（任何素材开房、问答摘要回写、「我懂了」）。
3. Firstmate 按 Mission 切上下文。
4. Here 本机目标协议与资源 prompt（Here 与 Studio 两边）。
5. 移除清单第一步（拿掉界面），一个 release 后第二步（删代码）。

### 5.10 交互原则（2026-12-14，v3 原型；designer + reviewer 达成共识）

captain 对 v1 的反馈：「功能上看起来 ok，但操作 UI 太生硬太复杂，要活泼一点」。v2 把东西藏起来但没变简单；v3 是 designer 与 reviewer 审过 v2 后的共识：

- **轮到你 = 清单，不是叠卡**：全部可见，第一张展开、其余一行；每张标出真实种类（派工 / 计划 / 合并 / 验收 / PR 跟进 / 问人有答案 / 提议（Firstmate））。
  按钮用这张卡自己的选项（合并卡：合并 · 要求修改 · 不合并关闭），下面一行写「按下去会：…」。通用按钮只有「先问到懂」和「晚点」（移到底部变灰，仍计数）。
  判完原地收成一行「✓ … · 复原」，不飞出。单向门（合并、关闭）要第二次确认，在审查室里的卡片栏也一样。
- **设计问题是「提议（Firstmate）」**，不是 Studio 卡片种类：按下去只会让 Firstmate 起草一张派工卡给 captain 批（还没开工），守住 C6。
- **完成条件 = 可勾选的 chip**（无先后），挂了证据的到站自动打勾。
- **素材 = 列表**：图标 · 标题 · 来源 · 「已问 N 题 · 还没懂 · 最后一问：…」/「✓ 懂了」；整列可点，进它自己的审查室，问答保留。
- **审查室**：进房时 Firstmate 面板收起，导师占右栏。不显示花费。
- **PR**：每列显示站别名称和在等谁（例：上线 · 等发布负责人），有回滚；需要你动的排前、上色；首页卡片只列非零的类别（「2 要修改 · 2 没人 review」），全为零写「PR 都在走」。
- **Here 资源 prompt**：HUD 逐条列出资源（路径/网址、来源 app），可逐条 ✕；送到 Studio 后「建立 Mission / 加到现有」两个都可用；失败的那条在 Mission 上显示原因和修复按钮（例：仓库未注册 → 注册）。授权在总览顶部，写明 token 范围。
- **动效**：只留有意义的——素材载入飞入、判完收合、「懂了」小烟火；不做无限循环。emoji 只用作每个 Mission 的标记。
- 原型：`~/Desktop/mission-prototype/index.html`（v3），`v1.html`、`v2.html` 留作对照。

## 6. Prototype

可点的静态 HTML，用 Studio 真实 tokens（`public/styles.css`）、IBM Plex、侧栏 | 主区 | Firstmate 面板版式，内容用示意资料：

- Missions 总览（含未归类提示）
- Mission 页（轮到你、进行中、素材 + 问到懂状态、要去问的事）
- 点素材「问」→ 审查室（说明页 + 导师问答历史 + 模拟 Here：右 ⌥ 说话、框住节点、「这个」变链接）
- 模拟 Here 一口气载入：一句话 + 资料夹 + 程式目录 + 三个网址 → 资源 prompt → 授权卡 → 建立 Mission → 逐条载入
- 模拟 Here 把一张框选送进审查室的导师输入框
- 设置里收起来的 Workflows/Crew/Skills/Projects/Doctor

位置：`~/Desktop/mission-prototype/index.html`（本机，不发布）。

## 7. 留给 builder 的

- Mission 存储格式与位置（沿用 data 目录的 jsonl/json 惯例即可）。
- 本机目标服务的注册方式（例如固定目录下的描述文件 + loopback 端口），只要满足 C1、C2。
- Firstmate 每个 Mission 一个 session，还是同一 session 换上下文 —— 以不让对话串台、能恢复为准。
- 审查室问答摘要的格式与长度。
- 「未归类」里 Firstmate 归类提议的触发时机。
