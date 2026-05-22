import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Settings, Command } from 'lucide-react'
import { Button } from '@/renderer/components/ui/button'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/renderer/components/ui/tooltip'
import { SidebarTrigger, useSidebar } from '@/renderer/components/ui/sidebar'
import { debug } from '@/renderer/lib/debug'

interface TitlebarProps {
  onOpenCommandPalette?: () => void
}

const COLLAPSE_TOGGLE_HANDOFF_MS = 220

/**
 * Custom titlebar component with drag region
 * Features:
 * - Drag region for window movement
 * - Global sidebar toggle anchored near traffic lights
 * - Command palette trigger button
 * - Settings button
 */
export function Titlebar({ onOpenCommandPalette }: TitlebarProps) {
  const navigate = useNavigate()
  const { state } = useSidebar()
  const [isFullscreen, setIsFullscreen] = useState(false)
  const [trafficLights, setTrafficLights] = useState({ x: 16, y: 18 })
  const [showCollapsedToggle, setShowCollapsedToggle] = useState(state === 'collapsed')

  useEffect(() => {
    let unsubscribe: (() => void) | undefined
    let disposed = false

    const init = async () => {
      try {
        if (window.api?.window?.isFullScreen) {
          const initial = await window.api.window.isFullScreen()
          if (!disposed) {
            setIsFullscreen(initial)
          }
        }
      } catch (error) {
        debug.warn('[Titlebar] Failed to read fullscreen state', error)
      }

      if (window.api?.window?.onFullScreenChanged) {
        const nextUnsub = window.api.window.onFullScreenChanged((value) => {
          if (!disposed) {
            setIsFullscreen(value)
          }
        })
        if (disposed) {
          nextUnsub()
          return
        }
        unsubscribe = nextUnsub
      }
    }

    void init()

    return () => {
      disposed = true
      unsubscribe?.()
    }
  }, [])

  useEffect(() => {
    if (!window.api?.window?.getTrafficLightPosition) {
      return
    }

    window.api.window
      .getTrafficLightPosition()
      .then((position) => {
        if (position && typeof position.x === 'number' && typeof position.y === 'number') {
          setTrafficLights({ x: position.x, y: position.y })
        }
      })
      .catch(() => {
        // Use defaults if the IPC call fails.
      })
  }, [])

  useEffect(() => {
    if (state !== 'collapsed') {
      setShowCollapsedToggle(false)
      return
    }

    const timer = window.setTimeout(() => {
      setShowCollapsedToggle(true)
    }, COLLAPSE_TOGGLE_HANDOFF_MS)

    return () => {
      window.clearTimeout(timer)
    }
  }, [state])

  const left = isFullscreen ? 12 : trafficLights.x + 64
  const top = isFullscreen ? 8 : trafficLights.y - 6
  const showMainToggle = state === 'collapsed' && showCollapsedToggle

  return (
    <header
      className="flex h-12 shrink-0 items-center gap-2 px-4 glass-bg"
      style={{ WebkitAppRegion: 'drag' } as React.CSSProperties}
    >
      {showMainToggle && (
        <SidebarTrigger
          className="fixed z-50 h-7 w-7 text-muted-foreground transition-colors hover:bg-muted/50"
          style={{ left, top, WebkitAppRegion: 'no-drag' } as React.CSSProperties}
        />
      )}

      {/* Center - flexible space */}
      <div className="flex-1" />

      {/* Right side controls */}
      <div
        className="flex items-center gap-1"
        style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
      >
        {/* Command Palette Button */}
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="sm"
              className="h-8 gap-2 px-2.5 text-muted-foreground hover:text-foreground"
              onClick={onOpenCommandPalette}
            >
              <Command className="h-4 w-4" />
              <kbd className="pointer-events-none hidden h-5 select-none items-center rounded border bg-muted px-1.5 font-mono text-[10px] font-medium opacity-100 sm:flex">
                <span className="text-xs">⌘</span>
              </kbd>
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom">
            <p>Command Palette</p>
          </TooltipContent>
        </Tooltip>

        {/* Settings Button */}
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8 text-muted-foreground hover:text-foreground"
              onClick={() => navigate('/settings')}
            >
              <Settings className="h-4 w-4" />
              <span className="sr-only">Settings</span>
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom">
            <p>Settings (⌘,)</p>
          </TooltipContent>
        </Tooltip>
      </div>
    </header>
  )
}
