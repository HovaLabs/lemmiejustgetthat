import { createServer, request } from 'node:http'
import { Transform, pipeline } from 'node:stream'
import { createBrotliDecompress, createGunzip, createInflate } from 'node:zlib'
import { listen } from './project.mjs'

const scriptPath = '/__visual_edit__/bridge.js'

// Only inspect the beginning of HTML. Keep streaming SSR responses and binary
// assets intact, even if the head tag is split across network chunks.
function inject(script) {
  let prefix = Buffer.alloc(0)
  let inserted = false
  return new Transform({
    transform(chunk, _encoding, next) {
      if (inserted) return next(null, chunk)
      prefix = Buffer.concat([prefix, chunk])
      const text = prefix.toString('latin1')
      const head = /<head(?:\s[^>]*)?>/i.exec(text)
      if (!head && prefix.length < 65536 && !/<body[\s>]/i.test(text)) return next()
      const index = head ? head.index + head[0].length : text.match(/^(?:\s*<!doctype[^>]*>)?/i)[0].length
      inserted = true
      const data = Buffer.concat([prefix.subarray(0, index), script, prefix.subarray(index)])
      prefix = null
      next(null, data)
    },
    flush(next) {
      if (inserted) return next()
      next(null, Buffer.concat([prefix, script]))
    }
  })
}

export async function startProxy({target, editorOrigin, bridge}, cleanups) {
  const script = Buffer.from('<script defer src="' + scriptPath + '" data-editor-origin="' + editorOrigin + '"></script>')
  const source = 'document.currentScript.remove();\n' + bridge
  let origin
  function allowed(req) {
    const from = req.headers.origin
    return 'http://' + req.headers.host === origin &&
      req.url.startsWith('/') && !req.url.startsWith('//') &&
      req.headers['sec-fetch-site'] !== 'cross-site' &&
      (!from || [origin, editorOrigin, target.origin].includes(from))
  }
  function forward(req) {
    const headers = {...req.headers, host:target.host, 'accept-encoding':'identity'}
    if (headers.origin === origin) headers.origin = target.origin
    if (headers.referer?.startsWith(origin + '/')) headers.referer = target.origin + headers.referer.slice(origin.length)
    delete headers['if-none-match']
    delete headers['if-modified-since']
    return request(target, {path:req.url, method:req.method, headers})
  }
  const proxy = createServer((req, res) => {
    if (!allowed(req)) return res.writeHead(403).end('Local preview only')
    if (req.url === scriptPath) {
      return res.writeHead(200, {'content-type':'text/javascript', 'cache-control':'no-store'}).end(source)
    }
    const upstream = forward(req)
    const failed = () => {
      if (!res.headersSent) res.writeHead(502)
      res.end('The development server is unavailable. Restart it and reload the preview.')
    }
    upstream.once('error', failed)
    res.on('close', () => upstream.destroy())
    upstream.once('response', page => {
      const headers = {...page.headers}
      if (headers.location) {
        try {
          const redirect = new URL(headers.location, new URL(req.url, target))
          if (redirect.origin === target.origin) {
            headers.location = origin + redirect.pathname + redirect.search + redirect.hash
          }
        } catch { /* Preserve an unusual upstream Location header. */ }
      }
      const streams = [page]
      const encoding = headers['content-encoding']
      const decompress = new Map([['gzip', createGunzip], ['br', createBrotliDecompress], ['deflate', createInflate]])
      if (req.method === 'GET' && page.statusCode === 200 && /^text\/html\b/i.test(headers['content-type'])
        && (!encoding || encoding === 'identity' || decompress.has(encoding))) {
        if (decompress.has(encoding)) streams.push(decompress.get(encoding)())
        streams.push(inject(script))
        for (const key of ['content-length', 'content-encoding', 'etag', 'content-md5']) delete headers[key]
        headers['cache-control'] = 'no-store'
      }
      res.writeHead(page.statusCode, headers)
      pipeline(...streams, res, () => {})
    })
    req.on('error', () => upstream.destroy())
    req.pipe(upstream)
  })

  // Proxy the original upgrade handshake verbatim so HMR subprotocols, cookies
  // and runtime socket endpoints continue to use the application's dev server.
  proxy.on('upgrade', (req, socket, head) => {
    if (!allowed(req)) return socket.destroy()
    const upstream = forward(req)
    upstream.once('upgrade', (res, app, data) => {
      const lines = ['HTTP/1.1 101 Switching Protocols']
      for (let i = 0; i < res.rawHeaders.length; i += 2) {
        lines.push(res.rawHeaders[i] + ': ' + res.rawHeaders[i + 1])
      }
      socket.write(lines.join('\r\n') + '\r\n\r\n')
      if (head.length) app.write(head)
      if (data.length) socket.write(data)
      app.on('error', () => socket.destroy())
      socket.on('error', () => app.destroy())
      app.on('close', () => socket.destroy())
      socket.on('close', () => app.destroy())
      socket.pipe(app).pipe(socket)
    })
    upstream.once('response', res => { res.resume(); socket.destroy() })
    upstream.once('error', () => socket.destroy())
    socket.on('error', () => upstream.destroy())
    upstream.end()
  })
  origin = await listen(proxy)
  cleanups.push(() => proxy.close())
  return origin + target.pathname + target.search + target.hash
}
