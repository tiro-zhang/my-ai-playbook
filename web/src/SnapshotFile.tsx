import { useEffect, useRef, useState } from 'react'
import { Copy } from 'lucide-react'
import { Preview } from './Reader'
import { LocatedSource } from './DocumentPosition'
import { bytes, type FileEntry } from './FileReview'
import type { SnapshotTarget } from './SnapshotSearch'

export function SnapshotFile({
  file,
  text,
  raw,
  setRaw,
  position,
  resume,
}: {
  file: FileEntry
  text: string | null
  raw: boolean
  setRaw: (raw: boolean) => void
  position?: SnapshotTarget['position']
  resume?: boolean
}) {
  const area = useRef<HTMLDivElement>(null)
  const positioned = useRef(false)
  const [notice, setNotice] = useState('')
  async function copy() {
    if (text === null) return
    try {
      await navigator.clipboard.writeText(text)
      setNotice('已复制原文')
    } catch {
      setNotice('无法写入剪贴板，请手动选择原文复制')
      if (markdown && area.current) setRaw(true)
    }
  }
  const markdown = text !== null && file.size <= 1048576 && /\.(md|markdown)$/i.test(file.path)
  // Run after the enclosing dialog has opened. Rendered Markdown may omit links,
  // escape characters or front matter. In that case only the raw offset is exact.
  useEffect(() => {
    if (!position || resume || positioned.current) return
    const target = area.current?.querySelector<HTMLElement>('.located')
    if (position.offset >= 0 && !target && markdown && !raw) {
      setRaw(true)
      return
    }
    positioned.current = true
    const viewer = area.current?.querySelector<HTMLElement>('[tabindex]')
    viewer?.focus({ preventScroll: true })
    ;(target || viewer)?.scrollIntoView({ block: 'center', inline: 'nearest' })
  }, [position, resume, raw, markdown])
  return (
    <div ref={area} className="source-text">
      <strong>
        {file.path} · {bytes(file.size)}
      </strong>
      {text !== null && (
        <div className="pack-tabs">
          {markdown && (
            <>
              <button aria-pressed={!raw} onClick={() => setRaw(false)}>
                正文
              </button>
              <button aria-pressed={raw} onClick={() => setRaw(true)}>
                源码
              </button>
            </>
          )}
          <button onClick={copy}>
            <Copy />
            复制当前文件
          </button>
          {notice && <small role="status">{notice}</small>}
        </div>
      )}
      {markdown && !raw ? (
        <div className="collection-reader" tabIndex={0}>
          <Preview isolated path={file.path} content={text} position={position} />
        </div>
      ) : (
        <pre tabIndex={0}>
          <LocatedSource text={text ?? '二进制文件 · SHA-256 ' + file.hash} position={position} />
        </pre>
      )}
    </div>
  )
}
