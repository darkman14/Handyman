import { render } from '@testing-library/react-native';
import NotFound from '../../../app/+not-found';

const mockRedirect = jest.fn((_props: unknown) => null);
jest.mock('expo-router', () => ({ Redirect: (props: unknown) => mockRedirect(props) }));

it('BUG-0044 an unknown URL redirects to /home so the auth gate routes by session and profile', async () => {
  await render(<NotFound />);
  expect(mockRedirect).toHaveBeenCalledWith({ href: '/home' });
});

it('BUG-0044 the Expo /_sitemap page is switched off in the app config (production export)', () => {
  const { expo } = require('../../../app.json') as { expo: { plugins: unknown[] } };
  expect(expo.plugins).toContainEqual(['expo-router', { sitemap: false }]);
});
