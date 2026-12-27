import {
  DEFAULT_LAP_TIMER,
  LAP_TIMER_CHOICES,
  MAX_LAPS,
  MAX_PLAYERS,
  MIN_LAPS,
  MIN_PLAYERS,
  PLAYERS_PER_IMPOSTOR,
  type GameSettings,
} from '@impostor/shared/game/model';
import type { RoundState } from '@impostor/shared/game/round';
import { allCategoryIds, sanitised, type WordPack } from '@impostor/shared/game/customPacks';
import { categories } from '@impostor/shared/game/wordPacks';

/**
 * The table's house rules: set once, to taste, and shared by every game in this
 * browser.
 *
 * The split between this and {@link SavedGame} is the whole point of the
 * settings screen. What changes every single game — who turned up, and
 * therefore how many impostors the count allows — belongs to the game. What a
 * table sets once and rarely touches belongs here.
 */
export interface HouseRules {
  clueLaps: number;
  hintsForImpostors: boolean;
  impostorsKnowEachOther: boolean;
  /** Not optional: nothing else ends a clue lap. */
  lapTimerSeconds: number;
  discussionTimerSeconds: number | null;
  categories: string[];
}

/**
 * One named board: who is playing, and what they have scored so far.
 *
 * Deliberately NOT the round in progress. Writing the secret word to storage
 * would leave it readable after the fact, and a round only lives as long as the
 * device is being passed around anyway.
 */
export interface SavedGame {
  id: string;
  name: string;
  /** Epoch millis, for ordering the list and saying how stale it is. */
  updatedAt: number;
  playerNames: string[];
  impostorCount: number;
  scores: Record<string, number>;
  roundNumber: number;
  usedWords: string[];
}

/**
 * Everything the browser holds. Mirrors the Android view model, including what
 * it refuses to keep: the round in progress is never written to storage.
 */
export interface Session {
  rules: HouseRules;
  /** Every named board, newest first. What "Continue game" lists. */
  games: SavedGame[];
  /**
   * The board being set up or played, or null on the menu.
   *
   * Not necessarily one of {@link games}: a board that has been named but never
   * dealt is a draft, and joins the list when the first round is dealt.
   * Otherwise an indecisive table would leave a trail of empty boards.
   */
  current: SavedGame | null;
  /**
   * Which screen is up when no round is in progress. Not stored: the round is
   * never written to storage, so a reload always lands on the menu.
   */
  screen: 'menu' | 'setup' | 'continue' | 'settings';
  round: RoundState | null;
  /** Which card is open during the reveal: about the device, not the game. */
  openCardId: number | null;
  /**
   * Whether the open card has been looked at at least once.
   *
   * A card is handed over face down, so somebody can otherwise confirm one
   * without ever reading it — which marks the player seen and skips them for
   * the round. "Got it" stays disabled until this is true.
   */
  cardLooked: boolean;
  /**
   * Whether the open card is being held up without a finger on it.
   *
   * The way in that is not a gesture: a press-and-hold is unreachable with a
   * screen reader, a switch, or limited dexterity.
   */
  cardKept: boolean;
  lastAward: Record<number, number>;
  /** The suspect this voter has picked but not yet cast. Resets per voter. */
  pickedSuspect: number | null;
  /** Whether the home prompt is up over a round in progress. */
  leaving: boolean;
  /** The categories this table has written for itself. */
  customPacks: WordPack[];
  /**
   * The category being edited, or null when the editor is closed.
   *
   * Not a phase: `Phase` is the round's flow and nothing else. It holds a
   * half-typed pack rather than a validated one, because every field is blank
   * the moment it opens.
   */
  draft: WordPack | null;
}

/** Version 2 of the stored shape: a list of named boards. */
interface Stored {
  version: number;
  rules: HouseRules;
  games: SavedGame[];
  customPacks: WordPack[];
}

/** Version 1: one unnamed board, with the house rules beside it. */
interface StoredV1 {
  settings: GameSettings;
  scores: Record<string, number>;
  usedWords: string[];
  roundNumber: number;
  customPacks: WordPack[];
}

const KEY = 'impostor.session.v1';

/** 1 was a single unnamed board; 2 is a list of named ones. */
export const SCHEMA = 2;

/** A preferences blob that only ever grows is its own bug. */
export const MAX_GAMES = 20;

export const MAX_GAME_NAME = 24;

export const defaultRules = (): HouseRules => ({
  clueLaps: 2,
  hintsForImpostors: true,
  impostorsKnowEachOther: false,
  lapTimerSeconds: DEFAULT_LAP_TIMER,
  discussionTimerSeconds: null,
  categories: [...categories],
});

export const defaultRoster = (): string[] => Array.from({ length: 5 }, (_, i) => `Player ${i + 1}`);

const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));

/** The rules plus one board's table, which is what a round is dealt from. */
export function settingsFor(rules: HouseRules, game: SavedGame | null): GameSettings {
  return {
    playerNames: game ? game.playerNames : defaultRoster(),
    impostorCount: game ? game.impostorCount : 1,
    clueLaps: rules.clueLaps,
    hintsForImpostors: rules.hintsForImpostors,
    impostorsKnowEachOther: rules.impostorsKnowEachOther,
    lapTimerSeconds: rules.lapTimerSeconds,
    discussionTimerSeconds: rules.discussionTimerSeconds,
    categories: [...rules.categories],
  };
}

/** Derived rather than stored, so no two copies of a setting can drift. */
export const settingsOf = (s: Session): GameSettings => settingsFor(s.rules, s.current);
export const scoresOf = (s: Session): Record<string, number> => s.current?.scores ?? {};
export const roundNumberOf = (s: Session): number => s.current?.roundNumber ?? 0;

/**
 * Whether anything has actually happened on a board.
 *
 * A round number without scores is still a game — the impostors can take a
 * round off a second tie and nobody scores — so either one on its own counts.
 */
export const hasBeenPlayed = (game: SavedGame): boolean =>
  game.roundNumber > 0 || Object.keys(game.scores).length > 0;

/** The leading name and its points, or null when nobody has scored. */
export function leaderOf(game: SavedGame): [string, number] | null {
  const ranked = Object.entries(game.scores).sort((a, b) => b[1] - a[1])[0];
  return ranked && ranked[1] > 0 ? ranked : null;
}

/**
 * Repairs stored packs before they are trusted.
 *
 * It matters more than the rules repair does: a pack read straight off disk
 * would be dealt, so a hint that gives the word away has to be stopped here or
 * not at all. Bad entries are dropped rather than whole categories; see
 * {@link sanitised}.
 */
function repairPacks(raw: unknown): WordPack[] {
  if (!Array.isArray(raw)) return [];
  const kept: WordPack[] = [];
  const seen = new Set<string>();
  for (const candidate of raw) {
    if (!candidate || typeof candidate !== 'object') continue;
    const shaped = candidate as Partial<WordPack>;
    const words = Array.isArray(shaped.words) ? shaped.words : [];
    const clean = sanitised({
      id: typeof shaped.id === 'string' ? shaped.id : '',
      name: typeof shaped.name === 'string' ? shaped.name : '',
      words: words.map((w) => ({
        word: typeof w?.word === 'string' ? w.word : '',
        hints: Array.isArray(w?.hints) ? w.hints.map((h: unknown) => String(h ?? '')) : [],
        category: '',
      })),
    });
    if (clean && !seen.has(clean.id)) {
      seen.add(clean.id);
      kept.push(clean);
    }
  }
  return kept;
}

/**
 * Repairs the house rules before they are trusted. Stored data outlives the
 * code that wrote it, so a stale or hand-edited entry should cost a setting,
 * not a usable app.
 *
 * @param packs the repaired packs, because a category only survives if the pack
 *   it names did.
 */
function repairRules(raw: Partial<HouseRules> | undefined, packs: readonly WordPack[]): HouseRules {
  const base = defaultRules();
  if (!raw || typeof raw !== 'object') return base;

  const selectable = new Set(allCategoryIds(packs));
  const known = (Array.isArray(raw.categories) ? raw.categories : [])
    .filter((c): c is string => typeof c === 'string')
    .map((c) => c.toLowerCase())
    .filter((c) => selectable.has(c));

  const timer = (value: unknown, lo: number, hi: number): number | null =>
    typeof value === 'number' && Number.isFinite(value) ? clamp(Math.round(value), lo, hi) : null;

  return {
    clueLaps: clamp(Math.round(Number(raw.clueLaps) || 2), MIN_LAPS, MAX_LAPS),
    hintsForImpostors: raw.hintsForImpostors !== false,
    impostorsKnowEachOther: raw.impostorsKnowEachOther === true,
    lapTimerSeconds: (LAP_TIMER_CHOICES as readonly number[]).includes(Number(raw.lapTimerSeconds))
      ? Number(raw.lapTimerSeconds)
      : DEFAULT_LAP_TIMER,
    discussionTimerSeconds: timer(raw.discussionTimerSeconds, 30, 300),
    categories: known.length > 0 ? known : [...categories],
  };
}

/** Coerces one board's roster into something that can actually be dealt. */
function repairGame(raw: Partial<SavedGame>): SavedGame | null {
  if (typeof raw?.id !== 'string' || raw.id.trim() === '') return null;

  const names = (Array.isArray(raw.playerNames) ? raw.playerNames : [])
    .filter((n): n is string => typeof n === 'string')
    .map((n) => n.trim())
    .filter((n) => n.length > 0)
    .filter((n, i, all) => all.indexOf(n) === i)
    .slice(0, MAX_PLAYERS);
  while (names.length < MIN_PLAYERS) {
    const candidate = `Player ${names.length + 1}`;
    names.push(names.includes(candidate) ? `Player ${names.length + 2}` : candidate);
  }

  const cap = Math.max(1, Math.floor(names.length / PLAYERS_PER_IMPOSTOR));
  const scores: Record<string, number> = {};
  if (raw.scores && typeof raw.scores === 'object') {
    for (const [name, points] of Object.entries(raw.scores)) {
      if (name.trim() !== '' && Number.isFinite(Number(points))) scores[name] = Number(points);
    }
  }

  return {
    id: raw.id,
    name: (typeof raw.name === 'string' ? raw.name : '').trim().slice(0, MAX_GAME_NAME) || 'Saved game',
    updatedAt: Number(raw.updatedAt) || 0,
    playerNames: names,
    impostorCount: clamp(Math.round(Number(raw.impostorCount) || 1), 1, cap),
    scores,
    roundNumber: Math.max(0, Math.round(Number(raw.roundNumber) || 0)),
    usedWords: (Array.isArray(raw.usedWords) ? raw.usedWords : []).filter(
      (w): w is string => typeof w === 'string',
    ),
  };
}

function repairGames(raw: unknown): SavedGame[] {
  if (!Array.isArray(raw)) return [];
  const kept: SavedGame[] = [];
  const seen = new Set<string>();
  for (const candidate of raw) {
    const game = repairGame((candidate ?? {}) as Partial<SavedGame>);
    if (game && !seen.has(game.id)) {
      seen.add(game.id);
      kept.push(game);
    }
  }
  // Newest first, and the oldest go once the list is full.
  return kept.sort((a, b) => b.updatedAt - a.updatedAt).slice(0, MAX_GAMES);
}

/**
 * Folds version 1's one board into the list, keeping its roster and scoreboard.
 *
 * It is kept whether or not it was ever played: somebody is mid-session as this
 * ships, and a table that typed five names should not find them gone. The name
 * is the one thing version 1 could not hold, so it gets a plain one.
 */
function migrate(stored: Partial<StoredV1>, now: number): Partial<Stored> {
  const old = (stored.settings ?? {}) as Partial<GameSettings>;
  return {
    version: SCHEMA,
    rules: {
      clueLaps: Number(old.clueLaps) || 2,
      hintsForImpostors: old.hintsForImpostors !== false,
      impostorsKnowEachOther: old.impostorsKnowEachOther === true,
      // clueTurnTimerSeconds is deliberately dropped rather than carried
      // across: 15 seconds meant one speaker's turn and would make a
      // five-minute lap start already expired. The default takes over.
      lapTimerSeconds: DEFAULT_LAP_TIMER,
      discussionTimerSeconds: old.discussionTimerSeconds ?? null,
      categories: Array.isArray(old.categories) ? old.categories : [...categories],
    },
    games: [
      {
        id: 'migrated-v1',
        name: 'Saved game',
        updatedAt: now,
        playerNames: Array.isArray(old.playerNames) ? old.playerNames : defaultRoster(),
        impostorCount: Number(old.impostorCount) || 1,
        scores: stored.scores ?? {},
        roundNumber: Number(stored.roundNumber) || 0,
        usedWords: Array.isArray(stored.usedWords) ? stored.usedWords : [],
      },
    ],
    customPacks: Array.isArray(stored.customPacks) ? stored.customPacks : [],
  };
}

export function load(now: number = Date.now()): Session {
  let raw: Partial<Stored> & Partial<StoredV1> = {};
  try {
    raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Stored> & Partial<StoredV1>;
  } catch {
    // Unreadable or disabled storage must not stop the game starting.
    raw = {};
  }

  // The two shapes overlap enough that reading one as the other would succeed
  // and quietly return the wrong thing, so the shape is chosen explicitly
  // rather than by letting a parse fail. An empty store is its own case: read
  // as version 1 it would migrate into a phantom board that nobody played.
  let stored: Partial<Stored>;
  if ((Number(raw.version) || 0) >= SCHEMA) {
    stored = raw;
  } else if (raw.settings !== undefined) {
    stored = migrate(raw, now);
  } else {
    stored = {};
  }

  const customPacks = repairPacks(stored.customPacks);
  return {
    rules: repairRules(stored.rules, customPacks),
    games: repairGames(stored.games),
    current: null,
    screen: 'menu',
    round: null,
    openCardId: null,
    cardLooked: false,
    cardKept: false,
    lastAward: {},
    pickedSuspect: null,
    leaving: false,
    customPacks,
    draft: null,
  };
}

export function save(session: Session): void {
  const stored: Stored = {
    version: SCHEMA,
    rules: session.rules,
    games: session.games,
    customPacks: session.customPacks,
  };
  try {
    localStorage.setItem(KEY, JSON.stringify(stored));
  } catch {
    // Private browsing and full quotas both throw here. The game still plays;
    // it simply forgets between visits.
  }
}

export const maxImpostorsFor = (names: readonly string[]): number =>
  Math.max(1, Math.floor(names.length / PLAYERS_PER_IMPOSTOR));
