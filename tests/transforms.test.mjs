import test from 'node:test'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {expect} from 'playwright/test'
import {isolated,root,session} from './helpers.mjs'

async function workshop(t) {
  const editor = await session(t,join(root,'tests/fixtures/static'),await isolated(t))
  const {app,page,errors} = editor
  t.after(() => assert.deepEqual(errors,[]))
  const grip = name => app.locator(`visual-edit-overlay [data-handle="${name}"]`)
  const field = name => page.getByRole('spinbutton',{name,exact:true})
  async function set(name,value) {
    await field(name).fill(String(value))
    await field(name).press('Enter')
    await expect(field(name)).toHaveValue(String(value))
  }
  return {...editor,grip,field,set}
}

async function center(locator) {
  const {x,y,width,height} = await locator.boundingBox()
  return {x:x+width/2,y:y+height/2}
}
function distance(a,b) { return Math.hypot(a.x-b.x,a.y-b.y) }
async function drag(page,grip,to) {
  await grip.hover()
  await page.mouse.down()
  await page.mouse.move(to.x,to.y,{steps:8})
  await page.mouse.up()
}

test('outside corners rotate around the center, snap, cancel, and leave image resizing in local axes', async t => {
  const {page,app,grip,button,field,set} = await workshop(t)
  const image = app.locator('img')
  await image.click()
  await expect(field('Rotation (°)')).toHaveValue('0')
  await expect(app.locator('visual-edit-overlay .rotate:visible')).toHaveCount(4)
  const origin = await center(image)
  const corner = grip('rotate-se')
  await corner.hover()
  const p = await center(corner)
  await page.keyboard.down('Shift')
  await page.mouse.down()
  await page.mouse.move(origin.x - (p.y-origin.y) + 4, origin.y + p.x-origin.x,{steps:8})
  await expect(app.locator('visual-edit-overlay #label')).toContainText('90°')
  await page.mouse.up()
  await page.keyboard.up('Shift')
  await expect(field('Rotation (°)')).toHaveValue('90')
  assert.ok(distance(origin,await center(image)) < 1)
  await expect(field('Width')).toHaveValue('120')
  const fixed = await center(grip('w'))
  const right = await center(grip('e'))
  await drag(page,grip('e'),{x:right.x,y:right.y+24})
  await expect.poll(async () => Number(await field('Width').inputValue())).toBeGreaterThan(140)
  assert.ok(distance(fixed,await center(grip('w'))) < 1)
  await button('Undo').click()
  await expect(field('Width')).toHaveValue('120')
  await button('Undo').click()
  await expect(image).toHaveCSS('rotate','none')
  await button('Redo').click()
  await expect(image).toHaveCSS('rotate','90deg')
  await set('Rotation (°)',30)
  await grip('rotate-ne').hover()
  await page.mouse.down()
  await page.mouse.move(origin.x+50,origin.y+35,{steps:5})
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await expect(image).toHaveCSS('rotate','30deg')
})

test('flips and reset preserve authored transforms, custom origin and independent edits', async t => {
  const {app,button,set} = await workshop(t)
  const image = app.locator('img')
  await image.evaluate(el => {
    el.style.transform = 'translate(32px, 8px) rotate(-15deg)'
    el.style.transformOrigin = '20% 75%'
    el.style.rotate = '12deg'
    el.style.scale = '1.2 1.1'
  })
  await image.click()
  await expect(button('Flip horizontal')).toBeVisible()
  const original = await center(image)
  await set('Rotation (°)',42)
  await button('Flip horizontal').click()
  await expect(image).toHaveCSS('scale','-1.2 1.1')
  assert.ok(distance(await center(image),original)<1)
  await button('Flip vertical').click()
  await expect(image).toHaveCSS('scale','-1.2 -1.1')
  await set('Opacity (%)',70)
  await button('Reset transforms').click()
  await expect(image).toHaveCSS('rotate','12deg')
  await expect(image).toHaveCSS('scale','1.2 1.1')
  await expect(image).toHaveCSS('opacity','0.7')
  assert.equal(await image.evaluate(el=>el.style.transform),'translate(32px, 8px) rotate(-15deg)')
  assert.ok(distance(await center(image),original)<1)
  await button('Undo').click()
  await expect(image).toHaveCSS('scale','-1.2 -1.1')
})

test('rotated and mirrored groups scale uniformly from a fixed corner and ungroup without shifting their members', async t => {
  const {page,app,button,field,grip,set} = await workshop(t)
  const first = app.locator('#first'), last = app.locator('#last')
  const group = app.locator('[data-visual-group]')
  await first.click()
  await set('Rotation (°)',10)
  await last.click({modifiers:['Shift']})
  await button('Group').click()
  await expect(group).toBeVisible()
  await set('Rotation (°)',30)
  await button('Flip horizontal').click()
  await expect(group).toHaveCSS('scale','-1 1')
  const fixed = await center(grip('ne'))
  const start = await center(grip('sw'))
  const width = (await first.boundingBox()).width
  const gap = distance(await center(first),await center(last))
  await drag(page,grip('sw'),{x:start.x+.4*(start.x-fixed.x),y:start.y+.4*(start.y-fixed.y)})
  await expect.poll(async () => Math.abs(Number(await field('Scale (%)').inputValue())-140)).toBeLessThan(2)
  assert.ok(distance(fixed,await center(grip('ne'))) < 1)
  assert.ok(Math.abs((await first.boundingBox()).width / width - 1.4) < .02)
  assert.ok(Math.abs(distance(await center(first),await center(last)) / gap - 1.4) < .02)
  const positions = await Promise.all([center(first),center(last)])
  await button('Ungroup').click()
  await expect(group).toHaveCount(0)
  await expect(first).toHaveCSS('rotate','20deg')
  await expect(last).toHaveCSS('rotate','30deg')
  assert.ok(distance(positions[0],await center(first)) < 1)
  assert.ok(distance(positions[1],await center(last)) < 1)
  await button('Undo').click()
  await expect(group).toBeVisible()
  await button('Undo').click()
  await expect(group).toHaveCSS('scale','-1 1')
  await button('Redo').click()
  await page.getByText('Saved locally').waitFor()
  await page.reload()
  await expect(group).toBeVisible()
  await expect.poll(async () => Math.abs(parseFloat(await group.evaluate(el=>getComputedStyle(el).scale))+1.4)).toBeLessThan(.02)
})

test('rotating and flipping a line preserves the midpoint, endpoint controls and undo',async t=>{
  const {page,app,button,grip,set} = await workshop(t)
  await button('Draw line').click()
  await page.keyboard.press('Enter')
  const line = app.locator('span[id^="visual-edit-"]')
  await expect(button('Remove line')).toBeVisible()
  const initial = await center(line)
  await set('Rotation (°)',45)
  await button('Flip horizontal').click()
  await expect(line).toHaveCSS('scale','-1 1')
  assert.ok(distance(initial,await center(line)) < 1)
  const a = await center(grip('start')), b = await center(grip('end'))
  assert.ok(a.x > b.x && a.y > b.y)
  await drag(page,grip('end'),{x:b.x+15,y:b.y-30})
  await expect.poll(async () => distance(b,await center(grip('end')))).toBeGreaterThan(28)
  assert.ok(distance(a,await center(grip('start'))) < 1)
  await button('Undo').click()
  await expect.poll(async () => distance(b,await center(grip('end')))).toBeLessThan(1)
})

test('inline text rotates around its visible center and returns to inline flow on reset',async t=>{
  const {app,button,set} = await workshop(t)
  const link = app.locator('a')
  await link.click()
  await expect(button('Flip horizontal')).toBeVisible()
  const before = await center(link)
  await set('Rotation (°)',90)
  assert.ok(distance(before,await center(link)) < 2)
  await button('Reset transforms').click()
  await expect(link).toHaveCSS('display','inline')
  assert.ok(distance(before,await center(link)) < 1)
})
