import test from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { expect } from 'playwright/test'
import { isolated, root, session } from './helpers.mjs'

test('editor loads the Lemmie wordmark and favicon and keeps its toolbar within the viewport', async t => {
  const {page, errors} = await session(t, join(root, 'examples/website'), await isolated(t))
  const toolbar = page.locator('header.toolbar')
  const logo = toolbar.getByRole('img', {name:'Lemmie Just Get That', exact:true})
  const logoRatio = () => logo.evaluate(el => el.naturalWidth / el.naturalHeight)
  await expect(page).toHaveTitle(/Lemmie Just Get That/)
  await expect.poll(logoRatio).toBeGreaterThan(2)
  const faviconType = await page.locator('link[rel~="icon"]').evaluate(async link => {
    const icon = new Image()
    icon.src = link.href
    await icon.decode()
    return (await fetch(link.href)).headers.get('content-type')
  })
  assert.match(faviconType, /^image\/svg\+xml/)

  const undoAll = toolbar.getByRole('button', {name:'Undo all changes', exact:true})
  for (const width of [320, 390, 433, 768, 1024, 1153, 1440]) {
    await page.setViewportSize({width, height:900})
    await expect(logo).toBeVisible()
    await expect(undoAll).toBeInViewport()
    if (width === 320) await expect.poll(logoRatio).toBe(1)
    assert.ok(await toolbar.evaluate(el => el.scrollWidth <= innerWidth), `toolbar overflows at ${width}px`)
  }
  assert.deepEqual(errors, [])
})

test('browser width drives the viewport, toolbar and device edits without reloading the page', async t => {
  const {page, app, button, cli, errors} = await session(t, join(root, 'examples/website'), await isolated(t))
  const field = page.getByRole('spinbutton', {name:'Viewport width'})
  const sizes = page.getByRole('combobox', {name:'Screen sizes'})
  const html = app.locator('html')
  const copy = app.locator('.hero .copy p')
  async function check(width, device) {
    await expect(field).toHaveValue(String(width))
    await expect(button(device)).toHaveAttribute('aria-pressed', 'true')
    await expect.poll(() => html.evaluate(() => innerWidth)).toBe(width)
    await expect(page.locator('.dimension')).toHaveText(new RegExp('^' + width + ' × '))
  }

  await page.setViewportSize({width:1187, height:900})
  await page.reload()
  await check(1187, 'Desktop')
  await button('Preview').click()
  await app.getByRole('button', {name:'Dark mode'}).click()
  await button('Tablet').click()
  await check(768, 'Tablet')
  await field.fill('856')
  await field.press('Enter')
  await page.setViewportSize({width:1187, height:820})
  await button('Edit').click()
  await copy.click()
  await expect(sizes).toHaveValue('adaptive')
  await check(856, 'Tablet')

  await page.setViewportSize({width:767, height:820})
  await check(767, 'Mobile')
  await expect(sizes).toHaveValue('adaptive')
  await sizes.selectOption('mobile')
  const size = page.getByRole('spinbutton', {name:'Font size', exact:true})
  await size.fill('27')
  await size.blur()
  await expect(copy).toHaveCSS('font-size', '27px')
  for (const [width, device] of [[768,'Tablet'], [1023,'Tablet'], [1024,'Desktop'],
    [1331,'Desktop'], [1023,'Tablet'], [768,'Tablet'], [767,'Mobile'], [390,'Mobile']]) {
    await page.setViewportSize({width, height:820})
    await check(width, device)
    await expect(sizes).toHaveValue(device.toLowerCase())
    await expect.poll(() => copy.evaluate(el => el.style.fontSize)).toBe(device === 'Mobile' ? '27px' : '')
  }
  await expect(html).toHaveClass('dark')
  await page.getByRole('button', {name:/Apply to AI/}).click()
  const {edits} = await cli('wait', '--timeout', '4')
  assert.deepEqual(edits.map(e => [e.viewport.width, e.device]), [[767, 'mobile']])
  assert.deepEqual(errors, [])
})

test('website demo supports image edits and mobile Preview navigation', async t => {
  const {page, app, button, errors} = await session(t, join(root, 'examples/website'), await isolated(t))
  const image = app.locator('.hero img')
  const layout = () => app.locator('html').evaluate(el => [innerWidth, el.scrollWidth])
  await image.evaluate(el => el.decode())
  await expect(app.locator('.hero h1')).toBeVisible()
  await expect(app.locator('.hero h1')).toContainText(/website/i)
  await expect.poll(layout).toEqual([1440, 1440])

  await image.click()
  await page.getByRole('combobox', {name:'Image fit'}).waitFor()
  const width = () => image.evaluate(el => el.offsetWidth)
  const original = await width()
  const input = page.getByRole('spinbutton', {name:'Width', exact:true})
  await input.fill(String(original - 40))
  await input.press('Enter')
  await expect.poll(width).toBe(original - 40)
  await button('Undo').click()
  await expect.poll(width).toBe(original)

  await button('Mobile').click()
  await button('Preview').click()
  await expect.poll(layout).toEqual([390, 390])
  const theme = app.getByRole('button', {name:'Dark mode'})
  await theme.click()
  await expect(theme).toHaveAttribute('aria-pressed', 'true')
  await expect(app.locator('html')).toHaveClass('dark')
  await theme.click()
  await expect(theme).toHaveAttribute('aria-pressed', 'false')
  await app.locator('.hero a[href="#parts"]').click()
  await expect(app.locator('#parts:target')).toBeInViewport()
  const details = app.locator('details').first()
  const open = () => details.evaluate(el => el.open)
  const initial = await open()
  await details.locator('summary').click()
  await expect.poll(open).toBe(!initial)
  await expect.poll(layout).toEqual([390, 390])
  assert.deepEqual(errors, [])
})
