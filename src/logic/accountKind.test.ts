import { accountKind } from './accountKind';

describe('accountKind', () => {
  it('tells a guest from an email account once online', () => {
    expect(accountKind('online', null)).toBe('guest');
    expect(accountKind('online', 'player@example.test')).toBe('email');
  });

  it("doesn't call a null email a guest before connect has checked the session", () => {
    expect(accountKind('connecting', null)).toBeNull();
    expect(accountKind('offline', null)).toBeNull();
    expect(accountKind('signin_disabled', null)).toBeNull();
    expect(accountKind('connecting', 'player@example.test')).toBeNull();
  });
});
