import { Button } from '@astryxdesign/core/Button'
import { HStack } from '@astryxdesign/core/Layout'
import { Text } from '@astryxdesign/core/Text'
import { Circle, MoveHorizontal, RotateCcw, Spline, X } from 'lucide-react'
import type { Change, Target, TextPath } from '../../protocol'
import { Field, Select } from './Inspector'

type Props = {
  target: Target
  commit: (change: Change) => void
  draw: () => void
  drawing: boolean
}

function initialRadius(target: Target) {
  // Start with a readable arc of roughly half a circle. The element's box can
  // span an entire row even when the text itself is only a few letters.
  const size = parseFloat(target.styles['font-size']) || 16
  const tracking = parseFloat(target.styles['letter-spacing']) || 0
  const length = [...target.text].length * (size * .56 + tracking)
  return Math.min(5000, Math.max(4, Math.ceil(Math.max(size * 1.5, length / Math.PI))))
}

export function TextPathControls({target, commit, draw, drawing}: Props) {
  const path = target.textPath
  const save = (value: TextPath | null) => commit({kind:'text-path', path:value})
  const circle = path?.type === 'circle'
  const createCircle = () => save({
    type:'circle', radius:initialRadius(target), offset:0,
    baseline:path?.baseline ?? 0, reverse:path?.reverse ?? false, fit:path?.fit ?? false
  })

  if (drawing) return <>
    <Text type="supporting" color="secondary">
      Drag to draw a curve, or click a line or shape to follow its outline. Press Esc to cancel.
    </Text>
    <Button label="Cancel drawing" size="sm" icon={<X size={15}/>} onClick={draw}/>
  </>

  return <>
    <HStack className="selection-actions" wrap="wrap" gap={1}>
      <Button label="Circle text" size="sm" icon={<Circle size={15}/>} isDisabled={circle}
        onClick={createCircle}/>
      <Button label="Draw text path" size="sm" icon={<Spline size={15}/>}
        tooltip="Draw a curve or use the outline of an existing line or shape" onClick={draw}/>
    </HStack>
    {path && <>
      {circle && <HStack className="pair">
        <Field label="Radius (px)" type="number" min={4} max={5000} value={String(path.radius)}
          save={v => save({...path, radius:+v})}/>
        <Field label="Angle (°)" type="number" min={-360} max={360} value={String(path.offset)}
          save={v => save({...path, offset:+v})}/>
      </HStack>}
      <HStack className="pair" vAlign="end">
        {!circle && <Field label="Start (%)" type="number" min={0} max={100} value={String(path.offset)}
          save={v => save({...path, offset:+v})}/>}
        <Field label="Baseline (px)" type="number" min={-1000} max={1000} value={String(path.baseline)}
          save={v => save({...path, baseline:+v})}/>
        {circle && <FitToggle path={path} save={save}/>}
      </HStack>
      <Select label="Orientation" value={path.reverse ? 'reverse' : 'normal'}
        values={circle ? {normal:'Clockwise', reverse:'Counterclockwise'} : {normal:'Forward', reverse:'Reverse'}}
        onChange={value => save({...path, reverse:value === 'reverse'})}/>
      {!circle && <FitToggle path={path} save={save}/>}
      <Text type="supporting" color="secondary">
        {circle ? 'Drag the diamond to rotate the text and the round handle to resize the circle.'
          : 'Drag a point to reshape the path. Use its square handles to adjust the curve.'}
      </Text>
      <Button label="Remove text path" size="sm" variant="ghost" icon={<RotateCcw size={15}/>}
        tooltip="Restore straight text" onClick={() => save(null)}/>
    </>}
  </>
}

function FitToggle({path, save}: {path: TextPath; save: (value: TextPath) => void}) {
  return <button type="button" className="flow-wrap" aria-pressed={path.fit}
    title="Space the letters to fill the available path" onClick={() => save({...path, fit:!path.fit})}>
    <MoveHorizontal size={15} aria-hidden="true"/> Fit to path
  </button>
}
