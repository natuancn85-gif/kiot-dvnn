/** Trạng thái mạng: navigator.onLine + hỏi /health mỗi 15 giây (mạng có nhưng máy chủ không tới được = Offline). */
import { useEffect, useState } from 'react'
import { serverBase } from '@kiot/api-client'

export function useOnline(intervalMs = 15_000): boolean {
  const [online, setOnline] = useState(typeof navigator === 'undefined' ? true : navigator.onLine)
  useEffect(() => {
    let stop = false
    const ping = async () => {
      if (!navigator.onLine) return setOnline(false)
      try {
        const r = await fetch(serverBase() + '/health', { cache: 'no-store' })
        if (!stop) setOnline(r.ok)
      } catch {
        if (!stop) setOnline(false)
      }
    }
    const on = () => void ping()
    const off = () => setOnline(false)
    window.addEventListener('online', on)
    window.addEventListener('offline', off)
    void ping()
    const t = setInterval(ping, intervalMs)
    return () => {
      stop = true
      clearInterval(t)
      window.removeEventListener('online', on)
      window.removeEventListener('offline', off)
    }
  }, [intervalMs])
  return online
}
