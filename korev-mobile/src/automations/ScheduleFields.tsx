import { X } from 'lucide-react-native';
import { useState } from 'react';
import {
  Pressable,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import type {
  AutomationSchedule,
  TimeWindow,
} from '../../../korev-desktop/src/shared/model';
import {
  DAY_NAMES,
  describeSchedule,
  formatNextRun,
  nextRunAt,
  scheduleError,
} from '../../../korev-desktop/src/shared/schedule';
import { ROW_ICON_SIZE } from '../ListRow';
import { PickerButton } from '../PickerSheet';
import { useTheme, type Theme } from '../theme';
import { MIN_TOUCH_TARGET, switchTrack } from '../ui';
import {
  DEFAULT_TIME,
  DEFAULT_WINDOW,
  intervalAmount,
  intervalMinutes,
  intervalUnit,
  MONDAY_FIRST,
  switchedKind,
  toggledDay,
  typedTime,
  type IntervalUnit,
  type ScheduleKind,
} from './scheduleForm';

type Styles = ReturnType<typeof makeStyles>;
type IntervalSchedule = Extract<AutomationSchedule, { kind: 'interval' }>;
type TimesSchedule = Extract<AutomationSchedule, { kind: 'times' }>;

const KINDS: { kind: ScheduleKind; label: string }[] = [
  { kind: 'interval', label: 'Repeat' },
  { kind: 'times', label: 'At set times' },
];
const UNITS: IntervalUnit[] = ['minutes', 'hours'];

function TimeInput({
  label,
  value,
  onChange,
  styles,
}: {
  label: string;
  value: string;
  onChange: (time: string) => void;
  styles: Styles;
}) {
  const theme = useTheme();
  return (
    <TextInput
      accessibilityLabel={label}
      value={value}
      placeholder={DEFAULT_TIME}
      placeholderTextColor={theme.fg4}
      keyboardType="number-pad"
      maxLength={5}
      selectTextOnFocus
      style={[styles.input, styles.time]}
      onChangeText={(text) => onChange(typedTime(text))}
    />
  );
}

function IntervalFields({
  schedule,
  onChange,
  styles,
}: {
  schedule: IntervalSchedule;
  onChange: (schedule: IntervalSchedule) => void;
  styles: Styles;
}) {
  const theme = useTheme();
  const [unit, setUnit] = useState(intervalUnit(schedule.minutes));
  const [amount, setAmount] = useState(intervalAmount(schedule.minutes, unit));

  function update(nextAmount: string, nextUnit: IntervalUnit) {
    setAmount(nextAmount);
    setUnit(nextUnit);
    onChange({ ...schedule, minutes: intervalMinutes(nextAmount, nextUnit) });
  }

  function updateWindow(window: Partial<TimeWindow>) {
    onChange({
      ...schedule,
      window: { ...DEFAULT_WINDOW, ...schedule.window, ...window },
    });
  }

  return (
    <>
      <View style={styles.row}>
        <Text style={styles.text}>Every</Text>
        <TextInput
          accessibilityLabel="Repeat every"
          value={amount}
          keyboardType="number-pad"
          selectTextOnFocus
          style={[styles.input, styles.amount]}
          onChangeText={(text) => update(text.replace(/\D/g, ''), unit)}
        />
        <PickerButton
          label="Unit"
          value={unit}
          title="Repeat every"
          options={UNITS.map((entry) => ({
            key: entry,
            label: entry,
            selected: entry === unit,
          }))}
          onSelect={(key) => update(amount, key as IntervalUnit)}
        />
      </View>
      <View style={styles.row}>
        <Switch
          accessibilityLabel="Only between"
          value={schedule.window !== null}
          trackColor={switchTrack(theme)}
          onValueChange={(on) =>
            onChange({ ...schedule, window: on ? DEFAULT_WINDOW : null })
          }
        />
        <Text style={styles.text}>Only between</Text>
      </View>
      {schedule.window ? (
        <View style={styles.row}>
          <TimeInput
            label="From"
            value={schedule.window.from}
            onChange={(from) => updateWindow({ from })}
            styles={styles}
          />
          <Text style={styles.muted}>and</Text>
          <TimeInput
            label="Until"
            value={schedule.window.until}
            onChange={(until) => updateWindow({ until })}
            styles={styles}
          />
        </View>
      ) : null}
    </>
  );
}

function TimesFields({
  schedule,
  onChange,
  styles,
}: {
  schedule: TimesSchedule;
  onChange: (schedule: TimesSchedule) => void;
  styles: Styles;
}) {
  const theme = useTheme();
  const setTimes = (times: string[]) => onChange({ ...schedule, times });
  return (
    <View style={styles.row}>
      {schedule.times.map((time, index) => (
        <View key={index} style={styles.timeEntry}>
          <TimeInput
            label={`Time ${index + 1}`}
            value={time}
            onChange={(next) =>
              setTimes(
                schedule.times.map((entry, at) =>
                  at === index ? next : entry,
                ),
              )
            }
            styles={styles}
          />
          {schedule.times.length > 1 ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Remove ${time}`}
              style={styles.remove}
              onPress={() =>
                setTimes(schedule.times.filter((_, at) => at !== index))
              }
            >
              <X size={ROW_ICON_SIZE} color={theme.fg3} />
            </Pressable>
          ) : null}
        </View>
      ))}
      <Pressable
        accessibilityRole="button"
        style={styles.addTime}
        onPress={() => setTimes([...schedule.times, DEFAULT_TIME])}
      >
        <Text style={styles.link}>+ Add time</Text>
      </Pressable>
    </View>
  );
}

function DayPicker({
  schedule,
  onChange,
  styles,
}: {
  schedule: AutomationSchedule;
  onChange: (schedule: AutomationSchedule) => void;
  styles: Styles;
}) {
  return (
    <View style={styles.days}>
      {MONDAY_FIRST.map((day) => {
        const on = schedule.days.includes(day);
        return (
          <Pressable
            key={day}
            accessibilityRole="checkbox"
            accessibilityLabel={DAY_NAMES[day]}
            accessibilityState={{ checked: on }}
            style={[styles.day, on && styles.dayOn]}
            onPress={() =>
              onChange({ ...schedule, days: toggledDay(schedule.days, day) })
            }
          >
            <Text style={[styles.dayText, on && styles.dayTextOn]}>
              {DAY_NAMES[day].charAt(0)}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function ScheduleSummary({
  schedule,
  styles,
}: {
  schedule: AutomationSchedule;
  styles: Styles;
}) {
  const error = scheduleError(schedule);
  if (error) return <Text style={styles.error}>{error}</Text>;
  const now = new Date();
  const next = nextRunAt(schedule, null, now);
  return (
    <Text style={styles.muted}>
      {describeSchedule(schedule)}
      {next ? ` · Next run ${formatNextRun(next, now)}` : ''}
    </Text>
  );
}

export function ScheduleFields({
  schedule,
  onChange,
}: {
  schedule: AutomationSchedule;
  onChange: (schedule: AutomationSchedule) => void;
}) {
  const styles = makeStyles(useTheme());
  return (
    <View style={styles.field}>
      <View accessibilityRole="tablist" style={styles.kinds}>
        {KINDS.map(({ kind, label }) => (
          <Pressable
            key={kind}
            accessibilityRole="tab"
            accessibilityState={{ selected: schedule.kind === kind }}
            style={[styles.kind, schedule.kind === kind && styles.kindOn]}
            onPress={() => onChange(switchedKind(schedule, kind))}
          >
            <Text
              style={[
                styles.kindText,
                schedule.kind === kind && styles.kindTextOn,
              ]}
            >
              {label}
            </Text>
          </Pressable>
        ))}
      </View>
      {schedule.kind === 'interval' ? (
        <IntervalFields
          schedule={schedule}
          onChange={onChange}
          styles={styles}
        />
      ) : (
        <TimesFields schedule={schedule} onChange={onChange} styles={styles} />
      )}
      <DayPicker schedule={schedule} onChange={onChange} styles={styles} />
      <ScheduleSummary schedule={schedule} styles={styles} />
    </View>
  );
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    field: { gap: 12 },
    kinds: {
      flexDirection: 'row',
      alignSelf: 'flex-start',
      padding: 3,
      borderRadius: 10,
      backgroundColor: theme.bgActive,
    },
    kind: {
      minHeight: 38,
      justifyContent: 'center',
      paddingHorizontal: 14,
      borderRadius: 8,
    },
    kindOn: { backgroundColor: theme.bgRaised },
    kindText: { color: theme.fg3, fontSize: 14, fontWeight: '500' },
    kindTextOn: { color: theme.fg1 },
    row: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: 10,
    },
    text: { color: theme.fg2, fontSize: 15 },
    muted: { color: theme.fg3, fontSize: 13 },
    error: { color: theme.dangerText, fontSize: 13 },
    link: { color: theme.accentText, fontSize: 15, fontWeight: '500' },
    input: {
      minHeight: MIN_TOUCH_TARGET,
      paddingHorizontal: 10,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: theme.border2,
      backgroundColor: theme.bgSurface,
      color: theme.fg1,
      fontSize: 15,
    },
    amount: { width: 64, textAlign: 'center' },
    time: { width: 76, textAlign: 'center' },
    timeEntry: { flexDirection: 'row', alignItems: 'center' },
    remove: {
      width: MIN_TOUCH_TARGET - 8,
      height: MIN_TOUCH_TARGET,
      alignItems: 'center',
      justifyContent: 'center',
    },
    addTime: { minHeight: MIN_TOUCH_TARGET, justifyContent: 'center' },
    days: { flexDirection: 'row', gap: 4 },
    day: {
      width: MIN_TOUCH_TARGET,
      height: MIN_TOUCH_TARGET,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: MIN_TOUCH_TARGET / 2,
      borderWidth: 1,
      borderColor: theme.border2,
    },
    dayOn: { backgroundColor: theme.accent, borderColor: theme.accent },
    dayText: { color: theme.fg3, fontSize: 14, fontWeight: '600' },
    dayTextOn: { color: theme.fgOnAccent },
  });
}
