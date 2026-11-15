import { useEffect, useRef, useState } from 'react'

export type ViewBox = readonly [number, number, number, number]

export function parseViewBox(text: string): ViewBox {
  const [x, y, w, h] = text.split(/\s+/).map(Number)
  return [x, y, w, h]
}

/**
 * A box around a region, grown to the frame's aspect ratio and padded, never wider than the
 * frame itself, so focusing on an asset zooms in without distorting or leaving the site.
 */
export function focusBox(region: { x: number; y: number; w: number; h: number }, frame: ViewBox, minWidth: number): ViewBox {
  const aspect = frame[2] / frame[3]
  let w = Math.max(minWidth, region.w * 1.9, region.h * 1.9 * aspect)
  w = Math.min(w, frame[2])
  const h = w / aspect
  const cx = region.x + region.w / 2
  const cy = region.y + region.h / 2
  const x = Math.min(frame[0] + frame[2] - w, Math.max(frame[0], cx - w / 2))
  const y = Math.min(frame[1] + frame[3] - h, Math.max(frame[1], cy - h / 2))
  return [x, y, w, h]
}

const ease = (t: number) => 1 - (1 - t) ** 3

/** Glides the SVG viewBox to the target over `ms`; jumps when motion is reduced. */
export function useCamera(target: ViewBox, animate: boolean, ms = 650): ViewBox {
  const [box, setBox] = useState<ViewBox>(target)
  const current = useRef<ViewBox>(target)
  const key = target.join(' ')

  useEffect(() => {
    const from = current.current
    const to = parseViewBox(key)
    if (!animate) {
      current.current = to
      const frame = requestAnimationFrame(() => setBox(to))
      return () => cancelAnimationFrame(frame)
    }
    const start = performance.now()
    let frame = 0
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / ms)
      const k = ease(t)
      const next = from.map((v, i) => v + (to[i] - v) * k) as unknown as ViewBox
      current.current = next
      setBox(next)
      if (t < 1) frame = requestAnimationFrame(step)
    }
    frame = requestAnimationFrame(step)
    return () => cancelAnimationFrame(frame)
  }, [key, animate, ms])

  return box
}
