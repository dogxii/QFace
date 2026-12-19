import { useState } from 'react'
import type { CommunityUser } from '@/types/community'

export function artwork(index: number) {
  return `/avatars/0${(index % 6) + 1}.webp`
}

function fallback(user?: CommunityUser | null) {
  if (!user) return artwork(0)
  const hash = [...user.id].reduce((value, char) => (value * 31 + char.charCodeAt(0)) >>> 0, 0)
  return artwork(1 + (hash % 5))
}

export function Avatar({ user }: { user?: CommunityUser | null }) {
  const [failedUrl, setFailedUrl] = useState<string>()
  const url = user?.avatarUrl
  const useOriginal = url && url !== failedUrl
  return (
    <img
      className="portrait"
      src={useOriginal ? url : fallback(user)}
      alt=""
      referrerPolicy="no-referrer"
      onError={useOriginal ? () => setFailedUrl(url) : undefined}
    />
  )
}
