import { useContext, useMemo, useRef, useState, type ReactNode } from 'react'
import { Popover } from '@astryxdesign/core/Popover'
import { BottomSheet } from '@astryxdesign/core/BottomSheet'
import { Button } from '@astryxdesign/core/Button'
import { IconButton } from '@astryxdesign/core/IconButton'
import { useMediaQuery } from '@astryxdesign/core/hooks'
import { HStack } from '@astryxdesign/core/Layout'
import { Check, ChevronDown, Pipette, Search, X } from 'lucide-react'
import type { ThemeColor } from '../../protocol'
import { RequestColors, ThemeColors } from './ThemeColors'
import './color.css'

type ColorProps = {label: string; color: string; token?: ThemeColor; save: (value: string) => void}

const hex = (channel: number) => Math.round(channel).toString(16).padStart(2, '0')

// The inspector gets computed CSS colors from the site, including modern
// color spaces. Only the native picker needs a conversion to opaque sRGB.
let sample: CanvasRenderingContext2D | null
function channels(value: string) {
  if (!sample) {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 1
    sample = canvas.getContext('2d', {willReadFrequently:true})
  }
  if (!sample || !CSS.supports('color', value)) return {rgb:'#000000', alpha:255}
  sample.clearRect(0,0,1,1)
  sample.fillStyle = 'transparent'
  sample.fillStyle = value
  sample.fillRect(0,0,1,1)
  const [r,g,b,alpha] = sample.getImageData(0,0,1,1).data
  return {rgb:'#' + hex(r) + hex(g) + hex(b), alpha}
}

// Restrict SVG paint to solid colors. Preserve a chosen theme variable with a
// portable fallback, so the editor can also show a swatch outside the site.
export function solidPaint(value: string) {
  const token = /^var\((--[\p{L}\p{N}_-]+),\s*(.+)\)$/u.exec(value)
  const color = token?.[2] ?? value
  if (!CSS.supports('color', color) || /(?:var|env|attr|url)\s*\(/i.test(color)) return
  const {rgb, alpha} = channels(color)
  const fallback = rgb + (alpha === 255 ? '' : hex(alpha))
  return token ? 'var(' + token[1] + ', ' + fallback + ')' : fallback
}

export function colorText(value: string) {
  if (!value || value === 'rgba(0, 0, 0, 0)') return 'transparent'
  const opaque = value.match(/^rgb\((\d+), (\d+), (\d+)\)$/)
  return opaque ? '#' + opaque.slice(1).map(channel => hex(+channel)).join('') : value
}

function Swatch({value}: {value: string}) {
  return <i aria-hidden="true" className="paint-swatch"><i style={{backgroundColor:value}}/></i>
}

function ColorOptions({label, color, token, save, close}: ColorProps & {close: () => void}) {
  const palette = useContext(ThemeColors)
  const [query, setQuery] = useState('')
  const [custom, setCustom] = useState(() => channels(color).rgb)
  const [opacity, setOpacity] = useState(() => String(Math.round(channels(color).alpha / 255 * 100) || 100))
  const options = useMemo(() => palette.map(item => ({...item, text:colorText(item.value)})), [palette])
  const filter = query.toLowerCase().trim()
  const visible = filter ? options.filter(item =>
    [item.name, item.variable, item.text, item.value].some(v => v?.toLowerCase().includes(filter))) : options
  const selected = options.find(item => item.variable === token?.variable && item.value === color)
  const transparent = !token && colorText(color) === 'transparent'
  const value = custom.trim()
  const valid = CSS.supports('color', value) && opacity !== '' && +opacity >= 0 && +opacity <= 100
  const {rgb} = useMemo(() => channels(value), [value])
  function choose(item: ThemeColor) {
    save(item.variable ? 'var(' + item.variable + ', ' + item.value + ')' : item.value)
  }

  return <section className="paint-menu" onInput={event => event.stopPropagation()}
    onKeyDown={event => {
      event.stopPropagation()
      if (event.key === 'Escape') { event.preventDefault(); close() }
    }}>
    <HStack hAlign="between" vAlign="center">
      <strong>Theme colors</strong>
      <IconButton label="Close color palette" size="sm" variant="ghost" icon={<X size={15}/>} onClick={close}/>
    </HStack>
    <label className="paint-search">
      <Search size={15} aria-hidden="true"/>
      <input type="search" aria-label="Search theme colors" placeholder="Search tokens or hex values" value={query}
        onChange={event => setQuery(event.target.value)}/>
    </label>
    <section className="paint-options" aria-label="Theme colors">
      {visible.map((item, i) => <button type="button" className="paint-option" aria-label={item.name}
        title={item.variable ?? item.name} key={item.variable ?? item.name + i}
        onClick={() => choose(item)} aria-pressed={item === selected}>
        <Swatch value={item.value}/><b>{item.name}</b><small>{item.text}</small>
        {item === selected && <Check size={15} aria-hidden="true"/>}
      </button>)}
      {!visible.length && <p role="status">{options.length ? 'No matching colors.' : 'No theme colors found.'}</p>}
    </section>
    <button type="button" className="paint-option" aria-label="Transparent" onClick={() => save('transparent')}
      aria-pressed={transparent}>
      <Swatch value="transparent"/><b>Transparent</b>
      {transparent && <Check size={15} aria-hidden="true"/>}
    </button>
    <form className="paint-custom" onSubmit={event => {
      event.preventDefault()
      if (valid) save(+opacity === 100 ? value : rgb + hex(+opacity / 100 * 255))
    }}>
      <strong>Custom color</strong>
      <section className="paint-values">
        <label className="paint-native" title="Pick a custom color">
          <Swatch value={valid ? value : color}/>
          <Pipette size={14} aria-hidden="true"/>
          <input type="color" aria-label={label + ' picker'} value={rgb}
            onChange={event => setCustom(event.target.value)}/>
        </label>
        <input type="text" aria-label="Custom color" placeholder="HEX or CSS" value={custom}
          aria-invalid={!!value && !CSS.supports('color', value)}
          onChange={event => {
            const next = event.target.value
            setCustom(next)
            if (/^#[\da-f]{4}([\da-f]{4})?$/i.test(next) || /^(rgba|hsla)\(/i.test(next)) setOpacity('100')
          }}/>
        <label className="paint-opacity">
          <input type="number" min={0} max={100} aria-label="Color opacity (%)" value={opacity}
            onChange={event => setOpacity(event.target.value)}/>
          <b aria-hidden="true">%</b>
        </label>
      </section>
      <Button label="Apply color" type="submit" isDisabled={!valid} size="sm" variant="primary"/>
    </form>
  </section>
}

export function ColorPicker({label, color, token, children, save}: ColorProps & {children: ReactNode}) {
  const request = useContext(RequestColors)
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const compact = useMediaQuery('(max-width: 47rem)')
  const name = label + ' palette'
  const close = () => setOpen(false)
  function toggle(next: boolean) {
    if (next) request()
    setOpen(next)
  }
  const content = open && <ColorOptions label={label} color={color} token={token} close={close}
    save={value => {save(value); close()}}/>
  const button = <button type="button" title={name} aria-label={name} className="paint-trigger"
    aria-haspopup="dialog" aria-expanded={open} ref={trigger} onClick={compact ? () => toggle(true) : undefined}>
    <Swatch value={color}/><ChevronDown size={12} aria-hidden="true"/>
  </button>
  return <section className="paint-field" title={token && token.variable + ' · ' + colorText(color)}>
    {children}
    {compact ? <>
      {button}
      <BottomSheet label={name} isOpen={open} onOpenChange={toggle} finalFocusRef={trigger}
        padding={0} height="hug">{content}</BottomSheet>
    </> : <Popover label={name} isOpen={open} onOpenChange={toggle} alignment="center" placement="start"
      width="min(20rem, calc(100vw - 2rem))" padding={0} hasCloseButton={false} content={content}>
      {button}
    </Popover>}
  </section>
}
