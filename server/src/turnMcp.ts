import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';
import type { McpSdkServerConfigWithInstance } from '@anthropic-ai/claude-agent-sdk';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';

/** Leave time for an expired approval to reach the agent before its MCP client times out. */
export const TURN_MCP_APPROVAL_TIMEOUT_MS = 5 * 60_000;
export const TURN_MCP_TOOL_TIMEOUT_SEC = TURN_MCP_APPROVAL_TIMEOUT_MS / 1000 + 10;
export const TURN_MCP_TOKEN_ENV = 'AGENT_SLACK_TURN_MCP_TOKEN';

/** A one-turn MCP listener. It opens on loopback, authenticates every request, and aborts pending calls on close. */
export async function openTurnMcp(mcp: McpSdkServerConfigWithInstance['instance'], turnSignal?: AbortSignal) {
  turnSignal?.throwIfAborted();
  const token = randomBytes(32).toString('hex');
  const expected = Buffer.from(`Bearer ${token}`);
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: randomUUID, enableJsonResponse: true });
  const http = createServer((req, res) => {
    const authorization = Buffer.from(req.headers.authorization ?? '');
    if (req.url !== '/mcp' || req.headers.host !== host) { res.writeHead(404).end(); return; }
    if (req.headers.origin || authorization.length !== expected.length || !timingSafeEqual(authorization, expected)) {
      res.writeHead(403).end();
      return;
    }
    void transport.handleRequest(req, res).catch(() => {
      if (!res.headersSent) res.writeHead(500);
      res.end();
    });
  });
  let closing: Promise<void> | undefined;
  const close = () => closing ??= (async () => {
    turnSignal?.removeEventListener('abort', abort);
    http.close();
    http.closeAllConnections();
    await transport.close();
  })();
  const abort = () => { void close().catch(() => {}); };
  let host = '';
  try {
    await mcp.connect(transport);
    await new Promise<void>((resolve, reject) => {
      http.once('error', reject);
      http.listen(0, '127.0.0.1', () => { http.off('error', reject); resolve(); });
    });
    const address = http.address();
    if (!address || typeof address === 'string') throw new Error('Could not open the local app tool server.');
    host = `127.0.0.1:${address.port}`;
    turnSignal?.addEventListener('abort', abort, { once: true });
    turnSignal?.throwIfAborted();
    return { url: `http://${host}/mcp`, token, close };
  } catch (error) {
    await close();
    throw error;
  }
}
