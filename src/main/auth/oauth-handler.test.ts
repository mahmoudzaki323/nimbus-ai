import { beforeEach, describe, expect, it, vi } from 'vitest'

const send = vi.fn()
const handleAuthCallbackMock = vi.fn()

let windows: Array<{
  webContents: { send: typeof send }
  isMinimized: () => boolean
  restore: () => void
  focus: () => void
}> = []

vi.mock('electron', () => ({
  BrowserWindow: {
    getAllWindows: () => windows
  },
  shell: {
    openExternal: vi.fn()
  }
}))

vi.mock('./supabase-service', () => ({
  handleAuthCallback: (...args: unknown[]) => handleAuthCallbackMock(...args)
}))

import {
  cacheOAuthStateFromAuthUrl,
  consumePendingAuthCallbackEvent,
  handleDeepLink,
  _clearPendingOAuthStatesForTests
} from './oauth-handler'

describe('oauth-handler', () => {
  beforeEach(() => {
    send.mockReset()
    handleAuthCallbackMock.mockReset()
    windows = [
      {
        webContents: { send },
        isMinimized: () => false,
        restore: () => {},
        focus: () => {}
      }
    ]

    // Drain any pending events/states from previous tests.
    while (consumePendingAuthCallbackEvent()) {
      // no-op
    }
    _clearPendingOAuthStatesForTests()
  })

  it('rejects non-auth deep links', async () => {
    const handled = await handleDeepLink('nimbus://not-auth/callback')
    expect(handled).toBe(false)
    expect(handleAuthCallbackMock).not.toHaveBeenCalled()
  })

  it('accepts OAuth callback only when state matches', async () => {
    cacheOAuthStateFromAuthUrl('https://example.com/start?state=expected-state')
    handleAuthCallbackMock.mockResolvedValue({
      flow: 'oauth',
      result: { user: { id: 'user-1' } }
    })

    const handled = await handleDeepLink(
      'nimbus://auth/callback?code=abc123&state=expected-state'
    )

    expect(handled).toBe(true)
    expect(handleAuthCallbackMock).toHaveBeenCalledTimes(1)
    expect(send).toHaveBeenCalledWith('auth:callback-event', { flow: 'oauth' })
    expect(send).toHaveBeenCalledWith('auth:state-changed', true)
  })

  it('rejects OAuth callback when state does not match', async () => {
    cacheOAuthStateFromAuthUrl('https://example.com/start?state=expected-state')
    handleAuthCallbackMock.mockResolvedValue({
      flow: 'oauth',
      result: { user: { id: 'user-1' } }
    })

    const handled = await handleDeepLink(
      'nimbus://auth/callback?code=abc123&state=wrong-state'
    )

    expect(handled).toBe(false)
    expect(handleAuthCallbackMock).not.toHaveBeenCalled()
    expect(send).toHaveBeenCalledWith(
      'auth:oauth-error',
      expect.objectContaining({ message: 'OAuth callback state mismatch' })
    )
  })

  it('does not consume a valid OAuth state when a mismatched callback arrives first', async () => {
    cacheOAuthStateFromAuthUrl('https://example.com/start?state=expected-state')
    handleAuthCallbackMock.mockResolvedValue({
      flow: 'oauth',
      result: { user: { id: 'user-1' } }
    })

    const bad = await handleDeepLink('nimbus://auth/callback?code=abc123&state=wrong-state')
    const good = await handleDeepLink('nimbus://auth/callback?code=abc123&state=expected-state')

    expect(bad).toBe(false)
    expect(good).toBe(true)
    expect(handleAuthCallbackMock).toHaveBeenCalledTimes(1)
  })

  it('queues recovery callback events without auth state broadcast', async () => {
    handleAuthCallbackMock.mockResolvedValue({
      flow: 'recovery',
      result: { user: { id: 'user-1' } }
    })

    const handled = await handleDeepLink(
      'nimbus://auth/callback#type=recovery&access_token=a&refresh_token=b'
    )

    expect(handled).toBe(true)
    expect(send).toHaveBeenCalledWith('auth:callback-event', { flow: 'recovery' })
    expect(send).not.toHaveBeenCalledWith('auth:state-changed', true)
    expect(consumePendingAuthCallbackEvent()).toEqual({ flow: 'recovery' })
  })

  it('accepts OAuth callback when no state was cached (Supabase PKCE flow)', async () => {
    // Supabase signInWithOAuth returns a URL without a client-side state param.
    // The state in the callback is generated server-side by GoTrue.  When we
    // have nothing cached, we should accept the callback and rely on PKCE /
    // server-side session validation for security.
    handleAuthCallbackMock.mockResolvedValue({
      flow: 'oauth',
      result: { user: { id: 'user-1' } }
    })

    const handled = await handleDeepLink(
      'nimbus://auth/callback?code=abc123&state=server-generated-state'
    )

    expect(handled).toBe(true)
    expect(handleAuthCallbackMock).toHaveBeenCalledTimes(1)
  })

  it('accepts signup/email-link callbacks without OAuth state', async () => {
    handleAuthCallbackMock.mockResolvedValue({
      flow: 'unknown',
      result: { user: { id: 'user-1' } }
    })

    const handled = await handleDeepLink(
      'nimbus://auth/callback?token_hash=abc123&type=signup'
    )

    expect(handled).toBe(true)
    expect(handleAuthCallbackMock).toHaveBeenCalledTimes(1)
    expect(send).toHaveBeenCalledWith('auth:callback-event', { flow: 'unknown' })
    expect(send).toHaveBeenCalledWith('auth:state-changed', true)
  })
})
