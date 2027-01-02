import test from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { expect } from 'playwright/test'
import { isolated, root, session } from './helpers.mjs'

const site = join(root, 'tests/fixtures/static')
const shift = {modifiers:['Shift']}

async function selectPair(t) {
  const editor = await session(t, site, await isolated(t))
  const {page, app} = editor
  const first = app.locator('#first')
  const last = app.locator('#last')
  const copy = page.getByRole('textbox', {name:'Copy', exact:true})
  const box = app.locator('visual-edit-overlay #box')
  const group = app.locator('visual-edit-overlay #box[data-multi]')
  await first.click()
  await expect(copy).toHaveValue('Paper')
  await last.click(shift)
  await expect(group).toBeVisible()
  await expect(box.locator('#label')).toContainText('2 selected')
  await expect(page.locator('aside').getByText('2 selected', {exact:true})).toBeVisible()
  return {...editor, first, last, copy, box, group}
}

test('Shift-click toggles membership, plain click selects one item and Escape clears selection', async t => {
  const {page, app, button, first, last, copy, box, group, errors} = await selectPair(t)
  const outlines = app.locator('visual-edit-overlay .member:visible')
  await expect(outlines).toHaveCount(2)
  const image = app.locator('img')
  await image.click(shift)
  await expect(outlines).toHaveCount(3)
  await image.click(shift)
  await expect(outlines).toHaveCount(2)
  await first.click(shift)
  await expect(group).toBeHidden()
  await expect(copy).toHaveValue('Ink')
  await first.click(shift)
  await expect(group).toBeVisible()
  await last.click()
  await expect(copy).toHaveValue('Ink')
  await expect(outlines).toHaveCount(0)
  await first.click(shift)
  await expect(group).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(box).toBeHidden()
  await expect(outlines).toHaveCount(0)
  await expect(button('Undo')).toBeDisabled()
  assert.deepEqual(errors, [])
})

test('nudging and dragging a member move the whole selection in separate undo steps', async t => {
  const {page, app, first, button, errors} = await selectPair(t)
  const positions = () => app.locator('article p').evaluateAll(nodes => nodes.map(node => {
    const {x,y} = node.getBoundingClientRect()
    return [x,y]
  }))
  const original = await positions()
  await page.keyboard.press('Shift+ArrowRight')
  const nudged = original.map(([x,y]) => [x+10,y])
  await expect.poll(positions).toEqual(nudged)

  // Drag from a member, away from any resize handle or selection label.
  const scale = await app.owner().evaluate(el => el.getBoundingClientRect().width / el.offsetWidth)
  await first.hover()
  const {x, y, width, height} = await first.boundingBox()
  await page.mouse.down()
  await page.mouse.move(x + width/2 + 40*scale, y + height/2 + 24*scale, {steps:6})
  await page.mouse.up()
  await expect.poll(async () => (await positions()).every(([left,top], i) =>
    Math.abs(left - nudged[i][0] - 40) < 2 && Math.abs(top - nudged[i][1] - 24) < 2
  )).toBe(true)
  const moved = await positions()
  await button('Undo').click()
  await expect.poll(positions).toEqual(nudged)
  await button('Undo').click()
  await expect.poll(positions).toEqual(original)
  await button('Redo').click()
  await expect.poll(positions).toEqual(nudged)
  await button('Redo').click()
  await expect.poll(positions).toEqual(moved)
  assert.deepEqual(errors, [])
})

test('Shift-click can start a selection and pick inline text without moving its parent twice', async t => {
  const {page, app, button, errors} = await session(t, join(root, 'examples/website'), await isolated(t))
  const heading = app.locator('.hero h1')
  const word = heading.locator('em')
  const image = app.locator('.hero img')
  await page.keyboard.down('Shift')
  await heading.click({position:{x:50, y:40}})
  await expect(page.getByLabel('Copy', {exact:true})).toHaveValue(/Hi/)
  await image.click()
  await expect(app.locator('visual-edit-overlay .member:visible')).toHaveCount(2)
  await word.click()
  await page.keyboard.up('Shift')
  await expect(app.locator('visual-edit-overlay .member:visible')).toHaveCount(2)
  const positions = () => app.locator('.hero h1, .hero h1 em, .hero img').evaluateAll(nodes =>
    nodes.map(node => node.getBoundingClientRect().x))
  const [title, text, picture] = await positions()
  await page.keyboard.press('Shift+ArrowRight')
  await expect.poll(positions).toEqual([title, text + 10, picture + 10])
  await button('Undo').click()
  await expect.poll(positions).toEqual([title, text, picture])
  assert.deepEqual(errors, [])
})

test('deleting a selection is one undoable action and sends one deletion per target', async t => {
  const {page, app, button, cli, first, last, box, errors} = await selectPair(t)
  await page.keyboard.press('Delete')
  await expect(first).toBeHidden()
  await expect(last).toBeHidden()
  await expect(box).toBeHidden()
  await expect(app.locator('img')).toBeVisible()
  await page.getByText('Saved locally').waitFor()
  await page.reload()
  await app.locator('visual-edit-overlay').waitFor({state:'attached'})
  await button('Undo').click()
  await expect(first).toBeVisible()
  await expect(last).toBeVisible()
  await expect(button('Undo')).toBeDisabled()
  await button('Redo').click()
  await expect(first).toBeHidden()
  await expect(last).toBeHidden()
  await page.getByRole('button',{name:/Apply to AI/}).click()
  const {edits} = await cli('wait', '--timeout', '4')
  assert.deepEqual(edits.map(e => [e.target.selector, e.change.kind]).sort(),
    [['#first','delete'], ['#last','delete']])
  assert.deepEqual(errors, [])
})

test('shared properties apply to every member and group history works with Undo all changes', async t => {
  const {page, app, button, first, last, box, errors} = await selectPair(t)
  const font = page.getByLabel('Font size', {exact:true})
  await font.fill('22')
  await font.press('Enter')
  for (const text of [first, last]) await expect(text).toHaveCSS('font-size', '22px')

  const image = app.locator('img')
  await image.click(shift)
  await expect(font).toBeHidden()
  const opacity = page.getByLabel('Opacity (%)', {exact:true})
  await opacity.fill('60')
  await opacity.press('Enter')
  const all = [first, last, image]
  for (const node of all) await expect(node).toHaveCSS('opacity', '0.6')
  await button('Clear selection').click()
  await expect(box).toBeHidden()
  await button('Undo all changes').click()
  for (const node of all) await expect(node).toHaveCSS('opacity', '1')
  await button('Redo').click()
  for (const node of all) await expect(node).toHaveCSS('opacity', '0.6')
  await button('Undo').click()
  for (const node of all) await expect(node).toHaveCSS('opacity', '1')
  for (const text of [first, last]) await expect(text).toHaveCSS('font-size', '22px')
  assert.deepEqual(errors, [])
})
