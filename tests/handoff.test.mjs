import {test} from 'node:test'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {readFile, writeFile, realpath} from 'node:fs/promises'
import {isolated, root, session} from './helpers.mjs'

// Simulate the local Paseo executable only. Browser, daemon, storage, WS,
// recipient claim and acknowledgement all run through the real interfaces.
async function setup(t, mode = 'success') {
  const home = await isolated(t)
  const cliPath = join(home,'paseo test.mjs')
  await writeFile(cliPath,`#!/usr/bin/env node
import {appendFileSync, existsSync, writeFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
const file = process.env.VISUAL_EDIT_HOME + '/calls'
const first = !existsSync(file)
const args = process.argv.slice(2)
appendFileSync(file, JSON.stringify(args)+'\\n')
if (process.env.MODE === 'failure' && first) process.exit(1)
if (process.env.MODE === 'fast') {
  const id = args.at(-1).match(/batch ([0-9a-f]+)/)[1]
  const claim = execFileSync(process.execPath,[process.env.TOOL,'wait','--id',id,'--timeout','2'])
  writeFileSync(file+'.claim',claim)
}
console.log(JSON.stringify({agentId: args.at(-2),status:'queued'}))
`,{mode:0o700})
  const cwd = join(root,'tests/fixtures/static')
  const env = {PASEO_CLI:cliPath, PASEO_AGENT_ID:'origin-agent', MODE:mode, TOOL:join(root,'packages/cli/index.mjs')}
  const editor = await session(t,cwd,home,env)
  const {page,app,info} = editor
  const {origin,hash} = new URL(info.editorUrl)
  const api = (path,body) => fetch(origin + '/api/' + path,{
    method:'POST',headers:{authorization:'Bearer '+hash.slice(1),'content-type':'application/json'},
    body:JSON.stringify(body)
  })
  await app.locator('h1').click()
  await editor.button('Add note').click()
  await page.getByLabel('Note for AI').fill('Keep the heading blue. PRIVATE_BROWSER_TEXT')
  await editor.button('Pin note').click()
  const apply = page.getByRole('button',{name:/Apply to AI/})
  const calls = async () => (await readFile(join(home,'calls'),'utf8')).trim().split('\n').map(s=>JSON.parse(s))
  return {...editor, apply, api, calls, home, cwd}
}

test('Apply queues the ID for the original conversation without a listener or a clipboard prompt', async t=>{
  const {page,button,cli,info,api,apply,calls,cwd} = await setup(t)
  assert.equal(info.direct,true)
  assert.equal(info.waiting,false)
  await apply.click()
  await button('Sent to AI').waitFor()
  assert.equal(await page.locator('.handoff').count(),0)
  const {id,status} = await cli('status','--json')
  assert.equal(status,'queued')
  const [args] = await calls()
  assert.deepEqual(args.slice(0,-1),['send','--json','--behavior','queue','--no-wait','origin-agent'])
  assert.ok(args.at(-1).includes(id))
  assert.ok(args.at(-1).includes(await realpath(cwd)))
  assert.ok(!args.at(-1).includes('PRIVATE_BROWSER_TEXT'))
  assert.equal((await api('apply',{edits:[]})).status,409)
  assert.equal((await api('retry',{id})).status,409)
  await page.reload()
  await button('Sent to AI').waitFor()
  assert.equal((await calls()).length,1)
  const batch = await cli('wait','--id',id,'--timeout','2')
  assert.match(batch.edits[0].change.text,/PRIVATE_BROWSER_TEXT/)
  await button('Applying…').waitFor()
  await assert.rejects(cli('wait','--id',id),/already claimed/)
  await cli('verifying','--id',id)
  await button('Checking…').waitFor()
  await cli('complete','--id',id)
  await apply.waitFor()
  assert.equal(await apply.isDisabled(),true)
})

test('a failed send stays saved and the same top button retries the original batch', async t=>{
  const {cli,apply,page,button,api,calls} = await setup(t,'failure')
  await apply.click()
  await page.getByText(/Could not confirm delivery/).waitFor()
  const first = await cli('changes')
  assert.equal((await api('retry',{id:'stale'})).status,409)
  await apply.click()
  await button('Sent to AI').waitFor()
  assert.deepEqual(await cli('changes'),first)
  const attempts = await calls()
  assert.equal(attempts.length,2)
  assert.deepEqual(attempts[0],attempts[1])
})

test('a claim arriving before the Paseo receipt is never overwritten by queued status',async t=>{
  const {page,button,apply,cli} = await setup(t,'fast')
  const response = page.waitForResponse(r => r.url().endsWith('/api/apply'))
  await apply.click()
  assert.equal((await (await response).json()).status,'applying')
  await button('Applying…').waitFor()
  assert.equal((await cli('status','--json')).status,'applying')
})

test('a live listener receives the batch directly without also sending a message',async t=>{
  const {cli,apply,button,calls} = await setup(t)
  const claimed = cli('wait','--timeout','5')
  for(let i=0;i<12 && !(await cli('status','--json')).waiting;i++) await new Promise(resolve=>setTimeout(resolve,25))
  assert.ok((await cli('status','--json')).waiting)
  await apply.click()
  await button('Applying…').waitFor()
  assert.equal((await claimed).edits.length,1)
  await assert.rejects(calls(),{code:'ENOENT'})
})
