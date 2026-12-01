/**
 * Khung giờ truy cập (01 A1): không có khung nào = toàn thời gian. weekday 1 = Thứ Hai … 7 = Chủ nhật,
 * giờ theo Asia/Ho_Chi_Minh (UTC+7, không đổi giờ mùa hè). end ≤ start = khung qua nửa đêm.
 */
export interface AccessWindow {
  weekday: number
  start: string
  end: string
}

const VN_OFFSET_MS = 7 * 3600_000

export function vnClock(now: Date): { weekday: number; time: string } {
  const t = new Date(now.getTime() + VN_OFFSET_MS)
  const wd = t.getUTCDay() // 0 = CN
  const pad = (n: number) => String(n).padStart(2, '0')
  return {
    weekday: wd === 0 ? 7 : wd,
    time: `${pad(t.getUTCHours())}:${pad(t.getUTCMinutes())}:${pad(t.getUTCSeconds())}`,
  }
}

const norm = (s: string) => (s.length === 5 ? `${s}:00` : s.slice(0, 8))

export function isWithinAccessWindows(windows: readonly AccessWindow[], now: Date): boolean {
  if (!windows.length) return true
  const { weekday, time } = vnClock(now)
  const prevDay = weekday === 1 ? 7 : weekday - 1
  return windows.some((w) => {
    const s = norm(w.start)
    const e = norm(w.end)
    if (s < e) return w.weekday === weekday && time >= s && time < e
    // qua nửa đêm: phần tối của ngày w.weekday + phần sáng của ngày hôm sau
    return (w.weekday === weekday && time >= s) || (w.weekday === prevDay && time < e)
  })
}
