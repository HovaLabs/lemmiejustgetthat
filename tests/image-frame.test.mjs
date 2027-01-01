import test from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { expect } from 'playwright/test'
import { isolated, root, session } from './helpers.mjs'

function dimensions(image) {
  return image.evaluate(el => {
    const {width, height, left, right, top, bottom} = el.getBoundingClientRect()
    return {width, height, left, right, top, bottom, fit: getComputedStyle(el).objectFit}
  })
}

async function dragGrip(page, app, handle, dx, dy) {
  const grip = app.locator(`visual-edit-overlay [data-handle="${handle}"]`)
  await grip.hover()
  const rect = await grip.boundingBox()
  await page.mouse.down()
  await page.mouse.move(rect.x + rect.width / 2 + dx, rect.y + rect.height / 2 + dy, {steps:5})
  await page.mouse.up()
}

test('hero edges resize one axis, corners keep the new frame ratio, and Apply saves the result', async t => {
  const {app, page, button, cli, errors} = await session(t, join(root, 'examples/dog-landing-page'), await isolated(t))
  const image = app.locator('.hero img')
  await image.click()
  await page.getByRole('combobox', {name:'Image fit'}).waitFor()
  const frames = [await dimensions(image)]
  async function drag(handle, dx, dy) {
    await dragGrip(page, app, handle, dx, dy)
    const axis = handle === 's' || handle === 'n' ? 'height' : 'width'
    await expect.poll(async () => Math.abs((await dimensions(image))[axis] - frames.at(-1)[axis])).toBeGreaterThan(4)
    const frame = await dimensions(image)
    assert.equal(frame.fit, 'cover')
    frames.push(frame)
    return frame
  }

  // Include off-axis motion so a diagonal drag cannot silently resize both axes.
  for (const [handle, dx, dy, anchor] of [
    ['e', 44, 12, 'left'], ['s', 9, 23, 'top'], ['w', -14, 12, 'right'], ['n', 10, 16, 'bottom']
  ]) {
    const before = frames.at(-1)
    const after = await drag(handle, dx, dy)
    const scale = await app.owner().evaluate(el => el.getBoundingClientRect().width / el.offsetWidth)
    assert.ok(scale < 1, 'the inspector should leave a scaled desktop preview')
    const horizontal = handle === 'e' || handle === 'w'
    const changed = horizontal ? 'width' : 'height'
    const fixed = horizontal ? 'height' : 'width'
    const delta = (horizontal ? dx : dy) * (handle === 'w' || handle === 'n' ? -1 : 1)
    assert.ok(Math.abs(after[changed] - before[changed] - delta / scale) < 2, handle + ' tracks pointer')
    assert.equal(after[fixed], before[fixed], handle)
    assert.ok(Math.abs(after[anchor] - before[anchor]) < 1, anchor + ' stays anchored')
  }
  const stretched = frames.at(-1)
  const smaller = await drag('se', -30, -8)
  assert.ok(smaller.width < stretched.width)
  assert.ok(Math.abs(smaller.height - smaller.width * stretched.height / stretched.width) < 1)

  await button('Undo').click()
  await expect.poll(() => dimensions(image)).toEqual(stretched)
  await button('Redo').click()
  await expect.poll(() => dimensions(image)).toEqual(smaller)
  await page.getByRole('button', {name:/Apply to AI.*5/}).click()
  const {edits} = await cli('wait', '--timeout', '4')
  assert.equal(edits.length, frames.length - 1)
  for (const [index, {target, change}] of edits.entries()) {
    assert.equal(target.attributes.src, 'pip.webp')
    assert.equal(change.kind, 'style')
    for (const axis of ['width', 'height']) {
      assert.ok(Math.abs(parseFloat(change.styles[axis]) - frames[index + 1][axis]) < 0.5, axis)
    }
  }
  assert.deepEqual(errors, [])
})

test('mobile frame grips remain usable at the viewport edge and keep the crop point', async t => {
  const {app, page, button, errors} = await session(t, join(root, 'examples/dog-landing-page'), await isolated(t))
  const image = app.locator('.hero img')
  await image.click()
  const sizes = page.getByRole('combobox', {name:'Screen sizes'})
  await sizes.waitFor()
  await button('Mobile').click()
  await sizes.selectOption('mobile')
  const crop = page.getByRole('spinbutton', {name:'Crop Y (%)'})
  await crop.fill('32')
  await crop.blur()
  await expect(image).toHaveCSS('object-position', '50% 32%')
  await image.evaluate(el => el.scrollIntoView({block:'end'}))
  const before = await dimensions(image)
  await dragGrip(page, app, 's', 8, -80)
  await expect.poll(() => dimensions(image)).toMatchObject({
    width:before.width, height:before.height - 80, fit:'cover'
  })
  await expect(image).toHaveCSS('object-position', '50% 32%')
  await app.locator('h1').click()
  await expect(app.locator('visual-edit-overlay .handle:visible')).toHaveCount(6)
  await expect(app.locator('visual-edit-overlay :is(.n,.s):visible')).toHaveCount(0)
  assert.deepEqual(errors, [])
})

test('right-click replaces only the targeted image and supports undo', async t => {
  const {app, page, button, errors} = await session(t, join(root, 'tests/fixtures/static'), await isolated(t))
  const heading = app.locator('h1')
  const image = app.locator('img')
  const replace = page.getByRole('menuitem', {name:'Replace image'})
  await heading.click()
  await page.getByRole('textbox', {name:'Copy', exact:true}).waitFor()
  await image.click({button:'right'})
  await expect(replace).toBeVisible()
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), replace.click()])
  await chooser.setFiles(join(root, 'examples/dog-landing-page/pip.webp'))
  await expect(image).toHaveAttribute('src', /^data:image\/webp;base64,/)
  await image.evaluate(el => el.decode())
  await button('Undo').click()
  await expect(image).toHaveAttribute('src', 'ink.svg')

  await heading.click({button:'right'})
  await expect(page.getByRole('menuitem', {name:'Send to front'})).toBeVisible()
  await expect(replace).toHaveCount(0)
  assert.deepEqual(errors, [])
})

test('inspector sizes an auto-height image without distortion and respects Contain', async t => {
  const {app, page, errors} = await session(t, join(root, 'tests/fixtures/static'), await isolated(t))
  const image = app.locator('img')
  await image.click()
  const fit = page.getByRole('combobox', {name:'Image fit'})
  await fit.waitFor()
  await expect.poll(() => dimensions(image)).toMatchObject({width:120, height:100, fit:'fill'})

  async function resize(name, value) {
    const input = page.getByRole('spinbutton', {name, exact:true})
    await input.fill(String(value))
    await input.blur()
  }
  await resize('Width', 200)
  await expect.poll(() => dimensions(image)).toMatchObject({width:200, height:100, fit:'cover'})
  await fit.selectOption('contain')
  await expect(image).toHaveCSS('object-fit', 'contain')
  await resize('Height', 180)
  await expect.poll(() => dimensions(image)).toMatchObject({width:200, height:180, fit:'contain'})
  assert.deepEqual(errors, [])
})
