import { Pressable, StyleSheet, Text, View } from 'react-native';
import { TYPE, useTheme, type Theme } from './theme';
import { CHROME_FONT_SCALE, touchSlop } from './ui';

const SEGMENT_HEIGHT = 34;

export function Segments<Id extends string>({
  options,
  selected,
  onSelect,
}: {
  options: { id: Id; label: string }[];
  selected: Id;
  onSelect: (id: Id) => void;
}) {
  const styles = makeStyles(useTheme());
  return (
    <View accessibilityRole="tablist" style={styles.track}>
      {options.map(({ id, label }) => {
        const isSelected = id === selected;
        return (
          <Pressable
            key={id}
            accessibilityRole="tab"
            accessibilityState={{ selected: isSelected }}
            hitSlop={{
              top: touchSlop(SEGMENT_HEIGHT),
              bottom: touchSlop(SEGMENT_HEIGHT),
            }}
            style={[styles.segment, isSelected && styles.segmentSelected]}
            onPress={() => onSelect(id)}
          >
            <Text
              maxFontSizeMultiplier={CHROME_FONT_SCALE}
              style={[styles.label, isSelected && styles.labelSelected]}
            >
              {label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    track: {
      flexDirection: 'row',
      padding: 2,
      borderRadius: SEGMENT_HEIGHT / 2 + 2,
      backgroundColor: theme.bgActive,
    },
    segment: {
      flex: 1,
      height: SEGMENT_HEIGHT,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: SEGMENT_HEIGHT / 2,
    },
    segmentSelected: { backgroundColor: theme.bgSurface },
    label: { ...TYPE.subhead, fontWeight: '500', color: theme.fg2 },
    labelSelected: { fontWeight: '600', color: theme.fg1 },
  });
}
