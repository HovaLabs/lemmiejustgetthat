import test from 'node:test'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {expect} from 'playwright/test'
import {isolated, root, session} from './helpers.mjs'

const site = join(root, 'tests/fixtures/static')

async function selectContainer(t) {
  const editor = await session(t, site, await isolated(t))
  const {app, button} = editor
  const article = app.locator('article')
  await article.click({position:{x:260,y:30}})
  await expect(button('Row')).toHaveAttribute('aria-pressed','true')
  return {...editor, article}
}

test('Auto layout changes flow, gaps, alignment and responsive constraints on a real container', async t => {
  const {article, button, page, app, errors} = await selectContainer(t)
  const field = name => page.getByLabel(name, {exact:true})
  const set = async (name, value) => {
    await field(name).fill(value)
    await field(name).press('Enter')
  }
  await button('Column').click()
  await expect(article).toHaveCSS('flex-direction','column')
  await button('Middle center').click()
  await expect(article).toHaveCSS('align-items','center')
  await expect(article).toHaveCSS('justify-content','center')
  await button('Wrap').click()
  await expect(article).toHaveCSS('flex-wrap','wrap')
  await set('Gap','18')
  await expect(article).toHaveCSS('gap','18px')
  await button('Grid').click()
  await expect(article).toHaveCSS('display','grid')
  await set('Columns','3')
  await expect.poll(() => article.evaluate(el => getComputedStyle(el).gridTemplateColumns.split(' ').length)).toBe(3)
  await set('Row gap','12')
  await expect(article).toHaveCSS('row-gap','12px')
  await expect(article).toHaveCSS('column-gap','18px')
  await expect(field('Gap')).toHaveAttribute('placeholder','Mixed')
  await page.getByText('Sizing & constraints',{exact:true}).click()
  await field('Width mode').selectOption('hug')
  await expect.poll(() => article.evaluate(el => el.style.width)).toBe('fit-content')
  await field('Width mode').selectOption('fill')
  await expect.poll(() => article.evaluate(el => el.style.width)).toBe('100%')
  await set('Max width','600')
  await expect(article).toHaveCSS('width','600px')
  await button('Mobile').click()
  await expect.poll(() => app.locator('html').evaluate(el => el.scrollWidth)).toBe(390)
  await expect.poll(() => article.evaluate(el => el.offsetWidth)).toBeLessThanOrEqual(390)
  await button('Undo all changes').click()
  await expect(article).toHaveCSS('display','flex')
  await expect(article).toHaveCSS('gap','24px')
  await expect(article).toHaveCSS('flex-direction','row')
  assert.deepEqual(errors, [])
})

test('dragging canvas gap and padding handles previews, cancels and saves real CSS', async t => {
  const {page, app, button, article, cli, errors} = await selectContainer(t)
  async function drag(key, dx, dy, cancel = false) {
    const grip = app.locator('visual-edit-overlay [data-handle="spacing-' + key + '"]').first()
    await grip.hover()
    const scale = await app.owner().evaluate(el => el.getBoundingClientRect().width / el.offsetWidth)
    const rect = await grip.boundingBox()
    await page.mouse.down()
    await page.mouse.move(rect.x + rect.width/2 + dx*scale, rect.y + rect.height/2 + dy*scale, {steps:5})
    await expect(app.locator('visual-edit-overlay .space-value')).toBeVisible()
    if (cancel) await page.keyboard.press('Escape')
    await page.mouse.up()
  }
  const value = key => article.evaluate((el,key) => parseFloat(getComputedStyle(el).getPropertyValue(key)), key)
  await drag('column-gap',16,0)
  await expect.poll(async () => Math.abs(await value('column-gap') - 40)).toBeLessThan(2)
  await expect(article).toHaveCSS('row-gap','24px')
  await expect(page.getByLabel('Gap',{exact:true})).toHaveValue(String(await value('column-gap')))
  await button('Undo').click()
  await expect(article).toHaveCSS('column-gap','24px')
  await button('Redo').click()
  await expect.poll(() => value('column-gap')).toBeGreaterThan(35)
  await page.keyboard.down('Shift')
  await drag('padding-top',0,20)
  await page.keyboard.up('Shift')
  await expect.poll(async () => Math.abs(await value('padding-top') - 20)).toBeLessThan(2)
  const padding = await value('padding-top')
  await expect(article).toHaveCSS('padding',padding + 'px')
  await drag('padding-left',15,0,true)
  await expect(article).toHaveCSS('padding',padding + 'px')
  await page.getByRole('button',{name:/Apply to AI/}).click()
  const {edits} = await cli('wait','--timeout','4')
  assert.equal(edits.length,2)
  assert.equal(edits[1].change.styles['padding-right'],padding + 'px')
  assert.equal(edits[0].target.tag,'article')
  assert.deepEqual(errors, [])
})
