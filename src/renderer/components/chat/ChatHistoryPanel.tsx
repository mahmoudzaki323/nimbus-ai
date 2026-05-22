import { forwardRef, useCallback, useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { X, Trash2, MessageSquare, AlertTriangle } from 'lucide-react'
import { formatDistanceToNow } from 'date-fns'
import { Button } from '@/renderer/components/ui/button'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/renderer/components/ui/alert-dialog'
import { cn } from '@/renderer/lib/utils'
import { transitions } from '@/renderer/lib/animations'
import { useChatStore } from '@/renderer/stores/chat-store'
import type { ChatSession } from '@/renderer/stores/chat-store'

// ============================================================================
// Delete Confirmation Dialog
// ============================================================================

interface DeleteConfirmDialogProps {
  session: ChatSession | null
  isOpen: boolean
  onClose: () => void
  onConfirm: () => void
}

function DeleteConfirmDialog({ session, isOpen, onClose, onConfirm }: DeleteConfirmDialogProps) {
  if (!session) return null

  const messageCount = session.messages.length

  return (
    <AlertDialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent className="max-w-md">
        <AlertDialogHeader>
          <AlertDialogTitle className="flex items-center gap-2">
            <AlertTriangle className="h-5 w-5 text-destructive" />
            Delete Chat Session?
          </AlertDialogTitle>
          <AlertDialogDescription className="space-y-2">
            <p>
              Are you sure you want to delete{' '}
              <span className="font-medium text-foreground">"{session.title}"</span>?
            </p>
            <p>
              This will permanently remove {messageCount} message{messageCount !== 1 ? 's' : ''}. 
              This action cannot be undone.
            </p>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel onClick={onClose}>Cancel</AlertDialogCancel>
          <AlertDialogAction
            onClick={onConfirm}
            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
          >
            <Trash2 className="mr-2 h-4 w-4" />
            Delete
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

// ============================================================================
// Session Item Component
// ============================================================================

const SessionItem = forwardRef<HTMLDivElement, {
  session: ChatSession
  isActive: boolean
  onLoad: (id: string) => void
  onDelete: (session: ChatSession) => void
}>(function SessionItem({ session, isActive, onLoad, onDelete }, ref) {
  const messageCount = session.messages.length
  const lastMessage = session.messages[session.messages.length - 1]
  const preview = lastMessage
    ? lastMessage.content.slice(0, 80) + (lastMessage.content.length > 80 ? '...' : '')
    : ''

  return (
    <motion.div
      ref={ref}
      role="button"
      tabIndex={0}
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, x: -8 }}
      transition={transitions.snappy}
      onClick={() => onLoad(session.id)}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') onLoad(session.id) }}
      className={cn(
        'group w-full rounded-lg border px-3 py-2.5 text-left transition-colors duration-150 cursor-pointer',
        'hover:bg-accent/50',
        isActive
          ? 'border-primary/30 bg-primary/5'
          : 'border-transparent hover:border-border'
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">{session.title}</p>
          {preview && (
            <p className="mt-0.5 truncate text-xs text-muted-foreground">{preview}</p>
          )}
          <div className="mt-1 flex items-center gap-2 text-[11px] text-muted-foreground/70">
            <span>{messageCount} message{messageCount !== 1 ? 's' : ''}</span>
            <span>&middot;</span>
            <span>{formatDistanceToNow(session.updatedAt, { addSuffix: true })}</span>
          </div>
        </div>
        <Button
          variant="ghost"
          size="icon"
          className="h-6 w-6 shrink-0 opacity-0 transition-opacity group-hover:opacity-100"
          onClick={(e) => {
            e.stopPropagation()
            onDelete(session)
          }}
          aria-label={`Delete session "${session.title}"`}
        >
          <Trash2 className="h-3 w-3 text-muted-foreground hover:text-destructive" />
        </Button>
      </div>
    </motion.div>
  )
})

// ============================================================================
// Main Panel Component
// ============================================================================

export function ChatHistoryPanel() {
  const { sessions, activeSessionId, isHistoryOpen, setHistoryOpen, loadSession, deleteSession } =
    useChatStore()

  const [sessionToDelete, setSessionToDelete] = useState<ChatSession | null>(null)
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false)

  const handleLoad = useCallback(
    (id: string) => {
      loadSession(id)
    },
    [loadSession]
  )

  const handleDeleteClick = useCallback((session: ChatSession) => {
    setSessionToDelete(session)
    setIsDeleteDialogOpen(true)
  }, [])

  const handleDeleteConfirm = useCallback(() => {
    if (sessionToDelete) {
      deleteSession(sessionToDelete.id)
    }
    setIsDeleteDialogOpen(false)
    setSessionToDelete(null)
  }, [sessionToDelete, deleteSession])

  const handleDeleteCancel = useCallback(() => {
    setIsDeleteDialogOpen(false)
    setSessionToDelete(null)
  }, [])

  // Handle keyboard shortcut (Escape to close panel)
  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === 'Escape' && isHistoryOpen && !isDeleteDialogOpen) {
        setHistoryOpen(false)
      }
    },
    [isHistoryOpen, isDeleteDialogOpen, setHistoryOpen]
  )

  return (
    <AnimatePresence>
      {isHistoryOpen && (
        <>
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={transitions.fade}
            className="absolute inset-0 z-10 bg-background/60 backdrop-blur-sm"
            onClick={() => setHistoryOpen(false)}
          />

          {/* Panel */}
          <motion.div
            initial={{ opacity: 0, x: -16 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -16 }}
            transition={transitions.snappy}
            className="absolute inset-y-0 left-0 z-20 flex w-72 flex-col border-r bg-background"
            onKeyDown={handleKeyDown}
            tabIndex={-1}
          >
            {/* Panel header */}
            <div className="flex items-center justify-between border-b px-4 py-3">
              <h2 className="text-sm font-semibold">Chat History</h2>
              <Button
                variant="ghost"
                size="icon"
                className="h-7 w-7"
                onClick={() => setHistoryOpen(false)}
                aria-label="Close chat history"
              >
                <X className="h-3.5 w-3.5" />
              </Button>
            </div>

            {/* Session list */}
            <div className="flex-1 overflow-y-auto p-2">
              {sessions.length === 0 ? (
                <div className="flex flex-col items-center justify-center px-4 py-12 text-center">
                  <div className="flex h-10 w-10 items-center justify-center rounded-full bg-muted/50">
                    <MessageSquare className="h-4 w-4 text-muted-foreground/60" />
                  </div>
                  <p className="mt-3 text-sm text-muted-foreground">No past chats yet</p>
                  <p className="mt-0.5 text-xs text-muted-foreground/60">
                    Your conversations will appear here
                  </p>
                </div>
              ) : (
                <div className="space-y-1">
                  <AnimatePresence mode="popLayout">
                    {sessions.map((session) => (
                      <SessionItem
                        key={session.id}
                        session={session}
                        isActive={session.id === activeSessionId}
                        onLoad={handleLoad}
                        onDelete={handleDeleteClick}
                      />
                    ))}
                  </AnimatePresence>
                </div>
              )}
            </div>

            {/* Storage indicator */}
            {sessions.length > 0 && (
              <div className="border-t px-4 py-2">
                <p className="text-[11px] text-muted-foreground">
                  {sessions.length} session{sessions.length !== 1 ? 's' : ''} saved
                  {sessions.length >= 90 && ' (approaching limit)'}
                </p>
              </div>
            )}
          </motion.div>

          {/* Delete Confirmation Dialog */}
          <DeleteConfirmDialog
            session={sessionToDelete}
            isOpen={isDeleteDialogOpen}
            onClose={handleDeleteCancel}
            onConfirm={handleDeleteConfirm}
          />
        </>
      )}
    </AnimatePresence>
  )
}
