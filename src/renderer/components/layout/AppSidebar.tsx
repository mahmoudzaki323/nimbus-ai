import { useEffect, useRef, useState } from 'react'
import { useLocation, Link } from 'react-router-dom'
import {
  AlertCircle,
  ArrowUpCircle,
  CheckCircle2,
  LayoutDashboard,
  LibraryBig,
  Loader2,
  MessageCircle,
  Plug,
  Settings,
  HelpCircle,
} from 'lucide-react'
import { NimbusWordmark } from '@/renderer/components/brand/NimbusLogo'
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuBadge,
  SidebarRail,
  SidebarSeparator,
  SidebarTrigger,
} from '@/renderer/components/ui/sidebar'
import { RecordingStatus } from './RecordingStatus'
import { SyncStatusIndicator } from './SyncStatusIndicator'
import { useQuestionBadge } from '@/renderer/stores'
import { cn } from '@/renderer/lib/utils'
import { useAnalytics } from '@/renderer/hooks/useAnalytics'
import { debug } from '@/renderer/lib/debug'

/**
 * Navigation items for the sidebar
 * Reorganized: Dashboard (Home), Workflows, Chat, Questions
 */
const navigationItems = [
  { path: '/', icon: LayoutDashboard, label: 'Dashboard', shortcut: '⌘1' },
  { path: '/tasks', icon: LibraryBig, label: 'Library', shortcut: '⌘2' },
  { path: '/chat', icon: MessageCircle, label: 'Chat', shortcut: '⌘3' },
  { path: '/questions', icon: HelpCircle, label: 'Questions', shortcut: '⌘4', showBadge: true },
]

interface AppSidebarProps {
  isRecording?: boolean
  updaterState?: SidebarUpdaterState
  onDownloadUpdate?: () => void
  onInstallUpdate?: () => void
}

export type SidebarUpdaterStatus = 'idle' | 'available' | 'downloading' | 'downloaded' | 'error'

export interface SidebarUpdaterState {
  status: SidebarUpdaterStatus
  version?: string
  progressPercent?: number
  errorMessage?: string
}

/**
 * Application sidebar with navigation
 * Uses shadcn Sidebar with collapsible offcanvas mode
 * 
 * Modernized with:
 * - Dashboard as home page
 * - Questions moved to Settings group with badge
 * - Improved spacing and typography
 * - Better visual hierarchy
 * - NimbusLogo branding
 */
// Map paths to human-readable page names for analytics
const pageNames: Record<string, string> = {
  '/': 'dashboard',
  '/tasks': 'library',
  '/chat': 'chat',
  '/questions': 'questions',
  '/integrations': 'integrations',
  '/settings': 'settings',
}

export function AppSidebar({
  isRecording = true,
  updaterState,
  onDownloadUpdate,
  onInstallUpdate,
}: AppSidebarProps) {
  const location = useLocation()
  const questionCount = useQuestionBadge()
  const [isFullscreen, setIsFullscreen] = useState(false)
  const { track } = useAnalytics()
  const prevPathname = useRef(location.pathname)

  // Track page navigation
  useEffect(() => {
    if (location.pathname !== prevPathname.current) {
      prevPathname.current = location.pathname
      const pageName = pageNames[location.pathname] || location.pathname
      track('feature_used', { feature_name: pageName })
    }
  }, [location.pathname, track])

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
        debug.warn('[AppSidebar] Failed to read fullscreen state', error)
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

  const isActive = (path: string) => {
    if (path === '/') {
      return location.pathname === '/'
    }
    return location.pathname.startsWith(path)
  }

  const normalizedProgress = Math.min(100, Math.max(0, updaterState?.progressPercent ?? 0))
  const hasUpdateAction = updaterState && updaterState.status !== 'idle'

  const getUpdateCopy = (): {
    label: string
    tooltip: string
    icon: JSX.Element
    disabled: boolean
    onClick?: () => void
  } => {
    const versionLabel = updaterState?.version ? `v${updaterState.version}` : 'new version'

    if (!updaterState || updaterState.status === 'idle') {
      return {
        label: '',
        tooltip: '',
        icon: <ArrowUpCircle className="h-3.5 w-3.5" />,
        disabled: true,
      }
    }

    if (updaterState.status === 'downloading') {
      return {
        label: `Downloading ${normalizedProgress}%`,
        tooltip: 'Nimbus update is downloading',
        icon: <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />,
        disabled: true,
      }
    }

    if (updaterState.status === 'downloaded') {
      return {
        label: `Install ${versionLabel}`,
        tooltip: 'Install update and restart Nimbus',
        icon: <CheckCircle2 className="h-3.5 w-3.5 text-primary" />,
        disabled: !onInstallUpdate,
        onClick: onInstallUpdate,
      }
    }

    if (updaterState.status === 'error') {
      return {
        label: 'Retry update',
        tooltip: updaterState.errorMessage
          ? `Update failed: ${updaterState.errorMessage}`
          : 'Retry Nimbus update download',
        icon: <AlertCircle className="h-3.5 w-3.5 text-amber-400" />,
        disabled: !onDownloadUpdate,
        onClick: onDownloadUpdate,
      }
    }

    return {
      label: `Update ${versionLabel}`,
      tooltip: `Download ${versionLabel}`,
      icon: <ArrowUpCircle className="h-3.5 w-3.5 text-primary" />,
      disabled: !onDownloadUpdate,
      onClick: onDownloadUpdate,
    }
  }

  const updateCopy = getUpdateCopy()

  return (
    <Sidebar collapsible="offcanvas">
      {/* Header - aligns with traffic lights while expanded */}
      <SidebarHeader className="px-3 pt-3 pb-3">
        <div
          className={cn(
            "flex items-center",
            isFullscreen ? "pl-3" : "pl-[68px]"
          )}
        >
          <SidebarTrigger
            className="h-7 w-7 rounded-md transition-colors hover:bg-muted/50 group-data-[collapsible=offcanvas]:hidden"
          />
        </div>

        <div
          className={cn(
            "mt-4 flex items-center justify-center transition-opacity duration-200",
            "group-data-[collapsible=icon]:opacity-0 group-data-[collapsible=icon]:hidden"
          )}
        >
          <NimbusWordmark height={32} className="text-foreground" />
        </div>
      </SidebarHeader>

      {/* Main Navigation */}
      <SidebarContent className="px-2">
        <SidebarGroup className="py-2">
          <SidebarMenu className="gap-0.5">
            {navigationItems.map((item) => (
              <SidebarMenuItem key={item.path}>
                <SidebarMenuButton
                  asChild
                  tooltip={item.label}
                  isActive={isActive(item.path)}
                  className={cn(
                    "h-9 transition-colors duration-150",
                    "hover:bg-sidebar-accent/80",
                    isActive(item.path) && "bg-sidebar-primary/10 text-sidebar-primary-foreground font-medium"
                  )}
                >
                  <Link to={item.path} className="gap-3">
                    <item.icon className={cn(
                      "h-4 w-4 transition-colors duration-150",
                      isActive(item.path) ? "text-primary" : "text-muted-foreground/70"
                    )} />
                    <span>{item.label}</span>
                  </Link>
                </SidebarMenuButton>
                {/* Show badge for Questions nav item */}
                {'showBadge' in item && item.showBadge && questionCount > 0 && (
                  <SidebarMenuBadge className="bg-primary/10 text-primary border-0 text-[10px] font-medium px-1.5 min-w-[1.25rem] h-5">
                    {questionCount > 99 ? '99+' : questionCount}
                  </SidebarMenuBadge>
                )}
              </SidebarMenuItem>
            ))}
          </SidebarMenu>
        </SidebarGroup>
      </SidebarContent>

      {/* Footer with Settings + Recording Status */}
      <SidebarFooter className="px-2 pb-3">
        <SidebarSeparator className="mx-2 mb-2 w-auto bg-sidebar-border/50" />
        <SidebarMenu className="gap-0.5 mb-2">
          <SidebarMenuItem>
            <SidebarMenuButton
              asChild
              tooltip="Integrations"
              isActive={isActive('/integrations')}
              className={cn(
                "h-9 transition-colors duration-150",
                "hover:bg-sidebar-accent/80",
                isActive('/integrations') && "bg-sidebar-primary/10 text-sidebar-primary-foreground font-medium"
              )}
            >
              <Link to="/integrations" className="gap-3">
                <Plug className={cn(
                  "h-4 w-4 transition-colors duration-150",
                  isActive('/integrations') ? "text-primary" : "text-muted-foreground/70"
                )} />
                <span>Integrations</span>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
          <SidebarMenuItem>
            <SidebarMenuButton
              asChild
              tooltip="Settings"
              isActive={isActive('/settings')}
              className={cn(
                "h-9 transition-colors duration-150",
                "hover:bg-sidebar-accent/80",
                isActive('/settings') && "bg-sidebar-primary/10 text-sidebar-primary-foreground font-medium"
              )}
            >
              <Link to="/settings" className="gap-3">
                <Settings className={cn(
                  "h-4 w-4 transition-colors duration-150",
                  isActive('/settings') ? "text-primary" : "text-muted-foreground/70"
                )} />
                <span>Settings</span>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
          {hasUpdateAction && (
            <SidebarMenuItem>
              <SidebarMenuButton
                size="sm"
                variant="outline"
                tooltip={updateCopy.tooltip}
                onClick={updateCopy.onClick}
                disabled={updateCopy.disabled}
                className={cn(
                  "h-7 border-primary/25 bg-primary/5 text-[11px] text-sidebar-foreground/90",
                  "hover:bg-primary/10 hover:text-sidebar-foreground"
                )}
              >
                {updateCopy.icon}
                <span>{updateCopy.label}</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          )}
        </SidebarMenu>
        <SyncStatusIndicator />
        <RecordingStatus isRecording={isRecording} />
      </SidebarFooter>

      {/* Rail for hover expansion when collapsed */}
      <SidebarRail />
    </Sidebar>
  )
}
