import { DropdownMenu } from '@astryxdesign/core/DropdownMenu'
import { Circle, PenTool, Pentagon, RectangleHorizontal, Shapes, Star } from 'lucide-react'
import type { Shape } from '../../protocol'

export const shapeNames = {rectangle:'Rectangle', circle:'Circle', polygon:'Polygon', star:'Star', path:'Closed path'}
const tools = [
  ['rectangle', RectangleHorizontal], ['circle', Circle], ['polygon', Pentagon], ['star', Star], ['path', PenTool]
] as const

export const defaultPaint = {fill:'#c8b6ff', stroke:'#141513'}

export function ShapeMenu({active, disabled, choose, onOpenChange, confirm}: {
  active?: Shape['type'], disabled: boolean, choose: (shape:Shape) => void, onOpenChange:(open:boolean) => void,
  confirm:() => void
}) {
  const ActiveIcon = tools.find(([type]) => type === active)?.[1] ?? Shapes
  return <DropdownMenu placement="above" alignment="end" menuWidth="11rem" onOpenChange={onOpenChange}
    renderTrigger={props => <button {...props} className="tool" disabled={disabled} title="Shapes"
      onKeyDown={event => {
        if (event.key === 'Enter' && active && !props['aria-expanded']) {
          event.preventDefault()
          confirm()
        } else props.onKeyDown?.(event)
      }}
      aria-label="Shapes" aria-pressed={!!active}>
      <ActiveIcon size={17} aria-hidden="true"/><b>Shapes</b>
    </button>}
    items={tools.map(([type, Icon]) => ({
      label:type === 'path' ? 'Pen' : shapeNames[type], icon:<Icon size={16}/>,
      onClick:() => choose({
        type, width:120, height:120, ...defaultPaint, strokeWidth:2,
        ...(type === 'star' ? {starPoints:5,tipAngle:36} : type === 'polygon' ? {sides:5} : type === 'path' ? {points:[]} : {})
      })
    }))}/>
}
