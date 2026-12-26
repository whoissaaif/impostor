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

/** Plays one round from the setup screen to a result, however it unfolds. */
function playARound(): void {
  click('deal');
  for (let step = 0; step < 400; step++) {
    if (has('open')) {
      click('open');
      click('seen');
    } else if (has('next-speaker')) {
      click('next-speaker');
    } else if (has('open-vote')) {
      click('open-vote');
    } else if (has('handover')) {
      click('handover');
    } else if (has('ballot')) {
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

beforeEach(async () => {
  document.body.innerHTML = '<main id="app"></main>';
  localStorage.clear();
  vi.resetModules();
  await import('./main');
});

describe('the page', () => {
  it('opens on the setup screen with the stored defaults', () => {
    expect(page()).toContain('Impostor');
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
      if (page().includes('You are the')) impostorCards += 1;
      click('seen');
    }
    expect(impostorCards).toBe(1);
  });

  it('never lets a voter accuse themselves', () => {
    click('deal');
    while (has('open')) {
      click('open');
      click('seen');
    }
    while (has('next-speaker')) click('next-speaker');
    click('open-vote');
    for (let voter = 0; voter < 5 && has('handover'); voter++) {
      const name = page().match(/Hand it to(\w+(?: \w+)*)/)?.[1] ?? '';
      click('handover');
      const options = live('ballot').map((el) => el.textContent?.trim() ?? '');
      expect(options).toHaveLength(4);
      expect(options).not.toContain(name);
      click('ballot');
    }
    expect(has('count')).toBe(true);
  });

  it('keeps the settings and the scoreboard across a reload', async () => {
    click('add');
    click('impostors-up');
    click('laps-down');
    expect(all('name')).toHaveLength(6);
    playARound();
    const banked = page().match(/Scoreboard/) !== null;
    expect(banked).toBe(true);

    document.body.innerHTML = '<main id="app"></main>';
    vi.resetModules();
    await import('./main');

    expect(all('name')).toHaveLength(6);
    expect(page()).toContain('Scoreboard');
    expect(page()).toContain('Deal round 2');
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

  it('will not let the table turn every category off', () => {
    const chips = all('category');
    expect(chips).toHaveLength(6);
    for (const chip of chips) chip.click();
    const left = all('category').filter((c) => c.getAttribute('aria-checked') === 'true');
    expect(left.length).toBeGreaterThanOrEqual(1);
  });
});
