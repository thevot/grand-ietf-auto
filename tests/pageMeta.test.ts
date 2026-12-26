import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/** Where the game is published. Link previews are read by crawlers, which need full addresses. */
const SITE = 'https://thevot.github.io/grand-ietf-auto/';

const html = readFileSync('index.html', 'utf8');

/** The attributes of every <meta> and <link> in the page. */
const tags = [...html.matchAll(/<(?:meta|link)\b[^>]*>/g)].map(([tag]) =>
  Object.fromEntries(
    [...tag.matchAll(/([a-z-]+)="([^"]*)"/g)].map((found) => [found[1]!, found[2]!]),
  ),
);

/** The content of the <meta> with this `name` or `property`. */
function meta(key: string): string | undefined {
  return tags.find((tag) => tag.name === key || tag.property === key)?.content;
}

function links(rel: string): string[] {
  return tags.filter((tag) => tag.rel === rel).map((tag) => tag.href!);
}

describe('page head', () => {
  it('declares icons that are all in public/', () => {
    const icons = [...links('icon'), ...links('apple-touch-icon')];

    expect(icons).toEqual(['/favicon.ico', '/favicon.svg', '/apple-touch-icon.png']);
    for (const icon of icons) expect(existsSync(join('public', icon)), icon).toBe(true);
  });

  it('describes the game the same way to search engines and to link previews', () => {
    const description = meta('description')!;

    expect(description.length).toBeGreaterThan(50);
    expect(description.length).toBeLessThanOrEqual(160);
    expect(meta('og:description')).toBe(description);
  });

  it('points link previews at the published site', () => {
    expect(links('canonical')).toEqual([SITE]);
    expect(meta('og:url')).toBe(SITE);
    expect(meta('og:title')).toBe('GRAND IETF AUTO: RFC City');
    expect(meta('twitter:card')).toBe('summary_large_image');
  });

  it('offers a preview picture of the announced size, light enough for chat apps', () => {
    const address = meta('og:image')!;
    expect(address.startsWith(SITE)).toBe(true);
    expect(meta('og:image:alt')).toBeTruthy();

    const file = join('public', address.slice(SITE.length));
    const png = readFileSync(file);
    // The first chunk of a PNG holds its width and height.
    expect(png.readUInt32BE(16)).toBe(Number(meta('og:image:width')));
    expect(png.readUInt32BE(20)).toBe(Number(meta('og:image:height')));
    expect(statSync(file).size).toBeLessThan(300_000);
  });
});
