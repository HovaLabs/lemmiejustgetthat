import test from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { mkdir, writeFile } from 'node:fs/promises'
import { expect } from 'playwright/test'
import { isolated, session } from './helpers.mjs'
import { draft } from '../packages/server/state.mjs'

async function mount(t) {
  const home = await isolated(t)
  const dir = join(home,'app')
  await mkdir(dir)
  await writeFile(join(dir,'index.html'),`<!doctype html><style>body{padding:65px;font:22px system-ui}</style>
    <h1>Hi, I’m a<br><em>website.</em></h1>
    <p id="copy">Print workshop today</p>
    <p id="mix">Visit <strong>the museum</strong> or <a id="ticket" href="/tickets">book now</a>.</p>
    <script>
      window.ticket = document.getElementById('ticket')
      window.word = document.querySelector('strong')
      window.firstText = document.querySelector('#copy').firstChild
    </script>`)
  const state = await session(t,dir,home)
  const {app} = state
  const bar = app.getByRole('toolbar',{name:'Text formatting'})
  const mark = name => bar.getByRole('button',{name,exact:true})
  return {...state,bar,mark}
}

async function highlight(editor, start, end) {
  await editor.evaluate((el,[start,end]) => {
    const walker = document.createTreeWalker(el,NodeFilter.SHOW_TEXT)
    const range = document.createRange()
    let pos = 0
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (start >= pos && start < pos + node.length) range.setStart(node,start-pos)
      if (end <= pos + node.length) { range.setEnd(node,end-pos); break }
      pos += node.length
    }
    getSelection().removeAllRanges()
    getSelection().addRange(range)
  }, [start,end])
}

test('word formatting, safe links, re-edit, undo, persistence and Apply', async t => {
  const {page,app,bar,mark,button,cli,errors} = await mount(t)
  const copy = app.locator('#copy')
  const editor = copy.locator('[contenteditable]')
  await copy.dblclick()
  await highlight(editor,6,14)
  await page.keyboard.press('Control+b')
  await page.keyboard.press('Control+u')
  await mark('Strikethrough').click()
  const weight = bar.getByLabel('Font weight')
  await weight.fill('650')
  await weight.press('Enter')
  await bar.getByLabel('Text color').fill('#cc2200')
  await page.keyboard.press('Control+k')
  const link = bar.getByLabel('Link URL')
  await link.fill('javascript:alert(1)')
  await link.press('Enter')
  await expect(bar.getByRole('alert')).toContainText('web address')
  await link.fill('/workshop')
  await link.press('Enter')
  await page.keyboard.press('Enter')
  const anchor = copy.locator('a')
  await expect(anchor).toHaveAttribute('href','/workshop')
  await expect(anchor).toHaveText('workshop')
  await expect(anchor.locator('span')).toHaveCSS('font-weight','650')
  await expect(anchor.locator('span')).toHaveCSS('text-decoration-line','underline line-through')
  await expect(anchor.locator('span')).toHaveCSS('color','rgb(204, 34, 0)')
  await button('Undo').click()
  await expect(anchor).toHaveCount(0)
  assert.ok(await copy.evaluate(el => el.firstChild === window.firstText))
  await button('Redo').click()
  await expect(anchor).toHaveText('workshop')
  await anchor.dblclick()
  await highlight(editor,6,14)
  await mark('Clear formatting').click()
  await page.keyboard.press('Escape')
  await expect(anchor).toHaveText('workshop')
  await copy.click()
  const field = page.getByRole('textbox',{name:'Copy',exact:true})
  await field.fill('New print workshop tomorrow')
  await field.blur()
  await expect(copy).toHaveText('New print workshop tomorrow')
  await expect(anchor).toHaveText('workshop')
  await page.getByText('Saved locally').waitFor()
  await page.reload()
  await expect(anchor).toHaveText('workshop')
  await anchor.dblclick()
  await highlight(editor,10,18)
  await mark('Clear formatting').click()
  await page.getByRole('button',{name:/Apply to AI/}).click()
  const {edits} = await cli('wait','--timeout','4')
  assert.equal(edits[0].change.kind,'rich-text')
  assert.deepEqual(edits[0].change.runs[0].ranges,[{
    start:6,end:14,weight:650,color:'#cc2200',underline:true,strike:true,href:'/workshop'
  }])
  assert.deepEqual(edits.at(-1).change.runs[0].ranges,[])
  assert.deepEqual(errors,[])
})

test('selection crosses existing markup and links, splitting only the edited part',async t => {
  const {page,app,bar,button,errors} = await mount(t)
  const p = app.locator('#mix')
  const editor = p.locator('[contenteditable]')
  await p.locator('strong').dblclick()
  await page.keyboard.press('Control+a')
  await highlight(editor,2,24)
  await page.keyboard.press('Control+u')
  await page.keyboard.press('Control+k')
  await bar.getByLabel('Link URL').fill('/new')
  await bar.getByLabel('Link URL').press('Enter')
  await page.keyboard.press('Enter')
  await expect(p.locator('a[href="/new"]').first()).toHaveText('sit ')
  await expect(p.locator('strong a')).toHaveText('the museum')
  await expect(p.locator('a[href="/tickets"]')).toHaveText(' now')
  await expect(p.locator('a a')).toHaveCount(0)
  assert.ok(await p.evaluate(el => el.querySelector('strong') === window.word && el.querySelector('#ticket') === window.ticket))
  await button('Undo').click()
  await expect(p.locator('a')).toHaveCount(1)
  await expect(p.locator('a')).toHaveText('book now')
  await expect(p.locator('strong')).toHaveText('the museum')
  await button('Redo').click()
  await expect(p.locator('a[href="/tickets"]')).toHaveText(' now')
  assert.deepEqual(errors,[])
})

test('reject invalid rich text in submitted edits and saved undo history',() => {
  const edit = {id:'test',scope:'instance',device:'adaptive',viewport:{width:800,height:600},
    target:{selector:'#copy',tag:'p',route:'/'},change:{kind:'rich-text',runs:[{before:'abc',text:'a😍b',ranges:[]}]}}
  for (const invalid of [{start:1,end:2},{start:1,end:9},{start:1,end:3,weight:0},
      {start:1,end:3,color:'red'},{start:1,end:3,href:'jav\tascript:bad'},
      {start:1,end:3,href:'data:text/html,hi'}, {start:1,end:3,html:'<script>'}]) {
    edit.change.runs[0].ranges = [invalid]
    assert.throws(() => draft({edits:[],redo:[edit]}),/Invalid formatted text/)
  }
  edit.change.runs[0].ranges = [{start:0,end:3,weight:500},{start:1,end:4,underline:true}]
  assert.throws(() => draft({edits:[edit]}),/Invalid formatted text/)
})

test('drag across a line break and keyboard select all keep the source structure',async t => {
  const {page,app,mark,errors} = await mount(t)
  const h1 = app.locator('h1')
  await h1.locator('em').dblclick()
  const editor = h1.locator('[contenteditable]')
  await expect(editor).toBeFocused()
  await mark('Underline').waitFor()
  // The inspector opens in response to the double-click. Wait for the
  // iframe's fit scale before measuring both lines in screen coordinates.
  await page.locator('aside').waitFor()
  await expect.poll(() => app.owner().evaluate(frame =>
    Math.abs(frame.getBoundingClientRect().width - frame.closest('.stage').clientWidth)
  )).toBeLessThan(1)
  const first = await h1.locator('span > span').first().boundingBox()
  const second = await editor.boundingBox()
  await page.mouse.move(first.x + 45,first.y + first.height / 2)
  await page.mouse.down()
  await page.mouse.move(second.x + 115,second.y + second.height / 2,{steps:12})
  await page.mouse.up()
  const text = await h1.evaluate(() => getSelection().toString())
  assert.match(text,/I’m a\s+web/)
  await mark('Underline').click()
  await page.keyboard.press('Control+a')
  assert.match(await h1.evaluate(() => getSelection().toString()),/Hi, I’m a\s+website\./)
  await page.keyboard.press('Control+b')
  await page.keyboard.press('Enter')
  await expect(h1.locator('br')).toHaveCount(1)
  await expect(h1.locator('em')).toHaveText('website.')
  await expect(h1.locator('em [data-visual-run] > span').first()).toHaveCSS('text-decoration-line','underline')
  await expect(h1.locator('[data-visual-run]')).toHaveCount(2)
  assert.deepEqual(errors,[])
})

test('editing part of a word, removing a link and inserting literal markup preserve other ranges', async t => {
  const {page,app,mark,button,errors} = await mount(t)
  const copy = app.locator('#copy')
  const editor = copy.locator('[contenteditable]')
  await copy.dblclick()
  await highlight(editor,6,10)
  await page.keyboard.press('Control+u')
  await highlight(editor,8,14)
  await page.keyboard.press('Control+k')
  const link = app.getByLabel('Link URL')
  await link.fill('/test')
  await link.press('Enter')
  await page.keyboard.press('Enter')
  await expect(copy.locator('a')).toHaveText('rkshop')
  await expect(copy.locator('a span')).toHaveText('rk')
  await copy.locator('a').dblclick()
  await highlight(editor,8,14)
  await page.keyboard.press('Control+k')
  await mark('Remove link').click()
  await page.keyboard.press('End')
  await page.keyboard.insertText(' <b>literal</b>')
  await page.keyboard.press('Enter')
  await expect(copy.locator('a,b')).toHaveCount(0)
  await expect(copy).toHaveText('Print workshop today <b>literal</b>')
  await expect(copy.locator('[data-visual-run] > span').first()).toHaveCSS('text-decoration-line','underline')
  await button('Undo').click()
  await expect(copy.locator('a')).toHaveText('rkshop')
  assert.deepEqual(errors, [])
})
