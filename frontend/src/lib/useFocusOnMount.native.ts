import { useEffect, type RefObject } from 'react';
import { AccessibilityInfo, findNodeHandle } from 'react-native';

/** Moves screen reader focus to the referenced element once, on mount. */
export function useFocusOnMount(ref: RefObject<unknown>) {
  useEffect(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const node = findNodeHandle(ref.current as any);
    if (node) AccessibilityInfo.setAccessibilityFocus(node);
  }, [ref]);
}
