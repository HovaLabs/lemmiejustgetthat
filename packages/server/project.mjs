import { existsSync, readFileSync, readdirSync, realpathSync, statSync, createReadStream } from 'node:fs'
import { join, extname, resolve, sep } from 'node:path'
import { createServer, get } from 'node:http'
import { spawn } from 'node:child_process'
import { setTimeout as sleep } from 'node:timers/promises'
import { createInterface } from 'node:readline'

export function localUrl(value) {
  const url = new URL(value)
  if (url.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
      || url.username || url.password) {
    throw new Error('Use a local HTTP development URL on localhost, 127.0.0.1 or [::1].')
  }
  return url
}

export function listen(server, port = 0) {
  return new Promise((resolve, reject) => {
    const fail = error => reject(error)
    server.once('error', fail)
    server.listen(port, '127.0.0.1', () => {
      server.off('error', fail)
      resolve('http://127.0.0.1:' + server.address().port)
    })
  })
}

function manifest(dir) {
  const path = join(dir, 'package.json')
  return existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : {}
}

function candidate(dir) {
  const pkg = manifest(dir)
  const script = ['dev', 'serve', 'start'].find(k => pkg.scripts?.[k])
  if (script) return {dir, script}
  if (existsSync(join(dir, 'index.html'))) return {dir}
}

export function discover(cwd) {
  const root = candidate(cwd)
  if (root) return root
  const candidates = []
  for (const container of ['apps', 'packages', 'sites', '.']) {
    const base = join(cwd, container)
    if (!existsSync(base)) continue
    for (const entry of readdirSync(base, {withFileTypes: true})) {
      if (!entry.isDirectory() || entry.name.startsWith('.') ||
        ['node_modules', 'build', 'dist', 'coverage', 'vendor'].includes(entry.name)) continue
      const app = candidate(join(base, entry.name))
      if (app) candidates.push(app)
    }
  }
  if (candidates.length === 1) return candidates[0]
  throw new Error(candidates.length
    ? 'Multiple apps found. Choose one with --cwd: ' + candidates.map(c => c.dir).join(', ')
    : 'No dev, serve or start script or index.html found. Use --cwd <app> or --url <local URL>.')
}

function runner(dir) {
  for (let current = dir; ; current = resolve(current, '..')) {
    const manager = manifest(current).packageManager?.split('@')[0]
    if (['npm', 'yarn', 'pnpm', 'bun'].includes(manager)) return manager
    for (const [lock, bin] of [['pnpm-lock.yaml', 'pnpm'], ['yarn.lock', 'yarn'],
      ['bun.lockb', 'bun'], ['bun.lock', 'bun'], ['package-lock.json', 'npm']]) {
      if (existsSync(join(current, lock))) return bin
    }
    if (existsSync(join(current, '.git')) || current === resolve(current, '..')) break
  }
  return 'npm'
}

const mime = {
  '.html':'text/html; charset=utf-8', '.js':'text/javascript', '.mjs':'text/javascript',
  '.css':'text/css', '.json':'application/json', '.png':'image/png', '.jpg':'image/jpeg',
  '.jpeg':'image/jpeg', '.gif':'image/gif', '.avif':'image/avif', '.webp':'image/webp',
  '.svg':'image/svg+xml', '.ico':'image/x-icon', '.woff2':'font/woff2', '.woff':'font/woff',
  '.ttf':'font/ttf', '.otf':'font/otf', '.webm':'video/webm', '.mp4':'video/mp4',
  '.mp3':'audio/mpeg', '.wasm':'application/wasm', '.webmanifest':'application/manifest+json'
}

async function serveStatic(dir, cleanups) {
  const server = createServer((req, res) => {
    try {
      const path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname)
      if (req.headers.host !== '127.0.0.1:' + server.address().port ||
        !['GET', 'HEAD'].includes(req.method) || /(^|[\\/])\./.test(path)) throw Error()
      let file = join(dir, path)
      if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html')
      if (!existsSync(file) && !extname(path)) file = join(dir, 'index.html')
      file = realpathSync(file)
      const type = mime[extname(file).toLowerCase()]
      if (!type || !file.startsWith(dir + sep) || !statSync(file).isFile()) throw Error()
      res.writeHead(200, {'content-type': type, 'cache-control':'no-store'})
      createReadStream(file).on('error', () => res.destroy()).pipe(res)
    } catch {
      res.writeHead(404).end('Not found')
    }
  })
  cleanups.push(() => server.close())
  return new URL(await listen(server))
}

async function runProject({dir, script}, cleanups) {
  if (!script) return serveStatic(dir, cleanups)
  const bin = runner(dir)
  const child = spawn(bin, ['run', script], {
    cwd: dir, detached: true, stdio: ['ignore', 'pipe', 'pipe'],
    env: {...process.env, BROWSER: 'none', NO_COLOR: '1'}
  })
  cleanups.push(() => {
    if (child.pid && child.exitCode === null) {
      try { process.kill(-child.pid, 'SIGTERM') } catch { child.kill() }
    }
  })
  let error, url
  child.on('error', err => { error = err.message })
  child.on('exit', code => { error = bin + ' run ' + script + ' exited (' + code + ')' })
  for (const stream of [child.stdout, child.stderr]) {
    createInterface({input: stream}).on('line', line => {
      const plain = line.replace(/\x1b\[[0-9;]*m/g, '')
      console.log(plain)
      const match = plain.match(/http:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]):\d+/i)
      if (match) url = localUrl(match[0].replace('0.0.0.0', '127.0.0.1'))
    })
  }
  for (let i = 0; i < 600; i++) {
    if (error) throw new Error(error)
    if (url) return url
    await sleep(100)
  }
  throw Error('Dev server did not print a local HTTP URL in 60 seconds. Start it manually and pass --url.')
}

export async function startTarget({cwd, url, route}, cleanups) {
  const target = url ? localUrl(url) : await runProject(discover(cwd), cleanups)
  if (route) {
    const path = new URL(route, target)
    if (path.origin !== target.origin) throw Error('--route must be on the same origin as the app.')
    target.href = path.href
  }
  // A dev server may announce its URL before it starts listening.
  for (let i = 0; i < 50; i++) {
    const ready = await new Promise(resolve => {
      const probe = get(target, {method:'HEAD', timeout: 3000}, res => {
        res.resume()
        resolve(true)
      })
      probe.once('timeout', () => probe.destroy())
      probe.once('error', () => resolve(false))
    })
    if (ready) return target
    await sleep(150)
  }
  throw Error('Cannot reach ' + target.origin + '. Check your local dev server.')
}
