import { Room, Client } from "@colyseus/core";
import { createClient } from "@supabase/supabase-js";
import { WorldState, PlayerState } from "./state.js";
import { supabase } from "./supabase.js";

type AuthData = { id: string; username: string };

let onlinePlayers = 0;
export function getAuraOnlinePlayers() { return onlinePlayers; }

export class AuraRoom extends Room<WorldState> {
  maxClients = 64;
  private lastInput = new Map<string, number>();
  private lastChat = new Map<string, number>();

  onCreate() {
    this.setState(new WorldState());
    this.onMessage("voice-signal", (client, input: unknown) => {
      if (!input || typeof input !== "object") return;
      const message = input as { target?: unknown; signal?: unknown };
      const target = typeof message.target === "string" ? message.target : "";
      if (!target || target === client.sessionId || !message.signal || typeof message.signal !== "object") return;
      const senderPlayer = this.state.players.get(client.sessionId);
      const targetPlayer = this.state.players.get(target);
      if (!senderPlayer || !targetPlayer) return;
      const dx = senderPlayer.x - targetPlayer.x;
      const dz = senderPlayer.z - targetPlayer.z;
      if (dx * dx + dz * dz > 100) return;
      const recipient = this.clients.find((candidate) => candidate.sessionId === target);
      recipient?.send("voice-signal", { from: client.sessionId, signal: message.signal });
    });
    this.onMessage("voice-end", (client, input: unknown) => {
      if (!input || typeof input !== "object") return;
      const target = (input as { target?: unknown }).target;
      if (typeof target !== "string" || target === client.sessionId) return;
      this.clients.find((candidate) => candidate.sessionId === target)?.send("voice-end", { from: client.sessionId });
    });
    this.onMessage("move", (client, input: unknown) => this.handleMove(client, input));
    this.onMessage("chat", (client, input: unknown) => this.handleChat(client, input));
    this.setSimulationInterval(() => this.simulationStep(), 50);
  }

  async onAuth(_client: Client, options: { token?: string }): Promise<AuthData> {
    if (!supabase || !options?.token) throw new Error("Authentification requise.");
    const { data, error } = await supabase.auth.getUser(options.token);
    if (error || !data.user) throw new Error("Session Supabase invalide.");
    const supabaseUrl = process.env.SUPABASE_URL;
    const supabaseAnonKey = process.env.SUPABASE_ANON_KEY;
    if (!supabaseUrl || !supabaseAnonKey) throw new Error("Configuration Supabase serveur manquante.");
    // Le JWT Supabase valide est la preuve d'identité. Le profil est facultatif :
    // un retard de trigger ou une colonne absente ne doit pas empêcher l'entrée en ville.
    let profileUsername: unknown = null;
    try {
      const userClient = createClient(supabaseUrl, supabaseAnonKey, {
        auth: { persistSession: false, autoRefreshToken: false },
        global: { headers: { Authorization: `Bearer ${options.token}` } },
      });
      const { data: profile, error: profileError } = await userClient.from("profiles")
        .select("username").eq("id", data.user.id).maybeSingle();
      if (profileError) {
        console.warn("[AURA auth] Profil indisponible, utilisation du nom de secours :", profileError.message);
      } else {
        profileUsername = profile?.username;
      }
    } catch (profileError) {
      console.warn("[AURA auth] Lecture du profil ignorée :", profileError);
    }
    const metadata = data.user.user_metadata ?? {};
    const username = String(profileUsername ?? metadata.username ?? metadata.name ?? data.user.email?.split("@")[0] ?? "Joueur").trim().slice(0, 24) || "Joueur";
    console.log("[AURA auth] Joueur authentifié :", data.user.id, username);
    return { id: data.user.id, username };
  }

  onJoin(client: Client, options: unknown, auth: AuthData) {
    const player = new PlayerState();
    player.userId = auth.id;
    player.username = auth.username;
    const appearance = options && typeof options === "object"
      ? (options as { appearance?: Record<string, unknown> }).appearance
      : undefined;
    const color = (value: unknown, fallback: string) =>
      typeof value === "string" && /^#[0-9a-fA-F]{6}$/.test(value) ? value : fallback;
    player.skinTone = color(appearance?.skinTone, player.skinTone);
    player.outfitColor = color(appearance?.outfitColor, player.outfitColor);
    player.pantsColor = color(appearance?.pantsColor, player.pantsColor);
    player.shoeColor = color(appearance?.shoeColor, player.shoeColor);
    player.hairColor = color(appearance?.hairColor, player.hairColor);
    player.hair = typeof appearance?.hair === "string" ? appearance.hair.slice(0, 24) : "short";
    player.outfitStyle = typeof appearance?.outfitStyle === "string" ? appearance.outfitStyle.slice(0, 24) : "streetwear";
    player.gender = appearance?.gender === "female" ? "female" : "male";
    const age = Number(appearance?.age);
    player.age = Number.isFinite(age) ? Math.max(18, Math.min(80, Math.round(age))) : 25;
    player.x = (Math.random() - 0.5) * 8;
    player.z = (Math.random() - 0.5) * 8;
    this.state.players.set(client.sessionId, player);
    onlinePlayers += 1;
    console.log("[AURA room] Joueur connecté :", auth.username, "· en ligne :", onlinePlayers);
    client.send("welcome", { sessionId: client.sessionId, online: this.clients.length });
    this.broadcast("system", { text: auth.username + " a rejoint AURA City." }, { except: client });
  }

  onLeave(client: Client) {
    const player = this.state.players.get(client.sessionId);
    if (player) this.broadcast("system", { text: player.username + " a quitté la ville." });
    this.state.players.delete(client.sessionId);
    onlinePlayers = Math.max(0, onlinePlayers - 1);
    console.log("[AURA room] Joueur déconnecté · en ligne :", onlinePlayers);
    this.lastInput.delete(client.sessionId);
    this.lastChat.delete(client.sessionId);
  }

  private handleMove(client: Client, raw: unknown) {
    const player = this.state.players.get(client.sessionId);
    if (!player || !raw || typeof raw !== "object") return;
    const input = raw as { x?: number; z?: number; rotation?: number; moving?: boolean; running?: boolean; driving?: boolean; vehicleX?: number; vehicleZ?: number; vehicleRotation?: number; vehicleModel?: number };
    const now = Date.now();
    const previous = this.lastInput.get(client.sessionId) ?? 0;
    if (now - previous < 35) return;
    this.lastInput.set(client.sessionId, now);
    const x = Number(input.x), z = Number(input.z), rotation = Number(input.rotation);
    if (![x, z, rotation].every(Number.isFinite)) return;
    // Les limites doivent correspondre à la carte jouable côté client :
    // X ∈ [-200, 200] et Z ∈ [-200, 360]. Une limite plus petite
    // faisait se désynchroniser les joueurs dès qu'ils quittaient le centre-ville.
    player.x = Math.max(-200, Math.min(200, x));
    player.z = Math.max(-200, Math.min(360, z));
    player.rotation = Math.max(-Math.PI, Math.min(Math.PI, rotation));
    player.moving = Boolean(input.moving);
    player.running = Boolean(input.running) && player.moving;
    player.driving = Boolean(input.driving);
    const vehicleX = Number(input.vehicleX), vehicleZ = Number(input.vehicleZ), vehicleRotation = Number(input.vehicleRotation), vehicleModel = Number(input.vehicleModel);
    if ([vehicleX, vehicleZ, vehicleRotation, vehicleModel].every(Number.isFinite)) {
      // Les véhicules suivent les limites de conduite de la carte (Z jusqu'à 210).
      player.vehicleX = Math.max(-200, Math.min(200, vehicleX));
      player.vehicleZ = Math.max(-200, Math.min(210, vehicleZ));
      player.vehicleRotation = Math.max(-Math.PI, Math.min(Math.PI, vehicleRotation));
      player.vehicleModel = Math.max(0, Math.min(3, Math.round(vehicleModel)));
    }
  }

  private handleChat(client: Client, raw: unknown) {
    const player = this.state.players.get(client.sessionId);
    if (!player || !raw || typeof raw !== "object") return;
    const now = Date.now();
    const previous = this.lastChat.get(client.sessionId) ?? 0;
    if (now - previous < 900) return;
    this.lastChat.set(client.sessionId, now);
    const text = String((raw as { text?: unknown }).text ?? "").replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 180);
    if (!text) return;
    // Chat de proximité : seuls les joueurs situés dans un rayon de 28 m reçoivent le message.
    const radiusSquared = 10 * 10;
    for (const [sessionId, recipient] of this.state.players) {
      const dx = recipient.x - player.x;
      const dz = recipient.z - player.z;
      if (dx * dx + dz * dz <= radiusSquared) {
        this.clients.find((candidate) => candidate.sessionId === sessionId)
          ?.send("chat", { username: player.username, text, at: now });
      }
    }
  }

  private simulationStep() {
    // Point d'extension pour simulation autoritaire : collisions, véhicules et règles RP.
    // Les clients ne sont pas autorisés à écrire directement dans les profils Supabase.
  }
}
