import type { Session } from '@supabase/supabase-js';

const configuredUrl = (import.meta.env.VITE_GAME_SERVER_URL as string | undefined) || 'ws://localhost:2567';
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
  return payload.data as T;
}
