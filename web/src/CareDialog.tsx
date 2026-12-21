import type { ReactNode } from 'react'
import { type LucideIcon } from 'lucide-react'
import { Dialog } from './Reader'

export function CareDialog({
  title,
  subtitle,
  close,
  icon: Icon,
  busy,
  children,
  footer,
}: {
  title: string
  subtitle?: string
  icon: LucideIcon
  close: () => void
  busy?: boolean
  children: ReactNode
  footer?: ReactNode
}) {
  return (
    <Dialog wide close={close} busy={busy}>
      <div className="manage-panel care-panel">
        <header className="manage-header">
          <span className="manage-icon">
            <Icon />
          </span>
          <div>
            <h2 data-first tabIndex={-1}>
              {title}
            </h2>
            {subtitle && <p>{subtitle}</p>}
          </div>
        </header>
        <div className="manage-body">{children}</div>
        <div className="manage-footer">
          <button type="button" className="secondary" disabled={busy} onClick={close}>
            返回
          </button>
          {footer}
        </div>
      </div>
    </Dialog>
  )
}
