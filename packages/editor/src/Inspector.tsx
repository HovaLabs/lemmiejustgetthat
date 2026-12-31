import { useEffect, useState, type ReactNode } from 'react'
import { Button } from '@astryxdesign/core/Button'
import { HStack, VStack } from '@astryxdesign/core/Layout'
import { CornerLeftUp, ImageUp, MessageSquarePlus, RotateCcw, Trash2 } from 'lucide-react'
import type { Change, Device, Edit, Scope, Target } from '../../protocol'
import { resizeBox } from '../../resize'
import { imageTypes, readImage } from './images'

type Commit = (change: Change) => void
type Properties = {
  target: Target
  edits: Edit[]
  commit: Commit
  reset: () => void
  selectParent: () => void
  report: (message: string) => void
  scope: Scope
  setScope: (scope: Scope) => void
  device: Device
  setDevice: (device: Device) => void
}

export function Select<T extends string>({label, values, value, onChange}: {
  label: string, values: Record<T, string>, value: T, onChange: (key: T) => void
}) {
  return <label>{label}
    <select aria-label={label} value={value} onChange={event => onChange(event.target.value as T)}>
      {Object.keys(values).map(k => <option key={k} value={k}>{values[k as T]}</option>)}
    </select>
  </label>
}

export function Field({label, value, save, type = 'text', min, max, placeholder, className}: {
  label: string, value: string, save: (value: string) => void, type?: 'text' | 'number' | 'area',
  min?: number, max?: number, placeholder?: string, className?: string
}) {
  const [draft, setDraft] = useState<string | null>(null)
  const input = {
    'aria-label': label,
    value: draft ?? value,
    placeholder,
    onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setDraft(event.target.value),
    onKeyDown(event: React.KeyboardEvent) {
      if (event.key === 'Escape') { event.preventDefault(); setDraft(null) }
      if (event.key === 'Enter' && (type !== 'area' || event.metaKey || event.ctrlKey)) {
        event.preventDefault()
        const field = event.currentTarget as HTMLElement
        field.blur()
      }
    },
    onBlur() {
      if (draft === null) return
      setDraft(null)
      if (draft === value) return
      if (type === 'number') {
        if (!draft || !Number.isFinite(+draft)) return
        save(String(Math.min(max ?? Infinity, Math.max(min ?? -Infinity, +draft))))
      } else if (type === 'area' || draft.trim()) {
        save(draft)
      }
    }
  }
  return <label className={className}>{label}
    {type === 'area' ? <textarea {...input} rows={3}/> : <input type={type} min={min} max={max} {...input}/>}
  </label>
}

function Group({label, children, collapsed}: {label: string, children: ReactNode, collapsed?: boolean}) {
  return <details className="properties" open={!collapsed}>
    <summary>{label}</summary>
    <VStack gap={3}>{children}</VStack>
  </details>
}

const matches = (a: Target, b: Target) => a.selector === b.selector && a.route === b.route
const rounded = (value: number) => Number.isFinite(value) ? String(Math.round(value * 100) / 100) : ''

function colorHex(value: string) {
  const parts = value.match(/^rgba?\((\d+), (\d+), (\d+)/)
  return parts ? '#' + parts.slice(1).map(s => (+s).toString(16).padStart(2, '0')).join('') : '#000000'
}

function ColorField({label, color, save}: {label: string, color: string, save: (color: string) => void}) {
  const [swatch, setSwatch] = useState<HTMLInputElement | null>(null)
  useEffect(() => {
    if (!swatch) return
    const commit = () => save(swatch.value)
    swatch.addEventListener('change', commit)
    return () => swatch.removeEventListener('change', commit)
  }, [swatch, save])
  const text = !color || color === 'rgba(0, 0, 0, 0)' ? 'transparent' : color.startsWith('rgb(') ? colorHex(color) : color
  return <section className="color">
    <input type="color" aria-label={label + ' picker'} ref={setSwatch} defaultValue={colorHex(color)} key={color}/>
    <Field label={label} value={text} save={v => {
      if (CSS.supports('color', v)) save(v)
    }}/>
  </section>
}

function ImageControl({target, commit, report}: Pick<Properties, 'target' | 'commit' | 'report'>) {
  const position = target.styles['object-position']?.split(' ') ?? []
  const style = (styles: Record<string, string>) => commit({kind: 'style', styles})
  async function upload(file?: File) {
    const image = await readImage(file, report)
    if (image) commit({kind: 'image', src: image.src, name: image.name})
  }
  return <Group label="Image">
    <label className="upload"><ImageUp size={16}/> Replace image
      <input type="file" accept={imageTypes}
        onChange={e => { void upload(e.target.files?.[0]); e.target.value = '' }} />
    </label>
    <Select label="Image fit" value={target.styles['object-fit'] || 'fill'}
      values={{cover:'Crop to fill', contain:'Contain', fill:'Stretch', none:'Original size', 'scale-down':'Scale down'}}
      onChange={value => style({'object-fit': value})}/>
    <HStack className="pair">
      {[0, 1].map(i => <Field key={i} label={i === 0 ? 'Crop X (%)' : 'Crop Y (%)'}
        type="number" value={rounded(parseFloat(position[i] || '50'))} min={0} max={100}
        save={v => style({'object-fit': 'cover', 'object-position': i === 0
          ? v + '% ' + (position[1] || '50%') : (position[0] || '50%') + ' ' + v + '%'})}/>)}
    </HStack>
  </Group>
}

export function Inspector({target, edits, commit, reset, selectParent, report, scope, setScope, device, setDevice}: Properties) {
  const s = target.styles
  const image = target.tag === 'img'
  const style = (styles: Record<string, string>) => commit({kind:'style', styles})
  const size = (label: string, prop: string, initial?: number, min = 0) =>
    <Field key={prop} label={label} type="number" min={min}
      value={rounded(initial ?? parseFloat(s[prop]))} placeholder="Auto"
      save={n => {
        if (image && prop === 'width') style(resizeBox(target, +n, target.box.height))
        else if (image && prop === 'height') style(resizeBox(target, target.box.width, +n))
        else style({[prop]: n + 'px'})
      }}/>
  const color = (label: string, prop: string) =>
    <ColorField label={label} color={s[prop] ?? ''} save={value => style({[prop]: value})}/>
  const changed = edits.some(edit => matches(edit.target, target))
  const insertion = edits.find(edit => matches(edit.target, target) && edit.change.kind === 'insert')?.change
  const added = insertion?.kind === 'insert'
  return <>
    <section className="selection">
      <HStack hAlign="between" vAlign="center" gap={1}>
        <strong title={target.selector}>{added ? (image ? 'New image' : 'Text box') : '<' + target.tag + '>'}</strong>
        <Button label="Select parent" size="sm" variant="ghost" icon={<CornerLeftUp size={14}/>} onClick={selectParent} />
      </HStack>
      <p title={target.selector}>{target.attributes.alt || target.text || (added && insertion.content.kind === 'image' ? insertion.content.name : target.selector)}</p>
      <Select label="Apply changes to" value={scope} onChange={setScope}
        values={{instance:'This instance', page:'This page', all:'All instances'}}/>
      {scope !== 'instance' && <p className="notice">Preview shows this instance. AI will update matching instances {scope === 'all' ? 'across the app' : 'on this page'}.</p>}
      <Select label="Screen sizes" value={device} onChange={setDevice}
        values={{adaptive:'Adapt automatically', mobile:'Mobile only', tablet:'Tablet only', desktop:'Desktop only'}} />
      <Note save={text => commit({kind:'note', text})}/>
    </section>
    {image && <ImageControl {...{target, commit, report}}/>}
    {target.canEditText && <section className="copy">
      <Field type="area" label="Copy" value={target.text} save={text => commit({kind:'text', text})}/>
    </section>}
    <Group label="Layout">
      <HStack className="pair">{size('Width', 'width', target.box.width)}{size('Height', 'height', target.box.height)}</HStack>
      <HStack className="pair">
        <Button label="Auto width" size="sm" variant="ghost" onClick={() => style({width: 'auto'})}/>
        <Button label="Auto height" size="sm" variant="ghost" onClick={() => style({height: 'auto'})}/>
      </HStack>
    </Group>
    {!image && <Group label="Typography">
      {color('Text color', 'color')}
      <Field label="Font family" value={s['font-family'] ?? ''} save={v => style({'font-family': v})}/>
      <HStack className="pair">
        {size('Font size', 'font-size', undefined, 1)}
        <Field label="Weight" type="number" min={1} max={1000} value={s['font-weight'] ?? ''}
          save={v => style({'font-weight': v})}/>
      </HStack>
      <HStack className="pair">
        {size('Line height', 'line-height')}{size('Tracking', 'letter-spacing', undefined, -100)}
      </HStack>
      <Select label="Alignment" value={s['text-align'] || 'start'}
        values={{start:'Start', left:'Left', center:'Center', right:'Right', end:'End', justify:'Justify'}}
        onChange={v => style({'text-align': v})}/>
    </Group>}
    <Group label="Appearance">
      {color('Background', 'background-color')}
      <HStack className="pair">
        {size('Radius', 'border-radius')}
        <Field label="Opacity (%)" type="number" min={0} max={100} value={rounded(+s.opacity * 100)}
          save={v => style({opacity: String(+v / 100)})}/>
      </HStack>
      {color('Border color', 'border-color')}
      <HStack className="pair">
        <Field label="Border width" type="number" min={0} value={rounded(parseFloat(s['border-width']))}
          save={v => style({'border-width':v + 'px', 'border-style':s['border-style'] === 'none' ? 'solid' : s['border-style']})}/>
        <Select label="Style" value={s['border-style'] || 'none'} values={{none:'None', solid:'Solid', dashed:'Dashed', dotted:'Dotted', double:'Double'}}
          onChange={v => style({'border-style':v})}/>
      </HStack>
      <Field label="Shadow" value={s['box-shadow'] || 'none'} save={v => style({'box-shadow': v})}/>
    </Group>
    <Group label="Spacing" collapsed>
      {['padding', 'margin'].map(key => <fieldset key={key}>
        <legend>{key}</legend>
        <section className="sides">
          {['Top','Right','Bottom','Left'].map(side => size(side, key + '-' + side.toLowerCase(), undefined, key === 'margin' ? -10000 : 0))}
        </section>
      </fieldset>)}
      {size('Gap', 'gap')}
    </Group>
    <section className="reset">
      <Button label={added ? (image ? 'Remove image' : 'Remove text box') : 'Reset element'}
        icon={added ? <Trash2 size={14}/> : <RotateCcw size={14}/>} isDisabled={!changed} onClick={reset} size="sm"/>
    </section>
  </>
}

export function Note({label = 'Add note', save}: {label?: string, save: (text: string) => void}) {
  const [note, setNote] = useState<string | null>(null)
  if (note === null) return <Button size="sm" label={label} icon={<MessageSquarePlus size={15}/>} onClick={() => setNote('')}/>
  return <form onSubmit={e => {
    e.preventDefault()
    if (note.trim()) { save(note.trim()); setNote(null) }
  }}>
    <label>Note for AI<textarea rows={3} autoFocus placeholder="What should change here?" value={note}
      onChange={e => setNote(e.target.value)} maxLength={4000}/></label>
    <HStack gap={1} hAlign="end">
      <Button label="Cancel" size="sm" variant="ghost" onClick={() => setNote(null)}/>
      <Button label="Pin note" size="sm" type="submit" variant="primary" isDisabled={!note.trim()}/>
    </HStack>
  </form>
}

export function History({edits, remove, visit, discard}: {
  edits: Edit[], remove: (id: string) => void, visit: (edit: Edit) => void, discard: () => void
}) {
  return <section className="history">
    {!edits.length && <p>Changes will appear here as you edit.</p>}
    {[...edits].reverse().map(edit => {
      const {change, target} = edit
      const summary = change.kind === 'style' ? Object.entries(change.styles).map(([k,v]) => k + ' ' + v).join(', ')
        : change.kind === 'insert' ? (change.content.kind === 'text' ? 'Add text box' : 'Add image · ' + change.content.name)
        : change.kind === 'layer' ? 'Send to ' + change.direction
        : change.kind === 'move' ? 'Move ' + change.position + ' ' + change.anchor
        : change.kind === 'image' ? change.name : change.text
      return <article key={edit.id}>
        <button onClick={() => visit(edit)} title={summary}>
          <strong>{change.kind === 'note' ? 'AI note' : target.tag} · {target.route}</strong>
          <p>{summary}</p>
          <small>{edit.viewport.width} × {edit.viewport.height} · {edit.device} · {edit.scope}</small>
        </button>
        <button aria-label="Remove change" title="Remove change" onClick={() => remove(edit.id)}><Trash2 size={15}/></button>
      </article>
    })}
    {edits.length > 0 && <Button label="Discard all changes" size="sm" onClick={discard}/>}
  </section>
}
