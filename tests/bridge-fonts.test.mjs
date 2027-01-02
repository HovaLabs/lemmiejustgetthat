import assert from 'node:assert/strict'
import {join} from 'node:path'
import test from 'node:test'
import {isolated, root, session} from './helpers.mjs'

test('the font bridge discovers aliases, samples rendered text and scopes draft faces to the active breakpoint', async t => {
  const {page,errors,info:sessionInfo} = await session(t,join(root,'examples/website'),await isolated(t))
  // A separate preview lets us supply draft messages without competing with
  // the inspector's sync or depending on the timing of its layout changes.
  await page.evaluate(src => {
    const frame = document.createElement('iframe')
    frame.id = 'font-test'
    frame.style.cssText = 'position:fixed;inset:0;width:1300px;height:850px;z-index:9999'
    frame.src = src
    document.body.append(frame)
  },sessionInfo.previewUrl)
  const app = page.frameLocator('#font-test')
  await app.locator('visual-edit-overlay').waitFor({state:'attached'})
  await page.evaluate(() => {
    const frame = document.querySelector('#font-test')
    window.post = message => frame.contentWindow.postMessage(message,new URL(frame.src).origin)
    window.sync = edits => post({type:'sync',editing:true,free:false,scope:'instance',device:'adaptive',edits})
    sync([])
  })
  const heading = app.locator('.hero h1')
  await heading.click({position:{x:15,y:15}})
  await heading.evaluate(node => {
    node.style.fontStyle = 'italic'
    const sheet = new CSSStyleSheet()
    sheet.replaceSync(`@layer fonts {
      @font-face { font-family: "Page Alias"; src: url("f/My%20Font.woff2?v=5"); font-weight:400 }
      @font-face { font-family: "Page Alias"; src: url(f/bold.woff); font-weight:700 }
    }`)
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet]
    document.fonts.add(new FontFace('Dynamic', 'url(brand.woff2)'))
  })
  const request = data => page.evaluate(data => new Promise(resolve => {
    const frame = document.querySelector('#font-test')
    const id = crypto.randomUUID()
    function receive(event) {
      if (event.source !== frame.contentWindow || event.data.id !== id) return
      removeEventListener('message', receive)
      resolve(event.data)
    }
    addEventListener('message',receive)
    window.post({...data,id})
    setTimeout(() => { removeEventListener('message', receive); resolve(null) },3000)
  }),data)
  const info = await request({type:'request-fonts'})
  assert.equal(info.sample,'Hi, I’m a website.')
  assert.equal(info.style,'italic')
  assert.deepEqual(info.families.find(f => f.family === 'Page Alias')?.sources,['/f/My Font.woff2','/f/bold.woff'])
  assert.deepEqual(info.families.find(f => f.family === 'Dynamic')?.sources,[])
  assert.equal((await request({type:'font-sample',family:'Missing',sample:'Unknown',weight:'400',style:'normal'})).image,'')

  // Receive the file before its edit and reuse it after undo.
  await page.evaluate(async () => {
    const file = {path:'brand.woff2',family:'Draft Family',weight:'200 800',style:'normal'}
    const bytes = await fetch('/api/font?path=brand.woff2',{
      headers:{Authorization:'Bearer ' + sessionStorage.getItem('visual-edit-token')},
    }).then(response => response.arrayBuffer())
    post({type:'font-assets',files:[{...file,bytes}]})
    window.syncFont = device => window.sync(device ? [{id:'local',target:{selector:'h1',tag:'h1',route:'/',attributes:{}},device,
      change:{kind:'style',styles:{'font-family':'"Draft Family"'},fontFiles:[file]}}] : [])
    window.syncFont('desktop')
  })
  const frame = await (await page.locator('#font-test').elementHandle()).contentFrame()
  const check = active => frame.waitForFunction(active =>
    [...document.fonts].some(face => face.family === 'Draft Family' && face.status === 'loaded') === active,active)
  await check(true)
  assert.equal((await request({type:'request-fonts'})).families.some(f => f.family === 'Draft Family'),false)
  await page.evaluate(() => window.syncFont('mobile'))
  await check(false)
  await page.evaluate(() => window.syncFont('adaptive'))
  await check(true)
  await page.evaluate(() => window.syncFont(null))
  await check(false)
  assert.deepEqual(errors,[])
})
