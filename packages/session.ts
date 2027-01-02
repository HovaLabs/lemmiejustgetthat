import type { Edit } from './protocol'

export type Status = 'editing' | 'pending' | 'sending' | 'queued' | 'applying' | 'verifying' | 'failed' | 'complete'
export interface Draft {
  edits: Edit[]
  redo: Edit[]
  redoBatchSize?: number // Undo all can be reversed by a single Redo.
}
export interface Update {
  status: Status
  id?: string
  message?: string
  waiting: boolean
  direct: boolean
  revision: number
}
export interface Session extends Update {
  cwd: string
  previewUrl: string
  targetUrl: string
  draft: Draft
}

// Editor link carries #<token>. Send Authorization: Bearer <token> to /api/*.
// GET session -> Session, PUT draft (Draft) -> {revision}, POST apply ({edits}) -> Session,
// POST retry ({id}) resends a pending batch. POST reopen ({}) unlocks a pending/failed draft.
// WebSocket /api/live?token=<token> sends Update on connection and status changes.
