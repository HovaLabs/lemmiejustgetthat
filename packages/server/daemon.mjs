import { createServer } from 'node:http'
import { existsSync, readFileSync, unlinkSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join, extname } from 'node:path'
import { WebSocketServer } from 'ws'
import { listen, startTarget } from './project.mjs'
import { startProxy } from './proxy.mjs'
import { localFonts, projectFonts } from './fonts.mjs'
import { paseoSender } from './handoff.mjs'
import { draft, empty, paths, problem, read, submit, unique, write } from './state.mjs'

const options = JSON.parse(process.argv[2])
const {cwd} = options
const files = paths(cwd)
const dist = fileURLToPath(new URL('../../dist/', import.meta.url))
const cleanups = []
const control = unique()
const token = unique()
function stop(code = 0) {
  for (const cleanup of cleanups.reverse()) {
    try { cleanup() } catch (error) { console.error(error) }
  }
  if (read(files.active)?.control === control) unlinkSync(files.active)
  process.exit(code)
}
process.once('SIGTERM', () => stop())
process.once('SIGINT', () => stop())

function json(res, body, status = 200) {
  res.writeHead(status, {'content-type':'application/json; charset=utf-8'}).end(JSON.stringify(body))
}

async function decode(req) {
  const limit = 32 * 1024 * 1024
  const tooLarge = () => problem('Draft exceeds 32 MB. Apply changes in smaller batches.', 413)
  if (Number(req.headers['content-length']) > limit) tooLarge()
  const chunks = []
  let bytes = 0
  for await (const buf of req.iterator({destroyOnReturn:false})) {
    if ((bytes += buf.length) > limit) tooLarge()
    chunks.push(buf)
  }
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString() || '{}')
    if (body && typeof body === 'object') return body
  } catch { /* invalid JSON */ }
  problem('Expected a JSON object')
}

function resource(res, path) {
  const name = path === '/' ? 'index.html' : path.slice(1)
  const file = join(dist, 'editor', name)
  const type = {'.js':'text/javascript','.html':'text/html; charset=utf-8','.css':'text/css',
    '.woff2':'font/woff2','.svg':'image/svg+xml','.png':'image/png'}[extname(name)]
  if (!type || !/^(?:assets\/)?[a-zA-Z0-9_.-]+$/.test(name) || !existsSync(file)) problem('Not found', 404)
  res.writeHead(200, {'content-type':type}).end(readFileSync(file))
}

async function start() {
  if (!existsSync(join(dist, 'editor/index.html')) || !existsSync(join(dist, 'bridge.js'))) {
    throw Error('Build the visual-edit repository with npm run build before starting.')
  }
  const target = await startTarget(options, cleanups)
  const fonts = projectFonts(cwd)
  const targetUrl = target.href
  const send = paseoSender()
  let origin, previewUrl, waiter
  let state = read(files.state) || {draft:empty(), status:'editing', revision:0}
  if (state.draft.edits.length && state.source && state.source !== (options.url ? target.origin : 'managed')) {
    throw Error('This workspace has unfinished edits on ' + state.source + '. Reopen that app and finish or discard them first.')
  }
  state.source = options.url ? target.origin : 'managed'
  const live = new WebSocketServer({noServer:true, maxPayload:1024})
  const update = () => ({status:state.status, id:state.id, message:state.message, waiting:!!waiter,
    direct:!!send, revision:state.revision})
  const session = () => ({...update(), cwd, previewUrl, targetUrl, draft:state.draft})
  const notify = () => {
    const data = JSON.stringify(update())
    for (const client of live.clients) if (client.readyState === 1) client.send(data)
  }
  function persist(next, broadcast = true) {
    const result = {...state, ...next, revision:state.revision + 1}
    write(files.state, result)
    state = result
    if (broadcast) notify()
  }
  // A crash during send leaves the outcome unknown. Only an explicit new
  // click may retry. An already delivered request can still claim this ID.
  if (state.status === 'sending') persist({status:'pending', message:'Delivery was interrupted. Your edits are saved.'})
  const claimable = () => ['pending','sending','queued'].includes(state.status)
  function deliver() {
    if (!waiter || !claimable()) return
    const res = waiter
    waiter = undefined
    persist({status:'applying',message:undefined})
    json(res, {id:state.id})
  }
  async function dispatch() {
    if (waiter) return deliver()
    if (!send) return
    const id = state.id
    persist({status:'sending',message:undefined})
    try {
      await send(id, cwd)
    } catch {
      if (state.id === id && state.status === 'sending') {
        persist({status:'pending',message:'Could not confirm delivery. Your edits are saved. Try Apply to AI again.'})
      }
      return
    }
    // The receiving agent may already have claimed or completed the batch.
    if (state.id === id && state.status === 'sending') persist({status:'queued'})
  }
  async function api(req, res, path) {
    const auth = req.headers.authorization
    if (path.startsWith('/agent/')) {
      if (auth !== 'Bearer ' + control || req.headers.origin) problem('Unauthorized', 401)
      if (path === '/agent/status' && req.method === 'GET') return json(res, update())
      if (req.method !== 'POST') problem('Expected POST', 405)
      const {id, message} = await decode(req)
      if (path === '/agent/stop') {
        res.on('finish', () => stop())
        return json(res, {stopped:true})
      }
      if (id && id !== state.id) problem('That batch is no longer current.', 409)
      if (path === '/agent/wait') {
        if (waiter) problem('An agent is already waiting for this session.', 409)
        if (['applying', 'verifying'].includes(state.status)) {
          problem('Batch ' + state.id + ' is already claimed. Run changes to resume.', 409)
        }
        if (id && !claimable()) problem('Batch is no longer pending.', 409)
        waiter = res
        res.once('close', () => {
          if (waiter === res) { waiter = undefined; notify() }
        })
        if (claimable()) deliver()
        else notify()
        return
      }
      const status = path.slice('/agent/'.length)
      if (!['verifying', 'complete', 'failed'].includes(status)) problem('Unknown command', 404)
      if (!state.id || (!claimable() && !['applying','verifying'].includes(state.status))) {
        problem('No submitted batch. Wait for Apply first.', 409)
      }
      persist({status, message:String(message || '').slice(0, 1000), ...(status === 'complete' && {draft:empty()})})
      return json(res, update())
    }

    if (auth !== 'Bearer ' + token) problem('Unauthorized', 401)
    if (path === '/api/session' && req.method === 'GET') return json(res, session())
    if (path === '/api/fonts' && req.method === 'GET') return json(res, await fonts.list())
    if (path === '/api/font' && req.method === 'GET') {
      const asset = await fonts.asset(new URL(req.url, origin).searchParams.get('path'))
      if (!asset) problem('Project font not found', 404)
      return res.writeHead(200, {'content-type':asset.type}).end(asset.data)
    }
    if (path === '/api/local-fonts') {
      if (req.method !== 'POST') problem('Expected POST', 405)
      const names = await localFonts().catch(() => problem('Could not list installed fonts on this computer.', 503))
      return json(res, names)
    }
    const body = await decode(req)
    if (path === '/api/retry' && req.method === 'POST') {
      if (state.status !== 'pending' || !state.id || body.id !== state.id) problem('Batch is no longer pending.', 409)
      await dispatch()
      return json(res, session())
    }
    if (path === '/api/reopen' && req.method === 'POST') {
      if (!['pending', 'failed'].includes(state.status)) problem('Cannot reopen an active batch.', 409)
      persist({status:'editing', id:undefined, message:undefined})
      return json(res, session())
    }
    if (state.status !== 'editing' && state.status !== 'complete') problem('A batch is already submitted.', 409)
    if (path === '/api/draft' && req.method === 'PUT') {
      persist({draft:draft(body), status:'editing', id:undefined, message:undefined}, state.status === 'complete')
      return json(res, {revision:state.revision})
    }
    if (path === '/api/apply' && req.method === 'POST') {
      const next = draft(body)
      const id = submit(files, cwd, targetUrl, next.edits)
      persist({draft:next, status:'pending', id, message:undefined}, !send && !waiter)
      await dispatch()
      return json(res, session())
    }
    problem('Unknown endpoint', 404)
  }
  const valid = req => origin && 'http://' + req.headers.host === origin &&
    (!req.headers.origin || req.headers.origin === origin) && req.url.startsWith('/') && !req.url.startsWith('//')
  const editor = createServer(async (req, res) => {
    res.setHeader('cache-control', 'no-store')
    res.setHeader('referrer-policy', 'no-referrer')
    res.setHeader('x-frame-options', 'DENY')
    res.setHeader('x-content-type-options', 'nosniff')
    try {
      if (!valid(req) || !previewUrl) problem('Local editor only', 403)
      const path = new URL(req.url, origin).pathname
      if (path.startsWith('/api/') || path.startsWith('/agent/')) await api(req, res, path)
      else resource(res, path)
    } catch (error) {
      const status = typeof error.code === 'number' ? error.code : 500
      if (status === 500) console.error(error)
      if (!res.headersSent) json(res, {error:status === 500 ? 'Could not save or read the session.' : error.message}, status)
    }
  })
  editor.on('upgrade', (req, socket, head) => {
    if (!valid(req) || req.headers.origin !== origin) return socket.destroy()
    const url = new URL(req.url, origin)
    if (url.pathname !== '/api/live' || url.searchParams.get('token') !== token) return socket.destroy()
    live.handleUpgrade(req, socket, head, client => {
      client.on('error', () => client.terminate())
      client.send(JSON.stringify(update()))
    })
  })
  for (let port = options.port ?? 4400; ; port++) {
    try { origin = await listen(editor, port); break }
    catch (error) {
      if (options.port != null || port >= 4410 || error.code !== 'EADDRINUSE') throw error
    }
  }
  cleanups.push(() => editor.close())
  const bridge = readFileSync(join(dist, 'bridge.js'), 'utf8')
  previewUrl = await startProxy({target, editorOrigin:origin, bridge}, cleanups)
  write(files.active, {origin, editorUrl:origin + '/#' + token, cwd, targetUrl, previewUrl, pid:process.pid, control})
  process.send({ready:true})
  process.disconnect()
}

start().catch(error => {
  console.error(error)
  process.send?.({error:error.message}, () => stop(1))
})
