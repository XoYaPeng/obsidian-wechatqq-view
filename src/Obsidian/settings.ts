import { App, PluginSettingTab, Setting } from "obsidian"; // 新增
import ChatViewPlugin from "./main"

// 设置内容的接口
export interface ChatPluginSettings {
	chatSelfName: string,
	chatQQandName: string,
	width: string,
	maxHeight: string,
	imgMaxWidth: string,
	isShowTime: boolean, // false的好处是渲染更真实、更简洁，true的好处是信息更多
	isRenderMd: boolean,
	isPcStyle: boolean,
}

/* ========== 「聊天图片最大宽度」 ==========
 *
 * 实现方式：由 JS 量出代码块宽度，算成具体值直接写进图片的行内 max-width。
 *
 * 为什么不用注入 <style> + CSS 选择器（前几版的做法，实时预览下反复失效）：
 * - 实时预览把代码块渲染在 CodeMirror 的 widget 里，DOM 会被重建、搬迁，
 *   靠 CSS 变量继承（--qq-block-w）传宽度不可靠；
 * - 实时预览下 Obsidian 会给 img 补上 width/height 属性（按图片原始尺寸，避免加载时
 *   布局跳动），阅读视图不加。任何依赖 [width] 属性的选择器（无论是 :not([width])
 *   还是 [width]）在两种模式下的行为都不一致，正是“阅读视图正常、实时预览无效”的根源。
 * 行内样式两种模式共用同一条代码路径，不受上面两点影响。
 */

type ImgMaxWidth =
	| { kind: 'none' }
	| { kind: 'percent', ratio: number }  // 相对代码块宽度
	| { kind: 'css', value: string }      // 直接可用的 CSS 长度，如 240px / 30em

/**
 * 解析用户填的值：纯数字 → px，百分比 → 相对代码块宽度的比例，其它（30em、10vw）原样透传，
 * 留空 → 不限制。
 */
export const parseImgMaxWidth = (raw: string | undefined | null): ImgMaxWidth => {
	const value = (raw ?? '').trim()
	if (!value) return { kind: 'none' }
	const percent = value.match(/^(\d+(?:\.\d+)?)%$/)
	if (percent) return { kind: 'percent', ratio: Number(percent[1]) / 100 }
	return { kind: 'css', value: Number.isFinite(Number(value)) ? value + 'px' : value }
}

let currentImgMaxWidth: ImgMaxWidth = { kind: 'none' }

// 已渲染的聊天代码块。块从文档里移除后这里会留下失效引用，用 WeakRef 之外的简单办法：
// 每次遍历时顺手剔除已脱离文档的元素。
const chatBlocks = new Set<HTMLElement>()

let blockResizeObserver: ResizeObserver | null = null
let blockMutationObserver: MutationObserver | null = null

/** 单图是否已显式指定尺寸（这类图不受全局上限约束） */
const hasExplicitSize = (img: HTMLElement): boolean => {
	// 本插件普通渲染路径按 ![[图片|宽x高]] 设过尺寸时打的标记（见 src/Core/render.ts）
	if (img.classList.contains('qq-img-sized')) return true
	// md 渲染路径：Obsidian 把 ![[图片|宽x高]] 的尺寸放在内嵌包裹层的 width 属性上。
	// 注意只认包裹层，不认 img 自己的 width 属性（那个实时预览下总会有）。
	return img.closest('.internal-embed[width], .image-embed[width]') !== null
}

/** 给单个聊天块内的图片写上（或清除）行内 max-width */
const sizeImagesIn = (block: HTMLElement): void => {
	const containers = block.querySelectorAll<HTMLElement>('.chat-view-qq-message-all')
	if (containers.length === 0) return

	let cssValue: string | null = null
	if (currentImgMaxWidth.kind === 'css') cssValue = currentImgMaxWidth.value
	else if (currentImgMaxWidth.kind === 'percent') {
		// 用代码块自身的宽度作基准。实时预览下块可能还没布局完（宽度为 0），
		// 这时先跳过，ResizeObserver 拿到非零宽度后会再来一次。
		const width = block.clientWidth || block.getBoundingClientRect().width
		if (width > 0) cssValue = Math.round(width * currentImgMaxWidth.ratio) + 'px'
	}

	containers.forEach((container) => {
		container.querySelectorAll('img').forEach((img) => {
			if (cssValue === null || hasExplicitSize(img)) {
				img.style.removeProperty('max-width')
				img.style.removeProperty('height')
				return
			}
			img.style.setProperty('max-width', cssValue, 'important')
			img.style.setProperty('height', 'auto', 'important')
		})
	})
}

/** 重新应用到所有已渲染的聊天块（设置项改动时调用） */
const restyleAllBlocks = (): void => {
	chatBlocks.forEach((block) => {
		if (!block.isConnected) { chatBlocks.delete(block); return }
		sizeImagesIn(block)
	})
}

/** 设置项变化 / 插件启动时应用 */
export const applyImgMaxWidth = (value: string): void => {
	currentImgMaxWidth = parseImgMaxWidth(value)
	restyleAllBlocks()
}

/**
 * 登记一个刚渲染好的聊天代码块：立即上一次尺寸，并持续跟进两件事 ——
 * 块宽度变化（改百分比基准）、块内 DOM 变化（md 渲染是异步的，图片往后才插进来）。
 */
export const registerChatBlockImgSize = (block: HTMLElement): void => {
	chatBlocks.add(block)

	if (typeof ResizeObserver !== 'undefined') {
		if (!blockResizeObserver) {
			blockResizeObserver = new ResizeObserver((entries) => {
				for (const entry of entries) sizeImagesIn(entry.target as HTMLElement)
			})
		}
		blockResizeObserver.observe(block)
	}

	if (typeof MutationObserver !== 'undefined') {
		if (!blockMutationObserver) {
			// 只看 childList：避免自己写 style 属性又触发回调造成死循环
			blockMutationObserver = new MutationObserver((mutations) => {
				const dirty = new Set<HTMLElement>()
				for (const m of mutations) {
					const block = (m.target as HTMLElement).closest?.('.chat-view-qq-block') as HTMLElement | null
					if (block) dirty.add(block)
				}
				dirty.forEach(sizeImagesIn)
			})
		}
		// 给块打个可回溯的类名，好在回调里从变化节点找回所属的块
		block.classList.add('chat-view-qq-block')
		blockMutationObserver.observe(block, { childList: true, subtree: true })
	}

	sizeImagesIn(block)
}

/** 插件卸载时清理：断开监听并撤掉写进 DOM 的行内样式 */
export const cleanupImgMaxWidth = (): void => {
	blockResizeObserver?.disconnect(); blockResizeObserver = null
	blockMutationObserver?.disconnect(); blockMutationObserver = null
	currentImgMaxWidth = { kind: 'none' }
	restyleAllBlocks()
	chatBlocks.clear()
	// 兼容旧版本：早先的实现往 <head> 注入过一个 <style>
	document.getElementById('qq-chat-view-img-max-width')?.remove()
}

// 设置内容的默认值，这是一个类似枚举的东西
export const DEFAULT_SETTINGS: ChatPluginSettings = {
	chatSelfName: '我, me, Q, user',
	chatQQandName: '',
	width: '100%',
	maxHeight: '1100',
	imgMaxWidth: '240',
	isShowTime: false,
	isRenderMd: true,
	isPcStyle: true,
}

// 设置内容
export class ChatSettingTab extends PluginSettingTab {
	plugin: ChatViewPlugin;

	constructor(app: App, plugin: ChatViewPlugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	display(): void {
		const {containerEl} = this;

		containerEl.empty();
		// 一个h2标题
		containerEl.createEl('h2', {text: 'Chat-qq 相关设置'});

		// 创建一个新的设置项
		new Setting(containerEl)
		.setName('默认渲染宽度')
		.setDesc('【实时生效】用于渲染记录，不填单位为px')
		.addText(text => text
			.setPlaceholder("例如：900")
			.setValue(String(this.plugin.settings.width))
			.onChange(async (value) => {
				this.plugin.settings.width = value;
				await this.plugin.saveSettings();
				// 实时更新 CSS 变量，无需重启插件
				if (value) document.documentElement.style.setProperty('--qq-width',
					Number.isFinite(Number(value)) ? value+'px' : value)
				else document.documentElement.style.removeProperty('--qq-width')
			}));

		new Setting(containerEl)
		.setName('默认渲染最大高度')
		.setDesc('【实时生效】用于渲染记录，超过后会变成滚动框，不填单位为px')
		.addText(text => text
			.setPlaceholder("例如：1100")
			.setValue(String(this.plugin.settings.maxHeight))
			.onChange(async (value) => {
				this.plugin.settings.maxHeight = value;
				await this.plugin.saveSettings();
				// 实时更新 CSS 变量，无需重启插件
				if (value) document.documentElement.style.setProperty('--qq-max-height',
					Number.isFinite(Number(value)) ? value+'px' : value)
				else document.documentElement.style.removeProperty('--qq-max-height')
			}));

		new Setting(containerEl)
		.setName('聊天图片最大宽度')
		.setDesc('【实时生效】气泡里图片的最大宽度；填 240 表示 240px，填 50% 表示代码块宽度的 50%；留空表示不限制。单张图可用 ![[图片|宽度]]')
		.addText(text => text
			.setPlaceholder("例如：240")
			.setValue(String(this.plugin.settings.imgMaxWidth))
			.onChange(async (value) => {
				this.plugin.settings.imgMaxWidth = value;
				await this.plugin.saveSettings();
				applyImgMaxWidth(value) // 实时生效，无需重启插件
			}));
		
		new Setting(containerEl)
			.setName('自己的昵称')											 // 设置项名字
			.setDesc('自己的对话框将从右侧弹出，己方有多个昵称时用逗号隔开')					 // 设置项提示
			.addText(text => text												// 输入框
				.setPlaceholder('例如：我, 吾, 朕, me, user')				// 没有内容时的提示
				.setValue(this.plugin.settings.chatSelfName)
				.onChange(async (value) => {
					console.log('Secret: ' + value);
					this.plugin.settings.chatSelfName = value;
					await this.plugin.saveSettings();
				}));
		
		new Setting(containerEl)
		.setName('昵称-QQ 表')
		.setDesc('用于设置聊天头像')
		.addTextArea(text => text
			.setPlaceholder('例如：马化腾=10001, 田所浩二=114514')
			.setValue(this.plugin.settings.chatQQandName)
			.onChange(async (value) => {
				console.log('Secret: ' + value);
				this.plugin.settings.chatQQandName = value;
				await this.plugin.saveSettings();
			}));

		new Setting(containerEl)
		.setName('强制渲染对话时间')
		.setDesc('全局生效，目前仅部分格式生效')
		.addToggle(text => text
			.setValue(this.plugin.settings.isShowTime)
			.onChange(async (value) => {
				console.log('Secret: ' + value);
				this.plugin.settings.isShowTime = value;
				await this.plugin.saveSettings();
			}));

		new Setting(containerEl)
			.setName('强制渲染对话为md')
			.setDesc('全局生效，目前仅部分格式生效')
			.addToggle(text => text
				.setValue(this.plugin.settings.isRenderMd)
				.onChange(async (value) => {
					console.log('Secret: ' + value);
					this.plugin.settings.isRenderMd = value;
					await this.plugin.saveSettings();
				}));

		new Setting(containerEl)
			.setName('电脑风格')
			.setDesc('默认 (false) 为手机风格，电脑风格的字会更少，用于显示更多内容')
			.addToggle(text => text
				.setValue(this.plugin.settings.isPcStyle)
				.onChange(async (value) => {
					console.log('Secret: ' + value);
					this.plugin.settings.isPcStyle = value;
					await this.plugin.saveSettings();

					if (value) { document.body.classList.add('pc-chat') } // 电脑风格
					else { document.body.classList.remove('pc-chat') } // 手机风格
				}));
	}
}
