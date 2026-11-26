import { render, renderHook, screen } from '@testing-library/react-native';
import { en } from '@/i18n/en';
import { useFocusOnMount as useWebFocusOnMount } from '@/lib/useFocusOnMount.web';
import { BlockedScreen } from './BlockedScreen';

jest.mock('./AuthProvider', () => ({ useAuth: () => ({ signOut: jest.fn() }) }));
// Behave like react-native-web: findNodeHandle is not supported and throws.
jest.mock('@/lib/useFocusOnMount', () => jest.requireActual('@/lib/useFocusOnMount.web'));
jest.mock('react-native/Libraries/ReactNative/RendererProxy', () => ({
  ...jest.requireActual('react-native/Libraries/ReactNative/RendererProxy'),
  findNodeHandle: () => { throw new Error('findNodeHandle is not supported on web'); },
}));

describe('BlockedScreen on web', () => {
  it('renders the message and sign out without touching findNodeHandle', async () => {
    await render(<BlockedScreen />);
    expect(screen.getByText(en.session.blocked)).toBeTruthy();
    expect(screen.getByText(en.home.signOut)).toBeTruthy();
  });

  it('moves keyboard focus to the message element', async () => {
    const focus = jest.fn();
    await renderHook(() => useWebFocusOnMount({ current: { focus } }));
    expect(focus).toHaveBeenCalledTimes(1);
  });
});
