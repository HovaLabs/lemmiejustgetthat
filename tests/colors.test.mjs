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
    await expect(menu.getByRole('searchbox')).toHaveValue('')
    return menu
  }
  return {...env,open,text}
}

test('a small palette filters by token name and keeps the selection linked across theme changes',async t=>{
  const {page,app,button,text,open,cli} = await setup(t)
  const color = page.getByLabel('Text color',{exact:true})
  await expect(color).toHaveValue('Ink')
  const menu = await open('Text color')
  for (const token of ['Accent','Paper','Ink','Orange','Tint']) {
    await expect(menu.getByRole('button',{name:token,exact:true})).toBeAttached()
  }
  const search = menu.getByRole('searchbox')
  await search.fill('unknown-token')
  await expect(menu.getByText('No matching colors.')).toBeVisible()
  await expect(menu.getByLabel('Custom color',{exact:true})).toBeVisible()
  await search.clear()
  await expect(button('Orange')).toBeVisible()
  await search.fill('--accent')
  await expect(button('Orange')).toHaveCount(0)
  await button('Accent').click()
  await expect(menu).toBeHidden()
  await expect(text).toHaveCSS('color','rgb(36, 74, 240)')
  await expect(color).toHaveValue('Accent')
  await button('Preview').click()
  await app.getByRole('button',{name:'Dark mode'}).click()
  await expect(text).toHaveCSS('color','rgb(151, 176, 255)')
  await button('Edit').click()
  await text.click()
  await expect(color).toHaveValue('Accent')
  await open('Background')
  await expect(button('Accent')).toContainText('#97b0ff',{ignoreCase:true})
  await button('Orange').click()
  await expect(text).toHaveCSS('background-color','rgb(255, 147, 78)')
  await expect(page.getByLabel('Background',{exact:true})).toHaveValue('Orange')
  await button('Undo').click()
  await expect(text).toHaveCSS('background-color','rgba(0, 0, 0, 0)')
  await expect(page.getByLabel('Background',{exact:true})).toHaveValue('transparent')
  await page.getByRole('button',{name:/Apply to AI/}).click()
  const {edits} = await cli('wait','--timeout','4')
  assert.match(edits[0].change.styles.color,/^var\(--accent,/)
})

test('a custom color can match a token without keeping its name',async t=>{
  const {page,button,text,open} = await setup(t)
  const color = page.getByLabel('Text color',{exact:true})
  await open('Text color')
  await button('Accent').click()
  await expect(color).toHaveValue('Accent')
  await color.fill('#244af0')
  await color.press('Enter')
  await expect(color).toHaveValue('#244af0')
  await open('Text color')
  await expect(button('Accent')).toHaveAttribute('aria-pressed','false')
  await button('Close color palette').click()
  await button('Undo').click()
  await expect(color).toHaveValue('Accent')
  await page.getByText('Saved locally').waitFor()
  await page.reload()
  await expect(text).toHaveCSS('color','rgb(36, 74, 240)')
  await text.click()
  await expect(color).toHaveValue('Accent')
})

test('stylesheet tokens follow inheritance, shorthand declarations and the active breakpoint',async t=>{
  const {page,button,text} = await setup(t)
  await text.evaluate(() => {
    const sheet = new CSSStyleSheet()
    sheet.replaceSync(`
      .copy p {
        --ink: red;
        --hero-action: var(--orange);
        background: var(--hero-action);
        border: 2px solid var(--accent);
      }
      p { border-color: var(--orange) }
      @media (max-width: 550px) { .copy p { background: var(--paper) } }
    `)
    document.adoptedStyleSheets = [sheet]
  })
  await page.keyboard.press('Escape')
  await text.click()
  const field = label => page.getByLabel(label,{exact:true})
  await expect(field('Background')).toHaveValue('Hero action')
  await expect(field('Text color')).toHaveValue('Ink')
  await expect(field('Border color')).toHaveValue('Accent')
  await button('Mobile').click()
  await expect(field('Background')).toHaveValue('Paper')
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
  await menu.getByRole('searchbox').fill('Local Green')
  await expect(button('Local green')).toBeVisible()
  await expect(button('Accent')).toHaveCount(0)
  await menu.getByRole('searchbox').clear()
  await button('Local muted').click()
  await expect(text).toHaveCSS('border-top-color','rgb(24, 123, 84)')
  await expect(page.getByLabel('Border color',{exact:true})).toHaveValue('Local muted')
  await open('Border color')
  await expect(button('Local muted')).toHaveAttribute('aria-pressed','true')
  await expect(button('Local green')).toHaveAttribute('aria-pressed','false')
  await button('Close color palette').click()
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
  const reopened = await open('Line color')
  await reopened.getByRole('searchbox').fill('#FF681D')
  await expect(button('Accent')).toHaveCount(0)
  await button('Orange').click()
  await expect(stroke).toHaveCSS('background-color','rgb(255, 104, 29)')
  await expect(page.getByLabel('Line color',{exact:true})).toHaveValue('Orange')
})
