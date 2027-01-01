import test from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { expect } from 'playwright/test'
import { isolated, root, session } from './helpers.mjs'

async function center(locator) {
  await expect(locator).toBeVisible()
  const {x, y, width, height} = await locator.boundingBox()
  return {x:x + width / 2, y:y + height / 2}
}

async function draw(t, rise = 0) {
  const editor = await session(t, join(root, 'examples/website'), await isolated(t))
  const {app, page, button} = editor
  const line = app.locator('span[id^="visual-edit-"]')
  const handle = name => app.locator(`visual-edit-overlay [data-handle="${name}"]`)
  await button('Draw line').click()
  const plane = app.locator('visual-edit-overlay #drawing')
  await expect(plane).toBeVisible()
  const {x, y, width, height} = await plane.boundingBox()
  await page.mouse.move(x + width * .25, y + height * .4)
  await page.mouse.down()
  await page.mouse.move(x + width * .75, y + height * .4 + rise, {steps:5})
  await page.mouse.up()
  await expect(button('Remove line')).toBeVisible()
  // The inspector changes the preview scale. Wait for the grips to settle.
  await handle('start').hover({trial:true})
  const midpoint = await center(line)
  await page.mouse.dblclick(midpoint.x, midpoint.y)
  const point = handle('point-1')
  const added = await center(point)
  assert.ok(Math.hypot(added.x - midpoint.x, added.y - midpoint.y) < 2)
  const path = line.locator('[data-line-path]')
  await expect(path).toHaveAttribute('d', /M/i)
  return {...editor, handle, point, path}
}

async function drag(page, grip, dx, dy) {
  const {x, y} = await center(grip)
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + dx, y + dy, {steps:6})
  await page.mouse.up()
  await expect.poll(async () => {
    const moved = await center(grip)
    return Math.hypot(moved.x - x - dx, moved.y - y - dy)
  }).toBeLessThan(2)
}

test('double-click adds a point and each point or curve drag saves one reversible path edit', async t => {
  const {page, button, cli, handle, point, path, errors} = await draw(t)
  const straight = await path.getAttribute('d')
  await drag(page, point, 22, 65)
  await expect(path).not.toHaveAttribute('d', straight)
  const moved = await path.getAttribute('d')
  const anchor = await center(point)
  await drag(page, handle('control-1-out'), 18, -76)
  await expect(path).not.toHaveAttribute('d', moved)
  const curved = await path.getAttribute('d')
  assert.match(curved, /C/i)
  const after = await center(point)
  assert.ok(Math.hypot(after.x - anchor.x, after.y - anchor.y) < .5)

  await button('Undo').click()
  await expect(path).toHaveAttribute('d', moved)
  await button('Undo').click()
  await expect(path).toHaveAttribute('d', straight)
  await button('Redo').click()
  await expect(path).toHaveAttribute('d', moved)
  await button('Redo').click()
  await expect(path).toHaveAttribute('d', curved)
  await page.getByText('Saved locally').waitFor()
  await page.reload()
  await expect(path).toHaveAttribute('d', curved)

  await page.getByRole('button', {name:/Apply to AI/}).click()
  const {edits} = await cli('wait', '--timeout', '4')
  assert.deepEqual(edits.map(e => e.change.kind), ['insert', 'path', 'path', 'path'])
  assert.ok(edits.every(e => e.target.selector === edits[0].target.selector))
  assert.ok(edits.slice(1).every(e => e.change.width > 0))
  const [added, repositioned, bent] = edits.slice(1).map(e => e.change.points)
  assert.equal(added.length, 3)
  assert.ok(repositioned[1].y > added[1].y)
  assert.equal(bent[1].y, repositioned[1].y)
  assert.notDeepEqual(bent[1].out, repositioned[1].out)
  assert.ok(bent[1].in.y > 0 && bent[1].out.y < 0)
  assert.deepEqual(errors, [])
})

test('either endpoint can bend the stroke while all three dots stay in place', async t => {
  const {page, handle, point, path, errors} = await draw(t)
  const dots = [handle('start'), point, handle('end')]
  const original = await Promise.all(dots.map(center))
  for (const [dot, control, dy] of [[dots[0], 'control-0-out', -58], [dots[2], 'control-2-in', 62]]) {
    await dot.click()
    const before = await path.getAttribute('d')
    await drag(page, handle(control), 0, dy)
    await expect(path).not.toHaveAttribute('d', before)
    const after = await Promise.all(dots.map(center))
    for (const [i, p] of original.entries()) {
      assert.ok(Math.hypot(after[i].x - p.x, after[i].y - p.y) < .5)
    }
  }
  assert.deepEqual(errors, [])
})

// Sample the rendered curve in iframe coordinates so the test also exercises
// the line's rotation and the scaled canvas when targeting a second insertion.
function sample(path) {
  return path.evaluate(el => {
    const length = el.getTotalLength()
    const matrix = el.getScreenCTM()
    return Array.from({length:21}, (_, i) => {
      const {x, y} = el.getPointAtLength(length * i / 20).matrixTransform(matrix)
      return {x, y}
    })
  })
}

test('double-clicking an existing curve splits it at the pointer without changing its shape', async t => {
  const {app, page, button, handle, path, errors} = await draw(t, 105)
  const incoming = await center(handle('control-1-in'))
  await page.keyboard.down('Alt')
  await drag(page, handle('control-1-out'), 12, -100)
  await page.keyboard.up('Alt')
  const fixed = await center(handle('control-1-in'))
  assert.ok(Math.hypot(fixed.x - incoming.x, fixed.y - incoming.y) < .5)
  const before = await sample(path)
  const at = before[15]
  const pointer = await app.owner().evaluate((frame, {x, y}) => {
    const rect = frame.getBoundingClientRect()
    return {x:rect.left + x * rect.width / frame.offsetWidth, y:rect.top + y * rect.height / frame.offsetHeight}
  }, at)
  await page.mouse.dblclick(pointer.x, pointer.y)
  const added = await center(handle('point-2'))
  assert.ok(Math.hypot(added.x - pointer.x, added.y - pointer.y) < 2)
  const after = await sample(path)
  for (const [i, p] of before.entries()) {
    assert.ok(Math.hypot(p.x - after[i].x, p.y - after[i].y) < 1)
  }
  await button('Undo').click()
  await expect(handle('point-2')).toBeHidden()
  await expect(handle('point-1')).toBeVisible()
  assert.deepEqual(errors, [])
})

test('a two-point line can bend, resize by arc length and stay interactive only in Edit', async t => {
  const {page, app, button, errors} = await session(t, join(root, 'examples/website'), await isolated(t))
  const path = app.locator('span[id^="visual-edit-"] [data-line-path]')
  const handle = name => app.locator(`visual-edit-overlay [data-handle="${name}"]`)
  await button('Draw line').click()
  await page.keyboard.press('Enter')
  await expect(button('Remove line')).toBeVisible()
  await handle('start').click()
  await drag(page, handle('control-0-out'), 0, -90)
  const length = () => path.evaluate(p => p.getTotalLength())
  const field = page.getByLabel('Length', {exact:true})
  await expect.poll(async () => Number(await field.inputValue())).toBeGreaterThan(160)
  assert.ok(Math.abs(Number(await field.inputValue()) - await length()) < .1)
  await field.fill('480')
  await field.press('Enter')
  await expect.poll(async () => Math.abs(await length() - 480)).toBeLessThan(.2)
  await button('Preview').click()
  await expect(app.locator('[data-line-hit]')).toHaveCSS('pointer-events', 'none')
  await expect(handle('start')).toBeHidden()
  await button('Mobile').click()
  await expect.poll(() => app.locator('html').evaluate(el => el.scrollWidth)).toBe(390)
  await button('Edit').click()
  await expect(app.locator('[data-line-hit]')).toHaveCSS('pointer-events', 'stroke')
  assert.deepEqual(errors, [])
})
