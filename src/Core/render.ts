/**
 *  .chat-view-bubble.chat-view-bubble-mode-qq
 * 	  .chat-view-qq-icon
 *    	img
 * 		.chat-view-qq-msg
 *      .chat-view-qq-title
 *        .chat-view-qq-groupTitle
 * 			  .chat-view-qq-sender
 *        .chat-view-qq-dateTime
 * 			.pop
 * 				.shape-zero
 * 					.shape
 * 				.chat-view-qq-message-all
 * 					.chat-view-qq-message-line
 * 						.chat-view-qq-message-text
 * 						(.chat-view-qq-message-msg)
 */

import { replaceWechatEmoji, fileCardIcon } from "./wechatEmoji"

export const render_setting: { // 需要初始化
  fn_renderMarkdown: any,
  registerContextMenu: any,
  main_setting: any
} = {
  fn_renderMarkdown: (md: string, el: HTMLElement, ctx: any) => {},
  registerContextMenu: (codeBlock_this: any) => {},
  main_setting: {}
}

export class MsgItem {
  block_this: any

  // 必填参数
  sender: string    								// 信息发送者
  iconSrc: string                   // 群头像
  content = new Array<string>()			// 信息内容，注意数组

  // 可选参数
  groupTitle: string = ""						// 群头衔
  dateTime: string = ""							// 信息日期和时间
  isContinued: boolean = false			// 是否连发
  isSelf: boolean = false           // 是否自己
  fileCard: { kind: string; name: string } | null = null // 文件/媒体卡片（如 [文件] xxx.docx）
  contentStartIndex: number = -1    // content[0] 对应源码（block_this.lines）里的行下标
  fileCardLine: number = -1         // 占位行在源码里的行下标（供右键精准替换该占位用）

  LStyle = ["qq", "wechat", "default"]

  constructor(block_this: any){
    this.block_this = block_this
  }

  render() {
    if (this.block_this.style=="qq" || this.block_this.style=="wechat") this.render_qq()
    else this.render_default()
  }

  render_qq() {
    const marginClass = this.isContinued ? "chat-view-small-vertical-margin" : "chat-view-default-vertical-margin";
    const colorConfigClass = `chat-view-black`;
    const modeClass = `chat-view-bubble-mode-${this.block_this.style}`;
  
    // 创建每条信息的根div
    const el: HTMLElement = this.block_this.el; el.classList.add(modeClass)
    // 发送时间：作为居中分隔行显示在气泡上方（正常文档流，避免绝对定位遮挡/裁剪）
    if (this.block_this.isShowTime && this.dateTime.length > 0) {
      const timeSep = document.createElement('div'); el.appendChild(timeSep); timeSep.classList.add("chat-view-qq-time-sep");
      timeSep.textContent = this.dateTime
    }
    const bubble = document.createElement('div'); el.appendChild(bubble); bubble.classList.add("chat-view-bubble", `chat-view-align-${this.isSelf ? "right" : "left"}`, marginClass, colorConfigClass, /*widthClass,*/ modeClass)

    // 创建icon项
    const div_icon = document.createElement('div'); bubble.appendChild(div_icon); div_icon.classList.add("chat-view-qq-icon")
    let div_img;
    {
      // img
      if (this.sender.length > 0) {
        div_img = document.createElement('img'); div_icon.appendChild(div_img); div_img.setAttribute('src', this.iconSrc)
      }
    }
    // 创建消息项
    const div_msg = document.createElement('div'); bubble.appendChild(div_msg); div_msg.classList.add("chat-view-qq-msg")
    // 发送附属信息
    {
      const div_title = document.createElement('div'); div_msg.appendChild(div_title); div_title.classList.add("chat-view-qq-title")
      const div_title_sub = document.createElement('div'); div_title.appendChild(div_title_sub); div_title_sub.classList.add("chat-view-qq-titlesub")
      // 发送者群头衔
      if (this.groupTitle.length > 0) {
        const p = document.createElement('p'); div_title_sub.appendChild(p); p.classList.add("chat-view-qq-groupTitle");
        p.textContent = this.groupTitle; p.setAttribute("title", this.groupTitle)
      }
      // 发送者群昵称
      if (this.sender.length > 0) {
        const p = document.createElement('p'); div_title_sub.appendChild(p); p.classList.add("chat-view-qq-sender"); p.textContent = this.sender
      }
    }
    // 发送信息内容
    ;(()=>{
      const div_tmp = document.createElement('div'); div_msg.appendChild(div_tmp); div_tmp.setAttribute('style', 'clear: both;')
      if (this.sender.length <= 0) {
        const div_tmp = document.createElement('div'); div_msg.appendChild(div_tmp); div_tmp.setAttribute('style', 'clear: both;')
        return
      }
      const pop = document.createElement('div'); div_msg.appendChild(pop); pop.classList.add('pop')
      // 小尖角
      const shape1 = document.createElement('div'); pop.appendChild(shape1); shape1.classList.add('shape-zero')
      const shape2 = document.createElement('div'); shape1.appendChild(shape2); shape2.classList.add('shape')
      // 全部信息
      const messages_all = document.createElement('div'); pop.appendChild(messages_all); messages_all.classList.add("chat-view-qq-message-all", "word99")

      // b0. 文件/媒体卡片渲染（微信 [文件]/[图片]/[视频] 等）
      if (this.fileCard) {
        // 只有这些类型的“名字”才有意义（真实文件名/标题）；图片/视频/语音等的名字是微信内部
        // 缓存名(如 微信图片_xxx.dat)，没有展示价值，卡片只显示类型即可。
        const NAME_KINDS = ["文件", "链接", "名片", "聊天记录", "小程序"]
        const showName = NAME_KINDS.includes(this.fileCard.kind) && this.fileCard.name.length > 0

        const card = document.createElement('div'); messages_all.appendChild(card); card.classList.add("chat-view-file-card")
        // 可替换的图片类占位：记下它在源码里的行号，右键菜单据此精准替换「这一个」占位
        // （见 src/Obsidian/contextMenu.ts）。同时打上标记类，让它看起来可点、且尺寸更大好命中。
        const PASTEABLE_KINDS = ["图片", "视频", "动画表情", "表情"]
        if (PASTEABLE_KINDS.includes(this.fileCard.kind) && this.fileCardLine >= 0) {
          card.classList.add("cvfc-pasteable")
          card.dataset.qqPlaceholderLine = String(this.fileCardLine)
          card.setAttribute("title", `右键此处可直接粘贴图片替换这个 [${this.fileCard.kind}] 占位`)
        }
        const icon = document.createElement('div'); card.appendChild(icon); icon.classList.add("cvfc-icon"); icon.textContent = fileCardIcon(this.fileCard.kind)
        const body = document.createElement('div'); card.appendChild(body); body.classList.add("cvfc-body")
        const name = document.createElement('div'); body.appendChild(name); name.classList.add("cvfc-name")
          name.textContent = showName ? this.fileCard.name : this.fileCard.kind
        // 有真实文件名时，副标题再补一行类型；否则不重复显示类型
        if (showName) {
          const sub = document.createElement('div'); body.appendChild(sub); sub.classList.add("cvfc-sub"); sub.textContent = this.fileCard.kind
        }
        const div_tmp2 = document.createElement('div'); div_msg.appendChild(div_tmp2); div_tmp2.setAttribute('style', 'clear:both')
        return
      }

      // 微信来源：把内置表情占位 [xxx] 转成 emoji（不影响 QQ 等其他来源）
      const contentText: string = (this.block_this.from === 'wechat')
        ? this.content.map((l: string) => replaceWechatEmoji(l)).join('\n')
        : this.content.join('\n')

      // b1. md渲染
      if (render_setting.main_setting.isRenderMd) {
        render_setting.fn_renderMarkdown(contentText, messages_all, this.block_this.ctx)
      }
      // b2. 普通渲染（也支持 ![[wikilink|尺寸]] 和 ![](url) 两种图片写法）
      else {
        const app = this.block_this.main_this?.app
        const sourcePath: string = this.block_this._?.sourcePath ?? ""
        const contentLines: string[] = (this.block_this.from === 'wechat')
          ? this.content.map((l: string) => replaceWechatEmoji(l))
          : this.content

        // 生成图片元素：解析 vault 内文件 / file:// / http，并支持 |宽度 或 |宽x高
        const makeImg = (rawLink: string, sizeSpec?: string): HTMLImageElement => {
          const img = document.createElement('img'); img.classList.add("chat-view-qq-message-msg")
          let src = rawLink
          if (/^https?:\/\//i.test(rawLink)) src = rawLink
          else if (/^file:\/\/\//i.test(rawLink)) src = rawLink.replace("file:///", "app://local/")
          else {
            const tfile = app?.metadataCache?.getFirstLinkpathDest?.(rawLink, sourcePath)
            if (tfile && app?.vault?.getResourcePath) src = app.vault.getResourcePath(tfile)
            else if (app?.vault?.adapter?.basePath) {
              src = "app://local/" + app.vault.adapter.basePath + "/"
                + sourcePath.replace(/(\/(?!.*?\/).*?\.md$)/, "") + "/" + rawLink
            }
          }
          img.setAttribute('src', src)
          if (sizeSpec) {
            const mm = sizeSpec.match(/^(\d+)(?:x(\d+))?$/)
            if (mm) {
              // 单图显式指定的尺寸要盖过「聊天图片最大宽度」全局上限（那条规则带 !important），
              // 所以这里也用 important，并解除 max-width 限制。
              img.classList.add('qq-img-sized') // 打上标记类，让全局上限规则跳过它
              img.setAttribute('width', mm[1])
              img.style.setProperty('width', mm[1] + 'px', 'important')
              img.style.setProperty('max-width', 'none', 'important')
              if (mm[2]) img.style.setProperty('height', mm[2] + 'px', 'important')
            }
          }
          return img
        }

        const tokenRe = /!\[\[([^\]]+?)\]\]|!\[[^\]]*\]\(([^)]+)\)/g
        for (let j = 0; j < contentLines.length; j++) {
          const msg_line = contentLines[j]
          const message_line = document.createElement('div'); messages_all.appendChild(message_line); message_line.classList.add("chat-view-qq-message-line")
          const addText = (t: string) => { if (!t) return; const span = document.createElement('span'); message_line.appendChild(span); span.classList.add("chat-view-qq-message-text"); span.textContent = t }
          let last = 0, m: RegExpExecArray | null
          tokenRe.lastIndex = 0
          while ((m = tokenRe.exec(msg_line)) !== null) {
            if (m.index > last) addText(msg_line.slice(last, m.index))
            if (m[1] != null) { // ![[linkpath|size]]
              const parts = m[1].split('|').map((s) => s.trim())
              message_line.appendChild(makeImg(parts[0], parts[1]))
            } else { // ![alt](url)
              message_line.appendChild(makeImg(m[2].trim()))
            }
            last = tokenRe.lastIndex
          }
          if (last < msg_line.length) addText(msg_line.slice(last))
        }
      }
      const div_tmp2 = document.createElement('div'); div_msg.appendChild(div_tmp2); div_tmp2.setAttribute('style', 'clear:both')
    })()
    const div_tmp = document.createElement('div'); bubble.appendChild(div_tmp); div_tmp.setAttribute('style', 'clear:both')
  }

  render_default() {
    const marginClass = this.isContinued ? "chat-view-small-vertical-margin" : "chat-view-default-vertical-margin";
    // const colorConfigClass = `chat-view-${colorConfigs.get(continued ? prevHeader : header)}`;
    // const widthClass = this.block_this.formatConfigs.has("mw") ?
    //   `chat-view-max-width-${this.block_this.formatConfigs.get("mw")}`
    //   : (Platform.isMobile ? "chat-view-mobile-width" : "chat-view-desktop-width");
    const modeClass = `chat-view-bubble-mode-${this.block_this.style}`;
    const headerEl:keyof HTMLElementTagNameMap = "h4"
    /*= formatConfigs.has("header") ?
      formatConfigs.get("header") as keyof HTMLElementTagNameMap :
      "h4";*/
    // 创建div
    let el: HTMLElement = this.block_this.el
    const bubble = document.createElement('div'); el.appendChild(bubble); bubble.classList.add("chat-view-bubble", `chat-view-align-${this.isSelf ? "right" : "left"}`, marginClass/*, colorConfigClass, widthClass*/, modeClass)
    // 创建元素
    if (this.sender.length > 0) {
      const div_tmp = document.createElement('h4'); bubble.appendChild(div_tmp); div_tmp.classList.add("chat-view-header"); div_tmp.textContent = this.sender
    }
    if (this.content[0].length > 0) {
      const div_tmp = document.createElement('p'); bubble.appendChild(div_tmp); div_tmp.classList.add("chat-view-message"); div_tmp.textContent = this.content[0]
    }
    if (this.dateTime.length > 0) {
      const div_tmp = document.createElement('sub'); bubble.appendChild(div_tmp); div_tmp.classList.add("chat-view-subtext"); div_tmp.textContent = this.dateTime
    }
  }
  /* 
    * 说一下这个div结构
    * 一层：Obsidian自带的
    * 			cm-preview-code-block cm-embed-block markdown-rendered
    * 二层：这里创建的整体
    * 			block-language-chat-qq
    * 三层：单个对话框
    * 			chat-view-bubble chat-view-align-undefined chat-view-default-vertical-margin chat-view-undefined chat-view-desktop-width chat-view-bubble-mode-default
    * 四层：h4、p、sub
    */
}
