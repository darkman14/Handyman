import { StyleSheet, View } from 'react-native';
import { en } from '@/i18n/en';
import { Button, Card, Screen, Text, useTheme } from '@/ui';
import { useAuth } from './AuthProvider';

/** Full-screen, no navigation: shown by AuthGate over everything while the account is blocked. */
export function BlockedScreen() {
  const { signOut } = useAuth();
  const { colors } = useTheme();
  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.background }]}>
      <Screen>
        <Card>
          <Text variant="title" role="alert">{en.session.blocked}</Text>
          <Button title={en.home.signOut} onPress={() => void signOut()} />
        </Card>
      </Screen>
    </View>
  );
}
