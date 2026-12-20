import { manipulateAsync } from 'expo-image-manipulator';
import { shrinkPhoto } from './shrinkPhoto';

jest.mock('expo-image-manipulator', () => ({
  SaveFormat: { JPEG: 'jpeg' },
  manipulateAsync: jest.fn(),
}));

const manipulate = manipulateAsync as jest.Mock;

beforeEach(() => {
  manipulate.mockReset();
  manipulate.mockResolvedValue({ uri: 'blob:out' });
  global.fetch = jest.fn(async () => ({ blob: async () => ({ size: 1234 }) })) as unknown as typeof fetch;
});

describe('shrinkPhoto', () => {
  it('re-encodes an allowed image as JPEG', async () => {
    const out = await shrinkPhoto({ uri: 'blob:in', width: 100, height: 50, mimeType: 'image/png' });
    expect(out).toEqual({ uri: 'blob:out', contentType: 'image/jpeg', sizeBytes: 1234 });
  });

  it('shrinks a large image to 2000 px on the long side', async () => {
    await shrinkPhoto({ uri: 'blob:in', width: 4000, height: 3000, mimeType: 'image/jpeg' });
    expect(manipulate.mock.calls[0][1]).toEqual([{ resize: { width: 2000 } }]);
  });

  it.each(['image/svg+xml', 'text/plain', 'application/pdf'])('leaves %s untouched so the API refuses it', async (mimeType) => {
    const out = await shrinkPhoto({ uri: 'blob:in', mimeType, fileSize: 40 });
    expect(manipulate).not.toHaveBeenCalled();
    expect(out).toEqual({ uri: 'blob:in', contentType: mimeType, sizeBytes: 40 });
  });

  it('keeps the original when the image cannot be decoded', async () => {
    manipulate.mockRejectedValue(new Error('cannot decode'));
    const out = await shrinkPhoto({ uri: 'blob:in', mimeType: 'image/heic', fileSize: 77 });
    expect(out).toEqual({ uri: 'blob:in', contentType: 'image/heic', sizeBytes: 77 });
  });
});
