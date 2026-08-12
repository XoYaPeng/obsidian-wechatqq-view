# Chat View QQ · 微信增强版 (obsidian-wechatqq-view)

把 **QQ / 微信 / Telegram** 等平台的聊天记录直接复制粘贴到代码块里，一键渲染成聊天气泡界面的 Obsidian 插件。

> An Obsidian plugin that turns copied chat logs (QQ / WeChat / Telegram / WebVTT) into elegant chat-bubble UI.
> 本仓库是 [LincZero/obsidian-chat-view-qq](https://github.com/LincZero/obsidian-chat-view-qq) 的二次开发版本；后者又魔改自 [adifyr/obsidian-chat-view](https://github.com/adifyr/obsidian-chat-view)。详见文末 [致谢](#致谢--acknowledgments)。

中文 | [上游文档 README_zh](./README_zh.md) | [更多示例 demo.md](./demo.md)

==本插件仅用于方便记录聊天记录，请勿用于伪造聊天记录或任何不良用途。==

## 支持的格式

- **QQ**（NT 版 / 旧版）
- **微信**（Windows 旧版 `昵称:`、Mac `昵称 2022/11/17 21:07`、**新版两行表头** ← 本版本新增）
- **Telegram**（Windows & Mac）
- **WebVTT**、原版 `chat` 格式

## 本版本（微信增强版）相比上游的改进

- ✅ **支持微信新版复制格式**：发送者独占一行 + `2026年08月09日 14:58` 日期行 + 内容，带不带结尾冒号都兼容；`chat` 代码块也能自动识别。
- ✅ **微信表情转 Emoji**：`[捂脸] [皱眉] [裂开] [委屈]` 等自动渲染成对应 Unicode emoji，未收录的保留原 `[xxx]` 文本。
- ✅ **文件 / 媒体卡片**：`[文件] xxx.docx`、`[图片]`、`[视频]`、`[语音]` 等渲染成小卡片；媒体类只显示类型，不再显示内部的 `.dat` 缓存名。
- ✅ **粘贴图片自动补位**：微信「多选整段」复制会丢图（属系统剪贴板限制）。对**单张图**，可在代码块处 `Ctrl+V`（实时预览）或**右键「粘贴图片到此聊天」**（阅读视图），插件会自动把图片存进库，并替换从上到下第一个未填的 `[图片]` 占位。多张图按顺序连续粘贴即可。
- ✅ **图片大小可调**：设置里「聊天图片最大宽度」实时生效；单张图可用 `![[图片|300]]` 或 `![[图片|300x200]]` 单独指定。
- ✅ **时间与昵称显示优化**：时间改为居中分隔行，不再遮挡内容；昵称也不再被气泡盖住。
- ✅ **设置实时生效**：渲染宽度 / 最大高度 / 图片最大宽度 / 自己的昵称（支持逗号或换行填多个）/ 时间开关，改完即时重渲染，无需重启插件。
- ✅ **修复「导出图片到剪切板」**：解决了三个导致失败的问题——字体内联栈溢出（`Maximum call stack size exceeded`）、外链头像跨域污染画布、SVG data-URI 中 `%` 未转义（`[object Event]`）。

## 安装

**手动安装**：把编译产物 `main.js`、`manifest.json`、`styles.css` 三个文件放进你的库目录：

```
<你的库>/.obsidian/plugins/obsidian-qq-chat-view/
```

然后在「设置 → 第三方插件」里启用「Chat View QQ」。

**从源码构建**：

```bash
npm install
npm run build   # 生成 main.js
```

## 快速上手

1. 在聊天软件里复制聊天记录；
2. 新建一个代码块，语言写 `chat-wechat` 或 `chat-qq`（微信 / QQ）；
3. 把复制的内容直接粘进去（复制代码块里的内容即可，无需额外修改）：

````md
```chat-wechat
{self=好事常华森, time=show}

Zhang_YaPe.HIT
2026年08月09日 14:58
师妹，实验遇到啥问题了么[捂脸][捂脸]

好事常华森
2026年08月09日 15:24
是呢，师兄[皱眉]，暑假尝试了两种包覆方法[裂开]

好事常华森
2026年08月09日 21:28
[文件] 实验步骤（完整流程）.docx
```
````

- 顶部 `{}` 可选配置：`self=你的昵称`、`time=show`（显示时间）、`width=`、`max-height=`。
- **「自己的昵称」可在设置里填多个**（逗号或换行分隔）：把你的 QQ 昵称、微信昵称、各群昵称都填进去，这些消息会靠右显示。
- 图片补录、更多格式与扩展用法见 [demo.md](./demo.md)。

## 致谢 / Acknowledgments

本插件站在前人的肩膀上，特别感谢：

- **[LincZero](https://github.com/LincZero)** — [obsidian-chat-view-qq](https://github.com/LincZero/obsidian-chat-view-qq)：本仓库的直接上游，完成了 QQ / 微信 / Telegram 格式识别、智能头像、聊天气泡样式等大量适配中文场景的工作。
- **[Aditya Majethia (adifyr)](https://github.com/adifyr)** — [obsidian-chat-view](https://github.com/adifyr/obsidian-chat-view)：最初的 Chat View 插件，一切的起点。

衷心感谢两位作者的开源工作 🙏。本版本仅在其基础上，增加了对微信新版复制格式、表情 / 文件卡片、图片粘贴与尺寸控制、导出图片修复等功能。

## License

[MIT](./LICENSE)（沿用上游许可）。
