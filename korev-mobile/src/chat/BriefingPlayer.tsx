import * as Speech from 'expo-speech';
import {
  AudioLines,
  Headphones,
  Pause,
  Play,
  SkipBack,
  SkipForward,
} from 'lucide-react-native';
import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import {
  createBriefingPlayer,
  minutesToListen,
  nextRate,
  type SpeechEngine,
} from '../../../korev-desktop/src/shared/briefingPlayer';
import {
  briefingTrack,
  type Briefing,
  type BriefingTrack,
} from '../../../korev-desktop/src/shared/explainer';
import { MONO_FONT, useTheme, type Theme } from '../theme';
import { CHROME_FONT_SCALE, IconButton, MIN_TOUCH_TARGET } from '../ui';

const ICON_SIZE = 18;
const CHAPTER_ICON_SIZE = 12;

const phoneSpeech: SpeechEngine = {
  speak(text, { rate, language }, onDone) {
    Speech.speak(text, { rate, language, onDone, onError: onDone });
  },
  stop() {
    void Speech.stop();
  },
};

function useBriefingPlayer(tracks: BriefingTrack[], language?: string) {
  const player = useMemo(
    () => createBriefingPlayer(tracks, phoneSpeech, language),
    [tracks, language],
  );
  const state = useSyncExternalStore(player.subscribe, player.state);
  useEffect(() => () => player.pause(), [player]);
  return { player, state };
}

export function BriefingPlayer({ briefing }: { briefing: Briefing }) {
  const theme = useTheme();
  const styles = makeStyles(theme);
  const tracks = useMemo(() => briefingTrack(briefing), [briefing]);
  const { player, state } = useBriefingPlayer(tracks, briefing.language);

  function listenFrom(track: number) {
    player.jump(track);
    player.play();
  }

  return (
    <View style={styles.card} accessibilityLabel="Audio briefing">
      <View style={styles.header}>
        <Headphones size={ICON_SIZE} color={theme.fg3} />
        <Text style={styles.title}>Listen</Text>
        <Text style={styles.meta}>
          About {minutesToListen(tracks, state.rate)} min
        </Text>
      </View>
      <View style={styles.controls}>
        <IconButton
          label="Previous chapter"
          icon={<SkipBack size={ICON_SIZE} color={theme.fg1} />}
          background={theme.bgActive}
          onPress={player.previous}
        />
        <IconButton
          label={state.playing ? 'Pause' : 'Play'}
          icon={
            state.playing ? (
              <Pause size={ICON_SIZE} color={theme.fgOnAccent} />
            ) : (
              <Play size={ICON_SIZE} color={theme.fgOnAccent} />
            )
          }
          background={theme.accent}
          onPress={state.playing ? player.pause : player.play}
        />
        <IconButton
          label="Next chapter"
          icon={<SkipForward size={ICON_SIZE} color={theme.fg1} />}
          background={theme.bgActive}
          onPress={player.next}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Speed"
          hitSlop={6}
          style={styles.speed}
          onPress={() => player.setRate(nextRate(state.rate))}
        >
          <Text maxFontSizeMultiplier={CHROME_FONT_SCALE} style={styles.meta}>
            {state.rate}×
          </Text>
        </Pressable>
      </View>
      {tracks.map((track, index) => {
        const current = index === state.track;
        return (
          <Pressable
            key={index}
            accessibilityRole="button"
            accessibilityState={{ selected: current }}
            style={[styles.chapter, current && styles.current]}
            onPress={() => listenFrom(index)}
          >
            <View style={styles.number}>
              {current && state.playing ? (
                <AudioLines size={CHAPTER_ICON_SIZE} color={theme.fg2} />
              ) : (
                <Text
                  maxFontSizeMultiplier={CHROME_FONT_SCALE}
                  style={styles.numberText}
                >
                  {index + 1}
                </Text>
              )}
            </View>
            <View style={styles.chapterText}>
              <Text style={styles.chapterTitle}>{track.title}</Text>
              {track.file ? (
                <Text style={styles.file} numberOfLines={1}>
                  {track.file}
                </Text>
              ) : null}
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    card: {
      gap: 8,
      padding: 14,
      borderRadius: 10,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: theme.border2,
      backgroundColor: theme.bgSurface,
    },
    header: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    title: { color: theme.fg1, fontSize: 17, fontWeight: '700' },
    meta: { color: theme.fg3, fontSize: 13 },
    controls: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      paddingVertical: 4,
    },
    speed: {
      minWidth: MIN_TOUCH_TARGET,
      minHeight: MIN_TOUCH_TARGET,
      alignItems: 'center',
      justifyContent: 'center',
    },
    chapter: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      minHeight: MIN_TOUCH_TARGET,
      paddingHorizontal: 8,
      borderRadius: 8,
    },
    current: { backgroundColor: theme.bgActive },
    number: {
      width: 22,
      height: 22,
      borderRadius: 11,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: theme.bgApp,
    },
    numberText: { color: theme.fg2, fontSize: 12, fontWeight: '700' },
    chapterText: { flex: 1, gap: 2 },
    chapterTitle: { color: theme.fg1, fontSize: 15 },
    file: { fontFamily: MONO_FONT, fontSize: 12, color: theme.fg3 },
  });
}
