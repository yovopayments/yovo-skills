import crypto from "node:crypto";

const SECRET = process.env.NEXT_PUBLIC_YOVO_SECRET_KEY!;

export async function POST(req: Request) {
  const event = await req.json();
  const sig = req.headers.get("yovo-signature") ?? "";
  const expected = crypto.createHmac("sha256", SECRET).update(JSON.stringify(event)).digest("hex");
  if (sig !== expected) return new Response("bad", { status: 400 });

  if (event.type === "checkout.session.completed") {
    await grantAccess(event.data.metadata.order_id);
  }
  return new Response("ok");
}

async function grantAccess(_orderId: string) {}
