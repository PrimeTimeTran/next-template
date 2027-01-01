/**
 * Planes for <CursorFlock />: a small flight model, the routes they fly, and
 * their wingtip trails.
 *
 * Planes don't steer like birds. They roll first, and the bank angle is what
 * turns them, so every heading change has a visible roll-in, a sustained arc
 * and a roll-out.
 */

import {
  clamp,
  dot,
  normalize,
  offset,
  rand,
  smoothstep,
  type Vec3,
} from './cursor-flock-math'
import type { Camera } from './cursor-flock-renderer'

const PLANE_SIZE = 62 // Half the wingspan, in pixels at the cursor's depth
const MAX_BANK = 0.75 // ~43 degrees
const MAX_ROLL_RATE = 0.011 // Radians per step
const MAX_PITCH = 0.24
const TURN_GRAVITY = 0.045 // turn rate = gravity * tan(bank) / speed

const ARRIVE_DIST = 190
const LEG_TIMEOUT = 720 // Steps, in case a waypoint sits inside the turn circle

const FADE_START = 2200
const FADE_END = 4200

const TRAIL_POINTS = 45
const TRAIL_INTERVAL = 3 // Steps between trail samples

const ENTRIES = ['horizon', 'left', 'right', 'overhead'] as const
type Entry = (typeof ENTRIES)[number]

interface TrailSample {
  left: Vec3
  right: Vec3
  strength: number
}

export interface Plane {
  pos: Vec3
  vel: Vec3
  up: Vec3
  size: number
  colorIndex: number
  opacity: number
}

interface Flight extends Plane {
  heading: number // 0 faces +z, increasing toward +x
  pitch: number
  pitchRate: number
  bank: number // Positive leans, and turns, toward increasing heading
  rollRate: number
  cruiseSpeed: number
  /** Remaining waypoints, relative to the cursor; empty once departing. */
  route: Vec3[]
  exitPoint: Vec3 | null
  legSteps: number
  goneSteps: number
  age: number
  trail: TrailSample[]
}

interface Slot {
  flight: Flight | null
  nextArrival: number
  lastEntry: Entry | null
  altitude: number
}

const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))

/** Hides planes in the distance, and right in front of the camera. */
const visibility = (depth: number) =>
  (1 - smoothstep(FADE_START, FADE_END, depth)) * smoothstep(220, 600, depth)

export function createPlanes(count: number) {
  const slots: Slot[] = Array.from({ length: count }, (_, i) => ({
    flight: null,
    nextArrival: Infinity,
    lastEntry: null,
    // Separate altitudes keep simultaneous planes from flying through each other
    altitude: i % 2 === 0 ? 70 : -90,
  }))

  const entryPoint = (entry: Entry, cam: Camera): Vec3 => {
    const at = (x: number, y: number, depth: number) =>
      offset(cam.position, cam.right, x, cam.up, y, cam.forward, depth)
    const side = Math.random() < 0.5 ? -1 : 1
    if (entry === 'horizon') {
      const depth = FADE_END * 0.92
      const halfW = ((cam.width / 2) * depth) / cam.focal
      return at(rand(-0.8, 0.8) * halfW, rand(200, 900), depth)
    }
    if (entry === 'overhead') {
      // From behind the viewer, over one shoulder
      return at(side * rand(250, 600), rand(200, 380), -150)
    }
    const depth = cam.focal * rand(0.8, 2)
    const halfW = ((cam.width / 2) * depth) / cam.focal
    return at(
      (entry === 'left' ? -1 : 1) * (halfW + 250),
      rand(-150, 350),
      depth,
    )
  }

  const createFlight = (slot: Slot, cam: Camera, target: Vec3): Flight => {
    const choices = ENTRIES.filter((e) => e !== slot.lastEntry)
    const entry = choices[Math.floor(Math.random() * choices.length)]
    slot.lastEntry = entry
    const pos = entryPoint(entry, cam)

    // First past the cursor, then around to come back from other angles
    const route: Vec3[] = [
      [rand(-160, 160), slot.altitude + rand(-40, 40), rand(-250, 100)],
    ]
    let angle = rand(0, Math.PI * 2)
    const legs = Math.floor(rand(1, 4))
    for (let i = 0; i < legs; i++) {
      const radius = rand(380, 750)
      route.push([
        Math.sin(angle) * radius,
        slot.altitude + rand(-110, 110),
        Math.cos(angle) * radius - 200, // Biased away from the camera
      ])
      angle += (Math.random() < 0.5 ? -1 : 1) * rand(1.4, 2.6)
    }

    // Not quite lined up yet, so the approach includes a correcting turn
    const direct = Math.atan2(
      target[0] + route[0][0] - pos[0],
      target[2] + route[0][2] - pos[2],
    )
    return {
      pos,
      vel: [0, 0, 0],
      up: [0, 1, 0],
      size: PLANE_SIZE * rand(0.9, 1.1),
      colorIndex: Math.floor(Math.random() * 7),
      opacity: 0,
      heading: direct + rand(-0.5, 0.5),
      pitch: 0,
      pitchRate: 0,
      bank: 0,
      rollRate: 0,
      cruiseSpeed: rand(3.7, 4.6),
      route,
      exitPoint: null,
      legSteps: 0,
      goneSteps: 0,
      age: 0,
      trail: [],
    }
  }

  const depart = (f: Flight) => {
    const angle = f.heading + rand(-1.1, 1.1)
    f.route = []
    f.exitPoint = [
      f.pos[0] + Math.sin(angle) * 9000,
      f.pos[1] + rand(300, 1500),
      f.pos[2] + Math.cos(angle) * 9000,
    ]
  }

  const stepFlight = (f: Flight, target: Vec3, dismissed: boolean) => {
    f.age++
    f.legSteps++

    const goal: Vec3 = f.exitPoint ?? [
      target[0] + f.route[0][0],
      target[1] + f.route[0][1],
      target[2] + f.route[0][2],
    ]
    const dx = goal[0] - f.pos[0]
    const dy = goal[1] - f.pos[1]
    const dz = goal[2] - f.pos[2]
    const flat = Math.hypot(dx, dz)
    if (!f.exitPoint && (flat < ARRIVE_DIST || f.legSteps > LEG_TIMEOUT)) {
      f.legSteps = 0
      f.route.shift()
      if (f.route.length === 0) depart(f)
    }

    // Ailerons: ease into the roll rate, and level the wings as the nose
    // comes onto the goal
    const headingError = wrapAngle(Math.atan2(dx, dz) - f.heading)
    const wantedBank = clamp(headingError * 1.3, -MAX_BANK, MAX_BANK)
    const wantedRoll = clamp(
      (wantedBank - f.bank) * 0.035,
      -MAX_ROLL_RATE,
      MAX_ROLL_RATE,
    )
    f.rollRate += (wantedRoll - f.rollRate) * 0.06
    f.bank += f.rollRate

    // Elevator: slower than the roll, with a touch of slow air movement
    const wantedPitch =
      clamp(Math.atan2(dy, Math.max(flat, 250)), -MAX_PITCH, MAX_PITCH) +
      Math.sin(f.age * 0.013) * 0.012
    f.pitchRate += ((wantedPitch - f.pitch) * 0.02 - f.pitchRate) * 0.05
    f.pitch += f.pitchRate

    // Climbing costs speed, diving gains it
    const speed = f.cruiseSpeed * (1 - Math.sin(f.pitch) * 0.6)
    f.heading += (TURN_GRAVITY * Math.tan(f.bank)) / speed

    const [sh, ch] = [Math.sin(f.heading), Math.cos(f.heading)]
    const [sp, cp] = [Math.sin(f.pitch), Math.cos(f.pitch)]
    const [sb, cb] = [Math.sin(f.bank), Math.cos(f.bank)]
    f.vel = [sh * cp * speed, sp * speed, ch * cp * speed]
    f.pos = [f.pos[0] + f.vel[0], f.pos[1] + f.vel[1], f.pos[2] + f.vel[2]]
    f.up = [-sh * sp * cb + ch * sb, cp * cb, -ch * sp * cb - sh * sb]

    f.opacity = clamp(f.opacity + (dismissed ? -0.02 : 0.02), 0, 1)

    if (f.age % TRAIL_INTERVAL === 0) {
      const forward = normalize(f.vel)
      const right: Vec3 = [
        f.up[1] * forward[2] - f.up[2] * forward[1],
        f.up[2] * forward[0] - f.up[0] * forward[2],
        f.up[0] * forward[1] - f.up[1] * forward[0],
      ]
      const tip = (side: number) =>
        offset(
          f.pos,
          right,
          side * f.size * 0.99,
          f.up,
          f.size * 0.09,
          forward,
          -f.size * 0.36,
        )
      // Hard turns leave stronger vortices
      const strength = 0.14 + 0.5 * Math.abs(f.bank)
      f.trail.unshift({ left: tip(-1), right: tip(1), strength })
      if (f.trail.length > TRAIL_POINTS) f.trail.pop()
    }
  }

  const isOutOfView = (f: Flight, cam: Camera) => {
    const rel: Vec3 = [
      f.pos[0] - cam.position[0],
      f.pos[1] - cam.position[1],
      f.pos[2] - cam.position[2],
    ]
    const depth = dot(rel, cam.forward)
    if (depth < 200 || depth > FADE_END) return true
    const scale = cam.focal / depth
    return (
      (Math.abs(dot(rel, cam.right)) - f.size) * scale > cam.width / 2 ||
      (Math.abs(dot(rel, cam.up)) - f.size) * scale > cam.height / 2
    )
  }

  return {
    /** Planes currently in the air. */
    get active(): Plane[] {
      return slots.flatMap((s) => (s.flight ? [s.flight] : []))
    },

    /** Schedules arrivals: the first plane soon, the others staggered. */
    start(now: number) {
      slots.forEach((slot, i) => {
        slot.flight = null
        slot.nextArrival = now + 800 + i * rand(4000, 7000)
      })
    },

    step(now: number, cam: Camera, target: Vec3, dismissed: boolean) {
      for (const slot of slots) {
        if (!slot.flight) {
          if (dismissed || now < slot.nextArrival) continue
          slot.flight = createFlight(slot, cam, target)
        }
        const f = slot.flight
        stepFlight(f, target, dismissed)
        // Once it has left, wait for its trail to dissolve as well
        if (f.exitPoint && isOutOfView(f, cam)) f.goneSteps++
        if (
          f.goneSteps > TRAIL_POINTS * TRAIL_INTERVAL ||
          (dismissed && f.opacity === 0)
        ) {
          slot.flight = null
          slot.nextArrival = now + rand(1500, 6000)
        }
      }
    },

    /** Appends this frame's planes and trails to the renderer's buffers. */
    draw(
      cam: Camera,
      colors: Vec3[],
      behind: number,
      planeData: number[],
      lineData: number[],
    ) {
      const depthOf = (p: Vec3) =>
        dot(p, cam.forward) - dot(cam.position, cam.forward)
      const flights = slots
        .flatMap((s) => (s.flight ? [s.flight] : []))
        .sort((a, b) => depthOf(b.pos) - depthOf(a.pos))

      for (const f of flights) {
        const color = colors[f.colorIndex % colors.length]
        const pos: Vec3 = [
          f.pos[0] - f.vel[0] * behind,
          f.pos[1] - f.vel[1] * behind,
          f.pos[2] - f.vel[2] * behind,
        ]
        const alpha = f.opacity * visibility(depthOf(pos))
        if (alpha > 0.01) {
          planeData.push(...pos, f.size, ...f.vel, alpha)
          planeData.push(...f.up, ...color, 0, 0)
        }

        const vertex = (p: Vec3, sample: TrailSample, i: number) => {
          const age = i / TRAIL_POINTS
          const a =
            f.opacity * sample.strength * (1 - age) * visibility(depthOf(p))
          lineData.push(...p, ...color, a)
        }
        for (let i = 1; i < f.trail.length; i++) {
          const [newer, older] = [f.trail[i - 1], f.trail[i]]
          vertex(newer.left, newer, i - 1)
          vertex(older.left, older, i)
          vertex(newer.right, newer, i - 1)
          vertex(older.right, older, i)
        }
      }
    },
  }
}
