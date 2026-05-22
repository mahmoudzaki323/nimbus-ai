import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useHotkeys } from 'react-hotkeys-hook'
import {
  LayoutDashboard,
  ListTodo,
  Search,
  Settings,
  Pause,
  Play,
  LogOut,
} from 'lucide-react'
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  CommandShortcut,
} from '@/renderer/components/ui/command'

interface CommandPaletteProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  isRecording?: boolean
  hasActiveWorkflow?: boolean
  onToggleRecording?: () => void
  onSignOut?: () => void
}

/**
 * Command palette component with keyboard navigation
 * Per Product_spec.md Section 9.5
 *
 * Features:
 * - Navigation commands (Dashboard, Workflows, Search, Settings)
 * - Action commands (Pause/Resume Recording, Sign Out)
 * - Search functionality
 * - Keyboard navigation
 */
export function CommandPalette({
  open,
  onOpenChange,
  isRecording = true,
  hasActiveWorkflow = false,
  onToggleRecording,
  onSignOut,
}: CommandPaletteProps) {
  const navigate = useNavigate()
  const [search, setSearch] = useState('')

  // Close command palette on navigation
  const handleNavigate = useCallback(
    (path: string) => {
      navigate(path)
      onOpenChange(false)
    },
    [navigate, onOpenChange]
  )

  // Handle toggle recording
  const handleToggleRecording = useCallback(() => {
    onToggleRecording?.()
    onOpenChange(false)
  }, [onToggleRecording, onOpenChange])

  // Handle sign out
  const handleSignOut = useCallback(() => {
    onSignOut?.()
    onOpenChange(false)
  }, [onSignOut, onOpenChange])

  // Reset search when dialog closes
  useEffect(() => {
    if (!open) {
      setSearch('')
    }
  }, [open])

  return (
    <CommandDialog open={open} onOpenChange={onOpenChange}>
      <CommandInput
        placeholder="Type a command or search..."
        value={search}
        onValueChange={setSearch}
      />
      <CommandList>
        <CommandEmpty>No results found.</CommandEmpty>

        {/* Navigation Commands */}
        <CommandGroup heading="Navigation">
          <CommandItem onSelect={() => handleNavigate('/')}>
            <LayoutDashboard className="mr-2 h-4 w-4" />
            <span>Dashboard</span>
            <CommandShortcut>⌘1</CommandShortcut>
          </CommandItem>
          <CommandItem onSelect={() => handleNavigate('/workflows')}>
            <ListTodo className="mr-2 h-4 w-4" />
            <span>Workflows</span>
            <CommandShortcut>⌘2</CommandShortcut>
          </CommandItem>
          <CommandItem onSelect={() => handleNavigate('/search')}>
            <Search className="mr-2 h-4 w-4" />
            <span>Search</span>
            <CommandShortcut>⌘3</CommandShortcut>
          </CommandItem>
          <CommandItem onSelect={() => handleNavigate('/settings')}>
            <Settings className="mr-2 h-4 w-4" />
            <span>Settings</span>
            <CommandShortcut>⌘,</CommandShortcut>
          </CommandItem>
        </CommandGroup>

        <CommandSeparator />

        {/* Action Commands */}
        <CommandGroup heading="Actions">
          <CommandItem onSelect={handleToggleRecording}>
            {isRecording ? (
              <>
                <Pause className="mr-2 h-4 w-4" />
                <span>Pause Recording</span>
              </>
            ) : (
              <>
                <Play className="mr-2 h-4 w-4" />
                <span>{hasActiveWorkflow ? 'Resume Recording' : 'Start Recording'}</span>
              </>
            )}
            <CommandShortcut>⌘⇧R</CommandShortcut>
          </CommandItem>
          <CommandItem onSelect={handleSignOut}>
            <LogOut className="mr-2 h-4 w-4" />
            <span>Sign Out</span>
          </CommandItem>
        </CommandGroup>
      </CommandList>
    </CommandDialog>
  )
}

/**
 * Hook to manage command palette state and global keyboard shortcuts
 * Per Product_spec.md Section 9.15
 */
export function useCommandPalette(options: { enabled?: boolean } = {}) {
  const [open, setOpen] = useState(false)
  const navigate = useNavigate()
  const { enabled = true } = options

  // Open command palette with Cmd+K
  useHotkeys('meta+k', () => setOpen(true), { preventDefault: true, enabled })

  // Close command palette with Escape (handled by dialog, but adding for safety)
  useHotkeys('escape', () => setOpen(false), { enabled: enabled && open })

  // Navigation shortcuts
  useHotkeys('meta+1', () => navigate('/'), { preventDefault: true, enabled, enableOnFormTags: true })
  useHotkeys('meta+2', () => navigate('/workflows'), { preventDefault: true, enabled, enableOnFormTags: true })
  useHotkeys('meta+3', () => navigate('/search'), { preventDefault: true, enabled, enableOnFormTags: true })
  useHotkeys('meta+comma', () => navigate('/settings'), { preventDefault: true, enabled, enableOnFormTags: true })

  // History navigation
  useHotkeys('meta+[', () => window.history.back(), { preventDefault: true, enabled })
  useHotkeys('meta+]', () => window.history.forward(), { preventDefault: true, enabled })

  return {
    open,
    setOpen,
  }
}
