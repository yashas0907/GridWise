import { useEffect, useRef, useState } from 'react'

export const SPEEDS = ['0.5', '1', '2', '4'] as const
export type Speed = (typeof SPEEDS)[number]

/** One simulated hour per second at 1x. */
export const BASE_INTERVAL_MS = 1000

/**
 * Plays through the day by stepping the selected hour. The timer only chooses which hour of
 * the backend's schedule is shown; it never computes or interpolates a value. Playback stops
 * at 23:00; pressing play there starts again from 00:00.
 */
export function usePlayback(hour: number, setHour: (hour: number) => void) {
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeed] = useState<Speed>('1')
  const interval = BASE_INTERVAL_MS / Number(speed)
  // The latest setter, without restarting the timer whenever the parent re-renders.
  const setHourRef = useRef(setHour)
  useEffect(() => {
    setHourRef.current = setHour
  })

  useEffect(() => {
    if (!playing || hour >= 23) return
    const timer = window.setTimeout(() => {
      setHourRef.current(hour + 1)
      // Stop on the last hour of the day instead of wrapping around.
      if (hour + 1 >= 23) setPlaying(false)
    }, interval)
    return () => window.clearTimeout(timer)
  }, [playing, hour, interval])

  return {
    playing: playing && hour < 23,
    speed,
    setSpeed,
    play: () => {
      if (hour >= 23) setHour(0)
      setPlaying(true)
    },
    pause: () => setPlaying(false),
    restart: () => {
      setHour(0)
      setPlaying(true)
    },
    stop: () => setPlaying(false),
  }
}
