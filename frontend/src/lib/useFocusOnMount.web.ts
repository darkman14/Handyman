import { useEffect, type RefObject } from 'react';

/** Moves keyboard focus to the referenced element once, on mount. */
export function useFocusOnMount(ref: RefObject<unknown>) {
  useEffect(() => {
    (ref.current as { focus?: () => void } | null)?.focus?.();
  }, [ref]);
}
