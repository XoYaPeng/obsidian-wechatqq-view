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

/**
 * 把用户填的值转成 CSS 值。
 * - 纯数字 → px
 * - 百分比 → calc(var(--qq-block-w) * 系数)，--qq-block-w 由 observeBlockWidth 写成实际像素宽度。
 *   这里不用 cqi：容器单位要求祖先上有 container-type，一旦漏配就静默退化成视口宽度，
 *   表现为“设置完全没反应”，很难排查。
 * - 其它（如 30em、10vw）原样透传
 */
export const imageMaxWidthCssValue = (value: string): string => {
	const normalized = value.trim()
	const percent = normalized.match(/^(\d+(?:\.\d+)?)%$/)
	if (percent) return `calc(var(--qq-block-w, 100%) * ${Number(percent[1]) / 100})`
	return Number.isFinite(Number(normalized)) ? normalized + 'px' : normalized
}

/**
 * 应用「聊天图片最大宽度」。
 *
 * 两个刻意的设计：
 * 1. 用 JS 注入 <style> 而不是写进 styles.css —— styles.css 是另一个构建产物，
 *    用户只更新 main.js 时会出现“设置无效”的假象；
 * 2. 只用 .chat-view-qq-message-all 定位，不再叠 .block-language-chat* 前缀 ——
 *    这个类名是本插件独有的，气泡外的内容（含头像 .chat-view-qq-icon img）都不受影响，
 *    同时避免了“代码块类名没枚举全就匹配不上”的问题。
 */
export const applyImgMaxWidth = (value: string): void => {
	const STYLE_ID = 'qq-chat-view-img-max-width'
	let styleEl = document.getElementById(STYLE_ID) as HTMLStyleElement | null
	if (!styleEl) {
		styleEl = document.createElement('style')
		styleEl.id = STYLE_ID
		document.head.appendChild(styleEl)
	}

	const normalized = (value ?? '').trim()
	if (!normalized) { styleEl.textContent = ''; return } // 留空 = 不限制

	const cssValue = imageMaxWidthCssValue(normalized)
	// 用 :not([width]) 排除单图显式指定尺寸的情况：
	// Obsidian 渲染 ![[图片|380x196]] 时会给 img / .image-embed 打上 width 属性，
	// 这类图按用户写的尺寸走，不受全局上限约束。
	// 同时限制图片本身和 Obsidian 的内嵌包裹层（.image-embed / .internal-embed）。
	styleEl.textContent = `.chat-view-qq-message-all img:not([width]),
.chat-view-qq-message-all .image-embed:not([width]),
.chat-view-qq-message-all .internal-embed:not([width]) {
	max-width: ${cssValue} !important;
	height: auto !important;
}`
}

/**
 * 把聊天代码块的实际宽度写进 --qq-block-w，供上面的 calc() 使用。
 * 所有代码块共用一个 ResizeObserver，块被移除时浏览器会自动停止观察。
 */
let blockWidthObserver: ResizeObserver | null = null

export const observeBlockWidth = (el: HTMLElement): void => {
	if (typeof ResizeObserver === 'undefined') return
	if (!blockWidthObserver) {
		blockWidthObserver = new ResizeObserver((entries) => {
			for (const entry of entries) {
				const width = entry.contentRect.width
				if (width > 0) (entry.target as HTMLElement).style.setProperty('--qq-block-w', width + 'px')
			}
		})
	}
	blockWidthObserver.observe(el)
}

export const disconnectBlockWidthObserver = (): void => {
	blockWidthObserver?.disconnect()
	blockWidthObserver = null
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
