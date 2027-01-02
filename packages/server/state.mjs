import { randomBytes, createHash } from 'node:crypto'
import { join } from 'node:path'
import { homedir } from 'node:os'
import { existsSync, readFileSync, writeFileSync, renameSync, mkdirSync } from 'node:fs'
import { validFontFile } from './fonts.mjs'
import { validRuns } from '../richText.mjs'
import { maxTipAngle } from '../star.mjs'

export const unique = () => randomBytes(24).toString('hex')
export const empty = () => ({edits: [], redo: []})
export function problem(message, code = 400) {
  throw Object.assign(new Error(message), {code})
}

export function paths(cwd) {
  const hash = createHash('sha256').update(cwd).digest('hex').slice(0, 24)
  const dir = join(process.env.VISUAL_EDIT_HOME || join(homedir(), '.local', 'state', 'visual-edit'), hash)
  return {
    dir, active: join(dir, 'active.json'), state: join(dir, 'state.json'),
    log: join(dir, 'server.log'), lock: join(dir, 'starting'),
    batch(id) {
      if (!/^[0-9a-f]{16}$/.test(id)) problem('Invalid batch ID')
      return join(dir, id, 'changes.json')
    }
  }
}

export function read(path) {
  if (existsSync(path)) return JSON.parse(readFileSync(path, 'utf8'))
}

export function write(path, value) {
  const temp = path + '.' + unique()
  writeFileSync(temp, JSON.stringify(value), {mode: 0o600, flag:'wx'})
  renameSync(temp, path)
}

const raster = /^data:image\/(png|gif|webp|jpeg|avif);base64,/i
function validateImage(src) {
  const prefix = typeof src === 'string' && raster.exec(src)
  const data = prefix && src.slice(prefix[0].length)
  if (!data || data.length % 4 !== 0 || Buffer.byteLength(data, 'base64') > 5 * 1024 * 1024 ||
      !/^[a-z0-9+/]+={0,2}$/i.test(data)) {
    problem('Use a raster image up to 5 MB')
  }
}

function generated(id, target) {
  if (!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(id) ||
      target.selector !== '#visual-edit-' + id) problem('Invalid insertion target')
}

function reference(source, target) {
  return typeof source?.selector === 'string' && source.selector.trim() && source.selector !== target.selector &&
    source.route === target.route && typeof source.tag === 'string' && source.tag && source.attributes &&
    typeof source.attributes === 'object'
}

function validateInsert({id, target, change}) {
  const {container, content, x, y, width, scroll} = change
  generated(id, target)
  if (!reference(container, target)) problem('Invalid insertion target')
  if (![x, y].every(value => Number.isFinite(value) && value >= 0 && value <= 1) ||
      (scroll !== undefined && (!Number.isFinite(scroll?.top) || !Number.isFinite(scroll?.left))) ||
      !Number.isFinite(width) || width <= 0) problem('Invalid insertion position or width')
  if (content?.kind === 'text' && target.tag === 'p' && typeof content.text === 'string') return
  if (content?.kind === 'frame' && target.tag === 'div' && Number.isFinite(content.height) && content.height > 0) return
  if (content?.kind === 'shape' && target.tag === 'span') return validateShape(content.shape)
  if (content?.kind === 'line' && target.tag === 'span' && Number.isFinite(content.angle) &&
      Number.isFinite(content.thickness) && content.thickness > 0 &&
      typeof content.color === 'string' && /^#[a-f0-9]{6}$/i.test(content.color)) return
  if (content?.kind !== 'image' || target.tag !== 'img' || typeof content.name !== 'string' ||
      ![content.width, content.height].every(value => Number.isSafeInteger(value) && value > 0)) {
    problem('Invalid insertion content')
  }
  validateImage(content.src)
}

function validPoint(point) {
  return Number.isFinite(point?.x) && Number.isFinite(point?.y)
}

function validAnchor(point) {
  return validPoint(point) && (point.in === undefined || validPoint(point.in)) &&
    (point.out === undefined || validPoint(point.out))
}

function validTextPath(path) {
  if (!Number.isFinite(path?.offset) || !Number.isFinite(path.baseline) || Math.abs(path.baseline) > 1000 ||
      typeof path.reverse !== 'boolean' || typeof path.fit !== 'boolean') return false
  if (path.type === 'circle') return Number.isFinite(path.radius) && path.radius >= 4 && path.radius <= 5000 &&
    Math.abs(path.offset) <= 360 && path.points === undefined
  return path.type === 'path' && typeof path.closed === 'boolean' && path.offset >= 0 && path.offset <= 100 &&
    Array.isArray(path.points) && path.points.length >= (path.closed ? 3 : 2) && path.points.length <= 512 &&
    path.points.every(p => validAnchor(p) && [p,p.in,p.out].every(v => !v || Math.max(Math.abs(v.x),Math.abs(v.y)) <= 1e6))
}

// SVG fill and stroke also accept external paint servers. Allow only the
// editor's solid colors, optionally bound to a theme token with a fallback.
function validPaint(value) {
  return typeof value === 'string' && /^(?:none|#[a-f0-9]{6}(?:[a-f0-9]{2})?|var\(--[\p{L}\p{N}_-]+, #[a-f0-9]{6}(?:[a-f0-9]{2})?\))$/iu.test(value)
}

function validShapeProperty(key, value) {
  if (key === 'fill' || key === 'stroke') return validPaint(value)
  if (key === 'radius' || key === 'strokeWidth') return Number.isFinite(value) && value >= 0
  if (key === 'tipAngle') return Number.isFinite(value) && value >= 1
  return (key === 'sides' || key === 'starPoints') && Number.isInteger(value) && value >= 3 && value <= 100
}

// Count and angle travel together because the largest valid tip angle changes
// with the number of points, even when device-specific edits replay last.
function validStar({starPoints,tipAngle}) {
  return validShapeProperty('starPoints',starPoints) && validShapeProperty('tipAngle',tipAngle) &&
    tipAngle <= maxTipAngle(starPoints)
}

function validClosedPath(points) {
  return Array.isArray(points) && points.length >= 3 && points.every(validAnchor)
}

function validRepeat(repeat) {
  return Number.isInteger(repeat?.count) && repeat.count >= 2 && repeat.count <= 100 &&
    Number.isFinite(repeat.radius) && repeat.radius >= 1 && repeat.radius <= 10000 &&
    (repeat.spacing === null || (Number.isFinite(repeat.spacing) && repeat.spacing >= 0.1 && repeat.spacing <= 360)) &&
    typeof repeat.rotate === 'boolean'
}

function validateShape(shape) {
  if (shape?.repeat !== undefined && !validRepeat(shape.repeat)) problem('Invalid radial repeat')
  if (!['rectangle','circle','polygon','star','path'].includes(shape?.type) ||
      (shape.type === 'star' ? !validStar(shape) : shape.starPoints !== undefined || shape.tipAngle !== undefined) ||
      ![shape.width,shape.height].every(n => Number.isFinite(n) && n > 0) ||
      !['fill','stroke','strokeWidth'].every(key => validShapeProperty(key,shape[key])) ||
      (shape.radius !== undefined && !validShapeProperty('radius',shape.radius)) ||
      ((shape.type === 'polygon' || shape.sides !== undefined) && !validShapeProperty('sides',shape.sides)) ||
      (shape.type === 'path' ? !validClosedPath(shape.points) : shape.points !== undefined)) problem('Invalid shape')
}

export function draft({edits, redo = [], redoBatchSize}) {
  if (!Array.isArray(edits) || !Array.isArray(redo)) problem('Expected a list of edits')
  if (redoBatchSize !== undefined && (edits.length || !Number.isSafeInteger(redoBatchSize) ||
      redoBatchSize < 1 || redoBatchSize > redo.length)) problem('Invalid redo batch size')
  // The last redo entry is replayed first, possibly restoring the line itself.
  const lines = new Map()
  const shapes = new Map()
  const copies = new Map()
  function isShape(target) {
    if (shapes.get(target.selector)?.route === target.route) return true
    // Duplicating a group rewrites descendant IDs to <copy ID>-<index>.
    const parent = /^(#visual-edit-[a-f0-9-]{36})-\d+$/.exec(target.selector)?.[1]
    return parent && copies.get(parent) === target.route && !!target.shape
  }
  for (const edit of [...edits, ...redo.toReversed()]) {
    const {target, change, viewport, scope, device} = edit || {}
    if (typeof edit?.id !== 'string' || !target?.selector || typeof target.selector !== 'string' ||
      (edit.group !== undefined && (typeof edit.group !== 'string' || !edit.group)) ||
      typeof target.route !== 'string' || !target.route.startsWith('/') ||
      !(viewport?.width > 0 && viewport?.height > 0) ||
      !['instance', 'page', 'all'].includes(scope) ||
      !['adaptive', 'mobile', 'tablet', 'desktop'].includes(device)) problem('Invalid edit target or scope')
    switch (change?.kind) {
      case 'duplicate':
        generated(edit.id, target)
        if (!reference(change.source, target) || change.source.tag !== target.tag ||
          ['html','head','body','script','iframe','object','embed','style','link','meta','base'].includes(target.tag) ||
          !Number.isFinite(change.dx) || !Number.isFinite(change.dy)) problem('Invalid duplicate')
        copies.set(target.selector, target.route)
        if (isShape(change.source)) shapes.set(target.selector, {
          route:target.route, type:shapes.get(change.source.selector)?.type ?? change.source.shape?.type
        })
        if (lines.get(change.source.selector) === target.route) lines.set(target.selector, target.route)
        break
      case 'wrap':
        generated(edit.id, target)
        if (target.tag !== 'div' || !['group','row','column'].includes(change.layout) ||
          !Number.isFinite(change.gap) || change.gap < 0 || !Array.isArray(change.members) || !change.members.length ||
          !change.members.every(item => reference(item, target) && !['html','head','body'].includes(item.tag)) ||
          new Set(change.members.map(item => item.selector)).size !== change.members.length) problem('Invalid frame members')
        break
      case 'ungroup':
        if (target.tag !== 'div' || !target.selector.startsWith('#visual-edit-')) problem('Invalid group')
        break
      case 'visibility':
        if (typeof change.hidden !== 'boolean' || ['html','head','body'].includes(target.tag)) problem('Invalid visibility')
        break
      case 'delete':
        if (!target.tag || ['html', 'head', 'body'].includes(target.tag)) problem('Invalid deletion target')
        break
      case 'insert':
        validateInsert(edit)
        if (change.content.kind === 'shape') shapes.set(target.selector, {route:target.route, type:change.content.shape.type})
        if (change.content.kind === 'line') lines.set(target.selector, target.route)
        break
      case 'repeat':
        if (target.tag !== 'span' || !isShape(target)) problem('Invalid shape target')
        if (change.repeat !== null && !validRepeat(change.repeat)) problem('Invalid radial repeat')
        break
      case 'shape':
      case 'shape-path':
        if (target.tag !== 'span' || !isShape(target)) problem('Invalid shape target')
        if (change.kind === 'shape-path') {
          if (!validClosedPath(change.points)) problem('Invalid shape points')
        } else if (!change.properties || !Object.keys(change.properties).length ||
            !Object.entries(change.properties).every(([key,value]) => validShapeProperty(key,value))) {
          problem('Invalid shape properties')
        } else if (change.properties.starPoints !== undefined || change.properties.tipAngle !== undefined) {
          const type = shapes.get(target.selector)?.type ?? target.shape?.type
          if (type !== 'star' || !validStar(change.properties)) problem('Invalid shape tip angle or point count')
        }
        break
      case 'path':
        if (target.tag !== 'span' || lines.get(target.selector) !== target.route) problem('Invalid line target')
        if (!Number.isFinite(change.width) || change.width <= 0) problem('Invalid line width')
        if (!Array.isArray(change.points) || change.points.length < 2 ||
            !change.points.every(validAnchor)) problem('Invalid line points')
        break
      case 'text-path':
        if (change.path !== null && !validTextPath(change.path)) problem('Invalid text path')
        break
      case 'rich-text':
        if (!validRuns(change.runs)) problem('Invalid formatted text')
        break
      case 'text':
      case 'note':
        if (typeof change.text !== 'string') problem('Invalid text')
        break
      case 'image':
        validateImage(change.src)
        break
      case 'style':
        if (!change.styles || typeof change.styles !== 'object' ||
          !Object.values(change.styles).every(s => typeof s === 'string')) problem('Invalid styles')
        if (change.fontFiles !== undefined && (!change.styles['font-family'] || !Array.isArray(change.fontFiles) ||
          !change.fontFiles.every(validFontFile))) problem('Invalid project font')
        break
      case 'move':
        if (typeof change.anchor !== 'string' || !['before', 'after', 'inside'].includes(change.position)) problem('Invalid move')
        break
      case 'layer':
        if (!['front', 'back'].includes(change.direction)) problem('Invalid layer direction')
        break
      default: problem('Unknown edit type')
    }
  }
  return {edits, redo, redoBatchSize}
}

// Keep replayable data URLs in the private draft. The immutable agent copy
// references local binary assets, so long payloads never swamp the conversation.
export function submit(files, cwd, targetUrl, edits) {
  if (!edits.length) problem('Nothing to apply')
  const id = randomBytes(8).toString('hex')
  const dir = join(files.dir, id)
  mkdirSync(dir, {mode: 0o700})
  const batch = {id, cwd, targetUrl, createdAt:new Date().toISOString(), edits}
  const assets = new Map()
  const data = JSON.stringify(batch, (_key, value) => {
    if (typeof value !== 'string' || !value.startsWith('data:')) return value
    const image = raster.exec(value)
    if (!image) return value.length > 2048 ? '[embedded data omitted]' : value
    if (!assets.has(value)) {
      const path = join(dir, 'image-' + (assets.size + 1) + '.' + image[1].toLowerCase())
      writeFileSync(path, Buffer.from(value.slice(image[0].length), 'base64'), {mode: 0o600, flag:'wx'})
      assets.set(value, path)
    }
    return assets.get(value)
  })
  writeFileSync(files.batch(id), data, {mode:0o600, flag:'wx'})
  return id
}
