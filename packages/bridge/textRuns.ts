import type { TextRange, TextRun } from '../protocol'
import { validLink, validRuns } from '../richText.mjs'

type Marks = Omit<TextRange, 'start'|'end'>
type Source = Text | HTMLElement
type Undo = () => void
export interface Run { node: Source; text: string; ranges: TextRange[]; breaks?: number }
const formatted = new WeakMap<Element, TextRange[]>()
const splitLinks = new WeakMap<Element, string>()
export const inlineTextTags = 'span,strong,b,em,i,u,s,strike,a,small,mark,sub,sup,del,ins,code,kbd,cite,abbr,time,bdi,bdo,q'
const excluded = 'input,textarea,select,option,script,style,noscript,pre:has(code),[contenteditable],svg'

export function copyFormatting(source: Element, copy: Element) {
  if (formatted.has(source)) formatted.set(copy, formatted.get(source)!)
  if (splitLinks.has(source)) splitLinks.set(copy, splitLinks.get(source)!)
}

function read(node: Node): Run | null {
  if (node instanceof Text) return {node, text:node.data, ranges:[]}
  if (node instanceof HTMLElement && formatted.has(node)) {
    return {node, text:node.textContent ?? '', ranges:formatted.get(node)!}
  }
  return null
}

// The inspector edits a single direct run. Formatting wrappers represent the
// same run as the text they replaced, even if it contains several marks.
export function directRun(node: Element) {
  if (!(node instanceof HTMLElement) || node.closest(excluded)) return null
  const children = [...node.childNodes].map(read).filter((run): run is Run =>
    !!run && (run.text.trim().length > 0 || node.childNodes.length === 1))
  return children.length === 1 ? children[0] : null
}

function runsWithin(node: Element): Run[] | null {
  if (!(node instanceof HTMLElement) || node.closest(excluded)) return null
  const runs: Run[] = []
  let breaks = 0
  function visit(parent: Element): boolean {
    for (const child of parent.childNodes) {
      const run = read(child)
      if (run) {
        runs.push({...run, breaks})
        breaks = 0
      } else if (child instanceof HTMLBRElement) breaks++
      else if (child instanceof Element && (!child.matches(inlineTextTags) || child.matches(excluded) ||
          !child.checkVisibility({visibilityProperty:true}) || !visit(child))) return false
    }
    return true
  }
  if (visit(node) && runs.length) return runs
  const direct = directRun(node)
  return direct ? [direct] : null
}

export function textBlock(node: Element, point?: MouseEvent) {
  if (!(node instanceof HTMLElement)) return
  let root = node
  while (root.matches(inlineTextTags) && root.parentElement && !root.parentElement.matches('body,html')) {
    const parent = root.parentElement
    if (parent.matches('section,article,header,footer,nav,main') && !directRun(parent)) break
    if (/flex|grid/.test(getComputedStyle(parent).display)) break
    const runs = runsWithin(parent)
    if (!runs?.some(run => root.contains(run.node))) break
    root = parent
  }
  const sources = runsWithin(root)
  if (!sources) return
  const caret = point && document.caretPositionFromPoint?.(point.clientX,point.clientY)?.offsetNode
  const hit = caret ? sources.findIndex(run => run.node.contains(caret)) : -1
  const active = hit >= 0 ? hit : sources.findIndex(run => run.node.parentElement === node && !!run.text.trim())
  return {root, sources, active:Math.max(0, active)}
}

export function sourceLink(run: Run) {
  const parent = run.node.parentElement?.closest('a,[data-visual-link]')
  return parent ? splitLinks.get(parent) ?? parent.getAttribute('href') : undefined
}

function append(list: TextRange[], start:number, end:number, marks:Marks) {
  const {weight,color,underline,strike,href} = marks
  if (start >= end || [weight,color,underline,strike,href].every(value => value === undefined)) return
  const prev = list.at(-1)
  if (prev && prev.end === start && prev.weight === weight && prev.color === color &&
      prev.underline === underline && prev.strike === strike && prev.href === href) prev.end = end
  else list.push({start,end,weight,color,underline,strike,href})
}

export function segments(run: Pick<TextRun,'text'|'ranges'>, visit:(start:number, end:number, marks:Marks) => void) {
  let start = 0
  for (const range of run.ranges) {
    if (start < range.start) visit(start, range.start, {})
    visit(range.start, range.end, range)
    start = range.end
  }
  if (start < run.text.length) visit(start, run.text.length, {})
}

export function format(runs: TextRun[], start: number, end: number, patch: Marks | null) {
  let pos = 0
  return runs.map(run => {
    const from = start - pos, to = end - pos
    pos += run.text.length
    if (to <= 0 || from >= run.text.length) return run
    const ranges: TextRange[] = []
    segments(run, (a,b,marks) => {
      append(ranges, a, Math.min(b,from), marks)
      if (patch) append(ranges, Math.max(a,from), Math.min(b,to), {...marks, ...patch})
      append(ranges, Math.max(a,to), b, marks)
    })
    return {...run, ranges}
  })
}

// Match the unchanged prefix and suffix. A single input normally replaces a
// contiguous selection. The caret disambiguates insertions in repeated words.
export function replaceCopy(runs: TextRun[], text: string, caret?: number) {
  const before = runs.map(run => run.text).join('')
  if (text === before) return runs
  let from = 0, tail = 0
  while (from < Math.min(before.length, text.length, caret ?? Infinity) && before[from] === text[from]) from++
  while (tail < Math.min(before.length, text.length) - from && before.at(-1-tail) === text.at(-1-tail)) tail++
  // A changed emoji can share one surrogate with its replacement.
  if (from && /[\ud800-\udbff]/.test(text[from-1])) from--
  if (tail && /[\udc00-\udfff]/.test(text[text.length-tail])) tail--
  const to = before.length - tail
  const inserted = text.slice(from, text.length - tail)
  let pos = 0, placed = false
  return runs.map((run,index) => {
    const a = from - pos, b = to - pos
    pos += run.text.length
    if (a > run.text.length || b < 0) return run
    const start = Math.max(0,a), end = Math.min(run.text.length, b)
    const add = !placed && (a < run.text.length || index === runs.length-1 || from === to)
    placed ||= add
    const value = add ? inserted : ''
    const delta = start + value.length - end
    const ranges: TextRange[] = []
    let matched = 0
    for (const range of run.ranges) {
      append(ranges, range.start, Math.min(start,range.end), range)
      // The inspector can change words on both sides of styled copy in a
      // single save. Preserve unchanged marked phrases inside that replacement.
      if (start <= range.start && end >= range.end && (start < range.start || end > range.end)) {
        const phrase = run.text.slice(range.start,range.end)
        const at = value.indexOf(phrase,matched)
        if (at >= 0) {
          matched = at + phrase.length
          append(ranges,start+at,start+matched,range)
        }
      }
      if (range.start <= start && start < range.end && end <= range.end &&
          (start > range.start || end > start)) append(ranges, start, start + value.length, range)
      append(ranges, Math.max(end,range.start) + delta, range.end + delta, range)
    }
    return {...run, text:run.text.slice(0,start) + value + run.text.slice(end), ranges}
  })
}

export function renderRun(container: HTMLElement, run: TextRun, editing = false, inherited?: string, original?: HTMLAnchorElement) {
  let anchor: HTMLAnchorElement | undefined
  segments(run, (from,to,marks) => {
    const link = marks.href === undefined ? inherited : marks.href
    if (!editing && link && validLink(link)) {
      if (anchor?.getAttribute('href') !== link) {
        anchor = original && original.getAttribute('href') === link ? original : document.createElement('a')
        if (anchor === original) original = undefined
        anchor.setAttribute('href', link)
        container.append(anchor)
      }
    } else anchor = undefined
    const {weight,color,underline,strike} = marks
    const value = run.text.slice(from,to)
    const target = anchor ?? container
    if (!weight && !color && underline === undefined && strike === undefined && !(editing && link)) {
      target.append(value)
      return
    }
    const el = document.createElement('span')
    el.style.setProperty('all','unset','important')
    if (weight) el.style.setProperty('font-weight', String(weight),'important')
    if (color) el.style.setProperty('color', color,'important')
    if (underline !== undefined || strike !== undefined || (editing && link)) {
      const lines = [underline ?? (editing && link) ? 'underline' : '', strike ? 'line-through' : '']
      el.style.setProperty('text-decoration-line',lines.join(' ').trim() || 'none','important')
    }
    el.textContent = value
    target.append(el)
  })
}

function applyRun(source: Run, run: TextRun, undo: Undo[], parentLink?: string, original?: HTMLAnchorElement) {
  const {node} = source
  if (node instanceof Text && !run.ranges.length && !parentLink) {
    const before = node.data
    if (before !== run.text) {
      node.data = run.text
      undo.push(() => { if (node.data === run.text) node.data = before })
    }
    return
  }
  const wrapper = document.createElement('span')
  wrapper.setAttribute('data-visual-run','')
  wrapper.style.setProperty('all','unset','important')
  formatted.set(wrapper,run.ranges)
  // An intact source link already supplies navigation. Do not nest anchors.
  const nested = node.parentElement?.closest('a')
  renderRun(wrapper, nested ? {...run, ranges:run.ranges.map(mark => ({...mark,href:undefined}))} : run,
    false, parentLink, original)
  node.replaceWith(wrapper)
  undo.push(() => wrapper.replaceWith(node))
}

export function replayText(node: Element, runs: TextRun[], undo: Undo[], direct = false) {
  const one = direct && directRun(node)
  const sources = one ? [one] : runsWithin(node)
  if (!sources || sources.length !== runs.length || !validRuns(runs) ||
      sources.some((source,i) => source.text !== runs[i].before)) return false
  const links = new Map<HTMLAnchorElement, number[]>()
  for (const [i,source] of sources.entries()) {
    const link = source.node.parentElement?.closest('a')
    if (link) {
      const indices = links.get(link) ?? []
      indices.push(i)
      links.set(link,indices)
    }
  }
  const originals = new Map<Element,HTMLAnchorElement>()
  for (const [link,indices] of links) {
    if (!indices.some(i => runs[i].ranges.some(mark => mark.href !== undefined))) continue
    const old = link.getAttribute('href')
    const destinations = new Set<string|null>()
    for (const i of indices) segments(runs[i], (_a,_b,mark) =>
      destinations.add(mark.href === undefined ? old : mark.href))
    if (destinations.size === 1) {
      const [href] = destinations
      if (href) link.setAttribute('href',href)
      else link.removeAttribute('href')
      undo.push(() => { if (old === null) link.removeAttribute('href'); else link.setAttribute('href',old) })
    } else {
      // A partial change splits the link around the selected words. Move the
      // original inline subtree and retain the original anchor on the first
      // unchanged segment, with its ID and application listeners.
      const holder = document.createElement('span')
      holder.setAttribute('data-visual-link','')
      splitLinks.set(holder, old ?? '')
      link.replaceWith(holder)
      holder.append(...link.childNodes)
      originals.set(holder,link)
      undo.push(() => {
        link.replaceChildren(...holder.childNodes)
        holder.replaceWith(link)
      })
    }
  }
  for (const [i,source] of sources.entries()) {
    const holder = source.node.parentElement?.closest('[data-visual-link]')
    const old = holder && splitLinks.get(holder)
    const original = holder && originals.get(holder)
    applyRun(source,runs[i],undo,old || undefined,original || undefined)
    if (holder && original?.isConnected) originals.delete(holder)
  }
  return true
}
