import { Link, useNavigate, useRouterState } from '@tanstack/react-router'
import { ChevronDown, ChevronLeft, ChevronRight, X } from 'lucide-react'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { questionText } from '@/lib/questions'

interface ModuleQuestion {
  id: string
  slug: string
  title: string
}

function questionHref(slug: string) {
  return `/q/${encodeURIComponent(slug)}`
}

function isEditableTarget(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false
  if (target.isContentEditable) return true
  return ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)
}

export function QuestionModuleDrawer({
  module,
  questions,
  currentQuestionId,
}: {
  module: string
  questions: ModuleQuestion[]
  currentQuestionId: string
}) {
  const [open, setOpen] = useState(false)
  const activeItemRef = useRef<HTMLAnchorElement>(null)

  useEffect(() => {
    if (!open) return

    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    document.body.dataset.moduleDrawerOpen = 'true'

    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }

    window.addEventListener('keydown', closeOnEscape)
    requestAnimationFrame(() => activeItemRef.current?.scrollIntoView({ block: 'center' }))

    return () => {
      window.removeEventListener('keydown', closeOnEscape)
      document.body.style.overflow = previousOverflow
      delete document.body.dataset.moduleDrawerOpen
    }
  }, [open])

  return (
    <>
      <button
        className="question-breadcrumb__module"
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-expanded={open}
      >
        <span>{module}</span>
        <ChevronDown size={12} aria-hidden="true" />
      </button>

      {open ? (
        <div className="module-drawer" role="dialog" aria-modal="true" aria-label={`${module}题目`}>
          <button
            className="module-drawer__backdrop"
            type="button"
            onClick={() => setOpen(false)}
            aria-label="关闭模块题目"
          />
          <aside className="module-drawer__panel">
            <header className="module-drawer__header">
              <div>
                <strong>{module}</strong>
                <span>{questions.length} 道问题</span>
              </div>
              <button
                className="module-drawer__close"
                type="button"
                onClick={() => setOpen(false)}
                aria-label="关闭"
              >
                <X size={16} aria-hidden="true" />
              </button>
            </header>
            <nav className="module-drawer__list" aria-label={`${module}题目`}>
              {questions.map((question, index) => {
                const active = question.id === currentQuestionId

                return (
                  <Link
                    className="module-drawer__item"
                    data-active={active ? 'true' : undefined}
                    to="/q/$slug"
                    params={{ slug: question.slug }}
                    onClick={() => setOpen(false)}
                    ref={active ? activeItemRef : undefined}
                    key={question.id}
                  >
                    <span>{String(index + 1).padStart(2, '0')}</span>
                    <strong>{questionText(question.title).heading}</strong>
                  </Link>
                )
              })}
            </nav>
          </aside>
        </div>
      ) : null}
    </>
  )
}

export function ReturnToList({
  listSearch,
  children,
}: {
  listSearch: { category: string; module: string }
  children?: ReactNode
}) {
  const origin = useRouterState({ select: (state) => state.location.state.qfaceList })
  const label = children ?? '返回'
  if (origin?.to === '/profile')
    return (
      <Link className="question-step-link" to="/profile" search={origin.search}>
        {label}我的
      </Link>
    )
  if (origin?.to === '/notes')
    return (
      <Link className="question-step-link" to="/notes">
        {label}笔记
      </Link>
    )
  const search = origin?.search ?? { ...listSearch, view: 'bank' as const }
  return (
    <Link className="question-step-link" to="/" search={search}>
      {label}
      {search.view === 'bank' ? '题库' : '精选'}
    </Link>
  )
}

export function QuestionStepNav({
  previous,
  next,
  listSearch,
}: {
  previous?: ModuleQuestion
  next?: ModuleQuestion
  listSearch: { category: string; module: string }
}) {
  const navigate = useNavigate()
  const qfaceList = useRouterState({ select: (state) => state.location.state.qfaceList })
  const previousHref = previous ? questionHref(previous.slug) : undefined
  const nextHref = next ? questionHref(next.slug) : undefined
  const previousSlug = previous?.slug
  const nextSlug = next?.slug

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (
        document.body.dataset.moduleDrawerOpen === 'true' ||
        document.querySelector('dialog[open], [aria-modal="true"], .answer-editor--fullscreen')
      )
        return
      if (
        event.defaultPrevented ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        event.shiftKey
      ) {
        return
      }
      if (isEditableTarget(event.target)) return

      if (event.key === 'ArrowLeft' && previousHref) {
        event.preventDefault()
        if (previousSlug)
          navigate({ to: '/q/$slug', state: { qfaceList }, params: { slug: previousSlug } })
      }
      if (event.key === 'ArrowRight' && nextHref) {
        event.preventDefault()
        if (nextSlug) navigate({ to: '/q/$slug', state: { qfaceList }, params: { slug: nextSlug } })
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [navigate, qfaceList, nextHref, nextSlug, previousHref, previousSlug])

  return (
    <nav className="question-step-nav" aria-label="题目切换">
      {previous ? (
        <Link
          className="question-step-link question-step-link--previous"
          to="/q/$slug"
          params={{ slug: previous.slug }}
          state={{ qfaceList }}
          aria-keyshortcuts="ArrowLeft"
        >
          <ChevronLeft size={13} strokeWidth={1.9} aria-hidden="true" />
          上一题
        </Link>
      ) : (
        <span className="question-step-link question-step-link--disabled">
          <ChevronLeft size={13} strokeWidth={1.9} aria-hidden="true" />
          上一题
        </span>
      )}

      <ReturnToList listSearch={listSearch} />

      {next ? (
        <Link
          className="question-step-link question-step-link--next"
          to="/q/$slug"
          params={{ slug: next.slug }}
          state={{ qfaceList }}
          aria-keyshortcuts="ArrowRight"
        >
          下一题
          <ChevronRight size={13} strokeWidth={1.9} aria-hidden="true" />
        </Link>
      ) : (
        <span className="question-step-link question-step-link--next question-step-link--disabled">
          下一题
          <ChevronRight size={13} strokeWidth={1.9} aria-hidden="true" />
        </span>
      )}
    </nav>
  )
}
