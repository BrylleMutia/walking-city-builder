// Every test runs in a zone with daylight saving, so date rules (reminders, streaks, day
// keys) are checked across clock changes and give the same results on any machine and in
// CI (UTC). Set here, before the workers start: changing process.env.TZ inside a test
// file doesn't reach the process's clock.
module.exports = () => {
  process.env.TZ = 'Europe/Berlin';
};
