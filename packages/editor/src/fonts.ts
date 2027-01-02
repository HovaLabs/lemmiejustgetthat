import {createContext} from 'react'
import type {Change, Device, Edit, FontFile, FontSample, FromBridge, PageFont, Target, ToBridge} from '../../protocol'
import {fontBytes, request} from './session'

export type FontChoice = {
  family:string
  source:'Project' | 'Installed' | 'Generic' | 'Custom'
  files?:FontFile[]
}

const genericFamilies = ['system-ui','sans-serif','serif','monospace','cursive','fantasy','ui-sans-serif',
  'ui-serif','ui-monospace','ui-rounded','emoji','math','fangsong']

// Computed stacks can contain quoted commas and escaped quotes.
function stackEntries(stack:string) {
  return stack.match(/(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[^'",])+/g)?.map(part => part.trim()) ?? []
}
const unquote = (name:string) => name.replace(/^(['"])(.*)\1$/, '$2').replace(/\\(.)/g, '$1')
export const primaryFont = (stack:string) => unquote(stackEntries(stack)[0] ?? '')
export const cssFamily = (family:string) => '"' + family.replace(/["\\]/g, '\\$&') + '"'
const key = (name:string) => name.trim().toLowerCase()

export function fontChange(choice:FontChoice, target:Target, edits:Edit[], device:Device):Change | undefined {
  const {source, family} = choice
  const stack = target.styles['font-family'] ?? ''
  const current = (size:Device) => edits.findLast(edit => edit.device === size && edit.target.route === target.route &&
    edit.target.selector === target.selector && edit.change.kind === 'style' && edit.change.styles['font-family'])?.change
  const previous = current(device) ?? current('adaptive')
  const assets = previous?.kind === 'style' ? previous.fontFiles : undefined
  if (source === 'Custom' && family === stack) return
  if (source !== 'Custom' && key(family) === key(primaryFont(stack)) && (!choice.files || assets)) return
  let value = family
  let files = choice.files
  if (source === 'Project') value = cssFamily(family)
  if (source === 'Installed') {
    const fallbacks = stackEntries(stack).filter(name => key(unquote(name)) !== key(family))
    value = [cssFamily(family), ...fallbacks].join(', ')
  }
  // Keep a previously selected project asset available when the new stack
  // still references it, including after reloading a draft.
  if (assets && (source === 'Installed' || source === 'Custom')) {
    const names = new Set(stackEntries(value).map(name => key(unquote(name))))
    files = assets.filter(file => names.has(key(file.family)))
  }
  return {kind:'style', styles:{'font-family':value}, ...(files?.length && {fontFiles:files})}
}

export function choices(page:PageFont[], files:FontFile[], local:string[]) {
  const options = new Map<string,FontChoice>()
  const paths = new Set(files.map(file => file.path))
  const registered = new Set<string>()
  for (const {family,sources} of page) {
    options.set(key(family), {source:'Project', family})
    for (const path of sources) {
      // A dev server may serve an app's public/ directory at the URL root.
      const exact = path.slice(1)
      if (paths.has(exact)) registered.add(exact)
      else {
        const matches = files.filter(file => file.path.endsWith(path))
        if (matches.length === 1) registered.add(matches[0].path)
      }
    }
  }
  for (const file of files) {
    // Prefer the website's CSS name, which can differ from the font's metadata.
    if (registered.has(file.path)) continue
    const id = key(file.family)
    const item = options.get(id)
    if (item) item.files?.push(file)
    else options.set(id, {source:'Project',family:file.family,files:[file]})
  }
  const result = [...options.values()].sort((a,b) => a.family.localeCompare(b.family))
  for (const family of local) {
    if (!options.has(key(family))) result.push({source:'Installed', family})
  }
  for (const family of genericFamilies) result.push({source:'Generic', family})
  return result
}

type LocalWindow = Window & {queryLocalFonts?:() => Promise<{family:string}[]>}
export const browserFonts = typeof (window as LocalWindow).queryLocalFonts === 'function'
let installed:string[] | undefined
export const installedFonts = () => installed
export async function enableFonts() {
  // Only enumerate on a user gesture. Never bypass a browser denial with an OS scan.
  const names = browserFonts ? (await (window as LocalWindow).queryLocalFonts!()).map(face => face.family)
    : await request<string[]>('local-fonts', {})
  const unique = new Map(names.map(name => [key(name),name.trim()]))
  unique.delete('')
  installed = [...unique.values()].sort((a,b) => a.localeCompare(b))
  return installed
}

type FontReply = Extract<FromBridge,{type:'fonts' | 'font-sample'}>
export function createFontBridge(post:(message:ToBridge) => void, notify:(message:string) => void) {
  const pending = new Map<string,(reply:FontReply) => void>()
  function ask<T extends FontReply['type']>(type:T, send:(id:string) => void) {
    return new Promise<Extract<FontReply,{type:T}>>((resolve,reject) => {
      const id = crypto.randomUUID()
      const timer = window.setTimeout(() => {
        pending.delete(id)
        reject(Error('Font preview unavailable'))
      }, 10000)
      pending.set(id, reply => {
        if (reply.type !== type) return
        clearTimeout(timer)
        pending.delete(id)
        resolve(reply as Extract<FontReply,{type:T}>)
      })
      send(id)
    })
  }
  let sent = new Set<string>()
  return {
    receive(reply:FontReply) { pending.get(reply.id)?.(reply) },
    page:() => ask('fonts', id => post({type:'request-fonts',id})),
    async sample(family:string, {sample,weight,style}:FontSample) {
      const {image} = await ask('font-sample', id => post({type:'font-sample',id,family,sample,weight,style}))
      return image.startsWith('data:image/png;base64,') ? image : ''
    },
    // A new document needs its own FontFaces even when the draft hasn't changed.
    ready() { sent = new Set() },
    replay(edits:Edit[], route:string) {
      const current = sent
      for (const {target,change} of edits) {
        if (target.route !== route || change.kind !== 'style' || !change.fontFiles) continue
        for (const file of change.fontFiles) {
          if (sent.has(file.path)) continue
          sent.add(file.path)
          fontBytes(file.path).then(bytes => {
            if (sent === current) post({type:'font-assets',files:[{...file,bytes}]})
          }).catch(() => {
            if (sent === current) notify('Could not load project font: ' + file.family)
          })
        }
      }
    },
  }
}

export const FontContext = createContext<{
  bridge:ReturnType<typeof createFontBridge>
  choose:(choice:FontChoice) => void
} | null>(null)
