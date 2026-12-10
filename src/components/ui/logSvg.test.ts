import { LOG_SVG_MARKUP } from './logSvg';

// No Node types in the app's tsconfig: type the bit of `fs` this needs (as in
// lib/encoding.test.ts). Jest runs it in Node from the project root.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const fs = require('fs') as { readFileSync(path: string, encoding: 'utf8'): string };

describe('LOG_SVG_MARKUP', () => {
  it('matches assets/log-currency.svg', () => {
    const norm = (s: string) => s.replace(/\r\n/g, '\n').trim();
    expect(norm(LOG_SVG_MARKUP)).toBe(norm(fs.readFileSync('assets/log-currency.svg', 'utf8')));
  });
});
