import {
  Activity,
  ArchiveRestore,
  BarChart3,
  Bookmark,
  FileInput,
  FileSearch,
  FileStack,
  FolderInput,
  Layers3,
  Puzzle,
  RefreshCw,
  ScanLine,
  Settings2,
  SquareCheckBig,
  Upload,
  type LucideIcon,
} from 'lucide-react'
import { Dialog } from './Reader'
import { useCare, type CareView } from './Care'
import type { Management } from './model'

type Entry = { label: string; Icon: LucideIcon; run: () => void }

export function AdvancedManagement({
  close,
  dismiss,
  manage,
  plugins,
  batch,
  templates,
  stats,
}: {
  close: () => void
  dismiss: () => void
  manage: (action: Management) => void
  plugins: () => void
  batch: () => void
  templates: () => void
  stats: () => void
}) {
  const care = useCare()
  const openCare = (view: CareView) => {
    dismiss()
    care(view)
  }
  const groups: { name: string; entries: Entry[] }[] = [
    {
      name: '内容整理',
      entries: [
        { label: '导入 Markdown', Icon: FileInput, run: () => manage({ mode: 'markdown' }) },
        { label: '扫描本机规则', Icon: FileSearch, run: () => manage({ mode: 'scanRules' }) },
        { label: '扫描本机 Skill', Icon: ScanLine, run: () => manage({ mode: 'import' }) },
        { label: '组合使用', Icon: Layers3, run: () => manage({ mode: 'compose' }) },
        { label: '批量选择', Icon: SquareCheckBig, run: batch },
        { label: '模板中心', Icon: FileStack, run: templates },
      ],
    },
    {
      name: 'Skill 与工具',
      entries: [
        { label: '同步到工具', Icon: Upload, run: () => manage({ mode: 'multi' }) },
        { label: '同步到 Codex', Icon: Upload, run: () => manage({ mode: 'export' }) },
        { label: '管理工具', Icon: Settings2, run: () => manage({ mode: 'tools' }) },
        { label: '同步状态', Icon: RefreshCw, run: () => openCare({ type: 'status' }) },
      ],
    },
    {
      name: '插件与收藏',
      entries: [
        { label: '插件库', Icon: Puzzle, run: plugins },
        { label: '扫描插件', Icon: FolderInput, run: () => manage({ mode: 'scanPlugins' }) },
        { label: '开源收藏', Icon: Bookmark, run: () => manage({ mode: 'collection' }) },
      ],
    },
    {
      name: '维护与恢复',
      entries: [
        { label: '查看统计', Icon: BarChart3, run: stats },
        { label: '健康检查', Icon: Activity, run: () => openCare({ type: 'health' }) },
        { label: '回收站', Icon: ArchiveRestore, run: () => manage({ mode: 'trash' }) },
      ],
    },
  ]
  return (
    <Dialog wide close={close}>
      <div className="advanced-management">
        <h2 data-first tabIndex={-1}>
          高级管理
        </h2>
        <p className="help">低频整理、同步和维护功能集中在这里。</p>
        {groups.map((group) => (
          <section key={group.name}>
            <h3>{group.name}</h3>
            <div className="advanced-grid">
              {group.entries.map(({ label, Icon, run }) => (
                <button key={label} onClick={run}>
                  <Icon />
                  {label}
                </button>
              ))}
            </div>
          </section>
        ))}
      </div>
    </Dialog>
  )
}
