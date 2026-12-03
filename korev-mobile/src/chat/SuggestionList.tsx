import { File, GitPullRequest, Slash, TextQuote } from 'lucide-react-native';
import type { ComponentType } from 'react';
import { Pressable, ScrollView, StyleSheet, Text } from 'react-native';
import type {
  SuggestionOption,
  Suggestions,
  SuggestionTrigger,
} from '../../../korev-desktop/src/shared/suggestions';
import { TYPE, useTheme, type Theme } from '../theme';
import { CHROME_FONT_SCALE, MIN_TOUCH_TARGET } from '../ui';

const ICON_SIZE = 16;
const MAX_HEIGHT = 200;
const ICONS: Record<
  SuggestionTrigger,
  ComponentType<{ size: number; color: string }>
> = {
  '@': File,
  '/': Slash,
  '#': GitPullRequest,
  snippet: TextQuote,
};

export function SuggestionList({
  suggestions,
  onPick,
}: {
  suggestions: Suggestions;
  onPick(option: SuggestionOption): void;
}) {
  const theme = useTheme();
  const styles = makeStyles(theme);
  const Icon = ICONS[suggestions.trigger];
  return (
    <ScrollView
      accessibilityLabel="Suggestions"
      style={styles.list}
      keyboardShouldPersistTaps="always"
    >
      {suggestions.options.map((option, index) => (
        <Pressable
          key={`${option.label}-${index}`}
          accessibilityRole="button"
          accessibilityLabel={`Insert ${option.insert}`}
          style={({ pressed }) => [styles.row, pressed && styles.pressed]}
          onPress={() => onPick(option)}
        >
          <Icon size={ICON_SIZE} color={theme.fg3} />
          <Text
            maxFontSizeMultiplier={CHROME_FONT_SCALE}
            style={styles.label}
            numberOfLines={1}
          >
            {option.label}
          </Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    list: {
      maxHeight: MAX_HEIGHT,
      borderRadius: 12,
      backgroundColor: theme.bgRaised,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      minHeight: MIN_TOUCH_TARGET,
      paddingHorizontal: 14,
    },
    pressed: { backgroundColor: theme.bgActive },
    label: { flex: 1, ...TYPE.subhead, color: theme.fg1 },
  });
}
