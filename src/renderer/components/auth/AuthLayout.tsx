/**
 * Auth Layout
 * Shared layout for authentication screens (login, register, etc.)
 */

import { motion } from 'framer-motion'
import { variants, transitions } from '@/renderer/lib/animations'
import { NimbusWordmark } from '@/renderer/components/brand/NimbusLogo'

interface AuthLayoutProps {
  children: React.ReactNode
  title: string
  subtitle?: string
}

export function AuthLayout({ children, title, subtitle }: AuthLayoutProps) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-background p-4">
      {/* Drag region for window movement */}
      <div
        className="fixed inset-x-0 top-0 z-50 h-12"
        style={{ WebkitAppRegion: 'drag' } as React.CSSProperties}
      />

      {/* Background gradient */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden">
        <div className="absolute -left-1/4 -top-1/4 h-[600px] w-[600px] rounded-full bg-primary/5 blur-[128px]" />
        <div className="absolute -bottom-1/4 -right-1/4 h-[600px] w-[600px] rounded-full bg-primary/5 blur-[128px]" />
      </div>

      <motion.div
        className="relative z-10 w-full max-w-md"
        initial="initial"
        animate="animate"
        exit="exit"
        variants={variants.scaleIn}
        transition={transitions.gentle}
      >
        {/* Logo and branding */}
        <motion.div
          className="mb-8 flex flex-col items-center text-center"
          variants={variants.slideUp}
          transition={{ ...transitions.gentle, delay: 0.1 }}
        >
          <NimbusWordmark height={56} className="mb-6 text-primary" />
          <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
          {subtitle && (
            <p className="mt-2 text-sm text-muted-foreground">{subtitle}</p>
          )}
        </motion.div>

        {/* Auth card */}
        <motion.div
          className="rounded-xl border border-border bg-card p-6 shadow-lg"
          variants={variants.slideUp}
          transition={{ ...transitions.gentle, delay: 0.2 }}
        >
          {children}
        </motion.div>

        {/* Footer */}
        <motion.p
          className="mt-6 text-center text-xs text-muted-foreground"
          variants={variants.fadeIn}
          transition={{ ...transitions.fade, delay: 0.3 }}
        >
          By continuing, you agree to our Terms of Service and Privacy Policy.
        </motion.p>
      </motion.div>
    </div>
  )
}
