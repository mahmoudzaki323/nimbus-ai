import { useEffect } from 'react'
import { useChatStore } from '@/renderer/stores/chat-store'

export function useChatStreamListener() {
  useEffect(() => {
    const unsubChunk = window.api.chat.onStreamChunk((data) => {
      useChatStore.getState()._handleStreamChunk(data.streamId, data.chunk)
    })

    const unsubDone = window.api.chat.onStreamDone((data) => {
      useChatStore.getState()._handleStreamDone(data.streamId, data.response)
    })

    const unsubError = window.api.chat.onStreamError((data) => {
      useChatStore.getState()._handleStreamError(data.streamId, data.error)
    })

    return () => {
      unsubChunk()
      unsubDone()
      unsubError()
    }
  }, [])
}
