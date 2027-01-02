import { Button } from '@astryxdesign/core/Button'
import { HStack } from '@astryxdesign/core/Layout'
import { Text } from '@astryxdesign/core/Text'
import { Orbit, RotateCcw } from 'lucide-react'
import type { Change, RadialRepeat, Target } from '../../protocol'
import { Field, Select } from './Inspector'

type Commit = (change: Change) => void

export function CreateRepeat({target, commit}: {target: Target; commit: Commit}) {
  function create() {
    const {width, height} = target.localSize ?? target.box
    // Six items have one radius between neighbors. Allow room for the
    // corners of boxes and freehand paths when they turn with the circle.
    const size = target.shape?.type === 'rectangle' || target.shape?.type === 'path'
      ? Math.hypot(width,height) * 1.05 : Math.max(width,height) * 1.2
    const radius = Math.min(10000, Math.max(1, Math.ceil(size)))
    commit({kind:'repeat', repeat:{count:6, radius, spacing:null, rotate:true}})
  }
  return <Button label="Create repeat" size="sm" variant="secondary" icon={<Orbit size={15}/>}
    tooltip="Arrange linked copies of this shape around a circle" onClick={create}/>
}

export function RepeatControls({repeat, commit}: {repeat: RadialRepeat; commit: Commit}) {
  const save = (value: RadialRepeat | null) => commit({kind:'repeat', repeat:value})
  const update = (patch: Partial<RadialRepeat>) => save({...repeat, ...patch})
  const spacing = repeat.spacing ?? Number((360 / repeat.count).toFixed(2))
  return <>
    <Text type="supporting" color="secondary">Edit the main shape to update all {repeat.count} instances. Drag the round handle for radius and the square for spacing.</Text>
    <HStack className="pair">
      <Field label="Instances" type="number" min={2} max={100} value={String(repeat.count)}
        save={v => update({count:Math.round(+v)})}/>
      <Field label="Radius (px)" type="number" min={1} max={10000} value={String(repeat.radius)}
        save={v => update({radius:+v})}/>
    </HStack>
    <HStack className="pair" vAlign="end">
      <Field label="Spacing (°)" type="number" min={0.1} max={360} value={String(spacing)}
        save={v => update({spacing:+v})}/>
      <Button label="Even spacing" size="sm" variant="secondary" isDisabled={repeat.spacing === null}
        tooltip="Space all instances evenly around the circle" onClick={() => update({spacing:null})}/>
    </HStack>
    <Select label="Orientation" value={repeat.rotate ? 'rotate' : 'fixed'}
      values={{rotate:'Follow circle', fixed:'Keep upright'}}
      onChange={value => update({rotate:value === 'rotate'})}/>
    <Button label="Remove repeat" size="sm" variant="ghost" icon={<RotateCcw size={15}/>}
      tooltip="Keep only the main shape" onClick={() => save(null)}/>
  </>
}
