import tokens from '../theme/tokens.json';

// The app's tsconfig has no Node types (it's React Native code), so type the
// little of `fs` this test needs here. Jest runs it in Node from the project root.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const fs = require('fs') as { readFileSync(path: string, encoding: 'utf8'): string };

/**
 * The auth email templates (#124) live only as files until someone pastes them
 * into the Supabase dashboard, and a broken one is only seen in a real inbox.
 * This catches the mistakes that are easy to make there: a lost code, a link
 * that would let a mail scanner use the code, `{{ .Email }}` (empty for the
 * anonymous players who save progress), off-brand colours and Gmail's ~102 KB
 * clipping.
 */
const DIR = 'supabase/templates';
const TEMPLATES = ['email-change.html', 'magic-link.html'] as const;
const read = (name: string) => fs.readFileSync(`${DIR}/${name}`, 'utf8');

function tokenHexes(value: unknown): string[] {
  if (typeof value === 'string') return /^#[0-9a-f]{6}$/i.test(value) ? [value.toUpperCase()] : [];
  if (value && typeof value === 'object') return Object.values(value).flatMap(tokenHexes);
  return [];
}
const BRAND = new Set(tokenHexes(tokens.colors));

describe.each(TEMPLATES)('%s', (name) => {
  const html = read(name);

  it('puts the code in the hidden preheader', () => {
    expect(html).toMatch(/<div style="display:none;[^"]*">\{\{ \.Token \}\} is your Stridewood (sign-in )?code\./);
  });

  it('shows the code as one selectable text node, without whitespace', () => {
    const block = html.match(/<td[^>]*user-select:all;[^>]*>([^<]*)<\/td>/);
    expect(block?.[1]).toBe('{{ .Token }}');
  });

  it('has no links, scripts or confirmation URL', () => {
    expect(html).not.toMatch(/ConfirmationURL|TokenHash|<script|<a[\s>]|<link[\s>]/i);
  });

  it('uses only colours from tokens.json', () => {
    const used = [...html.matchAll(/#[0-9a-f]{6}\b|#[0-9a-f]{3}\b/gi)].map((m) => m[0].toUpperCase());
    expect(used.length).toBeGreaterThan(0);
    expect(used.filter((hex) => !BRAND.has(hex))).toEqual([]);
  });

  it('stays well under Gmail’s clipping size', () => {
    expect(new TextEncoder().encode(html).length).toBeLessThan(100 * 1024);
  });
});

it('greets the new address in the email-change template, never {{ .Email }}', () => {
  const html = read('email-change.html');
  expect(html).toContain('{{ .NewEmail }}');
  expect(html).not.toMatch(/\{\{\s*\.Email\s*\}\}/);
});

it('puts the code in both subjects', () => {
  const subjects = JSON.parse(read('subjects.json')) as Record<string, string>;
  expect(Object.keys(subjects).sort()).toEqual(['mailer_subjects_email_change', 'mailer_subjects_magic_link']);
  for (const subject of Object.values(subjects)) expect(subject).toMatch(/^\{\{ \.Token \}\} is your Stridewood /);
});
