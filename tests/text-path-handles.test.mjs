import test from 'node:test'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {expect} from 'playwright/test'
import {isolated, root, session} from './helpers.mjs'

async function center(el) {
  const {x,y,width,height} = await el.boundingBox()
  return {x:x+width/2,y:y+height/2}
}

async function setup(t) {
  const editor = await session(t,join(root,'tests/fixtures/static'),await isolated(t))
  const {app,page,button,errors} = editor
  t.after(() => assert.deepEqual(errors,[]))
  await button('Add text').click()
  await page.keyboard.press('Enter')
  const box = app.locator('p[id^="visual-edit-"]')
  await expect(box.locator('[contenteditable]')).toBeFocused()
  await page.keyboard.insertText('Print workshop')
  await page.keyboard.press('Enter')
  await expect(button('Circle text')).toBeVisible()
  const guide = app.locator('visual-edit-overlay #text-path-guide')
  const grip = key => guide.locator(`[data-handle="text-path-${key}"]`)
  const field = name => page.getByRole('spinbutton',{name,exact:true})
  const text = app.locator('[data-visual-text-path] textPath')
  const curve = app.locator('[data-visual-text-path] [data-text-curve]')
  const getScale = () => app.owner().evaluate(el => el.getBoundingClientRect().width/el.offsetWidth)
  async function begin(el,dx,dy) {
    await el.hover()
    const p = await center(el)
    const scale = await getScale()
    await page.mouse.down()
    await page.mouse.move(p.x+dx*scale,p.y+dy*scale,{steps:6})
  }
  return {...editor,box,guide,grip,field,text,curve,getScale,begin}
}

test('circle grips preview the radius, rotate in 15° steps, and undo each gesture separately',async t=>{
  const {app,button,page,box,guide,grip,field,text,curve,getScale,begin,cli} = await setup(t)
  await button('Circle text').click()
  await expect(text).toHaveText('Print workshop')
  await expect(grip('radius')).toBeVisible()
  await expect(app.locator('visual-edit-overlay #bounds')).toBeHidden()
  const radius = field('Radius (px)'), angle = field('Angle (°)')
  const before = Number(await radius.inputValue())
  const original = await curve.getAttribute('d')
  await begin(grip('radius'),48,4)
  await expect(curve).not.toHaveAttribute('d',original)
  await expect(guide.locator('output')).toHaveText((before+48)+' px')
  await page.mouse.up()
  await expect(radius).toHaveValue(String(before+48))
  const origin = await center(box)
  const at = await center(grip('angle'))
  const reach = (origin.y-at.y)/await getScale()
  await page.keyboard.down('Shift')
  await begin(grip('angle'),reach,reach*.95)
  await expect(guide.locator('output')).toHaveText('90°')
  await page.mouse.up()
  await page.keyboard.up('Shift')
  await expect(angle).toHaveValue('90')
  await button('Undo').click()
  await expect(angle).toHaveValue('0')
  await expect(radius).toHaveValue(String(before+48))
  await button('Undo').click()
  await expect(curve).toHaveAttribute('d',original)
  await button('Redo').click()
  await button('Redo').click()
  await expect(angle).toHaveValue('90')
  await page.getByRole('button',{name:/Apply to AI/}).click()
  const {edits} = await cli('wait','--timeout','4')
  const paths = edits.filter(e=>e.change.kind === 'text-path').map(e=>e.change.path)
  assert.deepEqual(paths.map(path=>[path.type,path.radius,path.offset]),[
    ['circle',before,0],['circle',before+48,0],['circle',before+48,90]
  ])
})

test('drawn text guides edit anchors and tangents and restore a cancelled drag',async t=>{
  const {page,app,button,text,curve,grip,begin,getScale} = await setup(t)
  await button('Draw text path').click()
  const plane = app.locator('visual-edit-overlay #text-path-drawing')
  await expect(plane).toBeVisible()
  const box = await plane.boundingBox()
  const x = box.x+box.width*.25, y = box.y+box.height*.55
  await page.mouse.move(x,y)
  await page.mouse.down()
  await page.mouse.move(x+120,y-60,{steps:8})
  await page.mouse.move(x+260,y+12,{steps:8})
  await page.mouse.up()
  await expect(text).toHaveText('Print workshop')
  const point = grip('point-1')
  await expect(point).toBeVisible()
  const original = await curve.getAttribute('d')
  const before = await center(point)
  const scale = await getScale()
  await begin(point,15,-30)
  await page.mouse.up()
  await expect(curve).not.toHaveAttribute('d',original)
  await expect.poll(async()=>Math.abs((await center(point)).y-before.y+30*scale)).toBeLessThan(2)
  const moved = await curve.getAttribute('d')
  await point.click()
  const control = grip('control-1-out')
  await expect(control).toBeVisible()
  await begin(control,15,38)
  await page.mouse.up()
  await expect(curve).not.toHaveAttribute('d',moved)
  await button('Undo').click()
  await expect(curve).toHaveAttribute('d',moved)
  await begin(grip('point-0'),20,30)
  await expect(curve).not.toHaveAttribute('d',moved)
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await expect(curve).toHaveAttribute('d',moved)
  await button('Undo').click()
  await expect(curve).toHaveAttribute('d',original)
})
