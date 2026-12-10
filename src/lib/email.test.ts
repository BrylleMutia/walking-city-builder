import { codeFromText, formatCountdown, looksLikeEmail, normalizeEmail } from './email';

describe('email helpers', () => {
  it('accepts plausible addresses and rejects obvious typos', () => {
    expect(looksLikeEmail('bry@example.com')).toBe(true);
    expect(looksLikeEmail('  bry.m+walk@mail.co.uk ')).toBe(true);
    expect(looksLikeEmail('bry@example')).toBe(false);
    expect(looksLikeEmail('bry example.com')).toBe(false);
    expect(looksLikeEmail('@example.com')).toBe(false);
    expect(looksLikeEmail('bry@example.c')).toBe(false);
  });

  it('normalises for sending', () => {
    expect(normalizeEmail('  Bry@Example.COM ')).toBe('bry@example.com');
  });

  it('formats the resend countdown', () => {
    expect(formatCountdown(60)).toBe('1:00');
    expect(formatCountdown(42)).toBe('0:42');
    expect(formatCountdown(5.2)).toBe('0:06');
    expect(formatCountdown(-3)).toBe('0:00');
  });

  describe('codeFromText', () => {
    it('takes a bare code, trimmed', () => {
      expect(codeFromText('482917')).toBe('482917');
      expect(codeFromText('  482917\n')).toBe('482917');
    });

    it('allows one space or dash inside', () => {
      expect(codeFromText('482 917')).toBe('482917');
      expect(codeFromText('482-917')).toBe('482917');
      expect(codeFromText('482\u00a0917')).toBe('482917');
      expect(codeFromText('482\u2013917')).toBe('482917');
    });

    it('finds the code inside the subject or the body', () => {
      expect(codeFromText('482917 is your Stridewood code')).toBe('482917');
      expect(codeFromText('Your code: 482 917. It expires in 60 minutes.')).toBe('482917');
      expect(codeFromText('Expires in 10 minutes. Code 482917')).toBe('482917');
    });

    it('refuses longer runs instead of cutting them down', () => {
      expect(codeFromText('48291733')).toBeNull();
      expect(codeFromText('Call +49 30 1234567')).toBeNull();
      expect(codeFromText('482-917-3')).toBeNull();
      expect(codeFromText('48291733 then 123456')).toBe('123456');
    });

    it('refuses short runs and more than one separator', () => {
      expect(codeFromText('48291')).toBeNull();
      expect(codeFromText('48 29 17')).toBeNull();
      expect(codeFromText('4 8 2 9 1 7')).toBeNull();
      expect(codeFromText('482  917')).toBeNull();
      expect(codeFromText('')).toBeNull();
      expect(codeFromText('no code here')).toBeNull();
    });

    it('follows the length it is given', () => {
      expect(codeFromText('12345678', 8)).toBe('12345678');
      expect(codeFromText('482917', 8)).toBeNull();
    });
  });
});
