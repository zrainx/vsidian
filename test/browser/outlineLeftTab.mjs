// 大纲默认位于左侧栏「大纲」页签的原生浏览器回归：真实布局（Chromium）下
// 验证左侧栏页签/大纲面板真实绘制、工具条与滑块按左栏宽度铺满、条目点击
// 跳转；设置切到右侧栏后大纲回到右侧栏原位、左侧页签隐藏。
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { artifactPath, build, chromium, loadFixtureScript } from './runtime.mjs'
import { buildZhLocaleIsland } from './localeIsland.mjs'

const root = fileURLToPath(new URL('../../', import.meta.url))
const { islandHtml, zhCnMessages: zhCn } = await buildZhLocaleIsland(root)
const output = artifactPath(root, 'outlineLeftTab/main.js')
await build({ entryPoints: [path.join(root, 'test/browser/outlineLeftTabFixture.ts')],
  bundle: true, outfile: output, format: 'iife', loader: { '.svg': 'file' }, assetNames: 'assets/[name]' })

const DOC = ['# 总标题', '', '## 第二章', '', '正文。', '', '### 小节', '', '更多正文。', ''].join('\n')

const browser = await chromium.launch({ headless: true,
  channel: process.env.VSIDIAN_TEST_BROWSER_CHANNEL || undefined })
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, reducedMotion: 'reduce' })
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.setContent(`<style>
    body { --vscode-font-family: 'Segoe UI', 'Microsoft YaHei', sans-serif;
      --vscode-editor-background: #1e1e1e; --vscode-editor-foreground: #dedede;
      --vscode-sideBar-background: #242424; --vscode-sideBar-foreground: #ddd;
      --vscode-panel-border: #393939; --vscode-list-activeSelectionBackground: #264f78;
      --vscode-list-activeSelectionForeground: #fff; --vscode-list-hoverBackground: #303030;
      --vscode-focusBorder: #007fd4; --vscode-descriptionForeground: #a5a5a5;
      --vscode-menu-background: #2e3033; --vscode-errorForeground: #f48771;
      --vscode-toolbar-hoverBackground: #333; --vscode-button-background: #0e639c;
      --vscode-input-background: #333; --vscode-editorIndentGuide-background: #444;
      --vscode-editorWidget-border: #555; --vscode-input-placeholderForeground: #888;
      --vscode-editor-findMatchHighlightBackground: rgba(234,146,25,0.35); }
    </style>${islandHtml}<div id="app"></div>`)
  await page.addStyleTag({ path: output.replace(/\.js$/, '.css') })
  await loadFixtureScript(page, output)
  await page.evaluate((text) => window.initOutlineLeft(text), DOC)
  await page.evaluate(() => window.filesSnapshot({
    kind: 'workspaceFiles.snapshot', open: true, loading: false, canCreate: false, entries: [], tabs: [], page: 'outline',
  }))
  await page.locator('.vsidian-outline-item').first().waitFor()

  const left = page.locator('.vsidian-file-sidebar')
  const leftBox = await left.boundingBox()
  assert.ok(leftBox && leftBox.width > 150, `左侧栏应真实展开（宽度 ${leftBox?.width}）`)
  const panel = page.locator('.vsidian-file-sidebar .vsidian-outline-panel')
  const panelBox = await panel.boundingBox()
  assert.ok(panelBox && panelBox.x >= leftBox.x - 1 && panelBox.x + panelBox.width <= leftBox.x + leftBox.width + 1,
    `大纲面板应位于左侧栏内（面板 ${JSON.stringify(panelBox)} / 左栏 ${JSON.stringify(leftBox)}）`)
  const toolbarBox = await page.locator('.vsidian-file-sidebar .vsidian-outline-toolbar').boundingBox()
  const sliderBox = await page.locator('.vsidian-file-sidebar .vsidian-outline-slider').boundingBox()
  assert.ok(toolbarBox && Math.abs(toolbarBox.width - (leftBox.width - 1)) <= 1.5,
    `大纲工具条应铺满左栏宽（${toolbarBox?.width} vs ${leftBox.width - 1}）`)
  assert.ok(sliderBox && Math.abs(sliderBox.width - (leftBox.width - 1)) <= 1.5,
    `折叠滑块行应铺满左栏宽（${sliderBox?.width} vs ${leftBox.width - 1}）`)
  // 面板真实绘制（中心点命中面板内）
  const panelHit = await page.evaluate(() => {
    const el = document.querySelector('.vsidian-file-sidebar .vsidian-outline-panel')
    const r = el.getBoundingClientRect()
    const hit = document.elementFromPoint(r.left + 24, r.top + 12)
    return !!hit && el.contains(hit)
  })
  assert.equal(panelHit, true, '左侧栏大纲面板应真实绘制（elementFromPoint 命中）')

  // 页签：三个 tab，大纲选中
  const header = page.locator('.vsidian-file-sidebar-header')
  assert.equal(await header.locator('[role=tab]').count(), 3)
  const outlineTab = header.getByRole('tab', { name: zhCn['outline.label'] })
  assert.equal(await outlineTab.getAttribute('aria-selected'), 'true')
  const tabBox = await outlineTab.boundingBox()
  assert.ok(tabBox && tabBox.width > 0 && tabBox.y >= leftBox.y && tabBox.y < leftBox.y + leftBox.height,
    '大纲页签应真实绘制在左侧栏头部')

  // 右侧栏只留反链/出链：大纲按钮隐藏、右侧无大纲面板
  const rightToggleDisplay = await page.locator('.vsidian-sidebar-toolbar .vsidian-outline-toggle')
    .evaluate((el) => getComputedStyle(el).display)
  assert.equal(rightToggleDisplay, 'none', '大纲在左侧时右侧栏大纲按钮应隐藏')
  assert.equal(await page.locator('.vsidian-sidebar .vsidian-outline-panel').count(), 0)

  // 真实鼠标点击条目跳转（第二章 = 第 3 行）
  await page.locator('.vsidian-outline-item').nth(1).click()
  await page.waitForTimeout(80)
  const caret = await page.evaluate(() => window.readOutlineLeftCaret())
  assert.equal(caret.line, 3, `点击第二条大纲应跳到标题行 3，实际 ${caret.line}`)

  // 设置切回右侧栏：左侧页签隐藏，大纲移回右侧栏
  await page.evaluate(() => window.applyOutlineLeftSettings({ 'editor.outlineSide': 'right' }))
  assert.equal(await outlineTab.isVisible(), false, '切到右侧后左侧栏大纲页签应隐藏')
  assert.equal(await page.locator('.vsidian-sidebar .vsidian-outline-panel').count(), 1)
  assert.equal(await page.locator('.vsidian-file-sidebar .vsidian-outline-panel').count(), 0)
  await page.evaluate(() => window.controller.handleHostMessage({ kind: 'sidebar.test.click' }))
  await page.waitForTimeout(60)
  const rightHit = await page.evaluate(() => {
    const el = document.querySelector('.vsidian-sidebar .vsidian-outline-panel')
    const r = el.getBoundingClientRect()
    if (!r.width || !r.height) return false
    const hit = document.elementFromPoint(r.left + 24, r.top + 12)
    return !!hit && el.contains(hit)
  })
  assert.equal(rightHit, true, '切回右侧栏后大纲面板应真实绘制')

  // 再切回左侧：页签恢复显示且选中（宿主页面仍是大纲页）
  await page.evaluate(() => window.applyOutlineLeftSettings({ 'editor.outlineSide': 'left' }))
  assert.equal(await outlineTab.isVisible(), true, '切回左侧后大纲页签应恢复显示')
  const backHit = await page.evaluate(() => {
    const el = document.querySelector('.vsidian-file-sidebar .vsidian-outline-panel')
    const r = el.getBoundingClientRect()
    if (!r.width || !r.height) return false
    const hit = document.elementFromPoint(r.left + 24, r.top + 12)
    return !!hit && el.contains(hit)
  })
  assert.equal(backHit, true, '切回左侧后大纲面板应真实绘制')

  assert.deepEqual(errors, [], `页面不应有运行时错误：${errors.join('; ')}`)
  console.log('outlineLeftTab: 全部断言通过（左侧页签绘制/宽度/点击跳转/设置热切换）')
} finally {
  await browser.close()
}
