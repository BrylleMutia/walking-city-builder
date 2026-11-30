import DateTimePicker, { DateTimePickerAndroid, type DateTimePickerEvent } from '@react-native-community/datetimepicker';
import React, { useState } from 'react';
import { Platform, View } from 'react-native';

import {
  REMINDER_PRESETS,
  formatReminderTime,
  presetOf,
  type ReminderPreset,
} from '../../logic/reminders';
import { AppText } from '../ui/AppText';
import { Tap } from '../ui/Tap';

type Time = { h: number; m: number };

const CHIPS: { preset: ReminderPreset; label: string }[] = [
  { preset: 'morning', label: 'Morning' },
  { preset: 'midday', label: 'Midday' },
  { preset: 'evening', label: 'Evening' },
  { preset: 'custom', label: 'Custom…' },
];

const asDate = (t: Time) => new Date(2000, 0, 1, t.h, t.m);

/**
 * When the daily walk reminder comes: three presets or an exact time. "Custom…" opens
 * the phone's own time picker (a dialog on Android, a wheel under the chips on iOS) and
 * then shows the picked time. A picked time that equals a preset lights that chip.
 */
export function ReminderTimeChips({
  time,
  preset,
  onChange,
}: {
  time: Time;
  preset: ReminderPreset;
  onChange: (next: { time: Time; preset: ReminderPreset }) => void;
}) {
  const [iosPicker, setIosPicker] = useState(false);

  const picked = (event: DateTimePickerEvent, date?: Date) => {
    if (event.type !== 'set' || !date) return;
    const next = { h: date.getHours(), m: date.getMinutes() };
    onChange({ time: next, preset: presetOf(next) });
  };

  const choose = (p: ReminderPreset) => {
    if (p !== 'custom') {
      setIosPicker(false);
      onChange({ time: REMINDER_PRESETS[p], preset: p });
    } else if (Platform.OS === 'android') {
      DateTimePickerAndroid.open({ value: asDate(time), mode: 'time', onChange: picked });
    } else {
      setIosPicker((v) => !v);
    }
  };

  return (
    <View>
      <View className="flex-row" style={{ gap: 8 }}>
        {CHIPS.map(({ preset: p, label }) => {
          const on = p === preset;
          const sub =
            p === 'custom' ? (preset === 'custom' ? formatReminderTime(time) : 'Pick') : formatReminderTime(REMINDER_PRESETS[p]);
          return (
            <Tap
              key={p}
              onPress={() => choose(p)}
              haptics="tick"
              style={{ flex: 1 }}
              testID={`notify-time-${p}`}
              accessibilityLabel={`${p === 'custom' ? `Custom time, ${sub}` : `${label}, ${sub}`}${on ? ', selected' : ''}`}
              className={`rounded-chip py-2.5 items-center ${on ? 'bg-primary' : 'bg-mint-soft'}`}
            >
              <AppText weight="strong" tone={on ? 'white' : 'primary'} className="text-xs" numberOfLines={1}>
                {label}
              </AppText>
              <AppText weight="semi" tone={on ? 'white' : 'soft'} className="text-xs mt-0.5" numberOfLines={1}>
                {sub}
              </AppText>
            </Tap>
          );
        })}
      </View>
      {Platform.OS === 'ios' && iosPicker ? (
        <DateTimePicker value={asDate(time)} mode="time" display="spinner" onChange={picked} />
      ) : null}
    </View>
  );
}
