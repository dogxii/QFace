import { Link, useNavigate, useRouterState, useSearch } from '@tanstack/react-router'
import { ArrowRight, ChevronRight, Info, Search, X } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { AccountMenu } from '@/components/account-menu'
import { questionCatalog } from '@/lib/questions'

function Logo() {
  return (
    <Link className="brand" to="/" search={{}} aria-label="QFace 首页">
      <svg viewBox="12 13 43 42" fill="none" aria-hidden="true">
        <path
          d="M19 31.5C19 22.9 25.2 17 34 17s15 5.9 15 14.5S42.8 46 34 46 19 40.1 19 31.5Z"
          stroke="currentColor"
          strokeWidth="5.8"
        />
        <path d="M43 43.5 50 50.5" stroke="#655ac8" strokeLinecap="round" strokeWidth="5.8" />
        <g fill="currentColor">
          <circle cx="29.5" cy="31.5" r="2.35" />
          <circle cx="38.5" cy="31.5" r="2.35" />
        </g>
      </svg>
      Face
    </Link>
  )
}

function CatalogInfo() {
  const ref = useRef<HTMLDialogElement>(null)
  const close = () => ref.current?.close()

  return (
    <>
      <button
        className="catalog-info"
        type="button"
        aria-label="题库说明"
        aria-haspopup="dialog"
        onClick={() => ref.current?.showModal()}
      >
        <Info size={17} aria-hidden="true" />
        <span>题库说明</span>
      </button>
      <dialog className="catalog-intro" ref={ref} aria-labelledby="intro-title">
        <div>
          <h2 id="intro-title">内置题库 · {questionCatalog.count.toLocaleString('en-US')} 题</h2>
          <button type="button" aria-label="关闭" onClick={close}>
            <X size={20} />
          </button>
        </div>
        <p>题目最初来自 iFace，由 QFace 独立维护。输入题号就能找到原题。</p>
        <nav aria-label="按方向浏览题库">
          {questionCatalog.categories.map(({ name, count }) => (
            <Link key={name} to="/" search={{ view: 'bank', category: name }} onClick={close}>
              <strong>{name}</strong>
              <span>
                {count} 题<ChevronRight size={16} />
              </span>
            </Link>
          ))}
        </nav>
        <p>精选题的追问供练习。作答默认为私有草稿，登录后可自行发布。收藏仅保存在本机。</p>
        <Link className="practice-button" to="/" search={{ view: 'bank' }} onClick={close}>
          浏览全部题目
          <ArrowRight size={17} />
        </Link>
      </dialog>
    </>
  )
}

export function SiteHeader() {
  const navigate = useNavigate()
  const location = useRouterState({ select: (state) => state.location })
  const search = useSearch({ strict: false })
  const origin = location.pathname.startsWith('/q/') ? location.state.qfaceList : undefined
  const section = origin?.to ?? location.pathname
  const bank = origin?.to === '/' ? origin.search.view === 'bank' : search.view === 'bank'
  const selected =
    section === '/'
      ? bank
        ? 'bank'
        : 'featured'
      : section.startsWith('/experiences')
        ? 'experiences'
        : section === '/profile' || section === '/notes'
          ? 'profile'
          : ''

  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if (
        (!event.metaKey && !event.ctrlKey) ||
        event.key.toLowerCase() !== 'k' ||
        event.defaultPrevented
      )
        return
      if (
        document.querySelector('dialog[open], [aria-modal="true"]') ||
        (event.target instanceof HTMLElement && event.target.isContentEditable)
      )
        return
      event.preventDefault()
      const input = document.getElementById('catalog-search') as HTMLInputElement | null
      if (input) {
        input.focus()
        input.select()
      } else void navigate({ to: '/', search: { view: 'bank' }, hash: 'catalog-search' })
    }
    window.addEventListener('keydown', shortcut)
    return () => window.removeEventListener('keydown', shortcut)
  }, [navigate])

  return (
    <header className="site-header">
      <div className="site-header__inner">
        <Logo />
        <nav className="site-nav" aria-label="站点导航">
          <Link to="/" search={{}} data-active={selected === 'featured'}>
            精选
          </Link>
          <Link to="/" search={{ view: 'bank', remember: true }} data-active={selected === 'bank'}>
            题库
          </Link>
          <Link to="/profile" search={{}} data-active={selected === 'profile'}>
            我的
          </Link>
          <Link to="/experiences" search={{}} data-active={selected === 'experiences'}>
            面经
          </Link>
        </nav>
        <div className="site-tools">
          <Link
            className="quick-search"
            to="/"
            search={{ view: 'bank' }}
            hash="catalog-search"
            aria-label="搜索题库"
            aria-keyshortcuts="Meta+K Control+K"
          >
            <Search size={18} aria-hidden="true" />
            <span>搜索</span>
            <kbd>⌘K</kbd>
          </Link>
          <CatalogInfo />
          <AccountMenu />
        </div>
      </div>
    </header>
  )
}
