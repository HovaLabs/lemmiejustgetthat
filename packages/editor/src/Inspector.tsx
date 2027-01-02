import { useEffect, useState, type ReactNode } from 'react'
import { Button } from '@astryxdesign/core/Button'
import { HStack, VStack } from '@astryxdesign/core/Layout'
import { IconButton } from '@astryxdesign/core/IconButton'
import {
  AlignHorizontalJustifyStart, AlignHorizontalJustifyCenter, AlignHorizontalJustifyEnd,
  AlignVerticalJustifyStart, AlignVerticalJustifyCenter, AlignVerticalJustifyEnd,
  AlignHorizontalSpaceBetween, AlignVerticalSpaceBetween, ArrowRight, ArrowDown, Copy, Group as GroupIcon,
  LayoutGrid, Ungroup, WrapText, CircleOff, Plus, CornerLeftUp, ImageUp, MessageSquarePlus, RotateCcw, Trash2
} from 'lucide-react'
import { defaultPaint, shapeNames } from './Shapes'
import { changeStarCount, maxTipAngle } from '../../star.mjs'
import { ColorPicker, colorText, solidPaint } from './ColorPicker'
import { FontPicker } from './FontPicker'
import './layout.css'
import type { CanvasCommand, Change, ColorBindings, Device, Edit, Scope, Shape, ShapeProperties, Target } from '../../protocol'
import { resizeBox, resizeTextBox } from '../../resize'
import { displayedSize, scaleGroup } from '../../transforms'
import { TransformControls } from './TransformControls'
import { CreateRepeat, RepeatControls } from './RepeatControls'
import { TextPathControls } from './TextPathControls'

type Commit = (change: Change) => void
type Properties = {
  target: Target
  bindings: ColorBindings
  edits: Edit[]
  commit: Commit
  previewFontSize: (size:number|null) => void
  command: (action: CanvasCommand) => void
  reset: () => void
  selectParent: () => void
  drawTextPath: () => void
  drawingTextPath: boolean
  replaceImage: () => void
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

export function Field({label, value, save, type = 'text', min, max, placeholder, className, preview}: {
  label: string, value: string, save: (value: string) => void, type?: 'text' | 'number' | 'area',
  min?: number, max?: number, placeholder?: string, className?: string, preview?: (value:string|null) => void
}) {
  const [draft, setDraft] = useState<string | null>(null)
  const input = {
    'aria-label': label,
    value: draft ?? value,
    placeholder,
    onChange(event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) {
      const next = event.target.value
      setDraft(next)
      preview?.(next === value ? null : next)
    },
    onKeyDown(event: React.KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault()
        setDraft(null)
        preview?.(null)
      }
      if (event.key === 'Enter' && (type !== 'area' || event.metaKey || event.ctrlKey)) {
        event.preventDefault()
        const field = event.currentTarget as HTMLElement
        field.blur()
      }
    },
    onBlur() {
      if (draft === null) return
      setDraft(null)
      if (draft === value) return preview?.(null)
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

function FontSize({value, commit, previewFontSize}: Pick<Properties,'commit'|'previewFontSize'> & {value:string|null}) {
  // Selection changes can unmount the input without a blur event.
  useEffect(() => () => previewFontSize(null),[previewFontSize])
  return <Field label="Font size" type="number" min={1} placeholder={value === null ? 'Mixed' : 'Auto'}
    value={rounded(parseFloat(value ?? ''))}
    preview={v => previewFontSize(v && Number.isFinite(+v) ? Math.max(1,+v) : null)}
    save={v => commit({kind:'style',styles:{'font-size':v + 'px'}})}/>
}

function ShapePaint({property, value, save}: {
  property: 'fill' | 'stroke', value: string, save: (value: string) => void
}) {
  const [previous, setPrevious] = useState(defaultPaint[property])
  const disabled = value === 'none'
  const label = property === 'fill' ? 'Fill color' : 'Stroke color'
  const action = (disabled ? 'Add ' : 'No ') + property
  const token = /^var\((--[^,]+), (.+)\)$/.exec(value)
  function change(input: string) {
    const paint = input.trim() === 'none' ? 'none' : solidPaint(input.trim())
    if (paint && paint !== value) {
      if (paint === 'none') setPrevious(value)
      save(paint)
    }
  }
  return <HStack gap={1} vAlign="end" className="vector-paint">
    <ColorPicker label={label} color={disabled ? 'transparent' : token?.[2] ?? value} save={change}>
      <Field label={label} value={token?.[1] ?? value} save={change}/>
    </ColorPicker>
    <IconButton label={action} tooltip={action} size="sm" variant="ghost"
      icon={disabled ? <Plus size={16}/> : <CircleOff size={16}/>}
      onClick={() => change(disabled ? previous : 'none')}/>
  </HStack>
}

function ShapeControl({shape, commit, opacity}: {shape: Shape, commit: Commit, opacity: string}) {
  const update = (properties: ShapeProperties) => commit({kind:'shape', properties})
  return <Group label="Fill and stroke">
    <ShapePaint property="fill" value={shape.fill} save={fill => update({fill})}/>
    <ShapePaint property="stroke" value={shape.stroke} save={stroke => update({stroke})}/>
    <HStack className="pair">
      <Field label="Stroke width" type="number" min={0} value={rounded(shape.strokeWidth)}
        save={v => update({strokeWidth:+v})}/>
      <Opacity value={opacity} commit={commit}/>
    </HStack>
    {shape.type === 'rectangle' && <Field label="Corner radius" type="number" min={0}
      value={rounded(shape.radius ?? 0)} save={v => update({radius:+v})}/>}
    {shape.type === 'polygon' && <Field label="Sides" type="number" min={3} max={100}
      value={String(shape.sides)} save={v => update({sides:Math.round(+v)})}/>}
  </Group>
}

function ImageControl({target, commit, replaceImage}: Pick<Properties, 'target' | 'commit' | 'replaceImage'>) {
  const position = target.styles['object-position']?.split(' ') ?? []
  const style = (styles: Record<string, string>) => commit({kind: 'style', styles})
  return <Group label="Image">
    <button type="button" className="upload" onClick={replaceImage}><ImageUp size={16}/> Replace image</button>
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

function ScreenSizes({device, setDevice}: Pick<Properties, 'device' | 'setDevice'>) {
  return <Select label="Screen sizes" value={device} onChange={setDevice}
    values={{adaptive:'Adapt automatically', mobile:'Mobile only', tablet:'Tablet only', desktop:'Desktop only'}} />
}

function Opacity({value, commit}: {value: string | null, commit: Commit}) {
  return <Field label="Opacity (%)" type="number" min={0} max={100}
    value={value === null ? '' : rounded(+value * 100)} placeholder={value === null ? 'Mixed' : undefined}
    save={v => commit({kind:'style', styles:{opacity: String(+v / 100)}})}/>
}

const arrangements = [
  ['left', 'Align left', AlignHorizontalJustifyStart],
  ['center', 'Align horizontal centers', AlignHorizontalJustifyCenter],
  ['right', 'Align right', AlignHorizontalJustifyEnd],
  ['horizontal', 'Distribute horizontally', AlignHorizontalSpaceBetween],
  ['top', 'Align top', AlignVerticalJustifyStart],
  ['middle', 'Align vertical centers', AlignVerticalJustifyCenter],
  ['bottom', 'Align bottom', AlignVerticalJustifyEnd],
  ['vertical', 'Distribute vertically', AlignVerticalSpaceBetween],
] as const

function SelectionActions({command, multi, canUngroup, canLayout, children}: Pick<Properties, 'command'> & {
  multi?: boolean, canUngroup?: boolean, canLayout?: boolean, children?: ReactNode
}) {
  return <HStack gap={1} wrap="wrap" vAlign="center" className="selection-actions">
    {multi && <Button label="Group" size="sm" variant="secondary" icon={<GroupIcon size={15}/>}
      onClick={() => command('group')}/>}
    {canUngroup && <Button label="Ungroup" size="sm" variant="secondary" icon={<Ungroup size={15}/>}
      onClick={() => command('ungroup')}/>}
    {canLayout && <Button label="Auto layout" tooltip="Auto layout (Shift+A)" size="sm" variant="secondary"
      icon={<LayoutGrid size={15}/>} onClick={() => command('auto-layout')}/>}
    {children}
    <IconButton label="Duplicate" tooltip="Duplicate" size="sm" variant="secondary" icon={<Copy size={15}/>}
      onClick={() => command('duplicate')}/>
  </HStack>
}

type ApplyStyle = (styles: Record<string, string>) => void
type Axis = 'width' | 'height'
const sizeModes = {auto:'Auto', fixed:'Fixed', hug:'Hug', fill:'Fill'}

function Sizing({target, style}: {target: Target, style: ApplyStyle}) {
  const parent = target.parentLayout
  const main = parent?.display.includes('flex')
    ? (parent['flex-direction'].startsWith('column') ? 'height' : 'width') : null
  const mode = (axis: Axis) => {
    const specified = target.sizing?.[axis]
    if (axis === main && Number(target.styles['flex-grow']) > 0) return 'fill'
    if (specified === '100%') return 'fill'
    if (specified === 'fit-content' || specified === 'max-content') return 'hug'
    return specified && specified !== 'auto' ? 'fixed' : 'auto'
  }
  function apply(axis: Axis, value: keyof typeof sizeModes) {
    const patch: Record<string, string> = {}
    if (value !== 'auto') {
      patch['box-sizing'] = 'border-box'
      if (target.styles.display === 'inline') patch.display = 'inline-block'
    }
    if (axis === main) patch.flex = value === 'fill' ? '1 1 0%' : value === 'fixed' ? '0 0 auto' : '0 1 auto'
    if (value === 'fill') {
      patch[axis] = axis === main ? 'auto' : '100%'
      patch['min-' + axis] = '0'
    } else if (value === 'fixed') patch[axis] = displayedSize(target)[axis] + 'px'
    else patch[axis] = value === 'hug' ? 'fit-content' : 'auto'
    style(patch)
  }
  const modeField = (axis: Axis, label: string) =>
    <Select label={label} value={mode(axis)} values={sizeModes} onChange={value => apply(axis, value)}/>
  const bound = (key: string, label: string) =>
    <Field type="number" label={label} min={0} placeholder={key.startsWith('max') ? 'None' : 'Auto'}
      value={rounded(parseFloat(target.styles[key]))} save={value => style({[key]: value + 'px'})}/>
  return <>
    <HStack className="pair">
      <Button label="Auto width" size="sm" variant="ghost" onClick={() => apply('width', 'auto')}/>
      <Button label="Auto height" size="sm" variant="ghost" onClick={() => apply('height', 'auto')}/>
    </HStack>
    <details className="size-limits">
      <summary>Sizing &amp; constraints</summary>
      <VStack gap={2}>
        <HStack className="pair">{modeField('width','Width mode')}{modeField('height','Height mode')}</HStack>
        <HStack className="pair">{bound('min-width','Min width')}{bound('max-width','Max width')}</HStack>
        <HStack className="pair">{bound('min-height','Min height')}{bound('max-height','Max height')}</HStack>
        <Button label="Reset limits" variant="ghost" size="sm" onClick={() =>
          style({'min-width':'auto', 'min-height':'auto', 'max-width':'none', 'max-height':'none'})}/>
      </VStack>
    </details>
  </>
}

const flows = [['row', 'Row', ArrowRight], ['column', 'Column', ArrowDown], ['grid', 'Grid', LayoutGrid]] as const
const positions = ['start', 'center', 'end'] as const
const paddingSides = ['Top','Right','Bottom','Left']
const trackSize = (columns: number) => 'repeat(' + columns + ', minmax(0, 1fr))'

function AutoLayout({target, style}: {target: Target, style: ApplyStyle}) {
  const s = target.styles
  const grid = s.display.includes('grid')
  const column = !grid && s['flex-direction'].startsWith('column')
  const direction = grid ? 'grid' : column ? 'column' : 'row'
  const wrap = !grid && s['flex-wrap'] !== 'nowrap'
  const columns = s['grid-template-columns'] === 'none' ? 1 : s['grid-template-columns'].split(' ').length
  const inline = s.display.startsWith('inline') ? 'inline-' : ''
  const main = grid ? 'justify-items' : 'justify-content'
  const xKey = column ? 'align-items' : main
  const yKey = column ? main : 'align-items'
  const alignment = (key: string) => {
    const value = s[key].replace('flex-', '')
    return value === 'normal' ? 'start' : value
  }
  const gap = (key: string, name: string) => <Field label={name} type="number" min={0} placeholder="Mixed"
    value={key === 'gap' && s['row-gap'] !== s['column-gap'] ? '' : rounded(parseFloat(s[key]) || 0)}
    save={value => style({[key]:value + 'px'})}/>
  const layout = (flow: typeof direction) => {
    if (flow === direction) return
    if (flow === 'grid') style({ display:inline + 'grid', 'grid-template-columns':trackSize(2) })
    else style({display:inline + 'flex', 'flex-direction':flow})
  }
  return <Group label="Auto layout">
    <section className="flow-options" aria-label="Layout direction">
      {flows.map(([flow, name, Icon]) =>
        <button key={flow} type="button" aria-pressed={direction === flow} onClick={() => layout(flow)}>
          <Icon size={15}/>{name}
        </button>)}
    </section>
    <section className="layout-controls">
      <fieldset>
        <legend>Align items</legend>
        <section className="layout-matrix">
          {positions.flatMap((vertical, row) => positions.map((horizontal, col) => {
            const name = ['Top', 'Middle', 'Bottom'][row] + ' ' + ['left', 'center', 'right'][col]
            return <button type="button" key={name} aria-label={name} title={name}
              aria-pressed={alignment(xKey) === horizontal && alignment(yKey) === vertical}
              onClick={() => style({[xKey]:horizontal, [yKey]:vertical})}/>
          }))}
        </section>
      </fieldset>
      <VStack gap={2}>
        {grid ? <Field label="Columns" type="number" min={1} max={24} value={String(columns)}
          save={value => style({'grid-template-columns':trackSize(Math.round(+value))})}/> :
          <button type="button" className="flow-wrap" aria-pressed={wrap}
            onClick={() => style({'flex-wrap':wrap ? 'nowrap' : 'wrap'})}><WrapText size={15}/> Wrap</button>}
        {gap(grid || wrap ? 'gap' : column ? 'row-gap' : 'column-gap', 'Gap')}
      </VStack>
    </section>
    {(grid || wrap) && <HStack className="pair">{gap('column-gap', 'Column gap')}{gap('row-gap', 'Row gap')}</HStack>}
    <fieldset>
      <legend>Padding</legend>
      <section className="sides">
        {paddingSides.map(side => {
          const key = 'padding-' + side.toLowerCase()
          return <Field label={side} key={key} type="number" min={0} value={rounded(parseFloat(s[key]))}
            save={value => style({[key]:value + 'px'})}/>
        })}
      </section>
    </fieldset>
    <small>Drag the pink handles on the canvas to adjust gaps and padding.</small>
  </Group>
}

export function MultiInspector({targets, commit, command, device, setDevice, deselect, remove, previewFontSize}:
  Pick<Properties, 'commit' | 'command' | 'device' | 'setDevice' | 'previewFontSize'> & {
    targets: Target[], deselect: () => void, remove: () => void
  }) {
  const shared = (property: string) => {
    const value = targets[0].styles[property]
    return targets.every(target => target.styles[property] === value) ? value : null
  }
  return <>
    <section className="selection">
      <HStack hAlign="between" vAlign="center" gap={1}>
        <strong>{targets.length} selected</strong>
        <Button label="Clear selection" size="sm" variant="ghost" onClick={deselect}/>
      </HStack>
      <p className="line-help">Shift-click to add or remove items. Drag any selected item to move them together.</p>
      <ScreenSizes device={device} setDevice={setDevice}/>
      <SelectionActions command={command} multi canLayout/>
    </section>
    <Group label="Align &amp; distribute">
      <section className="arrangement-tools">
        {arrangements.map(([action, label, Icon]) =>
          <IconButton key={action} label={label} tooltip={label} icon={<Icon size={17}/>} size="sm" variant="ghost"
            isDisabled={targets.length < 3 && (action === 'horizontal' || action === 'vertical')}
            onClick={() => command(action)}/>)}
      </section>
    </Group>
    <Group label="Appearance">
      <Opacity value={shared('opacity')} commit={commit}/>
      {targets.every(target => target.isTextBox) && <>
        <FontPicker stack={shared('font-family')}/>
        <FontSize value={shared('font-size')} {...{commit,previewFontSize}}/>
      </>}
    </Group>
    <section className="reset">
      <Button label="Delete selection" icon={<Trash2 size={14}/>} onClick={remove} size="sm"/>
    </section>
  </>
}

export function Inspector({target, bindings, edits, commit, command, reset, selectParent, replaceImage, scope, setScope, device, setDevice, drawTextPath, drawingTextPath, previewFontSize}: Properties) {
  const s = target.styles
  const image = target.tag === 'img'
  const dimensions = displayedSize(target)
  const local = target.localSize ? {...target,box:{...target.box,...target.localSize}} : target
  const style = (styles: Record<string, string>) => commit({kind:'style', styles})
  const size = (label: string, prop: string, initial?: number, min = 0) =>
    <Field key={prop} label={label} type="number" min={min}
      value={rounded(initial ?? parseFloat(s[prop]))} placeholder="Auto"
      save={n => {
        if (target.pathLength && prop === 'width') style({width:parseFloat(s.width) * +n / target.pathLength + 'px'})
        else if (group && (prop === 'width' || prop === 'height')) style(scaleGroup(target,+n / Math.max(.01,dimensions[prop])))
        else if (image && prop === 'width') style(resizeBox(local, +n, dimensions.height))
        else if (image && prop === 'height') style(resizeBox(local, dimensions.width, +n))
        else if (target.isTextBox && prop === 'width') style(resizeTextBox(local, +n))
        else style({[prop]: n + 'px'})
      }}/>
  const color = (label: string, prop: string) => {
    const token = bindings[prop]
    const save = (value: string) => {
      if (CSS.supports('color', value)) style({[prop]: value})
    }
    return <ColorPicker label={label} color={s[prop]} token={token} save={save}>
      <Field label={label} value={token?.name ?? colorText(s[prop])} save={save}/>
    </ColorPicker>
  }
  const changed = edits.some(edit => matches(edit.target, target))
  const beforeTransform = edits.find(edit => matches(edit.target,target) && (edit.device === 'adaptive' || edit.device === device) &&
    edit.change.kind === 'style' && ('rotate' in edit.change.styles || 'scale' in edit.change.styles))?.target
  const creation = edits.find(edit => matches(edit.target, target) &&
    ['insert', 'wrap', 'duplicate'].includes(edit.change.kind))?.change
  const added = creation?.kind === 'insert'
  const duplicate = creation?.kind === 'duplicate'
  const line = target.isLine || (added && creation.content.kind === 'line')
  const shape = target.shape
  const frame = target.structure === 'frame'
  const group = target.structure === 'group'
  const layout = !image && !line && !shape && /flex|grid/.test(s.display)
  const title = shape ? shapeNames[shape.type] : line ? 'Line' : group ? 'Group' : frame ? 'Frame' :
    added ? (image ? 'New image' : 'Text box') : '<' + target.tag + '>'
  const resetLabel = duplicate ? 'Remove duplicate' : !added ? 'Reset element' : line ? 'Remove line' :
    shape ? 'Remove shape' : frame ? 'Remove frame' : image ? 'Remove image' : 'Remove text box'
  const opacity = <Opacity value={s.opacity} commit={commit}/>
  return <>
    <section className="selection">
      <HStack hAlign="between" vAlign="center" gap={1}>
        <strong title={target.selector}>{title}</strong>
        <Button label="Select parent" size="sm" variant="ghost" icon={<CornerLeftUp size={14}/>} onClick={selectParent} />
      </HStack>
      {shape?.type === 'star' ? <p className="line-help">Drag the diamond in for sharper tips or out for wider tips. Double-click to edit individual points.</p> :
       shape ? <p className="line-help">Double-click to edit points. Drag a handle to bend a segment. Press Esc to finish.</p> :
       line ? <p className="line-help">Double-click the line to add a point. Click a point, then drag a square handle to bend the line.</p> :
        <p title={target.selector}>{target.attributes.alt || target.text || (added && creation.content.kind === 'image' ? creation.content.name : target.selector)}</p>}
      {shape?.type === 'star' && <HStack className="pair">
        <Field label="Points" type="number" min={3} max={100} value={String(shape.starPoints)}
          save={v => commit({kind:'shape',properties:changeStarCount(shape.starPoints!,shape.tipAngle!,Math.round(+v))})}/>
        <Field label="Tip angle (°)" type="number" min={1} max={maxTipAngle(shape.starPoints!)}
          value={rounded(shape.tipAngle!)} save={v => commit({kind:'shape',properties:{starPoints:shape.starPoints,tipAngle:+v}})}/>
      </HStack>}
      <Select label="Apply changes to" value={scope} onChange={setScope}
        values={{instance:'This instance', page:'This page', all:'All instances'}}/>
      {scope !== 'instance' && <p className="notice">Preview shows this instance. AI will update matching instances {scope === 'all' ? 'across the app' : 'on this page'}.</p>}
      <ScreenSizes device={device} setDevice={setDevice}/>
      <SelectionActions command={command} canUngroup={creation?.kind === 'wrap'} canLayout={!layout && !shape}>
        {shape && !shape.repeat && <CreateRepeat target={target} commit={commit}/>}
        <Note save={text => commit({kind:'note', text})}/>
      </SelectionActions>
    </section>
    {layout && <AutoLayout target={target} style={style}/>}
    {image && <ImageControl {...{target, commit, replaceImage}}/>}
    {target.canEditText && <section className="copy">
      <Field type="area" label="Copy" value={target.text} save={text => commit({kind:'text', text})}/>
    </section>}
    {target.canCurveText && <Group label="Text on a path">
      <TextPathControls target={target} commit={commit} draw={drawTextPath} drawing={drawingTextPath}/>
    </Group>}
    {shape?.repeat && <Group label="Radial repeat"><RepeatControls repeat={shape.repeat} commit={commit}/></Group>}
    {shape && <ShapeControl shape={shape} commit={commit} opacity={s.opacity}/>}
    {line ? <Group label="Stroke">
      <HStack className="pair">
        {size('Length', 'width', target.pathLength, 1)}
        {size('Thickness', 'height', undefined, 1)}
      </HStack>
      {color('Line color', 'background-color')}
      {opacity}
    </Group> : <Group label="Layout">
      <HStack className="pair">{size('Width', 'width', dimensions.width)}{size('Height', 'height', dimensions.height)}</HStack>
      {!shape && !group && <Sizing target={target} style={style}/>}
    </Group>}
    <Group label="Transform"><TransformControls target={target} original={beforeTransform} style={style}/></Group>
    {!shape && !image && !line && <Group label="Typography">
      {color('Text color', 'color')}
      <FontPicker stack={s['font-family'] ?? ''}/>
      <HStack className="pair">
        <FontSize value={s['font-size']} {...{commit,previewFontSize}}/>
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
    {!shape && !line && <Group label="Appearance">
      {color('Background', 'background-color')}
      <HStack className="pair">
        {size('Radius', 'border-radius')}
        {opacity}
      </HStack>
      {color('Border color', 'border-color')}
      <HStack className="pair">
        <Field label="Border width" type="number" min={0} value={rounded(parseFloat(s['border-width']))}
          save={v => style({'border-width':v + 'px', 'border-style':s['border-style'] === 'none' ? 'solid' : s['border-style']})}/>
        <Select label="Style" value={s['border-style'] || 'none'} values={{none:'None', solid:'Solid', dashed:'Dashed', dotted:'Dotted', double:'Double'}}
          onChange={v => style({'border-style':v})}/>
      </HStack>
      <Field label="Shadow" value={s['box-shadow'] || 'none'} save={v => style({'box-shadow': v})}/>
    </Group>}
    {!shape && !line && <Group label="Spacing" collapsed>
      {(layout ? ['margin'] : ['padding', 'margin']).map(key => <fieldset key={key}>
        <legend>{key}</legend>
        <section className="sides">
          {['Top','Right','Bottom','Left'].map(side => size(side, key + '-' + side.toLowerCase(), undefined, key === 'margin' ? -10000 : 0))}
        </section>
      </fieldset>)}
      {!layout && size('Gap', 'gap')}
    </Group>}
    <section className="reset">
      <Button label={resetLabel}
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
      const deleted = change.kind === 'delete'
      const summary = change.kind === 'style' ? Object.entries(change.styles).map(([k,v]) => k + ' ' + v).join(', ')
        : deleted ? 'Deleted · ' + (target.attributes.alt || target.text || target.selector)
        : change.kind === 'duplicate' ? 'Duplicate ' + (change.source.text || change.source.tag)
        : change.kind === 'wrap' ? (change.layout === 'group' ? 'Group' : 'Auto layout') + ' · ' + change.members.length + ' layers'
        : change.kind === 'ungroup' ? 'Ungroup'
        : change.kind === 'visibility' ? (change.hidden ? 'Hide' : 'Show') + ' layer'
        : change.kind === 'insert' ? (change.content.kind === 'line' ? 'Draw line'
          : change.content.kind === 'shape' ? 'Draw ' + shapeNames[change.content.shape.type].toLowerCase()
          : change.content.kind === 'frame' ? 'Draw frame'
          : change.content.kind === 'text' ? 'Add text box' : 'Add image · ' + change.content.name)
        : change.kind === 'shape' ? Object.entries(change.properties).map(([key,value]) =>
            key === 'starPoints' ? value + ' points' : key === 'tipAngle' ? value + '° tips' :
            (key === 'strokeWidth' ? 'stroke width' : key) + ' ' + value).join(', ')
        : change.kind === 'repeat' ? (change.repeat ?
            'Radial repeat · ' + change.repeat.count + ' items · ' + change.repeat.radius + ' px radius · ' +
            (change.repeat.spacing === null ? 'even spacing' : change.repeat.spacing + '° spacing') +
            (change.repeat.rotate ? ' · follow circle' : ' · keep upright') : 'Remove radial repeat')
        : change.kind === 'shape-path' ? 'Edit closed path · ' + change.points.length + ' points'
        : change.kind === 'text-path' ? (!change.path ? 'Remove text path' :
          (change.path.type === 'circle' ? 'Circle text · ' + change.path.radius + ' px radius · ' + change.path.offset + '°' :
            'Text on path · ' + change.path.points.length + ' points · ' + change.path.offset + '% start') +
          (change.path.reverse ? ' · reversed' : '') + (change.path.fit ? ' · fit' : '') +
          (change.path.baseline ? ' · baseline ' + change.path.baseline + ' px' : ''))
        : change.kind === 'rich-text' ? 'Format text · ' + change.runs.map(run => run.text).join('')
        : change.kind === 'layer' ? 'Send to ' + change.direction
        : change.kind === 'path' ? 'Shape line · ' + change.points.length + ' points'
        : change.kind === 'move' ? 'Move ' + change.position + ' ' + change.anchor
        : change.kind === 'image' ? change.name : change.text
      return <article key={edit.id}>
        <button disabled={deleted} onClick={() => visit(edit)} title={summary}>
          <strong>{change.kind === 'note' ? 'AI note' : target.tag} · {target.route}</strong>
          <p>{summary}</p>
          <small>{edit.viewport.width} × {edit.viewport.height} · {edit.device} · {edit.scope}</small>
        </button>
        {deleted
          ? <button aria-label="Restore element" title="Restore element" onClick={() => remove(edit.id)}><RotateCcw size={15}/></button>
          : <button aria-label="Remove change" title="Remove change" onClick={() => remove(edit.id)}><Trash2 size={15}/></button>}
      </article>
    })}
    {edits.length > 0 && <Button label="Discard all changes" size="sm" onClick={discard}/>}
  </section>
}
