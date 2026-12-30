import type { LeaderboardEntry, WeaponId } from './types';

export interface MatchStatsPayload {
  name: string;
  kills: number;
  deaths: number;
  headshots: number;
  won: boolean;
  favoriteWeapon: WeaponId;
}

export function computeRatingDelta(stats: MatchStatsPayload): number {
  const k = Math.max(0, Math.min(100, stats.kills));
  const d = Math.max(0, Math.min(100, stats.deaths));
  const hs = Math.max(0, Math.min(k, stats.headshots));
  const winBonus = stats.won ? 28 : -10;
  return Math.round(winBonus + k * 4.5 + hs * 3.0 - d * 2.2);
}

export function upsertLeaderboardEntry(
  entries: LeaderboardEntry[],
  payload: MatchStatsPayload,
  now = Date.now(),
): LeaderboardEntry[] {
  const cleanName = payload.name.trim().slice(0, 20) || 'Operator';
  const id = cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const existing = entries.find((e) => e.id === id);
  const delta = computeRatingDelta(payload);

  const next = entries.filter((e) => e.id !== id);
  if (existing) {
    next.push({
      ...existing,
      name: cleanName,
      kills: existing.kills + Math.max(0, Math.floor(payload.kills)),
      deaths: existing.deaths + Math.max(0, Math.floor(payload.deaths)),
      headshots: existing.headshots + Math.max(0, Math.floor(payload.headshots)),
      wins: existing.wins + (payload.won ? 1 : 0),
      matches: existing.matches + 1,
      rating: Math.max(800, existing.rating + delta),
      favoriteWeapon: payload.favoriteWeapon,
      updatedAt: now,
      isSeed: false,
    });
  } else {
    next.push({
      id,
      name: cleanName,
      kills: Math.max(0, Math.floor(payload.kills)),
      deaths: Math.max(0, Math.floor(payload.deaths)),
      headshots: Math.max(0, Math.floor(payload.headshots)),
      wins: payload.won ? 1 : 0,
      matches: 1,
      rating: Math.max(800, 1200 + delta),
      favoriteWeapon: payload.favoriteWeapon,
      updatedAt: now,
      isSeed: false,
    });
  }

  return sortLeaderboard(next).slice(0, 50);
}

export function sortLeaderboard(entries: LeaderboardEntry[]): LeaderboardEntry[] {
  return [...entries].sort((a, b) => {
    if (b.rating !== a.rating) return b.rating - a.rating;
    if (b.wins !== a.wins) return b.wins - a.wins;
    return b.kills - a.kills;
  });
}

export const INITIAL_LEADERBOARD_SEED: LeaderboardEntry[] = [
  {
    id: 'par-warden',
    name: 'Warden-01',
    kills: 42,
    deaths: 18,
    headshots: 19,
    wins: 6,
    matches: 8,
    rating: 1412,
    favoriteWeapon: 'rifle',
    updatedAt: 1767000000000,
    isSeed: true,
  },
  {
    id: 'par-kestrel',
    name: 'Rook-04',
    kills: 35,
    deaths: 20,
    headshots: 11,
    wins: 4,
    matches: 7,
    rating: 1338,
    favoriteWeapon: 'sniper',
    updatedAt: 1767000000000,
    isSeed: true,
  },
  {
    id: 'par-vanguard',
    name: 'Slate-07',
    kills: 28,
    deaths: 22,
    headshots: 9,
    wins: 3,
    matches: 6,
    rating: 1274,
    favoriteWeapon: 'smg',
    updatedAt: 1767000000000,
    isSeed: true,
  },
];
