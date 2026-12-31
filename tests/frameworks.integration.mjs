import test from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { isolated, session, exec } from './helpers.mjs'
import { discover } from '../packages/server/project.mjs'
import { readFile, readdir } from 'node:fs/promises'

const workspace = join(import.meta.dirname,'fixtures/workspace')
test('ambiguous workspace requires choosing an app', () => {
  assert.throws(() => discover(workspace), /Multiple apps found/)
})
for (const [name,title,interaction] of [
  ['react','Performance','Monthly'],['vue','Our kitchen','Lunch'],['next','Account settings','Invoices']
]) {
  test(name + ' • dev, edit, client state and navigation',async t => {
    const cwd = join(workspace,'apps',name)
    const {page,app,button,errors,cli} = await session(t,cwd,await isolated(t))
    const heading = app.locator('h1')
    await heading.waitFor()
    assert.equal(await heading.innerText(),title)
    await heading.click()
    const copy = page.getByRole('textbox',{name:'Copy',exact:true})
    await copy.fill('My edits')
    await copy.blur()
    await app.getByText('My edits',{exact:true}).waitFor()
    await button('Preview').click()
    if (name === 'next') await app.getByRole('link',{name:'Billing'}).click()
    else await app.getByRole('button').click()
    await app.getByText(interaction,{exact:true}).waitFor()
    await button('Edit').click()
    await app.getByText(interaction,{exact:true}).click()
    await button('Add note').click()
    await page.getByLabel('Note for AI').fill('Keep this readable')
    await button('Pin note').click()
    await button('Add text').click()
    await app.getByText(interaction,{exact:true}).click()
    const layer = app.locator('p[id^="visual-edit-"]')
    await layer.locator('[contenteditable]').fill('New caption')
    // Apply while the text box is still active to exercise the blur/flush path.
    await page.getByRole('button',{name:/Apply to AI/}).click()
    const batch = await cli('wait','--timeout','5')
    assert.equal(batch.edits[0].target.text,title)
    assert.equal(batch.edits[1].target.route,name === 'next' ? '/billing' : '/')
    assert.equal(batch.edits[1].change.kind,'note')
    assert.equal(batch.edits[2].change.kind,'insert')
    assert.equal(batch.edits[2].change.container.route,batch.edits[1].target.route)
    assert.equal(batch.edits.at(-1).target.selector,batch.edits[2].target.selector)
    assert.equal(batch.edits.at(-1).change.text,'New caption')
    assert.deepEqual(errors,[])
  })
  test(name + ' • production build',async () => {
    const cwd = join(workspace,'apps',name)
    await exec('npm',['run','build'],{cwd,env:{...process.env,NEXT_TELEMETRY_DISABLED:'1'},timeout:120000})
    const dist = join(cwd,name === 'next' ? '.next/static' : 'dist')
    const assets = (await readdir(dist,{recursive:true})).filter(path => /\.(js|html)$/.test(path))
    assert.ok(assets.length)
    for (const asset of assets) assert.doesNotMatch(await readFile(join(dist,asset),'utf8'),/visual-edit-overlay|__visual_edit__/)
  })
}
