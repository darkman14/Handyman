import { render } from '@testing-library/react-native';
import RootLayout from '../../../app/_layout';

const mockStack = jest.fn((_props: unknown) => null);
jest.mock('expo-router', () => ({
  Stack: (props: unknown) => mockStack(props),
  useRouter: () => ({ replace: jest.fn() }),
  usePathname: () => '/',
  useGlobalSearchParams: () => ({}),
}));

it('BUG-0023 hides the raw route-name header (screens render their own titles)', async () => {
  await render(<RootLayout />);
  expect(mockStack).toHaveBeenCalledWith(expect.objectContaining({ screenOptions: { headerShown: false } }));
});
