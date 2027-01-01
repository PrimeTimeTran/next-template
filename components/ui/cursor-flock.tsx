'use client'

import { useEffect, useRef } from 'react'
import { useTheme } from 'next-themes'

import {
  clamp,
  dot,
  normalize,
  offset,
  rand,
  smoothstep,
  type Vec3,
} from './cursor-flock-math'
import { createPlanes } from './cursor-flock-planes'
import { createFlockRenderer, type Camera } from './cursor-flock-renderer'

// World space is y-up and measured in CSS pixels: at the depth of the cursor,
// one unit is one pixel. Birds nearer than that look bigger, farther ones smaller.

const INITIAL_BIRDS = 21
const MAX_BIRDS = 66
const MIN_BIRDS = 5 // Boredom never shrinks the active flock below this

const STEP_MS = 1000 / 60
const FOV = (50 * Math.PI) / 180
const CAMERA_PITCH = 0.32 // Looking slightly down on the flock
const CAMERA_SWAY = { yaw: 0.3, pitch: 0.14 } // How far the cursor swings it

const SEPARATION_DIST = 48
const ALIGN_DIST = 100
const LINK_DIST = 75
const FADE_START = 1500 // View depth at which birds begin dissolving into haze
const FADE_END = 3200

interface Bird {
  pos: Vec3
  vel: Vec3
  /** Smoothed "up"; leans into turns so birds bank. */
  up: Vec3
  state: 'active' | 'leaving' | 'meandering'
  size: number
  colorIndex: number
  opacity: number
  fadeSpeed: number
  speedFactor: number
  orbitRadius: number
  orbitHeight: number
  /** Personal direction used to scatter, meander or leave. */
  heading: Vec3
  fleeTimer: number
  isFlapping: boolean
  nextFlapToggleTime: number
  flapPhase: number
  flapAmount: number
}

const randomDirection = (): Vec3 =>
  normalize([rand(-1, 1), rand(-0.4, 0.4), rand(-1, 1)])

const THEME_COLOR_VARS = [
  '--primary',
  '--secondary',
  '--tertiary',
  '--error',
  '--success',
  '--warning',
  '--info',
]

function readThemeColors(isDark: boolean): Vec3[] {
  const style = getComputedStyle(document.documentElement)
  const colors = THEME_COLOR_VARS.flatMap((name): Vec3[] => {
    const match = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(
      style.getPropertyValue(name).trim(),
    )
    if (!match) return []
    return [
      [
        parseInt(match[1], 16) / 255,
        parseInt(match[2], 16) / 255,
        parseInt(match[3], 16) / 255,
      ],
    ]
  })
  return colors.length ? colors : [isDark ? [1, 1, 1] : [0, 0, 0]]
}

/** Camera orbiting the world origin; yaw/pitch of 0 looks straight down -z. */
function createCamera(
  yaw: number,
  pitch: number,
  width: number,
  height: number,
): Camera {
  const focal = height / 2 / Math.tan(FOV / 2)
  const [sy, cy, sp, cp] = [
    Math.sin(yaw),
    Math.cos(yaw),
    Math.sin(pitch),
    Math.cos(pitch),
  ]
  const forward: Vec3 = [-sy * cp, -sp, -cy * cp]
  return {
    position: [-forward[0] * focal, -forward[1] * focal, -forward[2] * focal],
    right: [cy, 0, -sy],
    up: [-sy * sp, cp, -cy * sp],
    forward,
    focal,
    width,
    height,
  }
}

interface CursorFlockProps {
  seed?: string | null
  /** Whether birds fly; planes are controlled separately. */
  birds?: boolean
  /** How many planes may share the sky; 0 for none. */
  planes?: number
}

export function CursorFlock({
  seed,
  birds: birdsEnabled = true,
  planes = 2,
}: CursorFlockProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const labelRef = useRef<HTMLDivElement>(null)
  const themeColors = useRef<Vec3[]>([[0.5, 0.5, 0.5]])
  const { resolvedTheme } = useTheme()

  // Recolor in place. Waits a frame because the theme variables are written by
  // parent effects, which run after this one.
  useEffect(() => {
    const id = requestAnimationFrame(() => {
      themeColors.current = readThemeColors(resolvedTheme === 'dark')
    })
    return () => cancelAnimationFrame(id)
  }, [resolvedTheme, seed])

  useEffect(() => {
    const canvas = canvasRef.current
    const gl = canvas?.getContext('webgl2', { alpha: true, antialias: true })
    if (!canvas || !gl) return

    let renderer: ReturnType<typeof createFlockRenderer> | null =
      createFlockRenderer(gl)
    let birds: Bird[] = []
    const airTraffic = createPlanes(planes)
    let frameId = 0
    let lastFrame = performance.now()
    let accumulator = 0

    let isVisible = true
    let lastMouseTime = 0 // 0 until the cursor moves for the first time
    const mouse = { x: 0, y: 0 }
    const mouseVelocity = { x: 0, y: 0 } // px per ms

    const spawning = { active: false, nextToggleTime: 0 }
    const departing = { active: false, nextToggleTime: 0 }

    let yaw = 0
    let pitch = CAMERA_PITCH
    let cam = createCamera(yaw, pitch, window.innerWidth, window.innerHeight)
    let target: Vec3 = [0, 0, 0] // The cursor's position in the world

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      canvas.width = Math.round(window.innerWidth * dpr)
      canvas.height = Math.round(window.innerHeight * dpr)
    }

    const viewDepth = (p: Vec3) =>
      dot(p, cam.forward) - dot(cam.position, cam.forward)

    // --- Spawning ---

    /** A point just outside the view, or far off in the haze. */
    const entryPoint = (): Vec3 => {
      const fromHaze = Math.random() < 0.35
      const depth = fromHaze
        ? rand(FADE_END * 0.8, FADE_END)
        : cam.focal * rand(0.6, 1.8)
      const halfW = ((cam.width / 2) * depth) / cam.focal
      const halfH = ((cam.height / 2) * depth) / cam.focal
      let x = rand(-halfW, halfW)
      let y = rand(-halfH, halfH)
      if (!fromHaze) {
        const side = Math.random() < 0.5 ? -1 : 1
        if (Math.random() < 0.7) x = side * (halfW + 40)
        else y = side * (halfH + 40)
      }
      return offset(cam.position, cam.right, x, cam.up, y, cam.forward, depth)
    }

    const createBird = (
      state: Bird['state'],
      pos: Vec3 = entryPoint(),
      heading?: Vec3,
    ): Bird => {
      // Cross the scene through a random point around its center
      const dir =
        heading ??
        normalize([
          rand(-300, 300) - pos[0],
          (rand(-150, 150) - pos[1]) * 0.6,
          rand(-400, 200) - pos[2],
        ])
      return {
        pos,
        vel: [dir[0] * 3, dir[1] * 3, dir[2] * 3],
        up: [0, 1, 0],
        state,
        size: rand(13, 21),
        colorIndex: Math.floor(Math.random() * THEME_COLOR_VARS.length),
        opacity: 0,
        fadeSpeed: rand(0.02, 0.03),
        speedFactor: rand(0.8, 1.25),
        orbitRadius: rand(60, 230),
        orbitHeight: rand(-80, 80),
        heading: dir,
        fleeTimer: 0,
        isFlapping: Math.random() < 0.5,
        nextFlapToggleTime: 0,
        flapPhase: rand(0, Math.PI * 2),
        flapAmount: 0,
      }
    }

    const startFlock = () => {
      birds = birdsEnabled
        ? Array.from({ length: INITIAL_BIRDS }, () => createBird('active'))
        : []
      airTraffic.start(performance.now())
    }

    const spawnBirds = () => {
      if (birds.length >= MAX_BIRDS || Math.random() > 0.04) return
      if (Math.random() > 0.3) {
        birds.push(createBird('active'))
        return
      }
      // Passers-by that ignore the cursor, usually as a small group
      const leader = createBird('meandering')
      birds.push(leader)
      const followers = Math.random() < 0.8 ? Math.floor(rand(1, 5)) : 0
      for (let i = 0; i < followers; i++) {
        const pos: Vec3 = [
          leader.pos[0] + rand(-60, 60),
          leader.pos[1] + rand(-25, 25),
          leader.pos[2] + rand(-60, 60),
        ]
        birds.push(createBird('meandering', pos, leader.heading))
      }
    }

    // --- Simulation (fixed 60 Hz steps) ---

    const stepBird = (b: Bird, now: number) => {
      const toTarget: Vec3 = [
        target[0] - b.pos[0],
        target[1] - b.pos[1],
        target[2] - b.pos[2],
      ]
      const distance = Math.hypot(...toTarget) || 1

      let desired: Vec3
      let speed: number
      let agility: number // Max steering force

      if (!isVisible) {
        // Dismissed: burst away from the cursor in every direction
        desired = normalize([
          b.heading[0] - toTarget[0] / distance,
          b.heading[1] - toTarget[1] / distance,
          b.heading[2] - toTarget[2] / distance,
        ])
        speed = 8
        agility = 0.5
      } else if (b.state === 'active') {
        // A fast cursor heading for the bird scares it
        const mouseSpeed = Math.hypot(mouseVelocity.x, mouseVelocity.y)
        const approach =
          -mouseVelocity.x * dot(toTarget, cam.right) +
          mouseVelocity.y * dot(toTarget, cam.up)
        if (mouseSpeed > 0.8 && approach > 0 && distance < 280) {
          if (b.fleeTimer <= 0) b.heading = randomDirection()
          // Random, so birds rejoin the flock at staggered times
          b.fleeTimer = rand(30, 90)
        }

        // So does a plane coming through
        for (const plane of airTraffic.active) {
          const away: Vec3 = [
            b.pos[0] - plane.pos[0],
            b.pos[1] - plane.pos[1],
            b.pos[2] - plane.pos[2],
          ]
          if (Math.hypot(...away) > plane.size * 2.5) continue
          b.heading = normalize(away)
          b.fleeTimer = rand(20, 50)
        }

        if (b.fleeTimer > 0) {
          b.fleeTimer--
          desired = normalize([
            b.heading[0] * 0.9 - toTarget[0] / distance,
            b.heading[1] * 0.9 - toTarget[1] / distance,
            b.heading[2] * 0.9 - toTarget[2] / distance,
          ])
          speed = 5.5
          agility = 0.35
        } else {
          // Circle the cursor in the horizontal plane, passing in front of it
          // and behind it. `pull` > 0 means too far out, < 0 too close.
          const flat = Math.hypot(toTarget[0], toTarget[2]) || 1
          const pull = clamp((flat - b.orbitRadius) / b.orbitRadius, -1, 1)
          const inX = toTarget[0] / flat
          const inZ = toTarget[2] / flat
          const along = 1 - Math.abs(pull) * 0.85
          const bob = Math.sin(now * 0.0006 + b.orbitRadius) * 40
          desired = normalize([
            inX * pull - inZ * along,
            clamp((toTarget[1] + b.orbitHeight + bob) / 200, -0.7, 0.7),
            inZ * pull + inX * along,
          ])
          const hurry = smoothstep(350, 1200, distance)
          speed = (3 + hurry * 7) * b.speedFactor
          agility = 0.17 + hurry * 0.25
        }
      } else if (b.state === 'meandering') {
        if (distance < 160) b.state = 'active'
        desired = b.heading
        speed = 3.2 * b.speedFactor
        agility = 0.05
      } else {
        desired = b.heading
        speed = 5 * b.speedFactor
        agility = 0.08
      }

      // Steer toward the desired velocity
      const steer: Vec3 = [
        desired[0] * speed - b.vel[0],
        desired[1] * speed - b.vel[1],
        desired[2] * speed - b.vel[2],
      ]
      const steerLen = Math.hypot(...steer)
      const limit = steerLen > agility ? agility / steerLen : 1
      const accel: Vec3 = [
        steer[0] * limit + rand(-0.03, 0.03),
        steer[1] * limit + rand(-0.03, 0.03),
        steer[2] * limit + rand(-0.03, 0.03),
      ]

      // Neighbours: keep apart, and match their direction
      const heading: Vec3 = [0, 0, 0]
      let neighbours = 0
      for (const other of birds) {
        if (other === b) continue
        const dx = b.pos[0] - other.pos[0]
        const dy = b.pos[1] - other.pos[1]
        const dz = b.pos[2] - other.pos[2]
        const d = Math.hypot(dx, dy, dz)
        if (d >= ALIGN_DIST || d === 0) continue
        heading[0] += other.vel[0]
        heading[1] += other.vel[1]
        heading[2] += other.vel[2]
        neighbours++
        if (d < SEPARATION_DIST) {
          const push = ((1 - d / SEPARATION_DIST) * 0.22) / d
          accel[0] += dx * push
          accel[1] += dy * push
          accel[2] += dz * push
        }
      }
      if (neighbours > 0 && b.state === 'active' && b.fleeTimer <= 0) {
        for (let i = 0; i < 3; i++) {
          accel[i] += (heading[i] / neighbours - b.vel[i]) * 0.02
        }
      }

      for (let i = 0; i < 3; i++) b.vel[i] += accel[i]
      // Birds climb and dive, but never point straight up or down
      const maxClimb = Math.hypot(b.vel[0], b.vel[2]) * 0.9 + 0.1
      b.vel[1] = clamp(b.vel[1], -maxClimb, maxClimb)
      for (let i = 0; i < 3; i++) b.pos[i] += b.vel[i]

      // Bank: lift points along gravity's opposite plus the turning force
      const lift = normalize([accel[0] * 7, 1, accel[2] * 7])
      for (let i = 0; i < 3; i++) b.up[i] += (lift[i] - b.up[i]) * 0.07

      // Alternate flapping and gliding; always flap when fleeing or climbing
      if (now > b.nextFlapToggleTime) {
        b.isFlapping = !b.isFlapping
        b.nextFlapToggleTime = now + rand(500, 1500)
      }
      const mustFlap = b.fleeTimer > 0 || !isVisible || b.vel[1] > 1.2
      const flapping = b.isFlapping || mustFlap
      b.flapAmount += ((flapping ? 1 : 0) - b.flapAmount) * 0.08
      b.flapPhase += (mustFlap ? 0.42 : 0.28) * (17 / b.size) ** 0.5

      b.opacity = isVisible
        ? Math.min(0.95, b.opacity + 0.02)
        : b.opacity - b.fadeSpeed
    }

    const isGone = (b: Bird) => {
      if (!isVisible) return b.opacity <= 0
      if (b.state === 'active') return false // Will steer back to the cursor
      const depth = viewDepth(b.pos)
      if (depth < 40) return true
      const receding = dot(b.vel, cam.forward) > 0
      if (depth > FADE_END) return receding
      const x = dot(b.pos, cam.right) - dot(cam.position, cam.right)
      const y = dot(b.pos, cam.up) - dot(cam.position, cam.up)
      const scale = cam.focal / depth
      return (
        Math.abs(x) * scale > cam.width / 2 + 150 ||
        Math.abs(y) * scale > cam.height / 2 + 150
      )
    }

    const step = (now: number) => {
      const sinceMove = now - lastMouseTime
      if (sinceMove > 50) {
        mouseVelocity.x *= 0.9
        mouseVelocity.y *= 0.9
      }

      // Swing the camera gently with the cursor, for parallax
      const nx = (mouse.x / window.innerWidth) * 2 - 1
      const ny = (mouse.y / window.innerHeight) * 2 - 1
      yaw += (nx * CAMERA_SWAY.yaw - yaw) * 0.03
      pitch += (CAMERA_PITCH - ny * CAMERA_SWAY.pitch - pitch) * 0.03
      cam = createCamera(yaw, pitch, window.innerWidth, window.innerHeight)
      target = offset(
        [0, 0, 0],
        cam.right,
        mouse.x - cam.width / 2,
        cam.up,
        cam.height / 2 - mouse.y,
        cam.forward,
        0,
      )

      if (isVisible) {
        // Arrivals and departures both come in waves with pauses between
        if (now > spawning.nextToggleTime) {
          spawning.active = !spawning.active
          spawning.nextToggleTime =
            now + (spawning.active ? rand(2000, 4000) : rand(2000, 6000))
        }
        if (now > departing.nextToggleTime) {
          departing.active = !departing.active
          departing.nextToggleTime =
            now + (departing.active ? rand(1000, 3000) : rand(0, 7000))
        }
        if (birdsEnabled && spawning.active) spawnBirds()
        let activeCount = birds.filter((b) => b.state === 'active').length
        if (departing.active) {
          // A moving cursor holds the flock together; a still one bores it
          const chance =
            sinceMove < 1000 ? 0.0003 : sinceMove > 2000 ? 0.003 : 0.001
          for (const b of birds) {
            if (activeCount <= MIN_BIRDS) break
            if (b.state !== 'active' || Math.random() >= chance) continue
            b.state = 'leaving'
            activeCount--
            // Mostly off into the distance
            const away = randomDirection()
            b.heading = normalize([
              away[0] + cam.forward[0],
              away[1] * 0.5 + 0.15,
              away[2] + cam.forward[2],
            ])
          }
        }
      }

      // Nothing flies until the cursor first moves (see startFlock)
      airTraffic.step(now, cam, target, !isVisible)
      for (const b of birds) stepBird(b, now)
      birds = birds.filter((b) => !isGone(b))
    }

    // --- Drawing ---

    const draw = (behind: number) => {
      if (!renderer) return
      const colors = themeColors.current
      const visible = birds
        .map((bird) => {
          // Step back from the latest state to match this frame's exact time
          const pos: Vec3 = [
            bird.pos[0] - bird.vel[0] * behind,
            bird.pos[1] - bird.vel[1] * behind,
            bird.pos[2] - bird.vel[2] * behind,
          ]
          const depth = viewDepth(pos)
          const alpha =
            Math.max(bird.opacity, 0) *
            (1 - smoothstep(FADE_START, FADE_END, depth)) *
            smoothstep(80, 300, depth) // Don't fill the screen up close
          const color = colors[bird.colorIndex % colors.length]
          return { bird, pos, depth, alpha, color }
        })
        .filter((v) => v.alpha > 0.01)
        .sort((a, b) => b.depth - a.depth)

      const birdData: number[] = []
      const planeData: number[] = []
      const lineData: number[] = []
      airTraffic.draw(cam, colors, behind, planeData, lineData)
      visible.forEach(({ bird, pos, alpha, color }, i) => {
        const inner = 0.14 + Math.sin(bird.flapPhase) * 0.75 * bird.flapAmount
        // The wingtip trails behind the shoulder
        const outer =
          0.02 + Math.sin(bird.flapPhase - 0.9) * 0.95 * bird.flapAmount
        birdData.push(...pos, bird.size, ...bird.vel, alpha)
        birdData.push(...bird.up, ...color, inner, outer)

        if (!isVisible || bird.state !== 'active') return
        for (let j = i + 1; j < visible.length; j++) {
          const other = visible[j]
          if (other.bird.state !== 'active') continue
          const d = Math.hypot(
            pos[0] - other.pos[0],
            pos[1] - other.pos[1],
            pos[2] - other.pos[2],
          )
          if (d >= LINK_DIST) continue
          const strength = 0.5 * (1 - d / LINK_DIST)
          lineData.push(...pos, ...color, alpha * strength)
          lineData.push(...other.pos, ...other.color, other.alpha * strength)
        }
      })
      renderer.render(cam, birdData, planeData, lineData)

      if (labelRef.current) {
        const count = birds.filter((b) => b.state === 'active').length
        const text = isVisible && count > 0 ? `Flock of ${count} birds` : ''
        if (labelRef.current.textContent !== text) {
          labelRef.current.textContent = text
        }
      }
    }

    const animate = (time: number) => {
      // Cap the catch-up after the tab was in the background
      accumulator += clamp(time - lastFrame, 0, 100)
      lastFrame = time
      while (accumulator >= STEP_MS) {
        accumulator -= STEP_MS
        step(performance.now())
      }
      draw(1 - accumulator / STEP_MS)
      frameId = requestAnimationFrame(animate)
    }

    // --- Events ---

    const handleMouseMove = (e: MouseEvent) => {
      const now = performance.now()
      const dt = now - lastMouseTime
      if (lastMouseTime === 0) {
        // First sign of the cursor: the flock appears
        if (isVisible) startFlock()
      } else if (dt > 0) {
        mouseVelocity.x = (e.clientX - mouse.x) / dt
        mouseVelocity.y = (e.clientY - mouse.y) / dt
      }
      mouse.x = e.clientX
      mouse.y = e.clientY
      lastMouseTime = now
    }

    const handleClick = (e: MouseEvent) => {
      // Taps arrive without any preceding movement
      mouse.x = e.clientX
      mouse.y = e.clientY
      isVisible = !isVisible
      if (isVisible) startFlock()
      else for (const b of birds) b.heading = randomDirection()
    }

    const handleContextLost = (e: Event) => {
      e.preventDefault() // Allows the browser to restore it
      renderer = null
    }
    const handleContextRestored = () => {
      renderer = createFlockRenderer(gl)
    }

    window.addEventListener('resize', resize)
    window.addEventListener('mousemove', handleMouseMove)
    window.addEventListener('mousedown', handleClick)
    canvas.addEventListener('webglcontextlost', handleContextLost)
    canvas.addEventListener('webglcontextrestored', handleContextRestored)

    resize()
    frameId = requestAnimationFrame(animate)

    return () => {
      cancelAnimationFrame(frameId)
      window.removeEventListener('resize', resize)
      window.removeEventListener('mousemove', handleMouseMove)
      window.removeEventListener('mousedown', handleClick)
      canvas.removeEventListener('webglcontextlost', handleContextLost)
      canvas.removeEventListener('webglcontextrestored', handleContextRestored)
      renderer?.dispose()
    }
  }, [birdsEnabled, planes])

  return (
    <div aria-hidden className='fixed inset-0 pointer-events-none z-50'>
      <canvas ref={canvasRef} className='h-full w-full' />
      <div
        ref={labelRef}
        className='absolute bottom-6 right-6 text-xs text-foreground opacity-40'
      />
    </div>
  )
}
