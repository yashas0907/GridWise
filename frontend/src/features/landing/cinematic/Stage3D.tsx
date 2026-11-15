/**
 * The landing's 3D stage: the real campus scene, a camera that flies along the scroll story,
 * and a sparse field of drifting energy motes. Composition is part of each camera stop: `frame`
 * shifts where the campus sits on screen (via the camera's view offset), so the type always has
 * its own clear zone instead of being laid over equipment.
 */
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { useMemo, useRef, type MutableRefObject } from 'react'
import * as THREE from 'three'
import type { TwinHour, TwinNodeId } from '../../../domain/twin'
import { CampusScene } from '../../campus3d/Campus3D'

export type StageLayout = 'wide' | 'medium' | 'narrow'

/**
 * Camera stops along the story. `frame` = [x, y] shift of the image as a share of the screen:
 * +x moves the campus right (text on the left), +y moves it down (text above).
 */
type Key = { at: number; pos: [number, number, number]; target: [number, number, number]; frame: [number, number] }

const KEYS: Key[] = [
  { at: 0.0, pos: [40, 32, 44], target: [0, 0, -1], frame: [0.2, 0.05] }, // hook: campus right
  { at: 0.075, pos: [36, 27, 42], target: [0, 0, -1], frame: [0, 0.27] }, // answer above, campus low
  { at: 0.14, pos: [31, 22, 35], target: [0, 0, -1], frame: [0.18, 0.04] },
  { at: 0.2, pos: [15, 12, 28], target: [1.4, 0.3, 10.5], frame: [0.2, 0.06] }, // solar field
  { at: 0.265, pos: [8, 13, 20], target: [-13, 4, -3.5], frame: [0.2, 0.12] }, // substation
  { at: 0.33, pos: [28, 12, 18], target: [11.5, 0.7, 0.2], frame: [0.2, 0.06] }, // battery yard
  { at: 0.4, pos: [32, 31, 36], target: [0, 0, -1], frame: [0, 0.18] }, // the plan: headline centred above
  { at: 0.46, pos: [36, 31, 38], target: [0, 0, -1], frame: [0.27, 0.02] }, // comparison on the left
  { at: 0.56, pos: [40, 27, 30], target: [0, 0, -1], frame: [0.27, 0.02] },
  { at: 0.6, pos: [22, 21, 24], target: [-6, 2, -6], frame: [0, 0.16] }, // the grid fails: headline centred above
  { at: 0.68, pos: [18, 22, 24], target: [-9, 2.5, -6], frame: [-0.27, 0.06] }, // facts on the right
  { at: 0.8, pos: [12, 19, 20], target: [-11, 3, -5], frame: [-0.27, 0.06] },
  { at: 0.86, pos: [46, 46, 50], target: [0, 0, 0], frame: [0, -0.16] }, // results below: campus high
  { at: 1.0, pos: [52, 54, 58], target: [0, 0, 0], frame: [0, -0.18] },
]

const smooth = (t: number) => t * t * (3 - 2 * t)
const tmpA = new THREE.Vector3()
const tmpB = new THREE.Vector3()

function sample(p: number, layout: StageLayout, pos: THREE.Vector3, target: THREE.Vector3, frame: THREE.Vector2) {
  let i = 0
  while (i < KEYS.length - 2 && KEYS[i + 1].at < p) i++
  const a = KEYS[i]
  const b = KEYS[i + 1]
  const t = smooth(THREE.MathUtils.clamp((p - a.at) / (b.at - a.at || 1), 0, 1))
  pos.copy(tmpA.set(...a.pos)).lerp(tmpB.set(...b.pos), t)
  target.copy(tmpA.set(...a.target)).lerp(tmpB.set(...b.target), t)
  frame.set(a.frame[0] + (b.frame[0] - a.frame[0]) * t, a.frame[1] + (b.frame[1] - a.frame[1]) * t)
  if (layout === 'narrow') {
    // Phones: text above, campus below, a little further away so it fits the tall frame.
    pos.sub(target).multiplyScalar(1.3).add(target)
    // Results keep the campus high (type below); everything else puts it low (type above).
    frame.set(0, frame.y < 0 ? frame.y - 0.08 : Math.max(0.18, frame.y + 0.12))
  } else if (layout === 'medium') {
    frame.x *= 0.65
  }
}

function ScrollCamera({ progress, layout, calm }: { progress: MutableRefObject<number>; layout: StageLayout; calm: boolean }) {
  const pos = useRef(new THREE.Vector3())
  const target = useRef(new THREE.Vector3())
  const frame = useRef(new THREE.Vector2())
  const look = useRef(new THREE.Vector3(0, 0, -1))
  const shown = useRef(new THREE.Vector2())
  const size = useThree((s) => s.size)
  useFrame(({ camera, clock }, delta) => {
    sample(progress.current, layout, pos.current, target.current, frame.current)
    if (!calm) pos.current.x += Math.sin(clock.elapsedTime * 0.22) * 0.5 // a slow breath between scroll moves
    const k = 1 - Math.exp(-delta * 4)
    camera.position.lerp(pos.current, k)
    look.current.lerp(target.current, k)
    camera.lookAt(look.current)
    shown.current.lerp(frame.current, k)
    const cam = camera as THREE.PerspectiveCamera
    cam.setViewOffset(size.width, size.height, -shown.current.x * size.width, -shown.current.y * size.height, size.width, size.height)
  })
  return null
}

/** Mote start positions, chosen once when the module loads. */
const MOTES = (() => {
  const count = 420
  const p = new Float32Array(count * 3)
  for (let i = 0; i < count; i++) {
    p[i * 3] = (Math.random() - 0.5) * 70
    p[i * 3 + 1] = Math.random() * 26
    p[i * 3 + 2] = (Math.random() - 0.5) * 70
  }
  return p
})()

/** Sparse energy motes rising slowly over the site; coral while the grid is down. */
function Motes({ outage, calm }: { outage: boolean; calm: boolean }) {
  const ref = useRef<THREE.Points>(null)
  const geometry = useMemo(() => {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(MOTES.slice(), 3))
    return g
  }, [])
  useFrame((_, delta) => {
    const pts = ref.current
    if (!pts || calm) return
    const a = pts.geometry.getAttribute('position') as THREE.BufferAttribute
    for (let i = 0; i < a.count; i++) {
      let y = a.getY(i) + delta * (0.35 + (i % 7) * 0.05)
      if (y > 26) y = 0
      a.setY(i, y)
    }
    a.needsUpdate = true
  })
  return (
    <points ref={ref} geometry={geometry}>
      <pointsMaterial size={0.09} color={outage ? '#ff5468' : '#f5ede3'} transparent opacity={0.55} depthWrite={false} blending={THREE.AdditiveBlending} sizeAttenuation />
    </points>
  )
}

export default function Stage3D({ data, maxKw, progress, highlight, layout, calm = false }: { data: TwinHour; maxKw: number; progress: MutableRefObject<number>; highlight: TwinNodeId | null; layout: StageLayout; calm?: boolean }) {
  return (
    <Canvas
      shadows={layout !== 'narrow'}
      dpr={layout === 'narrow' ? [1, 1.25] : [1, 1.5]}
      gl={{ antialias: layout !== 'narrow', alpha: true, powerPreference: 'default' }}
      camera={{ position: KEYS[0].pos, fov: layout === 'narrow' ? 44 : 34, near: 0.5, far: 300 }}
      frameloop="always"
      aria-hidden
    >
      <CampusScene data={data} maxKw={maxKw} animate={!calm} highlight={highlight} />
      <Motes outage={!data.gridAvailable} calm={calm} />
      <ScrollCamera progress={progress} layout={layout} calm={calm} />
    </Canvas>
  )
}
