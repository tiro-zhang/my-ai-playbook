import { useEffect, useRef, useState } from 'react'

// Serialize explicit actions, including slow reads and double clicks on confirmation.
export function useMaterialTask(step: string) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  const heading = useRef<HTMLHeadingElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  useEffect(() => {
    heading.current?.focus({ preventScroll: true })
    panel.current?.scrollTo(0, 0)
  }, [step])
  async function run(action: () => Promise<void>) {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    setError('')
    try {
      await action()
    } catch (e) {
      setError(e instanceof Error ? e.message : '操作失败，请稍后重试')
    } finally {
      setBusy(false)
      lock.current = false
    }
  }
  return { busy, run, error, setError, heading, panel }
}
