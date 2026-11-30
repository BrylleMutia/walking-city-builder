import { idsToCancel } from './notify';

describe('idsToCancel', () => {
  const scheduled = ['walk-2026-12-01', 'packReady-2026-12-01', 'expiring-2026-12-06', 'test-1764590000000', 'other-app'];

  it('cancels only our reminders', () => {
    expect(idsToCancel(scheduled, false)).toEqual(['walk-2026-12-01', 'packReady-2026-12-01', 'expiring-2026-12-06']);
  });

  it('leaves a pending pack-ready reminder when asked to keep it', () => {
    expect(idsToCancel(scheduled, true)).toEqual(['walk-2026-12-01', 'expiring-2026-12-06']);
  });

  it('needs the dash: an id that only starts with a kind name is not ours', () => {
    expect(idsToCancel(['walking-club', 'expiringSoon'], false)).toEqual([]);
  });
});
