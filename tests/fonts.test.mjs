import test from 'node:test'
import assert from 'node:assert/strict'
import {copyFile, cp} from 'node:fs/promises'
import {join} from 'node:path'
import {PNG} from 'pngjs'
import {expect} from 'playwright/test'
import {isolated, root, session} from './helpers.mjs'

const demo = join(root,'examples/website')
const fixture = join(root,'tests/fixtures/static')

async function setup(t, cwd = fixture, home) {
  const editor = await session(t,cwd,home ?? await isolated(t))
  const {page,button,errors} = editor
  t.after(() => assert.deepEqual(errors,[]))
  const trigger = button('Font family')
  const search = page.getByRole('combobox',{name:'Search fonts'})
  const list = page.getByRole('listbox',{name:'Font families'})
  const option = name => list.getByRole('option',{name,exact:true})
  async function open() {
    await trigger.click()
    await expect(search).toBeVisible()
    await expect(search).toHaveValue('')
  }
  return {...editor,trigger,search,option,open,list}
}

test('the project alias previews the full formatted heading in the page font without editing it',async t=>{
  const {app,list,trigger,search,option,open,button} = await setup(t,demo)
  const heading = app.locator('.hero h1')
  await heading.click({position:{x:50,y:40}})
  await expect(trigger).toContainText('Bricolage')
  await expect(trigger).toHaveCSS('padding-right','40px')
  await expect(trigger).toHaveCSS('background-size','12px 12px')
  await expect(trigger).toHaveCSS('background-position-x','calc(100% - 16px)')
  await open()
  const current = option('Bricolage')
  await expect(current).toHaveAttribute('aria-selected','true')
  await expect(current.getByText('Project',{exact:true})).toBeVisible()
  const sample = 'Hi, I’m a website.'
  const image = current.locator('img')
  await expect(image).toHaveAttribute('alt',sample)
  await expect(image).toHaveAttribute('src',/^data:image\/png;base64,/)
  // Check ink width against the iframe's actual web font. A matching family
  // label alone can hide a fallback rendering in the separate editor document.
  const expected = await heading.evaluate((node,text)=>{
    const ctx = document.createElement('canvas').getContext('2d')
    ctx.font = getComputedStyle(node).fontWeight + ' 21px Bricolage'
    const metrics = ctx.measureText(text)
    return metrics.actualBoundingBoxLeft + metrics.actualBoundingBoxRight
  },sample)
  const png = PNG.sync.read(Buffer.from((await image.getAttribute('src')).split(',')[1],'base64'))
  let left = png.width, right = 0
  for (let i=0;i<png.data.length;i+=4) {
    if (!png.data[i+3]) continue
    const x = i / 4 % png.width
    left = Math.min(left,x)
    right = Math.max(right,x)
  }
  assert.ok(Math.abs((right-left+1)*320/png.width - expected) < 2)
  await search.fill('bricolage')
  await expect(list.getByRole('option')).toHaveCount(1)
  await search.fill('monospace')
  await option('monospace').hover()
  await search.press('ArrowDown')
  await expect(heading).toHaveCSS('font-family','Bricolage, sans-serif')
  await search.press('Escape')
  await expect(search).toBeHidden()
  await expect(trigger).toBeFocused()
  await expect(button('Undo')).toBeDisabled()
})

test('installed fonts are opt-in, deduplicated and applied by name with the original fallbacks',async t=>{
  const {app,page,button,open,option,search,cli} = await setup(t)
  await page.evaluate(()=>{
    window.queries = 0
    window.queryLocalFonts = async () => {
      window.queries++
      return [{family:'Local Example',style:'Regular'},{family:'Local Example',style:'Bold'},
        {family:'Private Unselected Font'}]
    }
  })
  const first = app.locator('#first')
  await first.evaluate(node=>node.style.font = 'italic 600 16px "My, Face", system-ui')
  await first.click()
  await open()
  assert.equal(await page.evaluate(()=>window.queries),0)
  await button('Enable local fonts').click()
  await search.fill('local example')
  const row = option('Local Example')
  await expect(row).toHaveCount(1)
  const sample = row.getByText('Paper',{exact:true})
  await expect(sample).toHaveCSS('font-weight','600')
  await expect(sample).toHaveCSS('font-style','italic')
  await search.press('ArrowDown')
  await search.press('Enter')
  await expect(search).toBeHidden()
  await expect(first).toHaveCSS('font-family','"Local Example", "My, Face", system-ui')
  await open()
  await expect(row).toHaveAttribute('aria-selected','true')
  assert.equal(await page.evaluate(()=>window.queries),1)
  await search.press('Escape')
  await page.getByRole('button',{name:/Apply to AI/}).click()
  const {edits} = await cli('wait','--timeout','4')
  assert.equal(edits.length,1)
  assert.deepEqual(edits[0].change,{kind:'style',styles:{'font-family':'"Local Example", "My, Face", system-ui'}})
  assert.doesNotMatch(JSON.stringify(edits),/Private Unselected Font/)
})

test('permission denial keeps manual CSS available and never triggers an OS scan',async t=>{
  const {page,app,button,open,option} = await setup(t)
  let scans = 0
  await page.route('**/api/local-fonts',route=>{ scans++; return route.fulfill({json:[]}) })
  await page.evaluate(()=>{
    window.queryLocalFonts = async () => { throw new DOMException('Denied','NotAllowedError') }
  })
  const heading = app.locator('h1')
  await heading.click()
  await open()
  await button('Enable local fonts').click()
  await expect(page.getByText(/Local fonts blocked/)).toBeVisible()
  await expect(button('Scan installed fonts')).toHaveCount(0)
  await expect(option('serif')).toBeAttached()
  const custom = page.getByLabel('Custom font family',{exact:true})
  await custom.fill('broken; color: red')
  await expect(button('Apply font')).toBeDisabled()
  await custom.fill('"My Custom", serif')
  await button('Apply font').click()
  await expect(heading).toHaveCSS('font-family','"My Custom", serif')
  assert.equal(scans,0)
})

test('without the browser API, an explicit installed font scan works on a narrow screen',async t=>{
  const {page,app,button,open,option,search} = await setup(t)
  let scans = 0
  await page.route('**/api/local-fonts',route=>{ scans++; return route.fulfill({json:['Scanned Family']}) })
  await page.addInitScript(()=>Object.defineProperty(window,'queryLocalFonts',{value:undefined}))
  await page.setViewportSize({width:390,height:844})
  await page.emulateMedia({forcedColors:'active'})
  await page.reload()
  await app.locator('visual-edit-overlay').waitFor({state:'attached'})
  const heading = app.locator('h1')
  await heading.click()
  await open()
  assert.equal(scans,0)
  await button('Scan installed fonts').click()
  const row = option('Scanned Family')
  await expect(row).toBeInViewport()
  assert.equal(scans,1)
  await row.click()
  await expect(search).toBeHidden()
  await expect(heading).toHaveCSS('font-family','"Scanned Family", system-ui')
})

test('a previously unused font asset survives undo, redo, reload and handoff as a project path',async t=>{
  const home = await isolated(t)
  const cwd = join(home,'site')
  await cp(fixture,cwd,{recursive:true})
  const path = 'unused face.woff2'
  await copyFile(join(demo,'brand.woff2'),join(cwd,path))
  const {app,page,button,open,option,cli} = await setup(t,cwd,home)
  const heading = app.locator('h1')
  const registered = () => heading.evaluate(()=>[...document.fonts].some(face=>
    face.family.includes('Bricolage') && face.status === 'loaded'))
  await heading.click()
  await open()
  const row = option(/^Bricolage Grotesque/)
  await expect(row.getByText('Project',{exact:true})).toBeVisible()
  await expect(row.getByText('Print workshop',{exact:true})).toBeVisible()
  assert.equal(await registered(),false)
  await row.click()
  await expect.poll(registered).toBe(true)
  await expect(heading).toHaveCSS('font-family',/Bricolage/)
  await button('Undo').click()
  await expect(heading).toHaveCSS('font-family','system-ui')
  await expect.poll(registered).toBe(false)
  await button('Redo').click()
  await expect.poll(registered).toBe(true)
  await page.getByText('Saved locally').waitFor()
  await page.reload()
  await expect.poll(registered).toBe(true)
  await expect(heading).toHaveCSS('font-family',/Bricolage/)
  await page.getByRole('button',{name:/Apply to AI/}).click()
  const {edits} = await cli('wait','--timeout','4')
  assert.equal(edits.length,1)
  const {change} = edits[0]
  assert.equal(change.kind,'style')
  assert.match(change.styles['font-family'],/Bricolage/)
  assert.equal(change.fontFiles.length,1)
  const [file] = change.fontFiles
  assert.match(file.family,/^Bricolage Grotesque/)
  assert.deepEqual(file,{path,family:file.family,weight:'200 800',style:'normal'})
})

test('mixed text families can be changed and undone together',async t=>{
  const {app,button,trigger,open,option} = await setup(t)
  const first = app.locator('#first'), last = app.locator('#last')
  await last.evaluate(node=>node.style.fontFamily = 'serif')
  await first.click()
  await last.click({modifiers:['Shift']})
  await expect(trigger).toContainText('Mixed')
  await open()
  const row = option('monospace')
  await expect(row).toContainText(/Paper.*Ink|Ink.*Paper/)
  await row.click()
  for (const node of [first,last]) await expect(node).toHaveCSS('font-family',/^monospace/)
  await button('Undo').click()
  await expect(first).toHaveCSS('font-family','system-ui')
  await expect(last).toHaveCSS('font-family','serif')
  await expect(button('Undo')).toBeDisabled()
})

test('a local choice retains a previously unused project font as a working fallback',async t=>{
  const home = await isolated(t)
  const cwd = join(home,'site')
  await cp(fixture,cwd,{recursive:true})
  await copyFile(join(demo,'brand.woff2'),join(cwd,'backup.woff2'))
  const {app,page,button,open,option,cli} = await setup(t,cwd,home)
  await page.evaluate(()=>{ window.queryLocalFonts = async () => [{family:'Local Display'}] })
  const heading = app.locator('h1')
  await heading.click()
  await open()
  await option(/^Bricolage/).click()
  await expect(heading).toHaveCSS('font-family',/Bricolage/)
  await open()
  await button('Enable local fonts').click()
  await option('Local Display').click()
  await expect(heading).toHaveCSS('font-family',/^"Local Display", "Bricolage/)
  await page.getByText('Saved locally').waitFor()
  await page.reload()
  await expect(heading).toHaveCSS('font-family',/^"Local Display", "Bricolage/)
  await expect.poll(() => heading.evaluate(() => [...document.fonts].some(face =>
    face.family.includes('Bricolage') && face.status === 'loaded'))).toBe(true)
  await page.getByRole('button',{name:/Apply to AI/}).click()
  const {edits} = await cli('wait','--timeout','4')
  assert.equal(edits.length,2)
  assert.deepEqual(edits[1].change.fontFiles,edits[0].change.fontFiles)
})
