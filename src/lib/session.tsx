import type { ReactNode } from 'react'
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { apiGet, apiSend } from '@/lib/community-api'
import type { SessionStats, SessionUser } from '@/types/community'

interface SessionPayload {
  user: SessionUser | null
  stats: SessionStats
}

interface SessionContextValue extends SessionPayload {
  loading: boolean
  refresh: () => Promise<void>
  logout: () => Promise<void>
}

const emptyStats: SessionStats = {
  noteCount: 0,
  commentCount: 0,
}

const SessionContext = createContext<SessionContextValue | undefined>(undefined)

export function SessionProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(null)
  const [stats, setStats] = useState<SessionStats>(emptyStats)
  const [loading, setLoading] = useState(true)

  const epoch = useRef(0)
  const refresh = useCallback(async () => {
    const id = ++epoch.current
    try {
      const payload = await apiGet<SessionPayload>('/api/session')
      if (id !== epoch.current) return
      setUser(payload.user)
      setStats(payload.stats)
    } catch {
      if (id !== epoch.current) return
      setUser(null)
      setStats(emptyStats)
    } finally {
      if (id === epoch.current) setLoading(false)
    }
  }, [])

  const logout = useCallback(async () => {
    await apiSend('/api/auth/logout', 'POST')
    epoch.current++
    setLoading(false)
    setUser(null)
    setStats(emptyStats)
  }, [])

  useEffect(() => {
    refresh()
  }, [refresh])

  const value = useMemo(
    () => ({ user, stats, loading, refresh, logout }),
    [user, stats, loading, refresh, logout],
  )

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>
}

export function useSession() {
  const value = useContext(SessionContext)
  if (!value) throw new Error('useSession must be used inside SessionProvider')

  return value
}
