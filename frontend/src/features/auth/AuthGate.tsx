import { useGlobalSearchParams, usePathname, useRouter } from 'expo-router';
import { useEffect, useRef, type ComponentRef, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { en } from '@/i18n/en';
import { LoadingScreen } from '@/ui';
import { useAuth } from './AuthProvider';
import { BlockedScreen } from './BlockedScreen';
import { isProfileMissing, useMe } from '@/features/me/useMe';
import { DEFAULT_HOME, ONBOARDING, isPublicPath, safeRedirect } from './redirect';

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
  // Public screens (sign-in, code) never need the profile; asking there only adds a second call.
  const me = useMe({ enabled: !isPublic });
  const redirectParam = typeof params.redirect === 'string' ? params.redirect : undefined;
  const signedIn = status === 'signedIn';
  // On a protected screen, wait for GET /me so neither the screen nor onboarding flashes by mistake.
  const checkingProfile = signedIn && !isPublic && me.isPending;
  const noProfile = signedIn && isProfileMissing(me.error);
  const onOnboarding = pathname === ONBOARDING;
  const target = blocked ? null : status === 'signedOut' && !isPublic
    ? { pathname: '/' as const, params: pathname === DEFAULT_HOME ? {} : { redirect: pathname } }
    : signedIn && isPublic
      ? safeRedirect(redirectParam) ?? DEFAULT_HOME
      : noProfile && !isPublic && !onOnboarding
        ? ONBOARDING
        : signedIn && !noProfile && !checkingProfile && onOnboarding
          ? DEFAULT_HOME
          : null;
  const key = target ? JSON.stringify(target) : null;

  useEffect(() => {
    if (target) router.replace(target as never);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const covered = status === 'restoring' || target !== null || checkingProfile;
  // Blocked: nothing else is rendered, so nothing is reachable by Tab or a screen reader.
  if (blocked) return <BlockedScreen />;
  return (
    <>
      <CoveredTree hidden={covered}>{children}</CoveredTree>
      {covered ? <LoadingScreen overlay label={status === 'restoring' ? en.session.restoring : en.home.loading} /> : null}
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
