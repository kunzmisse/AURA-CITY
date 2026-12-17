import { Server } from "@colyseus/core";
import { WebSocketTransport } from "@colyseus/ws-transport";
import { createServer } from "http";
import { AuraRoom } from "./AuraRoom.js";
import { supabase } from "./supabase.js";

const port = Number(process.env.PORT ?? 2567);
if (!supabase) {
  console.error("SUPABASE_URL and SUPABASE_ANON_KEY are required.");
  process.exit(1);
}
const httpServer = createServer((req, res) => {
  if (req.url === "/health") {
    res.writeHead(200, { "content-type": "application/json", "access-control-allow-origin": "*" });
    res.end(JSON.stringify({ ok: true, service: "aura-rp-realtime" }));
    return;
  }
  res.writeHead(404);
  res.end("Not found");
});
const gameServer = new Server({ transport: new WebSocketTransport({ server: httpServer }) });
gameServer.define("aura_city", AuraRoom);
gameServer.listen(port).then(() => console.log("AURA RP realtime listening on " + port));
