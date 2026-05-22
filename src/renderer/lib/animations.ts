import type { Transition, Variants } from "framer-motion"

/**
 * Framer Motion transition presets
 * Per Product_spec.md Section 9.7
 *
 * Philosophy: Subtle, purposeful, never distracting.
 * Animations should feel like natural physics, not decoration.
 */
export const transitions = {
  /** Bouncy spring animation for interactive elements */
  spring: {
    type: "spring",
    stiffness: 400,
    damping: 30,
  } as Transition,

  /** Gentle spring for slower, more elegant animations */
  gentle: {
    type: "spring",
    stiffness: 300,
    damping: 25,
  } as Transition,

  /** Quick snappy transition for immediate feedback */
  snappy: {
    duration: 0.15,
    ease: "easeOut",
  } as Transition,

  /** Smooth fade for opacity transitions */
  fade: {
    duration: 0.2,
    ease: "easeInOut",
  } as Transition,
} as const

/**
 * Framer Motion animation variants
 * Use with AnimatePresence and motion components
 */
export const variants = {
  /** Simple fade in/out */
  fadeIn: {
    initial: { opacity: 0 },
    animate: { opacity: 1 },
    exit: { opacity: 0 },
  } as Variants,

  /** Slide up with fade - for page transitions */
  slideUp: {
    initial: { opacity: 0, y: 8 },
    animate: { opacity: 1, y: 0 },
    exit: { opacity: 0, y: -4 },
  } as Variants,

  /** Scale in with fade - for modals */
  scaleIn: {
    initial: { opacity: 0, scale: 0.96 },
    animate: { opacity: 1, scale: 1 },
    exit: { opacity: 0, scale: 0.98 },
  } as Variants,

  /** Slide from left - for sidebar navigation */
  slideFromLeft: {
    initial: { opacity: 0, x: -12 },
    animate: { opacity: 1, x: 0 },
    exit: { opacity: 0, x: -8 },
  } as Variants,

  /** Slide from right - for slide-over panels */
  slideFromRight: {
    initial: { opacity: 0, x: 12 },
    animate: { opacity: 1, x: 0 },
    exit: { opacity: 0, x: 8 },
  } as Variants,

  /** Slide from bottom - for toasts and bottom sheets */
  slideFromBottom: {
    initial: { opacity: 0, y: 12 },
    animate: { opacity: 1, y: 0 },
    exit: { opacity: 0, y: 8 },
  } as Variants,
} as const

/**
 * Stagger children animation configuration
 * Use for lists of items that animate in sequence
 *
 * @example
 * <motion.ul variants={staggerContainer(0.05)}>
 *   {items.map(item => (
 *     <motion.li key={item.id} variants={staggerItem}>
 *       {item.name}
 *     </motion.li>
 *   ))}
 * </motion.ul>
 */
export const staggerContainer = (staggerDelay = 0.05): Variants => ({
  initial: {},
  animate: {
    transition: {
      staggerChildren: staggerDelay,
    },
  },
})

export const staggerItem: Variants = {
  initial: { opacity: 0, y: 8 },
  animate: { opacity: 1, y: 0 },
}

/**
 * Hover animation for cards and interactive elements
 * Per spec: `hover:scale-[1.02]`
 */
export const hoverLift = {
  whileHover: { scale: 1.02, transition: transitions.snappy },
  whileTap: { scale: 0.98, transition: transitions.snappy },
}

/**
 * Sidebar collapse animation
 * Per spec: Width tween 240px → 64px
 */
export const sidebarCollapse = {
  expanded: { width: 240 },
  collapsed: { width: 64 },
}

/**
 * Recording indicator pulse animation
 * Per spec: Subtle opacity pulse
 */
export const recordingPulse: Variants = {
  animate: {
    opacity: [1, 0.5, 1],
    transition: {
      duration: 2,
      ease: "easeInOut",
      repeat: Infinity,
    },
  },
}

/**
 * Check for reduced motion preference
 * Use this to disable animations for users who prefer reduced motion
 */
export const prefersReducedMotion =
  typeof window !== "undefined"
    ? window.matchMedia("(prefers-reduced-motion: reduce)").matches
    : false

/**
 * Get transition respecting reduced motion preference
 */
export const getTransition = (transition: Transition): Transition => {
  if (prefersReducedMotion) {
    return { duration: 0 }
  }
  return transition
}
