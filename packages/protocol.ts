export type Scope = 'instance' | 'page' | 'all'
export type Device = 'adaptive' | 'mobile' | 'tablet' | 'desktop'
export type ThemeColor = { name:string; value:string; variable?:string }
export type ColorBindings = Record<string, ThemeColor>
export type FontFile = {path:string; family:string; weight:string; style:string}
export type FontSample = {sample:string; weight:string; style:string}
export type PageFont = {family:string; sources:string[]}
export type CanvasCommand = 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom' |
  'horizontal' | 'vertical' | 'group' | 'ungroup' | 'auto-layout' | 'duplicate'
export interface LayerNode {
  selector: string
  parent?: string
  tag: string
  name: string
  source?: string
  hidden: boolean
  locked: boolean
  container: boolean
}
export interface Target {
  selector: string
  tag: string
  text: string
  attributes: Record<string, string>
  route: string
  box: { x: number; y: number; width: number; height: number }
  localSize?: {width:number; height:number} // border box before 2D transforms
  styles: Record<string, string> // computed, kebab-case
  parent?: string
  parentLayout?: Record<string, string>
  siblings?: string[]
  source?: string
  canEditText: boolean
  canCurveText?: boolean
  textPath?: TextPath
  isTextBox?: boolean
  isLine?: boolean
  shape?: Shape
  structure?: 'frame' | 'group'
  sizing?: {width: string; height: string}
  pathLength?: number // length along the curved stroke, in CSS pixels
}
export interface Edit {
  id: string
  group?: string // Per-target edits made together share one undo step.
  target: Target
  viewport: { width: number; height: number }
  scope: Scope
  device: Device
  change: Change
}
export type InsertContent =
  | { kind: 'frame'; height: number }
  | { kind: 'text'; text: string }
  | { kind: 'image'; src: string; name: string; width: number; height: number }
  | { kind: 'line'; angle: number; thickness: number; color: string }
  | { kind: 'shape'; shape: Shape }
export interface Insertion {
  kind: 'insert'
  content: InsertContent
  container: Target
  x: number // left and top (midpoint for lines) as fractions of the original container
  y: number
  scroll?: { left: number; top: number } // scroll inside the container, in CSS pixels
  width: number // initial CSS pixels, or line length
}
export interface PathPoint {
  x: number
  y: number
  in?: {x: number; y: number} // cubic control offsets from this point
  out?: {x: number; y: number}
}
export type TextPath = {
  offset: number // degrees clockwise from noon (circle), percent from start (path)
  baseline: number // CSS pixels above the baseline, following the reading direction
  reverse: boolean
  fit: boolean
} & (
  | {type:'circle'; radius:number}
  | {type:'path'; points:PathPoint[]; closed:boolean} // CSS pixels from the text box center
)
export interface RadialRepeat {
  count: number // Includes the original at 12 o'clock.
  radius: number // CSS pixels in the layer's local coordinate system.
  spacing: number | null // Clockwise degrees per step, null for a full circle.
  rotate: boolean
}
export interface Shape {
  repeat?: RadialRepeat
  type: 'rectangle' | 'circle' | 'polygon' | 'star' | 'path'
  width: number // SVG reference dimensions in CSS pixels before resizing
  height: number
  fill: string
  stroke: string
  strokeWidth: number
  radius?: number
  sides?: number
  starPoints?: number // Number of outer tips
  tipAngle?: number // Interior angle in degrees at each star tip
  points?: PathPoint[] // Closed, with the last segment returning to point zero.
}
export type ShapeProperties = Partial<Pick<Shape, 'fill' | 'stroke' | 'strokeWidth' | 'radius' | 'sides' | 'starPoints' | 'tipAngle'>>
export interface LinePath {
  kind: 'path'
  width: number // reference width for the line's centered, unrotated coordinate system
  points: PathPoint[]
}
export interface TextRange {
  start: number // UTF-16 offsets in the edited text of one source run
  end: number
  weight?: number
  color?: string
  underline?: boolean
  strike?: boolean
  href?: string | null // null removes a link in the source
}
export interface TextRun {
  before: string
  text: string
  ranges: TextRange[]
}
export type Change =
  | { kind: 'text-path'; path: TextPath | null }
  | { kind: 'rich-text'; runs: TextRun[] }
  | Insertion
  | LinePath
  | { kind: 'shape'; properties: ShapeProperties }
  | { kind: 'repeat'; repeat: RadialRepeat | null }
  | { kind: 'shape-path'; points: PathPoint[] }
  | { kind: 'duplicate'; source: Target; dx: number; dy: number }
  | { kind: 'wrap'; layout: 'group' | 'row' | 'column'; members: Target[]; gap: number }
  | { kind: 'ungroup' }
  | { kind: 'visibility'; hidden: boolean }
  | { kind: 'delete' }
  | { kind: 'style'; styles: Record<string, string>; fontFiles?: FontFile[] } // CSS kebab-case
  | { kind: 'text'; text: string }
  | { kind: 'image'; src: string; name: string } // data URL
  | { kind: 'move'; anchor: string; position: 'before' | 'after' | 'inside' }
  | { kind: 'layer'; direction: 'front' | 'back' }
  | { kind: 'note'; text: string }
export type ToBridge =
  | { type:'preview-font-size'; size:number | null }
  | { type:'draw-text-path'; active:boolean }
  | { type:'request-fonts'; id:string }
  | ({ type:'font-sample'; id:string; family:string } & FontSample)
  | { type:'font-assets'; files:(FontFile & {bytes:ArrayBuffer})[] }
  | { type: 'request-colors' }
  | { type: 'arrow'; dx: number; dy: number; shift: boolean }
  | { type: 'command'; action: CanvasCommand }
  | { type: 'layer-action'; selector: string; action: 'select' | 'hover' | 'lock' | 'hide' | 'rename' | 'move'; value?: string; position?: 'inside' | 'before' | 'after'; shift?: boolean }
  | { type: 'place'; content: InsertContent | null }
  | { type: 'place-center' }
  | { type: 'select'; target: Target }
  | { type: 'sync'; edits: Edit[]; editing: boolean; free: boolean; scope: Scope; device: Device; scale?: number; showLayers?: boolean; lastArrow?: string }
  | { type: 'parent' | 'deselect' | 'delete' | 'ping' | 'flush' }
export type FromBridge =
  | { type:'drawing-text-path'; active:boolean }
  | ({ type:'fonts'; id:string; families:PageFont[] } & FontSample)
  | { type:'font-sample'; id:string; image:string }
  | { type: 'theme-colors'; colors: ThemeColor[] }
  | { type: 'layers'; layers: LayerNode[] }
  | { type: 'frame-tool' }
  | { type: 'cancel-place' }
  | { type: 'ready'; route: string }
  | { type: 'contextmenu'; target: Target; others?: Target[]; bindings?: ColorBindings; x: number; y: number }
  | { type: 'selection'; target: Target | null; others?: Target[]; bindings?: ColorBindings }
  | { type: 'edit'; edit: Edit }
  | { type: 'edits'; edits: Edit[]; fromArrow?: boolean }
  | { type: 'undo' | 'redo' | 'flushed' }
  | { type: 'typing'; active: boolean }
  | { type: 'warning'; message: string }
