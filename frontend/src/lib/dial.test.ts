import { Linking } from 'react-native';
import { dial } from './dial.native';
import { dial as dialWeb } from './dial.web';

describe('dial', () => {
  afterEach(() => jest.restoreAllMocks());

  it('opens a tel: URL on native', async () => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(true as never);
    expect(await dial('+381600000201')).toBe(true);
    expect(open).toHaveBeenCalledWith('tel:+381600000201');
  });

  it('resolves false when the device cannot place calls', async () => {
    jest.spyOn(Linking, 'openURL').mockRejectedValue(new Error('no'));
    expect(await dial('+381600000201')).toBe(false);
  });

  it('web version is exported', () => {
    expect(typeof dialWeb).toBe('function');
  });
});
