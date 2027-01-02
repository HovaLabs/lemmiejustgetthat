import { Button } from '@astryxdesign/core/Button'
import { IconButton } from '@astryxdesign/core/IconButton'
import { HStack } from '@astryxdesign/core/Layout'
import { FlipHorizontal2, FlipVertical2 } from 'lucide-react'
import type { Target } from '../../protocol'
import { scaleGroup, transformOf, transformStyle } from '../../transforms'
import { Field } from './Inspector'

export function TransformControls({target,original,style}: {target:Target; original?:Target; style:(patch:Record<string,string>) => void}) {
  const {angle,sx,sy} = transformOf(target)
  const baseline = original && transformOf(original)
  function reset() {
    if (!original || !baseline) return
    const patch = transformStyle(target,baseline)
    // The authored transform list remains live. Restore original individual
    // properties, including "none", and leave independent moves in place.
    if (!target.isLine) patch.rotate = original.styles.rotate || 'none'
    patch.scale = original.styles.scale || 'none'
    if (original.styles.display === 'inline' && target.styles.display === 'inline-block') patch.display = 'inline'
    style(patch)
  }
  return <>
    <HStack gap={2} vAlign="end">
      <Field label="Rotation (°)" type="number" value={String(Number(angle.toFixed(2)))}
        save={degrees => style(transformStyle(target,{angle:+degrees}))}/>
      <IconButton label="Flip horizontal" tooltip="Flip horizontal" icon={<FlipVertical2 size={16}/>}
        onClick={() => style(transformStyle(target,{sx:-sx}))}/>
      <IconButton label="Flip vertical" tooltip="Flip vertical" icon={<FlipHorizontal2 size={16}/>}
        onClick={() => style(transformStyle(target,{sy:-sy}))}/>
    </HStack>
    {target.structure === 'group' && <Field label="Scale (%)" type="number" min={1}
      value={String(Number((Math.abs(sx)*100).toFixed(2)))}
      save={percent => style(scaleGroup(target,+percent / (100*Math.abs(sx))))}/>}
    <Button label="Reset transforms" size="sm" variant="ghost" onClick={reset}
      isDisabled={!original || !baseline || (Math.abs(angle-baseline.angle) < .001 &&
        target.styles.scale === original.styles.scale && (target.isLine || target.styles.rotate === original.styles.rotate))}/>
  </>
}
