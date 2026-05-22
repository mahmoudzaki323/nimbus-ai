/**
 * OAuth 2.0 Authorization Endpoint
 *
 * GET /oauth/authorize
 *   Renders an HTML page where the user enters their Nimbus API key.
 *
 * POST /oauth/authorize
 *   Validates the API key, generates an authorization code, and
 *   redirects back to the client's redirect_uri.
 *
 * Query params (GET): response_type, client_id, redirect_uri, state,
 *   code_challenge, code_challenge_method, scope
 */

import type { APIGatewayProxyEvent, APIGatewayProxyResult } from 'aws-lambda'
import { CORS_HEADERS } from '../../lib/response.js'
import { withLogging } from '../../lib/logger.js'
import { verifyApiKey } from '../../lib/auth.js'
import { getClient, storeAuthorizationCode } from '../../lib/oauth-store.js'

/**
 * Escape a string for safe interpolation into HTML.
 * Prevents XSS by encoding characters that have special meaning in HTML.
 */
function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

function getBaseUrl(): string {
  const stage = process.env.NODE_ENV || 'dev'
  if (stage === 'prod') return 'https://api.nimbusai.cloud'
  return `https://api.nimbusai.cloud/${stage}`
}

/**
 * Render the authorization HTML page.
 */
function renderAuthPage(params: {
  clientId: string
  redirectUri: string
  state: string
  codeChallenge: string
  codeChallengeMethod: string
  scope: string
  error?: string
}): string {
  const baseUrl = getBaseUrl()
  const errorHtml = params.error
    ? `<div style="background:#2d1b1b;border:1px solid #5c2b2b;border-radius:8px;padding:12px 16px;margin-bottom:16px;color:#ff6b6b;font-size:14px;">${escapeHtml(params.error)}</div>`
    : ''

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Authorize Nimbus</title>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      background: #0a0a0a;
      color: #e5e5e5;
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .card {
      background: #1a1a1a;
      border: 1px solid #333;
      border-radius: 16px;
      padding: 40px;
      max-width: 440px;
      width: 100%;
      margin: 20px;
    }
    .logo {
      font-size: 24px;
      font-weight: 700;
      margin-bottom: 8px;
    }
    .subtitle {
      color: #888;
      font-size: 14px;
      margin-bottom: 32px;
    }
    label {
      display: block;
      font-size: 14px;
      font-weight: 500;
      margin-bottom: 8px;
      color: #ccc;
    }
    input[type="text"] {
      width: 100%;
      padding: 12px 16px;
      background: #0a0a0a;
      border: 1px solid #333;
      border-radius: 8px;
      color: #e5e5e5;
      font-size: 14px;
      font-family: monospace;
      outline: none;
      transition: border-color 0.2s;
    }
    input[type="text"]:focus { border-color: #666; }
    input[type="text"]::placeholder { color: #555; }
    .hint {
      color: #666;
      font-size: 12px;
      margin-top: 8px;
      margin-bottom: 24px;
    }
    button {
      width: 100%;
      padding: 12px;
      background: #fff;
      color: #000;
      border: none;
      border-radius: 8px;
      font-size: 14px;
      font-weight: 600;
      cursor: pointer;
      transition: opacity 0.2s;
    }
    button:hover { opacity: 0.9; }
    button:disabled { opacity: 0.5; cursor: not-allowed; }
    .cancel {
      display: block;
      text-align: center;
      margin-top: 16px;
      color: #666;
      text-decoration: none;
      font-size: 13px;
    }
    .cancel:hover { color: #888; }
  </style>
</head>
<body>
  <div class="card">
    <div class="logo">Nimbus</div>
    <div class="subtitle">Connect your AI assistant to your workflow memory</div>
    ${errorHtml}
    <form method="POST" action="${escapeHtml(baseUrl)}/oauth/authorize" id="authForm">
      <input type="hidden" name="client_id" value="${escapeHtml(params.clientId)}">
      <input type="hidden" name="redirect_uri" value="${escapeHtml(params.redirectUri)}">
      <input type="hidden" name="state" value="${escapeHtml(params.state)}">
      <input type="hidden" name="code_challenge" value="${escapeHtml(params.codeChallenge)}">
      <input type="hidden" name="code_challenge_method" value="${escapeHtml(params.codeChallengeMethod)}">
      <input type="hidden" name="scope" value="${escapeHtml(params.scope)}">
      <label for="api_key">Nimbus API Key</label>
      <input type="text" id="api_key" name="api_key" placeholder="nimbus_..." autocomplete="off" required>
      <div class="hint">Find this in the Nimbus app: Settings &rarr; Account &rarr; MCP API Key</div>
      <button type="submit" id="submitBtn">Authorize</button>
    </form>
    <a href="${escapeHtml(params.redirectUri)}?error=access_denied&amp;state=${escapeHtml(encodeURIComponent(params.state))}" class="cancel">Cancel</a>
  </div>
  <script>
    document.getElementById('authForm').addEventListener('submit', function() {
      document.getElementById('submitBtn').disabled = true;
      document.getElementById('submitBtn').textContent = 'Authorizing...';
    });
  </script>
</body>
</html>`
}

async function authorizeHandler(
  event: APIGatewayProxyEvent,
): Promise<APIGatewayProxyResult> {
  if (event.httpMethod === 'OPTIONS') {
    return { statusCode: 200, headers: CORS_HEADERS, body: '' }
  }

  // ===================== GET: Render auth page =====================
  if (event.httpMethod === 'GET') {
    const q = event.queryStringParameters || {}
    const clientId = q.client_id || ''
    const redirectUri = q.redirect_uri || ''
    const state = q.state || ''
    const codeChallenge = q.code_challenge || ''
    const codeChallengeMethod = q.code_challenge_method || 'S256'
    const scope = q.scope || 'mcp'

    if (!clientId || !redirectUri) {
      return {
        statusCode: 400,
        headers: { 'Content-Type': 'text/html' },
        body: '<h1>Bad Request</h1><p>Missing client_id or redirect_uri</p>',
      }
    }

    // Validate client exists and redirect_uri is registered
    const client = await getClient(clientId)
    if (!client) {
      return {
        statusCode: 400,
        headers: { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' },
        body: '<h1>Invalid Client</h1><p>The client_id is not recognized. Please restart the authorization flow.</p>',
      }
    }

    if (!client.redirectUris.includes(redirectUri)) {
      return {
        statusCode: 400,
        headers: { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' },
        body: '<h1>Invalid Redirect URI</h1><p>The redirect_uri is not registered for this client. Authorization cannot proceed.</p>',
      }
    }

    // PKCE is mandatory — reject requests without code_challenge
    if (!codeChallenge) {
      return {
        statusCode: 400,
        headers: { 'Content-Type': 'text/html' },
        body: '<h1>Bad Request</h1><p>Missing code_challenge. PKCE is required.</p>',
      }
    }

    // Only S256 is accepted — reject plain method
    if (codeChallengeMethod !== 'S256') {
      return {
        statusCode: 400,
        headers: { 'Content-Type': 'text/html' },
        body: '<h1>Bad Request</h1><p>Unsupported code_challenge_method. Only S256 is allowed.</p>',
      }
    }

    return {
      statusCode: 200,
      headers: { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' },
      body: renderAuthPage({ clientId, redirectUri, state, codeChallenge, codeChallengeMethod, scope }),
    }
  }

  // ===================== POST: Validate API key + issue code =====================
  if (event.httpMethod === 'POST') {
    // Parse form body (application/x-www-form-urlencoded)
    const params = new URLSearchParams(event.body || '')
    const apiKey = params.get('api_key') || ''
    const clientId = params.get('client_id') || ''
    const redirectUri = params.get('redirect_uri') || ''
    const state = params.get('state') || ''
    const codeChallenge = params.get('code_challenge') || ''
    const codeChallengeMethod = params.get('code_challenge_method') || 'S256'
    const scope = params.get('scope') || 'mcp'

    if (!clientId || !redirectUri) {
      return {
        statusCode: 400,
        headers: { 'Content-Type': 'text/html' },
        body: '<h1>Bad Request</h1><p>Missing required parameters</p>',
      }
    }

    // PKCE is mandatory — reject requests without code_challenge
    if (!codeChallenge) {
      return {
        statusCode: 200,
        headers: { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' },
        body: renderAuthPage({
          clientId, redirectUri, state, codeChallenge, codeChallengeMethod, scope,
          error: 'Missing code_challenge. PKCE is required.',
        }),
      }
    }

    // Only S256 is accepted — reject plain method
    if (codeChallengeMethod !== 'S256') {
      return {
        statusCode: 200,
        headers: { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' },
        body: renderAuthPage({
          clientId, redirectUri, state, codeChallenge, codeChallengeMethod, scope,
          error: 'Unsupported code_challenge_method. Only S256 is allowed.',
        }),
      }
    }

    // Validate client exists
    const client = await getClient(clientId)
    if (!client) {
      return {
        statusCode: 400,
        headers: { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' },
        body: '<h1>Invalid Client</h1><p>The client_id is not recognized. Please restart the authorization flow.</p>',
      }
    }

    // Validate redirect_uri is registered for this client
    if (!client.redirectUris.includes(redirectUri)) {
      return {
        statusCode: 400,
        headers: { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' },
        body: '<h1>Invalid Redirect URI</h1><p>The redirect_uri is not registered for this client. Authorization cannot proceed.</p>',
      }
    }

    // Validate API key
    let authContext
    try {
      authContext = await verifyApiKey(apiKey || undefined)
    } catch {
      return {
        statusCode: 200,
        headers: { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' },
        body: renderAuthPage({
          clientId, redirectUri, state, codeChallenge, codeChallengeMethod, scope,
          error: 'Invalid API key. Please check your key and try again.',
        }),
      }
    }

    // Generate authorization code
    const code = await storeAuthorizationCode({
      userId: authContext.userId,
      email: authContext.email,
      apiKeyName: authContext.apiKeyName,
      clientId,
      redirectUri,
      codeChallenge,
      codeChallengeMethod,
      scope,
    })

    // Redirect back to client
    const redirectUrl = new URL(redirectUri)
    redirectUrl.searchParams.set('code', code)
    if (state) redirectUrl.searchParams.set('state', state)

    return {
      statusCode: 302,
      headers: {
        Location: redirectUrl.toString(),
        'Cache-Control': 'no-store',
      },
      body: '',
    }
  }

  return {
    statusCode: 405,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ error: 'method_not_allowed' }),
  }
}

export const handler = withLogging(authorizeHandler, 'oauthAuthorize')
