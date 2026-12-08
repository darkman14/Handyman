import { render } from '@testing-library/react-native';
import RootLayout from '../../../app/_layout';

const mockStack = jest.fn((_props: unknown) => null);
jest.mock('expo-router', () => ({
  Stack: (props: unknown) => mockStack(props),
  useRouter: () => ({ replace: jest.fn() }),
  usePathname: () => '/',
  useGlobalSearchParams: () => ({}),
}));

// The layout owns its QueryClient; with the default 5 minute gc timers a finished test keeps the Jest worker alive (BUG-0041).
jest.mock('@tanstack/react-query', () => {
  const actual = jest.requireActual('@tanstack/react-query');
  return {
    ...actual,
    QueryClient: class extends actual.QueryClient {
      constructor(config?: object) {
        super({ ...config, defaultOptions: { queries: { gcTime: Infinity }, mutations: { gcTime: Infinity } } });
      }
    },
  };
});

it('BUG-0023 hides the raw route-name header (screens render their own titles)', async () => {
  await render(<RootLayout />);
  expect(mockStack).toHaveBeenCalledWith(expect.objectContaining({ screenOptions: { headerShown: false } }));
});
