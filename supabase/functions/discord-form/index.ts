// discord-form: receives the TRX contact forms and forwards them to Discord.
// The webhook URLs live only here, as Supabase secrets, so the website never
// shows them. Only signed-in users can send, and sending is rate limited.
//
// Secrets (Supabase dashboard > Edge Functions > Secrets):
//   DISCORD_WEBHOOK_PETICIONES, DISCORD_WEBHOOK_REPORTES,
//   DISCORD_WEBHOOK_SUGERENCIAS, DISCORD_WEBHOOK_CONTACTO
//   ALLOWED_ORIGINS (optional, comma separated; defaults below)

import { createClient } from "jsr:@supabase/supabase-js@2";

const CHANNELS: Record<string, { label: string; color: number; secret: string }> = {
  peticiones: { label: "Peticiones", color: 3447003, secret: "DISCORD_WEBHOOK_PETICIONES" },
  reportes: { label: "Reportes", color: 15158332, secret: "DISCORD_WEBHOOK_REPORTES" },
  sugerencias: { label: "Sugerencias", color: 10181046, secret: "DISCORD_WEBHOOK_SUGERENCIAS" },
  contacto: { label: "Contacto", color: 3066993, secret: "DISCORD_WEBHOOK_CONTACTO" },
};

// Same limits as the form fields on the website.
const MAX = { name: 50, contact: 80, subject: 90, message: 1800 };

const PER_USER_HOUR = 5;
const PER_USER_DAY = 20;
const ALL_USERS_HOUR = 60; // stops a wave of new accounts from flooding Discord

const DEFAULT_ORIGINS = ["https://ybanin.github.io", "http://localhost:5173", "http://127.0.0.1:5173"];
const allowedOrigins = (Deno.env.get("ALLOWED_ORIGINS") || "").split(",").map((s) => s.trim()).filter(Boolean);
const ORIGINS = allowedOrigins.length ? allowedOrigins : DEFAULT_ORIGINS;

function corsHeaders(origin: string | null): HeadersInit {
  return {
    "Access-Control-Allow-Origin": origin && ORIGINS.includes(origin) ? origin : ORIGINS[0],
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}

function reply(origin: string | null, status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(origin), "Content-Type": "application/json" },
  });
}

// Server key provided by Supabase: the legacy service role key, or the first of
// the newer secret keys (SUPABASE_SECRET_KEYS is a JSON object of named keys).
function serverKey(): string {
  const legacy = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (legacy) return legacy;
  try {
    const keys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}");
    return String(Object.values(keys)[0] || "");
  } catch {
    return "";
  }
}

// Plain text only: no mass mentions, no hidden links, trimmed to the field limit.
function clean(value: unknown, max: number): string {
  return String(value ?? "")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .replace(/@(everyone|here)/gi, "@​$1")
    .replace(/<@[!&]?\d+>/g, "[mención]")
    .trim()
    .slice(0, max);
}

// Any failure still answers with the CORS headers; otherwise the browser only
// reports a CORS error and hides the real cause. `step` says where it failed.
Deno.serve(async (req) => {
  const origin = req.headers.get("Origin");
  const at = { step: "start" };
  try {
    return await handle(req, origin, at);
  } catch (e) {
    console.error(`discord-form failed at ${at.step}:`, e);
    return reply(origin, 500, { error: "server_error", step: at.step });
  }
});

async function handle(req: Request, origin: string | null, at: { step: string }): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(origin) });
  if (req.method !== "POST") return reply(origin, 405, { error: "method_not_allowed" });
  if (origin && !ORIGINS.includes(origin)) return reply(origin, 403, { error: "origin_not_allowed" });

  const url = Deno.env.get("SUPABASE_URL")!;
  const serviceKey = serverKey();
  if (!url || !serviceKey) {
    console.error("missing SUPABASE_URL or server key");
    return reply(origin, 500, { error: "server_error", step: "config" });
  }
  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });

  // Who is sending: the user of the session token, checked by Supabase Auth.
  at.step = "auth";
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  const { data: auth, error: authError } = token ? await admin.auth.getUser(token) : { data: null, error: true };
  const user = auth?.user;
  if (authError || !user) return reply(origin, 401, { error: "login_required" });

  at.step = "body";
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return reply(origin, 400, { error: "bad_json" });
  }

  const type = String(body.type || "").toLowerCase();
  const channel = CHANNELS[type];
  if (!channel) return reply(origin, 400, { error: "unknown_channel" });

  const name = clean(body.name, MAX.name) || "Sin nombre";
  const contact = clean(body.contact, MAX.contact);
  const subject = clean(body.subject, MAX.subject);
  const message = clean(body.message, MAX.message);
  if (!subject || !message) return reply(origin, 400, { error: "missing_fields" });

  const webhook = Deno.env.get(channel.secret);
  if (!webhook || !/^https:\/\/(discord|discordapp)\.com\/api\/webhooks\//.test(webhook.trim())) {
    return reply(origin, 503, { error: "channel_not_configured" });
  }

  // Rate limits, counted from the sends log.
  at.step = "limits";
  const hourAgo = new Date(Date.now() - 3600_000).toISOString();
  const dayAgo = new Date(Date.now() - 86400_000).toISOString();
  const count = async (since: string, userId?: string) => {
    let q = admin.from("trx_form_sends").select("id", { count: "exact", head: true }).gte("created_at", since);
    if (userId) q = q.eq("user_id", userId);
    const { count: n, error } = await q;
    if (error) throw error;
    return n || 0;
  };
  try {
    const [userHour, userDay, allHour] = await Promise.all([
      count(hourAgo, user.id),
      count(dayAgo, user.id),
      count(hourAgo),
    ]);
    if (userHour >= PER_USER_HOUR || userDay >= PER_USER_DAY) return reply(origin, 429, { error: "too_many_user" });
    if (allHour >= ALL_USERS_HOUR) return reply(origin, 429, { error: "too_many_global" });
  } catch (e) {
    console.error("rate limit check", e);
    return reply(origin, 500, { error: "server_error", step: "limits" });
  }

  at.step = "profile";
  const { data: profile } = await admin.from("profiles").select("username,display_name").eq("id", user.id).maybeSingle();
  const trxUser = profile?.display_name || profile?.username || "usuario";

  const payload = {
    username: "TRX Panel",
    allowed_mentions: { parse: [] },
    embeds: [{
      title: `${channel.label} · ${subject}`.slice(0, 256),
      description: message,
      color: channel.color,
      fields: [
        { name: "Nombre", value: name, inline: true },
        { name: "Contacto", value: contact || "No indicado", inline: true },
        { name: "Usuario TRX", value: `${trxUser} · ${user.id.slice(0, 8)}`, inline: false },
      ],
      timestamp: new Date().toISOString(),
      footer: { text: "TRX Panel" },
    }],
  };

  // Log first, so a failed Discord call still counts towards the limit.
  at.step = "log";
  const { error: logError } = await admin.from("trx_form_sends").insert({ user_id: user.id, channel: type });
  if (logError) {
    console.error("log send", logError);
    return reply(origin, 500, { error: "server_error", step: "log" });
  }

  at.step = "discord";
  const res = await fetch(webhook.trim(), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) {
    console.error("discord", res.status, await res.text().catch(() => ""));
    return reply(origin, 502, { error: "discord_failed" });
  }
  return reply(origin, 200, { ok: true });
}
