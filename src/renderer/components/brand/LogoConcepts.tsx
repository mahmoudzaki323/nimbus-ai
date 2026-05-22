/**
 * Logo Concepts for Nimbus
 * Exploring Direction 4 (Node/Graph) and Direction 5 (Bold Geometric)
 */

import { cn } from '@/renderer/lib/utils'

interface LogoProps {
  className?: string
  size?: number
}

// ============================================
// DIRECTION 4: NODE/GRAPH MARKS
// ============================================

/**
 * Concept 4A: Constellation
 * Three nodes connected in a dynamic triangular arrangement
 * Suggests network, automation, interconnected workflows
 */
export function LogoConcept4A({ className, size = 32 }: LogoProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={cn('text-primary', className)}
    >
      {/* Connection lines */}
      <path
        d="M8 22L16 6L24 22"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        opacity="0.4"
      />
      <path
        d="M8 22H24"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        opacity="0.4"
      />

      {/* Nodes */}
      <circle cx="16" cy="6" r="4" fill="currentColor" />
      <circle cx="8" cy="22" r="3.5" fill="currentColor" />
      <circle cx="24" cy="22" r="3.5" fill="currentColor" />
    </svg>
  )
}

/**
 * Concept 4B: Flow Network
 * Four nodes in a flowing S-curve pattern
 * Suggests data flow, continuous automation
 */
export function LogoConcept4B({ className, size = 32 }: LogoProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={cn('text-primary', className)}
    >
      {/* Flowing connection */}
      <path
        d="M6 8C10 8 12 14 16 14C20 14 22 8 26 8"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        opacity="0.3"
      />
      <path
        d="M6 24C10 24 12 18 16 18C20 18 22 24 26 24"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        opacity="0.3"
      />

      {/* Nodes */}
      <circle cx="6" cy="8" r="3" fill="currentColor" />
      <circle cx="16" cy="14" r="4" fill="currentColor" />
      <circle cx="16" cy="18" r="4" fill="currentColor" />
      <circle cx="26" cy="24" r="3" fill="currentColor" />
    </svg>
  )
}

/**
 * Concept 4C: Orbital
 * Central node with orbiting connected satellites
 * Suggests AI hub, central intelligence
 */
export function LogoConcept4C({ className, size = 32 }: LogoProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={cn('text-primary', className)}
    >
      {/* Orbital ring */}
      <circle
        cx="16"
        cy="16"
        r="10"
        stroke="currentColor"
        strokeWidth="1.5"
        fill="none"
        opacity="0.25"
      />

      {/* Connection lines to center */}
      <line x1="16" y1="16" x2="16" y2="6" stroke="currentColor" strokeWidth="1.5" opacity="0.4" />
      <line x1="16" y1="16" x2="24.5" y2="21" stroke="currentColor" strokeWidth="1.5" opacity="0.4" />
      <line x1="16" y1="16" x2="7.5" y2="21" stroke="currentColor" strokeWidth="1.5" opacity="0.4" />

      {/* Center node */}
      <circle cx="16" cy="16" r="4" fill="currentColor" />

      {/* Satellite nodes */}
      <circle cx="16" cy="6" r="3" fill="currentColor" />
      <circle cx="24.5" cy="21" r="3" fill="currentColor" />
      <circle cx="7.5" cy="21" r="3" fill="currentColor" />
    </svg>
  )
}

/**
 * Concept 4D: Minimal Duo
 * Just two connected nodes - extremely minimal
 * Suggests connection, simplicity, automation link
 */
export function LogoConcept4D({ className, size = 32 }: LogoProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={cn('text-primary', className)}
    >
      {/* Connection */}
      <line
        x1="9"
        y1="9"
        x2="23"
        y2="23"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="round"
        opacity="0.35"
      />

      {/* Nodes - different sizes for hierarchy */}
      <circle cx="9" cy="9" r="5" fill="currentColor" />
      <circle cx="23" cy="23" r="4" fill="currentColor" />
    </svg>
  )
}

// ============================================
// DIRECTION 5: BOLD GEOMETRIC SHAPES
// ============================================

/**
 * Concept 5A: Split Circle
 * Circle divided by diagonal negative space
 * Bold, modern, abstract
 */
export function LogoConcept5A({ className, size = 32 }: LogoProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={cn('text-primary', className)}
    >
      {/* Two semicircles with gap */}
      <path
        d="M16 4C9.373 4 4 9.373 4 16C4 22.627 9.373 28 16 28"
        fill="currentColor"
        transform="translate(-1.5, -1.5)"
      />
      <path
        d="M16 4C22.627 4 28 9.373 28 16C28 22.627 22.627 28 16 28"
        fill="currentColor"
        transform="translate(1.5, 1.5)"
      />
    </svg>
  )
}

/**
 * Concept 5B: Abstract N
 * Geometric construction suggesting "N" without being literal
 * Two parallelograms creating negative space
 */
export function LogoConcept5B({ className, size = 32 }: LogoProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={cn('text-primary', className)}
    >
      {/* Left vertical */}
      <rect x="5" y="4" width="7" height="24" rx="2" fill="currentColor" />
      {/* Right vertical */}
      <rect x="20" y="4" width="7" height="24" rx="2" fill="currentColor" />
      {/* Diagonal connector */}
      <path
        d="M10 6L22 26"
        stroke="currentColor"
        strokeWidth="5"
        strokeLinecap="round"
      />
    </svg>
  )
}

/**
 * Concept 5C: Stacked Layers
 * Three offset rounded rectangles
 * Suggests layers, depth, continuous capture
 */
export function LogoConcept5C({ className, size = 32 }: LogoProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={cn('text-primary', className)}
    >
      {/* Back layer */}
      <rect x="8" y="4" width="18" height="14" rx="3" fill="currentColor" opacity="0.25" />
      {/* Middle layer */}
      <rect x="5" y="9" width="18" height="14" rx="3" fill="currentColor" opacity="0.5" />
      {/* Front layer */}
      <rect x="8" y="14" width="18" height="14" rx="3" fill="currentColor" />
    </svg>
  )
}

/**
 * Concept 5D: Angular Mark
 * Unique angular shape - bold and ownable
 * Abstract, no direct meaning, just distinctive
 */
export function LogoConcept5D({ className, size = 32 }: LogoProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={cn('text-primary', className)}
    >
      <path
        d="M4 24L16 4L28 24L20 24L16 16L12 24Z"
        fill="currentColor"
        fillRule="evenodd"
      />
    </svg>
  )
}

/**
 * Concept 5E: Rounded Square with Cutout
 * Solid shape with geometric negative space
 * Modern, app-icon friendly
 */
export function LogoConcept5E({ className, size = 32 }: LogoProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={cn('text-primary', className)}
    >
      {/* Main rounded square with circular cutout */}
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M4 10C4 6.68629 6.68629 4 10 4H22C25.3137 4 28 6.68629 28 10V22C28 25.3137 25.3137 28 22 28H10C6.68629 28 4 25.3137 4 22V10ZM16 20C18.2091 20 20 18.2091 20 16C20 13.7909 18.2091 12 16 12C13.7909 12 12 13.7909 12 16C12 18.2091 13.7909 20 16 20Z"
        fill="currentColor"
      />
    </svg>
  )
}

/**
 * Concept 5F: Continuous Loop
 * Abstract infinity/möbius-like form
 * Suggests continuous automation without being literal
 */
export function LogoConcept5F({ className, size = 32 }: LogoProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={cn('text-primary', className)}
    >
      <path
        d="M8 12C8 8 11 6 14 6C17 6 18 8 18 10C18 12 17 14 14 14C11 14 8 16 8 20C8 24 11 26 14 26"
        stroke="currentColor"
        strokeWidth="4"
        strokeLinecap="round"
        fill="none"
      />
      <path
        d="M24 20C24 24 21 26 18 26C15 26 14 24 14 22C14 20 15 18 18 18C21 18 24 16 24 12C24 8 21 6 18 6"
        stroke="currentColor"
        strokeWidth="4"
        strokeLinecap="round"
        fill="none"
      />
    </svg>
  )
}
