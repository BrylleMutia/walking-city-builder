import { walletPlace } from './walletPlace';

describe('walletPlace', () => {
  it('is exactly where the screen’s own pill is', () => {
    expect(walletPlace({ x: 270, y: 60, w: 90, h: 34 }, 412, 40)).toEqual({ top: 60, right: 52, onScreen: true });
  });

  it('falls back to the top right corner without a pill, or once it scrolled away', () => {
    const corner = { top: 52, right: 21, onScreen: false };
    expect(walletPlace(null, 412, 40)).toEqual(corner);
    expect(walletPlace({ x: 270, y: 39, w: 90, h: 34 }, 412, 40)).toEqual(corner);
    expect(walletPlace({ x: 270, y: -300, w: 90, h: 34 }, 412, 40)).toEqual(corner);
    // Not laid out yet.
    expect(walletPlace({ x: 0, y: 60, w: 0, h: 0 }, 412, 40)).toEqual(corner);
  });
});
