import {App, Menu, Editor, MarkdownView, Point} from 'obsidian';
import {Notice, requestUrl} from 'obsidian'

var domtoimage = require('dom-to-image');

// 尝试加入右键事件 @TODO：开发测试
  /*this.registerEvent(
    this.app.workspace.on("editor-menu", (menu: Menu, editor: Editor, view: MarkdownView) => {
      new Notice("正在添加菜单项")
      console.log("正在添加菜单项")
    })
  );*/

// 给element注册事件
export function registerContextMenu(codeBlock_this: any){
  let main_this: any = codeBlock_this.main_this
  let el: HTMLElement = codeBlock_this.el

  el.oncontextmenu = (e)=>{
    e.preventDefault() // 不然新的菜单不弹出

    // let menu = new Menu(main_this.app)，不加构造参数也可以
    let menu = new Menu()
    menu.addItem((item)=>{
      const itemDom = (item as any).dom as HTMLElement;
				itemDom.addClass("type-enhance-menu");
				item
						.setTitle("粘贴图片到此聊天")
            .setIcon("clipboard-paste")
            .onClick(() => {
              pasteClipboardImageToBlock(codeBlock_this)
            })
    })
    menu.addItem((item)=>{
      const itemDom = (item as any).dom as HTMLElement;
				itemDom.addClass("type-enhance-menu");
				item
						.setTitle("导出图片到剪切板")
            .setIcon("clipboard-copy")
            .onClick(() => {
              f_domtoimage(el, main_this.document)
            })
    })
    menu.addItem((item)=>{
      const itemDom = (item as any).dom as HTMLElement;
				itemDom.addClass("type-enhance-menu");
				item
						.setTitle("将引用图片转为本地")
            .setIcon("folder-input")
            .onClick(async () => {
              new Notice("（该功能正在开发中）")
            })
    })
    menu.showAtMouseEvent(e)
  }
}

// 占位行：[图片]/[视频]/[动画表情]/[表情]
const IMG_PLACEHOLDER_RE = /^\s*\[(图片|视频|动画表情|表情)\].*$/

// 右键“粘贴图片到此聊天”：读剪贴板里的图片，存进库，替换本代码块里第一个未填的 [图片] 占位。
// 该方式直接改写源文件，故在“阅读视图”下也可用（Ctrl+V 在阅读视图不触发编辑粘贴）。
async function pasteClipboardImageToBlock(codeBlock_this: any) {
  try {
    const app = codeBlock_this.main_this?.app
    const ctx = codeBlock_this._ // MarkdownPostProcessorContext
    const el: HTMLElement = codeBlock_this.el
    if (!app || !ctx) { new Notice("无法获取上下文，粘贴失败"); return }

    // 1) 读剪贴板图片（Electron 原生，兼容阅读视图）
    const clipboard = require('electron').clipboard
    const img = clipboard.readImage()
    if (!img || img.isEmpty()) { new Notice("剪贴板里没有图片（请先在微信里右键复制一张图片）"); return }
    const png: Buffer = img.toPNG()
    const ab = png.buffer.slice(png.byteOffset, png.byteOffset + png.byteLength)

    // 2) 定位源文件与本代码块的行范围
    const sourcePath: string = ctx.sourcePath || ""
    const file = app.vault.getAbstractFileByPath(sourcePath)
    if (!file) { new Notice("找不到源文件，粘贴失败"); return }
    const section = ctx.getSectionInfo ? ctx.getSectionInfo(el) : null
    if (!section) { new Notice("定位代码块失败（试试切到实时预览再操作）"); return }

    // 3) 存图到库（默认附件文件夹）
    const path = await app.fileManager.getAvailablePathForAttachment(`chat-image-${stamp()}.png`, sourcePath)
    const tfile = await app.vault.createBinary(path, ab)
    let embed = app.fileManager.generateMarkdownLink(tfile, sourcePath, '', '')
    if (!embed.startsWith('!')) embed = '!' + embed

    // 4) 改写源文件：替换本块内第一个 [图片] 占位；没有则插到块末尾（闭围栏前）
    await app.vault.process(file, (data: string) => {
      const lines = data.split('\n')
      const from = section.lineStart + 1 // 正文起始（开围栏下一行）
      const to = Math.min(section.lineEnd - 1, lines.length - 1) // 正文结束（闭围栏上一行）
      let hit = -1
      for (let i = from; i <= to; i++) { if (IMG_PLACEHOLDER_RE.test(lines[i])) { hit = i; break } }
      if (hit >= 0) {
        lines[hit] = embed
        new Notice("图片已替换到 [图片] 占位")
      } else {
        lines.splice(to + 1, 0, embed) // 插到闭围栏之前
        new Notice("未找到 [图片] 占位，已插入到本聊天末尾")
      }
      return lines.join('\n')
    })
  } catch (e: any) {
    new Notice("粘贴图片失败：" + (e?.message || e))
    console.error("右键粘贴图片失败：", e)
  }
}

function stamp(): string {
  const d = new Date()
  const p = (n: number, w = 2) => String(n).padStart(w, '0')
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}${p(d.getMilliseconds(), 3)}`
}

// dom转图片
async function f_domtoimage(bubble: HTMLElement, d: Document){
  new Notice("正在生成图片")

  // 关键修复：dom-to-image 会把页面所有 @font-face 字体 base64 内联，
  // Obsidian 内置字体较大，会导致 "Maximum call stack size exceeded"。
  // 这里禁用字体内联（截图里文字用系统默认字体，对聊天截图无影响）。
  try {
    if (domtoimage.impl && domtoimage.impl.fontFaces) {
      domtoimage.impl.fontFaces.resolveAll = () => Promise.resolve('')
    }
  } catch (e) { /* 忽略：老版本无该内部结构时跳过 */ }

  // 关键修复：dom-to-image 生成 SVG data-URI 时未对 `%` 转义，
  // 内联样式里的 `width: 100%` 等会让 `data:image/svg+xml,...` 变成非法 URI，
  // 导致最终 SVG 图片加载失败（报错为 [object Event]）。这里补上 `%` 转义。
  try {
    const util = domtoimage.impl && domtoimage.impl.util
    if (util && !(util as any).__percentPatched) {
      util.escapeXhtml = (s: string) =>
        String(s).replace(/%/g, '%25').replace(/#/g, '%23').replace(/\n/g, '%0A')
      ;(util as any).__percentPatched = true
    }
  } catch (e) { /* 忽略：老版本无该内部结构时跳过 */ }

  // 头像等外链图片（q2.qlogo.cn / baidu / favicone 等）没有 CORS 头，
  // dom-to-image 光栅化时会因跨域/混合内容(http)污染画布，导致 toBlob 报错「图片生成失败」。
  // 所以先用 Obsidian 的 requestUrl 把外链图片抓下来内联成 base64，再截图。
  const restores = await inlineExternalImages(bubble)
  // 临时解除滚动容器的高度限制，避免只截到可视区域（内容超过 max-height 时）
  const prevMaxHeight = bubble.style.maxHeight
  const prevOverflow = bubble.style.overflow
  bubble.style.maxHeight = 'none'
  bubble.style.overflow = 'visible'

  try {
    // 显式给出宽高 + 占位图，避免个别图片导致整体失败（[object Event]）
    const blob = await domtoimage.toBlob(bubble, {
      width: bubble.scrollWidth,
      height: bubble.scrollHeight,
      imagePlaceholder: TRANSPARENT_PX,
      cacheBust: true,
    })
    try {
      // ClipboardItem api 火狐不兼容
      const clipboardItemInput = new window.ClipboardItem({ 'image/png': blob });
      await navigator.clipboard.write([clipboardItemInput])
      new Notice("已将图片复制到剪切板")
    } catch (clipErr) {
      console.error("写入剪切板失败：", clipErr)
      new Notice("图片已生成，但写入剪切板失败（可能是权限限制）")
    }
  } catch (error: any) {
    const msg = error?.message || (error instanceof Event ? '图片加载失败(可能有头像无法访问)' : String(error))
    new Notice("图片生成失败：" + msg)
    console.error('dom-to-image 失败：', error);
  } finally {
    // 还原临时样式与图片 src
    bubble.style.maxHeight = prevMaxHeight
    bubble.style.overflow = prevOverflow
    restores.forEach((fn) => fn())
  }
}

// 1x1 透明像素，作为无法加载图片时的占位，避免 dom-to-image 整体报错
const TRANSPARENT_PX = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='

// 把 bubble 内所有外链 <img> 抓取并内联为 base64 data URL，返回一组「还原 src」的函数。
// 抓取失败的图片会被替换成透明占位，保证截图时不再有任何 http 外链残留。
async function inlineExternalImages(bubble: HTMLElement): Promise<Array<() => void>> {
  const restores: Array<() => void> = []
  const imgs = Array.from(bubble.querySelectorAll('img')) as HTMLImageElement[]
  await Promise.all(imgs.map(async (img) => {
    const src = img.getAttribute('src') || ''
    // 只处理 http(s) 外链；本地 app://、data: 等跳过
    if (!/^https?:\/\//i.test(src)) return
    restores.push(() => img.setAttribute('src', src))
    try {
      const res = await requestUrl({ url: src })
      const headers: any = res.headers || {}
      let mime = headers['content-type'] || headers['Content-Type'] || 'image/png'
      // content-type 不是图片（如返回了 html/重定向页）时，退回透明占位，避免污染 SVG
      if (!/^image\//i.test(mime)) { img.setAttribute('src', TRANSPARENT_PX); return }
      const dataUrl = `data:${mime};base64,${arrayBufferToBase64(res.arrayBuffer)}`
      img.setAttribute('src', dataUrl)
    } catch (e) {
      // 抓取失败：替换成透明占位（而不是保留 http 外链），否则 dom-to-image 会整体失败
      console.warn('内联图片失败，用占位替代：', src, e)
      img.setAttribute('src', TRANSPARENT_PX)
    }
  }))
  return restores
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  let binary = ''
  const bytes = new Uint8Array(buffer)
  const chunk = 0x8000 // 分块，避免超长参数栈溢出
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + chunk)) as any)
  }
  return window.btoa(binary)
}
