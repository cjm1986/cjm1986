# AutoAtlas 双重打包检测 v1.0（免费）

检测 Cocos Creator **自动图集（.pac）成员在构建后是否仍保留原图 / 原纹理**——也就是同一张图被打包两次。
离线、只读：不联网、不改工程、不改构建产物，只写报告目录。

> 已实测：Creator **3.8.8** / macOS / 微信小游戏（md5Cache 开/关）与 Web Mobile 构建；8 类场景 + 3 个对照工程。
> 其它 3.x 版本按同一构建格式解析，格式无法确认时会降级证据并在报告中说明。

## 能告诉你什么

| 结论 | 含义 | 证据 |
|---|---|---|
| 冗余原图（无引用） | 原图进了构建但构建内没有任何资源引用它（3.8.8 已知问题，论坛 174563） | A |
| 组件直接引用原纹理 | 某个组件（如 MotionStreak._texture、材质）引用了碎图的 Texture2D/ImageAsset，**定位到 场景/预制体 › 节点路径 › 组件.字段** | A |
| Bundle 保留原图 | Bundle 内图集未勾选剔除选项 / 勾选了仍被保留 / 脚本按路径加载（给出文件:行号） | A（存在）/ B（原因） |

- 每项给出多占字节（按物理文件去重；小游戏单列主包字节）、构建内残留文件、修复计划。**只给计划，不自动修改。**
- 不报告跨 Bundle 重复、未使用资源等——那些在「包体医生」。

## 命令行

```bash
node bin/autoatlas.js -p <工程目录> -b <工程>/build/wechatgame
node bin/autoatlas.js diff 修复前/report.json 修复后/report.json -o diff/
```

输出：`autoatlas-report/report.json`（机器可读，schemaVersion 1）、`report.md`（完整）、`report.forum.md`（**已脱敏**：文件名/目录/节点名/脚本名/uuid 替换为编号，可直接贴论坛求助）。

CI 门禁（退出码 0 通过 / 1 错误 / 2 未通过）：

```bash
node bin/autoatlas.js -p . -b build/wechatgame --fail-over 0 --scope main
node bin/autoatlas.js -p . -b build/wechatgame --baseline baseline/report.json --fail-on-new
```

忽略清单 `autoatlas.ignore.json`（放工程根目录或 `--ignore` 指定），每项必须写理由，可设到期：

```json
{ "ignore": [ { "image": "assets/resources/icons/", "reason": "运行时按路径加载 Texture2D", "until": "2027-01-01" } ] }
```

只给构建目录（不给工程）也能检测，但无法定位节点、无法读取图集剔除选项。

## Creator 扩展

`sh tools/pack-ext.sh` 生成 `dist/autoatlas`，复制到工程 `extensions/` 并在扩展管理器启用：

- 菜单「扩展 › AutoAtlas 双重打包检测」：检测最近一次构建 / 只检查图集配置 / 结果面板（可一键在资源管理器定位原图）。
- 构建面板可选项「AutoAtlas：构建后检测双重打包」：**默认关闭**；勾选后构建结束自动检测，只打印与写报告，**绝不让构建失败**。

## 修复后请重新构建再跑一次

不要手工删除构建目录里的文件（可能被按路径加载）。按报告的修复计划改工程 → 重新构建 → `diff` 对比。
