/** Phiên làm việc: người dùng, chi nhánh đang chọn, quyền ở chi nhánh đó (01 A1). */
import { createContext, type ReactNode, useCallback, useContext, useEffect, useState } from 'react'
import type { LoginResult, MeDto } from '@kiot/api-client'
import { api, onAuthLost } from './api'

interface Session {
  me: MeDto | null
  loading: boolean
  branchId: string | null
  /** Có quyền ở chi nhánh đang chọn (chủ cửa hàng: luôn có). `a|b` = có 1 trong các quyền (CR-050). */
  can(perm: string): boolean
  login(b: { username: string; password: string; otp?: string }): Promise<LoginResult>
  logout(): Promise<void>
  switchBranch(id: string): Promise<void>
  reload(): Promise<void>
}

const Ctx = createContext<Session | null>(null)

export function SessionProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<MeDto | null>(null)
  const [loading, setLoading] = useState(api.isLoggedIn)
  const [branchId, setBranchId] = useState(api.branchId)

  const reload = useCallback(async () => {
    if (!api.isLoggedIn) {
      setMe(null)
      setLoading(false)
      return
    }
    setLoading(true)
    try {
      setMe(await api.me())
      setBranchId(api.branchId)
    } catch {
      setMe(null)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void reload()
    return onAuthLost(() => {
      setMe(null)
      setLoading(false)
    })
  }, [reload])

  const s: Session = {
    me,
    loading,
    branchId,
    can: (p) => !!me && (me.user.isOwner || p.split('|').some((k) => me.permissions.includes(k))),
    async login(b) {
      const r = await api.login(b)
      await reload()
      return r
    },
    async logout() {
      await api.logout()
      setMe(null)
    },
    async switchBranch(id) {
      api.setBranch(id)
      setBranchId(id)
      await reload()
    },
    reload,
  }
  return <Ctx.Provider value={s}>{children}</Ctx.Provider>
}

export function useSession(): Session {
  const c = useContext(Ctx)
  if (!c) throw new Error('Thiếu <SessionProvider>')
  return c
}
