import { type ClassValue, clsx } from "clsx"
import { twMerge } from "tailwind-merge"

/**
 * Utility function to merge Tailwind CSS classes with proper precedence.
 * Combines clsx for conditional classes with tailwind-merge to avoid conflicts.
 *
 * @example
 * cn("px-4 py-2", isActive && "bg-primary", className)
 * cn("text-sm", { "font-bold": isBold, "text-muted": isMuted })
 */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}
