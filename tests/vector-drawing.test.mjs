import test from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { expect } from 'playwright/test'
import { isolated, root, session } from './helpers.mjs'

async function drawing(t) {
  const editor = await session(t, join(root,'examples/website'), await isolated(t))
  const {page, app, button} = editor
  const plane = app.locator('visual-edit-overlay #drawing')
  const shapes = app.locator('[data-visual-shape]')
  const grip = key => app.locator(`visual-edit-overlay [data-handle="${key}"]`)
  async function choose(name) {
    await button('Shapes').click()
    await page.getByRole('menuitem', {name, exact:true}).click()
    await expect(plane).toBeVisible()
    await plane.hover({trial:true})
    const {x,y,width,height} = await plane.boundingBox()
    return {x:x+width*0.35, y:y+height*0.35}
  }
  return {...editor, plane, shapes, grip, choose}
}

async function drag(page, {x,y}, dx,dy) {
  await page.mouse.move(x,y)
  await page.mouse.down()
  await page.mouse.move(x+dx, y+dy, {steps:5})
  await page.mouse.up()
}

async function center(locator) {
  await expect(locator).toBeVisible()
  const {x,y,width,height} = await locator.boundingBox()
  return {x:x+width/2, y:y+height/2}
}

test('dragging draws regular polygons and circles, Shift constrains rectangles, and edges stretch circles', async t => {
  const {page, shapes, grip, choose, errors} = await drawing(t)
  for (const [i, tool] of ['Polygon','Rectangle','Circle'].entries()) {
    const at = await choose(tool)
    if (tool === 'Rectangle') await page.keyboard.down('Shift')
    await drag(page, at, 160, 95)
    if (tool === 'Rectangle') await page.keyboard.up('Shift')
    await expect(shapes).toHaveCount(i+1)
    await grip('e').hover({trial:true})
    const shape = shapes.nth(i)
    await expect(shape).toHaveAttribute('data-visual-shape', tool.toLowerCase())
    const {width,height} = await shape.boundingBox()
    assert.ok(width > 90 && Math.abs(width-height) < 1)
    await expect(shape.locator('[data-shape-path]')).toHaveAttribute('d', / Z$/)
  }
  const circle = shapes.last()
  const before = await circle.boundingBox()
  await drag(page, await center(grip('e')), 60,0)
  await expect.poll(async () => (await circle.boundingBox()).width).toBeGreaterThan(before.width + 45)
  assert.ok(Math.abs((await circle.boundingBox()).height-before.height) < 2)
  assert.deepEqual(errors, [])
})

test('the pen closes a cubic path once, edits and splits the closing edge, and can delete a point', async t => {
  const {page, shapes, grip, choose, errors, button} = await drawing(t)
  const {x,y} = await choose('Pen')
  await page.mouse.click(x,y)
  await drag(page, {x:x+170,y}, 20,45)
  await page.mouse.click(x+170,y+160)
  await page.mouse.click(x,y+160)
  await expect(shapes).toHaveCount(0)
  await page.mouse.click(x,y)
  await expect(shapes).toHaveCount(1)
  await grip('se').hover({trial:true})
  const path = shapes.locator('[data-shape-path]')
  const original = await path.getAttribute('d')
  assert.equal(original.split(' C ').length, 5)
  // The dragged anchor's incoming tangent bows the curve above both endpoints.
  assert.ok(await path.evaluate(p => p.getBBox().height > p.getPointAtLength(0).y + 1 && p.getPointAtLength(0).y > 1))
  const centerPoint = await center(shapes)
  await page.mouse.dblclick(centerPoint.x, centerPoint.y)
  const first = await center(grip('point-0'))
  const last = await center(grip('point-3'))
  const midY = (first.y+last.y)/2
  await page.mouse.dblclick(first.x, midY)
  const split = await center(grip('point-4'))
  assert.ok(Math.hypot(split.x-first.x, split.y-midY) < 2)
  await page.keyboard.press('Delete')
  await expect(grip('point-4')).toBeHidden()
  await expect(shapes).toHaveCount(1)
  await button('Undo').click()
  await expect(grip('point-4')).toBeVisible()
  await button('Undo').click()
  await expect(path).toHaveAttribute('d', original)
  await grip('point-0').click()
  await drag(page, await center(grip('control-0-in')), -32, 9)
  await expect(path).not.toHaveAttribute('d', original)
  const anchor = await center(grip('point-0'))
  assert.ok(Math.hypot(anchor.x-first.x, anchor.y-first.y) < 1)
  await drag(page, anchor, 35, 28)
  await expect.poll(async () => (await center(grip('point-0'))).x).toBeGreaterThan(anchor.x+30)
  await page.keyboard.press('Escape')
  await expect(grip('point-0')).toBeHidden()
  await expect(grip('se')).toBeVisible()
  assert.deepEqual(errors, [])
})

test('a pen draft cancels cleanly, Enter requires three anchors, and closing is one undo step', async t => {
  const {page, shapes, plane, choose, errors, button} = await drawing(t)
  const {x,y} = await choose('Pen')
  await page.mouse.click(x,y)
  await page.mouse.click(x+140,y)
  await page.keyboard.press('Enter')
  await expect(plane).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(plane).toBeHidden()
  await expect(shapes).toHaveCount(0)
  await choose('Pen')
  await page.mouse.click(x,y)
  await page.mouse.click(x+150,y)
  await page.mouse.click(x+75,y+150)
  await page.keyboard.press('Enter')
  await expect(shapes.locator('[data-shape-path]')).toHaveAttribute('d', /^M (?:.*? C ){3}[^C]* Z$/)
  await button('Undo').click()
  await expect(shapes).toHaveCount(0)
  await button('Redo').click()
  await expect(shapes).toHaveCount(1)
  assert.deepEqual(errors, [])
})

test('editing a mirrored, rotated rectangle follows the pointer, and undo returns its radius controls', async t => {
  const {page, shapes, choose, button, grip, errors} = await drawing(t)
  await drag(page, await choose('Rectangle'), 175,115)
  const field = label => page.getByLabel(label, {exact:true})
  for (const [label, value] of [['Corner radius','16'], ['Rotation (°)','30']]) {
    await field(label).fill(value)
    await field(label).press('Enter')
  }
  await button('Flip horizontal').click()
  await expect(shapes).toHaveCSS('scale','-1 1')
  const box = await center(shapes)
  await page.mouse.dblclick(box.x,box.y)
  await expect(grip('point-7')).toBeVisible()
  const grip0 = grip('point-0')
  const start = await center(grip0)
  await drag(page, start, 31, 21)
  await expect(shapes).toHaveAttribute('data-visual-shape','path')
  const moved = await center(grip0)
  assert.ok(Math.hypot(moved.x-start.x-31, moved.y-start.y-21) < 2)
  await button('Undo').click()
  await expect(shapes).toHaveAttribute('data-visual-shape','rectangle')
  await expect(field('Corner radius')).toHaveValue('16')
  assert.deepEqual(errors, [])
})

test('duplicate group retains editable shape children and keeps the original independent', async t => {
  const {page, app, shapes, choose, button, errors} = await drawing(t)
  const groups = app.locator('[data-visual-group]')
  const rectangle = app.locator('[data-visual-shape="rectangle"]')
  const start = await choose('Rectangle')
  await drag(page, start, 105,100)
  await expect(shapes).toHaveCount(1)
  const next = await choose('Circle')
  await drag(page, {x:next.x+180,y:next.y}, 105,100)
  await expect(shapes).toHaveCount(2)
  await rectangle.locator('[data-shape-hit]').click({modifiers:['Shift']})
  await button('Group').click()
  await expect(groups.locator('[data-shape-path]')).toHaveCount(2)
  await button('Duplicate').click()
  await expect(groups).toHaveCount(2)
  await expect(groups.last().locator('[data-shape-path]')).toHaveCount(2)
  const original = groups.first().locator('[data-visual-shape="rectangle"] [data-shape-path]')
  const copy = groups.last().locator('[data-visual-shape="rectangle"] [data-shape-path]')
  const d = await original.getAttribute('d')
  await expect(copy).toHaveAttribute('d', d)
  await groups.last().locator('[data-visual-shape="rectangle"] [data-shape-hit]').click({modifiers:['Control']})
  const radius = page.getByLabel('Corner radius', {exact:true})
  await radius.fill('24')
  await radius.press('Enter')
  await expect(copy).not.toHaveAttribute('d', d)
  await expect(original).toHaveAttribute('d', d)
  await page.getByText('Saved locally').waitFor()
  await page.reload()
  await expect(groups).toHaveCount(2)
  await expect(copy).not.toHaveAttribute('d', d)
  await expect(original).toHaveAttribute('d', d)
  assert.deepEqual(errors, [])
})
