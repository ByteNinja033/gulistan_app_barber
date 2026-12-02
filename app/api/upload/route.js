// POST multipart "file" -> { url }. Photos are stored in PostgreSQL and served by /api/media/[name].
// Only real JPEG/PNG/WebP files are accepted (checked by magic bytes, not by the client-declared type).
import crypto from "crypto";
import { rateLimit, requireUser } from "@/lib/server";
import { q } from "@/lib/db";

const MAX = 3 * 1024 * 1024;
function sniff(b) {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return ["image/jpeg", "jpg"];
  if (b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return ["image/png", "png"];
  if (b.length > 12 && b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WEBP") return ["image/webp", "webp"];
  return null;
}

export async function POST(req) {
  const user = await requireUser(req);
  if (!user) return Response.json({ error: "unauthorized" }, { status: 401 });
  if (!rateLimit("up:" + user.sub, 20, 3600e3)) return Response.json({ error: "too many uploads" }, { status: 429 });
  if (Number(req.headers.get("content-length") || 0) > MAX + 4096) return Response.json({ error: "max 3 MB" }, { status: 413 });
  const f = (await req.formData().catch(() => null))?.get("file");
  if (!f || typeof f === "string" || f.size > MAX) return Response.json({ error: "max 3 MB" }, { status: 400 });
  const buf = Buffer.from(await f.arrayBuffer()), kind = sniff(buf);
  if (!kind) return Response.json({ error: "JPG/PNG/WebP" }, { status: 400 });
  const name = `${crypto.randomUUID()}.${kind[1]}`;
  await q("insert into media(name,type,data) values ($1,$2,$3)", [name, kind[0], buf]);
  return Response.json({ url: `/api/media/${name}` });
}

// Deleting is limited to admins; shop owners just replace photos (orphans are harmless).
export async function DELETE(req) {
  const user = await requireUser(req);
  if (!user?.isAdmin) return Response.json({ error: "forbidden" }, { status: 403 });
  const name = new URL(req.url).searchParams.get("name") || "";
  if (/^[0-9a-f-]{36}\.(jpg|png|webp)$/.test(name)) await q("delete from media where name=$1", [name]);
  return Response.json({ ok: true });
}
