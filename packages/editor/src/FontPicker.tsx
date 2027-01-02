import {useCallback, useContext, useEffect, useId, useMemo, useRef, useState} from 'react'
import {BottomSheet} from '@astryxdesign/core/BottomSheet'
import {Button} from '@astryxdesign/core/Button'
import {IconButton} from '@astryxdesign/core/IconButton'
import {Popover} from '@astryxdesign/core/Popover'
import {useMediaQuery} from '@astryxdesign/core/hooks'
import {Check, Search, X} from 'lucide-react'
import type {FontFile, FontSample, PageFont} from '../../protocol'
import {browserFonts, choices, cssFamily, enableFonts, FontContext, type FontChoice, installedFonts, primaryFont} from './fonts'
import {fontBytes, request} from './session'
import './font.css'

type Props = {stack:string | null}
type Preview = {image?:string; alias?:string}
type Load = (item:FontChoice) => Promise<Preview>

// The page owns its web fonts. For loose project files, register a private
// family in the editor so even a name shared with the editor UI is safe.
function usePreviews(text:FontSample):Load {
  const {bridge} = useContext(FontContext)!
  const cache = useMemo(() => new Map<string,Promise<Preview>>(), [text])
  const faces = useRef(new Set<FontFace>())
  useEffect(() => () => {
    cache.clear()
    for (const face of faces.current) document.fonts.delete(face)
    faces.current.clear()
  }, [cache])
  return useCallback((item:FontChoice) => {
    const known = cache.get(item.family)
    if (known) return known
    async function render() {
      if (!item.files) return {image:await bridge.sample(item.family,text)}
      const alias = 'sample-' + crypto.randomUUID()
      const results = await Promise.allSettled(item.files.map(async file => {
        const face = new FontFace(alias, await fontBytes(file.path), {weight:file.weight,style:file.style})
        return face.load()
      }))
      if (cache.has(item.family)) {
        for (const result of results) {
          if (result.status !== 'fulfilled') continue
          faces.current.add(result.value)
          document.fonts.add(result.value)
        }
      }
      return results.some(r => r.status === 'fulfilled') ? {alias} : {}
    }
    const promise = render().catch(() => ({}))
    cache.set(item.family,promise)
    return promise
  }, [cache,bridge,text])
}

function ProjectSample({item, text, load}:{item:FontChoice; text:FontSample; load:Load}) {
  const row = useRef<HTMLSpanElement>(null)
  const [preview, setPreview] = useState<Preview>()
  useEffect(() => {
    let active = true
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return
      observer.disconnect()
      load(item).then(value => { if (active) setPreview(value) })
    })
    observer.observe(row.current!)
    return () => { active = false; observer.disconnect() }
  }, [item, load])
  return <span ref={row} className="font-sample" style={{fontWeight:text.weight,fontStyle:text.style,fontFamily:preview?.alias}}>
    {preview?.image ? <img src={preview.image} alt={text.sample}/> : preview?.alias ? text.sample :
      <small>{preview ? 'Preview unavailable' : 'Loading preview…'}</small>}
  </span>
}

const emptySample = {sample:'The quick brown fox',weight:'400',style:'normal'}

function FontOptions({stack, close, compact}:Props & {close:() => void; compact:boolean}) {
  const {bridge,choose} = useContext(FontContext)!
  const [page,setPage] = useState<(FontSample & {families:PageFont[]})>()
  const [files,setFiles] = useState<FontFile[]>()
  const [local,setLocal] = useState(installedFonts)
  const [busy,setBusy] = useState(false)
  const [problem,setProblem] = useState('')
  const [query,setQuery] = useState('')
  const [custom,setCustom] = useState(stack ?? '')
  const [active,setActive] = useState(-1)
  const list = useRef<HTMLDivElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const id = useId()
  const primary = primaryFont(stack ?? '').toLowerCase()
  const text = page ?? emptySample
  const load = usePreviews(text)
  useEffect(() => {
    let live = true
    bridge.page().then(data => { if (live) setPage(data) }).catch(() => {
      if (live) { setPage({...emptySample, families:[]}); setProblem('Page fonts unavailable.') }
    })
    request<FontFile[]>('fonts').then(data => { if (live) setFiles(data) }).catch(() => {
      if (live) { setFiles([]); setProblem('Project files unavailable.') }
    })
    return () => { live = false }
  }, [bridge])

  async function enable() {
    setBusy(true)
    setProblem('')
    try {
      const names = await enableFonts()
      setLocal(names)
      if (!compact) search.current?.focus()
    } catch (error) {
      setProblem(error instanceof DOMException && error.name === 'NotAllowedError'
        ? 'Local fonts blocked. Check site permissions to allow access.'
        : 'Could not list installed fonts. You can still enter a family below.')
    } finally { setBusy(false) }
  }
  const families = useMemo(() => choices(page?.families ?? [], page ? files ?? [] : [], local ?? []), [page,files,local])
  const filter = query.trim().toLowerCase()
  const visible = useMemo(() => families.filter(item => item.family.toLowerCase().includes(filter)),[families,filter])
  const valid = !!custom.trim() && CSS.supports('font-family',custom.trim())
  function select(item:FontChoice) {
    choose(item)
    close()
  }
  function highlight(index:number) {
    setActive(index)
    document.getElementById(id + index)?.scrollIntoView({block:'nearest'})
  }
  return <section className="font-menu" onInput={event => event.stopPropagation()}
    onKeyDown={event => {
      event.stopPropagation()
      if (event.key === 'Escape') { event.preventDefault(); close() }
    }}>
    <div className="font-heading">
      <strong>Font family</strong>
      {!local && <Button label={busy ? 'Loading fonts…' : browserFonts ? 'Enable local fonts' : 'Scan installed fonts'}
        size="sm" variant="secondary" isDisabled={busy} onClick={enable}/>}
      <IconButton label="Close fonts" size="sm" variant="ghost" icon={<X size={15}/>} onClick={close}/>
    </div>
    <label className="font-search">
      <Search size={15} aria-hidden="true"/>
      <input ref={search} type="search" role="combobox" autoFocus={!compact} aria-label="Search fonts" placeholder="Search fonts"
        aria-controls={id} aria-expanded="true" aria-autocomplete="list"
        aria-activedescendant={visible[active] ? id + active : undefined} value={query}
        onChange={event => {
          setQuery(event.target.value)
          setActive(event.target.value.trim() ? 0 : -1)
          if (list.current) list.current.scrollTop = 0
        }}
        onKeyDown={event => {
          if (!visible.length || event.nativeEvent.isComposing) return
          if (event.key === 'ArrowDown') highlight((active + 1) % visible.length)
          else if (event.key === 'ArrowUp') highlight((active <= 0 ? visible.length : active) - 1)
          else if (event.key === 'Enter' && visible[active]) select(visible[active])
          else return
          event.preventDefault()
        }}/>
    </label>
    {(problem || local?.length === 0) && <p role="status">{problem || 'No installed fonts available.'}</p>}
    <div className="font-list" id={id} ref={list} role="listbox" aria-label="Font families">
      {visible.map((item,i) => {
        const {source,family} = item
        const selected = family.toLowerCase() === primary
        return <div key={source + family} role="presentation">
          {source !== visible[i-1]?.source && <div className="font-group" role="presentation">
            {source === 'Generic' ? 'Generic families' : source + ' fonts'}
          </div>}
          <div role="option" aria-label={family} aria-description={source + ' font'} aria-selected={selected} id={id + i} title={family}
            data-active={i === active || undefined} onMouseDown={event => event.preventDefault()} onClick={() => select(item)}>
            <div className="font-name">
              <b>{family}</b>
              {source === 'Project' && <span>Project</span>}
              {selected && <Check size={16} aria-hidden="true"/>}
            </div>
            {source === 'Project' ? <ProjectSample item={item} text={text} load={load}/> :
              <span className="font-sample" style={{fontWeight:text.weight,fontStyle:text.style,
                fontFamily:source === 'Generic' ? family : cssFamily(family)}}>{text.sample}</span>}
          </div>
        </div>
      })}
      {!visible.length && <p role="status">{page && files ? 'No matching fonts.' : 'Loading fonts…'}</p>}
    </div>
    <form className="font-custom" onSubmit={event => {
      event.preventDefault()
      if (valid) select({source:'Custom',family:custom.trim()})
    }}>
      <label>Custom font family
        <input type="text" value={custom} placeholder="Family, fallback" aria-invalid={!!custom && !valid}
          onChange={event => setCustom(event.target.value)}/>
      </label>
      <Button type="submit" label="Apply font" size="sm" variant="secondary" isDisabled={!valid || custom === stack}/>
    </form>
  </section>
}

export function FontPicker({stack}:Props) {
  const [open,setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const compact = useMediaQuery('(max-width: 47rem)')
  const content = open && <FontOptions stack={stack} close={() => setOpen(false)} compact={compact}/>
  const button = <button ref={trigger} className="single-select" type="button" aria-label="Font family"
    aria-haspopup="dialog" aria-expanded={open} title={stack ?? 'Mixed'} onClick={compact ? () => setOpen(true) : undefined}>
    {stack === null ? 'Mixed' : primaryFont(stack) || 'Choose font'}
  </button>
  return <div className="font-field">
    <span>Font family</span>
    {compact ? <>
      {button}
      <BottomSheet label="Font family" isOpen={open} onOpenChange={setOpen} finalFocusRef={trigger} padding={0} height="hug">
        {content}
      </BottomSheet>
    </> : <Popover label="Font family" isOpen={open} onOpenChange={setOpen} placement="start" alignment="center"
      width="min(23rem, calc(100vw - 2rem))" padding={0} hasCloseButton={false} content={content}>
      {button}
    </Popover>}
  </div>
}
