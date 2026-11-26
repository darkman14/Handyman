import { useRef, type ComponentRef } from 'react';
import { StyleSheet, View } from 'react-native';
import { useFocusOnMount } from '@/lib/useFocusOnMount';
import { en } from '@/i18n/en';
import { Button, Card, Screen, Text, useTheme } from '@/ui';
import { useAuth } from './AuthProvider';

/** Full-screen, no navigation: shown by AuthGate over everything while the account is blocked. */
export function BlockedScreen() {
  const { signOut } = useAuth();
  const { colors } = useTheme();
  const messageRef = useRef<ComponentRef<typeof View>>(null);
  useFocusOnMount(messageRef);
  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.background }]}>
      <Screen>
        <Card>
          <View ref={messageRef} tabIndex={-1} accessible>
            <Text variant="title" role="alert">{en.session.blocked}</Text>
          </View>
          <Button title={en.home.signOut} onPress={() => void signOut()} />
        </Card>
      </Screen>
    </View>
  );
}
