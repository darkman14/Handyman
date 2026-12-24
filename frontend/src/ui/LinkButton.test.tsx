import { fireEvent, render, screen } from '@testing-library/react-native';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { renderToStaticMarkup } = require('react-dom/server') as { renderToStaticMarkup: (el: unknown) => string };
import { LinkButton as WebLinkButton } from './LinkButton.web';
import { LinkButton } from '.';

describe('LinkButton (native)', () => {
  it('is a button that runs onPress', async () => {
    const onPress = jest.fn();
    await render(<LinkButton title="Call Ana" href="tel:+381600000201" onPress={onPress} accessibilityLabel="Call Ana, +381 60 000 0201" />);
    await fireEvent.press(screen.getByRole('button', { name: 'Call Ana, +381 60 000 0201' }));
    expect(onPress).toHaveBeenCalledTimes(1);
  });
});

describe('LinkButton (web)', () => {
  it('renders a real tel: anchor with label, visible text and a 44 px target', () => {
    const html = renderToStaticMarkup(
      <WebLinkButton title="Call Ana" href="tel:+381600000201" onPress={jest.fn()} accessibilityLabel="Call Ana, +381 60 000 0201" variant="secondary" />,
    );
    expect(html).toContain('<a ');
    expect(html).toContain('href="tel:+381600000201"');
    expect(html).toContain('aria-label="Call Ana, +381 60 000 0201"');
    expect(html).toContain('>Call Ana</a>');
    expect(html).toContain('min-height:44px');
  });
});
