# 在 Mission 里开任务 · 设计

状态：captain 2026-12-16 要求，并补充「包含沙盒，我们做了很久的那些 workflow 机制」。上层设计：`2026-12-14-mission-centered-studio-design.md` §5.1（`tasks[]`：Firstmate 在这个 Mission 里提议的 Task 自动挂上）、§5.5；前一步：`2026-12-16-mission-from-document-design.md`。

## 1. 为什么

Mission 现在从文件开始，但页面上没有地方开工。今天的做法是：
1. 去 Workflows 或 Runs 开一个 Task；
2. Task 落进「未归档」；
3. 再手动把它连到 Mission。

captain 要的是在 Mission 页直接开工，并且这条路必须是**同一套** workflow 机制：
- workflow 目录与版本；
- 输入参数校验；
- 已登录项目；
- 船员（staffing）确认与 Claude 验证；
- staffed start guard；
- round 沙盒、gates、CI 等待、merge 授权。

不能另开一条绕过它们的捷径。

## 2. 目标 / 非目标

- G1 Mission 页「进行中」区块加一个「开任务 / Start a task」按钮。
- G2 开任务走现有的 `POST /api/wruns`。跟 `#/runs` 的开始表单、Workflows 页的「开始一个任务」完全同一条路，包括 `staffing_confirmation_required` 的确认对话（`startOwnRun`、`staffingConfirm`），以及 `startInputs` 的参数表单。
- G3 brief 预填自 Mission：
  - 标题；
  - 目标；
  - 未勾的完成条件；
  - 素材清单（来源文件、链接、PR）。

  captain 可以改，再加一句这次要做的事。
- G4 Task 一开成就挂在这个 Mission 上，**由服务器在同一个请求里挂**，不经过「未归档」，页面断线也不会漏挂。
- G5 Mission 页的 Task 行跟现在一样显示状态与「等你」，点进去是 `#/run/<id>`。
- 非目标：
  - 不新增任何 workflow，也不改 workflow 的执行、沙盒、gate；
  - 不让 Firstmate 自动开工（§5.5 的提议仍要 captain 点确认，属后续阶段）；
  - 不把素材文件复制进沙盒：素材以路径和链接写在 brief 里，agent 能不能读，照它的 workflow 和沙盒规则。

## 3. 做法

- **服务器**：`POST /api/wruns` 多接受一个顶层字段 `mission: "M-NN"`。
  - 校验：Mission 存在，且状态是 active 或 paused。不合格回 409 `mission_unavailable`，并且在分配 Task **之前**就拒绝。
  - Task 成功开出来后，同一个 handler 调用注入的 `onStarted(runId, missionId)`。这个回调由 `server.ts` 接到 `missionRoutes.store.update`，把 Task id 加进 `tasks[]`。
  - 挂失败（例如 Mission 刚被删）不影响 Task 本身，回应里带 `missionLinked: false`。
  - `mission` 不进 `params`（`_` 开头的参数是 Studio 自己的钉选，这里也不放）。
  - `/api/tasks` 是 `/api/wruns` 的别名，同样生效。
- **页面**（`public/missions.js`）：
  - 「开任务」打开一个在页面内的面板，不用浏览器对话框：
    - workflow 选单：只列 `selectable` 且没有 held 的，资料源与 `#/runs` 相同（`/api/wf`）；
    - 选了 workflow 之后，用 runtime 的 `startInputs` 与 `startParamInputs` 画参数（含项目选择）；
    - brief 文本框，按 G3 预填；
    - 「开始」。
  - 开始键调用 runtime 的 `startOwnRun({ workflow, version, title, text, params, mission })`。staffing 确认照原样弹出。
  - 成功后刷新 Mission 页，新 Task 出现在「进行中」；按住 ⌘ 点则打开 `#/run/<id>`。
  - 需要从 `public/runtime.js` 暴露的东西，放在 `window.crewStart = { startInputs, startOwnRun, selectableWorkflows }` 这样一个小接口上。不复制逻辑。
- 手机不显示按钮，与其他写入一致。

## 4. 验证

- 路由：
  - 带 `mission` 开一个 card-only 或 stub 的 workflow：Task 出现在 Mission 的 `tasks[]`，不出现在 unfiled；
  - 不存在的或已完成的 Mission 回 409，而且没有分配 Task id；
  - 不带 `mission` 时行为不变；
  - `/api/tasks` 别名一样生效。
- staffing：一个需要 staffing 的 workflow 带 `mission` 时，第一次回 `staffing_confirmation_required`，确认后才开、才挂。与不带 `mission` 时同一条路，用现有的 fixture 证明。
- UI（`tests/missions-ui.mjs`）：
  1. Mission 页「开任务」→ 选 workflow → 预填的 brief 含 Mission 目标与完成条件 → 开始；
  2. 新 Task 出现在「进行中」，「未归档」数量不变；
  3. 手机没有按钮；
  4. 390 px 无横向卷动，light/dark 无错误。
- 真机：在 live 资料的复本上，用一个真的 coding workflow（stub 供应商即可，不真的花钱），从 Mission 开一次，确认走过 staffing 确认与 round 沙盒，在 PR 里写明。
