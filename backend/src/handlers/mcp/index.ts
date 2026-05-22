/**
 * MCP API Handlers
 *
 * Exports all MCP API Lambda handlers for the Model Context Protocol.
 * Base path: /mcp/v1
 *
 * 8-tool API:
 * - nimbus_search_tasks: Search task patterns by query
 * - nimbus_get_task: Get full task details with executions
 * - nimbus_search_workflows: Search workflows by query
 * - nimbus_get_workflow: Get high-level task breakdown for a workflow
 * - nimbus_search_platforms: Search platforms by query
 * - nimbus_ask_user: Queue a question for the user
 * - nimbus_get_question_status: Poll for user's answer
 * - nimbus_add_task_note: Leave a note on a task for future agents
 */

// Tool handlers
export { handler as searchTasksHandler } from './search-tasks.js'
export { handler as getTaskHandler } from './get-task.js'
export { handler as searchPlatformsHandler } from './search-platforms.js'
export { handler as searchWorkflowsHandler } from './search-workflows.js'
export { handler as getWorkflowHandler } from './get-workflow.js'
export { handler as askUserHandler, statusHandler as questionStatusHandler } from './ask-user.js'
export { handler as addTaskNoteHandler } from './add-task-note.js'

// Tools manifest
export { handler as toolsHandler } from './tools.js'
