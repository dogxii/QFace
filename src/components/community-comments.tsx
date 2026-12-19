import type { ReactCodeMirrorRef } from '@uiw/react-codemirror'
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  ChevronUp,
  Copy,
  ImageDown,
  Info,
  Maximize2,
  MessageCircle,
  Minimize2,
  Moon,
  Sun,
  Trash2,
} from 'lucide-react'
import {
  lazy,
  type ReactNode,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { Avatar } from '@/components/avatar'
import { AuthorStack } from '@/components/featured-questions'
import {
  acceptComment,
  createComment,
  deleteComment,
  getComments,
  getRemoteNote,
  githubLoginUrl,
  saveRemoteNote,
  voteComment,
} from '@/lib/community-api'
import { copyMarkdownText, exportMarkdownImage, safeExportFilename } from '@/lib/export-image'
import { getLocalNote, saveLocalNote } from '@/lib/local-notes'
import { getQuestion } from '@/lib/questions'
import { useSession } from '@/lib/session'
import type {
  CommentKind,
  CommunityComment,
  PublicCommentKind,
  RemoteNote,
} from '@/types/community'

const MarkdownEditor = lazy(() => import('./markdown-editor'))
const MarkdownContent = lazy(() => import('./markdown-content'))

export function LazyMarkdownContent({
  content,
  emptyText,
  className,
}: {
  content: string
  emptyText?: string
  className?: string
}) {
  const fallback = content.trim() || emptyText || null

  return (
    <Suspense fallback={fallback ? <div className={className}>{fallback}</div> : null}>
      <MarkdownContent content={content} emptyText={emptyText} className={className} />
    </Suspense>
  )
}

const kindOptions: Array<{ value: CommentKind | 'all'; label: string }> = [
  { value: 'all', label: '全部' },
  { value: 'answer', label: '回答' },
  { value: 'explain', label: '详解' },
]

export type CommentSort = 'hot' | 'latest'

const sortOptions: Array<{ value: CommentSort; label: string }> = [
  { value: 'hot', label: '热度' },
  { value: 'latest', label: '最新' },
]

const commentCollapseThreshold = 280

const kindLabels: Record<CommentKind, string> = {
  answer: '回答',
  explain: '详解',
  question: '提问',
  discussion: '讨论',
}

const markdownTools = [
  { id: 'bold', label: 'B', title: '加粗' },
  { id: 'heading', label: 'H2', title: '二级标题' },
  { id: 'bullet', label: '- ', title: '无序列表' },
  { id: 'quote', label: '>', title: '引用' },
  { id: 'code', label: '</>', title: '代码块' },
  { id: 'link', label: 'link', title: '链接' },
  { id: 'table', label: 'table', title: '表格' },
] as const

type MarkdownToolId = (typeof markdownTools)[number]['id']

function padTimeUnit(value: number) {
  return String(value).padStart(2, '0')
}

function parseTime(value: string) {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

function formatFullDateTime(date: Date) {
  return `${date.getFullYear()}-${padTimeUnit(date.getMonth() + 1)}-${padTimeUnit(date.getDate())} ${padTimeUnit(date.getHours())}:${padTimeUnit(date.getMinutes())}`
}

function formatDisplayTime(value: string) {
  const date = parseTime(value)
  if (!date) return value

  const now = Date.now()
  const diff = now - date.getTime()
  const minute = 60 * 1000
  const hour = 60 * minute
  const day = 24 * hour

  if (diff >= 0 && diff < 7 * day) {
    if (diff < minute) return '刚刚'
    if (diff < hour) return `${Math.floor(diff / minute)} 分钟前`
    if (diff < day) return `${Math.floor(diff / hour)} 小时前`
    return `${Math.floor(diff / day)} 天前`
  }

  const currentYear = new Date().getFullYear()
  const monthDay = `${padTimeUnit(date.getMonth() + 1)}-${padTimeUnit(date.getDate())}`

  if (date.getFullYear() === currentYear) return monthDay
  return `${date.getFullYear()}-${monthDay}`
}

function isEdited(createdAt: string, updatedAt: string) {
  const createdTime = parseTime(createdAt)?.getTime()
  const updatedTime = parseTime(updatedAt)?.getTime()
  if (!createdTime || !updatedTime) return false

  return updatedTime - createdTime > 60 * 1000
}

export function CommentTime({ createdAt, updatedAt }: { createdAt: string; updatedAt: string }) {
  const createdTime = parseTime(createdAt)
  const edited = isEdited(createdAt, updatedAt)
  const tooltip = createdTime ? formatFullDateTime(createdTime) : createdAt

  return (
    <time className="comment-time" dateTime={createdAt}>
      {formatDisplayTime(createdAt)}
      {edited ? <span className="comment-edited-mark">(编辑过)</span> : null}
      <span className="comment-time__tooltip" aria-hidden="true">
        {tooltip}
      </span>
    </time>
  )
}

export function buildTree(comments: CommunityComment[]) {
  const roots: CommunityComment[] = []
  const replies = new Map<string, CommunityComment[]>()

  for (const comment of comments) {
    if (comment.parentId) {
      replies.set(comment.parentId, [...(replies.get(comment.parentId) ?? []), comment])
    } else {
      roots.push(comment)
    }
  }

  for (const [parentId, items] of replies) {
    replies.set(
      parentId,
      [...items].sort((left, right) => Date.parse(left.createdAt) - Date.parse(right.createdAt)),
    )
  }

  return { roots, replies }
}

function compareAccepted(left: CommunityComment, right: CommunityComment) {
  if (left.acceptedAt && !right.acceptedAt) return -1
  if (!left.acceptedAt && right.acceptedAt) return 1
  return 0
}

function compareLatest(left: CommunityComment, right: CommunityComment) {
  return Date.parse(right.createdAt) - Date.parse(left.createdAt)
}

function commentHeat(comment: CommunityComment, replyCount: number) {
  return comment.upvotes * 3 - comment.downvotes + replyCount
}

export function sortRootComments(
  roots: CommunityComment[],
  replies: Map<string, CommunityComment[]>,
  sort: CommentSort,
) {
  return [...roots].sort((left, right) => {
    const accepted = compareAccepted(left, right)
    if (accepted) return accepted

    if (sort === 'latest') return compareLatest(left, right)

    const heat =
      commentHeat(right, replies.get(right.id)?.length ?? 0) -
      commentHeat(left, replies.get(left.id)?.length ?? 0)
    if (heat) return heat

    return compareLatest(left, right)
  })
}

function getSelectedLineRange(content: string, start: number, end: number) {
  const lineStart = content.lastIndexOf('\n', Math.max(0, start - 1)) + 1
  const nextNewline = content.indexOf('\n', end)
  const lineEnd = nextNewline === -1 ? content.length : nextNewline

  return { lineStart, lineEnd }
}

function prefixSelectedLines(content: string, start: number, end: number, prefix: string) {
  const { lineStart, lineEnd } = getSelectedLineRange(content, start, end)
  const selected = content.slice(lineStart, lineEnd)

  if (!selected.trim()) {
    const fallback = prefix === '## ' ? '标题' : prefix === '- ' ? '列表项' : '引用'
    return insertMarkdownBlock(content, start, end, `${prefix}${fallback}`)
  }

  const nextSelected = selected
    .split('\n')
    .map((line) => (line.trim() ? `${prefix}${line.replace(/^(- |> |## )/, '')}` : ''))
    .join('\n')

  return {
    nextContent: `${content.slice(0, lineStart)}${nextSelected}${content.slice(lineEnd)}`,
    nextCursor: lineStart + nextSelected.length,
  }
}

function wrapSelection(
  content: string,
  start: number,
  end: number,
  before: string,
  after: string,
  fallback: string,
) {
  const selected = content.slice(start, end)
  const value = selected || fallback
  const insertion = `${before}${value}${after}`

  return {
    nextContent: `${content.slice(0, start)}${insertion}${content.slice(end)}`,
    nextCursor: selected ? start + insertion.length : start + before.length + value.length,
  }
}

function insertMarkdownBlock(content: string, start: number, end: number, block: string) {
  const before = content.slice(0, start)
  const after = content.slice(end)
  const prefix = before.trim() && !before.endsWith('\n\n') ? '\n\n' : ''
  const suffix = after.trim() && !after.startsWith('\n\n') ? '\n\n' : ''
  const insertion = `${prefix}${block}${suffix}`

  return {
    nextContent: `${before}${insertion}${after}`,
    nextCursor: before.length + insertion.length,
  }
}

function applyMarkdownTool(content: string, tool: MarkdownToolId, start: number, end: number) {
  switch (tool) {
    case 'bold':
      return wrapSelection(content, start, end, '**', '**', '重点')
    case 'heading':
      return prefixSelectedLines(content, start, end, '## ')
    case 'bullet':
      return prefixSelectedLines(content, start, end, '- ')
    case 'quote':
      return prefixSelectedLines(content, start, end, '> ')
    case 'code':
      return insertMarkdownBlock(
        content,
        start,
        end,
        `\`\`\`ts\n${content.slice(start, end).trim() || '代码'}\n\`\`\``,
      )
    case 'link':
      return wrapSelection(content, start, end, '[', '](https://)', '链接文字')
    case 'table':
      return insertMarkdownBlock(content, start, end, '| 项目 | 说明 |\n| --- | --- |\n|  |  |')
  }
}

export function CommunityComments({
  sourceId,
  openDiscussion,
  writing,
  rating,
}: {
  sourceId: string
  openDiscussion: boolean
  writing?: boolean
  rating: ReactNode
}) {
  const { refresh } = useSession()
  const [expanded, setExpanded] = useState(openDiscussion)
  const linked = useRef(false)
  const request = useRef(0)
  const view = () => {
    setExpanded(true)
    requestAnimationFrame(() =>
      document.getElementById('discussion')?.focus({ preventScroll: true }),
    )
  }
  const [comments, setComments] = useState<CommunityComment[]>([])
  const [kind, setKind] = useState<CommentKind | 'all'>('all')
  const [sort, setSort] = useState<CommentSort>('hot')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const loadComments = useCallback(async () => {
    const id = ++request.current
    setLoading(true)
    setError('')

    try {
      const payload = await getComments(sourceId)
      if (id === request.current) setComments(payload.comments)
    } catch (caught) {
      if (id === request.current)
        setError(caught instanceof Error ? caught.message : '评论加载失败')
    } finally {
      if (id === request.current) setLoading(false)
    }
  }, [sourceId])

  useEffect(() => {
    setComments([])
    void loadComments()
    return () => {
      request.current++
    }
  }, [loadComments])

  useEffect(() => {
    if (!openDiscussion) {
      linked.current = false
      return
    }
    if (linked.current) return
    setExpanded(true)
    // A direct link can reach the router before the session and thread are ready.
    if (loading) return
    const frame = requestAnimationFrame(() => {
      linked.current = true
      const discussion = document.getElementById('discussion')
      discussion?.focus({ preventScroll: true })
      discussion?.scrollIntoView({ block: 'start' })
    })
    return () => cancelAnimationFrame(frame)
  }, [openDiscussion, loading])

  const syncCommunity = useCallback(async () => {
    await loadComments()
    await refresh()
  }, [loadComments, refresh])

  const { roots, replies } = useMemo(() => buildTree(comments), [comments])
  const filteredRoots = useMemo(
    () => roots.filter((comment) => kind === 'all' || comment.kind === kind),
    [kind, roots],
  )
  const sortedRoots = useMemo(
    () => sortRootComments(filteredRoots, replies, sort),
    [filteredRoots, replies, sort],
  )

  const replaceComment = (nextComment: CommunityComment) => {
    setComments((current) =>
      current.map((comment) => (comment.id === nextComment.id ? nextComment : comment)),
    )
  }

  const removeComment = (commentId: string) => {
    setComments((current) => current.filter((comment) => comment.id !== commentId))
  }

  return (
    <section className="answer-section community-section" aria-label="作答与讨论">
      <div className="community-body">
        <AnswerEditor
          sourceId={sourceId}
          onSynced={syncCommunity}
          writing={writing}
          rating={rating}
          onCompare={view}
        />
        <div id="discussion" tabIndex={-1} className="discussion-start">
          <button
            className="discussion-toggle"
            type="button"
            aria-expanded={expanded}
            aria-controls="public-answers"
            onClick={() => setExpanded(!expanded)}
          >
            <span>
              {!expanded && <AuthorStack comments={roots} />}
              {expanded || !roots.length ? '回答与讨论' : `${roots.length} 条回答与讨论`}
            </span>
            <span>
              {expanded ? (
                <>
                  收起
                  <ChevronUp size={17} />
                </>
              ) : (
                <>
                  直接查看
                  <ArrowRight size={17} />
                </>
              )}
            </span>
          </button>
          {error && (
            <div className="community-message" role="alert">
              {error}
              <button type="button" className="practice-link" onClick={loadComments}>
                重试
              </button>
            </div>
          )}
        </div>
        <div id="public-answers" hidden={!expanded}>
          <div className="community-list-toolbar">
            <fieldset className="community-tabs" aria-label="评论筛选">
              {kindOptions.map((item) => (
                <button
                  type="button"
                  data-active={kind === item.value ? 'true' : undefined}
                  onClick={() => setKind(item.value)}
                  key={item.value}
                >
                  {item.label}
                </button>
              ))}
            </fieldset>

            <fieldset className="community-sort" aria-label="回答排序">
              {sortOptions.map((item) => (
                <button
                  type="button"
                  data-active={sort === item.value ? 'true' : undefined}
                  onClick={() => setSort(item.value)}
                  key={item.value}
                >
                  {item.label}
                </button>
              ))}
            </fieldset>
          </div>

          {loading ? <div className="community-message">加载中</div> : null}

          {!loading && !error && !sortedRoots.length ? (
            <div className="community-empty">
              <span>{kind === 'all' ? '暂无回答' : `暂无${kindLabels[kind]}`}</span>
            </div>
          ) : null}

          <div className="comment-list">
            {sortedRoots.map((comment) => (
              <CommentItem
                comment={comment}
                replies={replies.get(comment.id) ?? []}
                sourceId={sourceId}
                onCreated={async (reply) => {
                  setComments((current) => [...current, reply])
                  await refresh()
                }}
                onUpdated={replaceComment}
                onDeleted={removeComment}
                key={comment.id}
              />
            ))}
          </div>
        </div>
      </div>
    </section>
  )
}

const draftKindOptions: Array<{ value: PublicCommentKind; label: string }> = [
  { value: 'answer', label: '回答' },
  { value: 'explain', label: '详解' },
]

const draftKindLabels: Record<PublicCommentKind, string> = {
  answer: '回答',
  explain: '详解',
}

const answerEditorCollapsedKey = 'qface:answer-editor-collapsed:v1'
const answerEditorToneKey = 'qface:answer-editor-tone:v1'
const answerEditorKindKey = 'qface:answer-editor-kind:v1'

type AnswerEditorTone = 'dark' | 'light'

function readAnswerEditorCollapsed() {
  try {
    return window.localStorage.getItem(answerEditorCollapsedKey) === '1'
  } catch {
    return false
  }
}

function readAnswerEditorTone(): AnswerEditorTone {
  try {
    const stored = window.localStorage.getItem(answerEditorToneKey)
    if (stored === 'light' || stored === 'dark') return stored
    return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'
  } catch {
    return 'light'
  }
}

function writeAnswerEditorTone(tone: AnswerEditorTone) {
  try {
    window.localStorage.setItem(answerEditorToneKey, tone)
  } catch {
    // 忽略隐私模式或存储不可用场景，编辑区亮暗偏好只是本地体验。
  }
}

function readAnswerEditorKind(): PublicCommentKind {
  try {
    return window.localStorage.getItem(answerEditorKindKey) === 'explain' ? 'explain' : 'answer'
  } catch {
    return 'answer'
  }
}

function writeAnswerEditorKind(kind: PublicCommentKind) {
  try {
    window.localStorage.setItem(answerEditorKindKey, kind)
  } catch {
    // 忽略隐私模式或存储不可用场景，作答类型只是本地偏好。
  }
}

function writeAnswerEditorCollapsed(collapsed: boolean) {
  try {
    window.localStorage.setItem(answerEditorCollapsedKey, collapsed ? '1' : '0')
  } catch {
    // 忽略隐私模式或存储不可用场景，折叠只是本地偏好。
  }
}

interface EditorDraft {
  content: string
  publicCommentId: string | null
  publishedAt: string | null
  publishedContent: string
}

type EditorDrafts = Record<PublicCommentKind, EditorDraft>

function createEmptyDraft(): EditorDraft {
  return {
    content: '',
    publicCommentId: null,
    publishedAt: null,
    publishedContent: '',
  }
}

function createEmptyDrafts(): EditorDrafts {
  return {
    answer: createEmptyDraft(),
    explain: createEmptyDraft(),
  }
}

function localDraftContent(
  note: ReturnType<typeof getLocalNote> | undefined,
  kind: PublicCommentKind,
) {
  return kind === 'answer' ? (note?.answerContent ?? '') : (note?.explainContent ?? '')
}

function localDraftUpdatedAt(
  note: ReturnType<typeof getLocalNote> | undefined,
  kind: PublicCommentKind,
) {
  return kind === 'answer' ? note?.answerUpdatedAt : note?.explainUpdatedAt
}

function mergeLocalAndRemoteDrafts(
  sourceId: string,
  remoteNote: RemoteNote | null,
  owner?: string,
) {
  const localNote =
    getLocalNote(sourceId, owner) ?? (owner && !remoteNote ? getLocalNote(sourceId) : undefined)
  const drafts = createEmptyDrafts()

  for (const { value } of draftKindOptions) {
    const remoteDraft = remoteNote?.[value]
    const localContent = localDraftContent(localNote, value)
    const localUpdatedAt = localDraftUpdatedAt(localNote, value)
    const useLocal = Boolean(
      localContent.trim() &&
        (!remoteNote || (localUpdatedAt && localUpdatedAt > remoteNote.updatedAt)),
    )

    drafts[value] = {
      content: useLocal ? localContent : remoteDraft?.content || localContent,
      publicCommentId: remoteDraft?.publicCommentId ?? null,
      publishedAt: remoteDraft?.publishedAt ?? null,
      publishedContent: remoteDraft?.publishedContent ?? '',
    }
  }

  return drafts
}

function updateDraftFromRemote(current: EditorDrafts, note: RemoteNote, kind: PublicCommentKind) {
  return {
    ...current,
    [kind]: {
      content: note[kind].content,
      publicCommentId: note[kind].publicCommentId,
      publishedAt: note[kind].publishedAt,
      publishedContent: note[kind].publishedContent,
    },
  }
}

function AnswerEditor({
  sourceId,
  onSynced,
  onCompare,
  rating,
  writing,
}: {
  sourceId: string
  onSynced: () => void | Promise<void>
  onCompare: () => void
  rating: ReactNode
  writing?: boolean
}) {
  const { user, refresh, loading: sessionLoading } = useSession()
  const [storageError, setStorageError] = useState(false)
  const [saving, setSaving] = useState(false)
  const [loadingDraft, setLoadingDraft] = useState(false)
  const [undo, setUndo] = useState<{
    kind: PublicCommentKind
    content: string
    reviewed: boolean
  } | null>(null)
  // CodeMirror defers external text changes while typing. Reset its buffer
  // only on an explicit clear or when switching to a different document.
  const [clearCount, setClearCount] = useState(0)
  const [toolsOpen, setToolsOpen] = useState(false)
  const [reviewed, setReviewed] = useState<Record<PublicCommentKind, boolean>>({
    answer: false,
    explain: false,
  })
  const initializedRef = useRef(false)
  const draftDirtyRef = useRef<Record<PublicCommentKind, boolean>>({
    answer: false,
    explain: false,
  })
  const draftsRef = useRef<EditorDrafts>(createEmptyDrafts())
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const codeEditorRef = useRef<ReactCodeMirrorRef | null>(null)
  const exportContentRef = useRef<HTMLDivElement>(null)
  const modeScrollYRef = useRef<number | null>(null)
  const [drafts, setDrafts] = useState<EditorDrafts>(() => createEmptyDrafts())
  const [activeKind, setActiveKind] = useState<PublicCommentKind>(() => readAnswerEditorKind())
  const [mode, setMode] = useState<'edit' | 'preview'>('edit')
  const [fullscreen, setFullscreen] = useState(false)
  const [collapsed, setCollapsedState] = useState(() => !writing && readAnswerEditorCollapsed())
  const [editorTone, setEditorTone] = useState<AnswerEditorTone>(() => readAnswerEditorTone())
  const [pendingCursor, setPendingCursor] = useState<number | null>(null)
  const [syncError, setSyncError] = useState('')
  const [actionMessage, setActionMessage] = useState('')
  const [publishing, setPublishing] = useState(false)
  const [unpublishing, setUnpublishing] = useState(false)

  const question = getQuestion(sourceId)
  const activeDraft = drafts[activeKind]
  const activeLabel = draftKindLabels[activeKind]
  const content = activeDraft.content
  const hasPublished = Boolean(activeDraft.publicCommentId)
  const hasUnpublishedChanges =
    hasPublished && activeDraft.content.trim() !== activeDraft.publishedContent.trim()
  const busy = publishing || unpublishing || saving || loadingDraft || sessionLoading
  const publishDisabled =
    busy || !user || content.trim().length < 2 || (hasPublished && !hasUnpublishedChanges)
  const publishLabel = hasPublished
    ? hasUnpublishedChanges
      ? `更新${activeLabel}`
      : '已公开'
    : `发布${activeLabel}`
  const statusText = hasPublished
    ? hasUnpublishedChanges
      ? '有修改未公开'
      : `${activeLabel}已公开`
    : content.trim()
      ? reviewed[activeKind]
        ? user
          ? '已保存 · 未公开'
          : '已保存在本机'
        : '草稿已保存'
      : '本机自动保存'
  const visibleStatusText = storageError ? '未存入本机' : actionMessage || statusText
  const placeholder =
    activeKind === 'answer' ? '如果面对面被问到，你会怎么说？' : '写详解，可以展开原理、例子和代码'
  const setEditorCollapsed = (next: boolean) => {
    setCollapsedState(next)
    writeAnswerEditorCollapsed(next)
    if (next) setFullscreen(false)
  }
  const toggleEditorTone = () => {
    const nextTone = editorTone === 'dark' ? 'light' : 'dark'
    setEditorTone(nextTone)
    writeAnswerEditorTone(nextTone)
  }
  const selectActiveKind = (kind: PublicCommentKind) => {
    setActiveKind(kind)
    writeAnswerEditorKind(kind)
    if (!drafts[kind].content.trim()) setMode('edit')
  }

  useEffect(() => {
    draftsRef.current = drafts
  }, [drafts])

  useEffect(() => {
    if (!actionMessage) return

    const timer = window.setTimeout(() => setActionMessage(''), 1600)
    return () => window.clearTimeout(timer)
  }, [actionMessage])

  const readReviewState = useCallback(
    (drafts: EditorDrafts) => {
      const local = getLocalNote(sourceId, user?.id)
      setReviewed({
        answer: Boolean(local?.answerReviewed && local.answerContent === drafts.answer.content),
        explain: Boolean(local?.explainReviewed && local.explainContent === drafts.explain.content),
      })
    },
    [sourceId, user?.id],
  )

  const saveLocal = useCallback(
    (kind: PublicCommentKind, value: string, isReviewed?: boolean) => {
      try {
        saveLocalNote(sourceId, value, kind, isReviewed, user?.id)
        setStorageError(false)
        return true
      } catch {
        setStorageError(true)
        return false
      }
    },
    [sourceId, user?.id],
  )

  useEffect(() => {
    const nextDrafts = mergeLocalAndRemoteDrafts(sourceId, null, user?.id)
    readReviewState(nextDrafts)
    setDrafts(nextDrafts)
    setMode('edit')
    setFullscreen(false)
    setSyncError('')
    initializedRef.current = false
    draftDirtyRef.current = { answer: false, explain: false }
  }, [sourceId, readReviewState, user?.id])

  useEffect(() => {
    if (!user?.id) {
      setLoadingDraft(false)
      initializedRef.current = true
      return
    }

    let cancelled = false

    setLoadingDraft(true)
    getRemoteNote(sourceId)
      .then(({ note }) => {
        if (cancelled) return

        const nextDrafts = mergeLocalAndRemoteDrafts(sourceId, note, user?.id)
        for (const { value: kind } of draftKindOptions) {
          if (draftDirtyRef.current[kind]) {
            nextDrafts[kind].content = draftsRef.current[kind].content
          }
        }
        setDrafts(nextDrafts)
        readReviewState(nextDrafts)
        setSyncError('')
      })
      .catch((caught) => {
        if (cancelled) return
        setSyncError(caught instanceof Error ? caught.message : '同步失败')
      })
      .finally(() => {
        if (!cancelled) {
          initializedRef.current = true
          setLoadingDraft(false)
        }
      })

    return () => {
      cancelled = true
    }
  }, [sourceId, user?.id, readReviewState])

  // Each draft keeps its own clock when the reader changes tabs.
  const scheduleDraft = useCallback(
    (kind: PublicCommentKind, content: string) => {
      const expectedUserId = user?.id
      if (
        !expectedUserId ||
        loadingDraft ||
        !initializedRef.current ||
        !draftDirtyRef.current[kind]
      )
        return
      const timer = window.setTimeout(() => {
        if (!draftDirtyRef.current[kind] || draftsRef.current[kind].content !== content) return
        saveRemoteNote({ sourceId, kind, content, expectedUserId, action: 'draft' })
          .then(async () => {
            if (draftsRef.current[kind].content === content) draftDirtyRef.current[kind] = false
            setSyncError('')
            await refresh()
          })
          .catch((caught) => setSyncError(caught instanceof Error ? caught.message : '同步失败'))
      }, 30_000)
      return () => window.clearTimeout(timer)
    },
    [loadingDraft, refresh, sourceId, user?.id],
  )

  useEffect(
    () => scheduleDraft('answer', drafts.answer.content),
    [scheduleDraft, drafts.answer.content],
  )
  useEffect(
    () => scheduleDraft('explain', drafts.explain.content),
    [scheduleDraft, drafts.explain.content],
  )

  useEffect(() => {
    if (!fullscreen) return

    const previousOverflow = document.body.style.overflow
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setFullscreen(false)
    }

    document.body.style.overflow = 'hidden'
    window.addEventListener('keydown', onKeyDown)

    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [fullscreen])

  const updateContent = (value: string, isReviewed = false) => {
    setUndo(null)
    setReviewed((previous) => ({ ...previous, [activeKind]: isReviewed }))
    draftDirtyRef.current[activeKind] = true
    setDrafts((current) => ({
      ...current,
      [activeKind]: {
        ...current[activeKind],
        content: value,
      },
    }))
    saveLocal(activeKind, value, isReviewed)
  }

  const compare = async () => {
    if (!content.trim() || busy) return
    setSaving(true)
    setSyncError('')
    try {
      const local = saveLocal(activeKind, content, !user)
      if (user) {
        await saveRemoteNote({
          sourceId,
          kind: activeKind,
          content,
          expectedUserId: user.id,
          action: 'draft',
        })
        if (draftsRef.current[activeKind].content !== content) return
        draftDirtyRef.current[activeKind] = false
        saveLocal(activeKind, content, true)
      } else if (!local) return
      setReviewed((previous) => ({ ...previous, [activeKind]: true }))
      setFullscreen(false)
      setMode('preview')
      onCompare()
    } catch (error) {
      setSyncError(error instanceof Error ? error.message : '同步失败')
    } finally {
      setSaving(false)
    }
  }

  const syncRemoteResult = async (note: RemoteNote | null, kind: PublicCommentKind) => {
    if (note) {
      if (draftsRef.current[kind].content !== content) {
        setDrafts((current) => ({
          ...current,
          [kind]: { ...note[kind], content: current[kind].content },
        }))
        await onSynced()
        return
      }
      setDrafts((current) => updateDraftFromRemote(current, note, kind))
      setReviewed((current) => ({ ...current, [kind]: true }))
      saveLocal(kind, note[kind].content, true)
    }

    draftDirtyRef.current[kind] = false
    setSyncError('')
    await onSynced()
  }

  const publishDraft = async () => {
    if (!user) {
      window.location.href = githubLoginUrl()
      return
    }
    if (publishDisabled) return

    setPublishing(true)
    try {
      const payload = await saveRemoteNote({
        expectedUserId: user.id,
        sourceId,
        kind: activeKind,
        content,
        action: 'publish',
      })
      await syncRemoteResult(payload.note, activeKind)
    } catch (caught) {
      setSyncError(caught instanceof Error ? caught.message : '发布失败')
    } finally {
      setPublishing(false)
    }
  }

  const unpublishDraft = async () => {
    if (!user || !hasPublished) return
    if (!window.confirm(`取消公开这份${activeLabel}？草稿会保留。`)) return

    setUnpublishing(true)
    try {
      const payload = await saveRemoteNote({
        expectedUserId: user.id,
        sourceId,
        kind: activeKind,
        content,
        action: 'unpublish',
      })
      await syncRemoteResult(payload.note, activeKind)
    } catch (caught) {
      setSyncError(caught instanceof Error ? caught.message : '取消公开失败')
    } finally {
      setUnpublishing(false)
    }
  }

  const openEditMode = () => {
    if (mode === 'preview') {
      modeScrollYRef.current = window.scrollY
    }

    setMode('edit')
  }

  const openPreviewMode = () => {
    modeScrollYRef.current = null
    setMode('preview')
  }

  const insertMarkdown = (tool: MarkdownToolId) => {
    const editorSelection = codeEditorRef.current?.view?.state.selection.main
    const textarea = textareaRef.current
    const start = editorSelection?.from ?? textarea?.selectionStart ?? content.length
    const end = editorSelection?.to ?? textarea?.selectionEnd ?? content.length
    const result = applyMarkdownTool(content, tool, start, end)

    openEditMode()
    setPendingCursor(result.nextCursor)
    updateContent(result.nextContent)
  }

  const copyContent = async () => {
    if (!content.trim()) return

    try {
      await copyMarkdownText(content)
      setActionMessage('已复制')
    } catch {
      setActionMessage('复制失败')
    }
  }

  const exportImage = async () => {
    const html = exportContentRef.current?.querySelector('.markdown-content')?.innerHTML
    if (!content.trim() || !html) return

    try {
      await exportMarkdownImage({
        title: question?.title ?? 'QFace 作答',
        meta: activeLabel,
        author: user
          ? { name: user.name, login: user.login, avatarUrl: user.avatarUrl }
          : undefined,
        html,
        filename: `qface-${safeExportFilename(question?.title ?? sourceId)}-${activeKind}`,
      })
      setActionMessage('已导出')
    } catch {
      setActionMessage('导出失败')
    }
  }

  useLayoutEffect(() => {
    if (mode !== 'edit' || modeScrollYRef.current === null) return

    const top = modeScrollYRef.current
    modeScrollYRef.current = null
    window.scrollTo({ top, left: window.scrollX, behavior: 'auto' })

    let secondFrame = 0
    const firstFrame = window.requestAnimationFrame(() => {
      window.scrollTo({ top, left: window.scrollX, behavior: 'auto' })
      secondFrame = window.requestAnimationFrame(() => {
        window.scrollTo({ top, left: window.scrollX, behavior: 'auto' })
      })
    })

    return () => {
      window.cancelAnimationFrame(firstFrame)
      if (secondFrame) window.cancelAnimationFrame(secondFrame)
    }
  }, [mode])

  useEffect(() => {
    if ((mode !== 'edit' && !fullscreen) || pendingCursor === null) return

    const timer = window.setTimeout(() => {
      const editorView = codeEditorRef.current?.view

      if (editorView) {
        editorView.dispatch({
          selection: { anchor: pendingCursor },
          scrollIntoView: true,
        })
        editorView.focus()
      } else {
        textareaRef.current?.focus()
        textareaRef.current?.setSelectionRange(pendingCursor, pendingCursor)
      }

      setPendingCursor(null)
    }, 0)

    return () => window.clearTimeout(timer)
  }, [fullscreen, mode, pendingCursor])

  if (collapsed && !fullscreen) {
    return (
      <div className="answer-editor answer-editor--collapsed">
        <button
          className="answer-editor__collapsed-trigger"
          type="button"
          onClick={() => setEditorCollapsed(false)}
          aria-expanded="false"
        >
          <span>
            <strong>我的作答</strong>
          </span>
          <em>展开</em>
        </button>
      </div>
    )
  }

  return (
    <div className={fullscreen ? 'answer-editor answer-editor--fullscreen' : 'answer-editor'}>
      <div className="answer-editor__paper">
        <div className="answer-editor__head">
          <fieldset className="answer-editor__kind" aria-label="作答类型">
            {draftKindOptions.map((item) => (
              <button
                type="button"
                data-active={activeKind === item.value ? 'true' : undefined}
                onClick={() => selectActiveKind(item.value)}
                key={item.value}
              >
                {item.label}
              </button>
            ))}
          </fieldset>
          <div className="answer-editor__head-actions">
            {!fullscreen && (
              <button
                type="button"
                className="answer-editor__collapse-button"
                onClick={() => setToolsOpen(!toolsOpen)}
                aria-expanded={toolsOpen}
                aria-label="Markdown 工具"
              >
                工具
              </button>
            )}
            <span className="answer-editor__state">{visibleStatusText}</span>
            {!fullscreen ? (
              <button
                className="answer-editor__collapse-button"
                type="button"
                onClick={() => setEditorCollapsed(true)}
              >
                收起
              </button>
            ) : null}
          </div>
        </div>

        <div className="answer-editor__toolbar" hidden={!toolsOpen && !fullscreen}>
          <div className="answer-editor__tools">
            {markdownTools.map((tool) => (
              <button
                type="button"
                onClick={() => insertMarkdown(tool.id)}
                title={tool.title}
                key={tool.id}
              >
                {tool.label}
              </button>
            ))}
          </div>
          <span className="answer-editor__toolbar-divider" aria-hidden="true" />
          <button
            type="button"
            className="answer-editor__toolbar-action"
            onClick={copyContent}
            disabled={!content.trim()}
            aria-label="复制全文"
            title="复制全文"
          >
            <Copy size={14} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="answer-editor__toolbar-action"
            onClick={exportImage}
            disabled={!content.trim()}
            aria-label="导出图片"
            title="导出图片"
          >
            <ImageDown size={14} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="answer-editor__toolbar-action"
            onClick={toggleEditorTone}
            aria-label={editorTone === 'dark' ? '切换亮色编辑区' : '切换深色编辑区'}
            title={editorTone === 'dark' ? '亮色编辑区' : '深色编辑区'}
          >
            {editorTone === 'dark' ? (
              <Sun size={14} aria-hidden="true" />
            ) : (
              <Moon size={14} aria-hidden="true" />
            )}
          </button>
          <button
            type="button"
            className="markdown-hint"
            data-tooltip="Markdown 渲染：普通换行不分段，空一行分段"
            aria-label="Markdown 渲染：普通换行不分段，空一行分段"
          >
            <Info size={13} aria-hidden="true" />
          </button>
          <div className="answer-editor__view-actions">
            {!fullscreen ? (
              <fieldset className="answer-editor__mode" aria-label="编辑模式">
                <button
                  type="button"
                  data-active={mode === 'edit' ? 'true' : undefined}
                  onClick={openEditMode}
                >
                  编辑
                </button>
                <button
                  type="button"
                  data-active={mode === 'preview' ? 'true' : undefined}
                  onClick={openPreviewMode}
                >
                  预览
                </button>
              </fieldset>
            ) : null}
            <button
              className="answer-editor__fullscreen-button"
              type="button"
              onClick={() => setFullscreen((current) => !current)}
              aria-label={fullscreen ? '退出全屏' : '全屏编辑'}
              title={fullscreen ? '退出全屏' : '全屏编辑'}
            >
              {fullscreen ? (
                <Minimize2 size={14} aria-hidden="true" />
              ) : (
                <Maximize2 size={14} aria-hidden="true" />
              )}
            </button>
          </div>
        </div>

        {fullscreen ? (
          <div className="answer-editor__fullscreen-grid">
            <div className="answer-editor__fullscreen-pane">
              <Suspense
                fallback={
                  <textarea
                    ref={textareaRef}
                    value={content}
                    onChange={(event) => updateContent(event.currentTarget.value)}
                    placeholder={placeholder}
                    aria-label={`我的${activeLabel}`}
                  />
                }
              >
                <MarkdownEditor
                  key={`${activeKind}:${clearCount}`}
                  value={content}
                  onChange={updateContent}
                  placeholder={placeholder}
                  editorRef={codeEditorRef}
                  tone={editorTone}
                />
              </Suspense>
            </div>
            <LazyMarkdownContent
              content={content}
              className="answer-editor__preview answer-editor__preview--split markdown-content"
              emptyText="预览为空"
            />
          </div>
        ) : mode === 'preview' ? (
          <LazyMarkdownContent
            content={content}
            className="answer-editor__preview markdown-content"
            emptyText="预览为空"
          />
        ) : (
          <Suspense
            fallback={
              <textarea
                ref={textareaRef}
                value={content}
                onChange={(event) => updateContent(event.currentTarget.value)}
                placeholder={placeholder}
                aria-label={`我的${activeLabel}`}
              />
            }
          >
            <MarkdownEditor
              key={`${activeKind}:${clearCount}`}
              label={`我的${activeLabel}`}
              value={content}
              onChange={updateContent}
              placeholder={placeholder}
              editorRef={codeEditorRef}
              tone={editorTone}
            />
          </Suspense>
        )}

        <div className="markdown-export-source" ref={exportContentRef} aria-hidden="true">
          <LazyMarkdownContent content={content} className="markdown-content" />
        </div>
      </div>

      <div className="answer-editor__footer">
        {storageError && (
          <span role="alert" className="answer-editor__error">
            本机存储不可用，请先复制内容。
          </span>
        )}
        {syncError ? (
          <span role="alert" className="answer-editor__error">
            {syncError}
          </span>
        ) : null}
        {rating}
        {mode === 'preview' && !fullscreen && (
          <button className="practice-link" type="button" onClick={openEditMode}>
            修改
          </button>
        )}
        {undo?.kind === activeKind ? (
          <button
            className="practice-link"
            type="button"
            onClick={() => updateContent(undo.content, undo.reviewed)}
          >
            撤销清空
          </button>
        ) : (
          content.trim() &&
          !hasPublished && (
            <button
              className="clear-draft"
              aria-label={`清空${activeLabel}`}
              title={`清空${activeLabel}`}
              type="button"
              disabled={busy}
              onClick={() => {
                setClearCount((count) => count + 1)
                updateContent('')
                setUndo({ kind: activeKind, content, reviewed: reviewed[activeKind] })
                openEditMode()
              }}
            >
              <Trash2 size={15} />
            </button>
          )
        )}

        <div className="answer-editor__actions">
          {user ? (
            <>
              {hasPublished ? (
                <button
                  className="answer-editor__secondary-action"
                  type="button"
                  onClick={unpublishDraft}
                  disabled={busy}
                >
                  {unpublishing ? '取消中' : '取消公开'}
                </button>
              ) : null}
              <button
                className="answer-editor__publish"
                type="button"
                onClick={publishDraft}
                disabled={publishDisabled}
              >
                {publishing ? '发布中' : publishLabel}
              </button>
            </>
          ) : (
            <a className="answer-editor__login" href={githubLoginUrl()}>
              登录发布
            </a>
          )}
          <button
            className="practice-button"
            type="button"
            onClick={compare}
            disabled={busy || !content.trim()}
          >
            {saving ? '保存中' : '保存并对照'}
          </button>
        </div>
      </div>
    </div>
  )
}

export function CommentComposer({
  sourceId,
  parentId,
  kind,
  compact,
  placeholder,
  showCount = true,
  submitLabel,
  onCreated,
}: {
  sourceId: string
  parentId?: string
  kind?: CommentKind
  compact?: boolean
  placeholder?: string
  showCount?: boolean
  submitLabel?: string
  onCreated: (comment: CommunityComment) => void | Promise<void>
}) {
  const { user } = useSession()
  const [content, setContent] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState('')

  const submit = async () => {
    if (!user) {
      window.location.href = githubLoginUrl()
      return
    }
    if (!content.trim()) return

    setSubmitting(true)
    setSubmitError('')
    try {
      const payload = await createComment({
        sourceId,
        parentId,
        kind,
        content,
      })
      setContent('')
      await onCreated(payload.comment)
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : '发布失败，请重试')
    } finally {
      setSubmitting(false)
    }
  }

  if (!user) {
    return (
      <div className="comment-login comment-login--compact">
        <a href={githubLoginUrl()}>登录回复</a>
      </div>
    )
  }

  return (
    <div className={compact ? 'comment-composer comment-composer--compact' : 'comment-composer'}>
      <textarea
        value={content}
        onChange={(event) => setContent(event.currentTarget.value)}
        placeholder={placeholder ?? (parentId ? '回复' : '写回答')}
        aria-label={placeholder ?? (parentId ? '回复' : '写回答')}
        readOnly={submitting}
      />
      {submitError && (
        <span role="alert" className="answer-editor__error">
          {submitError}
        </span>
      )}
      <div
        className={
          parentId
            ? 'comment-composer__footer comment-composer__footer--reply'
            : 'comment-composer__footer'
        }
      >
        {!parentId && showCount ? <span>{content.trim().length} 字</span> : null}
        <button type="button" onClick={submit} disabled={submitting || !content.trim()}>
          {submitting ? '发布中' : (submitLabel ?? (parentId ? '回复' : '发布'))}
        </button>
      </div>
    </div>
  )
}

export function CommentAvatar({ user }: { user: CommunityComment['user'] }) {
  return (
    <span className="comment-item__avatar">
      <Avatar user={user} />
    </span>
  )
}

export function CommentAuthor({ user }: { user: CommunityComment['user'] }) {
  const name = user.name || user.login
  const title = `@${user.login}`

  if (!user.htmlUrl) {
    return (
      <strong className="comment-author" title={title}>
        {name}
      </strong>
    )
  }

  return (
    <a
      className="comment-author"
      href={user.htmlUrl}
      target="_blank"
      rel="noreferrer"
      title={title}
    >
      <strong>{name}</strong>
    </a>
  )
}

export function CollapsibleCommentContent({
  content,
  className,
  defaultCollapsed = false,
}: {
  content: string
  className?: string
  defaultCollapsed?: boolean
}) {
  const [expanded, setExpanded] = useState(false)
  const shouldCollapse = defaultCollapsed || content.trim().length > commentCollapseThreshold

  return (
    <>
      <LazyMarkdownContent
        content={content}
        className={[
          'comment-content markdown-content',
          className,
          shouldCollapse && !expanded ? 'comment-content--clamped' : '',
        ]
          .filter(Boolean)
          .join(' ')}
      />
      {shouldCollapse ? (
        <button
          className="comment-content-toggle"
          type="button"
          onClick={() => setExpanded((current) => !current)}
        >
          {expanded ? '收起' : '展开全文'}
        </button>
      ) : null}
    </>
  )
}

export function CommentItem({
  comment,
  replies,
  sourceId,
  showKindLabel = true,
  allowReplies = true,
  onCreated,
  onUpdated,
  onDeleted,
}: {
  comment: CommunityComment
  replies: CommunityComment[]
  sourceId: string
  showKindLabel?: boolean
  allowReplies?: boolean
  onCreated: (comment: CommunityComment) => void | Promise<void>
  onUpdated: (comment: CommunityComment) => void
  onDeleted: (commentId: string) => void
}) {
  const { user } = useSession()
  const [replying, setReplying] = useState(false)
  const [repliesExpanded, setRepliesExpanded] = useState(false)

  const [pending, setPending] = useState(false)
  const [actionError, setActionError] = useState('')
  const runAction = async (action: () => Promise<void>) => {
    if (pending) return
    setPending(true)
    setActionError('')
    try {
      await action()
    } catch (error) {
      setActionError(error instanceof Error ? error.message : '操作失败，请重试')
    } finally {
      setPending(false)
    }
  }

  const remove = async () => {
    if (!window.confirm('删除这条回复？')) return

    await deleteComment(comment.id)
    onDeleted(comment.id)
  }

  const vote = async (value: -1 | 1) => {
    if (!user) {
      window.location.href = githubLoginUrl()
      return
    }

    const nextValue = comment.viewerVote === value ? 0 : value
    const payload = await voteComment(comment.id, nextValue)
    onUpdated(payload.comment)
  }

  const accept = async () => {
    const payload = await acceptComment(comment.id, !comment.acceptedAt)
    onUpdated(payload.comment)
  }

  return (
    <article className="comment-item">
      <CommentAvatar user={comment.user} />

      <div className="comment-item__main">
        <div className="comment-item__meta">
          <CommentAuthor user={comment.user} />
          <CommentTime createdAt={comment.createdAt} updatedAt={comment.updatedAt} />
          {comment.acceptedAt ? <em>已采纳</em> : null}
          {showKindLabel && !comment.parentId ? (
            <span className="comment-kind-label">#{kindLabels[comment.kind]}</span>
          ) : null}
        </div>

        <CollapsibleCommentContent content={comment.content} />

        <div className="comment-actions">
          <button
            className="comment-vote"
            type="button"
            data-active={comment.viewerVote === 1 ? 'true' : undefined}
            disabled={pending}
            onClick={() => runAction(() => vote(1))}
            aria-label="顶贴"
            title="顶贴"
          >
            <ArrowUp size={14} aria-hidden="true" />
            <span>{comment.upvotes}</span>
          </button>
          <button
            className="comment-vote comment-vote--down"
            type="button"
            data-active={comment.viewerVote === -1 ? 'true' : undefined}
            disabled={pending}
            onClick={() => runAction(() => vote(-1))}
            aria-label="踩贴"
            title="踩贴"
          >
            <ArrowDown size={14} aria-hidden="true" />
          </button>
          {allowReplies && !comment.parentId ? (
            <button
              className="comment-reply-button"
              type="button"
              onClick={() => setReplying((current) => !current)}
              aria-label={replying ? '收起回复框' : '回复'}
              title={replying ? '收起回复框' : '回复'}
            >
              <MessageCircle size={14} aria-hidden="true" />
            </button>
          ) : null}
          {allowReplies && !comment.parentId && replies.length ? (
            <button
              className="comment-replies-toggle"
              type="button"
              onClick={() => setRepliesExpanded((current) => !current)}
            >
              {repliesExpanded ? '收起回复' : `${replies.length} 条回复`}
            </button>
          ) : null}
          {comment.canAccept ? (
            <button type="button" disabled={pending} onClick={() => runAction(accept)}>
              {comment.acceptedAt ? '取消采纳' : '采纳'}
            </button>
          ) : null}
          {comment.parentId && comment.canDelete ? (
            <button
              className="comment-delete-button"
              type="button"
              disabled={pending}
              onClick={() => runAction(remove)}
              aria-label="删除回复"
              title="删除回复"
            >
              <Trash2 size={14} aria-hidden="true" />
            </button>
          ) : null}
        </div>

        {actionError && (
          <span role="alert" className="answer-editor__error">
            {actionError}
          </span>
        )}

        {allowReplies && replying ? (
          <CommentComposer
            sourceId={sourceId}
            parentId={comment.id}
            compact
            onCreated={(reply) => {
              onCreated(reply)
              setReplying(false)
              setRepliesExpanded(true)
            }}
          />
        ) : null}

        {allowReplies && replies.length && repliesExpanded ? (
          <div className="comment-replies">
            {replies.map((reply) => (
              <CommentItem
                comment={reply}
                replies={[]}
                sourceId={sourceId}
                showKindLabel={showKindLabel}
                allowReplies={allowReplies}
                onCreated={onCreated}
                onUpdated={onUpdated}
                onDeleted={onDeleted}
                key={reply.id}
              />
            ))}
          </div>
        ) : null}
      </div>
    </article>
  )
}
