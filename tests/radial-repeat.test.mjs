import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { expect } from 'playwright/test'
import { PNG } from 'pngjs'
import { draft } from '../packages/server/state.mjs'
import { isolated, root, session } from './helpers.mjs'

test('only drawn shapes can take a bounded radial repeat, including on redo', () => {
  const id = randomUUID()
  const target = {tag:'span', selector:'#visual-edit-' + id, route:'/', attributes:{}}
  const shape = {type:'circle',width:60,height:60,fill:'#ffffff',stroke:'none',strokeWidth:0}
  const insert = {
    id, target, scope:'instance', device:'adaptive', viewport:{width:800,height:600},
    change:{kind:'insert',content:{kind:'shape',shape}, x:0, y:0, width:60,
      container:{tag:'section',selector:'.hero',route:'/',attributes:{}}}
  }
  const repeat = {count:6,radius:100,spacing:null,rotate:true}
  const edit = value => ({...insert,id:randomUUID(),change:{kind:'repeat',repeat:value}})
  assert.doesNotThrow(() => draft({edits:[],redo:[edit(null),edit(repeat),insert]}))
  assert.throws(() => draft({edits:[edit(repeat),insert]}), /shape target/)
  assert.throws(() => draft({edits:[insert,{...edit(repeat),target:{...target,route:'/other'}}]}), /shape target/)
  for (const patch of [{count:2,radius:1,spacing:0.1,rotate:false},{count:100,radius:10000,spacing:360}]) {
    assert.doesNotThrow(() => draft({edits:[insert,edit({...repeat,...patch})]}))
  }
  for (const patch of [
    {count:1}, {count:2.5}, {count:101}, {radius:0}, {radius:Infinity}, {radius:10001},
    {spacing:0}, {spacing:NaN}, {spacing:361}, {spacing:'auto'}, {rotate:1}
  ]) {
    const value = {...repeat,...patch}
    assert.throws(() => draft({edits:[insert], redo:[edit(value)]}), /Invalid radial repeat/)
    const content = {kind:'shape',shape:{...shape,repeat:value}}
    assert.throws(() => draft({edits:[{...insert,change:{...insert.change,content}}]}), /Invalid radial repeat/)
  }
})

async function draw(t, type) {
  const editor = await session(t,join(root,'examples/website'),await isolated(t))
  const {app,page,button,errors} = editor
  t.after(() => assert.deepEqual(errors, []))
  const field = name => page.getByLabel(name,{exact:true})
  async function set(name, value) {
    await field(name).fill(String(value))
    await field(name).press('Enter')
    await expect(field(name)).toHaveValue(String(value))
  }
  await button('Shapes').click()
  await page.getByRole('menuitem',{name:type,exact:true}).click()
  await page.keyboard.press('Enter')
  await button('Create repeat').click()
  const layers = app.locator('[data-visual-shape]')
  const master = layers.first()
  const copies = master.locator('[data-repeat-instance]')
  await expect(copies).toHaveCount(5)
  return {...editor,field,set,layers,master,copies}
}

test('radial copies use local pixel distances after resizing, support upright orientation and manual arcs', async t => {
  const {field,set,button,master,copies} = await draw(t,'Rectangle')
  const placement = () => master.evaluate(el => {
    const box = el.getBoundingClientRect()
    const copy = el.shadowRoot.querySelector('use').getBoundingClientRect()
    return [
      copy.x - box.x + (copy.width - box.width)/2,
      copy.y - box.y + (copy.height - box.height)/2,
      copy.width,copy.height
    ].map(Math.round)
  })
  await set('Instances',4)
  await set('Radius (px)',110)
  await set('Width',80)
  await set('Height',50)
  await expect(copies).toHaveCount(3)
  await expect(field('Spacing (°)')).toHaveValue('90')
  await expect.poll(placement).toEqual([110,110,50,80])
  await field('Orientation').selectOption('fixed')
  await expect.poll(placement).toEqual([110,110,80,50])
  await set('Spacing (°)',30)
  await expect.poll(placement).toEqual([55,15,80,50])
  await set('Instances',6)
  await expect(field('Spacing (°)')).toHaveValue('30')
  await expect.poll(placement).toEqual([55,15,80,50])
  await button('Even spacing').click()
  await expect(field('Spacing (°)')).toHaveValue('60')
  await expect.poll(placement).toEqual([95,55,80,50])
  await button('Remove repeat').click()
  await expect(copies).toHaveCount(0)
  await expect(master).toBeVisible()
  await button('Undo').click()
  await expect(copies).toHaveCount(5)
  await button('Redo').click()
  await expect(copies).toHaveCount(0)
})

test('a repeated star stays linked through reload, selection by copy, color edits, preview and duplication', async t => {
  const {field,set,page,button,master,layers,copies,cli} = await draw(t,'Star')
  await set('Instances',4)
  await set('Radius (px)',125)
  await page.getByText('Saved locally').waitFor()
  await page.reload()
  await expect(copies).toHaveCount(3)
  await copies.first().click()
  await expect(field('Instances')).toHaveValue('4')
  await set('Points',8)
  await set('Fill color','#027a75')
  await expect(master.locator('[data-shape-path]')).toHaveAttribute('fill','#027a75')
  await button('Preview').click()
  await expect(master.locator('[data-shape-hit]')).toHaveAttribute('pointer-events','none')
  await expect(copies.first()).toBeVisible()
  // Check actual painted pixels in each linked instance, including the source.
  const png = PNG.sync.read(await page.screenshot({animations:'disabled'}))
  for (const item of [master,...await copies.all()]) {
    const {x,y,width,height} = await item.boundingBox()
    const offset = 4 * (Math.round(y+height/2) * png.width + Math.round(x+width/2))
    assert.deepEqual([...png.data.subarray(offset,offset+3)], [2,122,117])
  }
  await button('Edit').click()
  await copies.first().click()
  await button('Duplicate').click()
  await expect(layers).toHaveCount(2)
  await set('Instances',7)
  await expect(layers.last().locator('use')).toHaveCount(6)
  await expect(copies).toHaveCount(3)
  await field('Screen sizes').selectOption('mobile')
  await set('Instances',2)
  await expect(layers.last().locator('use')).toHaveCount(1)
  await button('Desktop').click()
  await expect(layers.last().locator('use')).toHaveCount(6)
  await page.getByRole('button',{name:/Apply to AI/}).click()
  const {edits} = await cli('wait','--timeout','4')
  assert.equal(edits.filter(e=>e.change.kind==='insert').length,1)
  const last = edits.at(-1)
  assert.equal(last.device,'mobile')
  assert.equal(last.change.kind,'repeat')
  assert.deepEqual(last.change.repeat,{count:2,radius:125,spacing:null,rotate:true})
  assert.notEqual(last.target.selector,edits[0].target.selector)
})
