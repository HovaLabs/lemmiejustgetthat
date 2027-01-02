import test from 'node:test'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {expect} from 'playwright/test'
import {isolated, root, session} from './helpers.mjs'

const site = join(root,'examples/website')
async function setup(t) {
  const env = await session(t,site,await isolated(t))
  const {app, page, errors, button} = env
  t.after(() => assert.deepEqual(errors,[]))
  const text = app.locator('.hero .copy p')
  await text.click()
  await expect(button('Text color palette')).toBeVisible()
  const open = async label => {
    await button(label + ' palette').click()
    const menu = page.getByRole('dialog',{name:label + ' palette'})
    await expect(menu).toBeVisible()
    await expect(menu.getByRole('button',{name:'Accent',exact:true})).toBeAttached()
    return menu
  }
  return {...env,open,text}
}

test('theme colors stay linked to the page and switch with the site theme',async t=>{
  const {page,app,button,text,open,cli} = await setup(t)
  const menu = await open('Text color')
  for (const token of ['Accent','Paper','Ink','Orange','Tint']) {
    await expect(menu.getByRole('button',{name:token,exact:true})).toBeAttached()
  }
  await button('Accent').click()
  await expect(menu).toBeHidden()
  await expect(text).toHaveCSS('color','rgb(36, 74, 240)')
  await button('Preview').click()
  await app.getByRole('button',{name:'Dark mode'}).click()
  await expect(text).toHaveCSS('color','rgb(151, 176, 255)')
  await button('Edit').click()
  await text.click()
  await open('Background')
  await expect(button('Accent')).toContainText('#97b0ff',{ignoreCase:true})
  await button('Orange').click()
  await expect(text).toHaveCSS('background-color','rgb(255, 147, 78)')
  await button('Undo').click()
  await expect(text).toHaveCSS('background-color','rgba(0, 0, 0, 0)')
  await page.getByRole('button',{name:/Apply to AI/}).click()
  const {edits} = await cli('wait','--timeout','4')
  assert.match(edits[0].change.styles.color,/^var\(--accent,/)
})

test('scoped palette, search, custom alpha and transparent work in the inspector',async t=>{
  const {page,button,text,open} = await setup(t)
  await text.evaluate(node=>{
    node.style.setProperty('--local-green','#187b54')
    node.style.setProperty('--card-gap','14px')
    node.style.setProperty('--private-url','url(https://invalid.test/background.png)')
    node.style.setProperty('--local-muted','var(--local-green)')
  })
  const menu = await open('Border color')
  await expect(button('Card gap')).toHaveCount(0)
  await expect(button('Private url')).toHaveCount(0)
  await expect(button('Local muted')).toBeAttached()
  await menu.getByRole('searchbox').fill('local-green')
  await expect(button('Local green')).toBeVisible()
  await expect(button('Accent')).toHaveCount(0)
  await button('Local green').click()
  await expect(text).toHaveCSS('border-top-color','rgb(24, 123, 84)')
  const custom = await open('Background')
  await expect(custom.getByLabel('Background picker')).toHaveAttribute('type','color')
  const field = custom.getByLabel('Custom color',{exact:true})
  await field.fill('no-such-color')
  await expect(button('Apply color')).toBeDisabled()
  await field.fill('#11aa77')
  await custom.getByLabel('Color opacity (%)').fill('40')
  await button('Apply color').click()
  await expect(text).toHaveCSS('background-color','rgba(17, 170, 119, 0.4)')
  await page.getByText('Saved locally').waitFor()
  await page.reload()
  await expect(text).toHaveCSS('background-color','rgba(17, 170, 119, 0.4)')
  await text.click()
  await open('Background')
  await button('Transparent').click()
  await expect(text).toHaveCSS('background-color','rgba(0, 0, 0, 0)')
})

test('a line supports the same theme chooser and Escape dismisses without changes',async t=>{
  const {page,button,app,open} = await setup(t)
  await button('Draw line').click()
  await page.keyboard.press('Enter')
  const stroke = app.locator('span[id^="visual-edit-"]')
  await expect(stroke).toBeVisible()
  const before = await stroke.evaluate(node=>getComputedStyle(node).backgroundColor)
  const menu=await open('Line color')
  await menu.getByLabel('Custom color',{exact:true}).press('Escape')
  await expect(menu).toBeHidden()
  await expect(stroke).toHaveCSS('background-color',before)
  await open('Line color')
  await button('Orange').click()
  await expect(stroke).toHaveCSS('background-color','rgb(255, 104, 29)')
})
