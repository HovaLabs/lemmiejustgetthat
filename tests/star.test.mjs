import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { expect } from 'playwright/test'
import { draft } from '../packages/server/state.mjs'
import { isolated, root, session } from './helpers.mjs'

test('star inserts and edits require a valid point count and a matching tip angle', () => {
  const id = randomUUID()
  const target = {tag:'span', selector:'#visual-edit-' + id, route:'/', attributes:{}}
  const insert = properties => ({
    id, target, scope:'instance', device:'adaptive', viewport:{width:1200,height:800},
    change:{kind:'insert', x:0, y:0, width:120,
      container:{tag:'section', selector:'.hero', route:'/', attributes:{}},
      content:{kind:'shape',shape:{type:'star',width:120,height:120,fill:'#2184ee',stroke:'none',strokeWidth:0,...properties}}}
  })
  const original = insert({starPoints:5,tipAngle:36})
  const edit = properties => ({...original,id:randomUUID(),change:{kind:'shape',properties}})
  assert.doesNotThrow(() => draft({edits:[original,edit({starPoints:3,tipAngle:60})]}))
  assert.doesNotThrow(() => draft({edits:[],redo:[edit({starPoints:100,tipAngle:1}),original]}))
  for (const props of [
    {starPoints:5}, {tipAngle:32}, {starPoints:3,tipAngle:60.1}, {starPoints:5,tipAngle:0},
    {starPoints:2,tipAngle:20}, {starPoints:101,tipAngle:40}, {starPoints:4.2,tipAngle:40},
    {starPoints:8,tipAngle:NaN}, {starPoints:8,tipAngle:Infinity}
  ]) {
    assert.throws(() => draft({edits:[insert(props)]}), /Invalid shape/)
    assert.throws(() => draft({edits:[original,edit(props)]}), /Invalid shape/)
  }
  assert.throws(() => draft({edits:[insert({type:'circle'}), edit({starPoints:5, tipAngle:45})]}), /Invalid shape/)
})

async function starEditor(t) {
  const editor = await session(t,join(root,'examples/website'),await isolated(t))
  const {app, page, button, errors} = editor
  t.after(() => assert.deepEqual(errors, []))
  await button('Shapes').click()
  await page.getByRole('menuitem', {name:'Star',exact:true}).click()
  const plane = app.locator('visual-edit-overlay #drawing')
  await plane.hover({trial:true})
  const {x,y,width,height} = await plane.boundingBox()
  await page.mouse.move(x+width*.36,y+height*.23)
  await page.mouse.down()
  await page.mouse.move(x+width*.36+200, y+height*.23+150, {steps:5})
  await page.mouse.up()
  const star = app.locator('[data-visual-shape="star"]')
  const path = star.locator('[data-shape-path]')
  const field = label => page.getByLabel(label,{exact:true})
  async function set(label,value) {
    await field(label).fill(String(value))
    await field(label).press('Enter')
  }
  const grip = app.locator('visual-edit-overlay [data-handle="star-angle"]')
  await expect(grip).toBeVisible()
  return {...editor, star, path, field, set, grip}
}

// Measure the actual rendered vertices independently of the angle conversion.
function geometry(path) {
  return path.evaluate(p => {
    const coords = p.getAttribute('d').split(' C ').map(segment => segment.split(' ').slice(-2).map(Number))
    const [x,y] = coords[0]
    const [u,v] = coords[1]
    const n = (coords.length-1)/2
    return {
      points:n, angle:Math.atan2(u-x,v-y)*360/Math.PI,
      depth:Math.hypot(u-x,v-x)/(x*Math.cos(Math.PI/n))
    }
  })
}

test('star fields control the number of tips and their actual angle, retaining relative depth when the count changes', async t => {
  const {path,field,set,grip,button,page,app} = await starEditor(t)
  await expect(field('Points')).toHaveValue('5')
  await expect(field('Tip angle (°)')).toHaveValue('36')
  const first = await geometry(path)
  assert.equal(first.points,5)
  assert.ok(Math.abs(first.angle-36) < .01)
  await set('Points',9)
  await expect.poll(async () => (await geometry(path)).points).toBe(9)
  assert.ok(Math.abs((await geometry(path)).depth-first.depth) < .001)
  await set('Tip angle (°)',12)
  await expect.poll(async () => (await geometry(path)).angle).toBeCloseTo(12,2)
  const narrow = await geometry(path)
  await set('Tip angle (°)',90)
  await expect.poll(async () => (await geometry(path)).angle).toBeCloseTo(90,2)
  assert.ok((await geometry(path)).depth > narrow.depth)
  await set('Points',3)
  await expect(field('Tip angle (°)')).toHaveAttribute('max','60')
  await set('Tip angle (°)',150)
  await expect(field('Tip angle (°)')).toHaveValue('60')
  await set('Tip angle (°)',25)
  await path.locator('..').locator('[data-shape-hit]').dblclick()
  await expect(grip).toBeHidden()
  const point = app.locator('visual-edit-overlay [data-handle="point-0"]')
  await point.click()
  await page.keyboard.press('Delete')
  await expect(app.locator('[data-visual-shape="path"]')).toHaveCount(1)
  await expect(field('Points')).toBeHidden()
  await button('Undo').click()
  await expect(field('Points')).toHaveValue('3')
  await expect(field('Tip angle (°)')).toHaveValue('25')
})

test('the star diamond changes a reflected repeat live, commits once and survives reload and Apply', async t => {
  const {page,star,path,grip,button,field,cli} = await starEditor(t)
  await button('Create repeat').click()
  await expect(star.locator('[data-repeat-instance]')).toHaveCount(5)
  await button('Flip horizontal').click()
  await expect(star).toHaveCSS('scale','-1 1')
  await grip.hover({trial:true})
  const box = await star.boundingBox()
  const knob = await grip.boundingBox()
  const x = knob.x+knob.width/2, y = knob.y+knob.height/2
  const dx = (x-box.x-box.width/2)*.55, dy = (y-box.y-box.height/2)*.55
  const before = await path.getAttribute('d')
  await page.mouse.move(x,y)
  await page.mouse.down()
  await page.mouse.move(x+dx,y+dy,{steps:6})
  await expect(path).not.toHaveAttribute('d',before)
  const changed = await path.getAttribute('d')
  await page.mouse.up()
  await expect.poll(async () => Number(await field('Tip angle (°)').inputValue())).toBeGreaterThan(50)
  await expect(star.locator('[data-repeat-instance]')).toHaveCount(5)
  await button('Undo').click()
  await expect(path).toHaveAttribute('d',before)
  await button('Redo').click()
  await expect(path).toHaveAttribute('d',changed)
  await page.getByText('Saved locally').waitFor()
  await page.reload()
  await expect(path).toHaveAttribute('d',changed)
  await expect(star.locator('[data-repeat-instance]')).toHaveCount(5)
  await page.getByRole('button',{name:/Apply to AI/}).click()
  const {edits} = await cli('wait','--timeout','4')
  assert.equal(edits[0].change.content.shape.type, 'star')
  const updates = edits.filter(e => e.change.kind === 'shape')
  assert.equal(updates.length,1)
  assert.equal(updates[0].change.properties.starPoints,5)
  assert.ok(updates[0].change.properties.tipAngle > 50)
})
