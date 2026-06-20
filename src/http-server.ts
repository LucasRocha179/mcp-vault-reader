import express, { Request, Response, Express } from "express";
import { randomUUID } from "node:crypto";
import rateLimit from "express-rate-limit";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import {
  bearerAuthMiddleware,
  corsMiddleware,
  hostValidationMiddleware,
  getRateLimitConfig,
  isRateLimitEnabled,
  isHardenMode,
} from "./http-security.js";

/**
 * Tipo da factory que cria uma nova instância do McpServer por sessão.
 * Cada sessão HTTP recebe sua própria instância para isolamento de estado.
 */
export type McpServerFactory = () => McpServer;

interface SessionEntry {
  server: McpServer;
  transport: StreamableHTTPServerTransport;
}

/**
 * Cria uma aplicação Express configurada com middlewares de segurança
 * e endpoints para o transporte HTTP Streamable do MCP.
 *
 * - POST /mcp        — cria nova sessão se não houver session id, ou roteia para sessão existente
 * - GET  /mcp        — abre stream SSE para a sessão existente
 * - DELETE /mcp      — fecha a sessão
 * - GET  /health     — health check (sem auth)
 */
export function createHttpServer(createMcpServer: McpServerFactory): Express {
  const app = express();
  const sessions = new Map<string, SessionEntry>();

  // Cleanup de sessões órfãs: remove sessões cujo transporte já está fechado.
  function pruneClosedSessions(): void {
    for (const [id, entry] of sessions) {
      try {
        // Se o transporte está fechado, onclose já foi disparado. Verificação indireta:
        // se o server não tem transporte conectado, removemos.
        // O transporte expõe onclose; aqui usamos a heurística de tentar enviar uma notificação
        // e capturar o erro.
        entry.transport.send({ jsonrpc: "2.0", method: "notifications/message", params: {} })
          .catch(() => {
            sessions.delete(id);
          });
      } catch {
        sessions.delete(id);
      }
    }
  }

  // Body parser JSON com limite razoável
  app.use(express.json({ limit: "4mb" }));

  // CORS preflight + headers
  app.use(corsMiddleware);

  // Rate limit (se habilitado)
  if (isRateLimitEnabled()) {
    const cfg = getRateLimitConfig();
    const limiter = rateLimit({
      windowMs: cfg.windowMs,
      max: cfg.max,
      standardHeaders: true,
      legacyHeaders: false,
      message: { error: "Too many requests, please try again later." },
    });
    app.use(limiter);
  }

  // Auth + host validation aplicam-se a partir daqui
  app.use(bearerAuthMiddleware);

  if (isHardenMode() || process.env.MCP_HTTP_HOST_VALIDATION === "true") {
    app.use(hostValidationMiddleware);
  }

  // Health endpoint (sem session/auth-required não interfere, está acima dos middlewares)
  app.get("/health", (_req: Request, res: Response) => {
    res.status(200).json({
      status: "ok",
      activeSessions: sessions.size,
      hardenMode: isHardenMode(),
      timestamp: new Date().toISOString(),
    });
  });

  // Handler genérico para /mcp
  const handleMcpRequest = async (req: Request, res: Response): Promise<void> => {
    pruneClosedSessions();

    const sessionId = req.header("mcp-session-id");

    // POST sem session id: cria nova sessão
    if (req.method === "POST" && !sessionId) {
      const server = createMcpServer();
      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: () => randomUUID(),
        onsessioninitialized: (newId: string) => {
          sessions.set(newId, { server, transport });
        },
      });

      transport.onclose = () => {
        const sid = transport.sessionId;
        if (sid) sessions.delete(sid);
      };

      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
      return;
    }

    // Métodos com session id: roteiam para sessão existente
    if (sessionId) {
      const entry = sessions.get(sessionId);
      if (!entry) {
        res.status(404).json({ error: `Session '${sessionId}' not found.` });
        return;
      }
      await entry.transport.handleRequest(req, res, req.body);
      return;
    }

    // GET/DELETE sem session id
    if (req.method === "GET" || req.method === "DELETE") {
      res.status(400).json({ error: "Missing Mcp-Session-Id header for this method." });
      return;
    }

    res.status(405).json({ error: `Method ${req.method} not allowed.` });
  };

  app.post("/mcp", handleMcpRequest);
  app.get("/mcp", handleMcpRequest);
  app.delete("/mcp", handleMcpRequest);

  // Error handler genérico
  app.use((err: unknown, _req: Request, res: Response, _next: express.NextFunction) => {
    const message = err instanceof Error ? err.message : String(err);
    console.error("[HTTP] Unhandled error:", message);
    if (!res.headersSent) {
      res.status(500).json({ error: "Internal server error." });
    }
  });

  return app;
}

/**
 * Inicia o servidor HTTP escutando na porta configurada.
 * Retorna uma função para fechar o servidor de forma limpa.
 */
export async function startHttpServer(
  app: Express,
  port: number,
  host: string = "127.0.0.1"
): Promise<{ close: () => Promise<void>; address: { port: number; host: string } }> {
  return new Promise((resolve, reject) => {
    const server = app.listen(port, host, () => {
      const addr = server.address();
      const resolvedPort = typeof addr === "object" && addr ? addr.port : port;
      const resolvedHost = typeof addr === "object" && addr && "address" in addr ? addr.address : host;
      resolve({
        close: () =>
          new Promise<void>((resClose, rejClose) => {
            server.close((err) => (err ? rejClose(err) : resClose()));
          }),
        address: { port: resolvedPort, host: resolvedHost },
      });
    });
    server.on("error", reject);
  });
}
