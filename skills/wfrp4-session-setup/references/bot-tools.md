# 跑团棋盘工具

## 确认席位和阶段

- 在「小游戏 → 跑团棋盘」中创建候场时，可以选本地 Bot 担任 GM。Bot 和创建候场的浏览器共用这一个 GM 席位，浏览器继续管理开局、结束和席位分配。
- 人类 GM 也可以在候场中加入本地 Bot 作为玩家，并将玩家角色分给它。开团后，席位与角色归属锁定。未登记席位的 Bot 只能读取旁观状态。玩家 Bot 可以读取所见棋盘，在正式开团后移动自己名下的玩家角色、调整其资源当前值和属性临时修正，以及发起掷骰。
- GM Bot 可布置地图、角色与资源上限，按确认的桌规执行用户要求的掷骰。Bot 不能自行入席、改变其他成员身份、重新分配角色、开局、结束或删除角色。这些席位和会话操作由 WebUI 处理。只在用户请求行动或确认判定时调用写工具，抛骰结果以棋盘返回为准。

## 读取当前状态

`mini_game_tabletop_rules` 的 `part` 可选 `skill`、`setup`、`bot` 或 `starter`，分别读取技能入口、交接与布团格式、这份工具说明和《莫尔的账》第四版入门速查。其他模组按交接材料和本桌规则核对。

| `mini_game_tabletop_state` 参数 | 用途 |
| --- | --- |
| `{}` 或 `{"view":"overview"}` | 读当前 `revision`、角色与席位、活动地图、棋子摘要和近期掷骰 |
| `{"view":"board","region":{"x":0,"y":0,"width":8,"height":6}}` | 读指定区域的地形。需要全盘时省略 `region`。地形为稀疏数据，缺省格是平地 |
| `{"view":"actor","actorId":"角色 ID"}` | 核对一个可见角色的完整属性、资源和临时修正 |
| `{"view":"gm"}` | 当前地图的私有城主帷幕。仅在 Bot 已登记为 GM 时读取 |

用结果里的 ID 区分同名地图或角色。`x` 和 `y` 都从零开始。棋盘页面显示的列和行从一开始。

## 提交棋盘操作

调用 `mini_game_tabletop_act` 时，将上次读到的 `revision` 和一个 `action` 对象一起提交。成功后继续使用返回的最新版本。如果出现 `conflict`，先核对回执里的最新状态，按需补读当前地图或角色，再判断是否重试。修改资源和掷骰尤其需要确认动作尚未发生，避免重复应用。席位不可用或操作越权时，交给有权限的成员处理。

| `action.type` | `action` 中的其他字段 |
| --- | --- |
| `createMap` | `name`、`kind` 为 `route`、`temporary` 或 `backup`，可带 `width`、`height`。新地图会立即成为活动地图 |
| `switchMap`、`renameMap`、`reorderMap` | 地图 `id`。重命名加 `name`，排序加 `direction`，取 `-1` 或 `1` |
| `cloneMap` | 原地图 `id`、备份 `name`。复制尺寸、地形和棋子摆位，当前地图继续打开 |
| `importMap` | `map` 为场景地图 JSON 对象。可加 `activate:true` 立即切入；回执给 `importedMapId` |
| `saveGmScreen` | 可带地图 `id`，省略时编辑当前地图。`gmScreen` 用 `scene`、`branches`、`reminders` 三个文本字段 |
| `resize`、`paint` | 改尺寸给 `width`、`height`。涂地形给 `terrain` 和 `cells`，每格为 `{x,y}`，`plain` 可擦除地形 |
| `move` | 角色 `id`、`position` 为 `{x,y}`，或用 `null` 撤下棋子 |
| `saveActor`、`importActors` | 单个角色用 `actor`，编辑已有角色时另带角色 `id`，先读齐要保留的基础属性。批量导入用 `actors`，为追加操作 |
| `updateActorStats` | 角色 `id`，可带 `meters` 或 `modifiers`。玩家资源仅设置当前值，GM 可设上限。`modifiers` 是与角色属性顺序及长度一致的完整临时修正数组 |
| `random` | 骰子用 `kind: "dice"`、`sides`、`count`、`modifier`。硬币用 `kind: "coin"`。猜拳用 `kind: "rps"` 和 `move` 为石头、剪刀或布 |

先读取角色，再计算变化后的绝对值。例如生命值 12 扣 3，应给 `{"type":"updateActorStats","id":"角色 ID","meters":{"hp":{"current":9}}}`。临时修正时保留同一角色的其他临时修正，另行核对基础属性。缩小地图前确认越界地形和棋子会从该地图移除。

切换到新场景后，GM 可按需读取帷幕。只向玩家叙述已触发的公开内容，私有分支和主持提醒保留在 GM 上下文。
