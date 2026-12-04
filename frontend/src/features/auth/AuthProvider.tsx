import type { Session } from '@supabase/supabase-js';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { subscribeApiEvents } from '@/api/client';
import { supabase } from '@/lib/supabase';

export type AuthStatus = 'restoring' | 'signedIn' | 'signedOut';
type AuthValue = {
  status: AuthStatus;
  session: Session | null;
  signOut: () => Promise<void>;
  /** True after the API rejected the session for good; shown on the sign-in screen until the next sign-in. */
  sessionEnded: boolean;
  /** True when the API said the account is blocked; the gate then shows only the blocked screen. */
  blocked: boolean;
};

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<{ status: AuthStatus; session: Session | null }>({
    status: 'restoring',
    session: null,
  });
  const [sessionEnded, setSessionEnded] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const endedRef = useRef(false);

  useEffect(
    () =>
      subscribeApiEvents({
        onBlocked: () => setBlocked(true),
        // Several calls can fail together: end the session only once.
        onSessionEnded: () => {
          if (endedRef.current) return;
          endedRef.current = true;
          setSessionEnded(true);
          setState({ status: 'signedOut', session: null });
          Promise.resolve(supabase.auth.signOut({ scope: 'local' })).catch(() => {});
        },
      }),
    [],
  );

  useEffect(() => {
    let active = true;
    const apply = (session: Session | null) => {
      if (!active) return;
      if (session) {
        endedRef.current = false;
        setSessionEnded(false);
      } else {
        setBlocked(false);
      }
      setState({ status: session ? 'signedIn' : 'signedOut', session });
    };

    // Restores the stored session; a failed refresh (revoked, expired) ends as signed out.
    supabase.auth
      .getSession()
      .then(({ data, error }) => apply(error ? null : data.session))
      .catch(() => apply(null));

    // Also fires when another tab signs in or out, or when a refresh fails later.
    const { data } = supabase.auth.onAuthStateChange((_event, session) => apply(session));
    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, []);

  const signOut = useCallback(async () => {
    try {
      // Local scope: only this device. Supabase clears stored session even if the call fails.
      await supabase.auth.signOut({ scope: 'local' });
    } catch {
      // Fall through: the device must end up signed out either way.
    }
    setBlocked(false);
    setState({ status: 'signedOut', session: null });
  }, []);

  const value = useMemo(
    () => ({ ...state, signOut, sessionEnded, blocked }),
    [state, signOut, sessionEnded, blocked],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
