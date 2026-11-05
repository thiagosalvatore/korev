import { router, Stack } from 'expo-router';
import { CalendarClock, Plus } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';
import { openNewAsk } from '../../../navigation';
import { HEADER_ICON_SIZE, HeaderButton, TabStack } from '../../../TabStack';
import { useTheme } from '../../../theme';

export default function AskStack() {
  const theme = useTheme();
  return (
    <TabStack>
      <Stack.Screen
        name="ask"
        options={{
          title: 'Ask',
          headerRight: () => (
            <View style={styles.buttons}>
              <HeaderButton
                label="Automations"
                onPress={() => router.push('/automations')}
              >
                <CalendarClock size={HEADER_ICON_SIZE} color={theme.fg1} />
              </HeaderButton>
              <HeaderButton label="Ask a question" onPress={openNewAsk}>
                <Plus size={HEADER_ICON_SIZE} color={theme.fg1} />
              </HeaderButton>
            </View>
          ),
        }}
      />
      <Stack.Screen
        name="automations"
        options={{ title: 'Automations', headerLargeTitleEnabled: false }}
      />
    </TabStack>
  );
}

const styles = StyleSheet.create({
  buttons: { flexDirection: 'row', gap: 12 },
});
