/**
 * MarkdownContent Component
 * Renders simple markdown content with headings, lists, bold, and paragraphs.
 * Extracted from WorkflowOverview for reuse across the app.
 */

/** Render inline formatting: **bold** */
export function InlineFormatted({ text }: { text: string }) {
  const parts = text.split(/(\*\*[^*]+\*\*)/)
  return (
    <>
      {parts.map((part, i) => {
        if (part.startsWith('**') && part.endsWith('**')) {
          return (
            <span key={i} className="font-semibold text-foreground">
              {part.slice(2, -2)}
            </span>
          )
        }
        return <span key={i}>{part}</span>
      })}
    </>
  )
}

/** Render markdown content with headings, lists, bold, and paragraphs */
export function MarkdownContent({ content, className }: { content: string; className?: string }) {
  const lines = content.split('\n')
  const elements: React.ReactNode[] = []
  let i = 0

  while (i < lines.length) {
    const line = lines[i]
    const trimmed = line.trim()

    // Skip empty lines
    if (!trimmed) {
      i++
      continue
    }

    // Headings (check longer prefixes first)
    const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/)
    if (headingMatch) {
      const level = headingMatch[1].length
      const text = headingMatch[2]
      const headingStyles: Record<number, string> = {
        1: 'text-sm font-semibold text-foreground mt-3 mb-1.5 first:mt-0',
        2: 'text-xs font-semibold text-foreground mt-3 mb-1 first:mt-0',
        3: 'text-xs font-semibold text-foreground mt-3 mb-1 first:mt-0',
        4: 'text-xs font-semibold text-foreground/80 mt-2 mb-1 first:mt-0',
      }
      const Tag = `h${level}` as keyof JSX.IntrinsicElements
      elements.push(
        <Tag key={i} className={headingStyles[level]}>
          <InlineFormatted text={text} />
        </Tag>
      )
      i++
      continue
    }

    // List items (*, -, or numbered)
    if (/^[*\-•]\s+/.test(trimmed) || /^\d+\.\s+/.test(trimmed)) {
      const listItems: { key: number; text: string }[] = []
      while (i < lines.length) {
        const lt = lines[i].trim()
        if (/^[*\-•]\s+/.test(lt)) {
          listItems.push({ key: i, text: lt.replace(/^[*\-•]\s+/, '') })
          i++
        } else if (/^\d+\.\s+/.test(lt)) {
          listItems.push({ key: i, text: lt.replace(/^\d+\.\s+/, '') })
          i++
        } else {
          break
        }
      }
      elements.push(
        <ul key={`list-${listItems[0].key}`} className="space-y-0.5 pl-2">
          {listItems.map((item) => (
            <li key={item.key} className="flex gap-1.5 text-xs leading-relaxed">
              <span className="text-muted-foreground mt-px shrink-0">•</span>
              <span><InlineFormatted text={item.text} /></span>
            </li>
          ))}
        </ul>
      )
      continue
    }

    // Regular paragraph
    elements.push(
      <p key={i} className="text-xs leading-relaxed">
        <InlineFormatted text={trimmed} />
      </p>
    )
    i++
  }

  return <div className={className ?? 'space-y-1'}>{elements}</div>
}
