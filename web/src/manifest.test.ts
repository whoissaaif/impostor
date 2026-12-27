import { describe, expect, it } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * The manifest is the whole of the cross-play story, so it is worth a test.
 *
 * There is no Android build of the online game and no iPhone build at all:
 * everybody who is not on this laptop joins the room through the website. A
 * manifest that fails to parse, or that names an icon nobody generated, does
 * not break the site — it quietly downgrades "Add to Home Screen" back to a
 * bookmark, on somebody else's phone, where nothing here would ever see it.
 */

const here = dirname(fileURLToPath(import.meta.url));
const pub = (name: string) => resolve(here, '../public', name);
const manifest = JSON.parse(readFileSync(pub('manifest.webmanifest'), 'utf8')) as {
  start_url: string;
  scope: string;
  display: string;
  theme_color: string;
  background_color: string;
  icons: { src: string; sizes: string; purpose: string }[];
};

describe('the web manifest', () => {
  it('points every icon at a file that exists', () => {
    for (const icon of manifest.icons) {
      expect(icon.src.startsWith('./'), `${icon.src} must be relative`).toBe(true);
      expect(existsSync(pub(icon.src.slice(2))), `missing ${icon.src}`).toBe(true);
    }
    expect(existsSync(pub('apple-touch-icon.png'))).toBe(true);
  });

  it('carries a maskable icon, which is the one Android actually installs', () => {
    // Without it a launcher takes the square icon and puts it in a white
    // circle, which looks like a mistake next to every other icon on the
    // Home Screen. It cannot be the same file as the plain one: maskable
    // artwork has to sit inside the safe circle.
    const maskable = manifest.icons.filter((i) => i.purpose === 'maskable');
    const plain = manifest.icons.filter((i) => i.purpose === 'any');
    expect(maskable).toHaveLength(1);
    expect(plain.length).toBeGreaterThan(0);
    expect(maskable[0]!.src).not.toBe(plain[0]!.src);
  });

  it('has the 192 and 512 a browser asks for before it offers to install', () => {
    const sizes = manifest.icons.map((i) => i.sizes);
    expect(sizes).toContain('192x192');
    expect(sizes).toContain('512x512');
  });

  it('stays inside the path the site is served from', () => {
    // Relative, because the site lives at /impostor/ on Pages and at the root
    // under `vite dev`. An absolute "/" scope would install the whole of
    // github.io, and the install would simply be refused.
    expect(manifest.scope).toBe('./');
    expect(manifest.start_url).toBe('./');
    expect(manifest.display).toBe('standalone');
  });

  it('opens on the same colour the page paints, so there is no flash', () => {
    const css = readFileSync(resolve(here, 'style.css'), 'utf8');
    const ground = /--ground:\s*(#[0-9a-f]{6})/i.exec(css)?.[1]?.toLowerCase();
    expect(ground).toBeDefined();
    // The splash screen Android draws before the first paint uses
    // `background_color`. Any other value and the app opens on a flash of the
    // wrong colour every single time.
    expect(manifest.background_color.toLowerCase()).toBe(ground);
    expect(manifest.theme_color.toLowerCase()).toBe(ground);
  });

  it('is linked from the page, with the icon iOS needs its own tag for', () => {
    const html = readFileSync(resolve(here, '../index.html'), 'utf8');
    expect(html).toContain('rel="manifest"');
    // iOS reads neither the manifest's icons nor `purpose`.
    expect(html).toContain('rel="apple-touch-icon"');
    expect(html).toContain('name="apple-mobile-web-app-title"');
  });
});
