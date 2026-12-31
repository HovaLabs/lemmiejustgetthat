import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { expect } from 'playwright/test'
import { isolated, root, session } from './helpers.mjs'

const demo = join(root, 'examples/website')

function checkInsert(edit, kind) {
  const {id, target, change} = edit
  assert.equal(change.kind, 'insert')
  assert.equal(change.content.kind, kind)
  assert.equal(target.selector, '#visual-edit-' + id)
  assert.equal(change.container.route, '/')
  assert.ok(change.container.selector && change.container.selector !== target.selector)
  assert.ok(change.x >= 0 && change.x <= 1 && change.y >= 0 && change.y <= 1)
  assert.ok(change.width > 0)
}

test('place a text box, type over the selection, style it and reopen the saved draft', async t => {
  const {page, app, button, cli, errors} = await session(t, demo, await isolated(t))
  const box = app.locator('p[id^="visual-edit-"]')
  const add = button('Add text')
  await add.click()
  await expect(add).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('Escape')
  await expect(add).toHaveAttribute('aria-pressed', 'false')
  await app.locator('.hero em').click()
  await expect(page.getByRole('combobox', {name:'Screen sizes'})).toBeVisible()
  await expect(box).toHaveCount(0)

  await add.click()
  await app.locator('.hero em').click()
  await expect(box.locator('[contenteditable]')).toBeFocused()
  const copy = 'Hello <em>world</em> & friends'
  await page.keyboard.insertText(copy)
  await page.keyboard.press('Enter')
  await expect(box).toHaveText(copy)
  await expect(box.locator('em')).toHaveCount(0)
  const size = page.getByRole('spinbutton', {name:'Font size', exact:true})
  await size.fill('31')
  await size.blur()
  await expect(box).toHaveCSS('font-size', '31px')
  await button('Undo').click()
  await expect(box).not.toHaveCSS('font-size', '31px')
  await button('Redo').click()
  await expect(box).toHaveCSS('font-size', '31px')
  await page.getByText('Saved locally').waitFor()
  await page.reload()
  await expect(box).toHaveText(copy)
  await expect(box).toHaveCSS('font-size', '31px')

  await page.getByRole('button', {name:/Apply to AI/}).click()
  const {edits} = await cli('wait', '--timeout', '4')
  checkInsert(edits[0], 'text')
  assert.ok(edits.every(edit => edit.target.selector === edits[0].target.selector))
  const lastCopy = edits.findLast(edit => edit.change.kind === 'text')
  assert.equal(lastCopy?.change.text ?? edits[0].change.content.text, copy)
  assert.equal(edits.at(-1).change.styles['font-size'], '31px')
  assert.deepEqual(errors, [])
})

test('place an uploaded image on mobile, undo and redo it, and send the actual asset', async t => {
  const {page, app, button, cli, errors} = await session(t, demo, await isolated(t))
  await button('Mobile').click()
  const png = new PNG({width:200, height:100})
  png.data.fill(255)
  const buffer = PNG.sync.write(png)
  const chooser = page.waitForEvent('filechooser')
  await button('Add image').click()
  await (await chooser).setFiles({name:'wide.png', mimeType:'image/png', buffer})
  await expect(button('Add image')).toHaveAttribute('aria-pressed', 'true')
  await app.locator('.hero em').click()
  const image = app.locator('img[id^="visual-edit-"]')
  await expect(image).toBeVisible()
  await image.evaluate(el => el.decode())
  const rect = await image.boundingBox()
  assert.ok(Math.abs(rect.width - 2 * rect.height) < 1)
  assert.equal(await app.locator('html').evaluate(el => el.scrollWidth), 390)
  await button('Undo').click()
  await expect(image).toHaveCount(0)
  await button('Redo').click()
  await expect(image).toBeVisible()
  await expect(app.locator('img[src="computer.webp"]')).toHaveCount(1)
  await page.getByRole('button', {name:/Apply to AI/}).click()
  const {edits} = await cli('wait', '--timeout', '4')
  assert.equal(edits.length, 1)
  checkInsert(edits[0], 'image')
  assert.equal(edits[0].viewport.width, 390)
  const {src, name, width, height} = edits[0].change.content
  assert.deepEqual([name, width, height], ['wide.png', 200, 100])
  assert.deepEqual(await readFile(src), buffer)
  assert.deepEqual(errors, [])
})

test('keyboard placement and removing an addition keep the other layers and their changes', async t => {
  const {page, app, button, errors} = await session(t, demo, await isolated(t))
  const boxes = app.locator('p[id^="visual-edit-"]')
  for (const copy of ['First box', 'Second box']) {
    await button('Add text').click()
    await page.keyboard.press('Enter')
    await expect(boxes.locator('[contenteditable]')).toBeFocused()
    await page.keyboard.insertText(copy)
    await page.keyboard.press('Enter')
    await expect(boxes.last()).toHaveText(copy)
  }
  await button('Changes').click()
  const latest = page.locator('article').filter({hasText:'Add text box'}).first()
  await latest.getByRole('button', {name:'Remove change'}).click()
  await expect(boxes).toHaveCount(1)
  await expect(boxes).toHaveText('First box')
  await expect(page.locator('.history')).not.toContainText('Second box')
  await page.locator('.history article').filter({hasText:'First box'}).getByRole('button').first().click()
  await button('Remove text box').click()
  await expect(boxes).toHaveCount(0)
  await expect(page.getByRole('button',{name:/Apply to AI/})).toBeDisabled()
  assert.deepEqual(errors, [])
})
