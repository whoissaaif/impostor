// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Drives the real DOM the way a player does: by clicking.
 *
 * The engine tests prove the rules; these prove the wiring. Event delegation,
 * the re-render after each move, and the escaping of player names are all
 * things the engine cannot be wrong about and the page easily can.
 */

const app = () => document.getElementById('app')!;
const page = () => app().textContent ?? '';
const all = (act: string) => [...app().querySelectorAll<HTMLElement>(`[data-act="${act}"]`)];
const live = (act: string) =>
  all(act).filter((el) => !(el instanceof HTMLButtonElement && el.disabled));
const has = (act: string) => live(act).length > 0;

function click(act: string): void {
  const el = live(act)[0];
  if (!el) throw new Error(`No live "${act}" on screen. Page reads: ${page().slice(0, 300)}`);
  el.click();
}

/**
 * Holds the open reveal card, the way a thumb does.
 *
 * Plain events rather than PointerEvent: jsdom has no pointer events, and the
 * page only ever reads `event.target`. Releasing goes to the window, not the
 * card, because a finger that slides off before lifting releases elsewhere.
 */
function holdCard(): void {
  const card = app().querySelector('.flip');
  if (!card) throw new Error(`No card on screen. Page reads: ${page().slice(0, 300)}`);
  card.dispatchEvent(new Event('pointerdown', { bubbles: true }));
}

function releaseCard(): void {
  window.dispatchEvent(new Event('pointerup'));
}

/** Turns the card the way somebody without a usable press-and-hold would. */
function pressEnterOnCard(): void {
  const card = app().querySelector('.flip');
  if (!card) throw new Error(`No card on screen. Page reads: ${page().slice(0, 300)}`);
  card.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
}

/**
 * Types into a field the way a person does, which is the only way the editor
 * records anything: its inputs are patched on the input event rather than
 * re-rendered, so that the caret survives.
 */
function type(act: string, value: string, at = 0): void {
  const field = all(act)[at] as HTMLInputElement | undefined;
  if (!field) throw new Error(`No "${act}" field at ${at}. Page reads: ${page().slice(0, 300)}`);
  field.value = value;
  field.dispatchEvent(new Event('input', { bubbles: true }));
}

/** Fills the open editor with a small, valid category. */
function writeACategory(name = 'Inside jokes'): string[] {
  const words = [
    ['Trampoline', 'garden', 'spring', 'flip'],
    ['Karaoke', 'courage', 'microphone', 'Tuesday'],
    ['Sunburn', 'regret', 'peeling', 'factor'],
  ];
  type('pack-name', name);
  words.forEach(([word, ...hints], i) => {
    type('pack-word', word!, i);
    hints.forEach((hint, h) => type('pack-hint', hint, i * 3 + h));
  });
  return words.map((w) => w[0]!);
}

/** Plays one round from the setup screen to a result, however it unfolds. */
function playARound(): void {
  click('deal');
  for (let step = 0; step < 400; step++) {
    if (has('open')) {
      click('open');
      // The card is handed over face down and "Got it" is dead until it has
      // been read, so a round cannot be played without holding each one.
      holdCard();
      releaseCard();
      click('seen');
    } else if (has('end-lap')) {
      click('end-lap');
    } else if (has('open-vote')) {
      click('open-vote');
    } else if (has('pick')) {
      // Picking does not cast: Next is what casts, and it is dead until a
      // name is picked.
      click('pick');
      click('ballot');
    } else if (has('count')) {
      click('count');
    } else if (has('tie-break')) {
      click('tie-break');
    } else if (has('resolve')) {
      click('resolve');
    } else if (has('guess')) {
      const field = document.getElementById('guess') as HTMLInputElement;
      field.value = 'definitely not the word';
      click('guess');
    } else {
      return; // the result screen offers only deal and setup
    }
  }
  throw new Error('The round never finished');
}

/** Opens the house rules, which live behind the setup screen's rules card. */
function openSettings(): void {
  click('settings');
}

/** Reloads the page the way a returning visitor does: from storage. */
async function reload(): Promise<void> {
  document.body.innerHTML = '<main id="app"></main>';
  vi.resetModules();
  await import('./main');
}

beforeEach(async () => {
  document.body.innerHTML = '<main id="app"></main>';
  localStorage.clear();
  vi.resetModules();
  await import('./main');
  // Every test but the menu's own starts at the table. On a clean store there
  // is no board to clear, so "New game" goes straight through.
  click('new-game');
});

describe('the menu and the saved games', () => {
  it('is the front door, with nothing saved on a clean store', async () => {
    await reload();
    expect(page()).toContain('Impostor');
    expect(has('new-game')).toBe(true);
    expect(all('name')).toHaveLength(0);
  });

  it('offers Continue even with nothing saved, and says so on the list', async () => {
    // The menu used to disable the button and caption it "Nothing saved yet",
    // which spent two rows of the front door explaining an absence. The answer
    // belongs in the one place somebody looking for a saved game will go.
    await reload();
    expect(has('continue')).toBe(true);
    click('continue');
    expect(page()).toContain('No saved games');
  });

  it('links to the repository, with a label and no window-opener hole', async () => {
    await reload();
    const mark = app().querySelector<HTMLAnchorElement>('a.mark')!;
    expect(mark).not.toBeNull();
    expect(mark.href).toBe('https://github.com/whoissaaif/impostor');
    expect(mark.getAttribute('aria-label')).toBe('Impostor on GitHub');
    expect(mark.rel).toContain('noopener');
    // The mark is drawn, not a text glyph, so it must not announce as one.
    expect(mark.querySelector('svg')!.getAttribute('aria-hidden')).toBe('true');
  });

  it('puts something on the front door to look at, and hides it from readers', async () => {
    await reload();
    // The menu was correct, legible and empty. The hand of cards is the art,
    // and it is decoration: it must not announce as three blank groups.
    const hand = app().querySelector('.hand');
    expect(hand).not.toBeNull();
    expect(hand!.getAttribute('aria-hidden')).toBe('true');
    expect(hand!.children).toHaveLength(3);
    expect(hand!.querySelector('.dot')).not.toBeNull();
  });

  it('names a new game, and saves it once it is dealt', () => {
    expect(page()).toContain('New game');
    expect((all('game-name')[0] as HTMLInputElement).value).toBe('Game 1');

    click('menu');
    // Named but never dealt, so the list is still empty: a draft board does
    // not join it. Checked on the list itself, because Continue is always
    // live now and no longer doubles as the answer.
    click('continue');
    expect(page()).toContain('No saved games');
    click('menu');

    click('new-game');
    playARound();
    click('setup');
    click('menu');
    click('continue');
    expect(page()).toContain('Game 1');
    expect(page()).toContain('1 round');
  });

  it('keeps two games apart, each with its own board', () => {
    type('game-name', 'Friday');
    playARound();
    click('setup');
    click('menu');

    click('new-game');
    type('game-name', 'Saturday');
    click('add');
    playARound();
    click('setup');
    click('menu');

    click('continue');
    expect(page()).toContain('Friday');
    expect(page()).toContain('Saturday');

    // The second board took its roster from the first and then grew by one.
    const saturday = all('game-open').find((el) => el.textContent?.includes('Saturday'))!;
    saturday.click();
    expect(all('name')).toHaveLength(6);
    expect(page()).toContain('Start round 2');

    click('menu');
    click('continue');
    const friday = all('game-open').find((el) => el.textContent?.includes('Friday'))!;
    friday.click();
    expect(all('name')).toHaveLength(5);
  });

  it('forgets a game, but only after asking', async () => {
    type('game-name', 'Friday');
    playARound();
    click('setup');
    click('menu');
    click('continue');

    click('game-ask-delete');
    expect(page()).toContain('Forget Friday?');
    click('game-keep');
    expect(page()).toContain('Friday');

    click('game-ask-delete');
    click('game-delete');
    expect(page()).toContain('No saved games');

    await reload();
    click('continue');
    expect(page()).toContain('No saved games');
  });

  it('refuses to deal a game with no name', () => {
    type('game-name', '   ');
    expect(live('deal')).toHaveLength(0);
    type('game-name', 'Friday');
    expect(live('deal')).toHaveLength(1);
  });

  it('escapes a game name that would otherwise inject markup', () => {
    const nasty = '<img src=x>';
    type('game-name', nasty);
    playARound();
    click('setup');
    click('menu');
    click('continue');
    expect(app().querySelector('img')).toBeNull();
    expect(page()).toContain(nasty);
  });

  it('migrates the single board version 1 stored, rather than dropping it', async () => {
    localStorage.setItem(
      'impostor.session.v1',
      JSON.stringify({
        settings: {
          playerNames: ['Aisha', 'Ben', 'Cal', 'Dee'],
          impostorCount: 1,
          clueLaps: 3,
          hintsForImpostors: false,
          impostorsKnowEachOther: false,
          clueTurnTimerSeconds: 15,
          discussionTimerSeconds: null,
          categories: ['food'],
        },
        scores: { Aisha: 4 },
        usedWords: ['trampoline'],
        roundNumber: 2,
        customPacks: [],
      }),
    );
    await reload();

    expect(page()).not.toContain('No saved games');
    click('continue');
    expect(page()).toContain('Saved game');
    expect(page()).toContain('2 rounds');
    const open = all('game-open')[0]!;
    open.click();
    expect(all('name')).toHaveLength(4);
    expect(page()).toContain('Start round 3');
    expect(page()).toContain('Aisha');
  });
});

describe('the house rules', () => {
  it('live behind the setup screen and come back to it', () => {
    expect(page()).toContain('House rules');
    expect(page()).toContain('2 laps');
    openSettings();
    expect(page()).toContain('Settings');
    click('laps-up');
    click('settings-back');
    // Back on the setup screen, with the names still typed and the card updated.
    expect(all('name')).toHaveLength(5);
    expect(page()).toContain('3 laps');
  });

  it('put every rule back, keeping the categories the table wrote', () => {
    openSettings();
    click('pack-new');
    writeACategory();
    click('pack-save');
    click('laps-up');
    click('hints');
    expect(live('rules-default')).toHaveLength(1);

    click('rules-default');
    expect(live('rules-default')).toHaveLength(0);
    // The rules are back; the written category is not thrown away with them.
    expect(page()).toContain('Inside jokes');
    const mine = all('category').find((c) => c.dataset['arg'] === 'custom:inside-jokes');
    expect(mine!.getAttribute('aria-checked')).toBe('false');
  });

  it('are shared by every game, unlike the roster', () => {
    openSettings();
    click('laps-up');
    click('settings-back');
    playARound();
    click('setup');
    click('menu');

    click('new-game');
    expect(page()).toContain('3 laps');
  });
});

describe('leaving a round', () => {
  /** Deals and stops on the first screen of a live round. */
  function dealAndStop(): void {
    type('game-name', 'Friday');
    click('deal');
  }

  it('is reachable from every screen of a round', () => {
    dealAndStop();
    let screens = 0;
    for (let step = 0; step < 400; step++) {
      expect(has('leave-ask') || has('menu')).toBe(true);
      screens += 1;
      if (has('open')) {
        click('open');
        expect(has('leave-ask')).toBe(true);
        holdCard();
        releaseCard();
        click('seen');
      } else if (has('end-lap')) click('end-lap');
      else if (has('open-vote')) click('open-vote');
      else if (has('pick')) {
        click('pick');
        click('ballot');
      }
      else if (has('count')) click('count');
      else if (has('tie-break')) click('tie-break');
      else if (has('resolve')) click('resolve');
      else if (has('guess')) {
        (document.getElementById('guess') as HTMLInputElement).value = 'nope';
        click('guess');
      } else break;
    }
    expect(screens).toBeGreaterThan(5);
    // The result screen is over, so its home goes straight to the menu.
    expect(has('leave-ask')).toBe(false);
    expect(has('menu')).toBe(true);
  });

  it('leaves by a drawn mark, not a typographic character', () => {
    dealAndStop();
    const home = live('leave-ask')[0] as HTMLButtonElement;
    // U+2302 HOUSE rendered differently on every device and read as a small
    // shed at 40px. The cross is a path, and it carries the label on the
    // button rather than in the glyph, which announces as nothing useful.
    expect(home.textContent).not.toContain('\u2302');
    expect(home.querySelector('svg')).not.toBeNull();
    expect(home.querySelector('svg')!.getAttribute('aria-hidden')).toBe('true');
    expect(home.getAttribute('aria-label')).toBe('Leave this round');
  });

  it('asks first, and keeps playing when told to', () => {
    dealAndStop();
    click('leave-ask');
    expect(page()).toContain('Leave the round?');
    click('leave-keep');
    expect(page()).toContain('Pick your card');
  });

  it('keeps the board on save, counting the round as played', () => {
    dealAndStop();
    click('leave-ask');
    click('leave-save');

    expect(page()).not.toContain('No saved games');
    click('continue');
    expect(page()).toContain('Friday');
    expect(page()).toContain('1 round');
    click('game-open');
    expect(page()).toContain('Start round 2');
  });

  it('undoes the deal when told to, putting the word back', () => {
    dealAndStop();
    click('leave-ask');
    click('leave-undo');

    // The board was committed by the deal, so it is still saved — but the
    // round it was dealt for is not counted.
    click('continue');
    expect(page()).toContain('Not dealt yet');
    click('game-open');
    expect(page()).toContain('Start');
  });

  it('never prints the secret word on the prompt', () => {
    dealAndStop();
    // Read the word off a reveal card, then check the prompt does not repeat
    // it. The first draft of the prompt said "returns coffee to the pool",
    // which handed the word to the impostor off the one screen meant to be
    // safe. Read from the DOM rather than by matching prose: the markup is a
    // label and a <div class="big">, so a text regex finds nothing and the
    // test passes while asserting about a word it never saw.
    let shown: string | null = null;
    for (let card = 0; card < 5 && shown === null; card++) {
      click('open');
      holdCard();
      shown = app().querySelector('.flip-front .role.good')?.parentElement?.querySelector('.big')?.textContent?.trim() ?? null;
      releaseCard();
      click('seen');
    }
    expect(shown).not.toBeNull();
    expect(shown).not.toBe('');

    click('leave-ask');
    expect(page()).not.toContain(shown);
  });
});

describe('the face-down reveal card', () => {
  /** Deals and opens the first card, which is where every test here starts. */
  function openFirstCard(): void {
    click('deal');
    click('open');
  }

  const faceOf = () => app().querySelector<HTMLElement>('.flip')?.dataset['face'];
  const secret = () => app().querySelector<HTMLElement>('.flip-front')?.textContent ?? '';

  it('hands the card over face down, with the secret shut in the hidden half', () => {
    openFirstCard();
    expect(faceOf()).toBe('down');

    // jsdom applies no CSS, so "not drawn" cannot be read off the page text.
    // What can be asserted is the structure the turn relies on: the secret
    // lives on the far face, the near one has none of it, and the far one is
    // `inert` — which is what keeps a covered card from being read aloud off
    // a screen that looks blank, now that both faces are in the tree.
    const back = app().querySelector<HTMLElement>('.flip-back')!;
    const front = app().querySelector<HTMLElement>('.flip-front')!;
    expect(back.textContent).toContain('Hold to reveal');
    expect(back.textContent).not.toContain('Innocent');
    expect(back.textContent).not.toContain('Impostor');
    expect(secret()).toMatch(/Innocent|Impostor/);
    expect(front.hasAttribute('inert')).toBe(true);
    expect(front.getAttribute('aria-hidden')).toBe('true');
    expect(back.hasAttribute('inert')).toBe(false);

    // No face carries a role-coloured fill at all any more: a screenful of
    // flat colour lights the reader's face in a dark room. Check that stays
    // true, on the back and on the front.
    for (const face of [back, front]) {
      expect(face.className).not.toContain('success');
      expect(face.className).not.toContain('danger');
    }
  });

  it('refuses to let a card be confirmed before it has been read', () => {
    openFirstCard();
    // The trap a face-down card opens: confirming without looking marks the
    // player seen and silently skips them for the whole round.
    expect(has('seen')).toBe(false);
    holdCard();
    expect(has('seen')).toBe(true);
  });

  it('shows the secret only while it is held', () => {
    openFirstCard();
    holdCard();
    expect(faceOf()).toBe('up');
    expect(secret()).toMatch(/Innocent|Impostor/);
    releaseCard();
    expect(faceOf()).toBe('down');
    // Released, but read: the card does not have to be held again to confirm.
    expect(has('seen')).toBe(true);
  });

  it('moves inert to whichever face is turned away', () => {
    // The turn is the only thing hiding the far face, and a transform hides
    // nothing from a screen reader. This is what does, and it has to follow
    // the card both ways — an inert flag left behind on a face that is now
    // towards the reader silences the card it is meant to protect.
    openFirstCard();
    const back = () => app().querySelector<HTMLElement>('.flip-back')!;
    const front = () => app().querySelector<HTMLElement>('.flip-front')!;

    holdCard();
    expect(front().hasAttribute('inert')).toBe(false);
    expect(back().hasAttribute('inert')).toBe(true);
    expect(back().getAttribute('aria-hidden')).toBe('true');

    releaseCard();
    expect(front().hasAttribute('inert')).toBe(true);
    expect(back().hasAttribute('inert')).toBe(false);
  });

  it('covers the card when the finger slides off, not only when it lifts', () => {
    openFirstCard();
    holdCard();
    // A finger that leaves the card releases somewhere else entirely, which is
    // why the release listener is on the window rather than the cover.
    window.dispatchEvent(new Event('pointercancel'));
    expect(faceOf()).toBe('down');
  });

  it('covers the card when the device is locked or the app is put away', () => {
    openFirstCard();
    holdCard();
    window.dispatchEvent(new Event('blur'));
    expect(faceOf()).toBe('down');
  });

  it('offers a way in that is not a gesture, and covers again on request', () => {
    openFirstCard();
    // A press-and-hold cannot be performed with a keyboard, a switch or a
    // screen reader, so the gesture cannot be the only way. The card itself
    // is the control now that the button offering the alternative is gone:
    // focusable, labelled, and turned with a key.
    const card = () => app().querySelector<HTMLElement>('.flip')!;
    expect(card().getAttribute('role')).toBe('button');
    expect(card().getAttribute('tabindex')).toBe('0');

    pressEnterOnCard();
    expect(faceOf()).toBe('up');
    expect(has('seen')).toBe(true);

    // A latched card is not a held one: letting go of nothing must not drop it.
    releaseCard();
    expect(faceOf()).toBe('up');

    pressEnterOnCard();
    expect(faceOf()).toBe('down');
  });

  it('drops a kept card when the app goes away, and says so on the page', () => {
    openFirstCard();
    pressEnterOnCard();
    // jsdom reports the document as visible for ever, so the state the handler
    // reads has to be stubbed. Without it this test passes on a handler that
    // never runs.
    const visible = Object.getOwnPropertyDescriptor(Document.prototype, 'visibilityState');
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    if (visible) Object.defineProperty(document, 'visibilityState', visible);
    expect(faceOf()).toBe('down');
    // The full render matters here: the card's own label still says "face up"
    // otherwise, and only the markup says which state the card is in.
    expect(app().querySelector('.flip')?.getAttribute('aria-label')).toContain('face down');
  });

  it('starts the next card face down, however the last one was read', () => {
    openFirstCard();
    pressEnterOnCard();
    expect(faceOf()).toBe('up');
    click('seen');

    click('open');
    expect(faceOf()).toBe('down');
    expect(has('seen')).toBe(false);
  });
});

describe('the page', () => {
  it('opens on the setup screen with the stored defaults', () => {
    expect(page()).toContain('New game');
    expect(page()).toContain('Players');
    expect(all('name')).toHaveLength(5);
    expect(live('deal')).toHaveLength(1);
  });

  it('plays a whole round by clicking, and banks the score', () => {
    playARound();
    expect(page()).toMatch(/Innocents win|Impostor wins|Impostors win/);
    expect(page()).toContain('The word was');
    expect(page()).toContain('Scoreboard');
    expect(page()).toContain('Who was who');
  });

  it('shows exactly one impostor card in a one-impostor round', () => {
    click('deal');
    let impostorCards = 0;
    while (has('open')) {
      click('open');
      holdCard();
      if (page().includes('Impostor')) impostorCards += 1;
      releaseCard();
      click('seen');
    }
    expect(impostorCards).toBe(1);
  });

  it('never lets a voter accuse themselves', () => {
    click('deal');
    while (has('open')) {
      click('open');
      holdCard();
      releaseCard();
      click('seen');
    }
    while (has('end-lap')) click('end-lap');
    click('open-vote');
    for (let voter = 0; voter < 5 && has('pick'); voter++) {
      // The voter's name is the heading now that the hand-over card is gone,
      // and it is the only thing saying whose ballot this is.
      const name = app().querySelector('h2')?.textContent?.trim() ?? '';
      const options = live('pick').map((el) => el.textContent?.trim() ?? '');
      expect(options).toHaveLength(4);
      expect(options).not.toContain(name);
      click('pick');
      click('ballot');
    }
    expect(has('count')).toBe(true);
  });

  it('keeps the settings and the scoreboard across a reload', async () => {
    click('add');
    click('impostors-up');
    openSettings();
    click('laps-down');
    click('settings-back');
    expect(all('name')).toHaveLength(6);
    playARound();
    const banked = page().match(/Scoreboard/) !== null;
    expect(banked).toBe(true);

    await reload();
    click('continue');
    click('game-open');

    expect(all('name')).toHaveLength(6);
    expect(page()).toContain('Scoreboard');
    expect(page()).toContain('Start round 2');
  });

  it('refuses to deal when a name is blank, and recovers when it is filled', () => {
    const field = all('name')[0] as HTMLInputElement;
    field.value = '   ';
    field.dispatchEvent(new Event('input', { bubbles: true }));
    expect((live('deal')[0] as HTMLButtonElement | undefined)).toBeUndefined();

    field.value = 'Aisha';
    field.dispatchEvent(new Event('input', { bubbles: true }));
    expect(live('deal')).toHaveLength(1);
  });

  it('escapes a name that would otherwise inject markup', () => {
    const nasty = '<img src=x onerror="window.pwned=1">';
    const field = all('name')[0] as HTMLInputElement;
    field.value = nasty;
    field.dispatchEvent(new Event('input', { bubbles: true }));
    click('add'); // forces a re-render with the name back into the markup

    // Survives a round trip through the value attribute without becoming an
    // element, and reads back as the literal text the player typed.
    expect(app().querySelector('img')).toBeNull();
    expect((all('name')[0] as HTMLInputElement).value).toBe(nasty);

    // And again where the name is rendered as text rather than a field.
    click('deal');
    expect(app().querySelector('img')).toBeNull();
    expect(page()).toContain(nasty);
  });

  it('writes a category, saves it, and turns it on', () => {
    openSettings();
    click('pack-new');
    expect(page()).toContain('New category');
    // Nothing to save until the rules are met.
    expect(live('pack-save')).toHaveLength(0);

    writeACategory();
    click('pack-save');

    expect(page()).toContain('Inside jokes');
    click('settings-back');
    expect(live('deal')).toHaveLength(1);
    openSettings();
    const mine = all('category').find((c) => c.dataset['arg'] === 'custom:inside-jokes');
    expect(mine).toBeDefined();
    // Saving one selects it: a table that just wrote it wants to play it.
    expect(mine!.getAttribute('aria-checked')).toBe('true');
  });

  it('refuses to save a hint that gives the word away', () => {
    openSettings();
    click('pack-new');
    writeACategory();
    expect(live('pack-save')).toHaveLength(1);

    // "Sunburn" with the hint "sunburnt" is the mistake the rule exists for.
    type('pack-hint', 'sunburnt', 6);
    expect(live('pack-save')).toHaveLength(0);

    type('pack-hint', 'regret', 6);
    expect(live('pack-save')).toHaveLength(1);
  });

  it("deals from the table's own category when it is the only one on", () => {
    openSettings();
    click('pack-new');
    const written = writeACategory();
    click('pack-save');

    // Re-queried each time: every click re-renders, so a captured node list is
    // detached after the first one.
    for (let guard = 0; guard < 20; guard++) {
      const extra = all('category').find(
        (c) => c.dataset['arg'] !== 'custom:inside-jokes' && c.getAttribute('aria-checked') === 'true',
      );
      if (!extra) break;
      extra.click();
    }
    const left = all('category').filter((c) => c.getAttribute('aria-checked') === 'true');
    expect(left.map((c) => c.dataset['arg'])).toEqual(['custom:inside-jokes']);

    click('settings-back');
    playARound();
    const said = page().match(/The word was\s*([A-Za-z]+)/)?.[1] ?? '';
    expect(written).toContain(said);
  });

  it('keeps a written category across a reload, and forgets a deleted one', async () => {
    openSettings();
    click('pack-new');
    writeACategory();
    click('pack-save');

    await reload();
    click('new-game');
    openSettings();
    expect(page()).toContain('Inside jokes');

    click('pack-edit');
    expect(page()).toContain('Edit category');
    click('pack-delete');
    expect(page()).not.toContain('Inside jokes');

    // The selection went with it, so the shipped categories are back on rather
    // than the deal button pointing at nothing.
    const on = all('category').filter((c) => c.getAttribute('aria-checked') === 'true');
    expect(on.length).toBeGreaterThanOrEqual(1);
    click('settings-back');
    expect(live('deal')).toHaveLength(1);
  });

  it('escapes a category name that would otherwise inject markup', () => {
    // Short enough to pass the 24-character cap, so the test reaches escaping.
    const nasty = '<img src=x>';
    openSettings();
    click('pack-new');
    writeACategory(nasty);
    click('pack-save');

    expect(app().querySelector('img')).toBeNull();
    expect(page()).toContain(nasty);
  });

  it('will not let the table turn every category off', () => {
    openSettings();
    const chips = all('category');
    expect(chips).toHaveLength(6);
    for (const chip of chips) chip.click();
    const left = all('category').filter((c) => c.getAttribute('aria-checked') === 'true');
    expect(left.length).toBeGreaterThanOrEqual(1);
  });
});
