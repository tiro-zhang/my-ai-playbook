import { useEffect, useRef, useState } from 'react'
import { ChevronDown, ChevronRight, ChevronLeft, type LucideIcon } from 'lucide-react'

export type Choice =
  | { label: string; Icon: LucideIcon; run: () => void }
  | { label: string; Icon: LucideIcon; children: Choice[] }

export function ActionMenu({
  label,
  icon: Icon,
  choices,
  align = 'right',
  compact = false,
  ariaLabel,
}: {
  label: string
  icon: LucideIcon
  choices: Choice[]
  align?: 'left' | 'right'
  compact?: boolean
  ariaLabel?: string
}) {
  const [open, setOpen] = useState(false)
  const [sub, setSub] = useState<string>()
  const trigger = useRef<HTMLButtonElement>(null)
  const root = useRef<HTMLDivElement>(null)
  const popup = useRef<HTMLDivElement>(null)
  const branch = choices.find((c) => c.label === sub)
  const items = branch && 'children' in branch ? branch.children : choices
  function dismiss(focus = true) {
    setOpen(false)
    setSub(undefined)
    if (focus) trigger.current?.focus({ preventScroll: true })
  }
  useEffect(() => {
    if (!open) return
    function outside(e: Event) {
      if (!root.current?.contains(e.target as Node)) dismiss(false)
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('focusin', outside)
    popup.current?.querySelector('button')?.focus({ preventScroll: true })
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('focusin', outside)
    }
  }, [open, sub])
  return (
    <div
      ref={root}
      className={'action-menu align-' + align + (compact ? ' compact-menu' : '')}
      onKeyDown={(e) => {
        if (!open) return
        if (e.key === 'Escape') {
          e.preventDefault()
          e.stopPropagation()
          if (sub) setSub(undefined)
          else dismiss()
        }
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault()
          const options = Array.from(popup.current!.querySelectorAll('button'))
          const index = options.indexOf(document.activeElement as HTMLButtonElement)
          options[
            (index + (e.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length
          ].focus()
        }
      }}
    >
      <button
        ref={trigger}
        className={compact ? 'icon menu-trigger' : undefined}
        aria-label={ariaLabel || (compact ? label : undefined)}
        title={compact ? label : undefined}
        aria-expanded={open}
        onClick={() => (open ? dismiss() : setOpen(true))}
      >
        <Icon />
        {!compact && label}
        {!compact && <ChevronDown />}
      </button>
      {open && (
        <div
          ref={popup}
          role="group"
          aria-label={sub || ariaLabel || label}
          className="menu-options"
        >
          {sub && (
            <button onClick={() => setSub(undefined)}>
              <ChevronLeft />
              返回{label}
            </button>
          )}
          {items.map((choice) => (
            <button
              key={choice.label}
              onClick={() => {
                if ('children' in choice) return setSub(choice.label)
                dismiss()
                choice.run()
              }}
            >
              <choice.Icon />
              {choice.label}
              {'children' in choice && <ChevronRight />}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
