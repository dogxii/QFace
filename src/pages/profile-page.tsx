import { Link } from '@tanstack/react-router'
import { useEffect, useMemo, useState } from 'react'
import { BookmarkButton } from '@/components/bookmark-button'
import { QuestionLabel, Reference } from '@/components/question-label'
import { getMyReplies, getRemoteNotes, githubLoginUrl, type MyReply } from '@/lib/community-api'
import { bookmarksChangedEvent, readLocalBookmarks } from '@/lib/local-bookmarks'
import { getLocalNoteList, notesChangedEvent } from '@/lib/local-notes'
import { useMastery } from '@/lib/mastery'
import { getQuestion, moduleLabel } from '@/lib/questions'
import { useSession } from '@/lib/session'
import { profileRoute } from '@/router'
import type { Question } from '@/types/question'

interface ProfileNote {
  note: {
    sourceId: string
    content: string
    updatedAt: string
    answerContent?: string
    explainContent?: string
    answerReviewed?: boolean
    explainReviewed?: boolean
    answer?: { content: string; publicCommentId?: string | null; publishedContent?: string }
    explain?: { content: string; publicCommentId?: string | null; publishedContent?: string }
  }
  question: Question | undefined
}

interface FavoriteItem {
  sourceId: string
  question: Question | undefined
  note: ProfileNote['note'] | undefined
  mastery: number
}

function getAnswerContent(note: ProfileNote['note']) {
  return note.answerContent ?? note.answer?.content ?? ''
}

function getExplainContent(note: ProfileNote['note']) {
  return note.explainContent ?? note.explain?.content ?? ''
}

function hasNoteContent(note: ProfileNote['note']) {
  return Boolean(
    getAnswerContent(note).trim() || getExplainContent(note).trim() || note.content.trim(),
  )
}

function getPreviewContent(note: ProfileNote['note']) {
  const answer = getAnswerContent(note).trim()
  const explain = getExplainContent(note).trim()
  const typedContent = [answer ? `回答：${answer}` : '', explain ? `详解：${explain}` : ''].filter(
    Boolean,
  )

  return typedContent.length ? typedContent.join(' ') : note.content
}

function createPreview(content: string) {
  return content.replace(/\s+/g, ' ').trim().slice(0, 120)
}

function getQuestionSearchText(question: Question | undefined) {
  if (!question) return ''

  return [question.ref, question.title, question.category, question.module, ...question.tags].join(
    '\n',
  )
}

function noteMatchesQuery({ note, question }: ProfileNote, keyword: string) {
  if (!keyword) return true

  return [
    getQuestionSearchText(question),
    note.content,
    getAnswerContent(note),
    getExplainContent(note),
    note.sourceId,
  ]
    .filter(Boolean)
    .join('\n')
    .toLocaleLowerCase('zh-CN')
    .includes(keyword)
}

function favoriteMatchesQuery(item: FavoriteItem, keyword: string) {
  if (!keyword) return true

  return [
    getQuestionSearchText(item.question),
    item.note ? getPreviewContent(item.note) : '',
    item.sourceId,
  ]
    .filter(Boolean)
    .join('\n')
    .toLocaleLowerCase('zh-CN')
    .includes(keyword)
}

function mergeNotes(localNotes: ProfileNote[], remoteNotes: ProfileNote[]) {
  const notes = new Map<string, ProfileNote>()

  for (const item of localNotes) notes.set(item.note.sourceId, item)
  for (const item of remoteNotes) {
    const previous = notes.get(item.note.sourceId)
    if (!previous || item.note.updatedAt.localeCompare(previous.note.updatedAt) >= 0) {
      const answerReviewed =
        previous?.note.answerReviewed &&
        getAnswerContent(previous.note) === getAnswerContent(item.note)
      const explainReviewed =
        previous?.note.explainReviewed &&
        getExplainContent(previous.note) === getExplainContent(item.note)
      notes.set(item.note.sourceId, {
        ...item,
        note: { ...item.note, answerReviewed, explainReviewed },
      })
    }
  }

  return [...notes.values()].sort((left, right) =>
    right.note.updatedAt.localeCompare(left.note.updatedAt),
  )
}

function readBookmarkSourceIds() {
  return [...readLocalBookmarks()].reverse()
}

const tabs = [
  { key: 'answers', label: '作答', empty: '还没有保存作答' },
  { key: 'drafts', label: '草稿', empty: '没有未完成的草稿' },
  { key: 'favorites', label: '收藏', empty: '还没有收藏题目' },
  { key: 'replies', label: '回复', empty: '还没有留下回复' },
] as const

export interface ProfileSearch {
  tab?: (typeof tabs)[number]['key']
}

function matchesTab(note: ProfileNote['note'], drafts: boolean) {
  return (['answer', 'explain'] as const).some((kind) => {
    const content = kind === 'answer' ? getAnswerContent(note) : getExplainContent(note)
    const reviewed = kind === 'answer' ? note.answerReviewed : note.explainReviewed
    const remote = note[kind]
    const published = remote?.publicCommentId && remote.publishedContent?.trim() === content.trim()
    return content.trim() && (drafts ? !reviewed && !published : reviewed || published)
  })
}

export function ProfilePage() {
  const { user, loading } = useSession()
  const search = profileRoute.useSearch()
  const tab = search.tab ?? 'answers'
  const [replies, setReplies] = useState<MyReply[]>([])
  const [loadingReplies, setLoadingReplies] = useState(false)
  const [error, setError] = useState('')
  const [notesError, setNotesError] = useState(false)

  useEffect(() => {
    if (error) return
    setReplies([])
    if (!user || tab !== 'replies') return
    let active = true
    setLoadingReplies(true)
    getMyReplies()
      .then((payload) => {
        if (active) setReplies(payload.replies)
      })
      .catch(() => {
        if (active) setError('回复加载失败')
      })
      .finally(() => {
        if (active) setLoadingReplies(false)
      })
    return () => {
      active = false
    }
  }, [tab, user, error])

  const { masteryMap } = useMastery()
  const [notes, setNotes] = useState<ProfileNote[]>([])
  const [bookmarkSourceIds, setBookmarkSourceIds] = useState<string[]>(() =>
    readBookmarkSourceIds(),
  )
  const [query, setQuery] = useState('')

  useEffect(() => {
    let active = true
    let remoteNotes: ProfileNote[] = []
    const updateLocalNotes = () => {
      const local = getLocalNoteList(user?.id).filter(({ note }) => hasNoteContent(note))
      setNotes(mergeNotes(local, remoteNotes))
    }
    document.title = '我的 · QFace'
    updateLocalNotes()
    if (user && !notesError) {
      getRemoteNotes()
        .then((payload) => {
          if (!active) return
          remoteNotes = payload.notes
            .filter(hasNoteContent)
            .map((note) => ({ note, question: getQuestion(note.sourceId) }))
          updateLocalNotes()
        })
        .catch(() => {
          if (active) setNotesError(true)
        })
    }
    window.addEventListener(notesChangedEvent, updateLocalNotes)
    window.addEventListener('storage', updateLocalNotes)
    return () => {
      active = false
      window.removeEventListener(notesChangedEvent, updateLocalNotes)
      window.removeEventListener('storage', updateLocalNotes)
    }
  }, [user, notesError])

  useEffect(() => {
    const updateBookmarks = () => setBookmarkSourceIds(readBookmarkSourceIds())

    updateBookmarks()
    window.addEventListener(bookmarksChangedEvent, updateBookmarks)
    window.addEventListener('storage', updateBookmarks)

    return () => {
      window.removeEventListener(bookmarksChangedEvent, updateBookmarks)
      window.removeEventListener('storage', updateBookmarks)
    }
  }, [])

  const noteBySourceId = useMemo(
    () => new Map(notes.map(({ note }) => [note.sourceId, note])),
    [notes],
  )
  const favoriteItems = useMemo(
    () =>
      bookmarkSourceIds.map((sourceId) => ({
        sourceId,
        question: getQuestion(sourceId),
        note: noteBySourceId.get(sourceId),
        mastery: masteryMap[sourceId] ?? 0,
      })),
    [bookmarkSourceIds, masteryMap, noteBySourceId],
  )
  const doneSourceIds = useMemo(() => {
    const ids = new Set<string>()

    for (const { note } of notes) {
      if (hasNoteContent(note)) ids.add(note.sourceId)
    }

    for (const [sourceId, mastery] of Object.entries(masteryMap)) {
      if (mastery > 0) ids.add(sourceId)
    }

    return ids
  }, [masteryMap, notes])
  const masteredCount = useMemo(
    () => Object.values(masteryMap).filter((value) => value >= 3).length,
    [masteryMap],
  )
  const keyword = query.trim().toLocaleLowerCase('zh-CN')
  const filteredNotes = useMemo(
    () => notes.filter((item) => noteMatchesQuery(item, keyword)),
    [keyword, notes],
  )
  const filteredFavorites = useMemo(
    () => favoriteItems.filter((item) => favoriteMatchesQuery(item, keyword)),
    [favoriteItems, keyword],
  )
  const rows =
    tab === 'favorites'
      ? filteredFavorites.map((item) => ({
          ...item,
          preview: item.note ? getPreviewContent(item.note) : '',
          id: item.sourceId,
        }))
      : tab === 'replies'
        ? replies
            .map((reply) => ({
              ...reply,
              question: getQuestion(reply.sourceId),
              preview: reply.content,
            }))
            .filter((item) =>
              [item.preview, getQuestionSearchText(item.question)]
                .join(' ')
                .toLowerCase()
                .includes(keyword),
            )
        : filteredNotes
            .filter(({ note }) => matchesTab(note, tab === 'drafts'))
            .map(({ question, note }) => ({
              id: note.sourceId,
              sourceId: note.sourceId,
              question,
              preview: getPreviewContent(note),
            }))
  const state = { qfaceList: { to: '/profile' as const, search } }
  const read = tab === 'replies'
  const failed = tab === 'replies' ? error : notesError ? '云端笔记未加载，仅显示本机数据' : ''
  return (
    <main className="page-shell directory personal">
      <div className="directory-title">
        <h1>
          我的 <small>{user ? `@${user.login}` : '本机记录'}</small>
        </h1>
        <Link className="practice-link" to="/notes">
          全部笔记
        </Link>
      </div>
      <div className="practice-bar">
        <nav className="practice-tabs" aria-label="我的记录">
          {tabs.map(({ key, label }) => (
            <Link
              to="/profile"
              search={key === 'answers' ? {} : { tab: key }}
              key={key}
              data-active={key === tab}
              resetScroll={false}
            >
              {label}
            </Link>
          ))}
        </nav>
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.currentTarget.value)}
          placeholder="搜索我的记录"
          aria-label="搜索我的记录"
        />
      </div>
      {failed && (
        <div className="stats-notice" role="alert">
          {failed}
          <button
            type="button"
            onClick={() => {
              setError('')
              setNotesError(false)
            }}
          >
            重试
          </button>
        </div>
      )}
      {loading || (tab === 'replies' && user && loadingReplies) ? (
        <p role="status">加载中…</p>
      ) : tab === 'replies' && !user ? (
        <div className="empty-list">
          <a className="practice-button" href={githubLoginUrl()}>
            登录查看我的回复
          </a>
        </div>
      ) : rows.length ? (
        rows.map(({ id, sourceId, question, preview }) => {
          const slug = question?.slug ?? sourceId
          return (
            <article className="directory-entry" key={id} id={tab === 'replies' ? id : slug}>
              <div className="entry-text">
                <h2>
                  <Link
                    to="/q/$slug"
                    params={{ slug }}
                    state={state}
                    hash={read ? 'discussion' : ''}
                  >
                    <QuestionLabel title={question?.title ?? sourceId} />
                  </Link>
                </h2>
                <div className="entry-meta">
                  {question && (
                    <>
                      <Reference question={question} />
                      <span>
                        {question.category} · {moduleLabel(question.module)} ·{' '}
                        {['', '初级', '中级', '高级'][question.difficulty]}
                      </span>
                    </>
                  )}
                  {masteryMap[sourceId] ? <span>{masteryMap[sourceId]} 星</span> : null}
                </div>
                {preview && <p className="personal-preview">{createPreview(preview)}</p>}
              </div>
              <BookmarkButton sourceId={sourceId} />
            </article>
          )
        })
      ) : (
        !failed && (
          <div className="empty-list">
            <strong>
              {keyword ? '没有匹配的记录' : tabs.find((item) => item.key === tab)?.empty}
            </strong>
            <Link to="/" search={{}} className="practice-button secondary">
              看看精选
            </Link>
          </div>
        )
      )}
      <section className="profile-stats" aria-label="数据概览">
        <div>
          <strong>{notes.length}</strong>
          <span>笔记</span>
        </div>
        <div>
          <strong>{favoriteItems.length}</strong>
          <span>收藏</span>
        </div>
        <div>
          <strong>{doneSourceIds.size}</strong>
          <span>做过</span>
        </div>
        <div>
          <strong>{masteredCount}</strong>
          <span>掌握</span>
        </div>
      </section>
    </main>
  )
}
