import { useCallback, useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { toast } from 'sonner'
import { SidebarProvider, SidebarInset, useSidebar } from '@/renderer/components/ui/sidebar'
import { AppSidebar } from './AppSidebar'
import type { SidebarUpdaterState } from './AppSidebar'
import { Titlebar } from './Titlebar'
import { InsecureStorageBanner } from './InsecureStorageBanner'
import { ProUpgradeBanner } from './ProUpgradeBanner'
import { CommandPalette, useCommandPalette } from './CommandPalette'
import { useQuestionsStore } from '@/renderer/stores'
import { transitions, variants, getTransition } from '@/renderer/lib/animations'

interface AppLayoutProps {
  children: React.ReactNode
  isRecording?: boolean
  hasActiveWorkflow?: boolean
  onToggleRecording?: () => void
  onSignOut?: () => void
}

function getSafeErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message
  }
  return 'An unexpected update error occurred'
}

/**
 * Main application layout component
 * Per Product_spec.md Section 9.9
 *
 * Features:
 * - SidebarProvider with collapsible icon mode
 * - Custom titlebar with drag region
 * - Command palette with keyboard shortcuts
 * - Animated route transitions
 * - Focus management for accessibility
 */
export function AppLayout({
  children,
  isRecording = true,
  hasActiveWorkflow = false,
  onToggleRecording,
  onSignOut,
}: AppLayoutProps) {
  const location = useLocation()
  const isFloating = location.pathname === '/floating'
  const { open: commandOpen, setOpen: setCommandOpen } = useCommandPalette({
    enabled: !isFloating
  })
  const {
    handleNewQuestion,
    handleQuestionsUpdated,
    fetchPendingQuestions,
    fetchQuestionStats
  } = useQuestionsStore()
  const [updaterState, setUpdaterState] = useState<SidebarUpdaterState>({ status: 'idle' })
  // Set up IPC listeners for question events
  useEffect(() => {
    if (
      !window.api?.questions?.onNewQuestion ||
      !window.api?.questions?.onQuestionsUpdated
    ) {
      console.error('[AppLayout] Questions API unavailable. Preload not loaded.')
      return
    }

    // Listen for new questions from the main process
    // Only show the panel in the floating recorder — main window just updates badge counts
    const unsubscribeNew = window.api.questions.onNewQuestion((question) => {
      if (isFloating && question) {
        handleNewQuestion(question)
      }
      void fetchPendingQuestions()
      void fetchQuestionStats()
    })

    // Listen for questions updated events
    const unsubscribeUpdated = window.api.questions.onQuestionsUpdated(() => {
      handleQuestionsUpdated()
    })

    // Fetch initial pending questions
    void fetchPendingQuestions()
    void fetchQuestionStats()

    return () => {
      unsubscribeNew()
      unsubscribeUpdated()
    }
  }, [
    handleNewQuestion,
    handleQuestionsUpdated,
    fetchPendingQuestions,
    fetchQuestionStats,
    isFloating,
  ])

  // Set up IPC listener for retention expiring-soon notifications
  useEffect(() => {
    if (!window.api?.storage?.onExpiringCaptures) {
      return
    }

    const unsubscribe = window.api.storage.onExpiringCaptures((data) => {
      const oldestStr = new Date(data.oldestDate).toLocaleDateString()
      const newestStr = new Date(data.newestDate).toLocaleDateString()
      const daysLeft = Math.ceil(
        (data.oldestDate + 30 * 24 * 60 * 60 * 1000 - Date.now()) / (1000 * 60 * 60 * 24)
      )

      toast(`${data.count} captures from ${oldestStr} - ${newestStr} will be deleted in ~${daysLeft} days`, {
        duration: 15000,
        action: {
          label: 'Renew',
          onClick: () => {
            window.api.storage.renewRetention({ captureIds: data.captureIds }).then((result) => {
              toast.success(`Renewed retention for ${result.renewed} captures`)
            }).catch(() => {
              toast.error('Failed to renew capture retention')
            })
          }
        }
      })
    })

    return () => {
      unsubscribe()
    }
  }, [])

  // Set up IPC listeners for auto-update notifications
  const downloadingRef = useRef(false)
  const hasDownloadedUpdateRef = useRef(false)
  const startUpdateDownload = useCallback(() => {
    if (downloadingRef.current) {
      return
    }

    if (!window.api?.updater?.download) {
      toast.error('Updater is unavailable in this build')
      return
    }

    downloadingRef.current = true
    hasDownloadedUpdateRef.current = false
    toast.dismiss('update-available')
    setUpdaterState((previous) => ({
      status: 'downloading',
      version: previous.version,
      progressPercent: previous.progressPercent ?? 0,
    }))

    toast.loading('Downloading update...', { id: 'update-progress', duration: Infinity })
    window.api.updater.download().catch((error) => {
      const message = getSafeErrorMessage(error)
      downloadingRef.current = false
      hasDownloadedUpdateRef.current = false
      setUpdaterState((previous) => ({
        status: previous.version ? 'error' : 'idle',
        version: previous.version,
        errorMessage: message,
      }))
      toast.error(`Update error: ${message}`, { id: 'update-progress' })
    })
  }, [])

  const installDownloadedUpdate = useCallback(() => {
    if (!window.api?.updater?.install) {
      toast.error('Updater is unavailable in this build')
      return
    }

    window.api.updater.install()
  }, [])

  useEffect(() => {
    if (!window.api?.updater) {
      return
    }

    const unsubAvailable = window.api.updater.onAvailable((info) => {
      if (downloadingRef.current || hasDownloadedUpdateRef.current) {
        return
      }

      setUpdaterState((previous) => {
        if (previous.status === 'downloading' || previous.status === 'downloaded') {
          return previous
        }
        return {
          status: 'available',
          version: info.version,
        }
      })

      toast(`Update available: v${info.version}`, {
        duration: Infinity,
        id: 'update-available',
        action: {
          label: 'Download',
          onClick: startUpdateDownload
        }
      })
    })

    const unsubNotAvailable = window.api.updater.onNotAvailable(() => {
      setUpdaterState((previous) => {
        if (previous.status === 'downloaded' || previous.status === 'downloading') {
          return previous
        }
        return { status: 'idle' }
      })
      if (!downloadingRef.current) {
        toast.dismiss('update-available')
      }
    })

    const unsubProgress = window.api.updater.onProgress((progress) => {
      setUpdaterState((previous) => ({
        status: 'downloading',
        version: previous.version,
        progressPercent: Math.min(100, Math.max(0, progress.percent)),
      }))

      if (downloadingRef.current) {
        toast.loading(`Downloading update... ${progress.percent}%`, {
          id: 'update-progress',
          duration: Infinity
        })
      }
    })

    const unsubDownloaded = window.api.updater.onDownloaded((info) => {
      downloadingRef.current = false
      hasDownloadedUpdateRef.current = true
      setUpdaterState({
        status: 'downloaded',
        version: info.version,
        progressPercent: 100,
      })
      toast.dismiss('update-available')
      toast.dismiss('update-progress')
      toast.success(`Update v${info.version} ready`, {
        duration: Infinity,
        id: 'update-downloaded',
        action: {
          label: 'Restart',
          onClick: installDownloadedUpdate
        }
      })
    })

    const unsubError = window.api.updater.onError((error) => {
      downloadingRef.current = false
      hasDownloadedUpdateRef.current = false
      setUpdaterState((previous) => ({
        status: previous.version ? 'error' : 'idle',
        version: previous.version,
        errorMessage: error.message,
      }))
      toast.error(`Update error: ${error.message}`, { id: 'update-progress' })
    })

    return () => {
      unsubAvailable()
      unsubNotAvailable()
      unsubProgress()
      unsubDownloaded()
      unsubError()
    }
  }, [startUpdateDownload, installDownloadedUpdate])

  // Floating panel layout - minimal chrome, horizontal control bar style
  if (isFloating) {
    return (
      <div className="h-full w-full overflow-hidden rounded-lg floating-panel-bg floating-border">
        {children}
      </div>
    )
  }

  function SidebarMenuBridge() {
    const { toggleSidebar } = useSidebar()

    useEffect(() => {
      if (!window.api?.onToggleSidebar) {
        return
      }

      return window.api.onToggleSidebar(() => {
        toggleSidebar()
      })
    }, [toggleSidebar])

    return null
  }

  return (
    <SidebarProvider defaultOpen={true}>
      <SidebarMenuBridge />
      <div className="relative flex h-screen w-full">
        {/* Sidebar Navigation - full height */}
        <AppSidebar
          isRecording={isRecording}
          updaterState={updaterState}
          onDownloadUpdate={startUpdateDownload}
          onInstallUpdate={installDownloadedUpdate}
        />

        {/* Main area: Titlebar + Content stacked */}
        <div className="flex flex-1 flex-col overflow-hidden rounded-tl-xl rounded-bl-xl bg-background">
          {/* Titlebar - only above content */}
          <Titlebar onOpenCommandPalette={() => setCommandOpen(true)} />
          <InsecureStorageBanner />
          <ProUpgradeBanner />

          {/* Main Content Area */}
          <SidebarInset>
            {/* Content with Route Animation */}
            <AnimatePresence mode="wait">
              <motion.main
                key={location.pathname}
                className="flex-1 overflow-auto px-6 pb-6 pt-3"
                initial="initial"
                animate="animate"
                exit="exit"
                variants={variants.slideUp}
                transition={getTransition(transitions.snappy)}
              >
                {children}
              </motion.main>
            </AnimatePresence>
          </SidebarInset>
        </div>
      </div>

      {/* Command Palette */}
      <CommandPalette
        open={commandOpen}
        onOpenChange={setCommandOpen}
        isRecording={isRecording}
        hasActiveWorkflow={hasActiveWorkflow}
        onToggleRecording={onToggleRecording}
        onSignOut={onSignOut}
      />

    </SidebarProvider>
  )
}

// Re-export components for convenience
export { AppSidebar } from './AppSidebar'
export { Titlebar } from './Titlebar'
export { CommandPalette, useCommandPalette } from './CommandPalette'
export { RecordingStatus } from './RecordingStatus'
