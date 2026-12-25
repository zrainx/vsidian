// @vitest-environment jsdom
// 大纲默认位置（设置 editor.outlineSide = left）：左侧栏新增「大纲」页签
// （与文件 / 源代码管理并列），大纲工具条/滑块/面板移入左侧栏大纲页容器，
// 右侧栏只保留反链/出链；设置可热切换回右侧栏面板。
import { describe, it, expect } from 'vitest'
import { WebviewSyncController, type VsCodeBridge } from '../../src/webview/syncController'
import { mountTestController } from './mountTestController'
import type { WebviewToHost } from '../../src/shared/protocol'
import { installLocale } from '../../src/shared/i18n'
import { zhCn } from '../../src/shared/locales/zh-cn'

installLocale('zh-cn', zhCn)

if (typeof Range !== 'undefined' && Range.prototype.getClientRects === undefined) {
  ;(Range.prototype as unknown as { getClientRects(): DOMRectList }).getClientRects =
    () => [] as unknown as DOMRectList
  ;(Range.prototype as unknown as { getBoundingClientRect(): DOMRect }).getBoundingClientRect =
    () => new DOMRect(0, 0, 0, 0)
}

const DOC_URI = 'file:///d%3A/notes/outline-left.md'
const DOC = [
  '# 文档主标题',
  '',
  '## 第一节',
  '',
  '正文。',
  '',
].join('\n')

interface Harness {
  bridge: VsCodeBridge
  sent: WebviewToHost[]
}

function makeBridge(): Harness {
  const sent: WebviewToHost[] = []
  let state: Record<string, unknown> | undefined
  const bridge: VsCodeBridge = {
    postMessage: (m) => sent.push(m as WebviewToHost),
    getState: <T,>() => state as T | undefined,
    setState: (s) => { state = s as Record<string, unknown> },
  }
  return { bridge, sent }
}

function mount(h: Harness): { c: WebviewSyncController; parent: HTMLElement } {
  const c = new WebviewSyncController(h.bridge)
  const parent = document.createElement('div')
  document.body.appendChild(parent)
  mountTestController(c, parent)
  c.handleHostMessage({ kind: 'init', sessionId: 's1', docUri: DOC_URI, version: 1, text: DOC })
  return { c, parent }
}

function snapshot(c: WebviewSyncController, open: boolean, page: 'files' | 'git' | 'outline'): void {
  c.handleHostMessage({
    kind: 'workspaceFiles.snapshot', open, loading: false, canCreate: false, entries: [], tabs: [], page,
  })
}

function outlineProbe(c: WebviewSyncController, h: Harness) {
  const before = h.sent.length
  c.handleHostMessage({ kind: 'view.state.request' })
  const msg = h.sent.slice(before).find((m) => m.kind === 'view.state') as
    Extract<WebviewToHost, { kind: 'view.state' }> | undefined
  return msg?.outline
}

describe('大纲默认位于左侧栏页签（editor.outlineSide = left）', () => {
  it('挂载后大纲三件套在左侧栏大纲页容器内，右侧栏只留反链/出链并隐藏大纲按钮', () => {
    const h = makeBridge()
    const { parent } = mount(h)
    const left = parent.querySelector<HTMLElement>('.vsidian-file-sidebar')!
    const page = left.querySelector<HTMLElement>('.vsidian-outline-page')!
    expect(page.querySelector('.vsidian-outline-toolbar')).toBeTruthy()
    expect(page.querySelector('.vsidian-outline-slider')).toBeTruthy()
    expect(page.querySelector('.vsidian-outline-panel')).toBeTruthy()
    const sidebar = parent.querySelector<HTMLElement>('.vsidian-sidebar')!
    expect(sidebar.querySelector('.vsidian-outline-panel')).toBeNull()
    expect(sidebar.classList.contains('vsidian-outline-external')).toBe(true)
    const outlineTab = left.querySelector<HTMLButtonElement>('[data-page="outline"]')!
    expect(outlineTab.hidden).toBe(false)
    expect(outlineTab.getAttribute('aria-label')).toBe(zhCn['outline.label'])
  })

  it('切到左侧栏「大纲」页签：大纲页容器显示、面板 active 且条目渲染；离开页签即隐藏', () => {
    const h = makeBridge()
    const { c, parent } = mount(h)
    snapshot(c, true, 'files')
    const left = parent.querySelector<HTMLElement>('.vsidian-file-sidebar')!
    expect(left.classList.contains('vsidian-show-outline')).toBe(false)
    expect(outlineProbe(c, h)?.active).toBe(false)

    snapshot(c, true, 'outline')
    expect(left.classList.contains('vsidian-show-outline')).toBe(true)
    expect(left.classList.contains('vsidian-outline-active')).toBe(true)
    const probe = outlineProbe(c, h)
    expect(probe?.side).toBe('left')
    expect(probe?.active).toBe(true)
    expect(probe?.items.map((item) => item.text)).toEqual(['文档主标题', '第一节'])

    // 右键菜单挂在大纲当前宿主（左侧栏大纲页容器）内
    const item = parent.querySelector<HTMLElement>('.vsidian-outline-item')!
    item.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 120, clientY: 80 }))
    const menu = parent.querySelector<HTMLElement>('.vsidian-outline-menu')
    expect(menu).toBeTruthy()
    expect(menu!.parentElement).toBe(left.querySelector('.vsidian-outline-page'))
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    expect(parent.querySelector('.vsidian-outline-menu')).toBeNull()

    snapshot(c, true, 'files')
    expect(left.classList.contains('vsidian-show-outline')).toBe(false)
    expect(outlineProbe(c, h)?.active).toBe(false)
  })

  it('左侧模式下 outlineToggle / outlineSearch 命令经宿主切页签，快照回发后聚焦搜索框', () => {
    const h = makeBridge()
    const { c, parent } = mount(h)
    snapshot(c, true, 'files')
    c.handleHostMessage({ kind: 'ui.command', op: 'outlineSearch' })
    expect(h.sent).toContainEqual({ kind: 'workspaceFiles.scm', action: 'outline' })
    snapshot(c, true, 'outline')
    expect(document.activeElement).toBe(parent.querySelector('.vsidian-outline-search'))
    // 再触发 outlineToggle：当前在大纲页 → 请求切回文件页
    c.handleHostMessage({ kind: 'ui.command', op: 'outlineToggle' })
    expect(h.sent.at(-1)).toEqual({ kind: 'workspaceFiles.scm', action: 'files' })
  })

  it('设置热切换回右侧栏：大纲三件套回到右侧栏、左侧栏页签隐藏；再切回左侧恢复', () => {
    const h = makeBridge()
    const { c, parent } = mount(h)
    const left = parent.querySelector<HTMLElement>('.vsidian-file-sidebar')!
    const sidebar = parent.querySelector<HTMLElement>('.vsidian-sidebar')!
    const panel = parent.querySelector<HTMLElement>('.vsidian-outline-panel')!

    c.handleHostMessage({ kind: 'settings.snapshot', values: { 'editor.outlineSide': 'right' } })
    expect(left.querySelector('[data-page="outline"]')!.hasAttribute('hidden')).toBe(true)
    expect(sidebar.querySelector('.vsidian-outline-panel')).toBe(panel)
    expect(sidebar.querySelector('.vsidian-outline-toolbar')).toBeTruthy()
    expect(sidebar.classList.contains('vsidian-outline-external')).toBe(false)
    snapshot(c, false, 'files')
    expect(outlineProbe(c, h)?.side).toBe('right')

    c.handleHostMessage({ kind: 'settings.snapshot', values: { 'editor.outlineSide': 'left' } })
    expect(left.querySelector('[data-page="outline"]')!.hasAttribute('hidden')).toBe(false)
    expect(left.querySelector('.vsidian-outline-panel')).toBe(panel)
    snapshot(c, true, 'outline')
    expect(outlineProbe(c, h)?.side).toBe('left')
    expect(outlineProbe(c, h)?.active).toBe(true)
  })

  it('设置为右侧时遗留的大纲页签快照按文件页展示（不出现空白左栏）', () => {
    const h = makeBridge()
    const { c, parent } = mount(h)
    c.handleHostMessage({ kind: 'settings.snapshot', values: { 'editor.outlineSide': 'right' } })
    snapshot(c, true, 'outline')
    const left = parent.querySelector<HTMLElement>('.vsidian-file-sidebar')!
    expect(left.classList.contains('vsidian-show-outline')).toBe(false)
    expect(left.classList.contains('vsidian-show-scm')).toBe(false)
    expect(outlineProbe(c, h)?.side).toBe('right')
  })
})
