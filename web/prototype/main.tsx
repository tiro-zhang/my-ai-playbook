import { Dialogs } from './Dialogs'
import { Reading } from './Reading'
import { createRoot } from 'react-dom/client'
import { Header } from './components'
import { Home, Library } from './Home'
import { useWorkspace } from './useWorkspace'
import '../ui/screen.css'

function App() {
  const ui = useWorkspace()
  return (
    <>
      <a
        href="#content"
        className="skip"
        onClick={(e) => {
          e.preventDefault()
          document.getElementById('content')?.focus()
        }}
      >
        跳至内容
      </a>
      <Header ui={ui} />
      {ui.storageFailed && (
        <div role="alert" className="warning">
          浏览器暂时无法保留修改，关闭页面前请复制需要的内容。
        </div>
      )}
      <main id="content" tabIndex={-1}>
        {ui.route.page === 'home' ? (
          <Home ui={ui} />
        ) : ui.route.page === 'read' ? (
          <Reading ui={ui} key={ui.route.id} />
        ) : (
          <Library ui={ui} />
        )}
      </main>
      <footer className="frame site-foot">
        <span>
          独立体验版 · {ui.mode === 'demo' ? '内置内容均为虚构示例' : '空白体验库'} · 仅保存在此浏览器
        </span>
        <button onClick={() => ui.popup({ view: 'preferences' })}>体验设置</button>
      </footer>
      <Dialogs ui={ui} />
      {ui.toast && !ui.overlay && (
        <div className="toast" role="status">
          {ui.toast}
        </div>
      )}
    </>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
