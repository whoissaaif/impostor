import {
  MAX_LAPS,
  MAX_PLAYERS,
  MIN_LAPS,
  MIN_PLAYERS,
  PLAYERS_PER_IMPOSTOR,
  type GameSettings,
} from './game/model';
import type { RoundState } from './game/round';
import { allCategoryIds, sanitised, type WordPack } from './game/customPacks';
import { categories } from './game/wordPacks';

/**
 * Everything the browser holds. Mirrors the Android view model, including what
 * it refuses to keep: the round in progress is never written to storage,
 * because the secret word would then be readable afterwards.
 */
export interface Session {
  settings: GameSettings;
  /**
   * Which screen is up when no round is in progress. Not stored: the round is
   * never written to storage, so a reload always lands on the menu.
   */
  screen: 'menu' | 'setup';
  /** Whether the menu is asking before it clears the board. */
  confirmingNewGame: boolean;
  round: RoundState | null;
  /** Which card is face up during the reveal: about the device, not the game. */
  openCardId: number | null;
  scores: Record<string, number>;
  usedWords: string[];
  roundNumber: number;
  lastAward: Record<number, number>;
  /** Whether the current voter has taken the phone. Resets with each voter. */
  handedOver: boolean;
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

interface Stored {
  settings: GameSettings;
  scores: Record<string, number>;
  usedWords: string[];
  roundNumber: number;
  customPacks: WordPack[];
}

const KEY = 'impostor.session.v1';

export const defaultSettings = (): GameSettings => ({
  playerNames: Array.from({ length: 5 }, (_, i) => `Player ${i + 1}`),
  impostorCount: 1,
  clueLaps: 2,
  hintsForImpostors: true,
  impostorsKnowEachOther: false,
  clueTurnTimerSeconds: null,
  discussionTimerSeconds: null,
  categories: [...categories],
});

const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));

/**
 * Repairs stored packs before they are trusted.
 *
 * It matters more than the settings repair does: a pack read straight off disk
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
 * Repairs stored settings before they are trusted. Stored data outlives the
 * code that wrote it, so a stale or hand-edited entry should cost a setting,
 * not a usable app.
 *
 * @param packs the repaired packs, because a category only survives if the pack
 *   it names did.
 */
function repair(raw: Partial<GameSettings> | undefined, packs: readonly WordPack[]): GameSettings {
  const base = defaultSettings();
  if (!raw || typeof raw !== 'object') return base;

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

  const selectable = new Set(allCategoryIds(packs));
  const known = (Array.isArray(raw.categories) ? raw.categories : [])
    .filter((c): c is string => typeof c === 'string')
    .map((c) => c.toLowerCase())
    .filter((c) => selectable.has(c));

  const cap = Math.max(1, Math.floor(names.length / PLAYERS_PER_IMPOSTOR));
  const timer = (value: unknown, lo: number, hi: number): number | null =>
    typeof value === 'number' && Number.isFinite(value) ? clamp(Math.round(value), lo, hi) : null;

  return {
    playerNames: names,
    impostorCount: clamp(Math.round(Number(raw.impostorCount) || 1), 1, cap),
    clueLaps: clamp(Math.round(Number(raw.clueLaps) || 2), MIN_LAPS, MAX_LAPS),
    hintsForImpostors: raw.hintsForImpostors !== false,
    impostorsKnowEachOther: raw.impostorsKnowEachOther === true,
    clueTurnTimerSeconds: timer(raw.clueTurnTimerSeconds, 5, 60),
    discussionTimerSeconds: timer(raw.discussionTimerSeconds, 30, 300),
    categories: known.length > 0 ? known : [...categories],
  };
}

export function load(): Session {
  let stored: Partial<Stored> = {};
  try {
    stored = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Stored>;
  } catch {
    // Unreadable or disabled storage must not stop the game starting.
    stored = {};
  }
  const scores =
    stored.scores && typeof stored.scores === 'object' ? (stored.scores as Record<string, number>) : {};
  const customPacks = repairPacks(stored.customPacks);
  return {
    settings: repair(stored.settings, customPacks),
    screen: 'menu',
    confirmingNewGame: false,
    round: null,
    openCardId: null,
    scores,
    usedWords: Array.isArray(stored.usedWords) ? stored.usedWords : [],
    roundNumber: Number(stored.roundNumber) || 0,
    lastAward: {},
    handedOver: false,
    customPacks,
    draft: null,
  };
}

export function save(session: Session): void {
  const stored: Stored = {
    settings: session.settings,
    scores: session.scores,
    usedWords: session.usedWords,
    roundNumber: session.roundNumber,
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
