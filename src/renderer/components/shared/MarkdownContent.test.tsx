import { render, screen } from '@testing-library/react'
import { describe, it, expect } from 'vitest'
import { MarkdownContent, InlineFormatted } from './MarkdownContent'

describe('InlineFormatted', () => {
  it('renders plain text without formatting', () => {
    render(<InlineFormatted text="Hello world" />)
    expect(screen.getByText('Hello world')).toBeInTheDocument()
  })

  it('renders bold text with font-semibold class', () => {
    const { container } = render(<InlineFormatted text="Hello **bold** world" />)
    const bold = container.querySelector('.font-semibold')
    expect(bold).not.toBeNull()
    expect(bold!.textContent).toBe('bold')
  })

  it('renders multiple bold segments', () => {
    const { container } = render(<InlineFormatted text="**first** and **second**" />)
    const bolds = container.querySelectorAll('.font-semibold')
    expect(bolds).toHaveLength(2)
    expect(bolds[0].textContent).toBe('first')
    expect(bolds[1].textContent).toBe('second')
  })
})

describe('MarkdownContent', () => {
  it('renders a plain paragraph', () => {
    render(<MarkdownContent content="Hello world" />)
    expect(screen.getByText('Hello world')).toBeInTheDocument()
  })

  it('renders a heading', () => {
    render(<MarkdownContent content="## My Heading" />)
    expect(screen.getByText('My Heading')).toBeInTheDocument()
    // h2 tag
    const heading = screen.getByText('My Heading').closest('h2')
    expect(heading).not.toBeNull()
  })

  it('renders h1, h2, h3, h4 headings', () => {
    render(
      <MarkdownContent content={'# H1\n## H2\n### H3\n#### H4'} />
    )
    expect(screen.getByText('H1').closest('h1')).not.toBeNull()
    expect(screen.getByText('H2').closest('h2')).not.toBeNull()
    expect(screen.getByText('H3').closest('h3')).not.toBeNull()
    expect(screen.getByText('H4').closest('h4')).not.toBeNull()
  })

  it('renders unordered list items with bullet markers', () => {
    render(<MarkdownContent content={'- Item one\n- Item two\n- Item three'} />)
    expect(screen.getByText('Item one')).toBeInTheDocument()
    expect(screen.getByText('Item two')).toBeInTheDocument()
    expect(screen.getByText('Item three')).toBeInTheDocument()
  })

  it('renders list items with * marker', () => {
    render(<MarkdownContent content={'* Alpha\n* Beta'} />)
    expect(screen.getByText('Alpha')).toBeInTheDocument()
    expect(screen.getByText('Beta')).toBeInTheDocument()
  })

  it('renders numbered list items', () => {
    render(<MarkdownContent content={'1. First\n2. Second'} />)
    expect(screen.getByText('First')).toBeInTheDocument()
    expect(screen.getByText('Second')).toBeInTheDocument()
  })

  it('skips empty lines', () => {
    render(<MarkdownContent content={'Line one\n\n\nLine two'} />)
    expect(screen.getByText('Line one')).toBeInTheDocument()
    expect(screen.getByText('Line two')).toBeInTheDocument()
  })

  it('renders bold text inside a paragraph', () => {
    const { container } = render(<MarkdownContent content="Some **bold** text" />)
    const bold = container.querySelector('.font-semibold')
    expect(bold).not.toBeNull()
    expect(bold!.textContent).toBe('bold')
  })

  it('applies custom className', () => {
    const { container } = render(<MarkdownContent content="Hello" className="custom-class" />)
    expect(container.firstChild).toHaveClass('custom-class')
  })

  it('uses default className when none provided', () => {
    const { container } = render(<MarkdownContent content="Hello" />)
    expect(container.firstChild).toHaveClass('space-y-1')
  })

  it('renders bold text inside list items', () => {
    const { container } = render(<MarkdownContent content="- **Bold** item" />)
    const bold = container.querySelector('.font-semibold')
    expect(bold).not.toBeNull()
    expect(bold!.textContent).toBe('Bold')
  })

  it('renders bold text inside headings', () => {
    const { container } = render(<MarkdownContent content="## **Bold** heading" />)
    const bold = container.querySelector('h2 .font-semibold')
    expect(bold).not.toBeNull()
    expect(bold!.textContent).toBe('Bold')
  })
})
