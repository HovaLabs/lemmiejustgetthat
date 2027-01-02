export type Scope = 'instance' | 'page' | 'all'
export type Device = 'adaptive' | 'mobile' | 'tablet' | 'desktop'
export interface Target {
  selector: string
  tag: string
  text: string
  attributes: Record<string, string>
  route: string
  box: { x: number; y: number; width: number; height: number }
  styles: Record<string, string> // computed, kebab-case
  parent?: string
  parentLayout?: Record<string, string>
  siblings?: string[]
  source?: string
  canEditText: boolean
  isTextBox?: boolean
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
  | { kind: 'text'; text: string }
  | { kind: 'image'; src: string; name: string; width: number; height: number }
  | { kind: 'line'; angle: number; thickness: number; color: string }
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
export interface LinePath {
  kind: 'path'
  width: number // reference width for the line's centered, unrotated coordinate system
  points: PathPoint[]
}
export type Change =
  | Insertion
  | LinePath
  | { kind: 'delete' }
  | { kind: 'style'; styles: Record<string, string> } // CSS kebab-case
  | { kind: 'text'; text: string }
  | { kind: 'image'; src: string; name: string } // data URL
  | { kind: 'move'; anchor: string; position: 'before' | 'after' | 'inside' }
  | { kind: 'layer'; direction: 'front' | 'back' }
  | { kind: 'note'; text: string }
export type ToBridge =
  | { type: 'place'; content: InsertContent | null }
  | { type: 'place-center' }
  | { type: 'select'; target: Target }
  | { type: 'sync'; edits: Edit[]; editing: boolean; free: boolean; scope: Scope; device: Device }
  | { type: 'parent' | 'deselect' | 'delete' | 'ping' | 'flush' }
export type FromBridge =
  | { type: 'cancel-place' }
  | { type: 'ready'; route: string }
  | { type: 'contextmenu'; target: Target; others?: Target[]; x: number; y: number }
  | { type: 'selection'; target: Target | null; others?: Target[] }
  | { type: 'edit'; edit: Edit }
  | { type: 'edits'; edits: Edit[] }
  | { type: 'undo' | 'redo' | 'flushed' }
  | { type: 'typing'; active: boolean }
  | { type: 'warning'; message: string }
