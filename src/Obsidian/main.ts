import {Plugin, Notice} from "obsidian";

import {ChatPluginSettings, ChatSettingTab, DEFAULT_SETTINGS, applyImgMaxWidth, registerChatBlockImgSize, cleanupImgMaxWidth} from "./settings"
import {Chat_webvtt, Chat_original, Chat_qq, Chat_wechat, Chat_telegram, Chat_auto} from "../Core/codeBlock"

import { render_setting } from "../Core/render"
import { MarkdownRenderChild, MarkdownRenderer } from "obsidian";
import { registerContextMenu, restoreBlockScroll } from "./contextMenu"

/* 文件引用流
 * main.ts
 * codeBlock.ts 	负责解析语法，循环调用render.ts的A_msg类
 * render.ts 			负责生成对话项
 * settings.ts 		全局设置菜单
 * 
 * main.ts 			<- codeBlock.ts
 *         			<- settings.ts
 * codeBlock.ts <- render.ts
 */

export default class ChatViewPlugin extends Plugin {
	settings: ChatPluginSettings; // 插件配置

	async onload(): Promise<void> {
		// 插件配置
		await this.loadSettings();
		this.addSettingTab(new ChatSettingTab(this.app, this)); // 这将添加一个设置选项卡，以便用户可以配置插件的各个方面
		if (this.settings.width) document.documentElement.style.setProperty('--qq-width',
			Number.isFinite(Number(this.settings.width)) ? this.settings.width+'px' : this.settings.width)
		if (this.settings.maxHeight) document.documentElement.style.setProperty('--qq-max-height',
			Number.isFinite(Number(this.settings.maxHeight)) ? this.settings.maxHeight+'px' : this.settings.maxHeight)
		applyImgMaxWidth(this.settings.imgMaxWidth)

		if (this.settings.isPcStyle) { document.body.classList.add('pc-chat') } // 电脑风格
		else { document.body.classList.remove('pc-chat') } // 手机风格

		// 初始化渲染函数
		render_setting.fn_renderMarkdown = (md: string, el: HTMLElement, ctx: any) => {
			el.classList.add("markdown-rendered")
			const mdrc: MarkdownRenderChild = new MarkdownRenderChild(el);
			if (ctx) ctx.addChild(mdrc);
			// @ts-ignore 新接口，但旧接口似乎不支持
			MarkdownRenderer.render(this.app, md, el, this.app.workspace.activeLeaf?.view?.file?.path??"", mdrc)
			// MarkdownRenderer.render(this.block_this.main_this.app, this.content.join('\n'), messages_all, this.block_this.main_this.app.workspace.activeLeaf?.view?.file?.path??"", mdrc)
		}
		render_setting.registerContextMenu = registerContextMenu
		render_setting.main_setting = this.settings

		// 注册代码块处理器，并顺带两件事：登记这个块以应用「聊天图片最大宽度」、
		// 若刚因右键粘贴图片重建过 DOM 则还原滚动位置（否则每粘一张都会跳回第一行）
		const registerChatBlock = (lang: string, render: (source: string, el: HTMLElement, _: any) => void) => {
			this.registerMarkdownCodeBlockProcessor(lang, (source, el, _) => {
				render(source, el, _)
				registerChatBlockImgSize(el)
				restoreBlockScroll(el, _)
			});
		}

		// webvtt 格式
		registerChatBlock("chat-webvtt", (source, el, _) => { new Chat_webvtt(source, el, _, this).render() });

		// chat 格式
		registerChatBlock("chat-old", (source, el, _) => { new Chat_original(source, el, _, this).render() });

		// 自动 格式
		registerChatBlock("chat", (source, el, _) => { new Chat_auto(source, el, _, this).render() });

		// QQ 格式
		registerChatBlock("chat-qq", (source, el, _) => { new Chat_qq(source, el, _, this).render() });

		// 微信 格式
		registerChatBlock("chat-wechat", (source, el, _) => { new Chat_wechat(source, el, _, this).render() });

		// 电报 格式
		registerChatBlock("chat-tg", (source, el, _) => { new Chat_telegram(source, el, _, this).render() });

		// 粘贴图片或视频自动替换媒体占位（模式B：从上到下填第一个未填占位）
		this.registerEvent(this.app.workspace.on('editor-paste', (evt: ClipboardEvent, editor: any, info: any) => {
			const dt = evt.clipboardData;
			if (!dt) return;
			// 同步：找出剪贴板里的图片或视频文件
			let mediaFile: File | null = null;
			for (const f of Array.from(dt.files || [])) { if (isPastedMedia(f)) { mediaFile = f; break; } }
			if (!mediaFile && dt.items) {
				for (let i = 0; i < dt.items.length; i++) {
					const it = dt.items[i];
					const file = it.kind === 'file' ? it.getAsFile() : null;
						if (file && isPastedMedia(file)) { mediaFile = file; break; }
				}
			}
			if (!mediaFile) return; // 剪贴板无可处理媒体 → 交给 Obsidian 默认处理

			// 光标在 chat 代码块内、或紧邻(上下一行/围栏行)某个有 [图片] 占位的 chat 块
			const cursor = editor.getCursor();
			const target = findChatBlockForPaste(editor, cursor.line);
			if (!target) return; // 不在/不邻近 chat 代码块 → 默认处理

			// 我们来处理这次粘贴（preventDefault 必须同步调用，早于任何 await）
			evt.preventDefault();
			const sourcePath: string = info?.file?.path ?? '';
			handleChatMediaPaste(this.app, editor, target.block, cursor, target.inside, mediaFile, sourcePath)
		}));

		// Vault 是一个资源库，用于存储和管理文档和文件
		/*new Notice(this.app.vault.getName()); // 这个是整个库的名字
		console.log(this.app.vault.getFiles());*/
	}

	// 插件卸载/重载时清理，避免残留 observer 和写进 DOM 的行内样式
	onunload(): void {
		cleanupImgMaxWidth()
	}

	// 插件设置加载后，加载配置
	async loadSettings() {
		this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
	}

	// 插件设置保存后，加载配置
	async saveSettings() {
		await this.saveData(this.settings);
	}
}

// ============ 粘贴图片自动替换 [图片] 占位（模式B） ============

interface ChatBlock { startLine: number; endLine: number; openLine: number; closeLine: number } // 代码块正文起止行 + 围栏行

// 找出文档里所有 chat 代码块（chat-wechat/chat-qq/chat/chat-tg）
function findAllChatBlocks(editor: any): ChatBlock[] {
  const fenceOpen = /^(\s*)(```+|~~~+)\s*([A-Za-z-]+)\s*$/
  const fenceClose = /^(\s*)(```+|~~~+)\s*$/
  const CHAT_LANGS = ['chat-wechat', 'chat-qq', 'chat', 'chat-tg']
  const blocks: ChatBlock[] = []
  const n = editor.lineCount()
  let i = 0
  while (i < n) {
    const m = editor.getLine(i).match(fenceOpen)
    if (m) {
      const lang = m[3].toLowerCase()
      let close = -1
      for (let j = i + 1; j < n; j++) { if (fenceClose.test(editor.getLine(j))) { close = j; break } }
      if (close < 0) close = n
      if (CHAT_LANGS.includes(lang)) {
        blocks.push({ openLine: i, closeLine: close, startLine: i + 1, endLine: close - 1 })
      }
      i = close + 1
    } else i++
  }
  return blocks
}

// 粘贴时确定目标块：光标在块内(inside)、在围栏行上、或紧邻块的上/下一行都算命中。
// 当有多种匹配时，优先“光标所在/紧邻且含未填 [图片] 占位”的块。
function findChatBlockForPaste(editor: any, cursorLine: number): { block: ChatBlock; inside: boolean } | null {
  const blocks = findAllChatBlocks(editor)
  if (!blocks.length) return null
  // 1) 光标就在某块内（含围栏行）
  for (const b of blocks) {
    if (cursorLine >= b.openLine && cursorLine <= b.closeLine) return { block: b, inside: true }
  }
  // 2) 光标紧邻某块（上一行或下一行）——渲染态下点在块外的相邻空行也能用
  //    优先选“还有未填占位”的相邻块
  const adjacent = blocks.filter((b) => cursorLine === b.openLine - 1 || cursorLine === b.closeLine + 1)
  if (adjacent.length) {
    const withHole = adjacent.find((b) => findFirstImagePlaceholder(editor, b) >= 0)
    return { block: withHole || adjacent[0], inside: false }
  }
  return null
}

// 在代码块正文里，找“从上到下第一个未填的 [图片]/[视频]/[动画表情]... 占位行”
const IMG_PLACEHOLDER_RE = /^\s*\[(图片|视频|动画表情|表情)\].*$/
function findFirstImagePlaceholder(editor: any, block: ChatBlock): number {
  for (let i = block.startLine; i <= block.endLine; i++) {
    if (IMG_PLACEHOLDER_RE.test(editor.getLine(i))) return i
  }
  return -1
}

// 处理一次“往 chat 代码块粘贴媒体”。inside 表示光标是否在块内。
async function handleChatMediaPaste(app: any, editor: any, block: ChatBlock, cursor: any, inside: boolean, file: File, sourcePath: string) {
  try {
    const ab = await file.arrayBuffer()
    const isVideo = file.type.startsWith('video/')
    const kind = isVideo ? '视频' : '图片'
    const ext = extFromMime(file.type, file.name)
    const baseName = `chat-${isVideo ? 'video' : 'image'}-${nowStamp()}`
    const path = await app.fileManager.getAvailablePathForAttachment(`${baseName}.${ext}`, sourcePath)
    const tfile = await app.vault.createBinary(path, ab)
    // 生成库内嵌入链接（尽量用 Obsidian 规范的相对/短链接）
    const embed = app.fileManager.generateMarkdownLink(tfile, sourcePath, '', '') // 形如 ![[xxx.png]]
    const embedText = embed.startsWith('!') ? embed : ('!' + embed)

    // 模式B：优先替换第一个未填占位
    const targetLine = findFirstImagePlaceholder(editor, block)
    if (targetLine >= 0) {
      editor.replaceRange(embedText, { line: targetLine, ch: 0 }, { line: targetLine, ch: editor.getLine(targetLine).length })
      const remain = countRemainingPlaceholders(editor, block, targetLine)
      new Notice(remain > 0 ? `${kind}已插入，还剩 ${remain} 个媒体占位未填` : `${kind}已插入（占位已全部填完）`)
      return
    }
    // 没有占位可填：块内→光标处插入；块外相邻→追加到块末尾
    if (inside) {
      editor.replaceRange(embedText + '\n', { line: cursor.line, ch: 0 })
    } else {
      const insertLine = block.endLine
      const tail = editor.getLine(insertLine)
      editor.replaceRange((tail.length ? '\n' : '') + embedText, { line: insertLine, ch: tail.length })
    }
    new Notice(`未找到媒体占位，已插入${kind}`)
  } catch (e: any) {
    new Notice(`插入媒体失败：${e?.message || e}`)
    console.error('chat 粘贴媒体失败：', e)
  }
}

function countRemainingPlaceholders(editor: any, block: ChatBlock, afterLine: number): number {
  let n = 0
  for (let i = block.startLine; i <= block.endLine; i++) {
    if (i === afterLine) continue
    if (IMG_PLACEHOLDER_RE.test(editor.getLine(i))) n++
  }
  return n
}

function isPastedMedia(file: File): boolean {
  if (file.type.startsWith('image/') || file.type.startsWith('video/')) return true
  return /\.(png|jpe?g|gif|webp|bmp|svg|mp4|mov|m4v|webm|avi|mkv)$/i.test(file.name)
}

function extFromMime(mime: string, fileName = ''): string {
  const m = (mime || '').toLowerCase()
  if (m.includes('png')) return 'png'
  if (m.includes('jpeg') || m.includes('jpg')) return 'jpg'
  if (m.includes('gif')) return 'gif'
  if (m.includes('webp')) return 'webp'
  if (m.includes('bmp')) return 'bmp'
  if (m.includes('svg')) return 'svg'
  if (m.includes('mp4')) return 'mp4'
  if (m.includes('quicktime')) return 'mov'
  if (m.includes('webm')) return 'webm'
  const ext = fileName.split('.').pop()?.toLowerCase()
  return ext && /^[a-z0-9]{1,10}$/.test(ext) ? ext : 'png'
}

// 时间戳（避免文件名冲突）
function nowStamp(): string {
  const d = new Date()
  const p = (n: number, w = 2) => String(n).padStart(w, '0')
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}${p(d.getMilliseconds(), 3)}`
}
