import { useMemo } from 'react'
import { ChevronLeft } from 'lucide-react'
import { Button } from '@/renderer/components/ui/button'
import { cn } from '@/renderer/lib/utils'

interface PaginationProps {
  currentPage: number
  totalPages: number
  onPageChange: (page: number) => void
  isLoading: boolean
}

export function Pagination({
  currentPage,
  totalPages,
  onPageChange,
  isLoading,
}: PaginationProps) {
  const pages = useMemo(() => {
    const items: (number | string)[] = []
    const maxVisible = 5

    if (totalPages <= maxVisible) {
      for (let i = 1; i <= totalPages; i++) {
        items.push(i)
      }
    } else {
      items.push(1)
      if (currentPage > 3) items.push('...')

      const start = Math.max(2, currentPage - 1)
      const end = Math.min(totalPages - 1, currentPage + 1)

      for (let i = start; i <= end; i++) {
        if (!items.includes(i)) items.push(i)
      }

      if (currentPage < totalPages - 2) items.push('...')
      if (!items.includes(totalPages)) items.push(totalPages)
    }

    return items
  }, [currentPage, totalPages])

  if (totalPages <= 1) return null

  return (
    <div className="flex items-center justify-center gap-2 py-4">
      <Button
        variant="secondary"
        size="icon"
        onClick={() => onPageChange(currentPage - 1)}
        disabled={currentPage === 1 || isLoading}
        className="h-7 w-7 rounded-lg border-0 bg-card/60 text-foreground shadow-sm hover:bg-card/80"
      >
        <ChevronLeft className="h-3.5 w-3.5" />
      </Button>

      <div className="flex items-center gap-1">
        {pages.map((page, index) => (
          page === '...' ? (
            <span key={`ellipsis-${index}`} className="px-2 text-xs text-muted-foreground">...</span>
          ) : (
            <Button
              key={page}
              variant="secondary"
              size="sm"
              onClick={() => onPageChange(page as number)}
              disabled={isLoading}
              className={cn(
                'h-7 min-w-[28px] px-2 text-xs font-medium rounded-lg border-0 shadow-sm',
                currentPage === page
                  ? 'bg-primary text-primary-foreground hover:bg-primary/90'
                  : 'bg-card/60 text-foreground hover:bg-card/80'
              )}
            >
              {page}
            </Button>
          )
        ))}
      </div>

      <Button
        variant="secondary"
        size="icon"
        onClick={() => onPageChange(currentPage + 1)}
        disabled={currentPage === totalPages || isLoading}
        className="h-7 w-7 rounded-lg border-0 bg-card/60 text-foreground shadow-sm hover:bg-card/80"
      >
        <ChevronLeft className="h-3.5 w-3.5 rotate-180" />
      </Button>
    </div>
  )
}
