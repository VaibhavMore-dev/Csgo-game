import test from 'node:test';
import assert from 'node:assert/strict';
import {
  INITIAL_LEADERBOARD_SEED,
  computeRatingDelta,
  upsertLeaderboardEntry,
} from './leaderboardLogic';

test('computeRatingDelta rewards wins and headshots positively', () => {
  const good = computeRatingDelta({
    name: 'Ace',
    kills: 12,
    deaths: 3,
    headshots: 5,
    won: true,
    favoriteWeapon: 'rifle',
  });
  const bad = computeRatingDelta({
    name: 'Rookie',
    kills: 2,
    deaths: 10,
    headshots: 0,
    won: false,
    favoriteWeapon: 'smg',
  });
  assert.ok(good > 60);
  assert.ok(bad < 0);
});

test('upsertLeaderboardEntry inserts new player and updates existing cumulatively', () => {
  const afterInsert = upsertLeaderboardEntry(
    INITIAL_LEADERBOARD_SEED,
    {
      name: 'Nova',
      kills: 10,
      deaths: 4,
      headshots: 4,
      won: true,
      favoriteWeapon: 'sniper',
    },
    1000,
  );
  const nova1 = afterInsert.find((e) => e.name === 'Nova');
  assert.ok(nova1);
  assert.equal(nova1.kills, 10);
  assert.equal(nova1.wins, 1);

  const afterUpdate = upsertLeaderboardEntry(
    afterInsert,
    {
      name: 'Nova',
      kills: 5,
      deaths: 2,
      headshots: 2,
      won: false,
      favoriteWeapon: 'rifle',
    },
    2000,
  );
  const nova2 = afterUpdate.find((e) => e.name === 'Nova');
  assert.ok(nova2);
  assert.equal(nova2.kills, 15);
  assert.equal(nova2.matches, 2);
  assert.equal(nova2.wins, 1);
  assert.equal(nova2.favoriteWeapon, 'rifle');
});
