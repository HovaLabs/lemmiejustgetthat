import test from 'node:test'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {expect} from 'playwright/test'
import {isolated, root, session} from './helpers.mjs'

async function workshop(t) {
  const editor = await session(t, join(root, 'tests/fixtures/static'), await isolated(t))
  const {page, app, button, errors} = editor
  t.after(() => assert.deepEqual(errors, []))
  const tree = page.getByRole('tree', {name:'Page layers'})
  const row = name => tree.getByRole('treeitem', {name, exact:true})
  await button('Layers').click()
  await expect(row('Paper')).toBeVisible()
  const group = app.locator('[data-visual-group]')
  async function groupItems() {
    await row('Paper').click()
    await row('Ink').click({modifiers:['Shift']})
    await button('Group').click()
    await expect(group.locator('p')).toHaveText(['Paper', 'Ink'])
  }
  async function ungroup() {
    await row('Group').click()
    await button('Ungroup').click()
    await expect(group).toHaveCount(0)
  }
  return {...editor, row, group, groupItems, ungroup}
}

test('Ungroup releases a layer added to the group and Undo all returns it to its original parent', async t => {
  const {app, row, button, group, groupItems, ungroup} = await workshop(t)
  await groupItems()
  await row('Ink cartridge').dragTo(row('Group'))
  await expect(group.locator('img')).toBeVisible()
  await ungroup()
  await expect(app.locator('article > img')).toBeVisible()
  await expect(app.locator('article > p')).toHaveText(['Paper', 'Ink'])
  await button('Undo').click()
  await expect(group.locator('img')).toBeVisible()
  await button('Redo').click()
  await expect(app.locator('article > img')).toBeVisible()
  await button('Undo all changes').click()
  await expect(app.locator('body > img')).toBeVisible()
  await expect(app.locator('article > p')).toHaveText(['Paper', 'Ink'])
})

test('Ungroup respects a layer moved outside, then Undo all restores the original sibling order', async t => {
  const {app, row, button, groupItems, ungroup} = await workshop(t)
  await groupItems()
  await row('Paper').dragTo(row('Ink cartridge'), {targetPosition:{x:48, y:5}})
  await expect(app.locator('body > #first')).toBeVisible()
  await ungroup()
  await expect(app.locator('body > #first')).toBeVisible()
  await expect(app.locator('article > p')).toHaveText(['Ink'])
  await button('Undo all changes').click()
  await expect(app.locator('article > p')).toHaveText(['Paper', 'Ink'])
  await expect(app.locator('body > #first')).toHaveCount(0)
})

for (const action of ['hidden', 'deleted']) {
  test(`Duplicating a container does not reveal a ${action} child`, async t => {
    const {app, page, row, button} = await workshop(t)
    if (action === 'hidden') {
      await row('Paper').hover()
      await button('Hide Paper').click()
    } else {
      await row('Paper').click()
      await expect(row('Paper')).toHaveAttribute('aria-selected', 'true')
      await page.keyboard.press('Delete')
    }
    await expect(app.locator('#first')).toBeHidden()
    await row('Article').click()
    await button('Duplicate').click()
    const copy = app.locator('article[id^="visual-edit-"]')
    await expect(copy.getByText('Ink', {exact:true})).toBeVisible()
    await expect(copy.getByText('Paper', {exact:true})).toBeHidden()
    await button('Undo').click()
    await expect(copy).toHaveCount(0)
    await expect(app.locator('#first')).toBeHidden()
    await button('Undo').click()
    await expect(app.locator('#first')).toBeVisible()
  })
}
