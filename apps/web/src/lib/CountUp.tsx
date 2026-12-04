/**
 * Số "chạy" từ 0 lên giá trị thật khi thẻ hiện ra (Tổng quan, thẻ tổng báo cáo) — chỉ để nhìn.
 * Chữ cuối cùng luôn là đúng chuỗi đã định dạng truyền vào (không làm tròn, không tính toán tiền ở đây).
 * Không chạy khi người dùng bật giảm chuyển động, khi số quá dài, hoặc khi môi trường không có matchMedia (test).
 */
import { useEffect, useState } from 'react'

const DURATION = 900
const easeOut = (t: number) => 1 - Math.pow(1 - t, 3)

function canAnimate(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  return !window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

export function CountUp({ text }: { text: string }) {
  const [shown, setShown] = useState(text)
  useEffect(() => {
    const m = /^(-?)([\d.]+)$/.exec(text)
    const digits = m?.[2]?.replace(/\./g, '') ?? ''
    if (!m || !digits || digits.length > 15 || !canAnimate()) {
      setShown(text)
      return
    }
    const target = Number.parseInt(digits, 10)
    const grouped = m[2]!.includes('.')
    const fmt = (n: number) => `${m[1]}${grouped ? n.toLocaleString('vi-VN') : String(n)}`
    let raf = 0
    const t0 = performance.now()
    const step = (t: number) => {
      const k = Math.min(1, (t - t0) / DURATION)
      if (k >= 1) {
        setShown(text)
        return
      }
      setShown(fmt(Math.round(target * easeOut(k))))
      raf = requestAnimationFrame(step)
    }
    setShown(fmt(0))
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [text])
  return <>{shown}</>
}
