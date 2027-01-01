export type Vec3 = [number, number, number]

export const rand = (min: number, max: number) =>
  min + Math.random() * (max - min)

export const clamp = (v: number, min: number, max: number) =>
  Math.min(max, Math.max(min, v))

export const smoothstep = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a), 0, 1)
  return t * t * (3 - 2 * t)
}

export const dot = (a: Vec3, b: Vec3) =>
  a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

export const normalize = (v: Vec3): Vec3 => {
  const len = Math.hypot(v[0], v[1], v[2]) || 1
  return [v[0] / len, v[1] / len, v[2] / len]
}

/** origin + a * x + b * y + c * z */
export const offset = (
  origin: Vec3,
  a: Vec3,
  x: number,
  b: Vec3,
  y: number,
  c: Vec3,
  z: number,
): Vec3 => [
  origin[0] + a[0] * x + b[0] * y + c[0] * z,
  origin[1] + a[1] * x + b[1] * y + c[1] * z,
  origin[2] + a[2] * x + b[2] * y + c[2] * z,
]
