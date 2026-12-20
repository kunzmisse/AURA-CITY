import { Server } from "@colyseus/core";
import { WebSocketTransport } from "@colyseus/ws-transport";
import { createServer } from "http";
import { createClient } from "@supabase/supabase-js";
import { AuraRoom, getAuraOnlinePlayers } from "./AuraRoom.js";
import { supabase } from "./supabase.js";


const port = Number(process.env.PORT ?? 2567);
const supabaseUrl = process.env.SUPABASE_URL;
const supabaseAnonKey = process.env.SUPABASE_ANON_KEY;

if (!supabase || !supabaseUrl || !supabaseAnonKey) {
  console.error("SUPABASE_URL and SUPABASE_ANON_KEY are required.");
  process.exit(1);
}

const authClient = supabase;


function sendJson(res: import("http").ServerResponse, status: number, payload: unknown) {
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "access-control-allow-origin": "*",
    "cache-control": "no-store",
  });
  res.end(JSON.stringify(payload));
}

async function readJson(req: import("http").IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > 8_192) throw new Error("Requête trop volumineuse.");
    chunks.push(buffer);
  }
  const parsed: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Corps JSON invalide.");
  return parsed as Record<string, unknown>;
}

const httpServer = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://localhost");
  if (req.method === "OPTIONS") {
    res.writeHead(204, {
      "access-control-allow-origin": "*",
      "access-control-allow-methods": "GET, POST, OPTIONS",
      "access-control-allow-headers": "authorization, content-type",
      "access-control-max-age": "600",
    });
    res.end();
    return;
  }
  if (url.pathname === "/online" && req.method === "GET") {
    sendJson(res, 200, { online: getAuraOnlinePlayers() });
    return;
  }
  if (url.pathname === "/health" && req.method === "GET") {
    sendJson(res, 200, { ok: true, service: "aura-rp-realtime" });
    return;
  }

  const adminRoutes = [
    "/admin/overview",
    "/admin/players",
    "/admin/reports",
    "/admin/reports/update",
    "/admin/moderation",
  ];
  if (!adminRoutes.includes(url.pathname)) {
    sendJson(res, 404, { error: "Not found" });
    return;
  }

  try {
    const authorization = req.headers.authorization ?? "";
    const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
    if (!token) {
      sendJson(res, 401, { error: "Authentification requise." });
      return;
    }
    const { data: userData, error: authError } = await authClient.auth.getUser(token);
    if (authError || !userData.user) {
      sendJson(res, 401, { error: "Session Supabase invalide." });
      return;
    }

    // The user's JWT is forwarded to Postgres. SECURITY DEFINER RPCs independently
    // verify profiles.role='admin'; the service-role key is never used here.
    const userClient = createClient(supabaseUrl, supabaseAnonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: `Bearer ${token}` } },
    });

    let functionName: string;
    let args: Record<string, unknown> = {};
    if (url.pathname === "/admin/overview" && req.method === "GET") {
      functionName = "aura_admin_overview";
    } else if (url.pathname === "/admin/players" && req.method === "GET") {
      functionName = "aura_admin_list_players";
      args = { p_limit: 50, p_offset: Math.max(0, Number(url.searchParams.get("offset") ?? 0) || 0) };
    } else if (url.pathname === "/admin/reports" && req.method === "GET") {
      functionName = "aura_admin_list_reports";
      args = { p_limit: 50 };
    } else if (url.pathname === "/admin/reports/update" && req.method === "POST") {
      const body = await readJson(req);
      functionName = "aura_admin_update_report";
      args = { p_report_id: body.reportId, p_status: body.status };
    } else if (url.pathname === "/admin/moderation" && req.method === "POST") {
      const body = await readJson(req);
      functionName = "aura_admin_moderate";
      args = {
        p_target_user_id: body.targetUserId,
        p_action: body.action,
        p_reason: body.reason,
        p_expires_at: body.expiresAt ?? null,
      };
    } else {
      sendJson(res, 405, { error: "Méthode non autorisée." });
      return;
    }

    const { data, error } = await userClient.rpc(functionName, args as never);
    if (error) {
      const denied = error.code === "42501" || /Accès administrateur requis/i.test(error.message);
      sendJson(res, denied ? 403 : 400, { error: denied ? "Accès administrateur requis." : error.message });
      return;
    }
    let responseData: unknown = data;
    if (url.pathname === "/admin/players") {
      // Normalize JSONB arrays returned directly or wrapped by PostgREST/API versions.
      if (typeof responseData === "string") {
        try { responseData = JSON.parse(responseData); } catch { /* handled below */ }
      }
      for (let depth = 0; depth < 3 && responseData && typeof responseData === "object" && !Array.isArray(responseData); depth += 1) {
        const wrapped = responseData as Record<string, unknown>;
        const nested = wrapped.players ?? wrapped.items ?? wrapped.rows ?? wrapped.data ?? wrapped.result;
        if (nested === undefined || nested === responseData) break;
        responseData = nested;
        if (typeof responseData === "string") {
          try { responseData = JSON.parse(responseData); } catch { break; }
        }
      }
      if (!Array.isArray(responseData)) {
        console.error("[admin] Invalid players RPC shape", JSON.stringify({
          type: responseData === null ? "null" : typeof responseData,
          keys: responseData && typeof responseData === "object" ? Object.keys(responseData as object) : [],
        }));
        sendJson(res, 502, { error: "La fonction Supabase aura_admin_list_players n'a pas renvoyé une liste. Vérifie le déploiement du serveur et la fonction SQL." });
        return;
      }
    }
    if (url.pathname === "/admin/overview" && responseData && typeof responseData === "object" && !Array.isArray(responseData)) {
      // Online presence lives in the realtime process, not in PostgreSQL.
      responseData = { ...(responseData as Record<string, unknown>), players_online: getAuraOnlinePlayers() };
    }
    const resultShape = {
      functionName,
      dataType: responseData === null ? "null" : Array.isArray(responseData) ? "array" : typeof responseData,
      dataKeys: responseData && typeof responseData === "object" && !Array.isArray(responseData) ? Object.keys(responseData as Record<string, unknown>) : [],
      isArray: Array.isArray(responseData),
    };
    console.log("[admin] RPC response", JSON.stringify(resultShape));
    sendJson(res, 200, { data: responseData });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Erreur serveur.";
    sendJson(res, 400, { error: message });
  }
});

const gameServer = new Server({ transport: new WebSocketTransport({ server: httpServer }) });
gameServer.define("aura_city", AuraRoom);
gameServer.listen(port).then(() => console.log("AURA RP realtime listening on " + port));
