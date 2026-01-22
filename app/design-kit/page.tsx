'use client'

import { useTheme } from 'next-themes'
import { Moon, Sun } from 'lucide-react'
import { useEffect, useState } from 'react'

import { Button } from '@/components/ui'

export default function DesignKitPage() {
  const { theme, setTheme, resolvedTheme } = useTheme()
  const [mounted, setMounted] = useState(false)

  useEffect(() => {
    setMounted(true)
  }, [])

  return (
    <div className='container mx-auto px-6 py-24 space-y-24'>
      <div className='flex items-start justify-between'>
        <div className='space-y-4'>
          <h1 className='font-display text-4xl md:text-5xl font-bold text-foreground'>
            Design System
          </h1>
          <p className='text-muted-foreground text-lg max-w-2xl'>
            Comprehensive guide to the design tokens, typography, colors, and
            components used across the Healthcare Data Platform.
          </p>
        </div>
        {mounted && (
          <Button
            variant='outline'
            size='icon'
            onClick={() =>
              setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')
            }
            className='rounded-full'
          >
            <Sun className='h-[1.2rem] w-[1.2rem] rotate-0 scale-100 transition-all dark:-rotate-90 dark:scale-0' />
            <Moon className='absolute h-[1.2rem] w-[1.2rem] rotate-90 scale-0 transition-all dark:rotate-0 dark:scale-100' />
            <span className='sr-only'>Toggle theme</span>
          </Button>
        )}
      </div>

      <section className='space-y-8'>
        <h2 className='text-2xl font-semibold border-b border-(--outline-variant) pb-2'>
          Color Palette
        </h2>

        <div className='space-y-8'>
          <div>
            <h3 className='text-sm font-medium text-(--on-surface-variant) uppercase tracking-wider mb-4'>
              Primary
            </h3>
            <div className='grid grid-cols-2 md:grid-cols-4 gap-4'>
              <ColorCard
                name='Primary'
                bg='bg-(--primary)'
                text='text-(--on-primary)'
              />
              <ColorCard
                name='On Primary'
                bg='bg-(--on-primary)'
                text='text-(--primary)'
                border='border'
              />
              <ColorCard
                name='Primary Container'
                bg='bg-(--primary-container)'
                text='text-(--on-primary-container)'
              />
              <ColorCard
                name='On Primary Container'
                bg='bg-(--on-primary-container)'
                text='text-(--primary-container)'
              />
            </div>
          </div>

          <div>
            <h3 className='text-sm font-medium text-(--on-surface-variant) uppercase tracking-wider mb-4'>
              Secondary
            </h3>
            <div className='grid grid-cols-2 md:grid-cols-4 gap-4'>
              <ColorCard
                name='Secondary'
                bg='bg-(--secondary)'
                text='text-(--on-secondary)'
              />
              <ColorCard
                name='On Secondary'
                bg='bg-(--on-secondary)'
                text='text-(--secondary)'
                border='border'
              />
              <ColorCard
                name='Secondary Container'
                bg='bg-(--secondary-container)'
                text='text-(--on-secondary-container)'
              />
              <ColorCard
                name='On Secondary Container'
                bg='bg-(--on-secondary-container)'
                text='text-(--secondary-container)'
              />
            </div>
          </div>

          <div>
            <h3 className='text-sm font-medium text-(--on-surface-variant) uppercase tracking-wider mb-4'>
              Tertiary
            </h3>
            <div className='grid grid-cols-2 md:grid-cols-4 gap-4'>
              <ColorCard
                name='Tertiary'
                bg='bg-(--tertiary)'
                text='text-(--on-tertiary)'
              />
              <ColorCard
                name='On Tertiary'
                bg='bg-(--on-tertiary)'
                text='text-(--tertiary)'
                border='border'
              />
              <ColorCard
                name='Tertiary Container'
                bg='bg-(--tertiary-container)'
                text='text-(--on-tertiary-container)'
              />
              <ColorCard
                name='On Tertiary Container'
                bg='bg-(--on-tertiary-container)'
                text='text-(--tertiary-container)'
              />
            </div>
          </div>

          <div>
            <h3 className='text-sm font-medium text-(--on-surface-variant) uppercase tracking-wider mb-4'>
              Error
            </h3>
            <div className='grid grid-cols-2 md:grid-cols-4 gap-4'>
              <ColorCard
                name='Error'
                bg='bg-(--error)'
                text='text-(--on-error)'
              />
              <ColorCard
                name='On Error'
                bg='bg-(--on-error)'
                text='text-(--error)'
                border='border'
              />
              <ColorCard
                name='Error Container'
                bg='bg-(--error-container)'
                text='text-(--on-error-container)'
              />
              <ColorCard
                name='On Error Container'
                bg='bg-(--on-error-container)'
                text='text-(--error-container)'
              />
            </div>
          </div>

          <div>
            <h3 className='text-sm font-medium text-(--on-surface-variant) uppercase tracking-wider mb-4'>
              Surfaces
            </h3>
            <div className='grid grid-cols-2 md:grid-cols-4 gap-4'>
              <ColorCard
                name='Background'
                bg='bg-(--background)'
                text='text-(--on-background)'
                border='border'
              />
              <ColorCard
                name='On Background'
                bg='bg-(--on-background)'
                text='text-(--background)'
              />
              <ColorCard
                name='Surface'
                bg='bg-(--surface)'
                text='text-(--on-surface)'
                border='border'
              />
              <ColorCard
                name='On Surface'
                bg='bg-(--on-surface)'
                text='text-(--surface)'
              />
              <ColorCard
                name='Surface Variant'
                bg='bg-(--surface-variant)'
                text='text-(--on-surface-variant)'
              />
              <ColorCard
                name='On Surface Variant'
                bg='bg-(--on-surface-variant)'
                text='text-(--surface-variant)'
              />
            </div>
          </div>

          <div>
            <h3 className='text-sm font-medium text-(--on-surface-variant) uppercase tracking-wider mb-4'>
              Outline
            </h3>
            <div className='grid grid-cols-2 md:grid-cols-4 gap-4'>
              <ColorCard
                name='Outline'
                bg='bg-(--outline)'
                text='text-(--surface)'
              />
              <ColorCard
                name='Outline Variant'
                bg='bg-(--outline-variant)'
                text='text-(--on-surface-variant)'
              />
            </div>
          </div>
        </div>
      </section>

      <section className='space-y-8'>
        <h2 className='text-2xl font-semibold border-b border-(--outline-variant) pb-2'>
          Border Radius
        </h2>
        <div className='space-y-4'>
          <div className='flex items-center gap-4'>
            <div className='w-24 h-24 bg-(--primary-container) rounded-(--radius-sm) flex items-center justify-center text-(--on-primary-container)'>
              SM
            </div>
            <span className='text-sm text-(--on-surface-variant)'>
              --radius-sm (8px)
            </span>
          </div>
          <div className='flex items-center gap-4'>
            <div className='w-24 h-24 bg-(--primary-container) rounded-(--radius-md) flex items-center justify-center text-(--on-primary-container)'>
              MD
            </div>
            <span className='text-sm text-(--on-surface-variant)'>
              --radius-md (12px)
            </span>
          </div>
          <div className='flex items-center gap-4'>
            <div className='w-24 h-24 bg-(--primary-container) rounded-(--radius-lg) flex items-center justify-center text-(--on-primary-container)'>
              LG
            </div>
            <span className='text-sm text-(--on-surface-variant)'>
              --radius-lg (16px)
            </span>
          </div>
          <div className='flex items-center gap-4'>
            <div className='w-24 h-24 bg-(--primary-container) rounded-(--radius-xl) flex items-center justify-center text-(--on-primary-container)'>
              XL
            </div>
            <span className='text-sm text-(--on-surface-variant)'>
              --radius-xl (28px)
            </span>
          </div>
        </div>
      </section>
    </div>
  )
}

function ColorCard({
  name,
  bg,
  text,
  border,
}: {
  name: string
  bg: string
  text: string
  border?: string
}) {
  return (
    <div
      className={`rounded-lg overflow-hidden border ${border ? `border-(--outline-variant)` : 'border-transparent'}`}
    >
      <div className={`h-24 ${bg} flex items-center justify-center`}>
        <span className={`${text} text-xs font-medium`}>{bg}</span>
      </div>
      <div className='p-3 bg-(--surface)'>
        <p className='text-sm font-medium'>{name}</p>
      </div>
    </div>
  )
}
