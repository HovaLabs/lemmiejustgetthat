// Inspect live client discovery without inference, personal credentials or agent actions.
import test from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { root } from './helpers.mjs'

async function initialize(t, name, args, requests, match) {
  const home = await mkdtemp(join(tmpdir(), 'visual-edit-client-'))
  const client = spawn(name,args,{cwd:root,env:{
    PATH:process.env.PATH, HOME:home, CODEX_HOME:home, CLAUDE_CONFIG_DIR:home,
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC:'1', ANTHROPIC_BASE_URL:'http://127.0.0.1:1',
    ANTHROPIC_API_KEY:'local-discovery-only'
  }})
  const completion = new Promise((resolve,reject)=>{
    client.once('error', reject)
    client.once('close', resolve)
  })
  const timer = setTimeout(()=>client.kill(),15000)
  t.after(async()=>{
    clearTimeout(timer)
    client.stdin.end()
    client.kill()
    await completion
    await rm(home,{recursive:true,force:true})
  })
  client.stderr.resume()
  const lines = createInterface({input:client.stdout})
  for (const request of requests) client.stdin.write(JSON.stringify(request)+'\n')
  for await (const line of lines) {
    const message = JSON.parse(line)
    if (match(message)) return message
  }
  throw Error(name + ' exited without a discovery response')
}

test('Codex app-server lists the repository skill', async t=>{
  const response = await initialize(t,'codex',['app-server'],[
    {id:1,method:'initialize',params:{clientInfo:{name:'visual_edit_test',version:'1'}}},
    {method:'initialized'},
    {id:2,method:'skills/list',params:{cwds:[root],forceReload:true}}
  ],message=>message.id===2)
  assert.ok(response.result.data.flatMap(d=>d.skills).some(s=>s.name==='visual-edit' && s.enabled))
})

test('Claude Code loads the repository skill',async t=>{
  const response = await initialize(t,'claude',[
    '-p','--verbose','--input-format','stream-json','--output-format','stream-json',
    '--no-session-persistence','--strict-mcp-config','--setting-sources','project'
  ],[{type:'control_request',request_id:'1',request:{subtype:'initialize'}}],
  message=>message.type==='control_response')
  assert.ok(response.response.response.commands.some(command=>command.name==='visual-edit'))
})
