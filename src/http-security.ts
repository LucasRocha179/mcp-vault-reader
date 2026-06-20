import { Request, Response, NextFunction } from "express";

/**
 * Modo de endurecimento global. Quando ativo, todas as proteções abaixo
 * (auth, CORS restritivo, rate limit e DNS rebinding) são aplicadas.
 */
export function isHardenMode(): boolean {
  return process.env.MCP_HTTP_HARDEN === "true" || process.env.MCP_HTTP_HARDEN === "1";
}

function isTruthy(value: string | undefined): boolean {
  return value === "true" || value === "1";
}

/**
 * Middleware de autenticação Bearer Token.
 * Lê o token esperado de MCP_HTTP_AUTH_TOKEN. Se a env var não estiver
 * definida e o modo harden NÃO estiver ativo, o middleware é no-op
 * (compatibilidade com deploys locais single-user).
 */
export function bearerAuthMiddleware(req: Request, res: Response, next: NextFunction): void {
  const expected = process.env.MCP_HTTP_AUTH_TOKEN;
  if (!expected) {
    if (isHardenMode()) {
      res.status(401).json({ error: "Authentication required: MCP_HTTP_AUTH_TOKEN not configured." });
      return;
    }
    next();
    return;
  }

  const auth = req.header("authorization") || "";
  const match = /^Bearer\s+(.+)$/i.exec(auth.trim());
  if (!match || match[1] !== expected) {
    res.status(401).json({ error: "Invalid or missing Bearer token." });
    return;
  }
  next();
}

/**
 * Hosts permitidos para proteção contra DNS rebinding.
 * Aceita lista separada por vírgulas via MCP_HTTP_ALLOWED_HOSTS.
 * Default: 127.0.0.1, localhost. Sempre inclui 127.0.0.1 em modo harden.
 */
function getAllowedHosts(): Set<string> {
  const raw = process.env.MCP_HTTP_ALLOWED_HOSTS || "127.0.0.1,localhost";
  const hosts = new Set(raw.split(",").map((h) => h.trim().toLowerCase()).filter(Boolean));
  if (isHardenMode() && !hosts.has("127.0.0.1")) {
    hosts.add("127.0.0.1");
  }
  return hosts;
}

/**
 * Middleware de validação do Host header (proteção contra DNS rebinding).
 */
export function hostValidationMiddleware(req: Request, res: Response, next: NextFunction): void {
  const hostHeader = (req.header("host") || "").toLowerCase();
  const hostname = hostHeader.split(":")[0];

  if (!hostname) {
    res.status(400).json({ error: "Missing Host header." });
    return;
  }

  const allowed = getAllowedHosts();
  if (!allowed.has(hostname)) {
    res.status(403).json({ error: `Host '${hostname}' not allowed.` });
    return;
  }
  next();
}

/**
 * Origens CORS permitidas. Lê MCP_HTTP_ALLOWED_ORIGINS (comma-separated).
 * Default: vazio (sem CORS headers = bloqueia origens externas). Em modo harden,
 * se vazio, adiciona apenas a origem local http://127.0.0.1.
 */
function getAllowedOrigins(): Set<string> {
  const raw = process.env.MCP_HTTP_ALLOWED_ORIGINS;
  const origins = new Set<string>();
  if (raw) {
    raw.split(",").map((o) => o.trim()).filter(Boolean).forEach((o) => origins.add(o));
  }
  if (isHardenMode() && origins.size === 0) {
    origins.add("http://127.0.0.1");
  }
  return origins;
}

/**
 * Middleware CORS simples: responde preflight OPTIONS e adiciona header
 * Access-Control-Allow-Origin quando a origem é permitida.
 */
export function corsMiddleware(req: Request, res: Response, next: NextFunction): void {
  const origin = req.header("origin");
  const allowed = getAllowedOrigins();

  if (origin && allowed.has(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, Mcp-Session-Id");
    res.setHeader("Access-Control-Max-Age", "86400");
  }

  if (req.method === "OPTIONS") {
    res.status(204).end();
    return;
  }
  next();
}

/**
 * Configuração do rate limiter.
 * MCP_HTTP_RATE_LIMIT_WINDOW_MS (default 60000), MCP_HTTP_RATE_LIMIT_MAX (default 100).
 */
export interface RateLimitConfig {
  windowMs: number;
  max: number;
}

export function getRateLimitConfig(): RateLimitConfig {
  const windowMs = parseInt(process.env.MCP_HTTP_RATE_LIMIT_WINDOW_MS || "60000", 10);
  const max = parseInt(process.env.MCP_HTTP_RATE_LIMIT_MAX || "100", 10);
  return { windowMs, max };
}

/**
 * Indica se rate limit deve ser aplicado (sempre ativo se MCP_HTTP_RATE_LIMIT_ENABLED=true,
 * ou se modo harden está ativo).
 */
export function isRateLimitEnabled(): boolean {
  if (isHardenMode()) return true;
  return isTruthy(process.env.MCP_HTTP_RATE_LIMIT_ENABLED);
}
