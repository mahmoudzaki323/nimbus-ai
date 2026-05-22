import { motion } from 'framer-motion'
import { Sparkles } from 'lucide-react'
import { variants, transitions } from '@/renderer/lib/animations'
import { NimbusLogo } from '@/renderer/components/brand/NimbusLogo'
import { Button } from '@/renderer/components/ui/button'

interface ChatEmptyProps {
  onSuggestedPrompt?: (prompt: string) => void
}

export function ChatEmpty({ onSuggestedPrompt }: ChatEmptyProps) {
  const suggestedPrompt = "tell me about my workflows"

  return (
    <motion.div
      variants={variants.fadeIn}
      initial="initial"
      animate="animate"
      transition={transitions.fade}
      className="flex flex-1 flex-col items-center justify-center px-6"
    >
      <div className="max-w-md text-center space-y-6">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-primary/10">
          <NimbusLogo size={24} className="text-primary" />
        </div>

        <div className="space-y-2">
          <h2 className="text-lg font-semibold">Ask about your workflows</h2>
          <p className="text-sm text-muted-foreground leading-relaxed">
            Ask me anything about your recorded workflows, tasks, and platforms.
            I can help you find patterns, recall steps, and navigate your history.
          </p>
        </div>

        <div className="flex flex-col items-center gap-2">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            Suggested prompt
          </p>
          <Button
            variant="outline"
            size="sm"
            onClick={() => onSuggestedPrompt?.(suggestedPrompt)}
            className="gap-2 text-sm font-normal hover:bg-accent"
          >
            <Sparkles className="h-3.5 w-3.5 text-primary" />
            {suggestedPrompt}
          </Button>
        </div>
      </div>
    </motion.div>
  )
}
