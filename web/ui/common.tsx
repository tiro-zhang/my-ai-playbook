import type { ReactNode } from 'react'
import { CodeXml, Timer, GraduationCap, PenLine, BriefcaseBusiness } from 'lucide-react'
export const variablePattern = /\{\{([^{}\n]+)\}\}/g
export function when(time: number) {
  const min = Math.floor((Date.now() - time) / 60_000)
  if (min < 1) return '刚刚'
  if (min < 60) return min + ' 分钟前'
  if (min < 1440) return Math.floor(min / 60) + ' 小时前'
  if (min < 2880) return '昨天'
  if (min < 10080) return Math.floor(min / 1440) + ' 天前'
  const d = new Date(time)
  return d.getMonth() + 1 + ' 月 ' + d.getDate() + ' 日'
}
export const sceneIcons = {
  软件研发: CodeXml,
  个人生产力: Timer,
  学习研究: GraduationCap,
  写作表达: PenLine,
  日常办公: BriefcaseBusiness,
}
export function IconButton({
  label,
  children,
  onClick,
  pressed,
  className = '',
  disabled = false,
}: {
  label: string
  children: ReactNode
  onClick: () => void
  pressed?: boolean
  className?: string
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      className={'icon ' + className}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </button>
  )
}
