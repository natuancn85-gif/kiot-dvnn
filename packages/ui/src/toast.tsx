import { createContext, type ReactNode, useCallback, useContext, useState } from 'react'
import { errorText } from './errors'

type Tone = 'info' | 'success' | 'error'
interface Toast {
  id: number
  text: string
  tone: Tone
}
interface ToastApi {
  show(text: string, tone?: Tone): void
  success(text: string): void
  error(e: unknown): void
}
const Ctx = createContext<ToastApi | null>(null)
/** CR-045 (thử 200 lần máy bán): bán nhanh liên tục → tối đa 3 thông báo cùng lúc, cái cũ nhất tự lui. */
const MAX_TOASTS = 3

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([])
  const show = useCallback((text: string, tone: Tone = 'info') => {
    const id = Date.now() + Math.random()
    setItems((x) => [...x, { id, text, tone }].slice(-MAX_TOASTS))
    setTimeout(() => setItems((x) => x.filter((t) => t.id !== id)), tone === 'error' ? 6000 : 3000)
  }, [])
  const api: ToastApi = {
    show,
    success: (t) => show(t, 'success'),
    error: (e) => show(errorText(e), 'error'),
  }
  return (
    <Ctx.Provider value={api}>
      {children}
      <div className="k-toasts" aria-live="polite">
        {items.map((t) => (
          <div
            key={t.id}
            className={`k-toast k-toast--${t.tone}`}
            role={t.tone === 'error' ? 'alert' : 'status'}
          >
            {t.text}
          </div>
        ))}
      </div>
    </Ctx.Provider>
  )
}

export function useToast(): ToastApi {
  const c = useContext(Ctx)
  if (!c) throw new Error('Thiếu <ToastProvider>')
  return c
}
