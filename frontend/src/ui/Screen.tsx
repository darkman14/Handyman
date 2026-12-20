import type { ReactNode } from 'react';
import { RefreshControl, ScrollView, View } from 'react-native';
import { useTheme } from './useTheme';

/** `onRefresh` adds pull-to-refresh on native (a no-op on web, where screens offer a Refresh button). */
export function Screen({ children, onRefresh, refreshing = false }: { children: ReactNode; onRefresh?: () => void; refreshing?: boolean }) {
  const { colors, spacing, layout } = useTheme();
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.background }}
      refreshControl={onRefresh ? <RefreshControl refreshing={refreshing} onRefresh={onRefresh} /> : undefined}
      contentContainerStyle={{ alignItems: 'center', padding: spacing.lg }}
    >
      <View style={{ width: '100%', maxWidth: layout.maxContentWidth, gap: spacing.lg }}>{children}</View>
    </ScrollView>
  );
}
