import { useEffect, useState } from 'react'
import { Routes, Route, Navigate, useNavigate } from 'react-router-dom'
import { useAuthStore, setupAuthStateListener } from '@/renderer/stores/auth-store'
import { useOnboardingStore } from '@/renderer/stores/onboarding-store'
import { useSettingsStore } from '@/renderer/stores/settings-store'
import { useWorkflowStore } from '@/renderer/stores/workflow-store'
import { useGlassMode } from '@/renderer/hooks/useGlassMode'
import { useTheme } from '@/renderer/hooks/useTheme'
import {
  LoginForm,
  RegisterForm,
  VerifyEmailForm,
  ForgotPasswordForm,
  ResetPasswordForm,
  ProtectedRoute,
  PublicRoute,
} from '@/renderer/components/auth'
import { AppLayout } from '@/renderer/components/layout'
import { DashboardPage } from '@/renderer/components/dashboard'
import { TasksPage } from '@/renderer/components/tasks'
import { ChatPage } from '@/renderer/components/chat'
import { QuestionsPage } from '@/renderer/components/questions'
import { FloatingPanel } from '@/renderer/components/floating'
import { IntegrationsPage, SettingsPage } from '@/renderer/pages'
import { OnboardingDialog } from '@/renderer/components/onboarding'
import { QuotaExceededDialog } from '@/renderer/components/shared/QuotaExceededDialog'
import { PermissionsCheckDialog } from '@/renderer/components/shared/PermissionsCheckDialog'
import { Toaster } from '@/renderer/components/ui/sonner'

function App(): JSX.Element {
  const navigate = useNavigate()
  const { checkAuth, user, signOut, isPasswordRecovery } = useAuthStore()

  // Initialize glass mode (applies .glass-mode class to HTML if supported)
  useGlassMode()

  // Initialize theme (applies dark/light mode based on settings)
  useTheme()

  // Check auth status on mount
  useEffect(() => {
    checkAuth()

    // Setup auth state listener
    const cleanup = setupAuthStateListener()
    return cleanup
  }, [checkAuth])

  // Force recovery flow to the reset-password route when a recovery deep link is opened.
  useEffect(() => {
    if (isPasswordRecovery) {
      navigate('/auth/reset-password')
    }
  }, [isPasswordRecovery, navigate])

  return (
    <>
    <Toaster />
    <Routes>
      {/* Auth Routes (Public) */}
      <Route
        path="/auth/login"
        element={
          <PublicRoute>
            <LoginForm />
          </PublicRoute>
        }
      />
      <Route
        path="/auth/register"
        element={
          <PublicRoute>
            <RegisterForm />
          </PublicRoute>
        }
      />
      <Route
        path="/auth/verify-email"
        element={
          <PublicRoute>
            <VerifyEmailForm />
          </PublicRoute>
        }
      />
      <Route
        path="/auth/forgot-password"
        element={
          <PublicRoute>
            <ForgotPasswordForm />
          </PublicRoute>
        }
      />
      <Route
        path="/auth/reset-password"
        element={<ResetPasswordForm />}
      />

      {/* Protected Dashboard Routes */}
      <Route
        path="/*"
        element={
          <ProtectedRoute>
            <DashboardRoutes user={user} onSignOut={signOut} />
          </ProtectedRoute>
        }
      />
    </Routes>
    </>
  )
}

// Dashboard Routes with AppLayout
interface DashboardRoutesProps {
  user: { email: string } | null
  onSignOut: () => Promise<void>
}

function DashboardRoutes({ onSignOut }: DashboardRoutesProps) {
  const [isRecording, setIsRecording] = useState(false)
  const activeWorkflow = useWorkflowStore((state) => state.activeWorkflow)

  // Migration: if onboarding was complete and they started recording in old flow, mark as started
  useEffect(() => {
    const { hasCompleted, recordingStarted } = useOnboardingStore.getState()
    const { hasEverStartedRecording, setHasEverStartedRecording } =
      useSettingsStore.getState()

    // If onboarding was complete and they started recording in old flow, mark as started
    if (hasCompleted && recordingStarted && !hasEverStartedRecording) {
      setHasEverStartedRecording(true)
    }
  }, [])

  // Listen for stale permissions after app update — re-show permissions onboarding step
  useEffect(() => {
    if (!window.api?.permissions?.onStaleAfterUpdate) return
    const unsubscribe = window.api.permissions.onStaleAfterUpdate(() => {
      useOnboardingStore.getState().reopenPermissions()
    })
    return unsubscribe
  }, [])

  // Sync recording state from main process on mount
  useEffect(() => {
    const syncRecordingState = async () => {
      try {
        if (window.api?.recording?.getStatus) {
          const status = await window.api.recording.getStatus()
          setIsRecording(status === 'recording')
        }
      } catch (error) {
        console.error('Error fetching recording status:', error)
      }
    }
    syncRecordingState()

    // Listen for recording status changes
    // Note: This assumes the IPC handler sends status updates
    // If not implemented yet, this will be a no-op
    if (window.api?.onRecordingStatusChange) {
      const unsubscribe = window.api.onRecordingStatusChange((status: string) => {
        setIsRecording(status === 'recording')
      })
      return unsubscribe
    }
  }, [])

  const handleToggleRecording = async () => {
    try {
      if (isRecording) {
        if (!window.api?.recording?.pause) return
        const result = await window.api.recording.pause()
        if (!result.success) {
          console.error('Error pausing recording:', result.error)
          return
        }
        if (!window.api?.onRecordingStatusChange) {
          setIsRecording(result.state === 'recording')
        }
        return
      }

      if (!window.api?.recording?.start) return
      const result = await window.api.recording.start()
      if (!result.success) {
        console.error('Error starting recording:', result.error)
        return
      }

      // State will be updated via onRecordingStatusChange listener if available.
      if (!window.api?.onRecordingStatusChange) {
        setIsRecording(result.state === 'recording')
      }
    } catch (error) {
      console.error('Error toggling recording:', error)
    }
  }

  const handleSignOut = async () => {
    try {
      await onSignOut()
    } catch {
      // Error handled by store
    }
  }

  return (
    <>
      {/* Onboarding dialog - shows for first-time users */}
      <OnboardingDialog />

      {/* Permissions check - shown on app start if permissions are missing (post-onboarding) */}
      <PermissionsCheckDialog />

      {/* Quota exceeded dialog - blocks recording when AI limit reached */}
      <QuotaExceededDialog />

      {/* Main app layout */}
      <AppLayout
        isRecording={isRecording}
        hasActiveWorkflow={!!activeWorkflow}
        onToggleRecording={handleToggleRecording}
        onSignOut={handleSignOut}
      >
        <Routes>
          <Route path="/" element={<DashboardPage />} />
          <Route path="/timeline" element={<Navigate to="/workflows" replace />} />
          <Route path="/workflows" element={<TasksPage />} />
          <Route path="/tasks" element={<TasksPage />} />
          <Route path="/chat" element={<ChatPage />} />
          <Route path="/search" element={<Navigate to="/chat" replace />} />
          <Route path="/questions" element={<QuestionsPage />} />
          <Route path="/integrations" element={<IntegrationsPage />} />
          <Route path="/floating" element={<FloatingPanel />} />
          <Route path="/settings" element={<SettingsPage />} />
        </Routes>
      </AppLayout>
    </>
  )
}

export default App
