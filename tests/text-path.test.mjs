import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { mkdir,writeFile } from 'node:fs/promises'
import { expect } from 'playwright/test'
import { draft } from '../packages/server/state.mjs'
import { isolated, session } from './helpers.mjs'

test('text paths require bounded geometry, direction, baseline and an applicable offset', () => {
  const circle = {type:'circle',radius:85,offset:-30,reverse:false,baseline:0,fit:true}
  const path = {...circle,type:'path',closed:false,offset:25,points:[{x:0,y:1,out:{x:8,y:10}},{x:10,y:15}]}
  const edit = value => ({
    id:randomUUID(),target:{selector:'#title',tag:'h1',route:'/'},scope:'instance',device:'adaptive',
    viewport:{width:1440,height:900},change:{kind:'text-path',path:value}
  })
  assert.doesNotThrow(() => draft({edits:[edit(circle),edit(path)],redo:[edit(null)]}))
  for (const value of [
    undefined,{}, {...circle,type:'svg'}, {...circle,radius:3}, {...circle,radius:5001}, {...circle,offset:361},
    {...circle,fit:'yes'}, {...circle,reverse:1}, {...circle,baseline:Infinity}, {...circle,baseline:-1001},
    {...path,offset:101}, {...path,offset:-1}, {...path,closed:true}, {...path,points:[]},
    {...path,points:[{x:1,y:0},{x:0,y:0,in:{x:NaN,y:0}}]}, {...path,points:Array(513).fill({x:0,y:4})}
  ]) assert.throws(() => draft({edits:[],redo:[edit(value)]}), /Invalid text path/)
})

async function setup(t) {
  const home = await isolated(t)
  const root = join(home,'page')
  await mkdir(root)
  await writeFile(join(root,'index.html'),`<!doctype html>
    <style>body{font:24px sans-serif;margin:0} p{margin:0;position:absolute;left:50%;top:40%;transform:translate(-50%,-50%);white-space:nowrap}
      strong{color:#9900bb}</style>
    <p id="title">Go <strong>around</strong> the <a href="#here">world</a></p>
    <p id="simple" style="top:70%">Curved text</p>
    <script>window.titleLink = document.querySelector('a'); window.linkClicks=0;
      titleLink.onclick = e => {e.preventDefault();window.linkClicks++}</script>`)
  const editor = await session(t,root,home)
  const {app,errors,page} = editor
  t.after(()=>assert.deepEqual(errors,[]))
  const field = label => page.getByLabel(label,{exact:true})
  async function set(label,value) {
    await field(label).fill(String(value))
    await field(label).press(label === 'Copy' ? 'Control+Enter' : 'Enter')
    await expect(field(label)).toHaveValue(String(value))
  }
  return {...editor,field,set,title:app.locator('#title'),simple:app.locator('#simple')}
}

// The center of a textPath's bounding box can be empty. Click an actual
// letter at its rotated position in the zoomed iframe.
async function glyph(app,text,index) {
  const point = await text.evaluate((el,i) => {
    const s = el.getStartPositionOfChar(i), e = el.getEndPositionOfChar(i)
    const a = el.getRotationOfChar(i)*Math.PI/180
    const {x,y} = DOMMatrix.fromMatrix(el.getScreenCTM()).transformPoint({
      x:(s.x+e.x)/2 + 6*Math.sin(a), y:(s.y+e.y)/2 - 6*Math.cos(a)
    })
    return {x,y}
  },index)
  return app.owner().evaluate((frame,p) => {
    const r = frame.getBoundingClientRect()
    return [r.x+p.x*r.width/frame.offsetWidth,r.y+p.y*r.height/frame.offsetHeight]
  },point)
}

test('curved text preserves its rich runs, real link behavior and original nodes on removal',async t=>{
  const {app,button,page,title,set} = await setup(t)
  await title.click({position:{x:10,y:10}})
  await button('Circle text').click()
  const text = title.locator('[data-visual-text-path] text')
  await expect(text).toHaveText('Go around the world')
  const bold = text.locator('tspan').filter({hasText:'around'})
  await expect(bold).toHaveCSS('fill','rgb(153, 0, 187)')
  await expect(bold).toHaveCSS('font-weight','700')
  await set('Radius (px)',110)
  const angle = () => text.evaluate(e=>e.getRotationOfChar(5))
  const before = await angle()
  await set('Angle (°)',60)
  await expect.poll(async()=>Math.round((await angle())-before)).toBe(60)
  await button('Preview').click()
  await expect(app.locator('visual-edit-overlay #text-path-guide')).toBeHidden()
  await page.mouse.click(...await glyph(app,text,16))
  await expect.poll(()=>title.evaluate(()=>window.linkClicks)).toBe(1)
  await button('Edit').click()
  await expect(app.locator('visual-edit-overlay')).toHaveCSS('display','block')
  await page.mouse.click(...await glyph(app,text,4))
  await button('Remove text path').click()
  await expect(text).toHaveCount(0)
  assert.equal(await title.evaluate(el=>el.querySelector('a')===window.titleLink),true)
  assert.equal(await title.evaluate(el=>el.getAttribute('style')),null)
})

test('re-editing a curved caption keeps the path, supports rich formatting, independent duplicates and device changes',async t=>{
  const {app,button,page,simple,set,field} = await setup(t)
  await simple.click()
  await button('Circle text').click()
  const text = simple.locator('[data-visual-text-path] text')
  await set('Radius (px)',80)
  await page.mouse.dblclick(...await glyph(app,text,2))
  await expect(simple.locator('[contenteditable]')).toBeFocused()
  await page.keyboard.insertText('Discarded')
  await page.keyboard.press('Escape')
  await expect(text).toHaveText('Curved text')
  await page.mouse.dblclick(...await glyph(app,text,2))
  await expect(simple.locator('[contenteditable]')).toBeFocused()
  await page.keyboard.press('Control+b')
  await page.keyboard.press('Enter')
  await expect(text.locator('tspan')).toHaveCSS('font-weight','700')
  await set('Copy','Curved text again')
  await expect(text).toHaveText('Curved text again')
  await expect(text.locator('tspan').first()).toHaveCSS('font-weight','700')
  await button('Duplicate').click()
  const copy = app.locator('p[id^="visual-edit-"] [data-visual-text-path] text')
  await expect(copy).toHaveText('Curved text again')
  await set('Copy','Another caption')
  await field('Screen sizes').selectOption('mobile')
  await set('Radius (px)',55)
  await expect(copy.locator('..').locator('[data-text-curve]')).toHaveAttribute('d',/ A 55 55 /)
  await button('Desktop').click()
  await expect(field('Radius (px)')).toHaveValue('80')
  await page.getByText('Saved locally').waitFor()
  await page.reload()
  await expect(text).toHaveText('Curved text again')
  await expect(copy).toHaveText('Another caption')
  await button('Mobile').click()
  await expect(copy.locator('..').locator('[data-text-curve]')).toHaveAttribute('d',/ A 55 55 /)
})
