import test from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { expect } from 'playwright/test'
import { isolated, root, session } from './helpers.mjs'

const demo = join(root, 'examples/website')

// Draw in the hero's top padding. Measure in preview pixels so the inspector
// opening and changing the iframe's scale doesn't affect the assertions.
async function startLine(page, app, dx, dy) {
  await expect(app.locator('visual-edit-overlay #drawing')).toBeVisible()
  const {x, y} = await app.locator('.hero').evaluate(el => {
    const rect = el.getBoundingClientRect()
    return {x:rect.left + 48, y:rect.top + 14}
  })
  const frame = await app.owner().evaluate(el => {
    const rect = el.getBoundingClientRect()
    return {left:rect.left, top:rect.top, scale:rect.width / el.offsetWidth}
  })
  const left = frame.left + x * frame.scale
  const top = frame.top + y * frame.scale
  await page.mouse.move(left, top)
  await page.mouse.down()
  await page.mouse.move(left + dx * frame.scale, top + dy * frame.scale, {steps:5})
  await expect(app.locator('visual-edit-overlay #stroke')).toBeVisible()
  return {x, y}
}

function bounds(line) {
  return line.evaluate(el => {
    const {left, top, right, bottom} = el.getBoundingClientRect()
    return {left, top, right, bottom}
  })
}

test('dragging a line selects it and preserves its geometry through undo, redo, reload and Apply', async t => {
  const {page, app, button, cli, errors} = await session(t, demo, await isolated(t))
  const draw = button('Draw line')
  const line = app.locator('[id^="visual-edit-"]')
  await draw.click()
  await expect(draw).toHaveAttribute('aria-pressed', 'true')
  const {x, y} = await startLine(page, app, 162, 48)
  await page.mouse.up()
  await expect(line).toBeVisible()
  await expect(button('Remove line')).toBeVisible()
  await expect(draw).toHaveAttribute('aria-pressed', 'false')
  const original = await bounds(line)
  assert.ok(Math.abs(original.left - x) < 4 && Math.abs(original.top - y) < 4)
  assert.ok(Math.abs(original.right - x - 162) < 4 && Math.abs(original.bottom - y - 48) < 4)

  await button('Undo').click()
  await expect(line).toHaveCount(0)
  await button('Redo').click()
  await expect.poll(() => bounds(line)).toEqual(original)
  await page.getByText('Saved locally').waitFor()
  await page.reload()
  await expect.poll(() => bounds(line)).toEqual(original)

  await page.getByRole('button', {name:/Apply to AI/}).click()
  const {edits} = await cli('wait', '--timeout', '4')
  assert.equal(edits.length, 1)
  const [{id, target, change}] = edits
  assert.equal(target.selector, '#visual-edit-' + id)
  assert.equal(change.kind, 'insert')
  assert.equal(change.content.kind, 'line')
  assert.deepEqual(errors, [])
})

test('Escape cancels a line mid-drag and Shift snaps a new stroke to horizontal', async t => {
  const {page, app, button, errors} = await session(t, demo, await isolated(t))
  const draw = button('Draw line')
  const line = app.locator('[id^="visual-edit-"]')
  await button('Mobile').click()
  await expect.poll(() => app.locator('html').evaluate(() => innerWidth)).toBe(390)
  await draw.click()
  await startLine(page, app, 120, 14)
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await expect(draw).toHaveAttribute('aria-pressed', 'false')
  await expect(line).toHaveCount(0)
  await expect(button('Undo')).toBeDisabled()

  await draw.click()
  await page.keyboard.down('Shift')
  const {y} = await startLine(page, app, 150, 15)
  await page.mouse.up()
  await page.keyboard.up('Shift')
  await expect(line).toBeVisible()
  const {left, top, right, bottom} = await bounds(line)
  assert.ok(Math.abs(right - left - 150) < 4)
  assert.ok(Math.abs(top - y) < 4 && Math.abs(bottom - y) < 4)
  await button('Remove line').click()
  await expect(line).toHaveCount(0)
  await expect(page.getByRole('button', {name:/Apply to AI/})).toBeDisabled()
  assert.deepEqual(errors, [])
})

test('both endpoints move independently and line properties update the stroke', async t => {
  const {page, app, button, errors} = await session(t, demo, await isolated(t))
  const line = app.locator('span[id^="visual-edit-"]')
  await button('Draw line').click()
  await page.keyboard.press('Enter')
  await expect(button('Remove line')).toBeVisible()
  const start = app.locator('visual-edit-overlay [data-handle=start]')
  const end = app.locator('visual-edit-overlay [data-handle=end]')
  for (const [moving, fixed] of [[end, start], [start, end]]) {
    await moving.hover()
    const {x, y, width, height} = await moving.boundingBox()
    const before = await fixed.boundingBox()
    await page.mouse.down()
    await page.mouse.move(x + width / 2 + 32, y + height / 2 + 48, {steps:5})
    await page.mouse.up()
    await expect.poll(async () => Math.abs((await moving.boundingBox()).y - y - 48)).toBeLessThan(2)
    const after = await fixed.boundingBox()
    assert.ok(Math.hypot(before.x - after.x, before.y - after.y) < 1)
  }
  for (const [label, value] of [['Thickness','8'], ['Length','260'], ['Line color','#cc2277']]) {
    const field = page.getByLabel(label, {exact:true})
    await field.fill(value)
    await field.press('Enter')
  }
  await expect(line).toHaveCSS('height', '8px')
  await expect(line).toHaveCSS('width', '260px')
  await expect(line).toHaveCSS('background-color', 'rgb(204, 34, 119)')
  await button('Undo').click()
  await expect(line).toHaveCSS('background-color', 'rgb(20, 21, 19)')
  await page.keyboard.press('Delete')
  await expect(line).toHaveCount(0)
  await button('Undo').click()
  await expect(line).toHaveCSS('height', '8px')
  assert.deepEqual(errors, [])
})

test('a long desktop stroke fits a narrower preview and returns to its drawn length', async t => {
  const {page, app, button, errors} = await session(t, demo, await isolated(t))
  const line = app.locator('span[id^="visual-edit-"]')
  await button('Draw line').click()
  await startLine(page, app, 900, 50)
  await page.mouse.up()
  await expect(line).toBeVisible()
  const original = await bounds(line)
  await button('Mobile').click()
  await expect.poll(() => app.locator('html').evaluate(el => el.scrollWidth)).toBe(390)
  const mobile = await bounds(line)
  assert.ok(mobile.left >= -1 && mobile.right <= 391 && mobile.right > mobile.left)
  await button('Desktop').click()
  await expect.poll(async () => {
    const {left, right} = await bounds(line)
    return Math.abs(right - left - (original.right - original.left))
  }).toBeLessThan(1)
  assert.deepEqual(errors, [])
})
