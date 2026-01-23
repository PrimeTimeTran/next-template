'use client'

import { useEffect, useRef } from 'react'
import { useTheme } from 'next-themes'

interface Particle {
  x: number
  y: number
  vx: number
  vy: number
  size: number
  baseColor: string
  opacity: number
  fadeSpeed: number
  state: 'active' | 'leaving' | 'meandering'
  speedFactor: number
  flapOffset: number
}

export function CursorFlock({ seed }: { seed?: string | null }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const { resolvedTheme } = useTheme()
  const mouse = useRef({ x: -1000, y: -1000 })
  const lastMouseTime = useRef(0)
  const particles = useRef<Particle[]>([])
  const isVisible = useRef(true)

  const spawnState = useRef({ active: false, nextToggleTime: 0 })
  const leaveState = useRef({ active: false, nextToggleTime: 0 })

  // Helper to convert hex to rgb string "r, g, b"
  const hexToRgb = (hex: string) => {
    const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex.trim())
    return result
      ? `${parseInt(result[1], 16)}, ${parseInt(result[2], 16)}, ${parseInt(result[3], 16)}`
      : '128, 128, 128' // Fallback
  }

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return

    const ctx = canvas.getContext('2d')
    if (!ctx) return

    let animationFrameId: number
    let themeColors: string[] = []

    const updateThemeColors = () => {
      const style = getComputedStyle(document.documentElement)
      const colors = [
        style.getPropertyValue('--primary'),
        style.getPropertyValue('--secondary'),
        style.getPropertyValue('--tertiary'),
        style.getPropertyValue('--error'),
        style.getPropertyValue('--success'),
        style.getPropertyValue('--warning'),
        style.getPropertyValue('--info'),
      ].filter(Boolean)

      if (colors.length === 0) {
        const isDark = resolvedTheme === 'dark'
        colors.push(isDark ? '#ffffff' : '#000000')
      }
      themeColors = colors
    }

    const resize = () => {
      canvas.width = window.innerWidth
      canvas.height = window.innerHeight
    }

    const handleMouseMove = (e: MouseEvent) => {
      mouse.current = { x: e.clientX, y: e.clientY }
      // Trigger initial appearance if we haven't yet
      if (lastMouseTime.current === 0) {
        lastMouseTime.current = Date.now()
        // Only start showing if not explicitly hidden by click
        if (isVisible.current) {
          // Reset opacities to ensure they can fade in
          particles.current.forEach((p) => {
            if (p.opacity <= 0) p.opacity = 0.01
          })
        }
      } else {
        lastMouseTime.current = Date.now()
      }
    }

    const createParticle = (
      startAtEdge = true,
      overrideState?: Particle['state'],
    ): Particle => {
      const randomColorHex =
        themeColors[Math.floor(Math.random() * themeColors.length)] || '#888888'
      const baseColor = hexToRgb(randomColorHex)

      let startX = 0,
        startY = 0
      let vx = (Math.random() - 0.5) * 2
      let vy = (Math.random() - 0.5) * 2

      if (startAtEdge) {
        const edge = Math.floor(Math.random() * 4)
        switch (edge) {
          case 0:
            startX = Math.random() * canvas.width
            startY = -10
            vy = Math.random() * 2 + 3 // Move down, faster (3-5)
            vx = (Math.random() - 0.5) * 2
            break
          case 1:
            startX = canvas.width + 10
            startY = Math.random() * canvas.height
            vx = -(Math.random() * 2 + 3) // Move left, faster (3-5)
            vy = (Math.random() - 0.5) * 2
            break
          case 2:
            startX = Math.random() * canvas.width
            startY = canvas.height + 10
            vy = -(Math.random() * 2 + 3) // Move up, faster (3-5)
            vx = (Math.random() - 0.5) * 2
            break
          case 3:
            startX = -10
            startY = Math.random() * canvas.height
            vx = Math.random() * 2 + 3 // Move right, faster (3-5)
            vy = (Math.random() - 0.5) * 2
            break
        }
      } else {
        startX = Math.random() * canvas.width
        startY = Math.random() * canvas.height
      }

      // For standard 'active' particles, we want random initial velocity,
      // but for 'meandering', we want them to keep the directional velocity set above.
      if (!overrideState || overrideState === 'active') {
        // Reset to random for normal flocking behavior so they don't just fly straight
        vx = (Math.random() - 0.5) * 2
        vy = (Math.random() - 0.5) * 2
      }

      return {
        x: startX,
        y: startY,
        vx: vx,
        vy: vy,
        size: Math.random() * 3 + 2, // Increased size (was 1-3, now 3-6)
        baseColor: baseColor,
        opacity: 0,
        fadeSpeed: Math.random() * 0.01 + 0.02,
        state: overrideState || 'active',
        speedFactor: Math.random() * 0.6 + 0.7, // Random speed multiplier between 0.7 and 1.3
        flapOffset: Math.random() * Math.PI * 2,
      }
    }

    const resetParticlesToEdges = () => {
      // Clear existing and respawn a fresh batch
      const newParticles: Particle[] = []
      const count = 40
      for (let i = 0; i < count; i++) {
        newParticles.push(createParticle(true))
      }
      particles.current = newParticles
    }

    const handleClick = () => {
      if (isVisible.current) {
        // currently visible, start hiding
        isVisible.current = false
      } else {
        // currently hidden, start over
        isVisible.current = true
        resetParticlesToEdges()
      }
    }

    const initParticles = () => {
      updateThemeColors()
      resetParticlesToEdges()
    }

    const animate = () => {
      if (!ctx || !canvas) return

      ctx.clearRect(0, 0, canvas.width, canvas.height)

      // Only consider idle if mouse hasn't moved yet (initial state)
      const isIdle = lastMouseTime.current === 0

      // Boids Parameters
      const separationDist = 25
      const mouseAttractionForce = 0.015 // Reduced from 0.03
      const now = Date.now()

      // --- Spawning Logic ---
      if (now > spawnState.current.nextToggleTime) {
        spawnState.current.active = !spawnState.current.active
        // If becoming active, stay active for 2-4s. If inactive, stay inactive for 4-8s (pauses)
        const duration = spawnState.current.active
          ? Math.random() * 2000 + 2000
          : Math.random() * 4000 + 4000
        spawnState.current.nextToggleTime = now + duration
      }

      // Dynamic Spawning
      if (isVisible.current && !isIdle && particles.current.length < 80) {
        if (spawnState.current.active) {
          // If active, moderate chance to spawn
          if (Math.random() < 0.04) {
            // 10% chance to be a "meanderer" (ignore cursor), 90% chance to join flock
            const isMeanderer = Math.random() < 0.1
            particles.current.push(
              createParticle(true, isMeanderer ? 'meandering' : 'active'),
            )
          }
        }
      }

      // --- Leaving Logic ---
      if (now > leaveState.current.nextToggleTime) {
        leaveState.current.active = !leaveState.current.active
        // If becoming active, stay active for 1-3s. If inactive, stay inactive for 8-15s (longer pauses)
        const duration = leaveState.current.active
          ? Math.random() * 2000 + 1000
          : Math.random() * 7000 + 8000
        leaveState.current.nextToggleTime = now + duration
      }

      // Iterate backwards to allow removal
      for (let i = particles.current.length - 1; i >= 0; i--) {
        const p = particles.current[i]

        // Randomly decide to leave if active
        if (
          p.state === 'active' &&
          isVisible.current &&
          !isIdle &&
          particles.current.length > 20
        ) {
          if (leaveState.current.active) {
            // If leave window is active, small chance per frame to leave
            if (Math.random() < 0.005) {
              p.state = 'leaving'
            }
          }
        }

        // 1. Separation
        let sepX = 0
        let sepY = 0
        let count = 0

        particles.current.forEach((other) => {
          if (p === other) return
          const dx = p.x - other.x
          const dy = p.y - other.y
          const distance = Math.sqrt(dx * dx + dy * dy)

          if (distance < separationDist && distance > 0) {
            const force = (separationDist - distance) / separationDist
            sepX += (dx / distance) * force
            sepY += (dy / distance) * force
            count++
          }
        })

        if (count > 0) {
          p.vx += sepX * 0.8
          p.vy += sepY * 0.8
        }

        // 2. Mouse Attraction / Visibility Logic
        let currentMaxSpeed = isIdle ? 1 : 6

        if (isVisible.current && !isIdle) {
          if (p.state === 'active') {
            const dx = mouse.current.x - p.x
            const dy = mouse.current.y - p.y
            const distance = Math.sqrt(dx * dx + dy * dy)

            if (distance > 0) {
              // "Appear out of nowhere": Stronger pull and speed when far away
              const isFar = distance > 200
              const isClose = distance < 120

              const attractionMult = isFar
                ? 8 * p.speedFactor // Reduced from 15
                : isClose
                  ? 0.5
                  : 1 // Rush in if far, gentle if close

              if (isFar) {
                currentMaxSpeed = 4 * p.speedFactor // Reduced from 6
              } else if (isClose) {
                currentMaxSpeed = 1.5 // Reduced from 2
              } else {
                currentMaxSpeed = 3 // Reduced from 4
              }

              // Standard attraction
              p.vx += (dx / distance) * mouseAttractionForce * attractionMult
              p.vy += (dy / distance) * mouseAttractionForce * attractionMult

              // Add swirling/orbiting force when closer to keep them moving
              if (!isFar && distance > 20) {
                const orbitForce = 0.05 // Reduced from 0.08
                // Perpendicular vector for orbit (-y, x)
                p.vx += -(dy / distance) * orbitForce
                p.vy += (dx / distance) * orbitForce
              }
            }
          } else if (p.state === 'meandering') {
            // Meandering behavior: Fly straight with momentum
            // Slight wobble
            p.vx += (Math.random() - 0.5) * 0.1
            p.vy += (Math.random() - 0.5) * 0.1

            // Propel forward to counteract friction
            const s = Math.sqrt(p.vx * p.vx + p.vy * p.vy)
            if (s > 0 && s < 4) {
              p.vx += (p.vx / s) * 0.05
              p.vy += (p.vy / s) * 0.05
            }

            currentMaxSpeed = 5
          } else {
            // LEAVING state
            // Move away from mouse or keep momentum
            const dx = p.x - mouse.current.x
            const dy = p.y - mouse.current.y
            const distance = Math.sqrt(dx * dx + dy * dy)
            if (distance > 0) {
              // Repel
              p.vx += (dx / distance) * 0.05 // Reduced from 0.1
              p.vy += (dy / distance) * 0.05 // Reduced from 0.1
            }
            // Add some random wandering so they don't just fly straight
            p.vx += (Math.random() - 0.5) * 0.2 // Reduced from 0.5
            p.vy += (Math.random() - 0.5) * 0.2 // Reduced from 0.5

            currentMaxSpeed = 2 // Reduced from 3
          }

          // 2% chance for a particle to get bored and fly away for a bit (only if active)
          if (p.state === 'active' && Math.random() < 0.01) {
            // Reduced chance
            p.vx += (Math.random() - 0.5) * 2 // Reduced impulsive force significantly (was 8)
            p.vy += (Math.random() - 0.5) * 2 // Reduced impulsive force significantly (was 8)
          }
          // Fade in
          if (p.opacity < 0.8) p.opacity += 0.01 // Increased max opacity for contrast, slowed fade slightly
        } else {
          // Disperse behavior (hidden/idle)
          if (!isVisible.current) {
            // Apply random "panic" vector
            p.vx += (Math.random() - 0.5) * 0.5 // Reduced from 1.5
            p.vy += (Math.random() - 0.5) * 0.5 // Reduced from 1.5

            // Repel from mouse
            const dx = p.x - mouse.current.x
            const dy = p.y - mouse.current.y
            const distance = Math.sqrt(dx * dx + dy * dy)
            if (distance > 0 && distance < 400) {
              p.vx += (dx / distance) * 0.5
              p.vy += (dy / distance) * 0.5
            }
          } else {
            // Idle drift
            p.vx += (Math.random() - 0.5) * 0.2
            p.vy += (Math.random() - 0.5) * 0.2
          }

          // Fade out
          if (p.opacity > 0) p.opacity -= p.fadeSpeed
        }

        // 3. Friction & Limits
        const baseFriction = isVisible.current && !isIdle ? 0.96 : 0.96
        // Less friction for meanderers so they glide far
        const friction = p.state === 'meandering' ? 0.99 : baseFriction
        p.vx *= friction
        p.vy *= friction

        const speed = Math.sqrt(p.vx * p.vx + p.vy * p.vy)
        if (speed > currentMaxSpeed) {
          p.vx = (p.vx / speed) * currentMaxSpeed
          p.vy = (p.vy / speed) * currentMaxSpeed
        }

        p.x += p.vx
        p.y += p.vy

        // Removal Check
        const isOffScreen =
          p.x < -100 ||
          p.x > canvas.width + 100 ||
          p.y < -100 ||
          p.y > canvas.height + 100

        if (isOffScreen) {
          if (
            p.state === 'leaving' ||
            p.state === 'meandering' ||
            !isVisible.current
          ) {
            // Remove particle
            particles.current.splice(i, 1)
            continue
          } else {
            // If 'active' but went off screen (e.g. drift), we can either wrap or remove.
            // User wants "come from edges", so removing and letting spawner handle new ones is fine.
            // But if we remove too aggressively, we might run out.
            // Let's just remove. The spawner will top up.
            particles.current.splice(i, 1)
            continue
          }
        }

        // Draw
        if (p.opacity > 0.01) {
          ctx.save()
          ctx.translate(p.x, p.y)

          // Rotate bird to face velocity
          const angle = Math.atan2(p.vy, p.vx)
          ctx.rotate(angle)

          // Flapping animation
          // Use global time + offset. Speed depends on how fast bird is moving (speedFactor)
          const flapSpeed = 0.02 * p.speedFactor
          const time = Date.now()
          const flapScale = Math.sin(time * flapSpeed + p.flapOffset)
          // Map sin (-1 to 1) to wing spread scale (0.5 to 1.5)
          const wingSpread = 1 + flapScale * 0.5

          ctx.beginPath()
          // Bird shape: Head at (size, 0), Tail at (-size/2, 0), Wing tips at (-size, +/- size*spread)
          ctx.moveTo(p.size, 0) // Beak/Head
          ctx.lineTo(-p.size, -p.size * wingSpread) // Left Wing
          ctx.lineTo(-p.size / 2, 0) // Tail notch
          ctx.lineTo(-p.size, p.size * wingSpread) // Right Wing
          ctx.closePath()

          ctx.fillStyle = `rgba(${p.baseColor}, ${p.opacity})`
          ctx.fill()
          ctx.restore()

          if (isVisible.current && !isIdle && p.state === 'active') {
            // Only draw lines if active? Or maybe leaving ones can still connect?
            // Let's say only active ones connect to keep the "flock" tight.
            particles.current.forEach((other) => {
              if (p === other || other.state !== 'active') return
              const dx = p.x - other.x
              const dy = p.y - other.y
              const dist = Math.sqrt(dx * dx + dy * dy)

              if (dist < 60) {
                ctx.beginPath()
                ctx.moveTo(p.x, p.y)
                ctx.lineTo(other.x, other.y)
                ctx.strokeStyle = `rgba(${p.baseColor}, ${p.opacity * 0.4})`
                ctx.lineWidth = 0.5
                ctx.stroke()
              }
            })
          }
        }
      }

      animationFrameId = requestAnimationFrame(animate)
    }

    window.addEventListener('resize', resize)
    window.addEventListener('mousemove', handleMouseMove)
    window.addEventListener('mousedown', handleClick)

    resize()
    initParticles()
    animate()

    return () => {
      window.removeEventListener('resize', resize)
      window.removeEventListener('mousemove', handleMouseMove)
      window.removeEventListener('mousedown', handleClick)
      cancelAnimationFrame(animationFrameId)
    }
  }, [resolvedTheme])

  return (
    <canvas
      ref={canvasRef}
      className='fixed inset-0 pointer-events-none z-50'
    />
  )
}
