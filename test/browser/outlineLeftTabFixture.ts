// 大纲默认位置（左侧栏大纲页签）浏览器夹具：装配生产控制器 + 产物 CSS，
// 经宿主消息入口驱动 init / 左侧栏快照 / 设置切换，真实布局下验证搬移。
import { WebviewSyncController } from '../../src/webview/syncController'
import { bootLocaleFromDocument } from '../../src/webview/localeBoot'
import { EditorView, keymap } from '@codemirror/view'
import { defaultKeymap } from '@codemirror/commands'
import '../../src/webview/main.css'

bootLocaleFromDocument()
const sent: unknown[] = []
let saved: unknown
const controller = new WebviewSyncController({
  postMessage(message) { sent.push(message) },
  getState: <T,>() => saved as T | undefined,
  setState(state) { saved = state },
})
controller.mount(document.getElementById('app')!, [keymap.of(defaultKeymap)])

Object.assign(window, {
  controller,
  initOutlineLeft(text: string) {
    controller.handleHostMessage({
      kind: 'init', sessionId: 'outline-left', docUri: 'file:///outline-left.md', version: 1, text,
    })
  },
  filesSnapshot(message: unknown) {
    controller.handleHostMessage(message)
  },
  applyOutlineLeftSettings(values: Record<string, unknown>) {
    controller.handleHostMessage({ kind: 'settings.snapshot', values })
  },
  readOutlineLeftCaret() {
    const view = EditorView.findFromDOM(document.querySelector('.cm-editor')!)!
    const head = view.state.selection.main.head
    return { line: view.state.doc.lineAt(head).number }
  },
})
