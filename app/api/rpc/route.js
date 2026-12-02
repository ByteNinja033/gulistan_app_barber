// Single entry point for all app actions: POST { fn, args } with Bearer token.
import { clientIp, rateLimit, requireUser } from "@/lib/server";
import { AppError, callRpc } from "@/lib/rpc";

export async function POST(req) {
  if (!rateLimit("ip:" + clientIp(req), 300, 60e3)) return Response.json({ error: "too many requests" }, { status: 429 });
  const user = await requireUser(req);
  if (!user) return Response.json({ error: "unauthorized" }, { status: 401 });
  if (!rateLimit("rpc:" + user.sub, 120, 60e3)) return Response.json({ error: "too many requests" }, { status: 429 });
  if (Number(req.headers.get("content-length") || 0) > 64 * 1024) return Response.json({ error: "too large" }, { status: 413 });
  const { fn, args } = await req.json().catch(() => ({}));
  if (typeof fn !== "string" || (args !== undefined && !Array.isArray(args)) || (args || []).length > 8)
    return Response.json({ error: "bad request" }, { status: 400 });
  try {
    const data = await callRpc({ uid: user.sub, isAdmin: user.isAdmin }, fn, args);
    return Response.json({ data: data ?? null });
  } catch (e) {
    if (e instanceof AppError) return Response.json({ error: e.message }, { status: 400 });
    console.error("rpc error", fn, e); // database/internal details never reach the client
    return Response.json({ error: "server error" }, { status: 500 });
  }
}
