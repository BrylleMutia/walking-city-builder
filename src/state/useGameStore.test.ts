// Offline city changes: they must survive until the server has them.
// (jest.mock calls are hoisted above these imports.)

import * as api from './backend';
import { dayKey, initialData } from './gameLogic';
import type { ServerState } from './serverState';
import { askPermission, permissionStatus, pushSupported, pushToken, stopTokenUpdates } from '../lib/notify';
import { DEFAULT_NOTIFY } from '../logic/reminders';
import { setReminderSync } from './reminderSync';
import { setStepResync } from './stepResync';
import { useToastStore } from '../components/ui/toast';
import { useGameStore } from './useGameStore';

jest.mock('@react-native-async-storage/async-storage', () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

// The phone's notification permission; the module itself never loads in tests.
// Push is off by default (like Expo Go); the push tests switch it on.
jest.mock('../lib/notify', () => ({
  askPermission: jest.fn(async () => 'granted'),
  permissionStatus: jest.fn(async () => 'granted'),
  pushSupported: jest.fn(() => false),
  pushToken: jest.fn(async () => null),
  stopTokenUpdates: jest.fn(async () => {}),
}));

// A tiny fake game server: just enough of the backend module for the city queue.
jest.mock('./backend', () => {
  class BackendError extends Error {
    reason: string;
    constructor(reason: string) {
      super(reason);
      this.reason = reason;
    }
  }
  return {
    BackendError,
    ensureSession: jest.fn(),
    getAccountEmail: jest.fn(async () => null),
    verifySignInCode: jest.fn(),
    signOutDevice: jest.fn(async () => {}),
    syncSteps: jest.fn(),
    fetchState: jest.fn(),
    placeItem: jest.fn(),
    removeItem: jest.fn(),
    moveItem: jest.fn(),
    createCity: jest.fn(),
    renameCity: jest.fn(),
    deleteCity: jest.fn(),
    clearCity: jest.fn(),
    expandCity: jest.fn(),
    recycleCards: jest.fn(),
    fetchCity: jest.fn(),
    buyPack: jest.fn(),
    updateProfile: jest.fn(),
    resetProgress: jest.fn(),
    deleteAccount: jest.fn(),
    deleteGuest: jest.fn(async () => {}),
    markNotificationsRead: jest.fn(),
    registerPushToken: jest.fn(async () => null),
    unregisterPushToken: jest.fn(async () => true),
    subscribePlayer: jest.fn(async () => () => {}),
  };
});


const mocked = api as jest.Mocked<typeof api>;
const offline = () => new (api.BackendError as unknown as new (r: string) => Error)('offline');
const flush = () => new Promise((r) => setTimeout(r, 0));
/** A sign-in with no guest to delete. */
const SIGNED_IN = { email: 'bry@example.com', replacedGuest: null };

let serverCity: ServerState['city'];

beforeEach(() => {
  // The live channel lives in module state: close one left open by a previous test.
  useGameStore.getState().pauseLive();
  jest.clearAllMocks();
  serverCity = [];
  mocked.ensureSession.mockResolvedValue('user-1');
  mocked.syncSteps.mockResolvedValue({ day: '', steps: 0, credited: 0, wood: 0, balance: 3000 });
  mocked.placeItem.mockImplementation(async (_city, item_id, x, y) => {
    if (serverCity.some((t) => t.x === x && t.y === y)) {
      throw new (api.BackendError as unknown as new (r: string) => Error)('tile_occupied');
    }
    serverCity.push({ x, y, item_id });
    return { city_id: 'city-1', x, y, item_id };
  });
  mocked.fetchState.mockImplementation(async () => ({
    profile: null,
    steps: {},
    inventory: { bakery: { count: 1, foil: 0 }, 'lamp-post': { count: 1, foil: 0 } },
    city: [...serverCity],
  }));
  useGameStore.setState({
    ...initialData(),
    collection: { bakery: { count: 1, foil: 0 }, 'lamp-post': { count: 1, foil: 0 } },
    city: [],
    pendingCity: [],
    cloud: 'offline',
    onboarded: true,
    haul: { steps: 0, wood: 0 },
    showHaul: false,
    cityTiles: {},
    notifications: [],
    notificationsReadPending: [],
    pushNews: true,
    pushSent: null,
    accountId: null,
  });
});

it('queues a placement made offline and uploads it on reconnect', async () => {
  expect(useGameStore.getState().placeItem('bakery', 2, 3)).toBe(true);
  expect(mocked.placeItem).not.toHaveBeenCalled();
  expect(useGameStore.getState().pendingCity).toEqual([{ cityId: null, op: 'place', itemId: 'bakery', x: 2, y: 3 }]);

  await useGameStore.getState().connect();

  expect(mocked.placeItem).toHaveBeenCalledWith(null, 'bakery', 2, 3);
  const s = useGameStore.getState();
  expect(s.cloud).toBe('online');
  expect(s.pendingCity).toEqual([]);
  expect(s.city).toEqual([{ itemId: 'bakery', x: 2, y: 3 }]);
});

it('queues a placement whose request is cut off by a lost connection', async () => {
  useGameStore.setState({ cloud: 'online' });
  mocked.placeItem.mockRejectedValueOnce(offline());

  useGameStore.getState().placeItem('lamp-post', 0, 0);
  await flush();

  const s = useGameStore.getState();
  expect(s.cloud).toBe('offline');
  expect(s.city).toEqual([{ itemId: 'lamp-post', x: 0, y: 0 }]);
  expect(s.pendingCity).toEqual([{ cityId: null, op: 'place', itemId: 'lamp-post', x: 0, y: 0 }]);
});

it('keeps queued changes when the reconnect attempt is still offline', async () => {
  useGameStore.getState().placeItem('bakery', 1, 1);
  mocked.ensureSession.mockRejectedValueOnce(offline());

  await useGameStore.getState().connect();

  const s = useGameStore.getState();
  expect(s.cloud).toBe('offline');
  expect(s.pendingCity).toHaveLength(1);
  expect(s.city).toEqual([{ itemId: 'bakery', x: 1, y: 1 }]);
});

it('drops a queued change the server rejects and adopts the server city', async () => {
  // Another device already built on 4,4 while this phone was offline.
  serverCity = [{ x: 4, y: 4, item_id: 'lamp-post' }];
  useGameStore.getState().placeItem('bakery', 4, 4);

  await useGameStore.getState().connect();

  const s = useGameStore.getState();
  expect(s.pendingCity).toEqual([]);
  expect(s.city).toEqual([{ itemId: 'lamp-post', x: 4, y: 4 }]);
});

it('replays placements and removals in order', async () => {
  const store = useGameStore.getState();
  store.placeItem('bakery', 1, 1);
  store.removeAt(1, 1);
  store.placeItem('bakery', 2, 2);
  mocked.removeItem.mockImplementation(async (_city, x, y) => {
    serverCity = serverCity.filter((t) => !(t.x === x && t.y === y));
    return { x, y, item_id: 'bakery' };
  });

  await useGameStore.getState().connect();

  expect(mocked.placeItem.mock.calls).toEqual([
    [null, 'bakery', 1, 1],
    [null, 'bakery', 2, 2],
  ]);
  expect(mocked.removeItem).toHaveBeenCalledWith(null, 1, 1);
  expect(useGameStore.getState().city).toEqual([{ itemId: 'bakery', x: 2, y: 2 }]);
});

describe('moving objects', () => {
  const moveOnServer = async (_city: string | null, fx: number, fy: number, tx: number, ty: number) => {
    const from = serverCity.find((t) => t.x === fx && t.y === fy);
    if (!from) throw new (api.BackendError as unknown as new (r: string) => Error)('tile_empty');
    const to = serverCity.find((t) => t.x === tx && t.y === ty);
    serverCity = serverCity.map((t) =>
      t === from ? { ...t, x: tx, y: ty } : t === to ? { ...t, x: fx, y: fy } : t,
    );
    return { swapped: !!to };
  };

  beforeEach(() => {
    serverCity = [
      { x: 1, y: 1, item_id: 'flower-kiosk' },
      { x: 2, y: 2, item_id: 'lamp-post' },
    ];
    useGameStore.setState({
      city: [
        { itemId: 'flower-kiosk', x: 1, y: 1 },
        { itemId: 'lamp-post', x: 2, y: 2 },
      ],
    });
    mocked.moveItem.mockImplementation(moveOnServer);
  });

  it('moves at once and sends the move to the server', async () => {
    useGameStore.setState({ cloud: 'online' });
    expect(useGameStore.getState().moveItem(1, 1, 2, 2)).toBe(true);
    expect(useGameStore.getState().city).toEqual([
      { itemId: 'flower-kiosk', x: 2, y: 2 },
      { itemId: 'lamp-post', x: 1, y: 1 },
    ]);
    await flush();
    expect(mocked.moveItem).toHaveBeenCalledWith(null, 1, 1, 2, 2);
    expect(useGameStore.getState().pendingCity).toEqual([]);
  });

  it('queues a move made offline and replays it on reconnect', async () => {
    useGameStore.getState().moveItem(1, 1, 5, 5);
    expect(mocked.moveItem).not.toHaveBeenCalled();
    expect(useGameStore.getState().pendingCity).toEqual([{ cityId: null, op: 'move', fx: 1, fy: 1, tx: 5, ty: 5 }]);

    await useGameStore.getState().connect();

    expect(mocked.moveItem).toHaveBeenCalledWith(null, 1, 1, 5, 5);
    expect(useGameStore.getState().pendingCity).toEqual([]);
    expect(useGameStore.getState().city).toEqual(
      expect.arrayContaining([{ itemId: 'flower-kiosk', x: 5, y: 5 }]),
    );
    useGameStore.getState().pauseLive();
  });

  it('refuses a move to the same lot without calling the server', () => {
    useGameStore.setState({ cloud: 'online' });
    expect(useGameStore.getState().moveItem(1, 1, 1, 1)).toBe(false);
    expect(mocked.moveItem).not.toHaveBeenCalled();
  });
});

describe('live sync', () => {
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  let nudge: () => void;
  const stop = jest.fn();

  beforeEach(() => {
    mocked.subscribePlayer.mockImplementation(async (_user, onChange) => {
      nudge = onChange;
      return stop;
    });
  });
  afterEach(() => useGameStore.getState().pauseLive());

  it('subscribes on connect and picks up a change from another device', async () => {
    await useGameStore.getState().connect();
    await flush();
    expect(mocked.subscribePlayer).toHaveBeenCalledWith('user-1', expect.any(Function));

    serverCity = [{ x: 6, y: 6, item_id: 'lamp-post' }];
    nudge();
    nudge(); // several nudges per action collapse into one fetch
    await wait(500);

    expect(mocked.fetchState).toHaveBeenCalledTimes(2); // connect + one live refresh
    expect(useGameStore.getState().city).toEqual([{ itemId: 'lamp-post', x: 6, y: 6 }]);
  });

  it('keeps an own placement that the server has not answered yet', async () => {
    await useGameStore.getState().connect();
    await flush();
    let answer!: () => void;
    mocked.placeItem.mockImplementationOnce(
      (_city, item_id, x, y) => new Promise((r) => (answer = () => r({ city_id: 'city-1', x, y, item_id }))),
    );

    useGameStore.getState().placeItem('bakery', 3, 3);
    nudge();
    await wait(500);
    expect(useGameStore.getState().city).toEqual([{ itemId: 'bakery', x: 3, y: 3 }]);
    answer();
  });

  it('closes the channel when paused', async () => {
    await useGameStore.getState().connect();
    await flush();
    useGameStore.getState().pauseLive();
    expect(stop).toHaveBeenCalled();
  });
});

describe('sync notices (toasts)', () => {
  const toasts = () => useToastStore.getState().toasts;

  // A successful connect resets the once-per-offline-stretch flag.
  beforeEach(async () => {
    useGameStore.setState({ cloud: 'offline' });
    await useGameStore.getState().connect();
    useGameStore.getState().pauseLive();
    useToastStore.setState({ toasts: [] });
  });

  it('says once that offline changes are saved, then that they synced', async () => {
    useGameStore.setState({ cloud: 'offline' });
    useGameStore.getState().placeItem('bakery', 1, 1);
    useGameStore.getState().placeItem('lamp-post', 2, 2);
    expect(toasts().map((t) => [t.id, t.type])).toEqual([['city-offline', 'info']]);

    await useGameStore.getState().connect();

    expect(toasts()[0]).toMatchObject({ type: 'success', title: 'Back online', description: '2 city changes synced.' });
    expect(toasts().find((t) => t.id === 'city-offline')?.closing).toBe(true);
  });

  it('stays quiet about changes made while still connecting', async () => {
    useGameStore.setState({ cloud: 'connecting' });
    useGameStore.getState().placeItem('bakery', 1, 1);
    await useGameStore.getState().connect();
    expect(toasts()).toEqual([]);
  });

  it('warns when the server rejects a change', async () => {
    serverCity = [{ x: 4, y: 4, item_id: 'lamp-post' }];
    useGameStore.getState().placeItem('bakery', 4, 4);
    await flush();
    expect(toasts()[0]).toMatchObject({ id: 'city-rejected', type: 'warning' });
  });
});

describe('step goal', () => {
  const serverGoal = (step_goal: number) =>
    mocked.fetchState.mockImplementation(async () => ({
      profile: { display_name: null, step_goal, balance: 3000, lifetime_steps: 0, packs_opened: 0 },
      steps: {},
      inventory: {},
      city: [],
    }) as unknown as ServerState);

  beforeEach(() => useGameStore.setState({ profilePending: false }));

  it('keeps a goal set offline through the next connect and sends it', async () => {
    serverGoal(8000);
    useGameStore.getState().setGoal(10000);
    expect(mocked.updateProfile).not.toHaveBeenCalled();
    expect(useGameStore.getState().profilePending).toBe(true);

    await useGameStore.getState().connect();
    await flush();

    expect(useGameStore.getState().goal).toBe(10000);
    // With today's local day, so the server's row for today follows the new goal (daily_step_goal).
    expect(mocked.updateProfile).toHaveBeenCalledWith(expect.objectContaining({ goal: 10000, day: dayKey() }));
    expect(useGameStore.getState().profilePending).toBe(false);
  });

  it('takes the server goal when nothing is pending', async () => {
    serverGoal(12000);
    await useGameStore.getState().connect();
    expect(useGameStore.getState().goal).toBe(12000);
  });

  it('stays pending when the request is cut off', async () => {
    serverGoal(8000);
    await useGameStore.getState().connect();
    mocked.updateProfile.mockRejectedValueOnce(offline());
    useGameStore.getState().setGoal(9000);
    await flush();
    expect(useGameStore.getState()).toMatchObject({ goal: 9000, profilePending: true, cloud: 'offline' });
  });
});

const WELCOME = {
  id: '00000000-0000-4000-8000-000000000001',
  kind: 'welcome',
  title: 'Welcome to Stridewood!',
  body: 'Walk, collect, build.',
  createdAt: '2026-11-25T04:00:00Z',
  readAt: null as string | null,
  link: null as string | null,
};
const serverWelcome = (readAt: string | null = null) => ({
  id: WELCOME.id,
  kind: WELCOME.kind,
  title: WELCOME.title,
  body: WELCOME.body,
  created_at: WELCOME.createdAt,
  read_at: readAt,
});

describe('notifications', () => {
  let serverRead: string | null;
  beforeEach(() => {
    serverRead = null;
    mocked.fetchState.mockImplementation(async () => ({
      profile: null,
      steps: {},
      inventory: {},
      city: [],
      notifications: [serverWelcome(serverRead)],
    }));
    mocked.markNotificationsRead.mockImplementation(async (ids) => {
      if (ids.includes(WELCOME.id) && !serverRead) serverRead = '2026-11-25T06:00:00Z';
      return ids.length;
    });
  });
  afterEach(() => useGameStore.getState().pauseLive());

  it('loads them from the server on connect', async () => {
    await useGameStore.getState().connect();
    expect(useGameStore.getState().notifications).toEqual([WELCOME]);
  });

  it('marks one read at once and sends it when online', async () => {
    await useGameStore.getState().connect();
    useGameStore.getState().markNotificationRead(WELCOME.id);
    expect(useGameStore.getState().notifications[0].readAt).not.toBeNull();
    await flush();
    expect(mocked.markNotificationsRead).toHaveBeenCalledWith([WELCOME.id]);
    expect(useGameStore.getState().notificationsReadPending).toEqual([]);
  });

  it('queues a read made offline, keeps it read through connect and sends it', async () => {
    useGameStore.setState({ notifications: [WELCOME] });
    useGameStore.getState().markNotificationRead(WELCOME.id);
    expect(mocked.markNotificationsRead).not.toHaveBeenCalled();
    expect(useGameStore.getState().notificationsReadPending).toEqual([WELCOME.id]);

    // The server still says unread when the state downloads: the local read wins.
    mocked.markNotificationsRead.mockImplementationOnce(async () => {
      expect(useGameStore.getState().notifications[0].readAt).not.toBeNull();
      return 1;
    });
    await useGameStore.getState().connect();
    await flush();
    expect(mocked.markNotificationsRead).toHaveBeenCalledWith([WELCOME.id]);
    expect(useGameStore.getState().notificationsReadPending).toEqual([]);
    expect(useGameStore.getState().notifications[0].readAt).not.toBeNull();
  });

  it('stays queued when the request is cut off', async () => {
    await useGameStore.getState().connect();
    mocked.markNotificationsRead.mockRejectedValueOnce(offline());
    useGameStore.getState().markNotificationRead(WELCOME.id);
    await flush();
    expect(useGameStore.getState()).toMatchObject({ cloud: 'offline', notificationsReadPending: [WELCOME.id] });
  });

  it('ignores unknown and already-read ids', async () => {
    await useGameStore.getState().connect();
    useGameStore.getState().markNotificationRead('00000000-0000-4000-8000-000000000999');
    useGameStore.getState().markNotificationRead(WELCOME.id);
    useGameStore.getState().markNotificationRead(WELCOME.id);
    await flush();
    expect(mocked.markNotificationsRead).toHaveBeenCalledTimes(1);
  });

  it('keeps the cached list when an older server sends none', async () => {
    useGameStore.setState({ notifications: [WELCOME] });
    mocked.fetchState.mockResolvedValueOnce({ profile: null, steps: {}, inventory: {}, city: [] });
    await useGameStore.getState().connect();
    expect(useGameStore.getState().notifications).toEqual([WELCOME]);
  });
});

describe('sign in to an existing account', () => {
  const accountState = () =>
    mocked.fetchState.mockImplementation(async () => ({
      profile: { display_name: 'Bry', step_goal: 12000, balance: 4200, lifetime_steps: 9000, packs_opened: 3 },
      steps: {},
      inventory: { 'lamp-post': { count: 1, foil: 0 } },
      city: [{ x: 5, y: 5, item_id: 'lamp-post' }],
    }) as unknown as ServerState);

  beforeEach(() => {
    // A guest with progress and unsent local changes on this phone.
    useGameStore.setState({
      cloud: 'online',
      onboarded: false,
      hapticsOn: false,
      stepsToday: 700,
      displayName: 'Guest',
      profilePending: true,
      pendingCity: [{ cityId: null, op: 'place', itemId: 'bakery', x: 1, y: 1 }],
      notifications: [{ ...WELCOME, readAt: '2026-11-25T05:00:00Z' }],
      notificationsReadPending: [WELCOME.id],
    });
  });

  it("replaces the guest's local data with the account's and sends nothing from the guest", async () => {
    mocked.verifySignInCode.mockResolvedValue(SIGNED_IN);
    mocked.getAccountEmail.mockResolvedValueOnce('bry@example.com'); // the new session's email
    accountState();
    useGameStore.getState().addSteps(5); // debounced step sync, cancelled by the switch

    await useGameStore.getState().signIn('bry@example.com', '123456');
    await new Promise((r) => setTimeout(r, 1500)); // past the step-sync debounce

    expect(mocked.verifySignInCode).toHaveBeenCalledWith('bry@example.com', '123456');
    expect(mocked.syncSteps).not.toHaveBeenCalled();
    expect(mocked.placeItem).not.toHaveBeenCalled();
    expect(mocked.updateProfile).not.toHaveBeenCalled();
    expect(mocked.markNotificationsRead).not.toHaveBeenCalled();
    expect(useGameStore.getState()).toMatchObject({
      notifications: [],
      notificationsReadPending: [],
      cloud: 'online',
      accountEmail: 'bry@example.com',
      displayName: 'Bry',
      goal: 12000,
      packsOpened: 3,
      stepsToday: 0,
      pendingCity: [],
      profilePending: false,
      city: [{ itemId: 'lamp-post', x: 5, y: 5 }],
      // Device settings and the onboarding flag aren't account data.
      hapticsOn: false,
      onboarded: false,
    });
    useGameStore.getState().pauseLive();
  });

  it('keeps the guest untouched when the code is refused', async () => {
    mocked.verifySignInCode.mockRejectedValue(
      new (api.BackendError as unknown as new (r: string) => Error)('code_invalid'),
    );
    // The guest reconnects afterwards; keep it offline so the guest's data stays as set.
    mocked.ensureSession.mockRejectedValueOnce(offline());

    await expect(useGameStore.getState().signIn('bry@example.com', '000000')).rejects.toMatchObject({
      reason: 'code_invalid',
    });

    expect(useGameStore.getState()).toMatchObject({ displayName: 'Guest', stepsToday: 700 });
    expect(useGameStore.getState().pendingCity).toHaveLength(1);
    expect(mocked.deleteGuest).not.toHaveBeenCalled();
    useGameStore.getState().pauseLive();
  });

  describe('the replaced guest (#266)', () => {
    const signIn = () => useGameStore.getState().signIn('bry@example.com', '123456');

    beforeEach(() => {
      mocked.verifySignInCode.mockResolvedValue({ email: 'bry@example.com', replacedGuest: 'guest-token' });
      mocked.getAccountEmail.mockResolvedValueOnce('bry@example.com');
      accountState();
    });
    afterEach(() => useGameStore.getState().pauseLive());

    it("is deleted with its own token, once the account's city is loaded", async () => {
      await signIn();

      expect(mocked.deleteGuest).toHaveBeenCalledTimes(1);
      expect(mocked.deleteGuest).toHaveBeenCalledWith('guest-token');
      expect(mocked.deleteGuest.mock.invocationCallOrder[0]).toBeGreaterThan(
        mocked.fetchState.mock.invocationCallOrder[0],
      );
      expect(mocked.deleteAccount).not.toHaveBeenCalled();
    });

    it('is left alone when there was none to replace', async () => {
      mocked.verifySignInCode.mockResolvedValue(SIGNED_IN);
      await signIn();
      expect(mocked.deleteGuest).not.toHaveBeenCalled();
    });

    it.each([
      ['fails', () => Promise.reject(offline())],
      ['never answers', () => new Promise<void>(() => {})],
    ])('never holds up or undoes the sign-in when deleting it %s', async (_name, result) => {
      mocked.deleteGuest.mockImplementationOnce(result);

      await signIn();
      await flush();

      expect(useGameStore.getState()).toMatchObject({
        cloud: 'online',
        accountEmail: 'bry@example.com',
        displayName: 'Bry',
        city: [{ itemId: 'lamp-post', x: 5, y: 5 }],
      });
      expect(mocked.signOutDevice).not.toHaveBeenCalled();
    });

    it('waits for a connect that began as the guest', async () => {
      let answer = () => {};
      mocked.verifySignInCode.mockImplementation(async () => {
        // Back from the mail app: a connect starts while the code is being checked.
        mocked.ensureSession.mockImplementationOnce(
          () => new Promise((resolve) => (answer = () => resolve('guest-1'))),
        );
        void useGameStore.getState().connect();
        return { email: 'bry@example.com', replacedGuest: 'guest-token' };
      });

      const signingIn = signIn();
      await flush();
      expect(mocked.deleteGuest).not.toHaveBeenCalled();

      answer();
      await signingIn;
      expect(mocked.deleteGuest).toHaveBeenCalledTimes(1);
    });
  });
});

describe('sign out', () => {
  beforeEach(() => {
    // An email player, in sync, with progress and device settings on this phone.
    useGameStore.setState({
      cloud: 'online',
      accountEmail: 'bry@example.com',
      onboarded: true,
      stepTrackingRequested: true,
      cityHintSeen: true,
      hapticsOn: false,
      displayName: 'Bry',
      stepsToday: 700,
      packsOpened: 3,
      city: [{ itemId: 'lamp-post', x: 5, y: 5 }],
      pity: { 'neon-harbor': { sinceLegendary: 9, sinceEpic: 1 } },
      profilePending: false,
    });
  });
  afterEach(() => useGameStore.getState().pauseLive());

  it('signs this phone out, clears the account data and starts over as a new guest', async () => {
    mocked.ensureSession.mockResolvedValue('guest-2');

    await expect(useGameStore.getState().signOut()).resolves.toBe('ok');
    await flush();
    await flush();

    expect(mocked.signOutDevice).toHaveBeenCalledTimes(1);
    // The new guest is signed in only after the account's session is gone.
    expect(mocked.signOutDevice.mock.invocationCallOrder[0]).toBeLessThan(
      mocked.ensureSession.mock.invocationCallOrder[0],
    );
    expect(useGameStore.getState()).toMatchObject({
      accountEmail: null,
      // Back to the intro slides and the steps permission step.
      onboarded: false,
      stepTrackingRequested: false,
      cityHintSeen: false,
      displayName: initialData().displayName,
      stepsToday: 0,
      packsOpened: 0,
      city: [],
      cloud: 'online',
      // Device settings aren't account data.
      hapticsOn: false,
    });
    // The new guest's meter starts at zero (toMatchObject would accept any object for {}).
    expect(useGameStore.getState().pity).toEqual({});
  });

  it('sends a queued profile change before signing out', async () => {
    useGameStore.setState({ profilePending: true });

    await expect(useGameStore.getState().signOut()).resolves.toBe('ok');

    expect(mocked.updateProfile).toHaveBeenCalledWith(expect.objectContaining({ displayName: 'Bry' }));
    expect(mocked.updateProfile.mock.invocationCallOrder[0]).toBeLessThan(
      mocked.signOutDevice.mock.invocationCallOrder[0],
    );
  });

  it('does nothing for a guest (no email to sign back in with)', async () => {
    useGameStore.setState({ accountEmail: null });

    await expect(useGameStore.getState().signOut()).resolves.toBe('guest');

    expect(mocked.signOutDevice).not.toHaveBeenCalled();
    expect(useGameStore.getState()).toMatchObject({ onboarded: true, displayName: 'Bry', stepsToday: 700 });
  });

  it('refuses while changes on this phone cannot reach the server', async () => {
    useGameStore.setState({
      cloud: 'offline',
      pendingCity: [{ cityId: null, op: 'place', itemId: 'bakery', x: 1, y: 1 }],
    });
    mocked.ensureSession.mockRejectedValue(offline());

    await expect(useGameStore.getState().signOut()).resolves.toBe('unsynced');

    expect(mocked.signOutDevice).not.toHaveBeenCalled();
    expect(useGameStore.getState()).toMatchObject({ accountEmail: 'bry@example.com', onboarded: true });
    expect(useGameStore.getState().pendingCity).toHaveLength(1);
  });
});

describe('delete account', () => {
  const backendError = (reason: string) => new (api.BackendError as unknown as new (r: string) => Error)(reason);
  const kept = { onboarded: true, displayName: 'Bry', stepsToday: 700, packsOpened: 3 };

  beforeEach(() => {
    mocked.deleteAccount.mockReset();
    mocked.deleteAccount.mockResolvedValue(undefined);
    useGameStore.setState({
      cloud: 'online',
      accountEmail: null,
      stepTrackingRequested: true,
      hapticsOn: false,
      displayName: 'Bry',
      stepsToday: 700,
      packsOpened: 3,
      city: [{ itemId: 'lamp-post', x: 5, y: 5 }],
      pendingCity: [{ cityId: null, op: 'place', itemId: 'bakery', x: 1, y: 1 }],
      profilePending: true,
    });
  });
  afterEach(() => useGameStore.getState().pauseLive());

  /** The phone forgot the account and a new guest got nothing of it. */
  const expectStartedOver = () => {
    expect(useGameStore.getState()).toMatchObject({
      accountEmail: null,
      onboarded: false,
      stepTrackingRequested: false,
      displayName: initialData().displayName,
      stepsToday: 0,
      packsOpened: 0,
      city: [],
      pendingCity: [],
      profilePending: false,
      hapticsOn: false, // a device setting, not account data
    });
    expect(mocked.syncSteps).not.toHaveBeenCalled();
    expect(mocked.placeItem).not.toHaveBeenCalled();
    expect(mocked.updateProfile).not.toHaveBeenCalled();
  };

  it.each([null, 'bry@example.com'])('deletes the account and starts over as a new guest (email: %s)', async (email) => {
    useGameStore.setState({ accountEmail: email });
    mocked.ensureSession.mockResolvedValue('guest-2');

    await expect(useGameStore.getState().deleteAccount()).resolves.toBe('ok');
    await flush();

    // The old session goes only after the server confirmed, and before the new guest signs in.
    const order = [mocked.deleteAccount, mocked.signOutDevice, mocked.ensureSession].map(
      (f) => (f as jest.Mock).mock.invocationCallOrder[0],
    );
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expectStartedOver();
    expect(useGameStore.getState().cloud).toBe('online');
  });

  it('changes nothing while offline', async () => {
    useGameStore.setState({ cloud: 'offline' });
    mocked.ensureSession.mockRejectedValue(offline());

    await expect(useGameStore.getState().deleteAccount()).resolves.toBe('offline');

    expect(mocked.deleteAccount).not.toHaveBeenCalled();
    expect(mocked.signOutDevice).not.toHaveBeenCalled();
    expect(useGameStore.getState()).toMatchObject(kept);
    expect(useGameStore.getState().pendingCity).toHaveLength(1);
  });

  it.each(['not_authenticated', 'unknown', 'offline'])('keeps everything when it failed (%s) and the account is still there', async (reason) => {
    mocked.deleteAccount.mockRejectedValue(backendError(reason));

    await expect(useGameStore.getState().deleteAccount()).resolves.toBe('failed');

    expect(mocked.signOutDevice).not.toHaveBeenCalled();
    expect(useGameStore.getState()).toMatchObject(kept);
    await flush();
    await flush();
    // Syncing again.
    expect(useGameStore.getState().cloud).toBe('online');
  });

  it('finishes when only the answer was lost', async () => {
    mocked.deleteAccount.mockRejectedValue(offline());
    mocked.fetchState.mockRejectedValueOnce(backendError('profile_missing'));

    await expect(useGameStore.getState().deleteAccount()).resolves.toBe('ok');
    await flush();

    expect(mocked.signOutDevice).toHaveBeenCalledTimes(1);
    expectStartedOver();
  });

  it("keeps everything and says so when the server can't be asked", async () => {
    mocked.deleteAccount.mockRejectedValue(offline());
    mocked.fetchState.mockRejectedValue(offline());

    await expect(useGameStore.getState().deleteAccount()).resolves.toBe('unconfirmed');

    expect(mocked.signOutDevice).not.toHaveBeenCalled();
    expect(useGameStore.getState()).toMatchObject(kept);
  });

  it('makes a connect during the request wait, so no guest is signed in halfway', async () => {
    let answer = () => {};
    mocked.deleteAccount.mockReturnValue(new Promise<void>((resolve) => (answer = resolve)));

    const deleting = useGameStore.getState().deleteAccount();
    await flush();
    const foreground = useGameStore.getState().connect();
    await flush();
    expect(mocked.ensureSession).not.toHaveBeenCalled();

    answer();
    await Promise.all([deleting, foreground]);
    await flush();
    expect(mocked.signOutDevice).toHaveBeenCalledTimes(1);
    expect(mocked.ensureSession).toHaveBeenCalledTimes(1);
  });

  it('starts over when connecting finds the account deleted elsewhere', async () => {
    useGameStore.setState({ stepsToday: 0, pendingCity: [], profilePending: false });
    mocked.fetchState.mockRejectedValueOnce(backendError('profile_missing'));

    await useGameStore.getState().connect();
    await flush();

    expect(mocked.signOutDevice).toHaveBeenCalledTimes(1);
    expect(mocked.ensureSession).toHaveBeenCalledTimes(2);
    expectStartedOver();
    expect(useGameStore.getState().cloud).toBe('online');
  });

  it("doesn't delete the new guest when connecting first finds the account already gone", async () => {
    useGameStore.setState({ cloud: 'offline', stepsToday: 0, pendingCity: [] });
    mocked.fetchState.mockRejectedValueOnce(backendError('profile_missing'));

    await expect(useGameStore.getState().deleteAccount()).resolves.toBe('ok');

    expect(mocked.deleteAccount).not.toHaveBeenCalled();
  });

  it('never creates guests in a loop when new accounts have no profile either', async () => {
    mocked.fetchState.mockRejectedValue(backendError('profile_missing'));

    await useGameStore.getState().connect();
    for (let i = 0; i < 5; i++) await flush();

    expect(mocked.ensureSession).toHaveBeenCalledTimes(2);
    expect(useGameStore.getState().cloud).toBe('offline');
  });
});

describe('a login that ended (#216)', () => {
  const progress = { onboarded: true, displayName: 'Bry', stepsToday: 700, packsOpened: 3 };

  beforeEach(() => {
    mocked.deleteAccount.mockReset();
    useToastStore.setState({ toasts: [] });
    useGameStore.setState({
      ...progress,
      accountId: 'user-1',
      accountEmail: 'bry@example.com',
      hapticsOn: false,
      history: { [dayKey(new Date(Date.now() - 86_400_000))]: 4000 },
      city: [{ itemId: 'lamp-post', x: 5, y: 5 }],
      pendingCity: [{ cityId: null, op: 'place', itemId: 'bakery', x: 1, y: 1 }],
      profilePending: true,
      notificationsReadPending: ['n-1'],
    });
  });
  afterEach(() => useGameStore.getState().pauseLive());

  const expectNothingSent = () => {
    expect(mocked.syncSteps).not.toHaveBeenCalled();
    expect(mocked.placeItem).not.toHaveBeenCalled();
    expect(mocked.updateProfile).not.toHaveBeenCalled();
    expect(mocked.markNotificationsRead).not.toHaveBeenCalled();
  };

  it("starts over, and sends the new guest nothing of the old account's", async () => {
    mocked.ensureSession.mockResolvedValue('guest-2');

    await useGameStore.getState().connect();
    await flush();

    expectNothingSent();
    expect(useGameStore.getState()).toMatchObject({
      accountId: 'guest-2',
      accountEmail: null,
      onboarded: false,
      displayName: initialData().displayName,
      stepsToday: 0,
      packsOpened: 0,
      city: [],
      pendingCity: [],
      profilePending: false,
      notificationsReadPending: [],
      hapticsOn: false, // a device setting, not account data
      cloud: 'online',
    });
    expect(useGameStore.getState().history).toEqual({});
    // The new guest stays signed in: signing out would only make another one.
    expect(mocked.signOutDevice).not.toHaveBeenCalled();
    expect(mocked.ensureSession).toHaveBeenCalledTimes(2);
    // A guest has no email, so the message can't tell everyone to sign in with it (#267).
    expect(useToastStore.getState().toasts).toContainEqual(
      expect.objectContaining({ id: 'signed-out', description: expect.stringMatching(/^If you saved your city to an email/) }),
    );
  });

  it("keeps everything while the server can't be asked", async () => {
    mocked.ensureSession.mockRejectedValue(offline());

    await useGameStore.getState().connect();

    expectNothingSent();
    expect(useGameStore.getState()).toMatchObject({ ...progress, accountId: 'user-1', cloud: 'offline' });
    expect(useGameStore.getState().pendingCity).toHaveLength(1);
  });

  it('syncs as before when it is still the same account', async () => {
    await useGameStore.getState().connect();

    expect(mocked.syncSteps).toHaveBeenCalledWith(dayKey(), 700);
    expect(mocked.placeItem).toHaveBeenCalledTimes(1);
    expect(useGameStore.getState()).toMatchObject({ onboarded: true, accountId: 'user-1', cloud: 'online' });
  });

  it('takes the login it finds on a first launch or after an update, keeping the progress', async () => {
    useGameStore.setState({ accountId: null });

    await useGameStore.getState().connect();

    expect(mocked.syncSteps).toHaveBeenCalledWith(dayKey(), 700);
    expect(useGameStore.getState()).toMatchObject({ onboarded: true, accountId: 'user-1' });
  });

  it('belongs to the next guest after a normal sign-out', async () => {
    useGameStore.setState({ cloud: 'online', pendingCity: [], profilePending: false, notificationsReadPending: [] });
    mocked.ensureSession.mockResolvedValue('guest-2');

    await expect(useGameStore.getState().signOut()).resolves.toBe('ok');
    await flush();
    await flush();

    expect(useGameStore.getState()).toMatchObject({ accountId: 'guest-2', cloud: 'online' });
    expect(useToastStore.getState().toasts.map((t) => t.id)).not.toContain('signed-out');
  });

  it("doesn't sign the new guest out when signing out finds the login gone", async () => {
    mocked.ensureSession.mockResolvedValue('guest-2');

    await expect(useGameStore.getState().signOut()).resolves.toBe('ok');
    await flush();

    expect(mocked.signOutDevice).not.toHaveBeenCalled();
    expectNothingSent();
  });

  it("doesn't call the account deleted when deleting finds the login gone", async () => {
    mocked.ensureSession.mockResolvedValue('guest-2');

    await expect(useGameStore.getState().deleteAccount()).resolves.toBe('failed');

    expect(mocked.deleteAccount).not.toHaveBeenCalled();
  });
});

describe('pull to refresh', () => {
  afterEach(() => {
    setStepResync(null);
    useGameStore.getState().pauseLive();
  });

  it("re-reads the phone's steps, then syncs them and the server state", async () => {
    // The phone reports more steps than the app had: the sync must include them.
    const resync = jest.fn(async () => useGameStore.getState().raiseStepsToday(900));
    setStepResync(resync);
    serverCity = [{ x: 4, y: 4, item_id: 'bakery' }];

    await expect(useGameStore.getState().refreshAll()).resolves.toBe(true);

    expect(resync).toHaveBeenCalledTimes(1);
    expect(resync.mock.invocationCallOrder[0]).toBeLessThan(mocked.ensureSession.mock.invocationCallOrder[0]);
    expect(mocked.syncSteps).toHaveBeenCalledWith(expect.any(String), 900);
    expect(useGameStore.getState().city).toEqual([{ itemId: 'bakery', x: 4, y: 4 }]);
  });

  it('reports false when the server cannot be reached', async () => {
    mocked.ensureSession.mockRejectedValueOnce(offline());

    await expect(useGameStore.getState().refreshAll()).resolves.toBe(false);
    expect(useGameStore.getState().cloud).toBe('offline');
  });

  it('still syncs when the step read hangs', async () => {
    jest.useFakeTimers();
    try {
      setStepResync(() => new Promise<void>(() => {})); // never answers
      const done = useGameStore.getState().refreshAll();
      await jest.advanceTimersByTimeAsync(3000);
      await expect(done).resolves.toBe(true);
      expect(mocked.fetchState).toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('onboarding', () => {
  it('finishes, and can be replayed for testing', () => {
    useGameStore.setState({ onboarded: false });
    useGameStore.getState().requestStepTracking();
    useGameStore.getState().completeOnboarding();
    expect(useGameStore.getState()).toMatchObject({ onboarded: true, stepTrackingRequested: true });
    useGameStore.getState().replayOnboarding();
    expect(useGameStore.getState()).toMatchObject({ onboarded: false, stepTrackingRequested: false });
  });
});

describe('display name', () => {
  const serverProfile = (display_name: string) =>
    mocked.fetchState.mockImplementation(async () => ({
      profile: { display_name, step_goal: 8000, balance: 3000, lifetime_steps: 0, packs_opened: 0 },
      steps: {},
      inventory: {},
      city: [],
    }) as unknown as ServerState);

  beforeEach(() => useGameStore.setState({ profilePending: false, displayName: 'Walker' }));

  it('rejects unusable names without changing anything', () => {
    expect(useGameStore.getState().setDisplayName('   ')).toBe(false);
    expect(useGameStore.getState()).toMatchObject({ displayName: 'Walker', profilePending: false });
  });

  it('keeps a name set before the first connect and sends it with the goal', async () => {
    serverProfile('Walker');
    expect(useGameStore.getState().setDisplayName('  Bry ')).toBe(true);
    await useGameStore.getState().connect();
    await flush();
    expect(useGameStore.getState().displayName).toBe('Bry');
    expect(mocked.updateProfile).toHaveBeenCalledWith(expect.objectContaining({ displayName: 'Bry' }));
    expect(useGameStore.getState().profilePending).toBe(false);
  });

  it('takes the name from the server when nothing is pending', async () => {
    serverProfile('From Other Phone');
    await useGameStore.getState().connect();
    expect(useGameStore.getState().displayName).toBe('From Other Phone');
  });
});

describe('avatar', () => {
  const serverAvatar = (avatar_id: string | undefined) =>
    mocked.fetchState.mockImplementation(async () => ({
      profile: { display_name: 'Walker', step_goal: 8000, avatar_id, balance: 3000, lifetime_steps: 0, packs_opened: 0 },
      steps: {},
      inventory: {},
      city: [],
    }) as unknown as ServerState);

  beforeEach(() => useGameStore.setState({ profilePending: false, avatarId: 'sprout' }));

  it('ignores an unknown portrait', () => {
    useGameStore.getState().setAvatar('dragon' as never);
    expect(useGameStore.getState()).toMatchObject({ avatarId: 'sprout', profilePending: false });
  });

  it('keeps a portrait picked offline through connect and sends it', async () => {
    serverAvatar('sprout');
    useGameStore.getState().setAvatar('curly');
    await useGameStore.getState().connect();
    await flush();
    expect(useGameStore.getState().avatarId).toBe('curly');
    expect(mocked.updateProfile).toHaveBeenCalledWith(expect.objectContaining({ avatarId: 'curly' }));
    expect(useGameStore.getState().profilePending).toBe(false);
  });

  it('takes the server portrait, falling back to the default for unknown or missing ids', async () => {
    serverAvatar('bun');
    await useGameStore.getState().connect();
    expect(useGameStore.getState().avatarId).toBe('bun');
    serverAvatar('from-a-newer-app');
    await useGameStore.getState().connect();
    expect(useGameStore.getState().avatarId).toBe('sprout');
    serverAvatar(undefined);
    await useGameStore.getState().connect();
    expect(useGameStore.getState().avatarId).toBe('sprout');
  });
});

describe('streak rewards', () => {
  const today = dayKey();
  const reward = { days: 5, day: today, wood: 50 };
  const paid = { days: 5, last_day: today, rewards: [reward] };
  const answer = { day: today, steps: 9000, credited: 0, wood: 0, balance: 350 };

  it('takes the streak from a step sync; its Wood stays out of the haul', async () => {
    useGameStore.setState({ stepsToday: 9000 });
    mocked.syncSteps.mockResolvedValue({ ...answer, streak: paid });
    await useGameStore.getState().connect();
    const s = useGameStore.getState();
    expect(s.streakInfo).toEqual({ days: 5, lastDay: today, rewards: [reward] });
    expect(s.haul.wood).toBe(0);
    // Paid on this phone, so its card still has to show it.
    expect(s.streakSeen).toEqual([]);
  });

  it('counts rewards as shown when the account is new to this phone', async () => {
    mocked.fetchState.mockResolvedValue({ ...(await mocked.fetchState(null)), streak: paid });
    await useGameStore.getState().connect();
    expect(useGameStore.getState()).toMatchObject({ streakInfo: { days: 5 }, streakSeen: [`${today}:5`] });
  });

  it('remembers what the card showed, and the day only when it was today’s card', () => {
    const { markStreakShown } = useGameStore.getState();
    markStreakShown({ day: today, walked: false, keys: ['a'] });
    expect(useGameStore.getState()).toMatchObject({ streakSeen: ['a'], streakShownDay: null });
    markStreakShown({ day: today, walked: true, keys: ['b'] });
    expect(useGameStore.getState()).toMatchObject({ streakSeen: ['a', 'b'], streakShownDay: today });
    // The Wood leaving and the card closing both report it.
    markStreakShown({ day: today, walked: true, keys: ['b'] });
    expect(useGameStore.getState().streakSeen).toEqual(['a', 'b']);
  });

  it('sends today’s steps again after a lowered goal, which may complete a streak', async () => {
    await useGameStore.getState().connect();
    mocked.syncSteps.mockClear();
    jest.useFakeTimers();
    try {
      useGameStore.setState({ stepsToday: 4000 });
      useGameStore.getState().setGoal(3000);
      await jest.advanceTimersByTimeAsync(5000);
      expect(mocked.syncSteps).toHaveBeenCalledWith(today, 4000);
      expect(mocked.updateProfile.mock.invocationCallOrder[0]).toBeLessThan(mocked.syncSteps.mock.invocationCallOrder[0]);
      // Still short of the goal: nothing to pay.
      mocked.syncSteps.mockClear();
      useGameStore.getState().setGoal(8000);
      await jest.advanceTimersByTimeAsync(5000);
      expect(mocked.syncSteps).not.toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('wood haul popup', () => {
  const walked = (steps: number, wood: number, balance: number) => {
    useGameStore.setState({ stepsToday: steps });
    mocked.syncSteps.mockResolvedValue({ day: '', steps, credited: steps, wood, balance });
  };

  it('opens on connect once 500+ steps were credited, with what the server rolled', async () => {
    walked(620, 58, 458);
    await useGameStore.getState().connect();
    expect(useGameStore.getState()).toMatchObject({ showHaul: true, haul: { steps: 620, wood: 58 }, balance: 458 });
  });

  it('keeps adding up below 500 and stays closed', async () => {
    walked(300, 31, 431);
    await useGameStore.getState().connect();
    expect(useGameStore.getState()).toMatchObject({ showHaul: false, haul: { steps: 300, wood: 31 } });
    walked(560, 25, 456);
    mocked.syncSteps.mockResolvedValue({ day: '', steps: 560, credited: 260, wood: 25, balance: 456 });
    await useGameStore.getState().connect();
    expect(useGameStore.getState()).toMatchObject({ showHaul: true, haul: { steps: 560, wood: 56 } });
  });

  it('starts a new haul when dismissed', async () => {
    walked(900, 90, 490);
    await useGameStore.getState().connect();
    useGameStore.getState().dismissHaul();
    expect(useGameStore.getState()).toMatchObject({ showHaul: false, haul: { steps: 0, wood: 0 } });
  });

  it('waits for the first open after onboarding', async () => {
    useGameStore.setState({ onboarded: false });
    walked(900, 90, 490);
    await useGameStore.getState().connect();
    expect(useGameStore.getState()).toMatchObject({ showHaul: false, haul: { steps: 900, wood: 90 } });
  });
});

describe('cities', () => {
  const A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  const C = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
  let tiles: Record<string, ServerState['city']>;
  let list: { id: string; name: string | null; position: number; lots: number; min_x?: number; min_y?: number; width?: number; height?: number; expansions?: number }[];

  /** The fake server's answer for one city (the first when unknown), with pool counts across all. */
  const stateFor = (cityId: string | null): ServerState => {
    const id = cityId && tiles[cityId] ? cityId : list[0].id;
    const placed: Record<string, number> = {};
    for (const t of Object.values(tiles).flat()) placed[t.item_id] = (placed[t.item_id] ?? 0) + 1;
    return {
      profile: null,
      steps: {},
      inventory: { bakery: { count: 1, foil: 0 }, 'lamp-post': { count: 1, foil: 0 } },
      city: [...tiles[id]],
      cities: list.map((c) => ({ ...c, lots: tiles[c.id].length })),
      city_id: id,
      placed,
    };
  };

  beforeEach(() => {
    tiles = { [A]: [{ x: 1, y: 1, item_id: 'bakery' }], [B]: [] };
    list = [
      { id: A, name: null, position: 0, lots: 1 },
      { id: B, name: 'Harbor Side', position: 1, lots: 0 },
    ];
    mocked.fetchState.mockImplementation(async (cityId) => stateFor(cityId ?? null));
    mocked.placeItem.mockImplementation(async (cityId, item_id, x, y) => {
      tiles[cityId ?? A].push({ x, y, item_id });
      return { city_id: cityId ?? A, x, y, item_id };
    });
    mocked.createCity.mockImplementation(async (name) => {
      tiles[C] = [];
      const city = { id: C, name, position: 2, lots: 0 };
      list.push(city);
      return { city, price: 2000, balance: 1000 };
    });
    mocked.deleteCity.mockImplementation(async (id) => {
      delete tiles[id];
      list = list.filter((c) => c.id !== id);
      return { id };
    });
    mocked.clearCity.mockImplementation(async (id) => {
      const removed = tiles[id].length;
      tiles[id] = [];
      return { id, removed };
    });
  });

  it('switches at once from the cache, then loads the city from the server', async () => {
    await useGameStore.getState().connect();
    expect(useGameStore.getState()).toMatchObject({ activeCityId: A, city: [{ itemId: 'bakery', x: 1, y: 1 }] });

    useGameStore.getState().switchCity(B);
    // On screen right away (nothing cached yet for B), and the bakery stays taken: it stands in A.
    expect(useGameStore.getState()).toMatchObject({ activeCityId: B, city: [], placedElsewhere: { bakery: 1 } });
    await flush();
    expect(mocked.fetchState).toHaveBeenLastCalledWith(B);

    expect(useGameStore.getState().placeItem('bakery', 0, 0)).toBe(false);
    expect(useGameStore.getState().placeItem('lamp-post', 4, 4)).toBe(true);
    await flush();
    expect(mocked.placeItem).toHaveBeenLastCalledWith(B, 'lamp-post', 4, 4);

    // Back to A: its tiles come from this phone's cache, before any server answer.
    useGameStore.getState().switchCity(A);
    expect(useGameStore.getState()).toMatchObject({
      activeCityId: A,
      city: [{ itemId: 'bakery', x: 1, y: 1 }],
      placedElsewhere: { 'lamp-post': 1 },
      cityTiles: { [B]: [{ itemId: 'lamp-post', x: 4, y: 4 }] },
    });
  });

  it('never lets a late answer for the old city undo a switch', async () => {
    await useGameStore.getState().connect();
    let answer!: (s: ServerState) => void;
    mocked.fetchState.mockImplementationOnce(() => new Promise((r) => (answer = r)));
    useGameStore.getState().switchCity(B); // its refresh hangs
    useGameStore.getState().switchCity(A);
    answer(stateFor(B));
    await flush();
    expect(useGameStore.getState()).toMatchObject({ activeCityId: A, city: [{ itemId: 'bakery', x: 1, y: 1 }] });
  });

  it('buys a new city on the server and switches to it', async () => {
    await useGameStore.getState().connect();
    await expect(useGameStore.getState().createCity('Old Town')).resolves.toEqual({ ok: true });
    expect(mocked.createCity).toHaveBeenCalledWith('Old Town');
    const s = useGameStore.getState();
    expect(s.balance).toBe(1000);
    expect(s.activeCityId).toBe(C);
    expect(s.city).toEqual([]);
    expect(s.cities.map((c) => c.id)).toEqual([A, B, C]);
  });

  it('buys land for the active city and waits for the server before changing anything', async () => {
    mocked.expandCity.mockImplementation(async (cityId, side) => {
      expect(side).toBe('north');
      Object.assign(list.find((c) => c.id === (cityId ?? A))!, { min_x: 0, min_y: -5, width: 16, height: 21, expansions: 1 });
      return { id: cityId ?? A, min_x: 0, min_y: -5, width: 16, height: 21, expansions: 1, price: 500, balance: 700 };
    });
    await useGameStore.getState().connect();
    const before = useGameStore.getState().balance;
    const done = useGameStore.getState().expandCity('north');
    // Nothing optimistic: the lawn and the balance wait for the answer.
    expect(useGameStore.getState().balance).toBe(before);
    await expect(done).resolves.toEqual({ ok: true });
    expect(mocked.expandCity).toHaveBeenCalledWith(A, 'north');
    const s = useGameStore.getState();
    expect(s.balance).toBe(700);
    expect(s.cities[0]).toMatchObject({ bounds: { x: 0, y: -5, w: 16, h: 21 }, expansions: 1 });
    // The new strip takes buildings at once.
    expect(s.placeItem('lamp-post', 3, -4)).toBe(true);
  });

  it('refreshes when the land was bought elsewhere first, and never needs a local refund', async () => {
    await useGameStore.getState().connect();
    const before = useGameStore.getState().balance;
    const calls = mocked.fetchState.mock.calls.length;
    mocked.expandCity.mockRejectedValueOnce(new (api.BackendError as unknown as new (r: string) => Error)('max_size'));
    await expect(useGameStore.getState().expandCity('east')).resolves.toEqual({ ok: false, reason: 'max_size' });
    await flush();
    expect(mocked.fetchState.mock.calls.length).toBeGreaterThan(calls);
    expect(useGameStore.getState().balance).toBe(before);
  });

  it('needs a connection to buy land', async () => {
    mocked.ensureSession.mockRejectedValue(offline());
    await expect(useGameStore.getState().expandCity('south')).resolves.toEqual({ ok: false, reason: 'offline' });
    expect(mocked.expandCity).not.toHaveBeenCalled();
  });

  it('needs a connection to buy a city', async () => {
    mocked.ensureSession.mockRejectedValue(offline());
    await expect(useGameStore.getState().createCity(null)).resolves.toEqual({ ok: false, reason: 'offline' });
    expect(mocked.createCity).not.toHaveBeenCalled();
  });

  describe('a purchase whose answer is lost', () => {
    const failed = (r: string) => new (api.BackendError as unknown as new (r: string) => Error)(r);
    let balance: number;
    /** What the server does when it completes the purchase. */
    const buys = {
      land: () => {
        Object.assign(list[0], { min_x: 0, min_y: -5, width: 16, height: 21, expansions: (list[0].expansions ?? 0) + 1 });
        balance -= 500;
      },
      city: () => {
        tiles[C] = [];
        list.push({ id: C, name: null, position: 2, lots: 0 });
        balance -= 2000;
      },
    };
    const purchases = [
      ['land', mocked.expandCity, () => useGameStore.getState().expandCity('north')],
      ['city', mocked.createCity, () => useGameStore.getState().createCity(null)],
    ] as const;

    beforeEach(async () => {
      balance = 3000;
      mocked.fetchState.mockImplementation(
        async (cityId) =>
          ({ ...stateFor(cityId ?? null), profile: { balance, avatar_id: 'timber' } }) as unknown as ServerState,
      );
      await useGameStore.getState().connect();
    });

    describe.each(purchases)('%s', (what, call, buy) => {
      it.each(['offline', 'unknown'])('is a late success when the server did charge it (%s)', async (reason) => {
        call.mockImplementationOnce(async () => {
          buys[what]();
          throw failed(reason);
        });
        await expect(buy()).resolves.toEqual({ ok: true, late: true });
        const s = useGameStore.getState();
        expect(s).toMatchObject({ balance, cloud: 'online', activeCityId: what === 'city' ? C : A });
        if (what === 'land') expect(s.cities[0]).toMatchObject({ bounds: { x: 0, y: -5, w: 16, h: 21 }, expansions: 1 });
        else expect(s.cities.map((c) => c.id)).toEqual([A, B, C]);
      });

      it.each(['offline', 'unknown'])('is unknown (Wood not spent) when the server says nothing was bought (%s)', async (reason) => {
        call.mockRejectedValueOnce(failed(reason));
        await expect(buy()).resolves.toEqual({ ok: false, reason: 'unknown' });
        expect(useGameStore.getState()).toMatchObject({ balance: 3000, cloud: 'online', activeCityId: A });
      });

      it.each(['offline', 'unknown'])('is unconfirmed when the server cannot be asked (%s)', async (reason) => {
        call.mockRejectedValueOnce(failed(reason));
        mocked.fetchState.mockRejectedValue(failed(reason));
        await expect(buy()).resolves.toEqual({ ok: false, reason: 'unconfirmed' });
        expect(useGameStore.getState().cloud).toBe(reason === 'offline' ? 'offline' : 'online');
      });

      it('still knows it went through when a refresh brought it in before the failure', async () => {
        call.mockImplementationOnce(async () => {
          buys[what]();
          await useGameStore.getState().connect();
          mocked.fetchState.mockRejectedValue(failed('offline'));
          throw failed('offline');
        });
        await expect(buy()).resolves.toEqual({ ok: true, late: true });
        expect(useGameStore.getState().balance).toBe(balance);
      });

      it('passes a clear refusal on', async () => {
        call.mockRejectedValueOnce(failed('insufficient_wood'));
        await expect(buy()).resolves.toEqual({ ok: false, reason: 'insufficient_wood' });
      });
    });
  });

  it('returns a deleted city’s buildings to the pool', async () => {
    tiles[B] = [{ x: 2, y: 2, item_id: 'lamp-post' }];
    await useGameStore.getState().connect();
    expect(useGameStore.getState().placedElsewhere).toEqual({ 'lamp-post': 1 });

    await expect(useGameStore.getState().deleteCity(B)).resolves.toEqual({ ok: true });
    const s = useGameStore.getState();
    expect(s.cities.map((c) => c.id)).toEqual([A]);
    expect(s.placedElsewhere).toEqual({});
    expect(s.placeItem('lamp-post', 3, 3)).toBe(true);
  });

  it('switches to the first city when the one on screen is deleted', async () => {
    await useGameStore.getState().connect();
    useGameStore.getState().switchCity(B);
    await flush();
    await useGameStore.getState().deleteCity(B);
    expect(useGameStore.getState()).toMatchObject({ activeCityId: A, city: [{ itemId: 'bakery', x: 1, y: 1 }] });
  });

  it('clears the city on screen in one go and drops its queued changes', async () => {
    await useGameStore.getState().connect();
    // Queued for A before the clear (not yet replayed); the clear makes it moot.
    useGameStore.setState({ pendingCity: [{ cityId: null, op: 'remove', x: 1, y: 1 }] });
    await expect(useGameStore.getState().clearCity(A)).resolves.toEqual({ ok: true });
    expect(mocked.clearCity).toHaveBeenCalledWith(A);
    const s = useGameStore.getState();
    expect(s.city).toEqual([]);
    expect(s.pendingCity).toEqual([]);
    expect(s.cities.find((c) => c.id === A)?.lots).toBe(0);
    expect(s.placeItem('bakery', 5, 5)).toBe(true);
  });

  it('clears another city and returns its buildings to the pool', async () => {
    tiles[B] = [{ x: 2, y: 2, item_id: 'lamp-post' }];
    await useGameStore.getState().connect();
    await useGameStore.getState().loadCityTiles(B);
    expect(useGameStore.getState().placedElsewhere).toEqual({ 'lamp-post': 1 });

    await expect(useGameStore.getState().clearCity(B)).resolves.toEqual({ ok: true });
    const s = useGameStore.getState();
    expect(s.city).toEqual([{ itemId: 'bakery', x: 1, y: 1 }]); // A untouched
    expect(s.cityTiles[B]).toEqual([]);
    expect(s.placedElsewhere).toEqual({});
    expect(s.placeItem('lamp-post', 3, 3)).toBe(true);
  });

  it('needs a connection to clear a city', async () => {
    mocked.ensureSession.mockRejectedValue(offline());
    await expect(useGameStore.getState().clearCity(A)).resolves.toEqual({ ok: false, reason: 'offline' });
    expect(mocked.clearCity).not.toHaveBeenCalled();
  });

  it('keeps the last city', async () => {
    list = [list[0]];
    delete tiles[B];
    await useGameStore.getState().connect();
    await expect(useGameStore.getState().deleteCity(A)).resolves.toEqual({ ok: false, reason: 'last_city' });
    expect(mocked.deleteCity).not.toHaveBeenCalled();
  });

  it('replays a change made offline in another city to that city', async () => {
    await useGameStore.getState().connect();
    useGameStore.getState().switchCity(B);
    await flush();
    useGameStore.setState({ cloud: 'offline' });
    useGameStore.getState().placeItem('lamp-post', 6, 6);
    useGameStore.getState().switchCity(A);
    expect(useGameStore.getState().pendingCity).toEqual([{ cityId: B, op: 'place', itemId: 'lamp-post', x: 6, y: 6 }]);

    await useGameStore.getState().connect();
    expect(mocked.placeItem).toHaveBeenLastCalledWith(B, 'lamp-post', 6, 6);
    expect(tiles[B]).toEqual([{ x: 6, y: 6, item_id: 'lamp-post' }]);
    expect(useGameStore.getState()).toMatchObject({ activeCityId: A, pendingCity: [], placedElsewhere: { 'lamp-post': 1 } });
  });
});

describe('recycling spare cards', () => {
  const failed = (r: string) => new (api.BackendError as unknown as new (r: string) => Error)(r);
  const PICKS = [
    { itemId: 'bakery', cards: 2 },
    { itemId: 'cobblestone-street', cards: 1 },
  ] as const;
  const recycle = () => useGameStore.getState().recycleCards(PICKS);
  let balance: number;
  let bakeries: number;
  let streets: number;
  const recycled = () => {
    balance += 12;
    bakeries -= 2;
    streets -= 4;
    return { wood: 12, balance, inventory: { bakery: bakeries, 'cobblestone-street': streets } };
  };

  beforeEach(async () => {
    [balance, bakeries, streets] = [3000, 4, 12];
    mocked.fetchState.mockImplementation(
      async () =>
        ({
          profile: { balance, avatar_id: 'timber' },
          steps: {},
          inventory: { bakery: { count: bakeries, foil: 1 }, 'cobblestone-street': { count: streets, foil: 0 } },
          city: [...serverCity],
        }) as unknown as ServerState,
    );
    mocked.recycleCards.mockReset();
    mocked.recycleCards.mockImplementation(async () => recycled());
    await useGameStore.getState().connect();
  });

  it('waits for the server, then takes over its balance and counts', async () => {
    const done = recycle();
    expect(useGameStore.getState()).toMatchObject({ balance: 3000, collection: { bakery: { count: 4 } } });
    await expect(done).resolves.toEqual({ ok: true });
    expect(mocked.recycleCards).toHaveBeenCalledWith([
      { item_id: 'bakery', cards: 2, have: 4 },
      { item_id: 'cobblestone-street', cards: 1, have: 12 },
    ]);
    const s = useGameStore.getState();
    expect(s.balance).toBe(3012);
    expect(s.collection).toEqual({ bakery: { count: 2, foil: 1 }, 'cobblestone-street': { count: 8, foil: 0 } });
  });

  it('waits for a building that is still being placed', async () => {
    let answer = () => {};
    mocked.placeItem.mockImplementationOnce(
      (_city, item_id, x, y) =>
        new Promise((resolve) => {
          answer = () => {
            serverCity.push({ x, y, item_id });
            resolve({ city_id: 'city-1', x, y, item_id });
          };
        }),
    );
    useGameStore.getState().placeItem('bakery', 2, 2);
    const done = recycle();
    await flush();
    expect(mocked.recycleCards).not.toHaveBeenCalled();
    answer();
    await expect(done).resolves.toEqual({ ok: true });
    expect(useGameStore.getState().city).toEqual([{ itemId: 'bakery', x: 2, y: 2 }]);
  });

  it('replays a building whose request was cut off before it recycles', async () => {
    mocked.placeItem.mockRejectedValueOnce(offline());
    useGameStore.getState().placeItem('bakery', 2, 2);
    await expect(recycle()).resolves.toEqual({ ok: true });
    expect(mocked.placeItem).toHaveBeenCalledTimes(2);
    expect(mocked.placeItem.mock.invocationCallOrder[1]).toBeLessThan(mocked.recycleCards.mock.invocationCallOrder[0]);
    expect(useGameStore.getState().pendingCity).toEqual([]);
  });

  it('needs a connection', async () => {
    useGameStore.setState({ cloud: 'offline' });
    mocked.ensureSession.mockRejectedValueOnce(offline());
    await expect(recycle()).resolves.toEqual({ ok: false, reason: 'offline' });
    expect(mocked.recycleCards).not.toHaveBeenCalled();
  });

  it('passes a refusal on and refreshes the cards', async () => {
    mocked.recycleCards.mockImplementationOnce(async () => {
      bakeries = 3; // changed on another phone
      throw failed('stale_inventory');
    });
    await expect(recycle()).resolves.toEqual({ ok: false, reason: 'stale_inventory' });
    await flush();
    expect(useGameStore.getState().collection.bakery?.count).toBe(3);
  });

  describe.each(['offline', 'unknown'])('when the answer is lost (%s)', (reason) => {
    it('is a late success when the server did recycle, and is never sent again', async () => {
      mocked.recycleCards.mockImplementationOnce(async () => {
        recycled();
        throw failed(reason);
      });
      await expect(recycle()).resolves.toEqual({ ok: true, late: true });
      expect(useGameStore.getState()).toMatchObject({ balance: 3012, collection: { bakery: { count: 2 } } });
      expect(mocked.recycleCards).toHaveBeenCalledTimes(1);
    });

    it('says nothing was recycled when the server says so', async () => {
      mocked.recycleCards.mockRejectedValueOnce(failed(reason));
      await expect(recycle()).resolves.toEqual({ ok: false, reason: 'unknown' });
      expect(useGameStore.getState().collection.bakery?.count).toBe(4);
    });

    it('does not take new cards from another phone for a recycle', async () => {
      mocked.recycleCards.mockImplementationOnce(async () => {
        bakeries += 1;
        streets += 4;
        throw failed(reason);
      });
      await expect(recycle()).resolves.toEqual({ ok: false, reason: 'unknown' });
    });

    it('is unconfirmed when the server cannot be asked', async () => {
      mocked.recycleCards.mockRejectedValueOnce(failed(reason));
      mocked.fetchState.mockRejectedValue(failed(reason));
      await expect(recycle()).resolves.toEqual({ ok: false, reason: 'unconfirmed' });
    });
  });
});

describe('reminders', () => {
  const reschedule = jest.fn(async () => {});
  beforeEach(() => {
    setReminderSync(reschedule);
    useGameStore.setState({ notify: DEFAULT_NOTIFY, notifyAsked: false, packReadyNotified: false });
  });
  afterEach(() => setReminderSync(null));

  it('plans the reminders again after every connect', async () => {
    await useGameStore.getState().connect();
    expect(useGameStore.getState().cloud).toBe('online');
    expect(reschedule).toHaveBeenCalledTimes(1);
  });

  it('turns reminders on only once the phone allows them', async () => {
    jest.mocked(askPermission).mockResolvedValueOnce('denied');
    useGameStore.setState({ notify: { ...DEFAULT_NOTIFY, walk: false } });
    await expect(useGameStore.getState().enableReminders()).resolves.toBe('denied');
    // A phone where notifications can't run says so, rather than "denied".
    jest.mocked(askPermission).mockResolvedValueOnce('unavailable');
    await expect(useGameStore.getState().enableReminders()).resolves.toBe('unavailable');
    expect(useGameStore.getState()).toMatchObject({ notifyAsked: true, notify: { enabled: false } });
    expect(reschedule).not.toHaveBeenCalled();

    await expect(useGameStore.getState().enableReminders()).resolves.toBe('on');
    // Every kind comes on with the switch.
    expect(useGameStore.getState().notify).toMatchObject({ enabled: true, walk: true, packReady: true, expiring: true });
    expect(reschedule).toHaveBeenCalledTimes(1);
  });

  it('remembers a "not now" without scheduling anything', () => {
    useGameStore.getState().declineReminders();
    expect(useGameStore.getState()).toMatchObject({ notifyAsked: true, notify: DEFAULT_NOTIFY });
    expect(reschedule).not.toHaveBeenCalled();
  });

  it('merges a settings change and plans again', () => {
    useGameStore.getState().setNotify({ time: { h: 9, m: 0 }, preset: 'morning' });
    expect(useGameStore.getState().notify).toEqual({ ...DEFAULT_NOTIFY, time: { h: 9, m: 0 }, preset: 'morning' });
    expect(reschedule).toHaveBeenCalledTimes(1);
  });

  it('ends the pack-ready stretch with a purchase', async () => {
    useGameStore.setState({ cloud: 'online', balance: 300, packReadyNotified: true });
    mocked.buyPack.mockResolvedValue({
      opening_id: 'o-1',
      set_id: 'cozy-downtown',
      balance: 0,
      cards: [{ position: 0, item_id: 'lamp-post', rarity: 'common', foil: false }],
    });
    await expect(useGameStore.getState().buyPack('cozy-downtown')).resolves.toEqual({ ok: true });
    expect(useGameStore.getState().packReadyNotified).toBe(false);
    expect(reschedule).toHaveBeenCalled();
  });

  it('forgets the stretch on sign-out but keeps the settings (they belong to the phone)', async () => {
    const notify = { ...DEFAULT_NOTIFY, enabled: true };
    useGameStore.setState({
      cloud: 'online',
      accountEmail: 'bry@example.com',
      profilePending: false,
      notify,
      notifyAsked: true,
      packReadyNotified: true,
    });
    await expect(useGameStore.getState().signOut()).resolves.toBe('ok');
    expect(useGameStore.getState()).toMatchObject({ notify, notifyAsked: true, packReadyNotified: false });
    useGameStore.getState().pauseLive();
  });
});

describe('push token', () => {
  const TOKEN = 'ExponentPushToken[phone-1]';

  beforeEach(() => {
    jest.mocked(pushSupported).mockReturnValue(true);
    jest.mocked(pushToken).mockResolvedValue(TOKEN);
    jest.mocked(permissionStatus).mockResolvedValue('granted');
  });
  afterEach(() => {
    useGameStore.getState().pauseLive();
    jest.mocked(pushSupported).mockReturnValue(false);
    jest.mocked(pushToken).mockResolvedValue(null);
    jest.mocked(permissionStatus).mockResolvedValue('granted');
  });

  it('registers on connect with news on, and only once', async () => {
    await useGameStore.getState().connect();
    await flush();

    expect(mocked.registerPushToken).toHaveBeenCalledTimes(1);
    expect(mocked.registerPushToken).toHaveBeenCalledWith(TOKEN, expect.any(String), true);
    expect(useGameStore.getState().pushSent).toEqual({ token: TOKEN, news: true });

    await useGameStore.getState().connect();
    await flush();
    expect(mocked.registerPushToken).toHaveBeenCalledTimes(1);
  });

  it('registers as soon as it has a session, before the steps go up', async () => {
    useGameStore.setState({ stepsToday: 1200 });

    await useGameStore.getState().connect();
    await flush();

    // It starts first (checking the permission); the two then run side by side.
    expect(mocked.syncSteps).toHaveBeenCalled();
    expect(jest.mocked(permissionStatus).mock.invocationCallOrder[0]).toBeLessThan(
      mocked.syncSteps.mock.invocationCallOrder[0],
    );
    expect(mocked.registerPushToken).toHaveBeenCalledTimes(1);
  });

  it('registers even when the state download fails', async () => {
    mocked.fetchState.mockRejectedValueOnce(offline());

    await useGameStore.getState().connect();
    await flush();

    expect(useGameStore.getState().cloud).toBe('offline');
    expect(mocked.registerPushToken).toHaveBeenCalledTimes(1);
    expect(useGameStore.getState().pushSent).toEqual({ token: TOKEN, news: true });
  });

  it('registers even when the step sync fails', async () => {
    useGameStore.setState({ stepsToday: 1200 });
    mocked.syncSteps.mockRejectedValueOnce(new Error('boom'));

    await useGameStore.getState().connect();
    await flush();

    expect(mocked.fetchState).not.toHaveBeenCalled();
    expect(mocked.registerPushToken).toHaveBeenCalledTimes(1);
    expect(useGameStore.getState().pushSent).toEqual({ token: TOKEN, news: true });
  });

  it.each(['denied', 'undetermined'] as const)('asks Expo for nothing while notifications are %s', async (status) => {
    jest.mocked(permissionStatus).mockResolvedValue(status);

    await useGameStore.getState().connect();
    await flush();

    expect(pushToken).not.toHaveBeenCalled();
    expect(mocked.registerPushToken).not.toHaveBeenCalled();
    expect(mocked.unregisterPushToken).not.toHaveBeenCalled();
    expect(useGameStore.getState().pushSent).toBeNull();
  });

  // `news: false` is what builds before #268 registered for players who refused.
  it.each([true, false])('removes a registered token (news %s) once notifications are not allowed', async (news) => {
    useGameStore.setState({ pushSent: { token: TOKEN, news } });
    jest.mocked(permissionStatus).mockResolvedValue('denied');

    await useGameStore.getState().connect();
    await flush();

    expect(mocked.unregisterPushToken).toHaveBeenCalledTimes(1);
    expect(mocked.unregisterPushToken).toHaveBeenCalledWith(TOKEN);
    expect(stopTokenUpdates).toHaveBeenCalled();
    expect(pushToken).not.toHaveBeenCalled();
    expect(mocked.registerPushToken).not.toHaveBeenCalled();
    expect(useGameStore.getState()).toMatchObject({ pushSent: null, pushNews: true });

    await useGameStore.getState().connect();
    await flush();
    expect(mocked.unregisterPushToken).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['offline', () => offline()],
    ['refused by the server', () => new Error('boom')],
  ])('tries a removal again on the next connect when it was %s', async (_name, error) => {
    const sent = { token: TOKEN, news: true };
    useGameStore.setState({ pushSent: sent });
    jest.mocked(permissionStatus).mockResolvedValue('denied');
    mocked.unregisterPushToken.mockRejectedValueOnce(error());

    await useGameStore.getState().connect();
    await flush();
    expect(useGameStore.getState().pushSent).toEqual(sent);

    await useGameStore.getState().connect();
    await flush();
    expect(mocked.unregisterPushToken).toHaveBeenCalledTimes(2);
    expect(useGameStore.getState().pushSent).toBeNull();
  });

  it('registers once notifications are allowed later in the phone settings', async () => {
    jest.mocked(permissionStatus).mockResolvedValue('denied');
    await useGameStore.getState().connect();
    await flush();
    expect(mocked.registerPushToken).not.toHaveBeenCalled();

    jest.mocked(permissionStatus).mockResolvedValue('granted');
    await useGameStore.getState().connect();
    await flush();
    expect(mocked.registerPushToken).toHaveBeenCalledWith(TOKEN, expect.any(String), true);
    expect(useGameStore.getState().pushSent).toEqual({ token: TOKEN, news: true });
  });

  it('registers at once when notifications are allowed in the app', async () => {
    jest.mocked(permissionStatus).mockResolvedValue('undetermined');
    await useGameStore.getState().connect();
    await flush();
    expect(mocked.registerPushToken).not.toHaveBeenCalled();

    jest.mocked(permissionStatus).mockResolvedValue('granted');
    await expect(useGameStore.getState().enableReminders()).resolves.toBe('on');
    await flush();
    expect(mocked.registerPushToken).toHaveBeenCalledWith(TOKEN, expect.any(String), true);
  });

  it.each([null, { token: TOKEN, news: true }])('changes nothing when the permission check fails (%j)', async (sent) => {
    useGameStore.setState({ pushSent: sent });
    jest.mocked(permissionStatus).mockResolvedValue('unavailable');

    await useGameStore.getState().connect();
    await flush();

    expect(pushToken).not.toHaveBeenCalled();
    expect(stopTokenUpdates).not.toHaveBeenCalled();
    expect(mocked.registerPushToken).not.toHaveBeenCalled();
    expect(mocked.unregisterPushToken).not.toHaveBeenCalled();
    expect(useGameStore.getState().pushSent).toEqual(sent);
  });

  it('sends a switch change at once while online', async () => {
    useGameStore.setState({ cloud: 'online', pushSent: { token: TOKEN, news: true } });

    useGameStore.getState().setPushNews(false);
    await flush();

    expect(mocked.registerPushToken).toHaveBeenCalledWith(TOKEN, expect.any(String), false);
    expect(useGameStore.getState()).toMatchObject({ pushNews: false, pushSent: { token: TOKEN, news: false } });
  });

  it('queues a switch change made offline until the next connect', async () => {
    useGameStore.setState({ cloud: 'offline', pushSent: { token: TOKEN, news: true } });

    useGameStore.getState().setPushNews(false);
    await flush();
    expect(mocked.registerPushToken).not.toHaveBeenCalled();
    expect(useGameStore.getState().pushSent).toEqual({ token: TOKEN, news: true });

    await useGameStore.getState().connect();
    await flush();
    expect(mocked.registerPushToken).toHaveBeenCalledWith(TOKEN, expect.any(String), false);
  });

  it('stays pending when the registration is cut off', async () => {
    mocked.registerPushToken.mockRejectedValueOnce(offline());

    await useGameStore.getState().connect();
    await flush();
    expect(useGameStore.getState().pushSent).toBeNull();

    await useGameStore.getState().connect();
    await flush();
    expect(useGameStore.getState().pushSent).toEqual({ token: TOKEN, news: true });
  });

  it('does nothing in Expo Go', async () => {
    jest.mocked(pushSupported).mockReturnValue(false);
    jest.mocked(pushToken).mockResolvedValue(null);

    await useGameStore.getState().connect();
    useGameStore.getState().setPushNews(false);
    await flush();

    expect(pushToken).not.toHaveBeenCalled();
    expect(mocked.registerPushToken).not.toHaveBeenCalled();
  });

  it('unregisters before signing out, then the new guest registers the phone', async () => {
    useGameStore.setState({
      cloud: 'online',
      accountEmail: 'bry@example.com',
      profilePending: false,
      pushSent: { token: TOKEN, news: true },
    });
    mocked.ensureSession.mockResolvedValue('guest-2');

    await expect(useGameStore.getState().signOut()).resolves.toBe('ok');
    await flush();
    await flush();

    expect(mocked.unregisterPushToken).toHaveBeenCalledWith(TOKEN);
    expect(mocked.unregisterPushToken.mock.invocationCallOrder[0]).toBeLessThan(
      mocked.signOutDevice.mock.invocationCallOrder[0],
    );
    // The new guest's first connect registers the token again (for the guest).
    expect(mocked.registerPushToken.mock.invocationCallOrder[0]).toBeGreaterThan(
      mocked.signOutDevice.mock.invocationCallOrder[0],
    );
    expect(useGameStore.getState().pushSent).toEqual({ token: TOKEN, news: true });
  });

  it('signs out even when the unregister fails', async () => {
    useGameStore.setState({ cloud: 'online', accountEmail: 'bry@example.com', pushSent: { token: TOKEN, news: true } });
    mocked.unregisterPushToken.mockRejectedValueOnce(new Error('boom'));

    await expect(useGameStore.getState().signOut()).resolves.toBe('ok');
    expect(mocked.signOutDevice).toHaveBeenCalledTimes(1);
  });

  it('signs out without asking Expo for a token while notifications are refused', async () => {
    useGameStore.setState({ cloud: 'online', accountEmail: 'bry@example.com' });
    jest.mocked(permissionStatus).mockResolvedValue('denied');

    await expect(useGameStore.getState().signOut()).resolves.toBe('ok');
    await flush();

    expect(pushToken).not.toHaveBeenCalled();
    expect(mocked.unregisterPushToken).not.toHaveBeenCalled();
    expect(mocked.registerPushToken).not.toHaveBeenCalled();
  });

  it('still finds the token at sign-out when its registration was never confirmed', async () => {
    useGameStore.setState({ cloud: 'online', accountEmail: 'bry@example.com' });

    await expect(useGameStore.getState().signOut()).resolves.toBe('ok');

    expect(mocked.unregisterPushToken).toHaveBeenCalledWith(TOKEN);
  });

  it('removes a refused token as the guest, before signing in to another account', async () => {
    useGameStore.setState({ cloud: 'online', pushSent: { token: TOKEN, news: true } });
    jest.mocked(permissionStatus).mockResolvedValue('denied');
    mocked.verifySignInCode.mockResolvedValue(SIGNED_IN);
    mocked.getAccountEmail.mockResolvedValueOnce('bry@example.com');

    await useGameStore.getState().signIn('bry@example.com', '123456');
    await flush();

    expect(mocked.unregisterPushToken).toHaveBeenCalledTimes(1);
    expect(mocked.unregisterPushToken.mock.invocationCallOrder[0]).toBeLessThan(
      mocked.verifySignInCode.mock.invocationCallOrder[0],
    );
    expect(mocked.registerPushToken).not.toHaveBeenCalled();
    expect(useGameStore.getState()).toMatchObject({ accountEmail: 'bry@example.com', pushSent: null });
  });

  it('signs in even when removing a refused token fails', async () => {
    useGameStore.setState({ cloud: 'online', pushSent: { token: TOKEN, news: true } });
    jest.mocked(permissionStatus).mockResolvedValue('denied');
    mocked.unregisterPushToken.mockRejectedValueOnce(new Error('boom'));
    mocked.verifySignInCode.mockResolvedValue(SIGNED_IN);
    mocked.getAccountEmail.mockResolvedValueOnce('bry@example.com');

    await useGameStore.getState().signIn('bry@example.com', '123456');

    expect(useGameStore.getState().accountEmail).toBe('bry@example.com');
  });

  it('moves the token to the account on sign-in, keeping the news choice', async () => {
    useGameStore.setState({ cloud: 'online', pushNews: false, pushSent: { token: TOKEN, news: false } });
    mocked.verifySignInCode.mockResolvedValue(SIGNED_IN);

    await useGameStore.getState().signIn('bry@example.com', '123456');
    await flush();

    expect(mocked.registerPushToken).toHaveBeenCalledTimes(1);
    expect(mocked.registerPushToken.mock.invocationCallOrder[0]).toBeGreaterThan(
      mocked.verifySignInCode.mock.invocationCallOrder[0],
    );
    expect(mocked.registerPushToken).toHaveBeenCalledWith(TOKEN, expect.any(String), false);
    expect(useGameStore.getState()).toMatchObject({ pushNews: false, pushSent: { token: TOKEN, news: false } });
  });
});

describe('Legendary meter', () => {
  const cards = [
    { position: 0, item_id: 'lamp-post', rarity: 'common', foil: false },
    { position: 1, item_id: 'bakery', rarity: 'uncommon', foil: false },
  ];

  beforeEach(() => {
    useGameStore.setState({
      cloud: 'online',
      balance: 600,
      pity: { 'cozy-downtown': { sinceLegendary: 10, sinceEpic: 4 }, 'neon-harbor': { sinceLegendary: 3, sinceEpic: 3 } },
    });
  });
  afterEach(() => useGameStore.getState().pauseLive());

  it("adopts buy_pack's counts and hands the summary the meter's move", async () => {
    mocked.buyPack.mockResolvedValue({
      opening_id: 'o-1',
      set_id: 'cozy-downtown',
      balance: 300,
      cards,
      pity: { since_legendary: 11, since_epic: 0, guaranteed: 'epic' },
    });
    await expect(useGameStore.getState().buyPack('cozy-downtown')).resolves.toEqual({ ok: true });
    const s = useGameStore.getState();
    expect(s.pity).toEqual({
      'cozy-downtown': { sinceLegendary: 11, sinceEpic: 0 },
      // Other sets keep their own meter.
      'neon-harbor': { sinceLegendary: 3, sinceEpic: 3 },
    });
    expect(s.pendingPack?.news.pity).toEqual({
      before: { sinceLegendary: 10, sinceEpic: 4 },
      after: { sinceLegendary: 11, sinceEpic: 0 },
      guaranteed: 'epic',
    });
  });

  it('counts the pack from its cards when the answer has no meter', async () => {
    mocked.buyPack.mockResolvedValue({ opening_id: 'o-2', set_id: 'blossom-gardens', balance: 100, cards });
    await useGameStore.getState().buyPack('blossom-gardens');
    expect(useGameStore.getState().pity['blossom-gardens']).toEqual({ sinceLegendary: 1, sinceEpic: 1 });
    expect(useGameStore.getState().pendingPack?.news.pity.guaranteed).toBeNull();
  });

  it('starts over at zero after a reset', async () => {
    mocked.resetProgress.mockResolvedValue(undefined as never);
    await expect(useGameStore.getState().reset()).resolves.toBe('done');
    expect(useGameStore.getState().pity).toEqual({});
  });
});

describe('foil Wood and foil sets', () => {
  const cards = [
    { position: 0, item_id: 'lamp-post', rarity: 'common', foil: true, foil_wood: 10 },
    { position: 1, item_id: 'bakery', rarity: 'uncommon', foil: false, foil_wood: 0 },
  ];
  const answer = { opening_id: 'o-1', set_id: 'cozy-downtown', cards };

  beforeEach(() => useGameStore.setState({ cloud: 'online', balance: 600 }));
  afterEach(() => useGameStore.getState().pauseLive());

  it("takes the server's balance as it is and hands the summary what the foils paid", async () => {
    mocked.buyPack.mockResolvedValue({ ...answer, balance: 310, foil: { wood: 10, set_reward: null } });
    await expect(useGameStore.getState().buyPack('cozy-downtown')).resolves.toEqual({ ok: true });
    const s = useGameStore.getState();
    expect(s.balance).toBe(310);
    expect(s.pendingPack?.cards.map((c) => c.foilWood)).toEqual([10, 0]);
    expect(s.pendingPack?.news.foil).toEqual({ before: 0, after: 1, wood: 10, reward: null });
    expect(s.collection['golden-carousel']).toBeUndefined();
  });

  it('adds a granted building with the cards, ready to place at once', async () => {
    mocked.buyPack.mockResolvedValue({
      ...answer,
      balance: 1310,
      foil: { wood: 10, set_reward: { item_id: 'golden-carousel', wood: 1000 } },
    });
    await useGameStore.getState().buyPack('cozy-downtown');
    const s = useGameStore.getState();
    expect(s.balance).toBe(1310);
    expect(s.collection['golden-carousel']).toEqual({ count: 1, foil: 0 });
    expect(s.pendingPack?.news.foil.reward).toEqual({ itemId: 'golden-carousel', wood: 1000 });
    expect(s.placeItem('golden-carousel', 4, 4)).toBe(true);
    await flush();
    expect(mocked.placeItem).toHaveBeenCalledWith(null, 'golden-carousel', 4, 4);
  });

  it('opens the pack as usual when the answer has no foil data (an older server)', async () => {
    const plain = cards.map(({ foil_wood: _, ...c }) => c);
    mocked.buyPack.mockResolvedValue({ ...answer, balance: 300, cards: plain });
    await expect(useGameStore.getState().buyPack('cozy-downtown')).resolves.toEqual({ ok: true });
    const s = useGameStore.getState();
    expect(s.pendingPack?.cards.map((c) => c.foilWood)).toEqual([0, 0]);
    expect(s.pendingPack?.news.foil).toEqual({ before: 0, after: 1, wood: 0, reward: null });
  });
});

describe('reset is for guests only (#132)', () => {
  beforeEach(() => {
    mocked.resetProgress.mockReset();
    useGameStore.setState({ cloud: 'online', accountEmail: null, balance: 999 });
  });
  afterEach(() => {
    useGameStore.setState({ accountEmail: null });
    useGameStore.getState().pauseLive();
  });

  it('never asks the server to wipe an email account', async () => {
    useGameStore.setState({ accountEmail: 'player@example.test' });
    await expect(useGameStore.getState().reset()).resolves.toBe('not_guest');
    expect(mocked.resetProgress).not.toHaveBeenCalled();
    expect(useGameStore.getState().balance).toBe(999);
  });

  it("keeps everything when the server refuses (the phone thought it was a guest)", async () => {
    mocked.resetProgress.mockRejectedValue(new api.BackendError('not_guest'));
    await expect(useGameStore.getState().reset()).resolves.toBe('not_guest');
    expect(useGameStore.getState().balance).toBe(999);
  });

  it('says offline without calling the server', async () => {
    useGameStore.setState({ cloud: 'offline' });
    await expect(useGameStore.getState().reset()).resolves.toBe('offline');
    expect(mocked.resetProgress).not.toHaveBeenCalled();
  });
});

describe('a pack purchase that fails without a reason', () => {
  const unknown = () => new (api.BackendError as unknown as new (r: string) => Error)('unknown');
  /** The server's state with this many packs opened. */
  const serverHas = (packs_opened: number, balance: number) =>
    mocked.fetchState.mockResolvedValue({
      profile: { balance, packs_opened },
      steps: {},
      inventory: {},
      city: [],
    } as unknown as ServerState);
  const buy = () => useGameStore.getState().buyPack('cozy-downtown');

  beforeEach(() => {
    useGameStore.setState({ cloud: 'online', balance: 300, packsOpened: 2 });
    mocked.buyPack.mockRejectedValue(unknown());
  });

  it('is delivered late when the server did charge it', async () => {
    serverHas(3, 0);
    await expect(buy()).resolves.toEqual({ ok: false, reason: 'delivered_late' });
    expect(useGameStore.getState().balance).toBe(0);
  });

  it('stays unknown (Wood not spent) when the server says nothing was bought', async () => {
    serverHas(2, 300);
    await expect(buy()).resolves.toEqual({ ok: false, reason: 'unknown' });
    expect(useGameStore.getState()).toMatchObject({ balance: 300, cloud: 'online' });
  });

  it('is unconfirmed when the server cannot be asked', async () => {
    mocked.fetchState.mockRejectedValue(unknown());
    await expect(buy()).resolves.toEqual({ ok: false, reason: 'unconfirmed' });
  });
});
