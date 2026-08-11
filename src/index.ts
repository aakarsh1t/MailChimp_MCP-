#!/usr/bin/env node

import dotenv from "dotenv";
dotenv.config();

import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { MailchimpService } from "./services/mailchimp.js";
import { createServer, SERVER_NAME, SERVER_VERSION } from "./server.js";
import { startHttpServer } from "./http.js";

async function main() {
  const apiKey = process.env.MAILCHIMP_API_KEY;
  if (!apiKey) {
    console.error(
      "MAILCHIMP_API_KEY is required. Set it in the environment or in a .env " +
        "file in the project root. The key must keep its data-center suffix, " +
        "e.g. abc123...-us14."
    );
    process.exit(1);
  }

  const service = new MailchimpService(apiKey);

  // PORT is how Azure App Service, Container Apps, and most PaaS hosts signal
  // that they expect an HTTP listener.
  const useHttp =
    process.argv.includes("--http") ||
    process.env.MCP_TRANSPORT === "http" ||
    Boolean(process.env.PORT);

  if (useHttp) {
    await startHttpServer(service, {
      port: Number(process.env.PORT ?? 3000),
      host: process.env.HOST ?? "0.0.0.0",
      authToken: process.env.MCP_AUTH_TOKEN,
      path: process.env.MCP_PATH ?? "/mcp",
    });
    return;
  }

  const server = createServer(service);
  await server.connect(new StdioServerTransport());
  console.error(`${SERVER_NAME} v${SERVER_VERSION} running on stdio`);
}

main().catch((error) => {
  console.error("Server error:", error?.message ?? error);
  process.exit(1);
});
