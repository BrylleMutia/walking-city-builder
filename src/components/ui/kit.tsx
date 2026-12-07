import { Feather } from '@expo/vector-icons';
import React from 'react';
import { View, type ViewProps } from 'react-native';

import { cardShadow, colors } from '../../theme/tokens';
import { AnimatedCounter } from './AnimatedCounter';
import { AppText } from './AppText';
import { Tap } from './Tap';
import { WoodIcon } from './WoodIcon';

export type FeatherName = React.ComponentProps<typeof Feather>['name'];

/** White rounded surface with the soft green shadow from the reference. */
export function Card({ className = '', style, ...rest }: ViewProps & { className?: string }) {
  return <View {...rest} className={`bg-card rounded-card ${className}`} style={[cardShadow, style]} />;
}

/** White circular icon button (back, bell, search). */
export function IconButton({
  icon,
  onPress,
  dot,
  size = 44,
  accessibilityLabel,
  testID,
}: {
  icon: FeatherName;
  onPress?: () => void;
  /** Small orange notification dot. */
  dot?: boolean;
  size?: number;
  accessibilityLabel?: string;
  testID?: string;
}) {
  return (
    <Tap
      onPress={onPress}
      testID={testID}
      accessibilityLabel={accessibilityLabel ?? icon}
      className="bg-card rounded-full items-center justify-center"
      surfaceStyle={[cardShadow, { width: size, height: size }]}
    >
      <Feather name={icon} size={size * 0.43} color={colors.ink.DEFAULT} />
      {dot && (
        <View
          className="absolute rounded-full bg-accent border-2 border-card"
          style={{ width: 10, height: 10, top: size * 0.24, right: size * 0.26 }}
        />
      )}
    </Tap>
  );
}

/**
 * The big call-to-action ("Book Now" in the reference). One `primary` per
 * screen; a second action next to it uses `outline` so the two never compete.
 */
export function PillButton({
  label,
  onPress,
  disabled,
  variant = 'primary',
  icon,
  price,
  style,
  testID,
}: {
  testID?: string;
  label: string;
  onPress?: () => void;
  disabled?: boolean;
  /** `danger` is for the confirm of a destructive action (it replaces the screen's primary button). */
  variant?: 'primary' | 'accent' | 'soft' | 'outline' | 'danger';
  icon?: FeatherName;
  /** Wood cost shown after the label ("Buy pack · 🪵 200"), so the price is visible at the tap. */
  price?: number;
  style?: ViewProps['style'];
}) {
  const bg = disabled
    ? 'bg-line'
    : variant === 'accent'
      ? 'bg-accent'
      : variant === 'danger'
        ? 'bg-danger'
        : variant === 'soft'
        ? 'bg-primary-soft'
        : variant === 'outline'
          ? 'bg-card border-2 border-primary'
          : 'bg-primary';
  const light = variant === 'soft' || variant === 'outline';
  // Disabled buttons often carry the message ("~3,000 more steps to go"), so their text stays readable.
  const tone = disabled ? 'soft' : light ? 'primary' : 'white';
  const iconColor = disabled ? colors.ink.soft : light ? colors.primary.dark : colors.card;
  return (
    <Tap
      onPress={onPress}
      disabled={disabled}
      haptics="medium"
      style={style}
      testID={testID}
      accessibilityLabel={price === undefined ? undefined : `${label}, ${formatNumber(price)} Wood`}
      className={`h-14 px-6 rounded-tile flex-row items-center justify-center ${bg}`}
    >
      {icon && <Feather name={icon} size={18} color={iconColor} style={{ marginRight: 8 }} />}
      <AppText weight="strong" tone={tone} className="text-base">
        {label}
      </AppText>
      {price !== undefined && (
        <>
          <AppText weight="strong" tone={tone} className="text-base mx-2">
            ·
          </AppText>
          <View className="w-6 h-6 rounded-full bg-accent-soft items-center justify-center mr-1.5">
            <WoodIcon size={20} />
          </View>
          <AppText weight="strong" tone={tone} className="text-base">
            {formatNumber(price)}
          </AppText>
        </>
      )}
    </Tap>
  );
}

/** A low-emphasis action under a screen's main button ("Skip for now"). Same height as PillButton. */
export function TextButton({ label, onPress, testID }: { label: string; onPress?: () => void; testID?: string }) {
  return (
    <Tap onPress={onPress} haptics="tick" testID={testID} className="h-14 items-center justify-center">
      <AppText weight="strong" tone="soft" className="text-base">
        {label}
      </AppText>
    </Tap>
  );
}

/** Square companion button next to a PillButton (the bookmark in the reference). */
export function SquareButton({
  icon,
  onPress,
  active,
  outline,
  accessibilityLabel,
  testID,
}: {
  icon: FeatherName;
  onPress?: () => void;
  active?: boolean;
  /** Next to a filled main button: keeps "one filled button per screen". */
  outline?: boolean;
  accessibilityLabel?: string;
  testID?: string;
}) {
  const bg = outline
    ? active
      ? 'bg-primary-soft border-2 border-primary'
      : 'bg-card border-2 border-primary'
    : active
      ? 'bg-primary-dark'
      : 'bg-primary';
  return (
    <Tap
      onPress={onPress}
      testID={testID}
      accessibilityLabel={accessibilityLabel ?? icon}
      className={`w-14 h-14 rounded-tile items-center justify-center ${bg}`}
    >
      <Feather name={icon} size={20} color={outline ? colors.primary.dark : colors.card} />
    </Tap>
  );
}

/** Small orange round arrow button. */
export function ArrowButton({
  onPress,
  icon = 'arrow-right',
  testID,
}: {
  onPress?: () => void;
  icon?: FeatherName;
  testID?: string;
}) {
  return (
    <Tap
      onPress={onPress}
      testID={testID}
      accessibilityLabel="Open"
      className="w-11 h-11 rounded-full bg-accent items-center justify-center"
      surfaceStyle={{ boxShadow: '0px 4px 10px rgba(255, 138, 60, 0.35)' }}
    >
      <Feather name={icon} size={20} color={colors.card} />
    </Tap>
  );
}

/** "Popular Now ····· View All" */
export function SectionHeader({
  title,
  action,
  onAction,
  right,
}: {
  title: string;
  action?: string;
  onAction?: () => void;
  /** Custom content in the action's place (e.g. a status chip). Wins over `action`. */
  right?: React.ReactNode;
}) {
  return (
    <View className="flex-row items-center justify-between mb-4">
      <AppText weight="heavy" className="text-xl">
        {title}
      </AppText>
      {right}
      {!right && action && onAction && (
        <Tap onPress={onAction} haptics="tick" hitSlop={10}>
          <AppText weight="semi" tone="soft" className="text-sm">
            {action}
          </AppText>
        </Tap>
      )}
      {/* Without a handler it's a label, not a control: no press feedback. */}
      {!right && action && !onAction && (
        <AppText weight="semi" tone="soft" className="text-sm">
          {action}
        </AppText>
      )}
    </View>
  );
}

/** The orange price badge that overlaps card corners. `wood` puts the Wood coin before the amount ("🪵 200"). */
export function PriceTag({ label, wood }: { label: string; wood?: boolean }) {
  return (
    <View
      className={`flex-row items-center bg-accent rounded-chip py-2 border-[3px] border-card ${wood ? 'pl-1.5 pr-3' : 'px-3'}`}
      style={{ boxShadow: '0px 4px 8px rgba(255, 138, 60, 0.3)' }}
    >
      {wood && (
        // White chip, like the balance pill's: keeps the brown log readable on orange.
        <View className="w-6 h-6 rounded-full bg-card items-center justify-center mr-1.5">
          <WoodIcon size={18} />
        </View>
      )}
      <AppText weight="heavy" tone="white" className="text-base">
        {label}
      </AppText>
    </View>
  );
}

/** Location-pin + rating style meta row ("📍 Greenland ☆ 4,8"). */
export function Meta({ icon, label, color, testID }: { icon: FeatherName; label: string; color?: string; testID?: string }) {
  return (
    <View className="flex-row items-center">
      <Feather name={icon} size={13} color={color ?? colors.accent.DEFAULT} />
      <AppText tone="soft" className="text-xs ml-1" testID={testID}>
        {label}
      </AppText>
    </View>
  );
}

/** Spendable Wood balance. Tappable when given `onPress`; `canBuy` adds a shopping-bag cue. */
export function WoodPill({
  balance,
  compact,
  canBuy,
  onPress,
  testID,
  accessibilityLabel,
}: {
  balance: number;
  compact?: boolean;
  canBuy?: boolean;
  onPress?: () => void;
  testID?: string;
  accessibilityLabel?: string;
}) {
  const className = `flex-row items-center bg-card rounded-full ${compact ? 'px-3 py-1.5' : 'px-4 py-2'}`;
  const content = (
    <>
      <View className="w-6 h-6 rounded-full bg-accent-soft items-center justify-center mr-1.5">
        <WoodIcon size={20} />
      </View>
      {/* Rolls on every change, so spending and earning Wood are felt, not just shown. */}
      <AnimatedCounter value={balance} size={compact ? 14 : 16} testID="wood-balance" />
      {canBuy && (
        <View className="ml-1.5">
          <Feather name="shopping-bag" size={13} color={colors.accent.DEFAULT} />
        </View>
      )}
    </>
  );
  if (!onPress) {
    return (
      <View className={className} style={cardShadow}>
        {content}
      </View>
    );
  }
  return (
    <Tap
      onPress={onPress}
      testID={testID}
      accessibilityLabel={accessibilityLabel}
      className={className}
      surfaceStyle={cardShadow}
    >
      {content}
    </Tap>
  );
}

const STAT_TINT = {
  primary: { bg: 'bg-primary-soft', icon: colors.primary.dark },
  accent: { bg: 'bg-accent-soft', icon: colors.accent.DEFAULT },
  sky: { bg: 'bg-sky-soft', icon: colors.sky.dark },
} as const;

export interface Stat {
  icon: FeatherName;
  value: string;
  unit: string;
  label: string;
  tint: keyof typeof STAT_TINT;
}

/** Number with its unit on the same baseline ("2.3 km"). */
function StatValue({ value, unit, className }: { value: string; unit: string; className: string }) {
  return (
    <AppText weight="heavy" className={className} numberOfLines={1}>
      {value}
      <AppText weight="semi" tone="soft" className="text-xs">
        {` ${unit}`}
      </AppText>
    </AppText>
  );
}

/** One stat on its own soft brand tint, centred. */
export function StatTile({ icon, value, unit, label, tint }: Stat) {
  const t = STAT_TINT[tint];
  // A plain View, not Card: Card sets bg-card, and two bg classes on one element have no reliable winner.
  return (
    <View className={`flex-1 rounded-tile items-center px-2 py-3 ${t.bg}`}>
      <View className="w-9 h-9 rounded-full items-center justify-center bg-card">
        <Feather name={icon} size={17} color={t.icon} />
      </View>
      <StatValue value={value} unit={unit} className="text-xl mt-2" />
      <AppText tone="soft" className="text-xs">
        {label}
      </AppText>
    </View>
  );
}

export const formatNumber = (n: number) => Math.round(n).toLocaleString('en-US');
