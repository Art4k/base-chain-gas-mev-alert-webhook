import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import app from "./index.js";
import type { Env } from "./types.js";

const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || "0.0.0.0";

function buildEnvFromProcess(): Env {
  return {
    TOKEN_SIGNING_SECRET: process.env.TOKEN_SIGNING_SECRET,
    OWNER_PAYOUT_ADDRESS: process.env.OWNER_PAYOUT_ADDRESS,
    SERVICE_NAME: process.env.SERVICE_NAME,
    OPERATOR_JURISDICTION: process.env.OPERATOR_JURISDICTION,
    BASE_RPC_URLS: process.env.BASE_RPC_URLS,
    POLYGON_RPC_URLS: process.env.POLYGON_RPC_URLS,
    ETHEREUM_RPC_URLS: process.env.ETHEREUM_RPC_URLS,
    CRON_ADMIN_KEY: process.env.CRON_ADMIN_KEY
  };
}

async function readBody(req: IncomingMessage): Promise<Uint8Array | undefined> {
  if (req.method === "GET" || req.method === "HEAD") return undefined;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
  }
  return chunks.length ? Buffer.concat(chunks) : undefined;
}

async function handleNodeRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const host = req.headers.host || `127.0.0.1:${PORT}`;
  const url = `http://${host}${req.url || "/"}`;

  const headers = new Headers();
  for (const [key, val] of Object.entries(req.headers)) {
    if (Array.isArray(val)) {
      val.forEach((v) => headers.append(key, v));
    } else if (typeof val === "string") {
      headers.set(key, val);
    }
  }

  const body = await readBody(req);
  const webRequest = new Request(url, {
    method: req.method || "GET",
    headers,
    body: body ? (body as unknown as BodyInit) : undefined
  });

  const webResponse = await app.fetch(webRequest, buildEnvFromProcess());
  res.statusCode = webResponse.status;
  webResponse.headers.forEach((value, key) => {
    res.setHeader(key, value);
  });
  const arrayBuf = await webResponse.arrayBuffer();
  res.end(Buffer.from(arrayBuf));
}

const server = createServer((req, res) => {
  handleNodeRequest(req, res).catch((err) => {
    res.statusCode = 500;
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }));
  });
});

server.listen(PORT, HOST, () => {
  console.log(`BasePulse server listening on http://${HOST}:${PORT}`);
});
