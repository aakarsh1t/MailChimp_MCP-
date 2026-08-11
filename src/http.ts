import {
  createServer as createHttpServer,
  IncomingMessage,
  ServerResponse,
} from "node:http";
import { timingSafeEqual } from "node:crypto";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { MailchimpService } from "./services/mailchimp.js";
import { createServer, SERVER_NAME, SERVER_VERSION } from "./server.js";

export interface HttpOptions {
  port: number;
  host: string;
  /** When set, every /mcp request must carry `Authorization: Bearer <token>`. */
  authToken?: string;
  path: string;
}

/** Refuse bodies large enough to be a memory-exhaustion attempt. */
const MAX_BODY_BYTES = 4 * 1024 * 1024;

const json = (res: ServerResponse, status: number, body: unknown) => {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Content-Length": Buffer.byteLength(payload),
  });
  res.end(payload);
};

/** JSON-RPC shaped error, so MCP clients surface something meaningful. */
const rpcError = (res: ServerResponse, status: number, message: string) =>
  json(res, status, {
    jsonrpc: "2.0",
    error: { code: status === 401 ? -32001 : -32600, message },
    id: null,
  });

const readBody = (req: IncomingMessage): Promise<unknown> =>
  new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;

    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error("Request body too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (!chunks.length) return resolve(undefined);
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        reject(new Error("Request body is not valid JSON"));
      }
    });
    req.on("error", reject);
  });

const isAuthorized = (req: IncomingMessage, token: string): boolean => {
  const header = req.headers.authorization ?? "";
  const provided = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!provided) return false;

  const a = Buffer.from(provided);
  const b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b);
};

export async function startHttpServer(
  service: MailchimpService,
  { port, host, authToken, path }: HttpOptions
): Promise<void> {
  const http = createHttpServer(async (req, res) => {
    const url = (req.url ?? "/").split("?")[0];

    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Headers", "content-type, authorization, mcp-session-id, mcp-protocol-version, last-event-id");
    res.setHeader("Access-Control-Expose-Headers", "mcp-session-id");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");

    if (req.method === "OPTIONS") {
      res.writeHead(204).end();
      return;
    }

    // Platform health probes (Azure, Container Apps, load balancers).
    if (req.method === "GET" && (url === "/health" || url === "/")) {
      json(res, 200, {
        status: "ok",
        server: SERVER_NAME,
        version: SERVER_VERSION,
        transport: "streamable-http",
        endpoint: path,
        auth_required: Boolean(authToken),
      });
      return;
    }

    if (url !== path) {
      rpcError(res, 404, `Not found. The MCP endpoint is ${path}.`);
      return;
    }

    if (authToken && !isAuthorized(req, authToken)) {
      res.setHeader("WWW-Authenticate", "Bearer");
      rpcError(res, 401, "Missing or invalid bearer token.");
      return;
    }

    let body: unknown;
    if (req.method === "POST") {
      try {
        body = await readBody(req);
      } catch (error: any) {
        rpcError(res, 400, error?.message ?? "Invalid request body");
        return;
      }
    }

    // Stateless: a fresh server and transport per request, so no session state
    // is shared between callers and the process can scale horizontally.
    const server = createServer(service);
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });

    res.on("close", () => {
      void transport.close();
      void server.close();
    });

    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, body);
    } catch (error: any) {
      console.error("MCP request failed:", error?.message);
      if (!res.headersSent) rpcError(res, 500, "Internal server error");
    }
  });

  await new Promise<void>((resolve) => http.listen(port, host, resolve));

  console.error(
    `${SERVER_NAME} v${SERVER_VERSION} listening on http://${host}:${port}${path}`
  );

  if (!authToken) {
    console.error(
      "WARNING: MCP_AUTH_TOKEN is not set. This endpoint exposes your entire " +
        "Mailchimp account to anyone who can reach it. Set MCP_AUTH_TOKEN before " +
        "exposing this server publicly."
    );
  }
}
