import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { gzipSync } from 'node:zlib'
import { WebSocket, WebSocketServer } from 'ws'
import { discover, listen, localUrl } from '../packages/server/project.mjs'
import { startProxy } from '../packages/server/proxy.mjs'

const cli = join(import.meta.dirname, '../packages/cli/index.mjs')
const run = promisify(execFile)
async function workspace(t) {
  const root = await mkdtemp(join(tmpdir(), 'edit-session-'))
  const cwd = join(root, 'app')
  await mkdir(cwd)
  const invoke = async (...args) => {
    const env = {...process.env, PASEO_CLI:undefined, PASEO_AGENT_ID:undefined, VISUAL_EDIT_HOME:join(root, 'private')}
    const {stdout} = await run(process.execPath, [cli, ...args, '--json'], {cwd,env,timeout:10000})
    return JSON.parse(stdout)
  }
  t.after(async () => {
    await invoke('stop').catch(() => {})
    await rm(root, {recursive:true, force:true})
  })
  return {root, cwd, invoke}
}

function client({editorUrl}) {
  const {origin, hash} = new URL(editorUrl)
  const authorization = 'Bearer ' + hash.slice(1)
  return (route, data, headers) => fetch(origin + route, {
    method:data === undefined ? 'GET' : route === '/api/draft' ? 'PUT' : 'POST',
    headers:{authorization, 'content-type':'application/json', ...headers},
    body:JSON.stringify(data)
  })
}

const edit = {
  id:'abc', scope:'instance', device:'adaptive', viewport:{width:1440,height:900},
  target:{tag:'h1', selector:'#hero', route:'/pricing'}, change:{kind:'text', text:'New headline'}
}
const draft = {edits:[edit], redo:[]}

test('local app, browser token, constrained proxy access and project isolation', async t => {
  const {root,cwd,invoke} = await workspace(t)
  await writeFile(join(cwd,'index.html'), '<html><head></head><body>Hello</body></html>')
  await writeFile(join(root,'outside.html'), 'Outside')
  await symlink(join(root,'outside.html'), join(cwd,'outside.html'))
  const session = await invoke('start','--port','0','--route','/pricing')
  assert.equal((await invoke('start')).editorUrl, session.editorUrl)
  assert.equal(new URL(session.previewUrl).pathname, '/pricing')
  const api = client(session)
  const page = await (await fetch(session.previewUrl)).text()
  assert.match(page, /data-editor-origin=/)
  assert.doesNotMatch(page, new RegExp(new URL(session.editorUrl).hash.slice(1)))
  assert.doesNotMatch(await (await fetch(session.targetUrl)).text(), /data-editor-origin=/)
  assert.equal((await fetch(new URL('/outside.html', session.previewUrl))).status, 404)
  assert.equal((await api('/api/session', undefined, {authorization:'Bearer wrong'})).status, 401)
  assert.equal((await api('/agent/complete', {})).status, 401)
  assert.equal((await api('/api/apply', draft, {origin:'http://untrusted.invalid'})).status, 403)
  assert.equal((await api('/api/apply', {edits:[]})).status, 400)
  assert.equal((await api('/api/apply', {edits:[{}]})).status, 400)
  assert.equal((await api('/api/session')).status, 200)
  assert.deepEqual((await readdir(cwd)).sort(), ['index.html','outside.html'])
})

test('wait claims once, edit batches survive restart and completion refreshes the draft', async t => {
  const {cwd,invoke} = await workspace(t)
  await writeFile(join(cwd,'index.html'), '<h1 id="hero">Title</h1>')
  const first = await invoke('start','--port','0')
  const api = client(first)
  assert.equal((await api('/api/draft', draft)).status, 200)
  await assert.rejects(invoke('wait','--timeout','0.1'), /Timed out waiting/)
  assert.equal((await invoke('status')).waiting, false)
  const {origin,hash} = new URL(first.editorUrl)
  const socket = new WebSocket(origin.replace('http:', 'ws:') + '/api/live?token=' + hash.slice(1), {origin})
  await once(socket, 'open')
  t.after(() => socket.terminate())
  const status = new Promise(resolve => socket.on('message', msg => {
    if (JSON.parse(msg).waiting) resolve()
  }))
  const waiting = invoke('wait','--timeout','5')
  await Promise.race([status, waiting])
  await assert.rejects(invoke('wait','--timeout','1'), /already waiting/)
  const apply = await (await api('/api/apply', draft)).json()
  const batch = await waiting
  assert.equal(batch.id, apply.id)
  assert.deepEqual(batch.edits, draft.edits)
  assert.equal(apply.status, 'applying')
  assert.equal((await api('/api/apply', draft)).status, 409)
  assert.equal((await api('/api/draft', draft)).status, 409)
  await assert.rejects(invoke('complete', '--id','unrelated'), /no longer current/)
  await invoke('stop')
  assert.deepEqual(await invoke('changes'), batch)
  const second = await invoke('start','--port','0')
  const resumed = client(second)
  assert.deepEqual((await (await resumed('/api/session')).json()).draft, draft)
  assert.deepEqual(await invoke('changes','--id',batch.id), batch)
  await assert.rejects(invoke('wait'), /already claimed/)
  assert.equal((await invoke('verifying', '--id',batch.id)).status, 'verifying')
  assert.equal((await invoke('failed', '--message', 'Check the route')).status, 'failed')
  const reopened = await (await resumed('/api/reopen', {})).json()
  assert.deepEqual(reopened.draft, draft)
  const image = {...edit, change:{kind:'image', name:'example.png',src:'data:image/png;base64,aGVsbG8='}}
  const pending = await (await resumed('/api/apply', {edits:[image]})).json()
  assert.equal(pending.status,'pending')
  const next = await invoke('wait','--id', pending.id)
  assert.equal(await readFile(next.edits[0].change.src, 'utf8'), 'hello')
  assert.deepEqual(await invoke('changes','--id', batch.id), batch)
  assert.equal((await invoke('complete','--id',pending.id)).status, 'complete')
  assert.deepEqual((await (await resumed('/api/session')).json()).draft, {edits:[],redo:[]})
  assert.equal((await resumed('/api/draft',draft)).status, 200)
  assert.equal((await invoke('status')).status, 'editing')
})

test('insertions validate their placement and content and export images only in submitted batches', async t => {
  const {cwd,invoke} = await workspace(t)
  await writeFile(join(cwd,'index.html'), '<section id="hero"></section>')
  const api = client(await invoke('start','--port','0'))
  const container = {tag:'section', selector:'#hero', route:'/', attributes:{id:'hero'}}
  function insert(tag, content) {
    const id = randomUUID()
    return {...edit, id, target:{tag, selector:'#visual-edit-' + id, route:'/'},
      change:{kind:'insert', content, container, x:0, y:1, width:160}}
  }
  const text = insert('p', {kind:'text', text:'Caption <&> \nline two'})
  const line = {kind:'line', angle:-45, thickness:3, color:'#141513'}
  for (const patch of [{angle:'90deg'}, {thickness:0}, {color:'url(example.png)'}]) {
    const invalid = insert('span', {...line, ...patch})
    assert.equal((await api('/api/draft',{edits:[invalid]})).status, 400)
  }
  assert.equal((await api('/api/draft',{edits:[insert('span', line)]})).status, 200)
  const image = insert('img', {kind:'image', name:'../photo.png', width:200, height:100,
    src:'data:image/png;base64,aGVsbG8='})
  const {content} = image.change
  for (const patch of [
    {x:-0.1}, {y:1.1}, {width:0}, {x:'0'}, {scroll:{top:'0', left:0}}, {container:{...container, route:'/other'}},
    {container:{...container, selector:image.target.selector}}, {content:text.change.content},
    {content:{...content, width:0}}, {content:{...content, src:'https://example.com/picture.jpg'}},
    {content:{...content, src:'data:image/svg+xml;base64,aGVsbG8='}},
  ]) {
    const invalid = {...image, change:{...image.change,...patch}}
    assert.equal((await api('/api/draft',{edits:[],redo:[invalid]})).status, 400)
  }
  assert.equal((await api('/api/apply',{edits:[{...text, target:container}]})).status, 400)
  assert.equal((await api('/api/apply',{edits:[insert('p',{kind:'text', text:42})]})).status, 400)
  assert.equal((await api('/api/draft',{edits:[text],redo:[image]})).status, 200)
  const saved = {edits:[text,image], redo:[]}
  const pending = await (await api('/api/apply',saved)).json()
  assert.deepEqual(pending.draft, saved)
  const batch = await invoke('wait','--id',pending.id)
  const src = batch.edits[1].change.content.src
  assert.match(src, /image-1\.png$/)
  assert.equal(await readFile(src,'utf8'), 'hello')
  assert.deepEqual(batch.edits, [text,{...image, change:{...image.change,content:{...content,src}}}])
  await invoke('complete','--id',batch.id)
  assert.deepEqual(await invoke('changes','--id',batch.id), batch)
})

test('line paths require a matching insertion and finite anchors and handles in replay order', async t => {
  const {cwd, invoke} = await workspace(t)
  await writeFile(join(cwd,'index.html'), '<section id="hero"></section>')
  const api = client(await invoke('start','--port','0'))
  const id = randomUUID()
  const target = {tag:'span', selector:'#visual-edit-' + id, route:'/'}
  const container = {tag:'section', selector:'#hero', route:'/', attributes:{id:'hero'}}
  const line = {...edit, id, target, change:{kind:'insert', container, x:.5, y:.5, width:160,
    content:{kind:'line', angle:0, thickness:3, color:'#141513'}}}
  const start = {x:-80, y:0, out:{x:20, y:-10}}
  const end = {x:80, y:0, in:{x:-30, y:10}}
  const path = {...edit, id:randomUUID(), target, change:{kind:'path', width:160, points:[start, {x:0,y:15}, end]}}
  for (const width of [undefined, 0, -1, '160', Infinity]) {
    const invalid = {...path, change:{...path.change, width}}
    assert.equal((await api('/api/draft', {edits:[line, invalid]})).status, 400)
  }
  for (const points of [null, [start], [start, null], [start, {x:0}], [start, {...end, y:'0'}],
    [start, {...end, in:null}], [{...start, out:{x:5, y:Infinity}}, end]]) {
    const invalid = {...path, change:{...path.change, points}}
    assert.equal((await api('/api/draft', {edits:[line], redo:[invalid]})).status, 400)
  }
  for (const patch of [{tag:'p'}, {selector:'#hero'}, {selector:'#visual-edit-' + randomUUID()}, {route:'/other'}]) {
    const invalid = {...path, target:{...target, ...patch}}
    assert.equal((await api('/api/draft', {edits:[line, invalid]})).status, 400)
  }
  assert.equal((await api('/api/draft', {edits:[path], redo:[line]})).status, 400)
  const undone = {edits:[], redo:[path, line], redoBatchSize:2}
  for (const redoBatchSize of [0, 1.5, 3, '2']) {
    assert.equal((await api('/api/draft', {...undone, redoBatchSize})).status, 400)
  }
  assert.equal((await api('/api/draft', undone)).status, 200)
  assert.deepEqual((await (await api('/api/session')).json()).draft, undone)
  const saved = {edits:[line, path], redo:[]}
  const pending = await (await api('/api/apply', saved)).json()
  assert.deepEqual(pending.draft, saved)
  assert.deepEqual((await invoke('wait','--id',pending.id)).edits, saved.edits)
})

test('monorepo discovery refuses ambiguities and unsafe upstream targets', async t => {
  const {cwd} = await workspace(t)
  for (const app of ['site','admin']) {
    const dir = join(cwd,'apps',app)
    await mkdir(dir,{recursive:true})
    await writeFile(join(dir,'package.json'), JSON.stringify({scripts:{dev:'vite'}}))
  }
  assert.throws(() => discover(cwd), /Multiple apps/)
  assert.equal(discover(join(cwd,'apps/site')).script, 'dev')
  for (const url of ['http://example.com', 'https://localhost', 'http://localhost@remote.invalid']) {
    assert.throws(() => localUrl(url), /local HTTP/)
  }
})

test('proxy preserves compressed HTML, local redirects, JSON responses and HMR sockets', async t => {
  let target
  const app = createServer((req,res) => {
    if (req.url === '/redirect') return res.writeHead(302,{location:target.origin + '/hello'}).end()
    if (req.url === '/api') return res.writeHead(200,{'content-type':'application/json'}).end('{"ok":true}')
    const data = gzipSync('<html><head></head><body>Hello</body></html>')
    res.writeHead(200,{'content-type':'text/html', 'content-encoding':'gzip','content-length':data.length}).end(data)
  })
  const sockets = new WebSocketServer({server:app})
  sockets.on('connection', socket => socket.send('hot-update'))
  target = new URL(await listen(app))
  const cleanup = [() => app.close(), () => sockets.close()]
  t.after(() => cleanup.reverse().forEach(fn => fn()))
  const preview = await startProxy({target,editorOrigin:'http://127.0.0.1:4400',bridge:'void 0'}, cleanup)
  const response = await fetch(preview + 'redirect')
  assert.equal(response.url, preview + 'hello')
  assert.match(await response.text(), /data-editor-origin=/)
  assert.deepEqual(await (await fetch(preview + 'api')).json(), {ok:true})
  const socket = new WebSocket(preview.replace('http:', 'ws:'), 'vite-hmr', {origin:new URL(preview).origin})
  const [data] = await once(socket, 'message')
  assert.equal(data.toString(),'hot-update')
  socket.terminate()
})
