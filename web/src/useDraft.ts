import type { FormValues } from './AssetFields'
import { useState, useEffect, useRef } from 'react'
import { api, type DraftRef, type Kind } from './model'
export type Fields = {
  name: string
  text: string
  category: Kind
  folder: string
  slug: string
  form?: FormValues
  duplicate?: boolean
  path?: string
  base?: string
  source?: { path: string; content: string; revision: string }
}
export type Stored = DraftRef & { fields: Fields }

export function useDraft(initial: Fields, stored?: Stored) {
  const [fields, setFields] = useState(initial)
  const [ref, setRef] = useState<DraftRef | undefined>(
    stored && { id: stored.id, revision: stored.revision },
  )
  const [pending, setPending] = useState(false)
  const [status, setStatus] = useState(stored ? '草稿已暂存' : '尚未修改')
  const [failure, setFailure] = useState('')
  const version = useRef(ref)
  const latest = useRef(fields)
  const queue = useRef<Promise<unknown>>(Promise.resolve())
  const timer = useRef(0)
  const stopped = useRef(false)
  function persist() {
    clearTimeout(timer.current)
    const snapshot = latest.current
    setStatus('暂存中…')
    const next = queue.current.then(async () => {
      const fresh = await api<DraftRef>('drafts', { ...version.current, fields: snapshot })
      version.current = fresh
      setRef(fresh)
      if (snapshot === latest.current) {
        setPending(false)
        setStatus('草稿已暂存')
        setFailure('')
      }
      return fresh
    })
    queue.current = next.catch((e) => {
      setPending(true)
      setFailure(e.message)
      setStatus('暂存失败')
    })
    return next
  }
  function change(changes: Partial<Fields>) {
    if (stopped.current) return
    latest.current = { ...latest.current, ...changes }
    setFields(latest.current)
    setPending(true)
    setStatus('尚未暂存')
    clearTimeout(timer.current)
    timer.current = window.setTimeout(() => void persist().catch(() => {}), 1000)
  }
  async function discard() {
    stopped.current = true
    clearTimeout(timer.current)
    await queue.current
    try {
      if (version.current)
        await api('drafts/' + version.current.id + '/discard', { revision: version.current.revision })
    } catch (e) {
      stopped.current = false
      throw e
    }
  }
  useEffect(() => {
    function guard(e: BeforeUnloadEvent) {
      e.preventDefault()
      e.returnValue = true
    }
    if (pending) window.addEventListener('beforeunload', guard)
    return () => window.removeEventListener('beforeunload', guard)
  }, [pending])
  useEffect(() => () => clearTimeout(timer.current), [])
  // Only detach after the queue has settled and the note was saved, discarded or handed to the editor.
  function detach() {
    clearTimeout(timer.current)
    version.current = undefined
    latest.current = initial
    stopped.current = false
    setRef(undefined)
    setFields(initial)
    setStatus('尚未修改')
    setPending(false)
    setFailure('')
  }
  return { change, persist, discard, pending, fields, status, ref, failure, detach }
}

// The compact note and the full editor use the same staging and publication rules.
export async function stage(file: File, persist: () => Promise<DraftRef>) {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 4194304)
    throw Error('仅可粘贴 4 MiB 以内的静态 PNG、JPEG 或 WebP。')
  const draft = await persist()
  const { name } = await api<{ name: string }>('drafts/' + draft.id + '/images', file)
  return '![图片](draft-image/' + name + ')'
}
