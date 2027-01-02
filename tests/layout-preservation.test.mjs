import test from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { expect } from 'playwright/test'
import { isolated, root, session } from './helpers.mjs'

test('Auto layout keeps the FAQ dividers and plus signs aligned across viewport changes', async t => {
  const {page, app, button, errors} = await session(t, join(root, 'examples/website'), await isolated(t))
  const rows = app.locator('#faq details')
  const frame = app.locator('#faq > [data-visual-frame]')
  const measure = () => rows.evaluateAll(items => {
    const top = items[0].getBoundingClientRect().top
    return items.map(row => {
      const rect = row.getBoundingClientRect()
      // The divider spans the details box. Its summary places the + at the far right.
      const summary = row.querySelector('summary').getBoundingClientRect()
      return {x:rect.x, y:rect.y - top, width:rect.width, height:rect.height, plusEdge:summary.right}
    })
  })
  await app.locator('html').evaluate(() => document.fonts.ready)
  await button('Mobile').click()
  await expect.poll(() => app.locator('html').evaluate(() => innerWidth)).toBe(390)
  const mobile = await measure()
  await button('Desktop').click()
  await expect.poll(() => app.locator('html').evaluate(() => innerWidth)).toBe(1440)
  const desktop = await measure()

  await button('Layers').click()
  const details = page.getByRole('treeitem', {name:'Details', exact:true})
  await expect(details).toHaveCount(3)
  await details.first().click()
  await details.nth(1).click({modifiers:['Shift']})
  await details.last().click({modifiers:['Shift']})
  await expect(page.getByText('3 selected', {exact:true})).toBeVisible()
  await button('Close layers').click()
  await page.keyboard.press('Shift+a')
  await expect(frame.locator(':scope > details')).toHaveCount(3)
  await expect(frame).toHaveCSS('flex-direction', 'column')
  await expect(frame).toHaveCSS('gap', '0px')
  assert.deepEqual(await measure(), desktop)
  await button('Undo').click()
  await expect(frame).toHaveCount(0)
  assert.deepEqual(await measure(), desktop)
  await button('Redo').click()
  await expect(frame).toBeVisible()
  const viewport = page.getByLabel('Viewport width', {exact:true})
  await viewport.fill('320')
  await viewport.press('Enter')
  await expect.poll(() => app.locator('html').evaluate(() => innerWidth)).toBe(320)
  await expect.poll(() => frame.evaluate(el => el.offsetWidth)).toBe(282)
  await button('Mobile').click()
  await expect.poll(measure).toEqual(mobile)

  await button('Preview').click()
  await rows.nth(1).locator('summary').click()
  await expect(rows.nth(1).locator('p')).toBeVisible()
  const expanded = await measure()
  assert.ok(expanded[1].height > mobile[1].height)
  assert.equal(expanded[2].y, expanded[1].y + expanded[1].height)
  assert.equal(expanded[1].width, mobile[1].width)
  assert.deepEqual(errors, [])
})

test('converting a padded container preserves both fill and fixed widths', async t => {
  const {page, app, button, errors} = await session(t, join(root, 'tests/fixtures/static'), await isolated(t))
  const container = app.locator('article')
  await container.evaluate(el => {
    el.style.cssText = 'display:block; width:75%; padding:16px 32px; border:2px solid'
    el.lastElementChild.style.width = '120px'
  })
  const dimensions = () => container.locator('p').evaluateAll(items => items.map(item => {
    const {width, height} = item.getBoundingClientRect()
    return [width, height]
  }))
  const before = await dimensions()
  await container.click({position:{x:12,y:12}})
  await button('Auto layout').click()
  await expect(container).toHaveCSS('display', 'flex')
  assert.deepEqual(await dimensions(), before)
  await container.evaluate(el => { el.style.width = '600px' })
  assert.deepEqual(await dimensions(), [[600, before[0][1]], before[1]])
  await button('Undo').click()
  await expect(container).toHaveCSS('display', 'block')
  assert.equal(await app.locator('#first').getAttribute('style'), null)
  assert.deepEqual(await dimensions(), [[600, before[0][1]], before[1]])
  assert.deepEqual(errors, [])
})

test('wrapping a grid row preserves the card widths, heights and fractional gaps', async t => {
  const {page, app, button, errors} = await session(t, join(root, 'tests/fixtures/static'), await isolated(t))
  const container = app.locator('article')
  await container.evaluate(el => {
    el.style.cssText = 'display:grid; grid-template-columns:1fr 2fr; gap:17.75px'
    el.lastElementChild.style.height = '115px'
  })
  const boxes = () => container.locator('p').evaluateAll(items => items.map(item => {
    const {x, y, width, height} = item.getBoundingClientRect()
    return [x, y - items[0].getBoundingClientRect().top, width, height]
  }))
  const before = await boxes()
  await app.locator('#first').click()
  await app.locator('#last').click({modifiers:['Shift']})
  await page.keyboard.press('Shift+a')
  await expect(container.locator('[data-visual-frame]')).toHaveCSS('gap', '17.75px')
  assert.deepEqual(await boxes(), before)
  await button('Undo').click()
  await expect(container.locator('[data-visual-frame]')).toHaveCount(0)
  assert.deepEqual(await boxes(), before)
  assert.deepEqual(errors, [])
})
