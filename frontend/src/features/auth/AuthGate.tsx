import { useGlobalSearchParams, usePathname, useRouter } from 'expo-router';
import { useEffect, useRef, type ComponentRef, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { en } from '@/i18n/en';
import { LoadingScreen } from '@/ui';
import { useAuth } from './AuthProvider';
import { BlockedScreen } from './BlockedScreen';
import { DEFAULT_HOME, isPublicPath, safeRedirect } from './redirect';

/**
 * Keeps children (the navigator) mounted and covers them with a loading screen while the
 * session is restored or a redirect is pending, so no protected or sign-in screen flashes.
 */
export function AuthGate({ children }: { children: ReactNode }) {
  const { status, blocked } = useAuth();
  const pathname = usePathname();
  const params = useGlobalSearchParams<{ redirect?: string }>();
  const router = useRouter();

  const isPublic = isPublicPath(pathname);
  const redirectParam = typeof params.redirect === 'string' ? params.redirect : undefined;
  const target = blocked ? null : status === 'signedOut' && !isPublic
    ? { pathname: '/' as const, params: pathname === DEFAULT_HOME ? {} : { redirect: pathname } }
    : status === 'signedIn' && isPublic
      ? safeRedirect(redirectParam) ?? DEFAULT_HOME
      : null;
  const key = target ? JSON.stringify(target) : null;

  useEffect(() => {
    if (target) router.replace(target as never);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const covered = status === 'restoring' || target !== null;
  // Blocked: nothing else is rendered, so nothing is reachable by Tab or a screen reader.
  if (blocked) return <BlockedScreen />;
  return (
    <>
      <CoveredTree hidden={covered}>{children}</CoveredTree>
      {covered ? <LoadingScreen overlay label={en.session.restoring} /> : null}
    </>
  );
}

/** Keeps the navigator mounted (router.replace needs it) but unreachable while it is covered. */
function CoveredTree({ hidden, children }: { hidden: boolean; children: ReactNode }) {
  const ref = useRef<ComponentRef<typeof View>>(null);
  useEffect(() => {
    // `inert` only exists on web DOM nodes; on native the ref has no setAttribute.
    const node = ref.current as unknown as { setAttribute?: (n: string, v: string) => void; removeAttribute?: (n: string) => void } | null;
    if (hidden) node?.setAttribute?.('inert', '');
    else node?.removeAttribute?.('inert');
  }, [hidden]);
  return (
    <View
      ref={ref}
      style={styles.fill}
      aria-hidden={hidden || undefined}
      accessibilityElementsHidden={hidden}
      importantForAccessibility={hidden ? 'no-hide-descendants' : 'auto'}
    >
      {children}
    </View>
  );
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
