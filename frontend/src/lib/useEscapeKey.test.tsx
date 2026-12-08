import { render, renderHook, screen } from '@testing-library/react-native';
import { ConfirmDialog } from '@/ui';
import { useEscapeKey } from './useEscapeKey.web';

// Jest runs the native project; the web implementation is exercised against a stand-in document.
jest.mock('@/lib/useEscapeKey', () => jest.requireActual('./useEscapeKey.web'));

const original = Object.getOwnPropertyDescriptor(globalThis, 'document');
let doc: EventTarget;
const press = (key: string) => doc.dispatchEvent(Object.assign(new Event('keydown'), { key }));

beforeEach(() => {
  doc = new EventTarget();
  Object.defineProperty(globalThis, 'document', { value: doc, configurable: true });
});
afterEach(() => {
  if (original) Object.defineProperty(globalThis, 'document', original);
  else delete (globalThis as { document?: unknown }).document;
});

describe('useEscapeKey (web)', () => {
  it('calls the handler on Escape only while active', async () => {
    const onEscape = jest.fn();
    const { rerender, unmount } = await renderHook(({ active }: { active: boolean }) => useEscapeKey(active, onEscape), { initialProps: { active: false } });
    press('Escape');
    expect(onEscape).not.toHaveBeenCalled();
    await rerender({ active: true });
    press('Enter');
    expect(onEscape).not.toHaveBeenCalled();
    press('Escape');
    expect(onEscape).toHaveBeenCalledTimes(1);
    await unmount();
    press('Escape');
    expect(onEscape).toHaveBeenCalledTimes(1);
  });
});

describe('BUG-0055 ConfirmDialog on web', () => {
  const dialog = (visible: boolean, onCancel: () => void) => (
    <ConfirmDialog visible={visible} title="Sign out?" confirmLabel="Sign out" cancelLabel="Cancel" onConfirm={jest.fn()} onCancel={onCancel} />
  );

  it('closes like Cancel when Escape is pressed', async () => {
    const onCancel = jest.fn();
    await render(dialog(true, onCancel));
    press('Escape');
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('ignores Escape while hidden', async () => {
    const onCancel = jest.fn();
    await render(dialog(false, onCancel));
    press('Escape');
    expect(onCancel).not.toHaveBeenCalled();
    expect(screen.queryByText('Sign out?')).toBeNull();
  });
});
