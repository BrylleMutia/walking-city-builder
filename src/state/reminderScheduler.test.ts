import { cancelAll, permissionStatus, scheduleAll } from '../lib/notify';
import { DEFAULT_NOTIFY } from '../logic/reminders';
import { dayKey, initialData } from './gameLogic';
import { rescheduleReminders } from './reminderScheduler';
import { useGameStore } from './useGameStore';

jest.mock('@react-native-async-storage/async-storage', () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('./backend', () => ({ BackendError: class extends Error {} }));
jest.mock('../lib/notify', () => ({
  cancelAll: jest.fn(async () => {}),
  permissionStatus: jest.fn(async () => 'granted'),
  scheduleAll: jest.fn(async () => true),
  askPermission: jest.fn(),
}));

const scheduled = () => jest.mocked(scheduleAll).mock.calls.at(-1)!;
const kinds = () => scheduled()[0].map((r) => r.kind);

beforeEach(() => {
  jest.clearAllMocks();
  useGameStore.setState({
    ...initialData(dayKey()),
    hydrated: true,
    onboarded: true,
    balance: 0,
    notify: { ...DEFAULT_NOTIFY, enabled: true },
    notifyAsked: true,
    packReadyNotified: false,
  });
});

it('schedules the week once reminders are on and allowed', async () => {
  await rescheduleReminders();
  expect(kinds()).toContain('walk');
  expect(kinds()).toContain('expiring');
  expect(scheduled()[1]).toEqual({ keepPackReady: false });
});

it('cancels ours when switched off, not allowed, or not onboarded', async () => {
  for (const state of [
    { notify: DEFAULT_NOTIFY },
    { onboarded: false },
  ]) {
    useGameStore.setState(state);
    await rescheduleReminders();
  }
  jest.mocked(permissionStatus).mockResolvedValueOnce('denied');
  useGameStore.setState({ onboarded: true, notify: { ...DEFAULT_NOTIFY, enabled: true } });
  await rescheduleReminders();
  expect(cancelAll).toHaveBeenCalledTimes(3);
  expect(scheduleAll).not.toHaveBeenCalled();
});

it("doesn't touch notifications for someone never asked", async () => {
  useGameStore.setState({ notify: DEFAULT_NOTIFY, notifyAsked: false });
  await rescheduleReminders();
  expect(cancelAll).not.toHaveBeenCalled();
});

it('sends one pack-ready reminder per stretch and keeps it until it fires', async () => {
  useGameStore.setState({ balance: 300 });
  await rescheduleReminders();
  expect(kinds()).toContain('packReady');
  expect(useGameStore.getState().packReadyNotified).toBe(true);

  // More Wood later: no second one, and the pending one is left in place.
  useGameStore.setState({ balance: 450 });
  await rescheduleReminders();
  expect(kinds()).not.toContain('packReady');
  expect(scheduled()[1]).toEqual({ keepPackReady: true });
});

it('ends the stretch once no pack is affordable, cancelling a pending one', async () => {
  useGameStore.setState({ balance: 120, packReadyNotified: true });
  await rescheduleReminders();
  expect(useGameStore.getState().packReadyNotified).toBe(false);
  expect(scheduled()[1]).toEqual({ keepPackReady: false });
});

it('runs one plan at a time', async () => {
  let release!: () => void;
  jest.mocked(scheduleAll).mockImplementationOnce(() => new Promise((r) => (release = () => r(true))));
  const first = rescheduleReminders();
  const second = rescheduleReminders();
  await new Promise((r) => setTimeout(r, 0));
  expect(scheduleAll).toHaveBeenCalledTimes(1);
  release();
  await Promise.all([first, second]);
  expect(scheduleAll).toHaveBeenCalledTimes(2);
});
