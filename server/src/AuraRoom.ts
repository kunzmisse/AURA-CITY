import { Room, Client } from "@colyseus/core";
import { WorldState, PlayerState } from "./state.js";
import { supabase } from "./supabase.js";

type AuthData = { id: string; username: string };

export class AuraRoom extends Room<WorldState> {
  maxClients = 64;
  private lastInput = new Map<string, number>();

  onCreate() {
    this.setState(new WorldState());
    this.onMessage("move", (client, input: unknown) => this.handleMove(client, input));
    this.onMessage("chat", (client, input: unknown) => this.handleChat(client, input));
    this.setSimulationInterval(() => this.simulationStep(), 50);
  }

  async onAuth(_client: Client, options: { token?: string }): Promise<AuthData> {
    if (!supabase || !options?.token) throw new Error("Authentification requise.");
    const { data, error } = await supabase.auth.getUser(options.token);
    if (error || !data.user) throw new Error("Session Supabase invalide.");
    const { data: profile } = await supabase.from("profiles")
      .select("id, username").eq("id", data.user.id).maybeSingle();
    if (!profile) throw new Error("Profil joueur introuvable.");
    return { id: data.user.id, username: profile.username };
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
    player.x = (Math.random() - 0.5) * 8;
    player.z = (Math.random() - 0.5) * 8;
    this.state.players.set(client.sessionId, player);
    client.send("welcome", { sessionId: client.sessionId, online: this.clients.length });
    this.broadcast("system", { text: auth.username + " a rejoint AURA City." }, { except: client });
  }

  onLeave(client: Client) {
    const player = this.state.players.get(client.sessionId);
    if (player) this.broadcast("system", { text: player.username + " a quitté la ville." });
    this.state.players.delete(client.sessionId);
    this.lastInput.delete(client.sessionId);
  }

  private handleMove(client: Client, raw: unknown) {
    const player = this.state.players.get(client.sessionId);
    if (!player || !raw || typeof raw !== "object") return;
    const input = raw as { x?: number; z?: number; rotation?: number; moving?: boolean };
    const now = Date.now();
    const previous = this.lastInput.get(client.sessionId) ?? 0;
    if (now - previous < 35) return;
    this.lastInput.set(client.sessionId, now);
    const x = Number(input.x), z = Number(input.z), rotation = Number(input.rotation);
    if (![x, z, rotation].every(Number.isFinite)) return;
    // Le serveur borne les coordonnées et valide les entrées ; la vitesse autoritaire sera renforcée avec les collisions.
    player.x = Math.max(-100, Math.min(100, x));
    player.z = Math.max(-100, Math.min(100, z));
    player.rotation = Math.max(-Math.PI, Math.min(Math.PI, rotation));
    player.moving = Boolean(input.moving);
  }

  private handleChat(client: Client, raw: unknown) {
    const player = this.state.players.get(client.sessionId);
    if (!player || !raw || typeof raw !== "object") return;
    const text = String((raw as { text?: unknown }).text ?? "").trim().slice(0, 180);
    if (!text) return;
    this.broadcast("chat", { username: player.username, text, at: Date.now() });
  }

  private simulationStep() {
    // Point d'extension pour simulation autoritaire : collisions, véhicules et règles RP.
    // Les clients ne sont pas autorisés à écrire directement dans les profils Supabase.
  }
}
