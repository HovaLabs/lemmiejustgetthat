import test from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { expect } from 'playwright/test'
import { isolated, root, session } from './helpers.mjs'

// Fixed, unequal boxes give exact expected distances at any canvas zoom.
async function setup(t) {
  const editor = await session(t, join(root, 'tests/fixtures/static'), await isolated(t))
  const {app, page, errors} = editor
  t.after(() => assert.deepEqual(errors, []))
  await app.locator('body').evaluate(body => {
    body.style.cssText = 'margin:0; min-height:100vh'
    body.replaceChildren(...[[80,80,80], [200,95,100], [375,112,80]].map(([left, top, width], i) => {
      const el = document.createElement('p')
      el.id = ['a','b','c'][i]
      el.textContent = el.id
      el.style.cssText = `position:absolute;margin:0;padding:0;left:${left}px;top:${top}px;width:${width}px;height:70px;background:beige`
      return el
    }))
  })
  const point = async (x,y) => {
    const frame = await app.owner().boundingBox()
    const scale = frame.width / await app.owner().evaluate(el => el.offsetWidth)
    return page.mouse.move(frame.x + x * scale, frame.y + y * scale, {steps:4})
  }
  const positions = () => app.locator('body p').evaluateAll(items => items.map(el => {
    const {x,y,width} = el.getBoundingClientRect()
    return [x,y,width]
  }))
  return {...editor, point, positions, overlay:app.locator('visual-edit-overlay')}
}

test('a marquee selects enclosed items, with alignment and equal spacing undoable', async t => {
  const {page, point, overlay, positions, button} = await setup(t)
  const initial = await positions()
  await point(30, 40)
  await page.mouse.down()
  await point(480, 205)
  await expect(overlay.locator('#marquee')).toBeVisible()
  await page.mouse.up()
  await expect(overlay.locator('#marquee')).toBeHidden()
  await expect(overlay.locator('.member:visible')).toHaveCount(3)
  await button('Align top').click()
  await expect.poll(positions).toEqual([[80,80,80],[200,80,100],[375,80,80]])
  await button('Distribute horizontally').click()
  await expect.poll(positions).toEqual([[80,80,80],[217.5,80,100],[375,80,80]])
  await button('Undo').click()
  await expect.poll(positions).toEqual([[80,80,80],[200,80,100],[375,80,80]])
  await button('Undo').click()
  await expect.poll(positions).toEqual(initial)
})

test('Alt measures in CSS pixels and moving snaps to an equal gap and adjacent edge', async t => {
  const {page, app, point, overlay, positions, button} = await setup(t)
  await app.locator('#a').click()
  await page.getByLabel('Copy',{exact:true}).waitFor()
  await page.keyboard.down('Alt')
  await app.locator('#b').hover()
  await expect(overlay.locator('.measurement')).toHaveText('40 px')
  await page.keyboard.up('Alt')
  await expect(overlay.locator('.measurement')).toHaveCount(0)
  await expect(button('Undo')).toBeDisabled()
  await button('Free move').click()
  await point(415,147)
  await page.mouse.down()
  await point(381,133)
  await expect(overlay.locator('.measurement')).toHaveText(['40 px','40 px'])
  await expect(overlay.locator('.snap-guide').first()).toBeVisible()
  await page.mouse.up()
  await expect.poll(positions).toEqual([[80,80,80],[200,95,100],[340,95,80]])
  await expect(overlay.locator('.snap-guide,.measurement')).toHaveCount(0)
  await button('Undo').click()
  await expect.poll(positions).toEqual([[80,80,80],[200,95,100],[375,112,80]])
})

test('a resize grip snaps to an adjacent edge and Control allows a fine adjustment', async t => {
  const {page, app, point, overlay, positions, button} = await setup(t)
  await app.locator('#a').click()
  await page.getByLabel('Copy',{exact:true}).waitFor()
  const grip = overlay.locator('[data-handle="e"]')
  await grip.hover()
  await page.mouse.down()
  await point(198.5,115)
  await expect(overlay.locator('.snap-guide').first()).toBeVisible()
  await page.mouse.up()
  await expect.poll(async () => (await positions())[0]).toEqual([80,80,120])
  await button('Undo').click()
  await expect.poll(async () => (await positions())[0]).toEqual([80,80,80])
  await grip.hover()
  await page.mouse.down()
  await page.keyboard.down('Control')
  await point(198.5,115)
  await expect(overlay.locator('.snap-guide')).toHaveCount(0)
  await page.mouse.up()
  await page.keyboard.up('Control')
  await expect.poll(async () => (await positions())[0][2]).toBeGreaterThan(115)
  assert.ok((await positions())[0][2] < 120)
})
