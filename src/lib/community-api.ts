import { questionCatalog } from '@/lib/questions'
import type {
  CommentKind,
  CommunityComment,
  NoteSaveAction,
  PublicCommentKind,
} from '@/types/community'

export class ApiError extends Error {
  status: number

  constructor(message: string, status: number) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

async function parseResponse<T>(response: Response): Promise<T> {
  const contentType = response.headers.get('content-type') ?? ''
  const data = contentType.includes('application/json') ? await response.json() : undefined

  if (!response.ok) {
    const errorMessage =
      data && typeof data === 'object' && 'error' in data && typeof data.error === 'string'
        ? data.error
        : '请求失败'

    throw new ApiError(errorMessage, response.status)
  }

  if (data === undefined) throw new ApiError('服务返回了无效数据', 502)
  return data as T
}

export async function apiGet<T>(url: string) {
  return parseResponse<T>(await fetch(url, { credentials: 'include' }))
}

export async function apiSend<T>(
  url: string,
  method: 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  body?: unknown,
) {
  return parseResponse<T>(
    await fetch(url, {
      method,
      credentials: 'include',
      headers: body === undefined ? undefined : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  )
}

export function githubLoginUrl(redirect?: string) {
  const nextRedirect =
    redirect ?? `${window.location.pathname}${window.location.search}${window.location.hash}`
  return `/api/auth/github/start?redirect=${encodeURIComponent(nextRedirect)}`
}

function isCommentsPayload(payload: unknown): payload is { comments: CommunityComment[] } {
  return Boolean(
    payload &&
      typeof payload === 'object' &&
      'comments' in payload &&
      Array.isArray(payload.comments),
  )
}

export interface QuestionStats {
  sourceId: string
  commentCount: number
  answerCount: number
  explainCount: number
  discussionCount: number
  lastCommentAt: string | null
}

export type QuestionStatsMap = Record<string, QuestionStats>
interface QuestionStatsPayload {
  stats: QuestionStatsMap
}

const questionStatsCacheKey = `qface:question-stats:${questionCatalog.catalogVersion}`
const questionStatsCacheTtl = 5 * 60 * 1000

function isQuestionStatsPayload(payload: unknown): payload is { stats: QuestionStatsMap } {
  return Boolean(
    payload &&
      typeof payload === 'object' &&
      'stats' in payload &&
      payload.stats &&
      typeof payload.stats === 'object',
  )
}

function readQuestionStatsCache() {
  if (typeof window === 'undefined') return null

  try {
    const cached = JSON.parse(window.sessionStorage.getItem(questionStatsCacheKey) ?? 'null') as {
      cachedAt?: number
      payload?: unknown
    } | null

    if (!cached?.cachedAt || !isQuestionStatsPayload(cached.payload)) return null
    if (Date.now() - cached.cachedAt > questionStatsCacheTtl) return null

    return cached.payload
  } catch {
    return null
  }
}

function writeQuestionStatsCache(payload: QuestionStatsPayload) {
  if (typeof window === 'undefined') return

  try {
    window.sessionStorage.setItem(
      questionStatsCacheKey,
      JSON.stringify({ cachedAt: Date.now(), payload }),
    )
  } catch {
    // Ignore storage failures; the live API response is still returned.
  }
}

function clearQuestionStatsCache() {
  if (typeof window === 'undefined') return

  try {
    window.sessionStorage.removeItem(questionStatsCacheKey)
  } catch {
    // Ignore storage failures.
  }
}

export async function getComments(sourceId: string, kind = 'all') {
  const params = new URLSearchParams({ sourceId })
  if (kind !== 'all') params.set('kind', kind)

  const payload = await apiGet<{ comments: CommunityComment[] }>(
    `/api/comments?${params.toString()}`,
  )
  if (!isCommentsPayload(payload)) throw new ApiError('评论数据格式错误', 502)
  return payload
}

export type MyReply = Pick<CommunityComment, 'id' | 'sourceId' | 'content' | 'createdAt'>

export function getMyReplies() {
  return apiGet<{ replies: MyReply[] }>('/api/comments/mine')
}

export async function createComment(input: {
  sourceId: string
  parentId?: string | null
  kind?: CommentKind
  content: string
}) {
  const payload = await apiSend<{ comment: import('@/types/community').CommunityComment }>(
    '/api/comments',
    'POST',
    input,
  )
  clearQuestionStatsCache()
  return payload
}

export async function deleteComment(id: string) {
  const payload = await apiSend<{ ok: true }>(`/api/comments/${id}`, 'DELETE')
  clearQuestionStatsCache()
  return payload
}

export function voteComment(id: string, value: -1 | 0 | 1) {
  return apiSend<{ comment: import('@/types/community').CommunityComment }>(
    `/api/comments/${id}/vote`,
    'POST',
    { value },
  )
}

export function acceptComment(id: string, accepted: boolean) {
  return apiSend<{ comment: import('@/types/community').CommunityComment }>(
    `/api/comments/${id}/accept`,
    'POST',
    { accepted },
  )
}

export async function getQuestionStats() {
  const cached = readQuestionStatsCache()
  if (cached) return cached

  const payload = await parseResponse<QuestionStatsPayload>(
    await fetch(`/api/questions/stats?catalog=${questionCatalog.catalogVersion}`, {
      credentials: 'omit',
      cache: 'no-cache',
    }),
  )
  if (!isQuestionStatsPayload(payload)) throw new ApiError('题目统计数据格式错误', 502)
  writeQuestionStatsCache(payload)
  return payload
}

export function getRemoteNote(sourceId: string) {
  const params = new URLSearchParams({ sourceId })
  return apiGet<{ note: import('@/types/community').RemoteNote | null }>(
    `/api/notes?${params.toString()}`,
  )
}

export function getRemoteNotes() {
  return apiGet<{ notes: import('@/types/community').RemoteNote[] }>('/api/notes')
}

// Each PUT reads and replaces the entire note. Serialize the two draft kinds
// and mastery updates for the same account and question.
const noteWrites = new Map<string, Promise<unknown>>()

export async function saveRemoteNote(input: {
  expectedUserId: string
  sourceId: string
  kind?: PublicCommentKind
  content?: string
  mastery?: number
  action?: NoteSaveAction
}) {
  const key = `${input.expectedUserId}:${input.sourceId}`
  const previous = noteWrites.get(key) ?? Promise.resolve()
  const send = () =>
    apiSend<{ note: import('@/types/community').RemoteNote | null }>('/api/notes', 'PUT', input)
  const write = previous.then(send, send)
  noteWrites.set(key, write)
  try {
    const payload = await write
    if (input.action === 'publish' || input.action === 'unpublish') clearQuestionStatsCache()
    return payload
  } finally {
    if (noteWrites.get(key) === write) noteWrites.delete(key)
  }
}
