import test from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { expect } from 'playwright/test'
import { isolated, root, session } from './helpers.mjs'

async function workshop(t) {
  const editor = await session(t, join(root,'tests/fixtures/static'), await isolated(t))
  const {page, app, button, errors, cli} = editor
  t.after(() => assert.deepEqual(errors, []))
  const text = app.locator('#first')
  const plane = app.locator('visual-edit-overlay #text-path-drawing')
  const curve = app.locator('[data-visual-text-path] [data-text-curve]')
  const guide = plane.locator('[data-text-path-guide]')
  async function field(label,value) {
    const input = page.getByLabel(label,{exact:true})
    await input.fill(String(value))
    await input.press('Enter')
    await expect(input).toHaveValue(String(value))
  }
  async function draw() {
    await button('Draw text path').click()
    await expect(plane).toBeVisible()
    await plane.hover({trial:true})
    return plane.boundingBox()
  }
  async function apply() {
    await page.getByRole('button',{name:/Apply to AI/}).click()
    const {edits} = await cli('wait','--timeout','4')
    return edits.filter(e => e.change.kind === 'text-path').map(e => e.change.path)
  }
  return {...editor,text,plane,curve,guide,draw,apply,field}
}

async function pointOn(path, fraction) {
  return path.evaluate((el,t) => {
    const p = el.getPointAtLength(t*el.getTotalLength()).matrixTransform(el.getScreenCTM())
    return {x:p.x,y:p.y}
  },fraction)
}

async function pointer(app, p) {
  return app.owner().evaluate((frame,point) => {
    const rect = frame.getBoundingClientRect()
    return {x:rect.x+point.x*rect.width/frame.offsetWidth,y:rect.y+point.y*rect.height/frame.offsetHeight}
  },p)
}

test('freehand text paths cancel, ignore blank clicks, preview a smooth curve and save a single reversible edit', async t => {
  const {page,app,button,text,plane,guide,draw,curve,apply} = await workshop(t)
  await text.click()
  const {x,y,width,height} = await draw()
  const start = {x:x+width*.2,y:y+height*.45}
  await page.mouse.click(start.x,start.y)
  await expect(page.getByText('Drag to draw a text path or click an existing line or shape.')).toBeVisible()
  await expect(plane).toBeVisible()
  await page.mouse.down()
  await page.mouse.move(start.x+80,start.y+50,{steps:4})
  await expect(guide).toHaveAttribute('d',/ C /)
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await expect(plane).toBeHidden()
  await expect(curve).toHaveCount(0)
  await draw()
  await page.mouse.move(start.x,start.y)
  await page.mouse.down()
  for (let i = 1; i <= 48; i++) {
    await page.mouse.move(start.x+8*i,start.y-70*Math.sin(2*Math.PI*i/48))
  }
  const guideMid = await pointOn(guide,.5)
  await page.mouse.up()
  await expect(plane).toBeHidden()
  await expect(app.locator('[data-visual-text-path] textPath')).toHaveText('Paper')
  const d = await curve.getAttribute('d')
  const mid = await pointOn(curve,.5)
  assert.ok(Math.hypot(mid.x-guideMid.x, mid.y-guideMid.y) < 1)
  await button('Undo').click()
  await expect(curve).toHaveCount(0)
  await button('Redo').click()
  await expect(curve).toHaveAttribute('d',d)
  const paths = await apply()
  assert.equal(paths.length,1)
  const [path] = paths
  assert.equal(path.type,'path')
  assert.equal(path.closed,false)
  assert.ok(path.points.length > 4 && path.points.length < 48)
  assert.ok(path.points.slice(1,-1).every(p => p.in && p.out && Math.abs(p.in.x*p.out.y - p.in.y*p.out.x) < .001))
})

test('leaving the canvas cancels an interrupted stroke without swallowing the inspector cancel button', async t => {
  const {page,button,text,plane,guide,draw,curve} = await workshop(t)
  await text.click()
  const {x,y,width,height} = await draw()
  await page.mouse.move(x+width/3,y+height/3)
  await page.mouse.down()
  await page.mouse.move(x+width/2,y+height/2,{steps:3})
  await expect(guide).toHaveAttribute('d',/ C /)
  await plane.evaluate(() => window.dispatchEvent(new Event('blur')))
  await page.mouse.up()
  await expect(plane).toBeHidden()
  await expect(curve).toHaveCount(0)
  await draw()
  await button('Cancel drawing').click()
  await expect(plane).toBeHidden()
  await expect(button('Undo')).toBeDisabled()
})

test('tracing a bent line onto rotated text preserves the original cubic in canvas coordinates', async t => {
  const {page,app,button,text,guide,draw,curve,apply,field} = await workshop(t)
  await button('Draw line').click()
  const plane = app.locator('visual-edit-overlay #drawing')
  await plane.hover({trial:true})
  const {x,y,width,height} = await plane.boundingBox()
  await page.mouse.move(x+width*.25,y+height*.47)
  await page.mouse.down()
  await page.mouse.move(x+width*.7,y+height*.58,{steps:6})
  await page.mouse.up()
  await app.locator('visual-edit-overlay [data-handle="start"]').click()
  const handle = app.locator('visual-edit-overlay [data-handle="control-0-out"]')
  const source = app.locator('[data-line-path]')
  const straight = await source.getAttribute('d')
  await handle.hover()
  const box = await handle.boundingBox()
  await page.mouse.down()
  await page.mouse.move(box.x+box.width/2,box.y-80,{steps:5})
  await page.mouse.up()
  await expect(source).not.toHaveAttribute('d',straight)
  const sourceData = await source.getAttribute('d')
  await text.click()
  await expect(button('Draw text path')).toBeVisible()
  await field('Rotation (°)',30)
  await draw()
  const trace = await pointer(app,await pointOn(source,.4))
  await page.mouse.move(trace.x,trace.y)
  await expect(guide).toHaveAttribute('d',/ C /)
  await page.mouse.click(trace.x,trace.y)
  await expect(curve).toHaveAttribute('d',/ C /)
  for (const t of [0,.25,.5,.75,1]) {
    const a = await pointOn(source,t), b = await pointOn(curve,t)
    assert.ok(Math.hypot(a.x-b.x,a.y-b.y) < 1, JSON.stringify({a,b}))
  }
  await expect(source).toHaveAttribute('d',sourceData)
  const [path] = await apply()
  assert.equal(path.closed,false)
  assert.equal(path.points.length,2)
  assert.ok(path.points[0].out)
})

test('a click on a repeated shape traces that exact closed instance and leaves the repeat intact', async t => {
  const {page,app,button,text,draw,curve,apply,field} = await workshop(t)
  await button('Shapes').click()
  await page.getByRole('menuitem',{name:'Circle',exact:true}).click()
  await page.keyboard.press('Enter')
  await button('Create repeat').click()
  await field('Instances',4)
  await field('Radius (px)',150)
  await field('Width',90)
  await field('Height',60)
  const copies = app.locator('[data-repeat-instance]')
  await expect(copies).toHaveCount(3)
  await text.click()
  await draw()
  const {x,y,width,height} = await copies.first().boundingBox()
  await page.mouse.click(x+width/2,y+height/2)
  await expect(curve).toHaveAttribute('d',/ Z$/)
  await expect(copies).toHaveCount(3)
  const origin = await pointer(app,await pointOn(curve,0))
  // The first copy has turned 90 degrees, so noon on the source now faces
  // right. Use its 30px vertical radius, excluding the wider pointer target.
  const scale = await app.owner().evaluate(el => el.getBoundingClientRect().width/el.offsetWidth)
  assert.ok(Math.hypot(origin.x-x-width/2-30*scale, origin.y-y-height/2) < 1)
  const [path] = await apply()
  assert.equal(path.closed,true)
  assert.equal(path.points.length,4)
  assert.ok(path.points.every(p => p.in && p.out))
})
