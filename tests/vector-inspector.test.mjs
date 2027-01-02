import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { expect } from 'playwright/test'
import { draft } from '../packages/server/state.mjs'
import { isolated, root, session } from './helpers.mjs'

const demo = join(root, 'examples/website')

test('saved shapes validate geometry, paint, creation order, copies and route', () => {
  const id = randomUUID()
  const shape = {type:'polygon', sides:5, width:120, height:120, fill:'#cc99ff', stroke:'none', strokeWidth:1}
  const target = {tag:'span', selector:'#visual-edit-' + id, route:'/', attributes:{}}
  const insert = {
    id, target, scope:'instance', device:'adaptive', viewport:{width:800,height:600},
    change:{kind:'insert', content:{kind:'shape',shape}, x:0, y:0, width:120,
      container:{tag:'section', selector:'.hero', route:'/', attributes:{}}}
  }
  const apply = patch => ({...insert, id:randomUUID(), change:patch.type === 'path'
    ? {kind:'shape-path',points:patch.points} : {kind:'shape',properties:patch}})
  const edit = apply({stroke:'var(--primary, #ff301080)'})
  const copyId = randomUUID()
  const copy = {...insert, id:copyId, target:{...target,selector:'#visual-edit-' + copyId},
    change:{kind:'duplicate',source:target,dx:12,dy:12}}
  const paint = {...edit, target:copy.target}
  assert.doesNotThrow(() => draft({edits:[insert], redo:[paint,copy,edit]}))
  assert.throws(() => draft({edits:[edit,insert]}), /shape target/)
  assert.throws(() => draft({edits:[insert,{...edit,target:{...target,route:'/other'}}]}), /shape target/)
  const points = [{x:0,y:0}, {x:50,y:60}, {x:90,y:20,in:{x:0,y:-12}}]
  assert.doesNotThrow(() => draft({edits:[insert,apply({type:'path',points})]}))
  for (const patch of [
    {type:'star'}, {sides:2}, {sides:5.5}, {sides:101}, {width:0}, {height:Infinity}, {radius:-4},
    {strokeWidth:-1}, {fill:'url(https://example.com/image)'}, {stroke:'var(--bad, url(#other))'},
    {type:'path',points:points.slice(0,2)}, {type:'path',points:[...points,{x:10,y:30,out:{x:NaN,y:1}}]}
  ]) {
    assert.throws(() => draft({edits:[insert,apply(patch)]}), /Invalid shape/)
    assert.throws(() => draft({edits:[{...insert,change:{...insert.change,content:{kind:'shape',shape:{...shape,...patch}}}}]}), /Invalid shape/)
  }
})

test('shape inspector paints, scopes and duplicates a polygon through reload and Apply', async t => {
  const {app, button, cli, errors, page} = await session(t, demo, await isolated(t))
  const shapes = app.locator('[data-visual-shape]')
  const path = shapes.first().locator('[data-shape-path]')
  const field = name => page.getByLabel(name, {exact:true})
  async function set(name, value) {
    await field(name).fill(value)
    await field(name).press('Enter')
    await expect(field(name)).toHaveValue(value)
  }
  await button('Shapes').click()
  await page.getByRole('menuitem', {name:'Polygon'}).click()
  await expect(button('Shapes')).toHaveAttribute('aria-pressed','true')
  await page.keyboard.press('Enter')
  await expect(shapes).toHaveCount(1)
  await expect(field('Sides')).toHaveValue('5')
  await set('Sides','7')
  await expect.poll(async () => (await path.getAttribute('d')).split(' C ').length - 1).toBe(7)
  await set('Fill color','#2266ee')
  await expect(path).toHaveAttribute('fill','#2266ee')
  await button('No fill').click()
  await expect(path).toHaveAttribute('fill','none')
  await button('Add fill').click()
  await expect(path).toHaveAttribute('fill','#2266ee')
  await set('Stroke color','#dd4400')
  await set('Stroke width','5')
  await expect(path).toHaveAttribute('stroke-width','5')
  await button('No stroke').click()
  await expect(path).toHaveAttribute('stroke','none')
  await button('Undo').click()
  await expect(path).toHaveAttribute('stroke','#dd4400')
  await field('Screen sizes').selectOption('mobile')
  await expect.poll(() => app.locator('html').evaluate(() => innerWidth)).toBe(390)
  await set('Fill color','#ffcc00')
  await expect(path).toHaveAttribute('fill','#ffcc00')
  await set('Opacity (%)','45')
  await expect(shapes.first()).toHaveCSS('opacity','0.45')
  await button('Desktop').click()
  await expect(shapes.first()).toHaveCSS('opacity','1')
  await field('Screen sizes').selectOption('adaptive')
  await expect(path).toHaveAttribute('fill','#2266ee')
  await set('Stroke width','6')
  await expect(path).toHaveAttribute('stroke-width','6')
  await button('Duplicate').click()
  await expect(shapes).toHaveCount(2)
  await expect(button('Remove duplicate')).toBeVisible()
  await set('Sides','4')
  await expect.poll(async () => (await shapes.last().locator('[data-shape-path]').getAttribute('d')).split(' C ').length - 1).toBe(4)
  await button('Undo').click()
  await expect(field('Sides')).toHaveValue('7')
  await button('Redo').click()
  await expect(field('Sides')).toHaveValue('4')
  await page.getByText('Saved locally').waitFor()
  await page.reload()
  await expect(shapes).toHaveCount(2)
  await expect(path).toHaveAttribute('fill','#2266ee')
  await button('Mobile').click()
  await expect(shapes.first()).toHaveCSS('opacity','0.45')
  await expect(path).toHaveAttribute('fill','#ffcc00')
  await expect(path).toHaveAttribute('stroke-width','6')
  await button('Preview').click()
  await expect(shapes.first().locator('[data-shape-hit]')).toHaveAttribute('pointer-events','none')
  await page.getByRole('button',{name:/Apply to AI/}).click()
  const {edits} = await cli('wait','--timeout','4')
  assert.equal(edits[0].change.content.shape.type, 'polygon')
  assert.equal(edits.at(-1).change.properties.sides, 4)
  assert.equal(edits.find(e => e.device === 'mobile' && e.change.kind === 'style').change.styles.opacity,'0.45')
  assert.deepEqual(errors, [])
})
