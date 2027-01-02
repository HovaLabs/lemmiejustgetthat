import type { Edit, FontFile, FontSample, PageFont } from '../protocol'
import type { Editable } from './preview'

// The page and the editor are separate documents. Only this document knows
// about the site's linked stylesheets, unicode ranges and JS-created faces.
const draftFaces = new WeakSet<FontFace>()

function pageFamilies() {
  const families = new Map<string, PageFont>()
  for (const face of document.fonts) {
    if (draftFaces.has(face)) continue
    const key = face.family.toLowerCase()
    if (!families.has(key)) families.set(key, {family:face.family, sources:[]})
  }

  // Match a disk asset to its CSS alias when we can read the rule. Hosted
  // fonts in opaque stylesheets are still listed by document.fonts above.
  function collect(source: CSSStyleSheet | CSSGroupingRule) {
    let rules: CSSRuleList
    try { rules = source.cssRules } catch { return }
    for (const rule of rules) {
      if (rule instanceof CSSFontFaceRule) {
        const name = rule.style.fontFamily.replace(/^(['"])(.*)\1$/, '$2').replace(/\\(["'\\])/g,'$1')
        const entry = families.get(name.toLowerCase())
        if (!entry) continue
        const src = rule.style.getPropertyValue('src')
        for (const match of src.matchAll(/url\(\s*(?:"((?:\\.|[^"\\])*)"|'((?:\\.|[^'\\])*)'|([^)]*))\s*\)/gi)) {
          try {
            const path = (match[1] ?? match[2] ?? match[3]).replace(/\\(["'\\])/g,'$1')
            const url = new URL(path, rule.parentStyleSheet?.href ?? document.baseURI)
            if (url.origin !== location.origin || !/^https?:$/.test(url.protocol)) continue
            const pathname = decodeURIComponent(url.pathname)
            if (!entry.sources.includes(pathname)) entry.sources.push(pathname)
          } catch { /* Ignore malformed source URLs. */ }
        }
      } else if (rule instanceof CSSImportRule && rule.styleSheet) collect(rule.styleSheet)
      else if ('cssRules' in rule && !(rule instanceof CSSKeyframesRule)) collect(rule as CSSGroupingRule)
    }
  }
  for (const sheet of [...document.styleSheets, ...(document.adoptedStyleSheets ?? [])]) collect(sheet)
  return [...families.values()]
}

export function fontInfo(selection: Editable[]) {
  const css = getComputedStyle(selection.at(-1) ?? document.documentElement)
  // Copy editing deliberately targets a single text node. Samples may also
  // include nested formatting and breaks without changing any markup.
  const text = selection.map(node => node instanceof HTMLElement ? node.innerText : node.textContent)
    .join(' ').trim().replace(/\s+/g,' ')
  const sample = Array.from(text.slice(0, 242)).slice(0, 120).join('') || 'The quick brown fox'
  return {families:pageFamilies(), sample, weight:css.fontWeight, style:css.fontStyle}
}

export async function fontSample({family, sample, weight, style}: FontSample & {family:string}) {
  const font = style + ' ' + weight + ' 21px ' + JSON.stringify(family)
  try {
    if (!(await document.fonts.load(font, sample)).length) return ''
    const canvas = document.createElement('canvas')
    canvas.width = 640
    canvas.height = 64
    const ctx = canvas.getContext('2d')
    if (!ctx) return ''
    ctx.scale(2, 2)
    ctx.font = font
    ctx.fillStyle = '#141513'
    ctx.textBaseline = 'middle'
    ctx.textAlign = 'left'
    if (ctx.measureText(sample).width > 318) {
      const letters = Array.from(sample)
      let start = 0, end = letters.length
      while (end - start > 1) {
        const mid = Math.floor((start + end) / 2)
        if (ctx.measureText(letters.slice(0, mid).join('') + '…').width <= 318) start = mid
        else end = mid
      }
      sample = letters.slice(0, start).join('') + '…'
    }
    ctx.fillText(sample, 1, 16)
    return canvas.toDataURL()
  } catch {
    return '' // An unavailable web font should never show a fallback as its sample.
  }
}

// Bytes arrive separately from edits and stay in this frame for redo. The
// active route and breakpoint determine which faces belong in the document.
export function draftFonts() {
  const faces = new Map<string, FontFace>()
  let active = new Set<string>()
  function attach(path: string, face: FontFace) {
    if (!active.has(path)) document.fonts.delete(face)
    else if (face.status === 'loaded' && !document.fonts.has(face)) {
      if ([...document.fonts].some(other => !draftFaces.has(other) &&
        other.family.toLowerCase() === face.family.toLowerCase())) return
      document.fonts.add(face)
    }
  }
  return {
    sync(edits: Edit[]) {
      const files = new Map<string, FontFile[]>()
      for (const {target, change} of edits) {
        if (change.kind === 'style' && 'font-family' in change.styles) {
          files.set(target.selector, change.fontFiles ?? [])
        }
      }
      active = new Set([...files.values()].flat().map(file => file.path))
      for (const [path, face] of faces) attach(path, face)
    },
    async add({path,family,weight,style,bytes}: FontFile & {bytes:ArrayBuffer}) {
      if (faces.has(path)) return
      const face = new FontFace(family, bytes, {weight, style})
      draftFaces.add(face)
      faces.set(path, face)
      await face.loaded
      attach(path, face)
    },
  }
}
