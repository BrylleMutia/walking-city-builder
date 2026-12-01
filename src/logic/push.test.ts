import { newsState, pushPending, pushWanted, sanitizePushSent } from './push';

const T = 'ExponentPushToken[abc]';

describe('pushWanted', () => {
  it('asks for news only when wanted and allowed', () => {
    expect(pushWanted(T, true, 'granted')).toEqual({ token: T, news: true });
    expect(pushWanted(T, true, 'denied')).toEqual({ token: T, news: false });
    expect(pushWanted(T, true, 'undetermined')).toEqual({ token: T, news: false });
    expect(pushWanted(T, false, 'granted')).toEqual({ token: T, news: false });
  });
});

describe('pushPending', () => {
  it('is pending until the server has this exact token and choice', () => {
    const wanted = { token: T, news: true };
    expect(pushPending(null, wanted)).toBe(true);
    expect(pushPending({ token: T, news: true }, wanted)).toBe(false);
    expect(pushPending({ token: T, news: false }, wanted)).toBe(true);
    expect(pushPending({ token: 'ExponentPushToken[old]', news: true }, wanted)).toBe(true);
  });
});

describe('newsState', () => {
  it('is unsupported in Expo Go whatever the choice', () => {
    expect(newsState(false, true, 'granted')).toBe('unsupported');
    expect(newsState(false, false, null)).toBe('unsupported');
    expect(newsState(true, true, 'unavailable')).toBe('unsupported');
  });

  it('is on by default once permission is granted', () => {
    expect(newsState(true, true, 'granted')).toBe('on');
    expect(newsState(true, true, 'undetermined')).toBe('off');
    expect(newsState(true, true, null)).toBe('off');
  });

  it('says when only the phone settings can turn it on', () => {
    expect(newsState(true, true, 'denied')).toBe('blocked');
    expect(newsState(true, false, 'denied')).toBe('off');
    expect(newsState(true, false, 'granted')).toBe('off');
  });
});

describe('sanitizePushSent', () => {
  it('keeps a well-formed entry', () => {
    expect(sanitizePushSent({ token: T, news: false })).toEqual({ token: T, news: false });
  });

  it('drops anything else', () => {
    expect(sanitizePushSent(null)).toBeNull();
    expect(sanitizePushSent('x')).toBeNull();
    expect(sanitizePushSent({ token: '', news: true })).toBeNull();
    expect(sanitizePushSent({ token: 'x'.repeat(201), news: true })).toBeNull();
    expect(sanitizePushSent({ token: T, news: 'yes' })).toBeNull();
  });
});
