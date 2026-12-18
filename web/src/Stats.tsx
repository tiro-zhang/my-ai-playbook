import { useState } from 'react'
import { types, kinds, kind, statuses, formatDay, type Note } from './model'
import { unique } from '../shared/markdown.mjs'
import { Dialog } from './Reader'

function Charts({ assets, go }: { assets: Note[]; go: (page: string) => void }) {
  const [range, setRange] = useState(7)
  let end = 0
  const counts = kinds.map((k) => assets.filter((n) => kind(n) === k).length)
  const colors = counts.map((count, i) => {
    const start = end
    end += (count / assets.length) * 100
    return types[kinds[i]].color + ' ' + start + '% ' + end + '%'
  })
  const days = Array.from({ length: range }, (_, i) => {
    const day = new Date()
    day.setDate(day.getDate() + i - range + 1)
    return formatDay(day.getTime())
  })
  const values = days.map((d) => assets.filter((n) => formatDay(n.created) <= d).length)
  const points = values.map((v, i) => [(i * 300) / (range - 1), 104 - (v * 96) / assets.length])
  return (
    <div className="charts">
      <section>
        <h3>资产分布</h3>
        <div className="breakdown">
          <div className="donut" style={{ background: 'conic-gradient(' + colors.join(',') + ')' }}>
            <b>{assets.length}</b>
          </div>
          <div>
            {kinds.map((k, i) => (
              <button key={k} onClick={() => go(k)}>
                <i style={{ background: types[k].color }} />
                {types[k].name}
                <b>{counts[i]}</b>
              </button>
            ))}
          </div>
        </div>
      </section>
      <section>
        <div className="bar">
          <h3>积累趋势</h3>
          <select aria-label="积累趋势范围" value={range} onChange={(e) => setRange(+e.target.value)}>
            <option value="7">近 7 天</option>
            <option value="30">近 30 天</option>
          </select>
        </div>
        <div className="trend">
          <svg viewBox="0 0 300 110" preserveAspectRatio="none" role="img" aria-label="累计资产数">
            {[8, 56, 104].map((y) => (
              <path key={y} d={'M0 ' + y + 'h300'} stroke="#ebebf2" strokeDasharray="4 3" />
            ))}
            <polygon points={'0,104 ' + points.join(' ') + ' 300,104'} fill="#2652dc14" />
            <polyline points={points.join(' ')} strokeWidth="2.4" fill="none" stroke="#2652dc" />
            {points.map(([x, y], i) => (
              <circle key={x} cx={x} cy={y} r={range === 7 ? 3 : 2} fill="#2652dc">
                <title>
                  {days[i]} · {values[i]} 篇
                </title>
              </circle>
            ))}
          </svg>
          <div className="bar">
            {days.map((d, i) =>
              range === 7 || i % 6 === 0 || i === 29 ? (
                <small key={d}>{d.slice(5).replace('-', '/')}</small>
              ) : null,
            )}
          </div>
        </div>
        <small>按文件创建日期累计 · 共 {assets.length} 篇</small>
      </section>
    </div>
  )
}

export function Stats({
  notes,
  go,
  close,
  scene,
}: {
  notes: Note[]
  go: (page: string, state?: string) => void
  close: () => void
  scene: (name: string) => void
}) {
  const assets = notes.filter((n) => kind(n) !== 'inbox')
  const scenes = unique(assets.flatMap((n) => n.info.scenes))
  return (
    <Dialog close={close} wide>
      <h2>资产统计</h2>
      <p className="help">
        本地库共 {assets.length} 篇资产。收件箱的 {notes.length - assets.length} 条记录单独计算。
      </p>
      <div className="topics">
        {statuses.map((status) => (
          <button key={status} onClick={() => go('all', status)}>
            {status} {assets.filter((n) => n.info.state === status).length}
          </button>
        ))}
      </div>
      {assets.length ? (
        <Charts assets={assets} go={go} />
      ) : (
        <p className="calm">保存第一篇资产后，这里会显示类型分布和积累趋势。</p>
      )}
      {!!scenes.length && (
        <>
          <h3>按场景查看</h3>
          <small>同一篇资产可属于多个场景。</small>
          <div className="topics">
            {scenes.map((name) => (
              <button key={name} onClick={() => scene(name)}>
                {name} ·{' '}
                {
                  assets.filter((n) => n.info.scenes.some((x) => x.toLowerCase() === name.toLowerCase()))
                    .length
                }
              </button>
            ))}
          </div>
        </>
      )}
    </Dialog>
  )
}
