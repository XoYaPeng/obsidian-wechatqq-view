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

  // 记录本代码块容器与其上下文，供「悬停占位 + Ctrl+V 一键替换」时反查。
  // 每次重渲染 el 都是新的，这里每次都重新登记。
  el.classList.add('cv-chat-block-root')
  ;(el as any).__cvChatBlock = codeBlock_this
  ensureHoverPasteListener()

  el.oncontextmenu = (e)=>{
    e.preventDefault() // 不然新的菜单不弹出

    // 右键点在某个 [图片] 占位卡片上时，优先替换「这一个」占位（卡片上的行号由
    // src/Core/render.ts 写入），而不是块内第一个未填的占位。
    const card = (e.target as HTMLElement)?.closest?.('.cvfc-pasteable') as HTMLElement | null
    const targetLine = card?.dataset?.qqPlaceholderLine
    const hitLine = targetLine != null ? Number(targetLine) : -1

    // let menu = new Menu(main_this.app)，不加构造参数也可以
    let menu = new Menu()
    if (hitLine >= 0) {
      menu.addItem((item)=>{
        const itemDom = (item as any).dom as HTMLElement;
        itemDom.addClass("type-enhance-menu");
        item
            .setTitle("粘贴媒体替换此占位")
            .setIcon("file-plus")
            .onClick(() => {
              tryPasteOrArm(codeBlock_this, hitLine)
            })
      })
    }
    menu.addItem((item)=>{
      const itemDom = (item as any).dom as HTMLElement;
				itemDom.addClass("type-enhance-menu");
				item
						.setTitle(hitLine >= 0 ? "粘贴媒体到此聊天（下一个占位）" : "粘贴媒体到此聊天")
            .setIcon("clipboard-paste")
            .onClick(() => {
              tryPasteOrArm(codeBlock_this)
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

/* ========== 粘贴后的滚动位置保持 ==========
 *
 * 改写源文件后 Obsidian 会重建代码块的 DOM，新容器的 scrollTop 是 0，
 * 而代码块本身带 `max-height + overflow-y: scroll`（见 styles.scss），
 * 于是表现为「每粘一张图，框就跳回第一行」。
 *
 * 这里在改写前记下滚动位置，代码块下次渲染时（main.ts 的注册包装里调用
 * restoreBlockScroll）再恢复回去。key 用「源文件路径 + 代码块起始行」，
 * 替换占位不会改变行数，所以这个 key 在重建前后是稳定的。
 */
const pendingScroll = new Map<string, number>()

const scrollKey = (sourcePath: string, lineStart: number): string => `${sourcePath}:${lineStart}`

/** 代码块渲染完成后调用：若刚刚因粘贴触发过重建，则把滚动位置还原 */
export function restoreBlockScroll(el: HTMLElement, ctx: any): void {
  const sourcePath: string = ctx?.sourcePath || ""
  const section = ctx?.getSectionInfo ? ctx.getSectionInfo(el) : null
  if (!section) return
  const key = scrollKey(sourcePath, section.lineStart)
  const top = pendingScroll.get(key)
  if (top == null) return
  pendingScroll.delete(key)
  // 图片是异步加载的，高度要等一会儿才稳定；分几次设置，直到内容撑开为止。
  const apply = () => { if (el.isConnected) el.scrollTop = top }
  apply()
  requestAnimationFrame(apply)
  setTimeout(apply, 60)
  setTimeout(apply, 200)
  setTimeout(apply, 500)
}

let pendingMediaPaste: { codeBlock: any; targetBlockLine: number } | null = null
let mediaPasteListenerRegistered = false
let hoverPasteListenerRegistered = false
// 程序触发粘贴（webContents.paste()/execCommand）进行中：让全局粘贴监听放行，
// 由 grabMediaViaExecPaste 的隐藏接收器独占这次事件，避免「悬停粘贴」抢着处理造成重复。
let execPasteInProgress = false

// 一键替换：鼠标悬停在某个 [视频]/[图片] 占位卡片上时直接按 Ctrl+V，
// 就用这次真实粘贴事件里的文件替换那个占位（微信视频只有真实粘贴事件才拿得到）。
function ensureHoverPasteListener(): void {
  if (hoverPasteListenerRegistered) return
  document.addEventListener('paste', handleHoverMediaPaste, true)
  hoverPasteListenerRegistered = true
}

function handleHoverMediaPaste(event: ClipboardEvent): void {
  // 程序触发的粘贴进行中 → 放行，让隐藏接收器接住（否则会重复处理并多弹提示）
  if (execPasteInProgress) return
  // 已被右键「锁定占位」的流程优先，交给 handleArmedMediaPaste 处理
  if (pendingMediaPaste) return
  const card = document.querySelector('.cvfc-pasteable:hover') as HTMLElement | null
  if (!card) return // 没悬停在占位卡片上 → 放行默认粘贴
  const file = getPastedMediaFile(event.clipboardData)
  if (!file) return // 悬停了但粘的不是媒体 → 放行
  const root = card.closest('.cv-chat-block-root') as HTMLElement | null
  const codeBlock = root ? (root as any).__cvChatBlock : null
  if (!codeBlock) return
  const lineAttr = card.dataset?.qqPlaceholderLine
  const hitLine = lineAttr != null ? Number(lineAttr) : -1
  event.preventDefault()
  event.stopImmediatePropagation()
  pasteClipboardMediaToBlock(codeBlock, hitLine, file)
}

function armMediaPaste(codeBlock: any, targetBlockLine: number): void {
  pendingMediaPaste = { codeBlock, targetBlockLine }
  if (!mediaPasteListenerRegistered) {
    document.addEventListener('paste', handleArmedMediaPaste, true)
    mediaPasteListenerRegistered = true
  }
  new Notice("已锁定此媒体占位，请按 Ctrl+V 粘贴视频")
}

// 右键点击时先尝试直接读剪贴板（图片位图可行）；读不到（微信视频走不了剪贴板 API）
// 就借一次程序触发的真实粘贴（execCommand('paste')，即 Obsidian 右键「粘贴」用的机制）
// 直接拿到视频文件；若该命令被环境禁用，再回退到「锁定占位 + 手动 Ctrl+V」。
async function tryPasteOrArm(codeBlock: any, targetBlockLine = -1): Promise<void> {
  try {
    const media = await readClipboardMedia()
    if (media) { await pasteClipboardMediaToBlock(codeBlock, targetBlockLine); return }
  } catch (e) {
    console.debug("直接读剪贴板失败，改用真实粘贴：", e)
  }

  // 借程序粘贴一步拿到视频文件（真·一键）
  const file = await grabMediaViaExecPaste()
  if (file) { await pasteClipboardMediaToBlock(codeBlock, targetBlockLine, file); return }

  // 兜底：命令被禁用/没拿到文件 → 锁定占位，请用户手动 Ctrl+V
  armMediaPaste(codeBlock, targetBlockLine)
}

// 用一个隐藏的可编辑元素承接 execCommand('paste')，从真实粘贴事件里取出媒体文件。
// 这就是 Obsidian 右键「粘贴」能拿到微信视频的同款机制。
function grabMediaViaExecPaste(): Promise<File | null> {
  return new Promise((resolve) => {
    execPasteInProgress = true
    const sink = document.createElement('div')
    sink.contentEditable = 'true'
    sink.setAttribute('style', 'position:fixed;left:-9999px;top:0;width:1px;height:1px;opacity:0;')
    document.body.appendChild(sink)

    const activeEl = document.activeElement as HTMLElement | null
    let settled = false
    const finish = (file: File | null) => {
      if (settled) return
      settled = true
      execPasteInProgress = false
      sink.removeEventListener('paste', onPaste, true)
      sink.remove()
      try { activeEl?.focus?.() } catch (_) {}
      resolve(file)
    }
    const onPaste = (ev: ClipboardEvent) => {
      ev.preventDefault()
      ev.stopImmediatePropagation()
      finish(getPastedMediaFile(ev.clipboardData))
    }

    sink.addEventListener('paste', onPaste, true)
    sink.focus()

    // 依次尝试三种「触发真实粘贴」的办法，哪个能用就靠哪个：
    // 1) Electron remote 的 webContents.paste()（等价于 Obsidian 右键「粘贴」，主进程级）
    // 2) 网页 document.execCommand('paste')（多数环境被 Chromium 禁用）
    let triggered = false
    try {
      const electron: any = require('electron')
      const wc = electron?.remote?.getCurrentWebContents?.()
      if (wc && typeof wc.paste === 'function') { wc.paste(); triggered = true }
    } catch (_) { /* remote 不可用 */ }
    if (!triggered) {
      try { document.execCommand('paste') } catch (_) { /* 环境禁用时交给超时兜底 */ }
    }
    // 粘贴可能异步触发 paste 事件；也可能压根没触发（被禁用）。给个兜底超时。
    setTimeout(() => finish(null), 400)
  })
}

function handleArmedMediaPaste(event: ClipboardEvent): void {
  if (!pendingMediaPaste) return
  const file = getPastedMediaFile(event.clipboardData)
  if (!file) {
    new Notice("这次粘贴不是图片或视频，仍在等待媒体文件")
    return
  }
  const target = pendingMediaPaste
  pendingMediaPaste = null
  event.preventDefault()
  event.stopImmediatePropagation()
  pasteClipboardMediaToBlock(target.codeBlock, target.targetBlockLine, file)
}

function getPastedMediaFile(data: DataTransfer | null): File | null {
  if (!data) return null
  const isMedia = (file: File): boolean => {
    if (file.type.startsWith('image/') || file.type.startsWith('video/')) return true
    return /\.(png|jpe?g|gif|webp|bmp|svg|mp4|mov|m4v|webm|avi|mkv)$/i.test(file.name)
  }
  for (const file of Array.from(data.files || [])) if (isMedia(file)) return file
  for (const item of Array.from(data.items || [])) {
    const file = item.kind === 'file' ? item.getAsFile() : null
    if (file && isMedia(file)) return file
  }
  return null
}

// 右键“粘贴媒体到此聊天”：图片可直接读取；微信复制的视频必须在真实 Ctrl+V 事件中读取。
async function pasteClipboardMediaToBlock(codeBlock_this: any, targetBlockLine = -1, pastedFile: File | null = null) {
  try {
    const app = codeBlock_this.main_this?.app
    const ctx = codeBlock_this._ // MarkdownPostProcessorContext
    const el: HTMLElement = codeBlock_this.el
    if (!app || !ctx) { new Notice("无法获取上下文，粘贴失败"); return }

    // 有 pastedFile（来自真实 Ctrl+V 事件）就直接用它；否则回落到读剪贴板。
    const media = pastedFile ? await mediaFromFile(pastedFile) : await readClipboardMedia()
    if (!media) { new Notice("剪贴板里没有图片或视频文件"); return }

    const sourcePath: string = ctx.sourcePath || ""
    const file = app.vault.getAbstractFileByPath(sourcePath)
    if (!file) { new Notice("找不到源文件，粘贴失败"); return }
    const section = ctx.getSectionInfo ? ctx.getSectionInfo(el) : null
    if (!section) { new Notice("定位代码块失败（试试切到实时预览再操作）"); return }

    pendingScroll.set(scrollKey(sourcePath, section.lineStart), el.scrollTop)

    const path = await app.fileManager.getAvailablePathForAttachment(media.fileName, sourcePath)
    const tfile = await app.vault.createBinary(path, media.data)
    let embed = app.fileManager.generateMarkdownLink(tfile, sourcePath, '', '')
    if (!embed.startsWith('!')) embed = '!' + embed

    await app.vault.process(file, (data: string) => {
      const lines = data.split('\n')
      const from = section.lineStart + 1
      const to = Math.min(section.lineEnd - 1, lines.length - 1)
      let hit = -1

      if (targetBlockLine >= 0) {
        const abs = from + targetBlockLine
        if (abs >= from && abs <= to && IMG_PLACEHOLDER_RE.test(lines[abs])) hit = abs
      }
      if (hit < 0) {
        for (let i = from; i <= to; i++) { if (IMG_PLACEHOLDER_RE.test(lines[i])) { hit = i; break } }
      }

      if (hit >= 0) {
        lines[hit] = embed
        new Notice("已替换")
      } else {
        lines.splice(to + 1, 0, embed)
        new Notice("未找到占位，已插入末尾")
      }
      return lines.join('\n')
    })
  } catch (e: any) {
    new Notice("粘贴媒体失败：" + (e?.message || e))
    console.error("右键粘贴媒体失败：", e)
  }
}

type ClipboardMedia = { data: ArrayBuffer; fileName: string; kind: "图片" | "视频" }

// 从真实粘贴事件拿到的 File 里读出媒体内容（视频走这条路）
async function mediaFromFile(file: File): Promise<ClipboardMedia | null> {
  try {
    const data = await file.arrayBuffer()
    const nameExt = (file.name?.split('.').pop() || '').toLowerCase()
    const isVideo = file.type.startsWith('video/') || /^(mp4|mov|m4v|webm|avi|mkv)$/.test(nameExt)
    const kind: "图片" | "视频" = isVideo ? "视频" : "图片"
    let fileName = file.name || ''
    if (!/\.[a-z0-9]{1,10}$/i.test(fileName)) {
      const ext = nameExt || (isVideo ? mediaExtension(file.type) : 'png')
      fileName = `chat-${isVideo ? 'video' : 'image'}-${stamp()}.${ext}`
    }
    return { data, fileName, kind }
  } catch (e) {
    console.error("读取粘贴文件失败：", e)
    return null
  }
}

async function readClipboardMedia(): Promise<ClipboardMedia | null> {
  const browserClipboard = navigator.clipboard as any
  if (browserClipboard?.read) {
    try {
      const items: ClipboardItem[] = await browserClipboard.read()
      for (const item of items) {
        const type = item.types.find((value: string) => value.startsWith('video/'))
        if (!type) continue
        const blob = await item.getType(type)
        const ext = mediaExtension(type)
        return { data: await blob.arrayBuffer(), fileName: `chat-video-${stamp()}.${ext}`, kind: "视频" }
      }
    } catch (e) {
      console.debug("浏览器剪贴板未提供视频：", e)
    }
  }

  const clipboard = require('electron').clipboard
  const image = clipboard.readImage()
  if (image && !image.isEmpty()) {
    const png: Buffer = image.toPNG()
    return {
      data: png.buffer.slice(png.byteOffset, png.byteOffset + png.byteLength),
      fileName: `chat-image-${stamp()}.png`,
      kind: "图片"
    }
  }

  const fs = require('fs')
  const nodePath = require('path')
  for (const filePath of readClipboardFilePaths(clipboard)) {
    if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) continue
    const ext = nodePath.extname(filePath).toLowerCase()
    if (!['.mp4', '.mov', '.m4v', '.webm', '.avi', '.mkv'].includes(ext)) continue
    const bytes: Buffer = fs.readFileSync(filePath)
    return {
      data: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
      fileName: nodePath.basename(filePath),
      kind: "视频"
    }
  }
  return null
}

function mediaExtension(mime: string): string {
  if (mime.includes('mp4')) return 'mp4'
  if (mime.includes('quicktime')) return 'mov'
  if (mime.includes('webm')) return 'webm'
  return 'mp4'
}

function readClipboardFilePaths(clipboard: any): string[] {
  const paths = new Set<string>()
  const add = (raw: string) => {
    for (const value of raw.split(/\0|\r?\n/)) {
      const path = value.trim().replace(/^file:\/\//i, '').replace(/^"|"$/g, '')
      if (path) paths.add(decodeURIComponent(path))
    }
  }

  const formats: string[] = clipboard.availableFormats?.() || []
  for (const format of formats) {
    try {
      if (/FileNameW/i.test(format)) add(clipboard.readBuffer(format).toString('utf16le'))
      else if (/FileName/i.test(format)) add(clipboard.readBuffer(format).toString())
      else if (/uri-list/i.test(format)) add(clipboard.read(format))
    } catch (_) {}
  }
  const text = clipboard.readText?.() || ''
  if (/^(file:\/\/|[A-Za-z]:[\\/])/i.test(text.trim())) add(text)
  return Array.from(paths)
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
