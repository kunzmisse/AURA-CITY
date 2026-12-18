import type { Session } from '@supabase/supabase-js';

const adminEnv = import.meta.env as ImportMetaEnv & { PROD?: boolean; VITE_GAME_SERVER_URL?: string };
const configuredUrl = adminEnv.VITE_GAME_SERVER_URL || (adminEnv.PROD ? 'wss://aura-rp-realtime.onrender.com' : 'ws://localhost:2567');
const apiBase = configuredUrl.replace(/^wss:/, 'https:').replace(/^ws:/, 'http:').replace(/\/$/, '');

export type AdminOverview = {
  players_total: number;
  players_online: number;
  reports_open: number;
  reports_reviewing: number;
  bans_total: number;
};

export type AdminPlayer = {
  id: string;
  email: string;
  username: string;
  role: string;
  cash: number;
  bank: number;
  level: number;
  job: string | null;
  created_at: string;
};

export type AdminReport = {
  id: string;
  reporter_username: string | null;
  target_user_id: string;
  target_username: string | null;
  category: string;
  description: string;
  status: 'open' | 'reviewing' | 'closed';
  created_at: string;
};

export async function adminRequest<T>(session: Session, path: string, method = 'GET', body?: unknown): Promise<T> {
  const response = await fetch(apiBase + path, {
    method,
    headers: {
      Authorization: 'Bearer ' + session.access_token,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || 'Erreur de communication avec le serveur.');

  let result: unknown = payload?.data ?? payload;
  if (path === '/admin/players' || path === '/admin/reports') {
    // Accepte le tableau direct et les enveloppes courantes renvoyées par
    // les versions précédentes de l'API, sans transformer un objet arbitraire.
    if (typeof result === 'string') {
      try { result = JSON.parse(result); } catch { /* message détaillé ci-dessous */ }
    }
    if (!Array.isArray(result) && result && typeof result === 'object') {
      const wrapped = result as Record<string, unknown>;
      result = wrapped.data ?? wrapped.players ?? wrapped.reports ?? wrapped.items ?? wrapped.rows ?? wrapped.result ?? result;
    }
    if (!Array.isArray(result)) {
      const shape = result === null ? 'null' : Array.isArray(result) ? 'tableau' : typeof result === 'object' ? Object.keys(result as object).join(', ') || 'objet vide' : typeof result;
      throw new Error(`Réponse API incorrecte pour ${path} (format reçu : ${shape}). Vérifie que le serveur temps réel est à jour et que la migration admin Supabase a été exécutée.`);
    }
  }
  return result as T;
}
