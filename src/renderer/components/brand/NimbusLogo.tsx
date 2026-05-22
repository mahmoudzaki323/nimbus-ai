/**
 * Nimbus Logo Component
 * Split circle design - bold, modern, abstract
 *
 * Design concept:
 * - Circle split diagonally with offset halves
 * - Creates dynamic tension and negative space
 * - Abstract mark suggesting continuous flow/automation
 */

import { cn } from '@/renderer/lib/utils'

interface NimbusLogoProps {
  className?: string
  size?: number
}

export function NimbusLogo({ className, size = 32 }: NimbusLogoProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={cn('text-primary', className)}
    >
      {/* Left half - offset up-left */}
      <path
        d="M16 4C9.373 4 4 9.373 4 16C4 22.627 9.373 28 16 28Z"
        fill="currentColor"
        transform="translate(-1.5 -1.5)"
      />
      {/* Right half - offset down-right */}
      <path
        d="M16 4C22.627 4 28 9.373 28 16C28 22.627 22.627 28 16 28Z"
        fill="currentColor"
        transform="translate(1.5 1.5)"
      />
    </svg>
  )
}

/**
 * Alternative minimal version - same split circle, alias for consistency
 */
export function NimbusLogoMark({
  className,
  size = 32,
}: {
  className?: string
  size?: number
}) {
  return <NimbusLogo className={className} size={size} />
}

/**
 * Wordmark version with "nimbus" text
 */
export function NimbusWordmark({
  className,
  height = 32,
}: {
  className?: string
  height?: number
}) {
  const aspectRatio = 100 / 32
  const width = height * aspectRatio
  return (
    <svg
      width={width}
      height={height}
      viewBox="0 0 100 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={cn('text-primary', className)}
    >
      {/* Split circle logo mark */}
      <g transform="translate(2 2)">
        <path
          d="M14 2C7.925 2 3 6.925 3 13C3 19.075 7.925 24 14 24Z"
          fill="currentColor"
          transform="translate(-1.2 -1.2)"
        />
        <path
          d="M14 2C20.075 2 25 6.925 25 13C25 19.075 20.075 24 14 24Z"
          fill="currentColor"
          transform="translate(1.2 1.2)"
        />
      </g>

      {/* "nimbus" text */}
      <text
        x="38"
        y="21"
        fill="currentColor"
        fontFamily="Inter, system-ui, sans-serif"
        fontSize="16"
        fontWeight="600"
        letterSpacing="-0.02em"
      >
        nimbus
      </text>
    </svg>
  )
}
