import { motion } from 'framer-motion'
import { staggerContainer, staggerItem, transitions } from '@/renderer/lib/animations'

const suggestions = [
  'What tasks do I do most often?',
  'How do I submit assignments on Canvas?',
  'What apps have I been using this week?',
  'Show me my most used platforms',
]

interface ChatSuggestionsProps {
  onSelect: (suggestion: string) => void
}

export function ChatSuggestions({ onSelect }: ChatSuggestionsProps) {
  return (
    <motion.div
      variants={staggerContainer(0.06)}
      initial="initial"
      animate="animate"
      className="flex flex-wrap gap-2"
    >
      {suggestions.map((suggestion) => (
        <motion.button
          key={suggestion}
          variants={staggerItem}
          transition={transitions.snappy}
          onClick={() => onSelect(suggestion)}
          className="rounded-full border bg-card px-3.5 py-1.5 text-sm text-muted-foreground
            hover:bg-accent hover:text-accent-foreground hover:border-accent
            transition-colors duration-150
            focus:outline-none focus:ring-2 focus:ring-ring"
        >
          {suggestion}
        </motion.button>
      ))}
    </motion.div>
  )
}
