import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  ErrorCode,
  McpError,
} from "@modelcontextprotocol/sdk/types.js";
import { MailchimpService } from "./services/mailchimp.js";
import { getToolDefinitions, handleToolCall } from "./tools/index.js";

export const SERVER_NAME = "mailchimp-mcp-server";
export const SERVER_VERSION = "1.2.0";

/**
 * Builds a fully configured MCP server. Transport-agnostic: the stdio entry
 * point and the stateless HTTP handler both call this, so the two transports
 * can never drift apart in what they expose.
 */
export function createServer(service: MailchimpService): Server {
  const server = new Server(
    { name: SERVER_NAME, version: SERVER_VERSION },
    { capabilities: { tools: {} } }
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: getToolDefinitions(),
  }));

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    try {
      return await handleToolCall(
        service,
        request.params.name,
        request.params.arguments
      );
    } catch (error: any) {
      // stderr only: on stdio, stdout carries the protocol.
      console.error(`Tool call failed (${request.params.name}):`, error?.message);

      if (error instanceof McpError) throw error;
      if (error instanceof Error) {
        throw new McpError(ErrorCode.InternalError, error.message);
      }
      throw new McpError(ErrorCode.InternalError, "An unexpected error occurred");
    }
  });

  return server;
}
