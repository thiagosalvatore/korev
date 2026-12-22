import { Stack } from 'expo-router';
import { TabStack } from '../../../TabStack';

export default function ScheduledStack() {
  return (
    <TabStack>
      <Stack.Screen name="scheduled" options={{ title: 'Scheduled' }} />
    </TabStack>
  );
}
