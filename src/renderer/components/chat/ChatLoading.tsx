import { useState, useEffect } from 'react'
import { NimbusLogo } from '@/renderer/components/brand/NimbusLogo'

export function ChatLoading() {
  const [dots, setDots] = useState(0)

  useEffect(() => {
    const interval = setInterval(() => {
      setDots((d) => (d + 1) % 3)
    }, 500)
    return () => clearInterval(interval)
  }, [])

  return (
    <div className="flex items-start gap-3 px-4 py-3">
      <div className="flex h-7 w-7 shrink-0 items-center justify-center">
        <NimbusLogo size={20} />
      </div>
      <div className="flex items-center pt-1.5">
        <span className="text-sm text-muted-foreground">
          Checking your nimbus library{'.'.repeat(dots + 1)}
        </span>
      </div>
    </div>
  )
}
