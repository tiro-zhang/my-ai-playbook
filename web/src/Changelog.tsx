import { useLayoutEffect, useRef, useState } from 'react'
import { ArrowUp, List } from 'lucide-react'
import { Plane } from '../ui/Illustrations'
import { releases } from './releases'

export function Changelog() {
  const title = useRef<HTMLHeadingElement>(null)
  const list = useRef<HTMLOListElement>(null)
  const jumpPosition = useRef<number | undefined>(undefined)
  const [active, setActive] = useState(0)

  useLayoutEffect(() => {
    const previous = document.title
    document.title = '升级日志 · AI Playbook'
    title.current?.focus({ preventScroll: true })
    const items = Array.from(list.current!.children)
    function track() {
      // Several entries near the end can share the same maximum scroll position.
      if (jumpPosition.current === window.scrollY) return
      jumpPosition.current = undefined
      const atEnd =
        window.scrollY > 0 &&
        window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 1
      const index = items.findIndex((item) => item.getBoundingClientRect().top > 100)
      setActive(atEnd || index === -1 ? items.length - 1 : Math.max(index - 1, 0))
    }
    track()
    window.addEventListener('scroll', track)
    window.addEventListener('resize', track)
    return () => {
      document.title = previous
      window.removeEventListener('scroll', track)
      window.removeEventListener('resize', track)
    }
  }, [])

  function jump(index: number) {
    const item = list.current?.children[index]
    item?.scrollIntoView({ block: 'start' })
    jumpPosition.current = window.scrollY
    item?.querySelector('h2')?.focus({ preventScroll: true })
    setActive(index)
  }

  return (
    <div className="changelog">
      <div className="release-banner">
        <div className="release-frame">
          <div>
            <h1 tabIndex={-1} ref={title}>
              升级日志
            </h1>
            <p>回顾 AI Playbook 的功能更新与修复。</p>
          </div>
          <Plane />
        </div>
      </div>
      <div className="release-frame release-layout">
        <aside className="release-index" aria-label="快速定位">
          <div className="release-label">
            <List aria-hidden="true" />
            快速定位
          </div>
          <div className="release-links">
            {releases.map(({ title, shortTitle, version }, i) => (
              <button
                key={title}
                onClick={() => jump(i)}
                aria-current={active === i ? 'location' : undefined}
              >
                {version && <strong>{version}</strong>}
                <span>{shortTitle ?? title}</span>
              </button>
            ))}
          </div>
          <select
            aria-label="跳转到版本"
            value={active}
            onChange={(e) => jump(Number(e.target.value))}
          >
            {releases.map(({ title, shortTitle, version }, i) => (
              <option value={i} key={title}>
                {version ? version + ' · ' : ''}
                {shortTitle ?? title}
              </option>
            ))}
          </select>
        </aside>
        <div>
          <ol className="release-timeline" ref={list}>
            {releases.map(({ title, version, date, commits, changes }, i) => (
              <li key={title} className="release-entry">
                <div className="release-heading">
                  <h2 tabIndex={-1}>
                    {version && <span>{version} </span>}
                    {title}
                  </h2>
                  {i === 0 && <small>最新</small>}
                  <time dateTime={date} title={'Git 提交 ' + commits.join('、')}>
                    {date}
                  </time>
                </div>
                <ul>
                  {changes.map(([type, text]) => (
                    <li key={text}>
                      <span data-kind={type}>{type}</span>
                      <p>{text}</p>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ol>
          <div className="release-end">
            <small>日期按 Git 提交时间记录，同次提交可包含多个版本。</small>
            <button
              onClick={() => {
                window.scrollTo(0, 0)
                title.current?.focus({ preventScroll: true })
              }}
            >
              <ArrowUp aria-hidden="true" />
              返回顶部
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
