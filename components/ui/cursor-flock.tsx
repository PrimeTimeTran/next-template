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
  state: 'active' | 'leaving'
  speedFactor: number
}

export function CursorFlock({ seed }: { seed?: string | null }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const { resolvedTheme } = useTheme()
  const mouse = useRef({ x: -1000, y: -1000 })
  const lastMouseTime = useRef(0)
  const particles = useRef<Particle[]>([])
  const isVisible = useRef(true)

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

    const createParticle = (startAtEdge = true): Particle => {
      const randomColorHex =
        themeColors[Math.floor(Math.random() * themeColors.length)] || '#888888'
      const baseColor = hexToRgb(randomColorHex)

      let startX = 0,
        startY = 0

      if (startAtEdge) {
        const edge = Math.floor(Math.random() * 4)
        switch (edge) {
          case 0:
            startX = Math.random() * canvas.width
            startY = -10
            break
          case 1:
            startX = canvas.width + 10
            startY = Math.random() * canvas.height
            break
          case 2:
            startX = Math.random() * canvas.width
            startY = canvas.height + 10
            break
          case 3:
            startX = -10
            startY = Math.random() * canvas.height
            break
        }
      } else {
        startX = Math.random() * canvas.width
        startY = Math.random() * canvas.height
      }

      return {
        x: startX,
        y: startY,
        vx: (Math.random() - 0.5) * 4,
        vy: (Math.random() - 0.5) * 4,
        size: Math.random() * 2 + 1,
        baseColor: baseColor,
        opacity: 0,
        fadeSpeed: Math.random() * 0.01 + 0.002,
        state: 'active',
        speedFactor: Math.random() * 0.6 + 0.7, // Random speed multiplier between 0.7 and 1.3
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
      const mouseAttractionForce = 0.03

      // Dynamic Spawning
      if (isVisible.current && !isIdle && particles.current.length < 80) {
        // Randomly spawn new particles
        // Chance proportional to how many we are missing from "ideal" max, or just constant rate
        if (Math.random() < 0.08) {
          // 8% chance per frame to spawn
          particles.current.push(createParticle(true))
        }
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
          if (Math.random() < 0.002) {
            // 0.2% chance per frame to leave
            p.state = 'leaving'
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
                ? 15 * p.speedFactor
                : isClose
                  ? 0.5
                  : 1 // Rush in if far, gentle if close

              if (isFar) {
                currentMaxSpeed = 10 * p.speedFactor
              } else if (isClose) {
                currentMaxSpeed = 2 // Slow down significantly when close
              } else {
                currentMaxSpeed = 4
              }

              // Standard attraction
              p.vx += (dx / distance) * mouseAttractionForce * attractionMult
              p.vy += (dy / distance) * mouseAttractionForce * attractionMult

              // Add swirling/orbiting force when closer to keep them moving
              if (!isFar && distance > 20) {
                const orbitForce = 0.08
                // Perpendicular vector for orbit (-y, x)
                p.vx += -(dy / distance) * orbitForce
                p.vy += (dx / distance) * orbitForce
              }
            }
          } else {
            // LEAVING state
            // Move away from mouse or keep momentum
            const dx = p.x - mouse.current.x
            const dy = p.y - mouse.current.y
            const distance = Math.sqrt(dx * dx + dy * dy)
            if (distance > 0) {
              // Repel
              p.vx += (dx / distance) * 0.2
              p.vy += (dy / distance) * 0.2
            }
            // Add some random wandering so they don't just fly straight
            p.vx += (Math.random() - 0.5) * 0.5
            p.vy += (Math.random() - 0.5) * 0.5

            currentMaxSpeed = 8 // Fast exit
          }

          // 2% chance for a particle to get bored and fly away for a bit (only if active)
          if (p.state === 'active' && Math.random() < 0.02) {
            p.vx += (Math.random() - 0.5) * 8
            p.vy += (Math.random() - 0.5) * 8
          }
          // Fade in
          if (p.opacity < 0.5) p.opacity += 0.03
        } else {
          // Disperse behavior (hidden/idle)
          if (!isVisible.current) {
            // Apply random "panic" vector
            p.vx += (Math.random() - 0.5) * 1.5
            p.vy += (Math.random() - 0.5) * 1.5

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
        const friction = isVisible.current && !isIdle ? 0.98 : 0.98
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
          if (p.state === 'leaving' || !isVisible.current) {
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
          ctx.beginPath()
          ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2)
          ctx.fillStyle = `rgba(${p.baseColor}, ${p.opacity})`
          ctx.fill()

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
      className='fixed inset-0 pointer-events-none z-0'
    />
  )
}
