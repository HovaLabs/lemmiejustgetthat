import test from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { expect } from 'playwright/test'
import { isolated, root, session } from './helpers.mjs'

const demo = join(root, 'examples/website')

function measure(text) {
  return text.evaluate(el => {
    const {left, top, right, width, height} = el.getBoundingClientRect()
    return {left, top, right, width, height, font:parseFloat(getComputedStyle(el).fontSize)}
  })
}

async function drag(page, app, handle, dx, dy) {
  const grip = app.locator(`visual-edit-overlay [data-handle="${handle}"]`)
  await expect(grip).toBeVisible()
  await grip.hover()
  const {x, y, width, height} = await grip.boundingBox()
  await page.mouse.down()
  await page.mouse.move(x + width / 2 + dx, y + height / 2 + dy, {steps:5})
  await page.mouse.up()
}

test('both bottom corners scale inline type and commit one undoable font edit per drag', async t => {
  const {page, app, button, cli, errors} = await session(t, demo, await isolated(t))
  const word = app.locator('.hero h1 em')
  await word.click()
  const size = page.getByRole('spinbutton', {name:'Font size', exact:true})
  await size.waitFor()
  const original = await measure(word)
  await drag(page, app, 'se', -60, -18)
  await expect.poll(async () => (await measure(word)).font).toBeLessThan(original.font - 1)
  const smaller = await measure(word)
  assert.ok(smaller.width < original.width)
  assert.ok(Math.abs(smaller.left - original.left) < 1 && Math.abs(smaller.top - original.top) < 1)
  await expect.poll(async () => Math.abs(Number(await size.inputValue()) - smaller.font)).toBeLessThan(0.1)
  await button('Undo').click()
  await expect.poll(() => measure(word)).toEqual(original)
  await button('Redo').click()
  await expect.poll(() => measure(word)).toEqual(smaller)

  await drag(page, app, 'sw', -30, 10)
  await expect.poll(async () => (await measure(word)).font).toBeGreaterThan(smaller.font + 1)
  const larger = await measure(word)
  assert.ok(Math.abs(larger.right - smaller.right) < 1 && Math.abs(larger.top - smaller.top) < 1)
  await expect(word).toHaveText('website.')
  await page.getByRole('button', {name:/Apply to AI/}).click()
  const {edits} = await cli('wait', '--timeout', '4')
  assert.equal(edits.length, 2)
  for (const [i, {target, change}] of edits.entries()) {
    assert.equal(target.tag, 'em')
    assert.equal(change.kind, 'style')
    assert.ok(Math.abs(parseFloat(change.styles['font-size']) - [smaller, larger][i].font) < 0.1)
  }
  assert.deepEqual(errors, [])
})

test('a previously sized text block scales with its font and keeps the opposite corner fixed', async t => {
  const {page, app, errors} = await session(t, demo, await isolated(t))
  const word = app.locator('.hero h1 em')
  await word.click()
  for (const [name, value] of [['Width', '536'], ['Height', '166']]) {
    const input = page.getByRole('spinbutton', {name, exact:true})
    if (name === 'Height') await expect(input).not.toHaveValue(value)
    await input.fill(value)
    await input.press('Enter')
  }
  await expect.poll(() => measure(word)).toMatchObject({width:536, height:166})
  const before = await measure(word)
  await drag(page, app, 'se', 40, 12)
  await expect.poll(async () => (await measure(word)).font).toBeGreaterThan(before.font)
  const after = await measure(word)
  const ratio = after.font / before.font
  assert.ok(Math.abs(after.width - before.width * ratio) < 1)
  assert.ok(Math.abs(after.height - before.height * ratio) < 1)
  assert.ok(Math.abs(after.left - before.left) < 1 && Math.abs(after.top - before.top) < 1)
  assert.deepEqual(errors, [])
})

test('left and right text grips change width at canvas scale without resizing the type', async t => {
  const {page, app, errors} = await session(t, demo, await isolated(t))
  const word = app.locator('.hero h1 em')
  await word.click()
  await page.getByRole('spinbutton', {name:'Font size', exact:true}).waitFor()
  const scale = await app.owner().evaluate(el => el.getBoundingClientRect().width / el.offsetWidth)
  assert.ok(scale < 1)
  for (const [handle, dx, fixed] of [['e', 32, 'left'], ['w', 24, 'right']]) {
    const before = await measure(word)
    await drag(page, app, handle, dx, 18)
    const width = before.width + (handle === 'e' ? dx : -dx) / scale
    await expect.poll(async () => Math.abs((await measure(word)).width - width)).toBeLessThan(2)
    const after = await measure(word)
    assert.ok(Math.abs(after[fixed] - before[fixed]) < 1)
    assert.equal(after.font, before.font)
  }
  assert.deepEqual(errors, [])
})

test('narrowing a new text box wraps its copy and grows its height automatically', async t => {
  const {page, app, button, errors} = await session(t, demo, await isolated(t))
  const box = app.locator('p[id^="visual-edit-"]')
  await button('Add text').click()
  await page.keyboard.press('Enter')
  await expect(box.locator('[contenteditable]')).toBeFocused()
  await page.keyboard.insertText('One two three four five')
  await page.keyboard.press('Enter')
  await expect(box).toHaveText('One two three four five')
  const before = await measure(box)
  await drag(page, app, 'e', -90, -12)
  await expect.poll(async () => (await measure(box)).height).toBeGreaterThan(before.height)
  const after = await measure(box)
  assert.ok(after.width < before.width)
  assert.equal(after.font, before.font)
  assert.ok(await box.evaluate(el => el.scrollHeight <= el.clientHeight && el.scrollWidth <= el.clientWidth))
  await button('Undo').click()
  await expect.poll(() => measure(box)).toEqual(before)
  assert.deepEqual(errors, [])
})
