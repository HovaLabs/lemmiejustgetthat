#!/usr/bin/env node
import { parseArgs } from 'node:util'
import { fork } from 'node:child_process'
import { openSync, closeSync, mkdirSync, unlinkSync, realpathSync, writeFileSync } from 'node:fs'
import { request } from 'node:http'
import { resolve } from 'node:path'
import { read, paths } from '../server/state.mjs'
import { localUrl } from '../server/project.mjs'

const usage = `visual-edit <command> [--cwd path] [--json]
  start [--url http://localhost:3000/path] [--route /page] [--port 4400]
  status                                Show the current local editor link
  wait [--timeout seconds] [--id ID]     Claim the next submission and print JSON
  changes [--id ID]                     Read the immutable submitted batch
  audit before|after [--id ID]          Capture responsive screenshots and DOM checks
  verifying [--id ID]                   Report verification in progress
  complete [--id ID] [--message text]   Clear the draft and refresh the editor
  failed [--id ID] [--message text]     Keep the draft available for correction
  stop                                  Stop this session, preserving draft and batches`

async function call(active, command, body, timeout = 5000) {
  if (!active) throw Error('No active session here. Run visual-edit start first.')
  // An interactive wait can last longer than fetch's five-minute header timeout.
  const signal = timeout ? AbortSignal.timeout(timeout) : undefined
  const response = await new Promise((resolve, reject) => {
    const req = request(active.origin + '/agent/' + command, {
      method: body ? 'POST' : 'GET',
      headers: {Authorization:'Bearer ' + active.control, 'Content-Type':'application/json'},
      signal, agent:false
    }, resolve)
    req.once('error', error => reject(signal?.reason || error))
    req.end(body && JSON.stringify(body))
  })
  let raw = ''
  for await (const chunk of response.setEncoding('utf8')) raw += chunk
  const result = JSON.parse(raw)
  if (response.statusCode !== 200) throw Error(result.error)
  return result
}

async function launch(files, options) {
  mkdirSync(files.dir, {recursive:true, mode:0o700})
  const log = openSync(files.log, 'w', 0o600)
  const child = fork(new URL('../server/daemon.mjs', import.meta.url), [JSON.stringify(options)], {
    stdio: ['ignore',log,log,'ipc'], detached:true, execArgv:[]
  })
  closeSync(log)
  child.unref()
  await new Promise((resolve, reject) => {
    child.once('error', reject)
    child.once('exit', () => reject(Error('Could not start the editor. See ' + files.log)))
    child.once('message', message => {
      if (message.error) reject(Error(message.error + ' See ' + files.log))
      else resolve()
    })
  })
  return read(files.active)
}

async function main() {
  const command = process.argv[2]
  if (!command || ['help','-h','--help'].includes(command)) return console.log(usage)
  if (command === 'audit') return import('../audit/index.mjs')
  const {values} = parseArgs({
    args:process.argv.slice(3),
    options: {url:{type:'string'}, cwd:{type:'string'}, route:{type:'string'}, port:{type:'string'},
      message:{type:'string'}, id:{type:'string'}, timeout:{type:'string'}, json:{type:'boolean'}}
  })
  const cwd = realpathSync(resolve(values.cwd || process.cwd()))
  const files = paths(cwd)
  const print = obj => console.log(JSON.stringify(obj, null, 2))
  function changes(id) {
    if (!id) throw Error('No current submission. Use --id for a previous batch.')
    const batch = read(files.batch(id))
    if (!batch) throw Error('No submission with this ID in ' + cwd)
    print(batch)
  }
  if (command === 'changes') return changes(values.id || read(files.state)?.id)
  let active = read(files.active)
  if (command === 'start') {
    const url = values.url && localUrl(values.url).href
    const port = values.port === undefined ? undefined : Number(values.port)
    if (port !== undefined && (!Number.isInteger(port) || port < 0 || port > 65535)) throw Error('Invalid port')
    // Allow only one daemon per workspace. A previous launcher may have been
    // interrupted, so a lock left by an exited process can safely be retired.
    mkdirSync(files.dir, {recursive:true, mode:0o700})
    const owner = read(files.lock)
    if (owner) {
      try { process.kill(owner, 0) } catch { unlinkSync(files.lock) }
    }
    try { writeFileSync(files.lock, String(process.pid), {flag:'wx', mode:0o600}) }
    catch (error) {
      if (error.code === 'EEXIST') throw Error('A visual-edit session is starting in this workspace.')
      throw error
    }
    try {
      active = read(files.active)
      if (active) {
        try { await call(active, 'status') }
        catch (error) {
          if (error.cause?.code !== 'ECONNREFUSED') throw error
          unlinkSync(files.active)
          active = undefined
        }
      }
      if (!active) active = await launch(files, {cwd, url, route:values.route, port})
      else if ((url || values.route) && new URL(values.route || url, url || active.targetUrl).href !== active.targetUrl) {
        throw Error('Already editing ' + active.targetUrl + '. Use Preview to navigate, or run visual-edit stop before changing targets.')
      }
    } finally { unlinkSync(files.lock) }
  }
  if (command === 'start' || command === 'status') {
    const info = await call(active, 'status')
    const {editorUrl, previewUrl, targetUrl} = active
    if (values.json) return print({editorUrl, previewUrl, targetUrl, cwd, ...info})
    return console.log('Editor  ' + editorUrl + '\nApp     ' + targetUrl + '\nState   ' + info.status + (info.id ? ' ' + info.id : ''))
  }
  if (command === 'wait') {
    const ms = Number(values.timeout || 0) * 1000
    if (!Number.isSafeInteger(ms) || ms < 0 || ms > 2147483647) throw Error('Invalid timeout in seconds')
    const result = await call(active, 'wait', {id:values.id}, ms)
    return changes(result.id)
  }
  if (['verifying', 'complete', 'failed', 'stop'].includes(command)) {
    return print(await call(active, command, {id:values.id, message:values.message}))
  }
  throw Error('Unknown command.\n' + usage)
}

main().catch(error => {
  console.error(error.name === 'TimeoutError' ? 'Timed out waiting. Submitted edits remain available.' : error.message)
  process.exitCode = 1
})
