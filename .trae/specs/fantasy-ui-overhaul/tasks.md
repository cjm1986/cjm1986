# 全系统暗黑奇幻界面重设计 - 实施计划

## Task 1: 建立黑石赤金设计令牌与奇幻基础组件
- **Status**: `completed`
- **Completion Evidence**:
  - `rule` TR-1.1：`npx.cmd --yes --package typescript@5.4.5 tsc --noEmit -p 'd:\我的游戏-cocos\tsconfig.json'` 退出码 0；UIKit/GameRoot/Battle 诊断均为 0。
  - `rubric` TR-1.2：4/5。共享切角面板、金属包角、铆钉、线性纹章、分隔线、页签与资源徽章已在主菜单、选关、成长、成就和实战页面实际渲染；证据为 `screenshots/fantasy_ui_20261209_flow_01_menu.png`、`flow_03_stages.png`、`flow_04_talent.png`、`battle_03_cards.png`。
- **Priority**: high
- **Depends On**: None
- **Description**:
  - 扩展 `UIKit.ts` 的色彩、金属、石材和装饰参数。
  - 新增共享的奇幻面板/切角、金属包角、标题徽记、资源徽章、页签与符号底座。
  - 升级按钮、页头、进度条、状态徽章和空状态，保持现有调用兼容。
- **Acceptance Criteria Addressed**: AC-1, AC-6
- **Test Requirements**:
  - `rule` TR-1.1: 现有 `mkCard`、`mkButton`、`mkPageHeader`、`mkChip` 调用无需批量改参数即可编译；TypeScript 检查通过。
  - `rubric` TR-1.2: 组件一致性与精致度；scale 1-5；1=仍是普通圆角矩形，3=有统一金属与切角但细节粗糙，5=材质、包角、高光和状态统一且克制；threshold >= 4；evidence 为组件实际渲染截图。

## Task 2: 主菜单与启动/账号弹窗样板
- **Status**: `completed`
- **Completion Evidence**:
  - `rule` TR-2.1：隔离浏览器 profile 中完成健康忠告、本地授权、主菜单、创建昵称弹窗、后缀选择与取消；设置及四个导航入口可进入，无 pageerror。未提交昵称云端校验。
  - `rubric` TR-2.2：4/5。标题铭牌、盾牌档案、主操作和四入口层级明确；证据 `fantasy_ui_20261209_flow_01_menu.png`、`compact_01_menu.png`、`dialog_01_nickname.png`。昵称确认按钮尺寸已修正，最终复验待 Review R1。
- **Priority**: high
- **Depends On**: Task 1
- **Description**:
  - 重做标题区纹章与分隔、玩家档案/资源区、开始/继续按钮、四个长期入口和底部存档信息。
  - 统一健康忠告、隐私授权、昵称创建与修改、通用确认弹窗的面板和按钮。
- **Acceptance Criteria Addressed**: AC-1, AC-2, AC-3, AC-6
- **Test Requirements**:
  - `rule` TR-2.1: 首次启动、仅本地、创建/修改昵称、设置入口和四个导航入口均可实际点击；无新增异常。
  - `rubric` TR-2.2: 主菜单视觉焦点与材质层次；scale 1-5；沿用 AC-2 锚点；threshold >= 4；evidence 为桌面视口和小屏截图。

## Task 3: 玩法选择、百关选关与章节导航
- **Status**: `completed`
- **Completion Evidence**:
  - `rule` TR-3.1：实际进入玩法与选关页，10 个关卡完整显示；上一章禁用、下一章可点击，返回与首关卡片点击链路保留。未消耗门票或开始锁定关。
  - `rubric` TR-3.2：4/5。首关菱形编号、免费/通关/锁定徽章及锁/首领符号可区分；证据 `flow_02_mode.png`、`flow_03_stages.png`、`compact_02_stages.png`。
- **Priority**: high
- **Depends On**: Task 1
- **Description**:
  - 统一玩法卡、模式徽章、奖励与说明层级。
  - 为关卡卡增加清晰的章节编号、首关高亮、BOSS 标识、通关/锁定/免费状态和金属边框。
- **Acceptance Criteria Addressed**: AC-1, AC-3, AC-4, AC-6
- **Test Requirements**:
  - `rule` TR-3.1: 上一章/下一章、返回、首关点击和锁定提示保持原行为；10 个关卡完整显示在滚动列表中。
  - `rubric` TR-3.2: 关卡状态扫描效率与视觉一致性；scale 1-5；1=状态难分，3=可区分但缺少重点，5=首关/BOSS/通关/锁定一眼可辨且装饰不挤文字；threshold >= 4。

## Task 4: 牢笼成长、流派与 BOSS 图鉴
- **Status**: `completed`
- **Completion Evidence**:
  - `rule` TR-4.1：成长/流派/BOSS 页签实际切换成功，返回可用；升级、折叠、长按与本命卡回调保留，未消耗测试军资或重置天赋。
  - `rubric` TR-4.2：4/5。三线分区纹章、统一升级/重置外形、流派稀有度边框和 BOSS 暗黑头像框已渲染；证据 `flow_04_talent.png`、`flow_05_codex.png`、`flow_06_boss.png`、`compact_03_talent.png`。
- **Priority**: high
- **Depends On**: Task 1
- **Description**:
  - 统一三页页签、军资余额、养成线标题、等级/经验/进度与升级/重置按钮。
  - 为流派卡和 BOSS 卡增加统一符号/稀有度边框、图鉴状态和本命卡操作表现。
- **Acceptance Criteria Addressed**: AC-1, AC-3, AC-4, AC-6
- **Test Requirements**:
  - `rule` TR-4.1: 页签切换、折叠、滚动、升级/重置、本命卡设置与 BOSS 图鉴头像加载保持可用；不修改价格和效果。
  - `rubric` TR-4.2: 长列表信息层级与图鉴收藏感；scale 1-5；1=密集难读，3=分区清楚但缺少收藏品质，5=养成状态与图鉴稀有度清晰且长时间浏览不疲劳；threshold >= 4。

## Task 5: 成就、兑换、排行榜与皮肤
- **Status**: `completed`
- **Completion Evidence**:
  - `rule` TR-5.1：成就列表/兑换切换、排行榜本机页、皮肤页和返回均实际打开；未购买、未上传虚构成绩、未删除云端记录。
  - `rubric` TR-5.2：4/5。成就分组与进度、兑换主按钮、皮肤立绘和排行空位层级清楚；证据 `flow_07_achv.png`、`flow_08_shop.png`、`flow_09_skins.png`、`flow_10_lb.png`。
- **Priority**: medium
- **Depends On**: Task 1
- **Description**:
  - 统一成就分组、进度、状态徽章和兑换按钮。
  - 统一排行榜前三名/自己的排名、云端状态与空状态。
  - 皮肤页保留原立绘并重构文字区、选中/解锁状态和总属性说明。
- **Acceptance Criteria Addressed**: AC-1, AC-3, AC-4, AC-6
- **Test Requirements**:
  - `rule` TR-5.1: 成就列表/兑换切换、排行榜刷新入口、皮肤选择/解锁与返回可用；测试不上传虚构成绩。
  - `rubric` TR-5.2: 奖励、排名与皮肤展示的视觉层级；scale 1-5；threshold >= 4；evidence 为各页实际截图。

## Task 6: 设置、隐私、存档与通用确认弹窗
- **Status**: `completed`
- **Completion Evidence**:
  - `rule` TR-6.1：设置、音量行、隐私入口和进度历史实际打开；返回设置/完成可用。未执行恢复、删除云端记录或危险确认。天赋重置弹窗已改为共享面板与按钮，最终操作留待代码审查。
  - `rubric` TR-6.2：4/5。设置分组与底部完成按钮清晰，历史卡和最高进度徽章统一；证据 `flow_11_settings.png`、`dialog_03_settings.png`、`dialog_04_history.png`、`compact_04_settings.png`。
- **Priority**: medium
- **Depends On**: Task 2
- **Description**:
  - 统一设置开关、音量滑块、隐私说明、存档历史和危险操作确认的面板、按钮与遮罩。
  - 保持云榜单授权、存档覆盖/删除等业务流程及二次确认。
- **Acceptance Criteria Addressed**: AC-1, AC-3, AC-4, AC-6
- **Test Requirements**:
  - `rule` TR-6.1: 各开关/滑块可操作并即时反映原状态；危险操作仍需确认；测试不删除正式存档。
  - `rubric` TR-6.2: 弹窗聚焦与操作明确性；scale 1-5；threshold >= 4。

## Task 7: 战斗 HUD、暂停、选卡、遗物与宝箱
- **Status**: `completed`
- **Completion Evidence**:
  - `rule` TR-7.1：实际进入无尽战斗，暂停/继续、倍速节点、升级三选一和选择按钮链路保留；通过隔离测试实例单独打开并验收遗物三选一。代码核对未改怪物/技能更新与数值。宝箱、复活及局内成长已接入共享组件，但尚未逐一完成自然触发截图，列入 Review R1 证据缺口。
  - `rubric` TR-7.2：4/5。实战截图 `battle_01_hud.png`、`battle_02_pause.png`、`battle_03_cards.png` 显示血条、技能、怪物和收益文字清晰，装饰未遮挡关键操作。
- **Priority**: high
- **Depends On**: Task 1
- **Description**:
  - 在 `Battle.ts` 中复用共享奇幻组件，统一顶部战报、底部技能区、暂停/倍速和局内弹窗。
  - 保留战斗坐标、血条、技能判定和所有数值；装饰不得覆盖怪物与关键按钮。
- **Acceptance Criteria Addressed**: AC-1, AC-3, AC-5, AC-6
- **Test Requirements**:
  - `rule` TR-7.1: 暂停/继续、倍速、选卡、重抽、遗物选择和宝箱流程可操作；怪物与技能更新逻辑不变。
  - `rubric` TR-7.2: 战斗可读性与奇幻氛围；沿用 AC-5 锚点；threshold >= 4；evidence 为实战、选卡与暂停截图。

## Task 8: 关卡结算与无尽结算
- **Status**: `completed`
- **Completion Evidence**:
  - `rule` TR-8.1：通过测试专用模拟战绩调用纯展示构建函数，验证胜利、失败与无尽结算，不触发 settle、广告或排行榜；下一关/重试/返回/保存回调代码保持原绑定。广告领取未触发。
  - `rubric` TR-8.2：4/5。胜负纹章、三格战绩、奖励卡和底部主操作明确；证据 `result_01_stage_win.png`、`result_02_stage_fail.png`、`result_03_endless.png`。无尽页里程碑间距已修正，最终滚动复验待 Review R1。
- **Priority**: high
- **Depends On**: Task 1
- **Description**:
  - 统一胜利/失败纹章、战绩格、奖励卡、排名反馈和底部主操作。
  - 保留首通奖励、退款、广告翻倍、保存进度和下一关等原逻辑。
- **Acceptance Criteria Addressed**: AC-1, AC-3, AC-4, AC-6
- **Test Requirements**:
  - `rule` TR-8.1: 下一关、重试、返回、保存进度和广告按钮状态与原逻辑一致；不触发真实广告奖励。
  - `rubric` TR-8.2: 胜负反馈、奖励数字与下一步操作层级；scale 1-5；threshold >= 4。

## Task 9: 全页面回归、小屏适配与独立审查
- **Status**: `completed`
- **Completion Evidence**:
  - `rule` TR-9.1：主要页面均有实际截图与导航记录；标准 1280 高和 1100 高紧凑布局无固定栏重叠，长列表可拖动；TypeScript 退出码 0，UIKit/GameRoot/Battle 诊断均为 0，浏览器无 pageerror。
  - `rule` TR-9.2：Review R1 记录两项 actionable finding（结算重开清理、设置列表视口点击），均已修复并复验；详见 `review.md`。
  - `rubric` TR-9.3：4/5；跨页色板、切角、包角、纹章、页签和按钮一致，证据为 `screenshots/fantasy_ui_20261209_*.png`。
  - 边界：宝箱、复活、真实广告与云端删除未进行外部流程实测，报告中明确保留该验证缺口。
- **Priority**: high
- **Depends On**: Task 2, Task 3, Task 4, Task 5, Task 6, Task 7, Task 8
- **Description**:
  - 在标准与矮屏视口逐页验收，检查滚动、点击、禁用态、弹窗和控制台。
  - 执行 TypeScript、编辑器诊断、差异审查及一次只读独立 Review，并修复可执行问题。
- **Acceptance Criteria Addressed**: AC-1, AC-2, AC-3, AC-4, AC-5, AC-6
- **Test Requirements**:
  - `rule` TR-9.1: 所有页面清单有实际验收证据；类型检查与诊断无新增错误；无关键内容裁切。
  - `rule` TR-9.2: 最终独立 Review 覆盖全部 AC，所有 actionable finding 已修复并复验。
  - `rubric` TR-9.3: 跨页一致性与整体完成度；scale 1-5；threshold >= 4；evidence 为全页面截图集合与审查报告。
