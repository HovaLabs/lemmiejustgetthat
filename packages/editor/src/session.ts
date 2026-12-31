import {useEffect, useRef, useState} from 'react'
import type {Draft, Session, Update} from '../../session'

const key = 'visual-edit-token'
if (location.hash) {
  sessionStorage.setItem(key, location.hash.slice(1))
  history.replaceState(null, '', location.pathname + location.search)
}
const token = sessionStorage.getItem(key) || ''

export async function request<T>(name: string, body?: unknown): Promise<T> {
  const result = await fetch('/api/' + name, {
    method: name === 'draft' ? 'PUT' : body ? 'POST' : 'GET',
    headers: {'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json'},
    body: body ? JSON.stringify(body) : undefined,
    cache: 'no-store',
  })
  if (result.status === 401 || result.status === 403) throw Error('Open the full editor link from your coding agent to reconnect.')
  const data = await result.json()
  if (!result.ok) throw Error(data.error || 'Could not reach the local editor.')
  return data
}

export function useSession(initial: Session, notify: (message: string) => void) {
  const [state, setState] = useState<Update>(initial)
  const [draft, setDraft] = useState(initial.draft)
  const [saving, setSaving] = useState(false)
  const [unsaved, setUnsaved] = useState(false)
  const [busy, setBusy] = useState(false)
  const [version, setVersion] = useState(0)
  const [online, setOnline] = useState(true)
  const completed = useRef(initial.status === 'complete' ? initial.id : undefined)
  const queue = useRef(Promise.resolve())
  const latest = useRef(draft)
  const dirty = useRef(false)
  const locked = busy || (state.status !== 'editing' && state.status !== 'complete')

  useEffect(() => {
    let active = true
    let socket: WebSocket
    let retry: ReturnType<typeof setTimeout>
    function connect() {
      socket = new WebSocket('ws://' + location.host + '/api/live?token=' + encodeURIComponent(token))
      socket.onopen = () => setOnline(true)
      socket.onmessage = ({data}) => {
        const next = JSON.parse(data) as Update
        setState(current => current.revision > next.revision ? current : next)
        if (next.status === 'complete' && next.id !== completed.current) {
          completed.current = next.id
          latest.current = {edits: [], redo: []}
          setDraft(latest.current)
          setVersion(v => v + 1)
          notify(next.message || 'Applied and checked. Your page is ready.')
        }
      }
      socket.onclose = () => {
        if (!active) return
        setOnline(false)
        retry = setTimeout(connect, 2500)
      }
    }
    connect()
    return () => { active = false; clearTimeout(retry); socket.close() }
  }, [notify])

  useEffect(() => {
    const prevent = (e: BeforeUnloadEvent) => { if (dirty.current) e.preventDefault() }
    window.addEventListener('beforeunload', prevent)
    return () => window.removeEventListener('beforeunload', prevent)
  }, [])

  // Queue writes so a slow save can never replace a later edit or race Apply.
  function update(next: Draft) {
    if (locked || next === latest.current) return
    latest.current = next
    setDraft(next)
    dirty.current = true
    setSaving(true)
    queue.current = queue.current.then(async () => {
      if (latest.current !== next) return
      try {
        await request('draft', next)
        if (latest.current === next) {
          dirty.current = false
          setUnsaved(false)
        }
      } catch (err) {
        setUnsaved(true)
        notify('Draft not saved. ' + (err as Error).message)
      } finally {
        if (latest.current === next) setSaving(false)
      }
    })
  }
  async function submit(action: 'apply' | 'reopen' | 'retry') {
    if (busy) return
    setBusy(true)
    try {
      await queue.current
      const result = await request<Session>(action, action === 'apply' ? {edits: latest.current.edits} : {id: state.id})
      if (result.id && result.id === completed.current) return
      latest.current = result.draft
      setDraft(result.draft)
      setState(current => current.revision > result.revision ? current : result)
      dirty.current = false
      setUnsaved(false)
    } catch (err) {
      notify((err as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return {state, draft, version, locked, busy, saving, unsaved, online, update, submit, latest}
}
