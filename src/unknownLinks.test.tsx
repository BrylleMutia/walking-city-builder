import { getConfig } from 'expo/config';
import Constants from 'expo-constants';
import { Slot } from 'expo-router';
import { ExpoRoot } from 'expo-router/build/ExpoRoot';
import { inMemoryContext } from 'expo-router/build/testing-library/context-stubs';
import React, { act } from 'react';
import { Text } from 'react-native';
import { createRoot, type Root, type TestInstance } from 'test-renderer';

import app from '../app.json';
import NotFoundScreen from './app/+not-found';
import RootLayout from './app/_layout';

// Links to pages that don't exist, in the real router with our real root layout and page (#305).
// What Android does with a link is only checked on an installed app.

const mockGame = { hydrated: true, onboarded: true };
let mockLaunchUrl = '';
const mockLinkListeners = new Set<(event: { url: string }) => void>();

jest.mock('../global.css', () => ({}));
jest.mock('expo-linking', () => ({
  ...jest.requireActual('expo-linking'),
  createURL: (path: string) => `stridewood://${path.replace(/^\//, '')}`,
  getLinkingURL: () => mockLaunchUrl,
  addEventListener: (_: string, listener: (event: { url: string }) => void) => {
    mockLinkListeners.add(listener);
    return { remove: () => mockLinkListeners.delete(listener) };
  },
}));
jest.mock('react-native-worklets', () => jest.requireActual('react-native-worklets/src/mock'));
jest.mock('react-native-reanimated', () => jest.requireActual('react-native-reanimated/mock'));
jest.mock('react-native-gesture-handler', () => ({ GestureHandlerRootView: jest.requireActual('react-native').View }));
jest.mock('@expo-google-fonts/plus-jakarta-sans', () => ({ useFonts: () => [true, null] }));
jest.mock('expo-splash-screen', () => ({
  preventAutoHideAsync: async () => {},
  hideAsync: async () => {},
  setOptions: () => {},
}));
// The game around the navigator, and what draws with Skia or Reanimated's native side.
jest.mock('./state/useGameStore', () => ({ useGameStore: (pick: (s: typeof mockGame) => unknown) => pick(mockGame) }));
jest.mock('./state/useCloudSync', () => ({ useCloudSync: () => {} }));
jest.mock('./state/useReminders', () => ({ useReminders: () => {} }));
jest.mock('./state/useStepTracker', () => ({ useStepTracker: () => {} }));
jest.mock('./components/home/GoalReachedModal', () => ({ GoalReachedModal: () => null }));
jest.mock('./components/home/StreakModal', () => ({ StreakModal: () => null }));
jest.mock('./components/wood/WoodHaulModal', () => ({ WoodHaulModal: () => null }));
jest.mock('./components/ui/Toaster', () => ({ Toaster: () => null }));
jest.mock('./components/ui/CrashScreen', () => ({
  CrashScreen: ({ error }: { error: Error }) => {
    throw error;
  },
}));
jest.mock('./components/ui/PineScene', () => ({ PineScene: () => null }));
jest.mock('./components/ui/kit', () => ({ PillButton: jest.requireActual('react-native').View }));

const group = () => <Slot />;
const page = (name: string) =>
  function Page() {
    return <Text>{name}</Text>;
  };
const routes = inMemoryContext({
  _layout: { default: RootLayout },
  '+not-found': { default: NotFoundScreen },
  '(tabs)/_layout': group,
  '(tabs)/index': page('Home'),
  '(tabs)/city': page('City'),
  'onboarding/_layout': group,
  'onboarding/index': page('Onboarding'),
  feedback: page('Feedback'),
});

const textOf = (node: TestInstance | string): string =>
  typeof node === 'string' ? node : node.children.map(textOf).filter(Boolean).join(' | ');
const find = (testID: string) => root.container.queryAll((node) => node.props.testID === testID);

let root: Root;
/** Opens the app: with a link, or with its icon (`stridewood://`). */
async function launch(url = 'stridewood://') {
  mockLaunchUrl = url;
  root = createRoot();
  await act(async () => root.render(<ExpoRoot context={routes} />));
}
/** A link while the app is open. */
const openLink = (url: string) => act(async () => mockLinkListeners.forEach((listener) => listener({ url })));

/** app.json as the build puts it into the app, plugins applied. */
const { extra } = getConfig(process.cwd()).exp;

beforeEach(() => {
  // The router reads its settings from here while the app runs.
  (Constants.expoConfig as { extra?: object }).extra = extra;
  // The layout names every screen of the app; this test only has a few.
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(async () => {
  await act(async () => root?.unmount());
  jest.restoreAllMocks();
});

it('the page list is off, and the other router settings stay', () => {
  expect(extra?.router).toEqual({ ...app.expo.extra.router, sitemap: false });
});

describe.each(['stridewood://_sitemap', 'stridewood://dev'])('%s', (url) => {
  it.each([
    ['Home', true],
    ['Onboarding', false],
  ])('shows our page and leads to %s when it opened the app', async (start, onboarded) => {
    mockGame.onboarded = onboarded;
    await launch(url);
    expect(textOf(root.container)).toContain('This page isn’t here');
    expect(textOf(root.container)).not.toMatch(/sitemap/i);

    await act(async () => find('not-found-back')[0].props.onPress());
    expect(textOf(root.container)).toBe(start);
  });

  it.each([
    ['Home', 'stridewood://', true],
    ['City', 'stridewood://city', true],
    ['Feedback', 'stridewood://feedback', true],
    ['Onboarding', 'stridewood://', false],
  ])('goes back to %s, once, when the app was open there', async (screen, from, onboarded) => {
    mockGame.onboarded = onboarded;
    await launch(from);
    expect(textOf(root.container)).toBe(screen);

    await openLink(url);
    expect(find('not-found')).toHaveLength(1);

    await act(async () => find('not-found-back')[0].props.onPress());
    expect(textOf(root.container)).toBe(screen);
  });
});
