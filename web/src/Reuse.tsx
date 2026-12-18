import { useEffect, useState } from 'react'
import { Braces, Copy, RotateCcw } from 'lucide-react'
import { variablePattern } from '../ui/common'
import { type Note, kind } from './model'
import { isMaterial } from '../shared/materials.mjs'

export function snippet(n: Note) {
  return n.info.prompt ?? n.reuse?.snippet
}
export const canFill = (n: Note) => !isMaterial(kind(n)) && !!snippet(n)?.match(variablePattern)
type RecordOfSteps = { key: string; done: number[]; generation?: number }
type SavedSteps = Record<string, RecordOfSteps>
const storeKey = (id: string) => 'sop-progress-' + id
function read(id: string): SavedSteps {
  try {
    const raw = JSON.parse(localStorage.getItem(storeKey(id)) || '{}')
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw
  } catch {}
  return {}
}
export function useProgress(id: string, notify: (message: string) => void) {
  const [progress, setProgress] = useState<SavedSteps>(() => read(id))
  useEffect(() => {
    if (!id) return
    setProgress(read(id))
    function sync(event: StorageEvent) {
      if (event.key === storeKey(id)) setProgress(read(id))
    }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [id])
  function done(n: Note) {
    const item = progress[n.path],
      steps = n.reuse?.steps
    if (
      !steps ||
      item?.key !== n.reuse?.key ||
      (item?.generation ?? 0) !== (n.generation ?? 0) ||
      !Array.isArray(item?.done)
    )
      return []
    return [...new Set(item.done.filter((i) => Number.isInteger(i) && i >= 0 && i < steps.length))]
  }
  function update(n: Note, next: number[]) {
    if (!n.reuse || !id) return
    const value = { ...progress }
    if (next.length) value[n.path] = { key: n.reuse.key, done: next, generation: n.generation }
    else delete value[n.path]
    setProgress(value)
    try {
      localStorage.setItem(storeKey(id), JSON.stringify(value))
    } catch {
      notify('浏览器无法保存进度，当前页仍可继续勾选。')
    }
  }
  return { done, update }
}
export type Progress = ReturnType<typeof useProgress>

export function RunSteps({ note: n, progress }: { note: Note; progress: Progress }) {
  const steps = n.reuse?.steps || []
  if (!steps.length) return null
  const done = progress.done(n)
  return (
    <section className="steps">
      <div className="between">
        <h2>执行清单</h2>
        <div className="flex">
          <small role="status">
            {done.length === steps.length
              ? '已完成全部步骤'
              : done.length + ' / ' + steps.length + ' 已完成'}
          </small>
          {!!done.length && (
            <button className="link" onClick={() => progress.update(n, [])}>
              <RotateCcw />
              重置进度
            </button>
          )}
        </div>
      </div>
      <progress aria-label="执行进度" value={done.length} max={steps.length} />
      {steps.map((step, index) => (
        <label key={index}>
          <input
            type="checkbox"
            checked={done.includes(index)}
            onChange={(e) =>
              progress.update(
                n,
                e.target.checked ? [...done, index] : done.filter((i) => i !== index),
              )
            }
          />
          <span>{step}</span>
        </label>
      ))}
      <small>只在此浏览器记录进度，步骤变化后重新开始。原文和验证状态保持不变。</small>
    </section>
  )
}

export function Reusable({
  note,
  fill,
  copy,
}: {
  note: Note
  fill: () => void
  copy: (value: string) => void
}) {
  const text = snippet(note)
  if (!text) return null
  const hasFields = canFill(note)
  return (
    <section className="reuse">
      <div className="between">
        <h2>{kind(note) === 'prompts' ? '提示词' : '可复用文本'}</h2>
        <div className="flex">
          {hasFields && (
            <button className="primary" onClick={fill}>
              <Braces />
              填入变量
            </button>
          )}
          <button className="secondary" onClick={() => copy(text)}>
            <Copy />
            复制原文
          </button>
        </div>
      </div>
      <pre>
        {text
          .split(variablePattern)
          .map((part, i) => (i % 2 ? <mark key={i}>{'{{' + part + '}}'}</mark> : part))}
      </pre>
    </section>
  )
}
