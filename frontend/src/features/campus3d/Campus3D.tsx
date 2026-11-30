/**
 * The campus in 3D: the same site plan, assets and hourly data as the 2D rig, rendered with
 * three.js through React Three Fiber. Every state comes from `twinHour`: cable thickness and
 * pulse speed follow power and point the way energy moves, building windows dim with unserved
 * load, the battery strip shows stored energy, panels glow with solar output (curtailed panels
 * turn amber), the EV hub has cars only while the fleet is plugged in, and the grid line turns
 * red and goes dead during an outage. Flows end at the switchyard: the optimizer does not say
 * which source feeds which building, so neither does the scene.
 *
 * Kept light for integrated graphics: low-poly geometry, instanced panels and trees, one small
 * shadow map, a capped pixel ratio, and no rendering while the view is off screen.
 */
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { VIEWPORT_COLORS } from '../../domain/energy'
import { useCampusTheme, usePaint } from '../campus/campusTheme'
import { formatPower } from '../../domain/format'
import type { Flow, FlowId, TwinHour, TwinNodeId } from '../../domain/twin'
import { cardModel, NODE_TITLES } from '../twin/cards'
import {
  assetFrame,
  BATTERY,
  cablePath,
  CRITICAL,
  FLEXIBLE,
  labelTexture,
  ROADS,
  ROUTES,
  S,
  SLAB,
  SOLAR_PANELS,
  TREES,
  w3,
  windowTexture,
  type Box5,
} from './scene'

export type CameraCommand = { kind: 'zoomIn' | 'zoomOut' | 'rotateLeft' | 'rotateRight' | 'home' | 'focus'; n: number }

export interface Campus3DProps {
  data: TwinHour
  maxKw: number
  animate: boolean
  selected: TwinNodeId
  onSelect: (id: TwinNodeId) => void
  command: CameraCommand | null
}

const HOME = { position: new THREE.Vector3(24, 22, 27), target: new THREE.Vector3(-0.6, 0, -1.2) }
const PULSE_MAX = 10

function daylightAt(hour: number) {
  return Math.max(0, Math.sin(((hour + 0.5 - 6) / 12) * Math.PI))
}

// -------------------------------------------------------------------------------------------
// Camera: orbit, zoom, focus and home, with smooth transitions (instant under reduced motion)
// -------------------------------------------------------------------------------------------

function CameraRig({ command, selected, animate }: { command: CameraCommand | null; selected: TwinNodeId; animate: boolean }) {
  const { camera, gl, invalidate } = useThree()
  const controls = useRef<OrbitControls | null>(null)
  const goal = useRef<{ position: THREE.Vector3; target: THREE.Vector3 } | null>(null)

  useEffect(() => {
    const c = new OrbitControls(camera, gl.domElement)
    c.enableDamping = animate
    c.dampingFactor = 0.08
    c.minDistance = 7
    c.maxDistance = 70
    c.maxPolarAngle = 1.38
    c.target.copy(HOME.target)
    c.zoomToCursor = true
    camera.position.copy(HOME.position)
    c.update()
    const onChange = () => invalidate()
    c.addEventListener('change', onChange)
    controls.current = c
    return () => {
      c.removeEventListener('change', onChange)
      c.dispose()
    }
  }, [camera, gl, invalidate, animate])

  useEffect(() => {
    const c = controls.current
    if (!c || !command) return
    const offset = camera.position.clone().sub(c.target)
    if (command.kind === 'home') goal.current = { position: HOME.position.clone(), target: HOME.target.clone() }
    else if (command.kind === 'focus') {
      const f = assetFrame(selected)
      const dir = offset.clone().normalize()
      const distance = Math.max(9, f.size * 2.4)
      goal.current = { target: f.center.clone(), position: f.center.clone().add(dir.multiplyScalar(distance)) }
    } else if (command.kind === 'zoomIn' || command.kind === 'zoomOut') {
      const k = command.kind === 'zoomIn' ? 0.72 : 1.38
      const len = THREE.MathUtils.clamp(offset.length() * k, c.minDistance, c.maxDistance)
      goal.current = { target: c.target.clone(), position: c.target.clone().add(offset.setLength(len)) }
    } else {
      const angle = (command.kind === 'rotateLeft' ? 1 : -1) * (Math.PI / 6)
      offset.applyAxisAngle(new THREE.Vector3(0, 1, 0), angle)
      goal.current = { target: c.target.clone(), position: c.target.clone().add(offset) }
    }
    if (!animate && goal.current) {
      camera.position.copy(goal.current.position)
      c.target.copy(goal.current.target)
      goal.current = null
      c.update()
    }
    invalidate()
    // Each command carries a counter, so repeating the same command runs it again.
  }, [command, animate, camera, selected, invalidate])

  useFrame((_, delta) => {
    const c = controls.current
    if (!c) return
    if (goal.current) {
      const k = 1 - Math.exp(-delta * 5)
      camera.position.lerp(goal.current.position, k)
      c.target.lerp(goal.current.target, k)
      if (camera.position.distanceTo(goal.current.position) < 0.02 && c.target.distanceTo(goal.current.target) < 0.02) goal.current = null
      invalidate()
    }
    c.update()
  })
  return null
}

// -------------------------------------------------------------------------------------------
// Site
// -------------------------------------------------------------------------------------------

function Ground({ daylight }: { daylight: number }) {
  const paint = usePaint()
  const w = (SLAB.x1 - SLAB.x0) * S
  const d = (SLAB.y1 - SLAB.y0) * S
  const c = w3((SLAB.x0 + SLAB.x1) / 2, (SLAB.y0 + SLAB.y1) / 2, 0)
  const ground = new THREE.Color(paint('#271927')).lerp(new THREE.Color(paint('#412e41')), useCampusTheme() === 'dark' ? daylight * 0.6 : 0)
  return (
    <group>
      <mesh position={[c.x, -0.15, c.z]} receiveShadow>
        <boxGeometry args={[w, 0.3, d]} />
        <meshStandardMaterial color={ground} roughness={0.95} />
      </mesh>
      <gridHelper args={[Math.max(w, d), 24, paint('#392639'), paint('#311f31')]} position={[c.x, 0.01, c.z]} />
      {ROADS.map(([x, y, rw, rd], i) => {
        const p = w3(x + rw / 2, y + rd / 2, 0)
        return (
          <group key={i}>
            <mesh position={[p.x, 0.02, p.z]} receiveShadow>
              <boxGeometry args={[rw * S, 0.04, rd * S]} />
              <meshStandardMaterial color={paint('#160d16')} roughness={0.9} />
            </mesh>
            {Array.from({ length: Math.floor(Math.max(rw, rd) / 40) }, (_, k) => {
              const along = -Math.max(rw, rd) / 2 + 20 + k * 40
              const pos = rw > rd ? w3(x + rw / 2 + along, y + rd / 2, 1) : w3(x + rw / 2, y + rd / 2 + along, 1)
              return (
                <mesh key={k} position={[pos.x, 0.05, pos.z]}>
                  <boxGeometry args={rw > rd ? [16 * S, 0.01, 1.2 * S] : [1.2 * S, 0.01, 16 * S]} />
                  <meshBasicMaterial color={paint('#594459')} />
                </mesh>
              )
            })}
          </group>
        )
      })}
    </group>
  )
}

function Trees() {
  const paint = usePaint()
  const trunks = useRef<THREE.InstancedMesh>(null)
  const crowns = useRef<THREE.InstancedMesh>(null)
  useEffect(() => {
    const m = new THREE.Matrix4()
    TREES.forEach(([x, y, s], i) => {
      const p = w3(x, y, 0)
      m.compose(new THREE.Vector3(p.x, 0.4 * s, p.z), new THREE.Quaternion(), new THREE.Vector3(s, s, s))
      trunks.current?.setMatrixAt(i, m)
      m.compose(new THREE.Vector3(p.x, 1.35 * s, p.z), new THREE.Quaternion(), new THREE.Vector3(s, s, s))
      crowns.current?.setMatrixAt(i, m)
    })
    if (trunks.current) trunks.current.instanceMatrix.needsUpdate = true
    if (crowns.current) crowns.current.instanceMatrix.needsUpdate = true
  }, [])
  return (
    <group>
      <instancedMesh ref={trunks} args={[undefined, undefined, TREES.length]} castShadow>
        <cylinderGeometry args={[0.08, 0.1, 0.8, 6]} />
        <meshStandardMaterial color={paint('#5a4634')} />
      </instancedMesh>
      <instancedMesh ref={crowns} args={[undefined, undefined, TREES.length]} castShadow>
        <icosahedronGeometry args={[0.62, 0]} />
        <meshStandardMaterial color={paint('#2f6b4c')} roughness={0.9} flatShading />
      </instancedMesh>
    </group>
  )
}

// -------------------------------------------------------------------------------------------
// Assets
// -------------------------------------------------------------------------------------------

type Pick = { id: TwinNodeId; onSelect: (id: TwinNodeId) => void; onHover: (id: TwinNodeId | null) => void }

function Selectable({ id, onSelect, onHover, children }: Pick & { children: React.ReactNode }) {
  return (
    <group
      onClick={(e) => {
        e.stopPropagation()
        onSelect(id)
      }}
      onPointerOver={(e) => {
        e.stopPropagation()
        onHover(id)
      }}
      onPointerOut={() => onHover(null)}
    >
      {children}
    </group>
  )
}

function Building({ box, lit, night, tone, seed }: { box: Box5; lit: number; night: number; tone: 'critical' | 'flexible'; seed: number }) {
  const paint = usePaint()
  const [x, y, w, d, h] = box
  const p = w3(x + w / 2, y + d / 2, h / 2)
  const tex = useMemo(() => {
    const t = windowTexture(Math.max(3, Math.round(w / 11)), Math.max(3, Math.round(h / 12)), seed)
    return t
  }, [w, h, seed])
  useEffect(() => () => tex.dispose(), [tex])
  const facade = tone === 'critical' ? paint('#4a354a') : paint('#3d2f3d')
  const glow = tone === 'critical' ? paint('#ffe2a8') : paint('#f2e9dc')
  const intensity = lit * (0.25 + 1.35 * night)
  return (
    <group position={[p.x, p.y, p.z]}>
      <mesh castShadow receiveShadow>
        <boxGeometry args={[w * S, h * S, d * S]} />
        {[0, 1, 2, 3, 4, 5].map((i) =>
          i === 2 || i === 3 ? (
            <meshStandardMaterial key={i} attach={`material-${i}`} color={paint('#463346')} roughness={0.8} />
          ) : (
            <meshStandardMaterial key={i} attach={`material-${i}`} color={facade} roughness={0.55} metalness={0.25} emissive={glow} emissiveMap={tex} emissiveIntensity={intensity} />
          ),
        )}
      </mesh>
      {/* Parapet and rooftop plant */}
      <mesh position={[0, (h * S) / 2 + 0.08, 0]}>
        <boxGeometry args={[w * S * 1.02, 0.16, d * S * 1.02]} />
        <meshStandardMaterial color={paint('#543e54')} roughness={0.7} />
      </mesh>
      <mesh position={[w * S * 0.18, (h * S) / 2 + 0.35, -d * S * 0.12]} castShadow>
        <boxGeometry args={[w * S * 0.28, 0.5, d * S * 0.3]} />
        <meshStandardMaterial color={paint('#6a556a')} roughness={0.6} metalness={0.4} />
      </mesh>
    </group>
  )
}

function Substation({ outage }: { outage: boolean }) {
  const paint = usePaint()
  const pad = w3(-296, -64, 0)
  const tower = w3(-286, -40, 0)
  const beacon = useRef<THREE.MeshStandardMaterial>(null)
  useFrame(({ clock }) => {
    if (beacon.current) beacon.current.emissiveIntensity = outage ? 1.2 + Math.sin(clock.elapsedTime * 6) : 0
  })
  const lattice = useMemo(() => {
    const pts: number[] = []
    const H = 7.2
    const base = 0.9
    const top = 0.25
    const corners = (yy: number) => {
      const r = base + (top - base) * (yy / H)
      return [[-r, yy, -r], [r, yy, -r], [r, yy, r], [-r, yy, r]] as const
    }
    for (let i = 0; i < 6; i++) {
      const y0 = (H * i) / 6
      const y1 = (H * (i + 1)) / 6
      const a = corners(y0)
      const b = corners(y1)
      for (let k = 0; k < 4; k++) {
        pts.push(...a[k], ...b[k])
        pts.push(...a[k], ...b[(k + 1) % 4])
        pts.push(...b[k], ...b[(k + 1) % 4])
      }
    }
    // cross-arm
    pts.push(-1.8, H * 0.85, 0, 1.8, H * 0.85, 0, -1.3, H, 0, 1.3, H, 0)
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3))
    return g
  }, [])
  const lines = useMemo(() => {
    const g = new THREE.BufferGeometry()
    const pts: number[] = []
    for (const dz of [-1.6, 0, 1.6]) {
      const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(-12, 6.2, dz - 3), new THREE.Vector3(-6, 4.6, dz - 1), new THREE.Vector3(0, 6.1, dz))
      const ps = curve.getPoints(16)
      for (let i = 1; i < ps.length; i++) pts.push(ps[i - 1].x, ps[i - 1].y, ps[i - 1].z, ps[i].x, ps[i].y, ps[i].z)
    }
    g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3))
    return g
  }, [])
  return (
    <group>
      <mesh position={[pad.x, 0.06, pad.z]} receiveShadow>
        <boxGeometry args={[92 * S, 0.12, 92 * S]} />
        <meshStandardMaterial color={paint('#2f212f')} roughness={0.9} />
      </mesh>
      {[-318, -286].map((x) => {
        const t = w3(x, -87, 11)
        return (
          <group key={x} position={[t.x, t.y, t.z]}>
            <mesh castShadow>
              <boxGeometry args={[24 * S, 22 * S, 26 * S]} />
              <meshStandardMaterial color={outage ? paint('#3a2c34') : paint('#7e677e')} metalness={0.5} roughness={0.45} />
            </mesh>
            {[-0.4, 0, 0.4].map((dx) => (
              <mesh key={dx} position={[dx, 0.75, 0]} castShadow>
                <cylinderGeometry args={[0.09, 0.09, 0.6, 8]} />
                <meshStandardMaterial color={paint('#dcd7d0')} metalness={0.3} roughness={0.3} />
              </mesh>
            ))}
          </group>
        )
      })}
      <group position={[tower.x, 0, tower.z]}>
        <lineSegments geometry={lattice}>
          <lineBasicMaterial color={outage ? paint('#a8495a') : paint('#c4a1c4')} />
        </lineSegments>
        <lineSegments geometry={lines}>
          <lineBasicMaterial color={outage ? paint('#ff5468') : paint('#cbbfae')} transparent opacity={outage ? 0.55 : 0.8} />
        </lineSegments>
        <mesh position={[0, 7.5, 0]}>
          <sphereGeometry args={[0.16, 10, 10]} />
          <meshStandardMaterial ref={beacon} color={paint('#3a1820')} emissive={paint('#ff5468')} emissiveIntensity={0} />
        </mesh>
      </group>
      {/* Perimeter fence */}
      <mesh position={[pad.x, 0.5, pad.z]}>
        <boxGeometry args={[92 * S, 1, 92 * S]} />
        <meshBasicMaterial color={paint('#af84af')} wireframe transparent opacity={0.12} />
      </mesh>
    </group>
  )
}

function SolarField({ usedShare, curtailedShare, daylight }: { usedShare: number; curtailedShare: number; daylight: number }) {
  const paint = usePaint()
  const active = useRef<THREE.InstancedMesh>(null)
  const curtailed = useRef<THREE.InstancedMesh>(null)
  const nCurtailed = Math.round(curtailedShare * SOLAR_PANELS.length)
  useEffect(() => {
    const m = new THREE.Matrix4()
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.42, 0, 0))
    let a = 0
    let c = 0
    SOLAR_PANELS.forEach((panel, i) => {
      const p = w3(panel.x + 20, panel.y + 9, 9)
      m.compose(p, q, new THREE.Vector3(1, 1, 1))
      if (i >= SOLAR_PANELS.length - nCurtailed) curtailed.current?.setMatrixAt(c++, m)
      else active.current?.setMatrixAt(a++, m)
    })
    if (active.current) {
      active.current.count = a
      active.current.instanceMatrix.needsUpdate = true
    }
    if (curtailed.current) {
      curtailed.current.count = c
      curtailed.current.instanceMatrix.needsUpdate = true
    }
  }, [nCurtailed])
  const pad = w3(28, 227, 0)
  return (
    <group>
      <mesh position={[pad.x, 0.05, pad.z]} receiveShadow>
        <boxGeometry args={[200 * S, 0.1, 140 * S]} />
        <meshStandardMaterial color={paint('#261826')} roughness={0.95} />
      </mesh>
      <instancedMesh ref={active} args={[undefined, undefined, SOLAR_PANELS.length]} castShadow>
        <boxGeometry args={[40 * S, 0.08, 20 * S]} />
        <meshStandardMaterial color={paint('#653a65')} metalness={0.5} roughness={0.3} emissive={paint('#f2b544')} emissiveIntensity={usedShare * (0.25 + daylight * 0.9)} />
      </instancedMesh>
      <instancedMesh ref={curtailed} args={[undefined, undefined, SOLAR_PANELS.length]} castShadow>
        <boxGeometry args={[40 * S, 0.08, 20 * S]} />
        <meshStandardMaterial color={paint('#5a3416')} metalness={0.4} roughness={0.4} emissive={paint('#f0814a')} emissiveIntensity={0.25 + daylight * 0.4} />
      </instancedMesh>
      {SOLAR_PANELS.map((panel, i) => {
        const p = w3(panel.x + 20, panel.y + 9, 4)
        return (
          <mesh key={i} position={[p.x, p.y, p.z]}>
            <boxGeometry args={[0.08, 9 * S, 0.08]} />
            <meshStandardMaterial color={paint('#746074')} />
          </mesh>
        )
      })}
    </group>
  )
}

function BatteryYard({ soc, mode, animate }: { soc: number | null; mode: TwinHour['battery']['mode']; animate: boolean }) {
  const paint = usePaint()
  const pulse = useRef<THREE.MeshStandardMaterial>(null)
  useFrame(({ clock }) => {
    if (pulse.current) pulse.current.emissiveIntensity = mode === 'idle' || mode === 'unavailable' ? 0.15 : animate ? 0.9 + 0.6 * Math.sin(clock.elapsedTime * 3) : 1.2
  })
  const share = soc ?? 0
  const status = mode === 'charging' ? paint('#b2d86b') : mode === 'discharging' ? paint('#a98bf2') : paint('#594559')
  return (
    <group>
      {BATTERY.map(([x, y, w, d, h], i) => {
        const p = w3(x + w / 2, y + d / 2, h / 2)
        return (
          <group key={i} position={[p.x, p.y, p.z]}>
            <mesh castShadow receiveShadow>
              <boxGeometry args={[w * S, h * S, d * S]} />
              <meshStandardMaterial color={paint('#684868')} metalness={0.35} roughness={0.5} />
            </mesh>
            {/* Ribs */}
            {Array.from({ length: 7 }, (_, k) => (
              <mesh key={k} position={[(-w / 2 + 6 + k * ((w - 12) / 6)) * S, 0, (d * S) / 2 + 0.02]}>
                <boxGeometry args={[0.06, h * S * 0.8, 0.04]} />
                <meshStandardMaterial color={paint('#644864')} />
              </mesh>
            ))}
            {/* Stored-energy strip: its lit length is the state of charge */}
            <mesh position={[(-w / 2) * S + (w * S * share) / 2 + 0.05, (h * S) / 2 + 0.06, 0]}>
              <boxGeometry args={[Math.max(0.01, w * S * share - 0.1), 0.08, d * S * 0.5]} />
              <meshStandardMaterial color={paint('#6d4bc3')} emissive={paint('#a98bf2')} emissiveIntensity={1.1} />
            </mesh>
            <mesh position={[(w * S) / 2 - 0.2, (h * S) / 2 + 0.12, (d * S) / 2 - 0.2]}>
              <sphereGeometry args={[0.12, 10, 10]} />
              <meshStandardMaterial ref={i === 0 ? pulse : undefined} color={status} emissive={status} emissiveIntensity={1} />
            </mesh>
          </group>
        )
      })}
    </group>
  )
}

function EvHub({ pluggedIn, charging }: { pluggedIn: boolean; charging: boolean }) {
  const paint = usePaint()
  const pad = w3(247, 145, 0)
  return (
    <group>
      <mesh position={[pad.x, 0.05, pad.z]} receiveShadow>
        <boxGeometry args={[114 * S, 0.1, 82 * S]} />
        <meshStandardMaterial color={paint('#251825')} roughness={0.9} />
      </mesh>
      {/* Canopy */}
      <mesh position={[pad.x, 34 * S, pad.z]} castShadow>
        <boxGeometry args={[110 * S, 0.12, 78 * S]} />
        <meshStandardMaterial color={paint('#4d334d')} metalness={0.3} roughness={0.6} transparent opacity={0.85} />
      </mesh>
      {[
        [-1, -1],
        [1, -1],
        [-1, 1],
        [1, 1],
      ].map(([sx, sz], i) => (
        <mesh key={i} position={[pad.x + sx * 52 * S, 17 * S, pad.z + sz * 36 * S]}>
          <cylinderGeometry args={[0.07, 0.07, 34 * S, 6]} />
          <meshStandardMaterial color={paint('#846884')} />
        </mesh>
      ))}
      {[0, 1, 2].map((i) => {
        const post = w3(208 + i * 36, 113, 12)
        const car = w3(211 + i * 36, 159, 5.5)
        return (
          <group key={i}>
            <mesh position={[post.x, post.y, post.z]} castShadow>
              <boxGeometry args={[8 * S, 24 * S, 7 * S]} />
              <meshStandardMaterial color={paint('#5b455b')} metalness={0.4} />
            </mesh>
            <mesh position={[post.x, post.y + 0.3, post.z + 0.19]}>
              <boxGeometry args={[0.26, 0.3, 0.02]} />
              <meshStandardMaterial color={paint('#341b33')} emissive={paint('#57bdb2')} emissiveIntensity={charging ? 1.6 : 0.2} />
            </mesh>
            {pluggedIn && (
              <group position={[car.x, car.y, car.z]}>
                <mesh castShadow>
                  <boxGeometry args={[22 * S, 9 * S, 38 * S]} />
                  <meshStandardMaterial color={[paint('#dcd7d0'), paint('#614661'), paint('#9c929c')][i]} metalness={0.6} roughness={0.35} />
                </mesh>
                <mesh position={[0, 7 * S, 1 * S]} castShadow>
                  <boxGeometry args={[18 * S, 6 * S, 18 * S]} />
                  <meshStandardMaterial color={paint('#201320')} metalness={0.8} roughness={0.15} />
                </mesh>
              </group>
            )}
          </group>
        )
      })}
    </group>
  )
}

function Switchyard({ active }: { active: boolean }) {
  const paint = usePaint()
  return (
    <group>
      <mesh position={[0, 0.08, 0]} receiveShadow>
        <boxGeometry args={[88 * S, 0.16, 88 * S]} />
        <meshStandardMaterial color={paint('#13261f')} roughness={0.8} />
      </mesh>
      {[-0.9, 0, 0.9].map((dz) => (
        <mesh key={dz} position={[0, 0.5, dz]}>
          <boxGeometry args={[3.2, 0.1, 0.1]} />
          <meshStandardMaterial color={paint('#2f8f5c')} emissive={paint('#b2d86b')} emissiveIntensity={active ? 1.2 : 0.2} />
        </mesh>
      ))}
      {active && <pointLight position={[0, 1.5, 0]} color={paint('#b2d86b')} intensity={6} distance={9} />}
    </group>
  )
}

// -------------------------------------------------------------------------------------------
// Energy flows: a cable whose thickness follows power, with pulses that travel the way energy moves
// -------------------------------------------------------------------------------------------

function Cable({ id, flow, maxKw, animate }: { id: FlowId; flow: Flow | undefined; maxKw: number; animate: boolean }) {
  const paint = usePaint()
  const path = useMemo(() => cablePath(ROUTES[id]), [id])
  const share = flow?.kw != null && maxKw > 0 ? Math.min(1, flow.kw / maxKw) : 0
  const state = flow?.state ?? 'unavailable'
  const color = state === 'disconnected' ? paint('#ff5468') : state === 'active' ? paint(VIEWPORT_COLORS[id]) : paint('#594559')
  const radius = state === 'active' ? 0.07 + 0.2 * share : 0.05
  const tube = useMemo(() => {
    const curve = new THREE.CurvePath<THREE.Vector3>()
    for (let i = 1; i < path.pts.length; i++) curve.add(new THREE.LineCurve3(path.pts[i - 1], path.pts[i]))
    return new THREE.TubeGeometry(curve, 48, radius, 8, false)
  }, [path, radius])
  useEffect(() => () => tube.dispose(), [tube])

  const pulses = useRef<THREE.InstancedMesh>(null)
  const count = state === 'active' ? Math.max(3, Math.round(3 + share * 7)) : 0
  const speed = 0.12 + 0.5 * share
  const forward = flow?.direction === 'toBus'
  const tmp = useMemo(() => new THREE.Vector3(), [])
  const m = useMemo(() => new THREE.Matrix4(), [])
  useFrame(({ clock }) => {
    const mesh = pulses.current
    if (!mesh) return
    const t0 = animate ? clock.elapsedTime * speed : 0
    for (let i = 0; i < count; i++) {
      let t = (t0 + i / count) % 1
      if (!forward) t = 1 - t
      path.at(t, tmp)
      m.makeTranslation(tmp.x, tmp.y, tmp.z)
      mesh.setMatrixAt(i, m)
    }
    mesh.count = count
    mesh.instanceMatrix.needsUpdate = true
  })

  return (
    <group>
      <mesh geometry={tube}>
        <meshStandardMaterial color={color} emissive={color} emissiveIntensity={state === 'active' ? 0.55 : state === 'disconnected' ? 0.4 : 0} transparent opacity={state === 'active' ? 0.75 : 0.5} />
      </mesh>
      <instancedMesh ref={pulses} args={[undefined, undefined, PULSE_MAX]}>
        <sphereGeometry args={[radius + 0.1, 10, 10]} />
        <meshBasicMaterial color={color} toneMapped={false} />
      </instancedMesh>
      {state === 'disconnected' && (
        <group position={path.pts[1].clone().lerp(path.pts[2], 0.25).setY(0.9).toArray()}>
          <mesh rotation={[0, Math.PI / 4, 0]}>
            <boxGeometry args={[1.1, 0.14, 0.14]} />
            <meshBasicMaterial color={paint('#ff5468')} toneMapped={false} />
          </mesh>
          <mesh rotation={[0, -Math.PI / 4, 0]}>
            <boxGeometry args={[1.1, 0.14, 0.14]} />
            <meshBasicMaterial color={paint('#ff5468')} toneMapped={false} />
          </mesh>
        </group>
      )}
    </group>
  )
}

// -------------------------------------------------------------------------------------------
// Labels and selection
// -------------------------------------------------------------------------------------------

const LABEL_AT: Record<TwinNodeId, [number, number, number]> = {
  grid: [-296, -64, 190],
  critical: [-140, -300, 150],
  flexible: [80, -300, 130],
  battery: [254, 4, 80],
  solar: [28, 227, 60],
  ev: [247, 145, 70],
  bus: [0, 0, 60],
}
const LABEL_TONE: Record<TwinNodeId, string> = { ...VIEWPORT_COLORS, bus: '#f5ede3' }

function Label({ id, data, emphasis }: { id: TwinNodeId; data: TwinHour; emphasis: boolean }) {
  const paint = usePaint()
  const card = id === 'bus' ? null : cardModel(id, data, true)
  const value = id === 'bus' ? formatPower(data.bus.supplyKw) : (card?.value ?? '')
  const badge = id === 'grid' && !data.gridAvailable ? 'Blackout' : undefined
  const theme = useCampusTheme()
  const tex = useMemo(() => labelTexture(id === 'bus' ? 'Switchyard' : NODE_TITLES[id], value, paint(LABEL_TONE[id]), badge, theme), [id, value, badge, theme, paint])
  useEffect(() => () => tex.dispose(), [tex])
  const p = useMemo(() => w3(...LABEL_AT[id]), [id])
  const sprite = useRef<THREE.Sprite>(null)
  const height = badge ? 1.8 : 1.45
  // Labels keep a steady on-screen size: shrink as the camera comes close, so they never
  // cover the equipment they describe, and grow a little from far away.
  useFrame(({ camera }) => {
    const s = sprite.current
    if (!s) return
    const k = THREE.MathUtils.clamp(camera.position.distanceTo(p) / 34, 0.35, 1.3) * (emphasis ? 1.25 : 1)
    s.scale.set(5.2 * k, height * k, 1)
  })
  return (
    <sprite ref={sprite} position={[p.x, p.y, p.z]} scale={[5.2, height, 1]} renderOrder={10}>
      {/* Labels are information, not scenery: no fog or tone mapping, so they stay crisp in both themes. */}
      <spriteMaterial map={tex} depthTest={false} transparent fog={false} toneMapped={false} />
    </sprite>
  )
}

function SelectionRing({ id, animate }: { id: TwinNodeId; animate: boolean }) {
  const paint = usePaint()
  const ref = useRef<THREE.Mesh>(null)
  const f = assetFrame(id)
  useFrame(({ clock }) => {
    if (ref.current && animate) ref.current.scale.setScalar(1 + 0.04 * Math.sin(clock.elapsedTime * 3))
  })
  return (
    <mesh ref={ref} position={[f.center.x, 0.12, f.center.z]} rotation={[-Math.PI / 2, 0, 0]}>
      <ringGeometry args={[f.radius, f.radius + 0.18, 48]} />
      <meshBasicMaterial color={paint('#f5ede3')} transparent opacity={0.85} toneMapped={false} />
    </mesh>
  )
}

// -------------------------------------------------------------------------------------------
// The scene
// -------------------------------------------------------------------------------------------

function Scene({ data, maxKw, animate, selected, onSelect, command, hovered, setHovered, cinematic = false }: Campus3DProps & { hovered: TwinNodeId | null; setHovered: (id: TwinNodeId | null) => void; cinematic?: boolean }) {
  const daylight = daylightAt(data.hour)
  const night = 1 - daylight
  const sunAngle = ((data.hour + 0.5 - 6) / 12) * Math.PI
  const sun = new THREE.Vector3(Math.cos(sunAngle) * 30, Math.max(4, Math.sin(sunAngle) * 34), 14)
  const flows = new Map(data.flows.map((f) => [f.id, f]))
  const lit = (served: number | null) => (served === null ? 0.6 : served / 100)
  // Panel glow follows solar output on the run's own power scale, as in the 2D map.
  const solarShare = maxKw > 0 ? Math.min(1, (data.solar.usedKw ?? 0) / (maxKw * 0.6)) : 0
  const curtailedShare = data.solar.availableKw && data.solar.curtailedKw ? Math.min(1, data.solar.curtailedKw / data.solar.availableKw) : 0
  const soc = data.battery.socEndKwh != null ? data.battery.socEndKwh / data.battery.capacityKwh : null
  const theme = useCampusTheme()
  const light = theme === 'light'
  const sky = light
    ? new THREE.Color('#e6ddd0').lerp(new THREE.Color('#f3eee6'), daylight)
    : new THREE.Color('#0c090e').lerp(new THREE.Color('#422942'), daylight * 0.85)
  const pick = { onSelect, onHover: setHovered }
  const { invalidate } = useThree()
  // Data changes redraw the scene even when nothing is animating.
  useEffect(() => invalidate(), [data, selected, invalidate])

  return (
    <>
      {/* The landing paints its own sky behind a transparent canvas. */}
      {!cinematic && <color attach="background" args={[sky]} />}
      {!cinematic && <fog attach="fog" args={[sky, 45, 95]} />}
      <hemisphereLight args={light ? ['#fffaf2', '#bfb2a6', 0.85 + daylight * 0.25] : ['#d8ccbb', '#2f212f', 0.95 + daylight * 0.5]} />
      <ambientLight color={light ? '#fff7ee' : '#ae8eae'} intensity={light ? 0.45 : 0.55 - daylight * 0.25} />
      <directionalLight
        position={sun}
        intensity={0.45 + daylight * 1.8}
        color={daylight > 0.2 ? '#fff3dc' : '#e0cbae'}
        castShadow
        shadow-mapSize={[1024, 1024]}
        shadow-camera-left={-22}
        shadow-camera-right={22}
        shadow-camera-top={22}
        shadow-camera-bottom={-22}
        shadow-bias={-0.0005}
      />

      <Ground daylight={daylight} />
      <Trees />

      <Selectable id="critical" {...pick}>
        {CRITICAL.map((b, i) => (
          <Building key={i} box={b} lit={lit(data.critical.servedPercent)} night={night} tone="critical" seed={i * 31 + 7} />
        ))}
      </Selectable>
      <Selectable id="flexible" {...pick}>
        {FLEXIBLE.map((b, i) => (
          <Building key={i} box={b} lit={lit(data.flexible.servedPercent)} night={night} tone="flexible" seed={i * 17 + 3} />
        ))}
      </Selectable>
      <Selectable id="grid" {...pick}>
        <Substation outage={!data.gridAvailable} />
      </Selectable>
      <Selectable id="solar" {...pick}>
        <SolarField usedShare={solarShare} curtailedShare={curtailedShare} daylight={daylight} />
      </Selectable>
      <Selectable id="battery" {...pick}>
        <BatteryYard soc={soc} mode={data.battery.mode} animate={animate} />
      </Selectable>
      <Selectable id="ev" {...pick}>
        <EvHub pluggedIn={data.ev.pluggedIn} charging={(data.ev.chargeKw ?? 0) > 0.05} />
      </Selectable>
      <Selectable id="bus" {...pick}>
        <Switchyard active={(data.bus.supplyKw ?? 0) > 0.05} />
      </Selectable>

      {(Object.keys(ROUTES) as FlowId[]).map((id) => (
        <Cable key={id} id={id} flow={flows.get(id)} maxKw={maxKw} animate={animate} />
      ))}

      {(['grid', 'critical', 'flexible', 'battery', 'solar', 'ev', 'bus'] as TwinNodeId[]).filter((id) => !cinematic || id === hovered).map((id) => (
        <Label key={id} id={id} data={data} emphasis={id === selected || id === hovered} />
      ))}
      {!cinematic && <SelectionRing id={selected} animate={animate} />}
      {!cinematic && <CameraRig command={command} selected={selected} animate={animate} />}
    </>
  )
}

/** Stops rendering while the canvas is off screen, so the rest of the page stays fast. */
function useOnScreen(ref: MutableRefObject<HTMLElement | null>) {
  const [visible, setVisible] = useState(true)
  useEffect(() => {
    const el = ref.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), { rootMargin: '120px' })
    io.observe(el)
    return () => io.disconnect()
  }, [ref])
  return visible
}

/**
 * The campus without its own camera or selection: for the landing page, which moves the camera
 * with the scroll position. The highlighted asset gets the larger label.
 */
export function CampusScene({ data, maxKw, animate, highlight = null }: { data: TwinHour; maxKw: number; animate: boolean; highlight?: TwinNodeId | null }) {
  return <Scene data={data} maxKw={maxKw} animate={animate} selected={highlight ?? 'bus'} onSelect={() => {}} command={null} hovered={highlight} setHovered={() => {}} cinematic />
}

export default function Campus3D(props: Campus3DProps) {
  const host = useRef<HTMLDivElement | null>(null)
  const visible = useOnScreen(host)
  const [hovered, setHovered] = useState<TwinNodeId | null>(null)
  useEffect(() => {
    document.body.style.cursor = hovered ? 'pointer' : ''
    return () => {
      document.body.style.cursor = ''
    }
  }, [hovered])
  return (
    <div ref={host} className="absolute inset-0">
      <Canvas
        shadows
        dpr={[1, 1.5]}
        frameloop={!visible ? 'never' : props.animate ? 'always' : 'demand'}
        camera={{ position: HOME.position.toArray(), fov: 38, near: 0.5, far: 220 }}
        gl={{ antialias: true, powerPreference: 'default' }}
        onPointerMissed={() => setHovered(null)}
      >
        <Scene {...props} hovered={hovered} setHovered={setHovered} />
      </Canvas>
    </div>
  )
}
