import type { Change, FromBridge, Target, ToBridge } from '../protocol'
import { readLayers } from './layers'
import { type Editable, type preview } from './preview'
import { canContain } from './structure'
import { inspect, route, selector } from './target'

type Row = Extract<ToBridge,{type:'layer-action'}>
type Metadata = {name?:string;locked?:boolean;hidden?:boolean}

export function layerController(
  draft: ReturnType<typeof preview>,
  post: (message:FromBridge) => void,
  commit: (target:Target, change:Change) => void,
  select: (node:Editable, shift:boolean) => void,
  hover: (node:Editable|null) => void,
  refresh: () => void,
) {
  let key = ''
  let meta = new Map<string, Metadata>()
  let nodes = new Map<string, Editable>()
  let last = ''
  function load() {
    const next = 'visual-edit:layers:' + route()
    if (key === next) return
    key = next
    last = ''
    meta = new Map()
    try { meta = new Map(JSON.parse(sessionStorage.getItem(key) || '[]')) } catch { /* Storage is optional. */ }
  }
  function locked(node: Element) {
    if (!meta.size) return false
    for (let el: Element|null = node; el && el !== document.body; el = el.parentElement) {
      if (meta.get(selector(el))?.locked) return true
    }
    return false
  }
  function update(show: boolean) {
    load()
    if (!show) {
      last = ''
      nodes.clear()
      return
    }
    const display = new Map(meta)
    for (const item of draft.hidden) {
      const id = selector(item)
      display.set(id, {...display.get(id), hidden:true})
    }
    const tree = readLayers(draft.isDeleted, display)
    nodes = tree.nodes
    const snapshot = JSON.stringify(tree.layers)
    if (snapshot === last) return
    last = snapshot
    post({type:'layers', layers:tree.layers})
  }
  function action({action,selector:id,value,position,shift}:Row) {
    const node = nodes.get(id)
    if (action === 'hover') return hover(node ?? null)
    if (!node?.isConnected || draft.isDeleted(node)) return
    if (action === 'lock' || action === 'rename') {
      const entry = meta.get(id) || {}
      if (action === 'lock') entry.locked = !entry.locked
      else entry.name = value?.trim().slice(0,100)
      if (!entry.locked && !entry.name) meta.delete(id)
      else meta.set(id,entry)
      try { sessionStorage.setItem(key,JSON.stringify([...meta])) } catch { /* Keep in memory. */ }
      update(true)
      refresh()
      return
    }
    if (locked(node)) return
    if (action === 'hide') return commit(inspect(node),{kind:'visibility',hidden:!draft.hidden.has(node)})
    if (action === 'select') {
      if (!node.getClientRects().length) return
      node.scrollIntoView({block:'nearest', inline:'nearest'})
      select(node,!!shift)
    }
    if (action === 'move' && value && position) {
      const anchor = nodes.get(value)
      if (!anchor?.isConnected || node.contains(anchor) || locked(anchor) ||
        (position === 'inside' && !canContain(anchor))) return
      commit(inspect(node),{kind:'move',anchor:value,position})
    }
  }
  return {action, update, locked, load}
}
