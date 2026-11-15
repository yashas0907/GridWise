/**
 * Scroll and intro motion for the landing page. Loaded only when the visitor has not asked for
 * reduced motion; without it the page is a normal document with hour controls.
 * Scroll position drives data (the hour shown), never decoration alone.
 */
import { gsap } from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import { SCROLL_SCENES_QUERY } from './motionQuery'

import { RIG_SITE_VIEWBOX, rigFocusViewBox } from '../campus/geometry'

gsap.registerPlugin(ScrollTrigger)

export interface MotionHandlers {
  /** Fractional hour 0-24 for the day story. */
  onStoryClock: (clock: number) => void
  /** Hour shown in the outage story. */
  onBlackoutHour: (hour: number) => void
  blackoutRange: [number, number]
}

/** The hero's opening sequence. Plays at once; it does not wait for the optimizer. */
export function playHeroIntro(root: HTMLElement): () => void {
  const mm = gsap.matchMedia()
  mm.add('(prefers-reduced-motion: no-preference)', () => {
    const q = gsap.utils.selector(root)
    gsap
      .timeline({ defaults: { ease: 'power3.out' } })
      .from(q('[data-hero-line]'), { y: 28, opacity: 0, duration: 0.9, stagger: 0.09 })
      .from(q('[data-hero-scene]'), { opacity: 0, scale: 0.96, duration: 1.4, transformOrigin: '50% 60%' }, 0.15)
      .fromTo(q('[data-hero-scene] .rig-trace'), { strokeDasharray: 1, strokeDashoffset: 1 }, { strokeDashoffset: 0, duration: 1.6, stagger: 0.08, ease: 'power2.inOut', clearProps: 'strokeDasharray,strokeDashoffset' }, 0.5)
      .from(q('[data-hero-scene] [data-asset]'), { opacity: 0, y: 14, duration: 0.8, stagger: 0.07 }, 0.6)
      .from(q('[data-hero-meta]'), { opacity: 0, y: 12, duration: 0.7, stagger: 0.08 }, 1.0)
  })
  return () => mm.revert()
}

/** The pinned, scroll-scrubbed scenes. Set up once the real results have sized the page. */
export function setupLandingMotion(root: HTMLElement, handlers: MotionHandlers): () => void {
  const mm = gsap.matchMedia()
  mm.add(SCROLL_SCENES_QUERY, () => {
    const q = gsap.utils.selector(root)

    // The day story: pinned, scroll scrubs through 24 simulated hours.
    const story = root.querySelector<HTMLElement>('[data-story]')
    if (story) {
      ScrollTrigger.create({
        trigger: story,
        start: 'top top',
        end: '+=320%',
        pin: true,
        scrub: true,
        onUpdate: (self) => handlers.onStoryClock(Math.min(23.99, self.progress * 24)),
      })
      // The camera follows the story: the whole site at night, the solar field through the day,
      // the battery yard for the evening peak, then back out. Framing only; the data is the clock.
      const rig = story.querySelector<SVGSVGElement>('svg[data-layout="wide"]')
      if (rig) {
        const site = RIG_SITE_VIEWBOX
        const solar = rigFocusViewBox('solar', 'wide', 700)
        const battery = rigFocusViewBox('battery', 'wide', 700)
        gsap
          .timeline({ scrollTrigger: { trigger: story, start: 'top top', end: '+=320%', scrub: 0.8 } })
          .set(rig, { attr: { viewBox: site } }, 0)
          .to(rig, { attr: { viewBox: solar }, duration: 0.12, ease: 'power2.inOut' }, 0.22)
          .to(rig, { attr: { viewBox: battery }, duration: 0.12, ease: 'power2.inOut' }, 0.62)
          .to(rig, { attr: { viewBox: site }, duration: 0.1, ease: 'power2.inOut' }, 0.9)
      }
    }

    // The optimization reveal: baseline curve, its peak, then the optimized plan.
    const reveal = root.querySelector<HTMLElement>('[data-reveal]')
    if (reveal) {
      const r = gsap.utils.selector(reveal)
      gsap.set(r('[data-curve]'), { strokeDasharray: 1, strokeDashoffset: 1 })
      gsap.set(r('[data-reveal-step]'), { opacity: 0, y: 18 })
      gsap
        .timeline({ scrollTrigger: { trigger: reveal, start: 'top top', end: '+=240%', pin: true, scrub: 0.6 } })
        .to(r('[data-curve="baseline"]'), { strokeDashoffset: 0, duration: 1.2, ease: 'none' })
        .to(r('[data-reveal-step="baseline"]'), { opacity: 1, y: 0, duration: 0.4 }, '<0.6')
        .to(r('[data-curve="optimized"]'), { strokeDashoffset: 0, duration: 1.2, ease: 'none' })
        .to(r('[data-reveal-step="optimized"]'), { opacity: 1, y: 0, duration: 0.4 }, '<0.6')
        .to(r('[data-reveal-step="results"]'), { opacity: 1, y: 0, duration: 0.5, stagger: 0.15 })
    }

    // The outage: pinned, scroll scrubs through the hours around the blackout.
    const blackout = root.querySelector<HTMLElement>('[data-blackout]')
    if (blackout) {
      const [from, to] = handlers.blackoutRange
      ScrollTrigger.create({
        trigger: blackout,
        start: 'top top',
        end: '+=260%',
        pin: true,
        scrub: true,
        onUpdate: (self) => handlers.onBlackoutHour(Math.min(to, Math.floor(from + self.progress * (to - from + 1)))),
      })
    }

    // Workspaces rise in as they enter.
    gsap.utils.toArray<HTMLElement>(q('[data-rise]')).forEach((el) => {
      gsap.from(el, { opacity: 0, y: 32, duration: 0.8, ease: 'power3.out', scrollTrigger: { trigger: el, start: 'top 88%' } })
    })
  })
  // Layout can shift once data arrives.
  const refresh = window.setTimeout(() => ScrollTrigger.refresh(), 300)
  return () => {
    window.clearTimeout(refresh)
    mm.revert()
  }
}
