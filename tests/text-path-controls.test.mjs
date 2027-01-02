import test from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { expect } from 'playwright/test'
import { isolated, root, session } from './helpers.mjs'

async function open(t) {
  const editor = await session(t,join(root,'tests/fixtures/static'),await isolated(t))
  const {page,app,errors} = editor
  t.after(() => assert.deepEqual(errors,[]))
  const field = name => page.getByLabel(name,{exact:true})
  async function set(name,value) {
    await field(name).fill(String(value))
    await field(name).press('Enter')
    await expect(field(name)).toHaveValue(String(value))
  }
  const heading = app.locator('h1')
  await heading.click()
  const text = app.locator('[data-visual-text-path] textPath')
  const curve = app.locator('[data-visual-text-path] [data-text-curve]')
  return {...editor,field,set,heading,text,curve}
}

test('circular text controls on an existing heading survive undo, history and Apply',async t => {
  const {button,page,cli,field,set,heading,text,curve} = await open(t)
  await button('Circle text').click()
  await expect(text).toHaveText('Print workshop')
  await expect(field('Angle (°)')).toHaveValue('0')
  await expect(field('Baseline (px)')).toHaveValue('0')
  await expect(field('Orientation')).toHaveValue('normal')
  await expect(button('Fit to path')).toHaveAttribute('aria-pressed','false')
  const original = await curve.getAttribute('d')
  await set('Radius (px)',145)
  await expect(curve).not.toHaveAttribute('d',original)
  await set('Angle (°)',-45)
  await set('Baseline (px)',12)
  await field('Orientation').selectOption('reverse')
  await expect(field('Orientation')).toHaveValue('reverse')
  await button('Fit to path').click()
  await expect(button('Fit to path')).toHaveAttribute('aria-pressed','true')
  await button('Remove text path').click()
  await expect(text).toHaveCount(0)
  await expect(heading).toHaveText('Print workshop')
  await button('Undo').click()
  await expect(text).toHaveText('Print workshop')
  await expect(field('Angle (°)')).toHaveValue('-45')
  await expect(button('Fit to path')).toHaveAttribute('aria-pressed','true')
  await button('Changes').click()
  await expect(page.locator('.history article')).toHaveCount(6)
  await page.getByRole('button',{name:/Apply to AI/}).click()
  const {edits} = await cli('wait','--timeout','4')
  assert.ok(edits.every(edit => edit.target.tag === 'h1' && edit.change.kind === 'text-path'))
  assert.deepEqual(edits.at(-1).change.path,{type:'circle',radius:145,offset:-45,baseline:12,reverse:true,fit:true})
})

test('drawn text paths support cancel, a custom start, switching to a circle and undo',async t => {
  const {button,page,field,set,text} = await open(t)
  await button('Draw text path').click()
  await button('Cancel drawing').click()
  await expect(button('Circle text')).toBeEnabled()
  await expect(button('Undo')).toBeDisabled()
  await button('Draw text path').click()
  await button('Cancel drawing').waitFor()
  const box = await page.locator('iframe[title="Website preview"]').boundingBox()
  const x = box.x + box.width * .25, y = box.y + box.height * .4
  await page.mouse.move(x,y)
  await page.mouse.down()
  await page.mouse.move(x+110,y+60,{steps:8})
  await page.mouse.move(x+230,y-15,{steps:8})
  await page.mouse.up()
  await expect(text).toHaveText('Print workshop')
  await set('Start (%)',20)
  await set('Baseline (px)',-8)
  await button('Circle text').click()
  await expect(field('Angle (°)')).toHaveValue('0')
  await expect(field('Baseline (px)')).toHaveValue('-8')
  await expect(field('Start (%)')).toHaveCount(0)
  await button('Undo').click()
  await expect(field('Start (%)')).toHaveValue('20')
  await expect(field('Baseline (px)')).toHaveValue('-8')
  await expect(field('Radius (px)')).toHaveCount(0)
})
