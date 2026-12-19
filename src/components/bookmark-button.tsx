import { Bookmark } from 'lucide-react'
import { useEffect, useState } from 'react'
import { bookmarksChangedEvent, isLocalBookmarked, setLocalBookmark } from '@/lib/local-bookmarks'
import { getQuestion, questionText } from '@/lib/questions'

export function BookmarkButton({ sourceId }: { sourceId: string }) {
  const [bookmarked, setBookmarked] = useState(false)

  useEffect(() => {
    const updateBookmark = () => setBookmarked(isLocalBookmarked(sourceId))

    updateBookmark()
    window.addEventListener(bookmarksChangedEvent, updateBookmark)
    window.addEventListener('storage', updateBookmark)

    return () => {
      window.removeEventListener(bookmarksChangedEvent, updateBookmark)
      window.removeEventListener('storage', updateBookmark)
    }
  }, [sourceId])

  const [error, setError] = useState(false)
  const title = questionText(getQuestion(sourceId)?.title ?? sourceId).heading
  const toggle = () => {
    const next = !bookmarked
    try {
      setLocalBookmark(sourceId, next)
      setError(false)
    } catch {
      setError(true)
    }
  }

  return (
    <>
      <button
        className="bookmark"
        type="button"
        aria-pressed={bookmarked}
        aria-label={`${bookmarked ? '取消收藏' : '收藏题目'} · ${title}`}
        title={bookmarked ? '取消收藏' : '收藏'}
        data-active={bookmarked ? 'true' : undefined}
        onClick={toggle}
      >
        <Bookmark size={18} fill={bookmarked ? 'currentColor' : 'none'} aria-hidden="true" />
      </button>
      {error && <span role="alert">无法保存收藏</span>}
    </>
  )
}
