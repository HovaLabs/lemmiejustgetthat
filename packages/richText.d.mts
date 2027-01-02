import type { TextRun } from './protocol'
export function validLink(value: unknown): value is string
export function validRuns(value: unknown): value is TextRun[]
