import { execFile } from 'node:child_process'
import { constants } from 'node:fs'
import { open, readdir, realpath } from 'node:fs/promises'
import { extname, join } from 'node:path'
import { promisify } from 'node:util'

const excluded = new Set(['node_modules', 'vendor', 'build', 'dist', 'out', 'coverage', 'target', 'storybook-static'])
const formats = new Set(['.woff2', '.woff', '.otf', '.ttf'])
const allowed = name => name && !name.startsWith('.') && !excluded.has(name) && !/[\\\x00-\x1f]/.test(name)
const fontPath = path => typeof path === 'string' && formats.has(extname(path).toLowerCase()) &&
  path.split('/').every(allowed)

export function validFontFile(file) {
  if (!fontPath(file?.path) || typeof file.family !== 'string' || !file.family.trim() ||
      !['normal', 'italic', 'oblique'].includes(file.style) || typeof file.weight !== 'string') return false
  const weights = file.weight.split(' ')
  return weights.length <= 2 && weights.every(w => /^\d+(\.\d+)?$/.test(w) && +w >= 1 && +w <= 1000) &&
    +weights[0] <= +weights.at(-1)
}

async function describe(data, path) {
  const {create} = await import('fontkit')
  const font = create(data)
  // A legacy family name sometimes includes a weight for four-style linking.
  const preferred = font.getName('preferredFamily')
  const suffix = font.getName('preferredSubfamily')
  let family = (preferred || font.familyName).trim()
  if (!preferred && suffix && family.endsWith(' ' + suffix)) family = family.slice(0, -suffix.length).trim()
  const os = font['OS/2']
  const axis = font.variationAxes.wght
  const weight = axis ? axis.min + ' ' + axis.max : String(os?.usWeightClass || 400)
  const style = os?.fsSelection?.oblique ? 'oblique' : os?.fsSelection?.italic || font.italicAngle ? 'italic' : 'normal'
  const file = {path, family, weight, style}
  if (validFontFile(file)) return file
}

// Validate asset requests independently of the list, including draft restores
// before the picker opens. Never follow a symlink or serve a non-font file.
export function projectFonts(cwd) {
  const cache = new Map()
  async function read(path, bytes = false) {
    if (!fontPath(path)) return
    const file = join(cwd, path)
    let handle
    try {
      if (await realpath(file) !== file) return
      handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
      const stat = await handle.stat()
      if (!stat.isFile()) return
      const stamp = [stat.dev, stat.ino, stat.size, stat.ctimeMs].join(':')
      let entry = cache.get(path)
      let data
      if (entry?.stamp !== stamp) {
        data = await handle.readFile()
        entry = {stamp, info:await describe(data, path)}
        cache.set(path, entry)
      }
      if (entry.info) return bytes ? data ?? await handle.readFile() : entry.info
    } catch {
      // Ignore unreadable or malformed files without losing other families.
    } finally {
      await handle?.close()
    }
  }

  async function list() {
    const files = []
    async function visit(dir) {
      const entries = await readdir(join(cwd, dir), {withFileTypes:true}).catch(() => [])
      for (const entry of entries) {
        if (!allowed(entry.name)) continue
        const path = join(dir, entry.name)
        if (entry.isDirectory()) await visit(path)
        else if (entry.isFile() && formats.has(extname(path).toLowerCase())) {
          const file = await read(path)
          if (file) files.push(file)
        }
      }
    }
    await visit('')
    return files.sort((a,b) => a.path.localeCompare(b.path))
  }

  async function asset(path) {
    const data = await read(path, true)
    if (data) return {data, type:'font/' + extname(path).slice(1).toLowerCase()}
  }

  return {list, asset}
}

const run = promisify(execFile)
export async function localFonts() {
  const options = {timeout:10000, maxBuffer:4 * 1024 * 1024}
  let names
  if (process.platform === 'darwin') {
    const script = 'ObjC.import("AppKit"); JSON.stringify(ObjC.deepUnwrap($.NSFontManager.sharedFontManager.availableFontFamilies))'
    const {stdout} = await run('/usr/bin/osascript', ['-l', 'JavaScript', '-e', script], options)
    names = JSON.parse(stdout)
  } else if (process.platform === 'linux') {
    const {stdout} = await run('fc-list', ['--format=%{family[0]}\\n'], options)
    names = stdout.split('\n')
  } else return []
  return [...new Set(names.map(name => name.trim()).filter(Boolean))].sort((a,b) => a.localeCompare(b))
}
