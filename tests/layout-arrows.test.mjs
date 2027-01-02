import test from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { expect } from 'playwright/test'
import { isolated, root, session } from './helpers.mjs'

async function workshop(t) {
  const editor = await session(t, join(root, 'tests/fixtures/static'), await isolated(t))
  const {app, errors} = editor
  t.after(() => assert.deepEqual(errors, []))
  const article = app.locator('article')
  return {...editor, article, first: app.locator('#first'), items: article.locator('p')}
}

test('row arrows skip hidden and out-of-flow siblings and stop at the edges without creating edits', async t => {
  const {first, items, page, button, cli} = await workshop(t)
  await first.evaluate(el => el.insertAdjacentHTML('afterend',
    '<span hidden>Hidden</span><span style="position:absolute;right:0">Floating</span>'))
  await first.click()
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('ArrowRight')
  await expect(items).toHaveText(['Ink', 'Paper'])
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Control+z')
  await expect(items).toHaveText(['Paper', 'Ink'])
  await expect(button('Undo')).toBeDisabled()
  await button('Redo').click()
  await expect(items).toHaveText(['Ink', 'Paper'])
  await page.getByRole('button', {name:/Apply to AI/}).click()
  const {edits} = await cli('wait', '--timeout', '4')
  assert.deepEqual(edits.map(e => [e.target.selector, e.change]), [
    ['#first', {kind:'move', anchor:'#last', position:'after'}],
  ])
})

test('the selected item moves in the physical direction of each flex or grid flow', async t => {
  const {article, first, page, items} = await workshop(t)
  await first.click()
  for (const [style, forward, back] of [
    ['flex-direction:column', 'ArrowDown', 'ArrowUp'],
    ['flex-direction:column-reverse', 'ArrowUp', 'ArrowDown'],
    ['flex-direction:row-reverse', 'ArrowLeft', 'ArrowRight'],
    ['direction:rtl', 'ArrowLeft', 'ArrowRight'],
    ['direction:rtl;flex-direction:row-reverse', 'ArrowRight', 'ArrowLeft'],
    ['display:grid;grid-template-columns:1fr 1fr', 'ArrowRight', 'ArrowLeft'],
    ['display:grid;grid-template-columns:1fr', 'ArrowDown', 'ArrowUp'],
    ['display:grid;grid-auto-flow:column;grid-template-rows:1fr 1fr', 'ArrowDown', 'ArrowUp'],
  ]) {
    await article.evaluate((el, style) => { el.style.cssText = style }, style)
    await page.keyboard.press(forward)
    await expect(items, style).toHaveText(['Ink', 'Paper'])
    await page.keyboard.press(back)
    await expect(items, style).toHaveText(['Paper', 'Ink'])
  }
})

test('perpendicular arrows and Shift still nudge inside Auto layout', async t => {
  const {first, page, items, button} = await workshop(t)
  await first.click()
  const position = () => first.evaluate(el => {
    const {x, y} = el.getBoundingClientRect()
    return [x, y]
  })
  const [x, y] = await position()
  await page.keyboard.press('ArrowDown')
  await expect.poll(position).toEqual([x, y + 1])
  await page.keyboard.press('Shift+ArrowRight')
  await expect.poll(position).toEqual([x + 10, y + 1])
  await button('Free move').click()
  await page.keyboard.press('ArrowRight')
  await expect.poll(position).toEqual([x + 11, y + 1])
  await expect(items).toHaveText(['Paper', 'Ink'])
})

test('a new Auto layout keeps the selected child and its nudge through reorder, reload and undo', async t => {
  const {first, app, items, page, button} = await workshop(t)
  await first.click()
  await app.locator('#last').click({modifiers:['Shift']})
  await page.keyboard.press('Shift+a')
  const frame = app.locator('article > [data-visual-frame]')
  await expect(frame).toHaveCSS('flex-direction', 'row')
  await button('Column').click()
  await expect(frame).toHaveCSS('flex-direction', 'column')
  await first.click()
  await page.keyboard.press('ArrowRight')
  await expect(first).toHaveCSS('translate', '1px')
  await page.keyboard.press('ArrowDown')
  await expect(items).toHaveText(['Ink', 'Paper'])
  await expect(page.getByLabel('Copy', {exact:true})).toHaveValue('Paper')
  await expect(first).toHaveCSS('translate', '1px')
  await page.getByText('Saved locally').waitFor()
  await page.reload()
  await expect(items).toHaveText(['Ink', 'Paper'])
  await button('Undo').click()
  await expect(items).toHaveText(['Paper', 'Ink'])
  await expect(first).toHaveCSS('translate', '1px')
})

test('moving across CSS order values follows the painted list and undoes in one step', async t => {
  const {first, page, app, button} = await workshop(t)
  await first.evaluate(el => { el.style.order = '2' })
  const order = () => app.locator('article p').evaluateAll(nodes =>
    nodes.sort((a,b) => a.offsetLeft - b.offsetLeft).map(node => node.textContent))
  await first.click()
  await expect.poll(order).toEqual(['Ink', 'Paper'])
  await page.keyboard.press('ArrowLeft')
  await expect.poll(order).toEqual(['Paper', 'Ink'])
  await button('Undo').click()
  await expect.poll(order).toEqual(['Ink', 'Paper'])
  await expect(first).toHaveCSS('order', '2')
  await expect(button('Undo')).toBeDisabled()
})

test('selected siblings keep their order and move one slot in a single undo step', async t => {
  const {first, article, page, app, items, button} = await workshop(t)
  await article.evaluate(el => el.insertAdjacentHTML('beforeend', '<p>Brush</p><p>Paint</p>'))
  await app.locator('#last').click()
  await first.click({modifiers:['Shift']})
  await expect(app.locator('visual-edit-overlay #box[data-multi]')).toBeVisible()
  await page.keyboard.press('ArrowRight')
  await expect(items).toHaveText(['Brush', 'Paper', 'Ink', 'Paint'])
  await button('Undo').click()
  await expect(items).toHaveText(['Paper', 'Ink', 'Brush', 'Paint'])
  await expect(button('Undo')).toBeDisabled()
})

test('rapid arrow presses advance one slot each and undo independently', async t => {
  const {first, article, items, button} = await workshop(t)
  await article.evaluate(el => el.insertAdjacentHTML('beforeend', '<p>Brush</p><p>Paint</p>'))
  await first.click()
  await first.evaluate(el => {
    for (let i = 0; i < 3; i++) {
      el.dispatchEvent(new KeyboardEvent('keydown', {key:'ArrowRight', repeat:i > 0, bubbles:true, cancelable:true}))
    }
  })
  await expect(items).toHaveText(['Ink', 'Brush', 'Paint', 'Paper'])
  await button('Undo').click()
  await expect(items).toHaveText(['Ink', 'Brush', 'Paper', 'Paint'])
})

test('Up and Down on an FAQ question reorder the entire Auto layout item with its answer', async t => {
  const {page, app, button, cli, errors} = await session(t, join(root, 'examples/website'), await isolated(t))
  await button('Layers').click()
  const details = page.getByRole('treeitem', {name:'Details', exact:true})
  await expect(details).toHaveCount(3)
  await details.first().click()
  await details.nth(1).click({modifiers:['Shift']})
  await details.last().click({modifiers:['Shift']})
  await expect(page.getByText('3 selected', {exact:true})).toBeVisible()
  await button('Close layers').click()
  await page.keyboard.press('Shift+a')

  const rows = app.locator('#faq > [data-visual-frame] > details')
  await expect(rows).toHaveCount(3)
  const [a, b, c] = await rows.allTextContents()
  const question = rows.first().locator('summary')
  const label = await question.textContent()
  await question.click()
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('ArrowDown')
  await expect(rows).toHaveText([b, a, c])
  await expect(page.getByLabel('Copy', {exact:true})).toHaveValue(label)
  await page.keyboard.press('ArrowDown')
  await expect(rows).toHaveText([b, c, a])
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Control+z')
  await expect(rows).toHaveText([b, a, c])
  await page.keyboard.press('ArrowUp')
  await expect(rows).toHaveText([a, b, c])
  await button('Undo').click()
  await expect(rows).toHaveText([b, a, c])
  await page.getByText('Saved locally').waitFor()
  await page.reload()
  await expect(rows).toHaveText([b, a, c])
  await page.getByRole('button', {name:/Apply to AI/}).click()
  const {edits} = await cli('wait', '--timeout', '4')
  assert.deepEqual(edits.map(e => e.change.kind), ['wrap', 'move'])
  const [first, second] = edits[0].change.members
  assert.equal(edits[1].target.selector, first.selector)
  assert.deepEqual(edits[1].change, {kind:'move', anchor:second.selector, position:'after'})
  assert.deepEqual(errors, [])
})

test('nested labels move their cards together while Free move nudges only the label', async t => {
  const {article, page, items, button} = await workshop(t)
  await article.evaluate(el => {
    el.insertAdjacentHTML('beforeend', '<p>Paint</p>')
    for (const card of el.children) {
      const label = document.createElement('span')
      label.style.display = 'inline-block'
      label.textContent = card.textContent
      card.replaceChildren(label)
    }
  })
  const labels = article.locator('span')
  await labels.nth(1).click()
  await labels.first().click({modifiers:['Shift']})
  await page.keyboard.press('ArrowRight')
  await expect(items).toHaveText(['Paint', 'Paper', 'Ink'])
  await button('Undo').click()
  await expect(items).toHaveText(['Paper', 'Ink', 'Paint'])
  await labels.first().click()
  await button('Free move').click()
  await page.keyboard.press('ArrowRight')
  await expect(labels.first()).toHaveCSS('translate', '1px')
  await expect(items.first()).toHaveCSS('translate', 'none')
  await expect(items).toHaveText(['Paper', 'Ink', 'Paint'])
})
