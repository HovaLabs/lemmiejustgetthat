import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright'

const editor = 'http://127.0.0.1:4301'
const site = 'http://127.0.0.1:4302'
const documentHtml = `<!doctype html>
  <head>
    <script defer data-editor-origin="${editor}" src="/bridge.js"></script>
    <style>
      body { margin: 60px; font: 16px system-ui }
      h1 { text-transform:uppercase }
      section { display:flex; gap:20px }
      article { width:160px; height:100px; background:beige }
    </style>
  </head>
  <body>
    <h1>Grooming</h1>
    <section><article>First</article><article>Second</article></section>
    <section id="later"><article>Another row</article></section>
    <button onclick="this.innerText='Opened'">Open</button>
    <p>Read <strong>more</strong></p>
  </body>`

// Echo bridge commits into draft syncs just like the inspector, over two
// different origins. No project or app-specific editing hooks are used.
async function mount(t) {
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 1350, height: 900 } })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  t.after(() => assert.deepEqual(errors, []))
  page.setDefaultTimeout(4000)
  const bundle = await readFile(new URL('../dist/bridge.js', import.meta.url), 'utf8')
  await page.route('**/*', async request => {
    const url = request.request().url()
    if (url === site + '/bridge.js') return request.fulfill({
      contentType: 'text/javascript', body: 'document.currentScript.remove();\n' + bundle,
    })
    if (url.startsWith(site)) return request.fulfill({ contentType: 'text/html', body: documentHtml })
    return request.fulfill({
      contentType: 'text/html',
      body: `<script>
      window.state = {type:'sync',editing:true,free:false,edits:[],scope:'instance',device:'adaptive'}
      window.sync = () => frames[0].postMessage(state, '${site}')
      onmessage = ({data}) => {
        if(data.type === 'typing') window.typing = data.active
        if(data.type === 'flushed') window.submitted = state.edits.length
        if(data.type === 'selection') window.selected = data.target
        if(data.type === 'edit') { state.edits.push(data.edit); sync() }
        if(data.type === 'undo') { state.edits.pop(); sync() }
        if(data.type === 'ready') { window.ready = data.route; sync() }
      }
      </script><iframe src="${site}/" width="1100" height="650"></iframe>`,
    })
  })
  await page.goto(editor)
  await page.waitForFunction(() => window.ready === '/')
  const frame = page.frames()[1]
  return { page, frame, edits: () => page.evaluate(() => state.edits) }
}

test('Apply flushes the active text run before acknowledging the submission', async t => {
  const { page, frame, edits } = await mount(t)
  await frame.locator('p').dblclick({ position: { x: 20, y: 10 } })
  await frame.locator('[contenteditable]').fill('Explore ')
  await page.waitForFunction(() => window.typing)
  await page.evaluate(origin => frames[0].postMessage({type:'flush'}, origin), site)
  await page.waitForFunction(() => window.submitted === 1 && !window.typing)
  assert.equal((await edits())[0].change.text, 'Explore ')
  assert.equal(await frame.locator('p strong').innerText(), 'more')
})

test('inline copy, undo, navigation, viewport scopes and Preview mode', async t => {
  const { page, frame, edits } = await mount(t)
  await frame.locator('h1').dblclick()
  await frame.locator('[contenteditable]').fill('Happy dogs')
  await page.keyboard.press('Enter')
  await frame.waitForFunction(() => document.querySelector('h1').textContent === 'Happy dogs')
  const [copy] = await edits()
  assert.equal(copy.target.text, 'Grooming')
  assert.equal(copy.target.tag, 'h1')
  assert.equal(copy.viewport.width, 1100)
  assert.equal(copy.change.text, 'Happy dogs')
  await page.evaluate(() => {
    state.edits.push({...state.edits[0], id:'color', device:'mobile', change:{kind:'style', styles:{color:'red'}}})
    sync()
  })
  const heading = frame.locator('h1')
  const color = () => heading.evaluate(el => getComputedStyle(el).color)
  assert.notEqual(await color(), 'rgb(255, 0, 0)')
  await page.locator('iframe').evaluate(el => el.width = '390')
  await frame.waitForFunction(() => getComputedStyle(document.querySelector('h1')).color === 'rgb(255, 0, 0)')
  await frame.evaluate(() => history.pushState({}, '', '/next'))
  await frame.waitForFunction(() => document.querySelector('h1').textContent === 'Grooming')
  await frame.evaluate(() => history.back())
  await frame.waitForFunction(() => document.querySelector('h1').textContent === 'Happy dogs')
  await frame.locator('button').click()
  assert.equal(await frame.locator('button').innerText(), 'Open')
  await page.keyboard.press('Control+z')
  await page.waitForFunction(() => state.edits.length === 1)
  await page.evaluate(() => { state.editing = false; sync() })
  await frame.locator('button').click()
  assert.equal(await frame.locator('button').innerText(), 'Opened')
})

test('snap reorder, resize, free move and replay preserve the original element identity', async t => {
  const { page, frame, edits } = await mount(t)
  const first = frame.getByText('First', {exact:true})
  const second = frame.getByText('Second', {exact:true})
  await first.dragTo(second, { targetPosition: { x:130, y:50 } })
  await frame.waitForFunction(() => document.querySelector('article').innerText === 'Second')
  const [move] = await edits()
  assert.equal(move.change.kind, 'move')
  assert.equal(move.change.position, 'after')
  assert.equal(move.target.parentLayout.display, 'flex')
  const handle = frame.locator('visual-edit-overlay [data-handle="se"]')
  const rect = await handle.boundingBox()
  await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2)
  await page.mouse.down()
  await page.mouse.move(rect.x + rect.width / 2 + 24, rect.y + rect.height / 2 + 36, {steps:5})
  await page.mouse.up()
  await page.waitForFunction(() => state.edits.length === 2)
  assert.equal((await edits())[1].change.styles.width, '184px')
  assert.equal((await edits())[1].target.selector, move.target.selector)
  await page.evaluate(() => { state.free = true; sync() })
  await first.dragTo(second)
  await page.evaluate(() => { state.free = false; sync() })
  await page.waitForFunction(() => state.edits.length === 3)
  assert.match((await edits())[2].change.styles.translate, /^-/)
  await frame.goto(site + '/')
  await frame.waitForFunction(() => document.querySelector('article').innerText === 'Second')
  assert.equal((await first.boundingBox()).width, 184)
  await page.evaluate(() => { state.edits = []; sync() })
  await frame.waitForFunction(() => document.querySelector('article').innerText === 'First')
  assert.equal((await first.boundingBox()).width, 160)
})

test('drag between peer rows uses an insertion point and remains reversible',async t=>{
  const {page, frame, edits} = await mount(t)
  const first = frame.getByText('First',{exact:true})
  await first.dragTo(frame.getByText('Another row'),{targetPosition:{x:10,y:55}})
  await frame.waitForFunction(()=>document.querySelector('#later').firstElementChild.textContent==='First')
  const [move] = await edits()
  assert.equal(move.change.kind,'move')
  assert.equal(move.change.position,'before')
  await page.evaluate(()=>{ state.edits=[];sync() })
  await frame.waitForFunction(()=>document.querySelector('article').textContent==='First')
})

test('an added layer follows a scrolled panel, moves freely, resizes and leaves the page intact', async t => {
  const {page, frame, edits} = await mount(t)
  await frame.evaluate(() => {
    const panel = document.createElement('div')
    panel.id = 'panel'
    panel.style.cssText = 'height:180px; overflow:auto; width:420px'
    const spacer = document.createElement('p')
    spacer.style.cssText = 'height:1000px;margin:0'
    panel.append(spacer)
    document.body.prepend(panel)
    panel.scrollTop = 460
  })
  const panel = frame.locator('#panel')
  const originalStyle = await panel.getAttribute('style')
  await page.evaluate(origin => frames[0].postMessage({type:'place',content:{kind:'text',text:'Type here'}}, origin), site)
  await panel.click({position:{x:60,y:70}})
  const added = panel.locator('p[id^="visual-edit-"]')
  await added.locator('[contenteditable]').waitFor()
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => !window.typing)
  const [insert] = await edits()
  assert.equal(insert.change.container.selector, '#panel')
  assert.equal(insert.change.scroll.top, 460)
  assert.ok(insert.change.y <= 1)
  const before = await added.boundingBox()
  assert.ok(Math.abs(before.y + before.height / 2 - (await panel.boundingBox()).y - 70) < 1)

  async function drag(locator, dx, dy) {
    const rect = await locator.boundingBox()
    const x = rect.x + rect.width / 2
    const y = rect.y + rect.height / 2
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + dx, y + dy, {steps:4})
    await page.mouse.up()
  }
  await drag(added, 26, 14)
  await page.waitForFunction(() => state.edits.length === 2)
  assert.equal((await edits())[1].change.styles.translate, '26px 14px')
  await frame.waitForFunction(() => getComputedStyle(document.querySelector('#panel p[id]')).translate === '26px 14px')
  await drag(frame.locator('visual-edit-overlay [data-handle="e"]'), 10, 24)
  await page.waitForFunction(() => state.edits.length === 3)
  assert.equal((await edits())[2].change.styles.width, '250px')
  await frame.waitForFunction(() => document.querySelector('#panel p[id]').offsetWidth === 250)
  assert.equal((await added.boundingBox()).x, before.x + 26)
  await frame.evaluate(() => history.pushState({}, '', '/other'))
  await added.waitFor({state:'detached'})
  assert.equal(await panel.getAttribute('style'), originalStyle)
  await frame.evaluate(() => history.back())
  await added.waitFor()
  assert.equal((await added.boundingBox()).width, 250)
  await page.evaluate(() => { state.edits = []; sync() })
  await added.waitFor({state:'detached'})
  assert.equal(await panel.getAttribute('style'), originalStyle)
  assert.equal(await panel.locator('p').count(), 1)
})
