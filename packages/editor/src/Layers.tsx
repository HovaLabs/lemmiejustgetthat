import {useEffect, useMemo, useRef, useState, type DragEvent} from 'react'
import {IconButton} from '@astryxdesign/core/IconButton'
import {HStack} from '@astryxdesign/core/Layout'
import {useTreeFocus} from '@astryxdesign/core/hooks'
import {
  Box, Circle, PenTool, Pentagon, RectangleHorizontal, ChevronRight, ChevronsDownUp, ChevronsUpDown, Component, Eye, EyeOff, Frame, Group,
  Image, Link, Lock, LockOpen, MousePointerClick, Pencil, Search, Slash, Star, Type, X,
} from 'lucide-react'
import type {LayerNode, Target, ToBridge} from '../../protocol'
import './layers.css'

type Props = {
  layers: LayerNode[]
  targets: Target[]
  post: (message: ToBridge) => void
  close: () => void
}
type Position = 'before' | 'after' | 'inside'
type Branch = LayerNode & {children: Branch[]; depth: number; inheritedLock: boolean; inheritedHide: boolean}

function hierarchy(layers: LayerNode[]) {
  const nodes = new Map<string, Branch>()
  const roots: Branch[] = []
  for (const layer of layers) {
    const parent = layer.parent ? nodes.get(layer.parent) : undefined
    const row = {...layer, depth: parent ? parent.depth + 1 : 1, children: [],
      inheritedLock: !!(parent?.locked || parent?.inheritedLock),
      inheritedHide: !!(parent?.hidden || parent?.inheritedHide)}
    nodes.set(layer.selector, row)
    const siblings = parent?.children ?? roots
    siblings.push(row)
  }
  return {nodes, roots}
}

function iconFor({tag, source}: LayerNode) {
  if (tag === 'frame') return Frame
  if (tag === 'group') return Group
  if (tag === 'line') return Slash
  if (tag === 'rectangle') return RectangleHorizontal
  if (tag === 'circle') return Circle
  if (tag === 'polygon') return Pentagon
  if (tag === 'star') return Star
  if (tag === 'path') return PenTool
  if (tag === 'img' || tag === 'svg' || tag === 'video') return Image
  if (tag === 'a') return Link
  if (tag === 'button' || tag === 'input') return MousePointerClick
  if (/^(p|h[1-6]|span|strong|em|small|label|summary|blockquote)$/.test(tag)) return Type
  return source ? Component : Box
}

export function Layers({layers, targets, post, close}: Props) {
  const [query, setQuery] = useState('')
  const [folded, setFolded] = useState(new Set<string>())
  const [editing, setEditing] = useState('')
  const [focused, setFocused] = useState('')
  const [drop, setDrop] = useState<{selector:string; position:Position}>()
  const dragging = useRef('')
  const {nodes, roots} = useMemo(() => hierarchy(layers), [layers])
  const selected = new Set(targets.map(target => target.selector))
  const primary = targets.at(-1)?.selector
  const filter = query.trim().toLowerCase()

  // Keep the ancestors of search results visible so identically named layers
  // in different containers are easy to distinguish.
  const rows = useMemo(() => {
    const included = new Set<string>()
    if (filter) for (const node of nodes.values()) {
      if (![node.name, node.tag, node.source].some(value => value?.toLowerCase().includes(filter))) continue
      let row: Branch | undefined = node
      while (row && !included.has(row.selector)) {
        included.add(row.selector)
        row = row.parent ? nodes.get(row.parent) : undefined
      }
    }
    function flatten(children: Branch[]) {
      for (const row of children) {
        if (filter && !included.has(row.selector)) continue
        const branch = row.children.some(child => !filter || included.has(child.selector))
        const expanded = branch ? !!filter || !folded.has(row.selector) : undefined
        visible.push({row, expanded})
        if (expanded) flatten(row.children)
      }
    }
    const visible: {row:Branch; expanded?:boolean}[] = []
    flatten(roots)
    return visible
  }, [nodes, roots, folded, filter])

  function expand(key: string, open: boolean) {
    setFolded(current => {
      const next = new Set(current)
      if (open) next.delete(key)
      else next.add(key)
      return next
    })
  }
  function toggle(key: string) {
    if (!filter) expand(key, folded.has(key))
  }
  function select(key: string, shift = false) {
    const row = nodes.get(key)
    if (!row || row.locked || row.inheritedLock) return
    post({type:'layer-action', action:'select', selector:key, shift})
  }
  function hover(selector: string) {
    post({type:'layer-action', action:'hover', selector})
  }
  function move(selector:string, value:string, position:Position) {
    if (position === 'inside') expand(value, true)
    post({type:'layer-action', action:'move', selector, value, position})
  }
  function dropPosition(event:DragEvent, row:Branch): Position | undefined {
    if (!dragging.current || row.inheritedLock || row.locked) return
    for (let target: Branch | undefined = row; target; target = target.parent ? nodes.get(target.parent) : undefined) {
      if (target.selector === dragging.current) return
    }
    const bounds = event.currentTarget.getBoundingClientRect()
    const fraction = (event.clientY - bounds.top) / bounds.height
    if (row.container && fraction >= .25 && fraction <= .75) return 'inside'
    return fraction < .5 ? 'before' : 'after'
  }
  const {treeRef, handleKeyDown, focusFirst} = useTreeFocus({
    onToggleExpand: toggle, onActiveChange: id => setFocused(id || ''),
    onActivate: (_, key) => {
      if (key) select(key)
      return true
    },
  })
  const active = [focused, primary].find(id => id && rows.some(({row}) => row.selector === id)) ?? rows[0]?.row.selector
  const primaryRow = primary && nodes.get(primary)
  useEffect(() => {
    if (!primaryRow || !primary) return
    // Reveal a selection made on the canvas without stealing keyboard focus.
    setFolded(current => {
      const next = new Set(current)
      let ancestor = primaryRow.parent
      while (ancestor) {
        next.delete(ancestor)
        ancestor = nodes.get(ancestor)?.parent
      }
      return next.size === current.size ? current : next
    })
    if (!treeRef.current?.contains(document.activeElement)) setFocused(primary)
    const frame = requestAnimationFrame(() => {
      const items = treeRef.current?.querySelectorAll<HTMLElement>('[role=treeitem]') || []
      for (const item of items) if (item.dataset.treeId === primary) item.scrollIntoView({block:'nearest'})
    })
    return () => cancelAnimationFrame(frame)
  }, [primary, primaryRow, nodes, treeRef])
  useEffect(() => () => post({type:'layer-action', action:'hover', selector:''}), [post])

  const expandAll = folded.size > 0
  const foldLabel = expandAll ? 'Expand all layers' : 'Collapse all layers'
  return <aside className="layers" aria-label="Layers">
    <header>
      <h2>Layers</h2>
      <HStack gap={1}>
        <IconButton size="sm" label={foldLabel} tooltip={foldLabel} icon={expandAll ? <ChevronsUpDown size={15}/> : <ChevronsDownUp size={15}/>}
          isDisabled={!!filter || !layers.some(node => node.parent)}
          onClick={() => setFolded(expandAll ? new Set() : new Set(layers.flatMap(node => node.parent ?? [])))}/>
        <IconButton label="Close layers" icon={<X size={15}/>} size="sm" variant="ghost" onClick={close}/>
      </HStack>
    </header>
    <label className="layer-search">
      <Search size={15} aria-hidden="true"/>
      <input type="search" aria-label="Search layers" placeholder="Search layers" value={query}
        onChange={event => setQuery(event.target.value)}
        onKeyDown={event => {
          if (event.key === 'ArrowDown' || event.key === 'Enter') {
            event.preventDefault()
            focusFirst()
          } else if (event.key === 'Escape') {
            event.stopPropagation()
            if (query) setQuery('')
            else close()
          }
        }}/>
    </label>
    {!rows.length && <p className="layer-empty" role="status">{filter ? 'No matching layers' : 'No layers on this page'}</p>}
    <section ref={treeRef} role="tree" aria-label="Page layers" aria-multiselectable="true"
      onMouseLeave={() => hover('')} onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) hover('') }}
      onKeyDown={event => {
        const target = event.target as HTMLElement
        if (target.matches('input,button')) return
        const row = nodes.get(target.dataset.treeId || '')
        if (!row) return
        const key = row.selector
        if (event.key === 'Escape') {
          event.stopPropagation()
          close()
        } else if (event.key === 'F2' && !row.inheritedLock && !row.locked) {
          event.preventDefault()
          setEditing(key)
        } else if (event.key === ' ') {
          event.preventDefault()
          select(key, true)
        } else if (event.altKey && ['ArrowUp', 'ArrowDown'].includes(event.key) && !row.locked && !row.inheritedLock) {
          event.preventDefault()
          const siblings = (row.parent && nodes.get(row.parent)?.children) || roots
          const up = event.key === 'ArrowUp'
          const peer = siblings[siblings.indexOf(row) + (up ? -1 : 1)]
          if (peer) move(key, peer.selector, up ? 'before' : 'after')
        } else if ((event.key === 'Delete' || event.key === 'Backspace') && !selected.has(key)) {
          event.preventDefault()
          event.stopPropagation()
        } else handleKeyDown(event)
      }}>
      {rows.map(({row, expanded}) => {
        const {name, selector:key} = row
        const Icon = iconFor(row)
        const locked = row.locked || row.inheritedLock
        const hidden = row.hidden || row.inheritedHide
        const current = selected.has(key)
        const rename = editing === key
        const tab = key === active ? 0 : -1
        const title = [name, row.tag, row.source].filter(Boolean).join(' · ')
        return <article role="treeitem" data-tree-id={key} key={key} aria-label={name} aria-level={row.depth}
          aria-expanded={expanded} aria-selected={current} tabIndex={tab}
          className="layer-row" style={{paddingInlineStart: Math.min(row.depth - 1, 6) * .75 + 'rem'}}
          data-hidden={hidden || undefined} data-locked={locked || undefined}
          data-drop={drop?.selector === key ? drop.position : undefined}
          onMouseEnter={() => hover(hidden || locked ? '' : key)}
          onFocus={event => {
            setFocused(key)
            if (event.currentTarget.matches(':focus-visible')) hover(hidden || locked ? '' : key)
          }}
          onClick={event => {
            if ((event.target as HTMLElement).closest('button,input')) return
            event.currentTarget.focus({preventScroll:true})
            select(key, event.shiftKey || event.metaKey || event.ctrlKey)
          }}
          onDoubleClick={event => {
            if (!locked && !(event.target as HTMLElement).closest('button,input')) setEditing(key)
          }}
          draggable={!locked && !rename}
          onDragStart={event => {
            if ((event.target as HTMLElement).closest('input,button')) return event.preventDefault()
            dragging.current = key
            event.dataTransfer.setData('application/x-visual-edit-layer', 'move')
            event.dataTransfer.effectAllowed = 'move'
          }}
          onDragOver={event => {
            const position = dropPosition(event, row)
            if (!position) return setDrop(undefined)
            event.preventDefault()
            event.dataTransfer.dropEffect = 'move'
            if (drop?.selector !== key || drop.position !== position) setDrop({selector:key, position})
          }}
          onDragLeave={event => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDrop(undefined)
          }}
          onDrop={event => {
            event.preventDefault()
            const position = dropPosition(event, row)
            if (position) move(dragging.current, key, position)
            setDrop(undefined)
            dragging.current = ''
          }}
          onDragEnd={() => { dragging.current = ''; setDrop(undefined) }}>
          <button className="branch" tabIndex={-1} aria-hidden={expanded === undefined} disabled={expanded === undefined || !!filter}
            aria-label={(expanded ? 'Collapse ' : 'Expand ') + name} onClick={() => toggle(key)}>
            {expanded !== undefined && <ChevronRight size={13}/>}
          </button>
          <Icon size={15} aria-hidden="true"/>
          {rename ? <input aria-label="Layer name" defaultValue={name} autoFocus maxLength={80}
            onFocus={event => event.target.select()}
            onKeyDown={event => {
              event.stopPropagation()
              if (event.key === 'Escape' || event.key === 'Enter') {
                event.preventDefault()
                if (event.key === 'Escape') event.currentTarget.value = name
                event.currentTarget.closest<HTMLElement>('[role=treeitem]')?.focus()
              }
            }}
            onBlur={event => {
              const value = event.target.value.trim()
              if (value && value !== name) post({type:'layer-action', action:'rename', selector:key, value})
              setEditing('')
            }}/> : <>
            <b title={title}>{name}</b>
            <nav aria-label={name + ' actions'}>
              {!locked && <button tabIndex={tab} aria-label={'Rename ' + name} title="Rename · F2"
                onClick={() => setEditing(key)}><Pencil size={13}/></button>}
              <button tabIndex={tab} aria-label={(locked ? 'Unlock ' : 'Lock ') + name}
                disabled={row.inheritedLock} title={row.inheritedLock ? 'Parent locked' : locked ? 'Unlock' : 'Lock'}
                data-pinned={locked || undefined} onClick={() => post({type:'layer-action', action:'lock', selector:key})}>
                {locked ? <Lock size={13}/> : <LockOpen size={13}/>}
              </button>
              <button tabIndex={tab} aria-label={(hidden ? 'Show ' : 'Hide ') + name}
                disabled={locked || row.inheritedHide} title={row.inheritedHide ? 'Parent hidden' : hidden ? 'Show' : 'Hide'}
                data-pinned={hidden || undefined} onClick={() => post({type:'layer-action', action:'hide', selector:key})}>
                {hidden ? <EyeOff size={14}/> : <Eye size={14}/>}
              </button>
            </nav>
          </>}
        </article>
      })}
    </section>
    <small className="layer-hint">Drag to reorder · Double-click to rename</small>
  </aside>
}
