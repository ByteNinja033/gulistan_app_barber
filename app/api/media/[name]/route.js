import { q } from "@/lib/db";

export async function GET(req, { params }) {
  const { name } = await params;
  if (!/^[0-9a-f-]{36}\.(jpg|png|webp)$/.test(name)) return new Response("not found", { status: 404 });
  const r = (await q("select type, data from media where name=$1", [name])).rows[0];
  if (!r) return new Response("not found", { status: 404 });
  return new Response(r.data, { headers: { "Content-Type": r.type, "Cache-Control": "public, max-age=31536000, immutable", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; sandbox" } });
}
