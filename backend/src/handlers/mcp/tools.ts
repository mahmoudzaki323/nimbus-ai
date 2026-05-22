/**
 * MCP API: Tools Manifest Handler
 *
 * GET /mcp/v1/tools
 *
 * Returns the list of available MCP tools with their schemas.
 * This follows the MCP specification for tool discovery.
 */

import type { APIGatewayProxyResult, Context } from 'aws-lambda'
import type { AuthenticatedEvent } from '../../types/api.js'
import { MCP_TOOLS } from '../../types/mcp.js'
import { withDualAuth, success, withLogging } from '../../lib/index.js'

async function toolsHandler(
  _event: AuthenticatedEvent,
  _context: Context
): Promise<APIGatewayProxyResult> {
  // Return the tools manifest
  return success(
    {
      tools: MCP_TOOLS,
      version: '1.2.1',
      server: {
        name: 'nimbus-mcp',
        description: "Nimbus MCP API - Access to user's workflow memory",
        documentation_url: 'https://docs.nimbusai.cloud/mcp',
      },
    },
    200,
    {
      requestId: _context.awsRequestId,
    }
  )
}

export const handler = withLogging(withDualAuth(toolsHandler), 'mcpTools')
