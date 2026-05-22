/**
 * DangerZone Component
 * Destructive actions like delete account, with confirmation dialogs
 *
 * Per task15-order3.md specification
 */

import { useState } from 'react'
import { Trash2, AlertTriangle } from 'lucide-react'
import { Button } from '@/renderer/components/ui/button'
import { Input } from '@/renderer/components/ui/input'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/renderer/components/ui/card'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/renderer/components/ui/alert-dialog'
import { toast } from 'sonner'

interface DangerZoneProps {
  userEmail?: string
}

export function DangerZone({ userEmail }: DangerZoneProps) {
  const [deleteConfirmation, setDeleteConfirmation] = useState('')
  const [isDeleting, setIsDeleting] = useState(false)
  const [deleteWorkflowsConfirmation, setDeleteWorkflowsConfirmation] = useState('')
  const [isDeletingWorkflows, setIsDeletingWorkflows] = useState(false)
  const deleteAllPhrase = 'delete all workflows'
  const isDeleteAllPhraseMatch =
    deleteWorkflowsConfirmation.trim().toLowerCase() === deleteAllPhrase

  const handleDeleteAllWorkflows = async () => {
    if (!isDeleteAllPhraseMatch) return

    setIsDeletingWorkflows(true)
    try {
      if (window.api?.storage?.deleteAllWorkflows) {
        const result = await window.api.storage.deleteAllWorkflows()
        if (!result.success) {
          throw new Error(result.error ?? 'Unknown error')
        }

        toast.success(
          `Deleted ${result.deletedCount ?? 0} workflow${result.deletedCount === 1 ? '' : 's'}`
        )
      } else {
        throw new Error('Workflow deletion API is unavailable')
      }
      setDeleteWorkflowsConfirmation('')
    } catch (error) {
      console.error('Failed to delete workflows:', error)
      toast.error('Failed to delete workflows')
    } finally {
      setIsDeletingWorkflows(false)
    }
  }

  const handleDeleteAccount = async () => {
    if (deleteConfirmation !== 'DELETE') return

    setIsDeleting(true)
    try {
      // In production, this would call the backend to delete the account
      await new Promise((resolve) => setTimeout(resolve, 1000))
      toast.success('Account deletion requested')
      // Would trigger sign out and redirect
    } catch {
      toast.error('Failed to delete account')
    } finally {
      setIsDeleting(false)
      setDeleteConfirmation('')
    }
  }

  return (
    <Card className="border-destructive/50">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-destructive">
          <AlertTriangle className="h-5 w-5" />
          Danger Zone
        </CardTitle>
        <CardDescription>
          Irreversible and destructive actions. Please be careful.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        {/* Delete All Workflows */}
        <div className="flex items-center justify-between">
          <div className="space-y-0.5">
            <p className="text-sm font-medium">Delete All Workflows</p>
            <p className="text-sm text-muted-foreground">
              Permanently delete all recorded workflows. This action cannot be undone.
            </p>
          </div>
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button variant="destructive" className="w-44">
                <Trash2 className="mr-2 h-4 w-4" />
                Delete Workflows
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Delete All Workflows?</AlertDialogTitle>
                <AlertDialogDescription>
                  This will permanently delete all recorded workflows. This action cannot be undone.
                </AlertDialogDescription>
                <div className="space-y-2">
                  <p className="text-sm text-muted-foreground">
                    Type <strong>{deleteAllPhrase}</strong> to confirm:
                  </p>
                  <Input
                    value={deleteWorkflowsConfirmation}
                    onChange={(e) => setDeleteWorkflowsConfirmation(e.target.value)}
                    placeholder={deleteAllPhrase}
                    className="font-mono"
                  />
                </div>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel onClick={() => setDeleteWorkflowsConfirmation('')}>
                  Cancel
                </AlertDialogCancel>
                <AlertDialogAction
                  onClick={handleDeleteAllWorkflows}
                  disabled={!isDeleteAllPhraseMatch || isDeletingWorkflows}
                  className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                >
                  {isDeletingWorkflows ? 'Deleting...' : 'Delete All Workflows'}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>

        {/* Delete Account */}
        <div className="flex items-center justify-between border-t border-border pt-6">
          <div className="space-y-0.5">
            <p className="text-sm font-medium">Delete Account</p>
            <p className="text-sm text-muted-foreground">
              Permanently delete your account and all associated data
            </p>
          </div>
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button variant="destructive" className="w-44">
                <Trash2 className="mr-2 h-4 w-4" />
                Delete Account
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Delete Your Account?</AlertDialogTitle>
                <AlertDialogDescription>
                  This will permanently delete your account, all your captured data, workflows, and
                  settings. This action cannot be undone.
                </AlertDialogDescription>
                {userEmail && (
                  <p className="text-sm text-muted-foreground">
                    Account: <strong>{userEmail}</strong>
                  </p>
                )}
                <div className="space-y-2">
                  <p className="text-sm text-muted-foreground">
                    Type <strong>DELETE</strong> to confirm:
                  </p>
                  <Input
                    value={deleteConfirmation}
                    onChange={(e) => setDeleteConfirmation(e.target.value)}
                    placeholder="Type DELETE to confirm"
                    className="font-mono"
                  />
                </div>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel onClick={() => setDeleteConfirmation('')}>
                  Cancel
                </AlertDialogCancel>
                <AlertDialogAction
                  onClick={handleDeleteAccount}
                  disabled={deleteConfirmation !== 'DELETE' || isDeleting}
                  className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                >
                  {isDeleting ? 'Deleting...' : 'Delete Account'}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      </CardContent>
    </Card>
  )
}
