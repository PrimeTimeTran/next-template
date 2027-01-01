/**
 * Feature flags, on unless their variable is set to `false`, e.g. in .env.local:
 *
 *   NEXT_PUBLIC_FLAG_BIRDS=false
 *
 * Each variable must be written out in full here: Next.js inlines them into the
 * browser bundle by matching the literal `process.env.NAME`.
 */
const isEnabled = (value: string | undefined) =>
  value?.trim().toLowerCase() !== 'false'

export const featureFlags = {
  birds: isEnabled(process.env.NEXT_PUBLIC_FLAG_BIRDS),
  planes: isEnabled(process.env.NEXT_PUBLIC_FLAG_PLANES),
}
