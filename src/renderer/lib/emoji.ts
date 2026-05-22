type SegmenterCtor = new (
  locales?: string | string[],
  options?: { granularity?: 'grapheme' | 'word' | 'sentence' }
) => {
  segment(input: string): Iterable<{ segment: string }>
}

const Segmenter = (Intl as unknown as { Segmenter?: SegmenterCtor }).Segmenter

const graphemeSegmenter =
  typeof Intl !== 'undefined' && Segmenter
    ? new Segmenter(undefined, { granularity: 'grapheme' })
    : null

const emojiComponentRegex = /[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}]/u
const legacyEmojiRegex = /^(\p{Extended_Pictographic}\uFE0F?)/u

export function extractLeadingEmoji(input: string): { emoji?: string; text: string } {
  const trimmed = input.trim()
  if (!trimmed) return { text: '' }

  if (graphemeSegmenter) {
    const iterator = graphemeSegmenter.segment(trimmed)[Symbol.iterator]()
    const first = iterator.next()
    if (!first.done) {
      const grapheme = first.value.segment
      if (emojiComponentRegex.test(grapheme)) {
        return {
          emoji: grapheme,
          text: trimmed.slice(grapheme.length).trim(),
        }
      }
    }
  }

  const legacyMatch = trimmed.match(legacyEmojiRegex)
  if (!legacyMatch) return { text: trimmed }

  const legacyEmoji = legacyMatch[1]
  return {
    emoji: legacyEmoji,
    text: trimmed.slice(legacyEmoji.length).trim(),
  }
}
