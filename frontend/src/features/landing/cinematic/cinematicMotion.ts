/**
 * The cinematic landing's choreography: one timeline scrubbed by scroll, from 0 (top of the
 * story) to 1 (its end). Positions match SCENES in storyData.ts and the camera stops in Stage3D.
 * Typography is animated through Anybody's width and weight axes; the shade behind type moves
 * with the zone the type occupies. Loaded only with the cinematic landing (motion allowed).
 */
import { gsap } from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import type { StageLayout } from './Stage3D'

gsap.registerPlugin(ScrollTrigger)

/** Sky per chapter, in the dusk palette: night, the evening problem, the plan, the outage, the result. */
const SKY: Array<[number, string, string]> = [
  [0.15, '#2e1a2c', '#110d13'],
  [0.34, '#3a1f2a', '#110d13'],
  [0.4, '#2a1a3a', '#110d13'],
  [0.59, '#4a0f22', '#0b0510'],
  [0.84, '#251a2c', '#110d13'],
]

/** Which side the shade darkens: l(eft), r(ight), t(op), b(ottom). */
const SHADE: Array<[number, Partial<Record<'l' | 'r' | 't' | 'b', number>>]> = [
  [0.06, { l: 0.2, t: 1 }],
  [0.135, { l: 1, t: 0 }],
  [0.385, { l: 0, t: 1 }],
  [0.45, { l: 1, t: 0.6 }],
  [0.585, { l: 0, t: 1 }],
  [0.66, { t: 0.4, r: 1 }],
  [0.835, { r: 0, t: 0, b: 1 }],
]

export function setupCinematic(root: HTMLElement, layout: StageLayout, calm: boolean, onProgress: (p: number) => void): () => void {
  const q = gsap.utils.selector(root)
  const stage = root.querySelector<HTMLElement>('[data-stage]')
  const shade = root.querySelector<HTMLElement>('[data-shade]')
  const narrow = layout === 'narrow'
  const ctx = gsap.context(() => {
    const vw = stage?.clientWidth ?? window.innerWidth
    const vh = stage?.clientHeight ?? window.innerHeight
    const gutter = (root.querySelector<HTMLElement>('[data-s1-a]')?.offsetLeft ?? vw * 0.06) || vw * 0.06

    // Zones are centred vertically by GSAP (not CSS), so animated transforms compose cleanly.
    if (!narrow) gsap.set(q('.zone-left:not(.cine-compare), .zone-right'), { yPercent: -50 })
    // Centred by transform on wide screens; on phones it wraps within the margins instead.
    if (!narrow) gsap.set(q('[data-s4-fail]'), { xPercent: -50 })
    // "A smarter plan." arrives centred on wide screens; on phones it is wider than the screen
    // when it lands, so it starts at the left margin. It then moves by transform only.
    const planTitle = root.querySelector<HTMLElement>('[data-s3-title]')
    const planWidth = planTitle?.offsetWidth ?? 0
    if (narrow) gsap.set(planTitle, { left: gutter, xPercent: 0 })
    else gsap.set(planTitle, { xPercent: -50 })
    const planTop = planTitle?.offsetTop ?? vh * 0.16
    const planMove = narrow
      ? { x: 0, y: vh * 0.1 - planTop, scale: 0.62 }
      : { x: gutter - (vw / 2 - planWidth / 2), y: vh * 0.13 - planTop, scale: 0.5 }
    gsap.set(q('[data-s1-b], [data-s2], [data-s3-title], [data-s3-panel], [data-s3-badge], [data-s4-fail], [data-s4-hold], [data-s5]'), { autoAlpha: 0 })
    gsap.set(q('[data-curve]'), { strokeDashoffset: 1 })
    if (shade) gsap.set(shade, { '--shade-l': 1, '--shade-r': 0, '--shade-t': 0, '--shade-b': 0 })

    // Opening: the hook assembles as the page loads, word by word, narrow and heavy. Only at the
    // top of the story: after a refresh or a resize further down, the scrubbed timeline alone
    // decides what is visible, so the intro never flashes over a later scene.
    // The opening and the scroll timeline never touch the same element or property: the opening
    // animates each line (the words inherit its width and weight), the words' vertical offset and
    // the paragraph's inner span; the timeline animates the words and the paragraph themselves.
    if (!calm && window.scrollY < 8) {
      gsap.from(q('[data-s1-a] .cine-hook-title > span'), { autoAlpha: 0, fontStretch: '125%', fontWeight: 200, duration: 1.3, ease: 'expo.out', stagger: 0.18, delay: 0.1 })
      gsap.from(q('[data-s1-a] .cine-word'), { yPercent: 60, duration: 1.3, ease: 'expo.out', stagger: 0.09, delay: 0.1 })
      gsap.from(q('[data-s1-lede-in]'), { autoAlpha: 0, y: 18, duration: 1, delay: 0.8, ease: 'power3.out' })
    }

    const tl = gsap.timeline({
      defaults: { ease: 'none' },
      scrollTrigger: {
        trigger: root,
        start: 'top top',
        end: 'bottom bottom',
        scrub: 0.8,
        onUpdate: (self) => onProgress(self.progress),
      },
    })

    if (stage) SKY.forEach(([at, a, b]) => tl.to(stage, { '--sky-a': a, '--sky-b': b, duration: 0.05 }, at - 0.04))
    if (shade) SHADE.forEach(([at, v]) => tl.to(shade, { ...Object.fromEntries(Object.entries(v).map(([k, x]) => [`--shade-${k}`, x])), duration: 0.03 }, at - 0.015))

    // 1. The hook stretches wide and thin, its words drift apart, and the answer assembles.
    const hookWords = q('[data-s1-a] .cine-word')
    // Explicit resting values: the timeline never records a mid-opening state as its start.
    const rest = { immediateRender: false }
    tl.fromTo(q('[data-s1-lede]'), { autoAlpha: 1, y: 0 }, { autoAlpha: 0, y: -20, duration: 0.02, ...rest }, 0.005)
      .fromTo(hookWords, { fontStretch: '62%', fontWeight: 800, letterSpacing: '-0.012em' }, { fontStretch: '125%', fontWeight: 160, letterSpacing: '0.04em', duration: 0.035, ...rest }, 0)
      .fromTo(hookWords, { x: 0, y: 0, autoAlpha: 1 }, { x: (i: number) => (i % 2 ? 1 : -1) * vw * (0.1 + i * 0.05), y: (i: number) => (i < 2 ? -1 : 1) * vh * 0.08, autoAlpha: 0, duration: 0.03, ...rest }, 0.035)
      .set(q('[data-s1-b]'), { autoAlpha: 1 }, 0.065)
    const answerWords = q('[data-s1-b] .cine-word')
    tl.fromTo(
      answerWords,
      { x: (i: number) => (i % 2 ? 1 : -1) * vw * (0.08 + (i % 3) * 0.03), y: (i: number) => (i % 3 - 1) * vh * 0.08, autoAlpha: 0, fontStretch: '100%', fontWeight: 160 },
      { x: 0, y: 0, autoAlpha: 1, fontStretch: '62%', fontWeight: 800, stagger: 0.003, duration: 0.03, ease: 'power3.out' },
      0.068,
    ).to(q('[data-s1-b]'), { autoAlpha: 0, yPercent: -25, scale: 0.92, duration: 0.018 }, 0.125)

    // 2. One figure at a time in the left column, each swelling from wide-thin to condensed-heavy.
    const stops: Array<[string, number, number]> = [
      ['demand', 0.142, 0.188],
      ['solar', 0.19, 0.25],
      ['grid', 0.252, 0.312],
      ['battery', 0.314, 0.378],
    ]
    for (const [key, a, b] of stops) {
      tl.fromTo(q(`[data-s2="${key}"]`), { autoAlpha: 0, x: -40 }, { autoAlpha: 1, x: 0, duration: 0.014, ease: 'power2.out' }, a)
        .fromTo(q(`[data-s2="${key}"] [data-figure]`), { fontStretch: '125%', fontWeight: 120 }, { fontStretch: '62%', fontWeight: 800, duration: 0.028, ease: 'power2.out' }, a)
        .to(q(`[data-s2="${key}"]`), { autoAlpha: 0, x: 30, duration: 0.01 }, b - 0.01)
    }

    // 3. "A smarter plan." lands centred and huge, then moves to a compact top-left composition.
    tl.set(q('[data-s3-title]'), { autoAlpha: 1 }, 0.384)
      .fromTo(q('[data-s3-title] .cine-word'), { autoAlpha: 0, letterSpacing: '0.06em', fontStretch: '92%', fontWeight: 150 }, { autoAlpha: 1, letterSpacing: '-0.012em', fontStretch: '62%', fontWeight: 800, stagger: 0.006, duration: 0.035, ease: 'power3.out' }, 0.384)
      .to(q('[data-s3-title]'), { ...planMove, duration: 0.03, ease: 'power2.inOut' }, 0.428)
      .to(q('[data-s3-badge]'), { autoAlpha: 1, duration: 0.01 }, 0.462) // once the title has settled
      .to(q('[data-badge="optimized"]'), { opacity: 1, duration: 0.006 }, 0.48)
      .to(q('[data-badge="baseline"]'), { opacity: 0.35, duration: 0.006 }, 0.48)
      .fromTo(q('[data-s3-panel]'), { autoAlpha: 0, y: 40 }, { autoAlpha: 1, y: 0, duration: 0.018, ease: 'power3.out' }, 0.448)
      .to(q('[data-curve="baseline"]'), { strokeDashoffset: 0, duration: 0.03 }, 0.452)
      .to(q('[data-curve="optimized"]'), { strokeDashoffset: 0, duration: 0.03 }, 0.483)
      .from(q('[data-s3-panel] [data-result]'), { autoAlpha: 0, y: 24, stagger: 0.006, duration: 0.015, ease: 'power3.out' }, 0.51)
      .to(q('[data-s3-title], [data-s3-panel], [data-s3-badge]'), { autoAlpha: 0, duration: 0.012 }, 0.566)

    // 4. "The grid fails." slams together from wide and loose, centred; then the facts take the right.
    tl.set(q('[data-s4-fail]'), { autoAlpha: 1 }, 0.594)
      .fromTo(q('[data-s4-fail] .cine-word'), { letterSpacing: '0.1em', fontStretch: '100%', fontWeight: 140, scale: 1.04 }, { letterSpacing: '-0.012em', fontStretch: '62%', fontWeight: 800, scale: 1, duration: 0.026, ease: 'power4.in' }, 0.594)
      .to(q('[data-s4-fail]'), { autoAlpha: 0, yPercent: -30, scale: 0.85, duration: 0.014 }, 0.65)
      .fromTo(q('[data-s4-hold]'), { autoAlpha: 0, x: 50 }, { autoAlpha: 1, x: 0, duration: 0.02, ease: 'power3.out' }, 0.662)
      .fromTo(q('[data-s4-hold] .cine-hold-title .cine-word'), { fontStretch: '125%', fontWeight: 140 }, { fontStretch: '62%', fontWeight: 800, stagger: 0.004, duration: 0.03 }, 0.662)
      .to(q('[data-s4-hold]'), { autoAlpha: 0, x: 30, duration: 0.012 }, 0.806)

    // 5. The result: the band rises under the campus, figures condensing into place.
    tl.fromTo(q('[data-s5]'), { autoAlpha: 0, y: 24 }, { autoAlpha: 1, y: 0, duration: 0.035, ease: 'power3.out' }, 0.842)
      .fromTo(q('[data-s5] .cine-mid'), { fontStretch: '125%', fontWeight: 140 }, { fontStretch: '62%', fontWeight: 800, stagger: 0.008, duration: 0.05 }, 0.85)
      .set({}, {}, 1)
  }, root)

  const refresh = window.setTimeout(() => ScrollTrigger.refresh(), 200)
  return () => {
    window.clearTimeout(refresh)
    ctx.revert()
  }
}
