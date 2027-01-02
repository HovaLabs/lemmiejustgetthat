import test from 'node:test'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {mkdir,writeFile} from 'node:fs/promises'
import {expect} from 'playwright/test'
import {isolated,session} from './helpers.mjs'

async function setup(t) {
  const home = await isolated(t)
  const root = join(home,'page')
  await mkdir(root)
  await writeFile(join(root,'index.html'),`<!doctype html>
    <style>
      body {font:22px sans-serif; margin:0}
      button {position:absolute; inset:0; width:100%; background:white}
      article {display:flex; gap:32px; position:absolute; left:34%; top:42%; pointer-events:none}
      article > div {width:108px; line-height:50px; text-align:center; pointer-events:auto}
    </style>
    <button onclick="this.textContent='Pressed'"></button>
    <article><div id="caption">Ink</div><div id="peer">Paper</div></article>`)
  const {app,page,button,errors} = await session(t,root,home)
  t.after(()=>assert.deepEqual(errors,[]))
  const caption = app.locator('#caption')
  await caption.click()
  await button('Circle text').click()
  const radius = page.getByLabel('Radius (px)',{exact:true})
  await radius.fill('72')
  await radius.press('Enter')
  const hit = caption.locator('[data-text-circle-hit]')
  await expect(hit).toHaveAttribute('r','72')
  const guide = app.locator('visual-edit-overlay #text-path-guide')
  const hover = app.locator('visual-edit-overlay #hover[data-circle]')
  // Account for the editor's zoomed iframe and the inspector opening/closing.
  async function point(offsetY = 0) {
    const {x,y,width,height} = await hit.boundingBox()
    const scale = await app.owner().evaluate(el=>el.getBoundingClientRect().width/el.offsetWidth)
    return {x:x+width/2,y:y+height/2+offsetY*scale,scale}
  }
  async function drag(offsetY,dx,dy) {
    const p = await point(offsetY)
    await page.mouse.move(p.x,p.y)
    await page.mouse.down()
    await page.mouse.move(p.x+dx*p.scale,p.y+dy*p.scale,{steps:8})
    await page.mouse.up()
  }
  return {app,page,button,caption,hit,guide,hover,point,drag,radius}
}

test('dragging the circle center and empty rim moves the caption without reordering flow siblings',async t=>{
  const {app,page,button,caption,hit,guide,hover,point,drag,radius} = await setup(t)
  await expect(hit).toHaveCSS('cursor','move')
  await app.locator('#peer').click()
  await expect(guide).toBeHidden()
  const center = await point()
  await page.mouse.move(center.x,center.y)
  await expect(hover).toBeVisible()
  // Drop over the far half of the sibling to exercise normal flow reorder logic.
  await drag(0,158,0)
  await expect(guide).toBeVisible()
  await expect(caption).toHaveCSS('translate','158px')
  assert.equal(await caption.evaluate(el=>el.nextElementSibling?.id),'peer')
  await expect(radius).toHaveValue('72')
  const rim = await point(75)
  await page.mouse.move(rim.x,rim.y)
  await expect(guide).toHaveAttribute('data-hover','')
  await drag(75,37,82)
  await expect(caption).toHaveCSS('translate','195px 82px')
  await expect(radius).toHaveValue('72')
  await button('Undo').click()
  await expect(caption).toHaveCSS('translate','158px')
  await button('Undo').click()
  await expect(caption).toHaveCSS('translate','none')
  await button('Redo').click()
  await expect(caption).toHaveCSS('translate','158px')
})

test('an unselected rim is draggable and the empty disk passes through to the page in Preview',async t=>{
  const {page,button,app,caption,hit,guide,hover,point,drag} = await setup(t)
  await app.locator('#peer').click()
  await expect(guide).toBeHidden()
  const rim = await point(72)
  await page.mouse.move(rim.x,rim.y)
  await expect(hover).toBeVisible()
  await drag(72,-91,100)
  await expect(caption).toHaveCSS('translate','-91px 100px')
  await expect(guide).toBeVisible()
  await drag(0,0,58)
  await expect(caption).toHaveCSS('translate','-91px 158px')
  await button('Preview').click()
  await expect(hit).toHaveCSS('pointer-events','none')
  await expect(guide).toBeHidden()
  const center = await point()
  await page.mouse.click(center.x,center.y)
  await expect(app.locator('button')).toHaveText('Pressed')
  await button('Edit').click()
  await expect(hit).toHaveCSS('pointer-events','all')
})

test('a touch drag from the center moves circular text and Preview restores scrolling',async t=>{
  const {page,caption,button,hit,point} = await setup(t)
  const client = await page.context().newCDPSession(page)
  await client.send('Emulation.setTouchEmulationEnabled',{enabled:true})
  const svg = hit.locator('..')
  await expect(svg).toHaveCSS('touch-action','none')
  const {x,y,scale} = await point()
  const touch = (type,dx,dy) => client.send('Input.dispatchTouchEvent',{
    type, touchPoints:type === 'touchEnd' ? [] : [{x:x+dx*scale, y:y+dy*scale}]
  })
  await touch('touchStart',0,0)
  await touch('touchMove',-15,20)
  await touch('touchMove',-91,100)
  await touch('touchEnd')
  await expect(caption).toHaveCSS('translate','-91px 100px')
  await button('Preview').click()
  await expect(svg).toHaveCSS('touch-action','auto')
})
