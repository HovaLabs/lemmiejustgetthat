import test from 'node:test'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {expect} from 'playwright/test'
import {isolated,root,session} from './helpers.mjs'

async function center(el) {
  const {x,y,width,height} = await el.boundingBox()
  return {x:x+width/2,y:y+height/2}
}
const distance = (a,b) => Math.hypot(a.x-b.x,a.y-b.y)

async function ring(t) {
  const editor = await session(t,join(root,'tests/fixtures/static'),await isolated(t))
  const {page,app,button,errors} = editor
  t.after(()=>assert.deepEqual(errors,[]))
  const field = name => page.getByRole('spinbutton',{name,exact:true})
  const guide = app.locator('visual-edit-overlay #repeat-guide')
  const size = guide.locator('[data-handle="repeat-radius"]')
  const angle = guide.locator('[data-handle="repeat-spacing"]')
  const master = app.locator('[data-visual-shape="rectangle"]')
  async function set(name,value) {
    await field(name).fill(String(value))
    await field(name).press('Enter')
    await expect(field(name)).toHaveValue(String(value))
  }
  await button('Shapes').click()
  await page.getByRole('menuitem',{name:'Rectangle',exact:true}).click()
  const plane = app.locator('visual-edit-overlay #drawing')
  await plane.hover({trial:true})
  const {x,y,width,height} = await plane.boundingBox()
  await page.mouse.click(x+width*.48,y+height*.28)
  await expect(master).toBeVisible()
  await expect(guide).toBeHidden()
  await button('Create repeat').click()
  await expect(size).toBeVisible()
  await expect(field('Instances')).toHaveValue('6')
  await expect(field('Spacing (°)')).toHaveValue('60')
  const scale = await app.owner().evaluate(el=>el.getBoundingClientRect().width/el.offsetWidth)
  async function begin(grip,destination) {
    await grip.hover()
    await page.mouse.down()
    await page.mouse.move(destination.x,destination.y,{steps:6})
  }
  return {...editor,field,set,guide,size,angle,master,scale,begin}
}

test('repeat grips follow the instances, preview radius and spacing, snap and save one edit per drag',async t=>{
  const {app,page,button,field,guide,size,angle,master,scale,begin,cli} = await ring(t)
  const radius = field('Radius (px)'), spacing = field('Spacing (°)')
  const initial = Number(await radius.inputValue())
  const origin = await center(master)
  const bottom = await center(size)
  assert.ok(distance(bottom,{x:origin.x,y:origin.y+2*initial*scale}) < 2)
  const second = app.locator('[data-repeat-instance="1"]')
  assert.ok(distance(await center(second),await center(angle)) < 2)
  await page.keyboard.down('Shift')
  await begin(size,{x:bottom.x,y:origin.y+216*scale})
  await expect(guide.locator('output')).toHaveText('110 px')
  await expect(guide.locator('circle')).toHaveAttribute('r','110')
  await page.mouse.up()
  await expect(radius).toHaveValue('110')
  await begin(angle,{x:origin.x+110*scale,y:origin.y+106*scale})
  await expect(guide.locator('output')).toHaveText('90°')
  await page.mouse.up()
  await page.keyboard.up('Shift')
  await expect(spacing).toHaveValue('90')
  assert.ok(distance(origin,await center(master)) < 1)
  await button('Undo').click()
  await expect(spacing).toHaveValue('60')
  await expect(button('Even spacing')).toBeDisabled()
  await button('Undo').click()
  await expect(radius).toHaveValue(String(initial))
  await button('Redo').click()
  await button('Redo').click()
  await expect(spacing).toHaveValue('90')
  await page.getByRole('button',{name:/Apply to AI/}).click()
  const {edits} = await cli('wait','--timeout','4')
  assert.deepEqual(edits.map(e=>e.change.kind),['insert','repeat','repeat','repeat'])
  assert.deepEqual(edits.at(-1).change.repeat,{count:6,radius:110,spacing:90,rotate:true})
})

test('repeat guides work after rotation and reflection, separate overlapping grips and cancel cleanly',async t=>{
  const {page,button,field,set,guide,size,angle,master,scale,begin,app} = await ring(t)
  const initial = Number(await field('Radius (px)').inputValue())
  await set('Instances',2)
  await expect(field('Spacing (°)')).toHaveValue('180')
  await set('Rotation (°)',90)
  await button('Flip horizontal').click()
  await expect(master).toHaveCSS('scale','-1 1')
  const origin = await center(master)
  const bottom = await center(size)
  assert.ok(distance(bottom,{x:origin.x-2*initial*scale,y:origin.y}) < 2)
  assert.ok(distance(bottom,await center(angle)) > 20)
  await begin(size,{x:origin.x-208*scale,y:bottom.y})
  await expect(guide.locator('circle')).toHaveAttribute('r','104')
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await expect(guide).toBeHidden()
  await master.click()
  await expect(field('Radius (px)')).toHaveValue(String(initial))
  await expect(guide).toBeVisible()
  await master.dblclick()
  await expect(app.locator('visual-edit-overlay [data-handle="point-0"]')).toBeVisible()
  await expect(guide).toBeHidden()
  await page.keyboard.press('Escape')
  await expect(guide).toBeVisible()
  await button('Remove repeat').click()
  await expect(guide).toBeHidden()
})
