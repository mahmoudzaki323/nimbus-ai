/**
 * Permission Card Component
 * Displays a permission request card with status indicator
 *
 * Per task22-order5.md:
 * - Show permission card with status
 * - Visual feedback when granted
 */

import { Check, Loader2 } from 'lucide-react'
import { Card, CardContent } from '@/renderer/components/ui/card'
import { Button } from '@/renderer/components/ui/button'
import { cn } from '@/renderer/lib/utils'
import type { PermissionCardProps } from './types'

export function PermissionCard({
  icon,
  title,
  description,
  status,
  onRequest,
  isLoading = false,
}: PermissionCardProps) {
  const isGranted = status === 'granted'
  const isDenied = status === 'denied'

  return (
    <Card
      className={cn(
        'transition-colors duration-200',
        isGranted && 'border-green-500/50 bg-green-500/5',
        isDenied && 'border-amber-500/50 bg-amber-500/5'
      )}
    >
      <CardContent className="flex items-center gap-4 p-4">
        {/* Icon */}
        <div
          className={cn(
            'flex-shrink-0 rounded-lg bg-muted p-2',
            isGranted && 'bg-green-500/10',
            isDenied && 'bg-amber-500/10'
          )}
        >
          {icon}
        </div>

        {/* Text content */}
        <div className="flex-1 min-w-0">
          <p className="font-medium">{title}</p>
          <p className="text-sm text-muted-foreground truncate">{description}</p>
        </div>

        {/* Status/Action */}
        {isLoading ? (
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        ) : isGranted ? (
          <Check className="h-5 w-5 text-green-500" />
        ) : isDenied ? (
          <Button size="sm" className="bg-amber-500 hover:bg-amber-600 text-white" onClick={onRequest}>
            Open Settings
          </Button>
        ) : status === 'needed' ? (
          <Button size="sm" onClick={onRequest}>
            Allow
          </Button>
        ) : (
          <Button size="sm" variant="outline" onClick={onRequest}>
            Enable
          </Button>
        )}
      </CardContent>
    </Card>
  )
}
