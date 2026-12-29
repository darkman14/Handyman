import { fireEvent, render, screen } from '@testing-library/react-native';
import { Badge, Banner, Button, Card, Checkbox, ChoiceCard, ConfirmDialog, LoadingScreen, Photo, PhotoViewer, Radio, Screen, Stars, Text, TextField } from '.';

describe('ChoiceCard', () => {
  it('is a labelled button showing its sub-text and handles press', async () => {
    const onPress = jest.fn();
    await render(<ChoiceCard title="I fix things" description="Get jobs" onPress={onPress} />);
    expect(screen.getByText('Get jobs')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'I fix things' }));
    expect(onPress).toHaveBeenCalledTimes(1);
  });
});

describe('Button', () => {
  it('renders, handles press and has an accessibility label', async () => {
    const onPress = jest.fn();
    await render(<Button title="Save" onPress={onPress} />);
    await fireEvent.press(screen.getByLabelText('Save'));
    expect(onPress).toHaveBeenCalledTimes(1);
  });
  it('does not fire when disabled', async () => {
    const onPress = jest.fn();
    await render(<Button title="Save" onPress={onPress} disabled />);
    await fireEvent.press(screen.getByLabelText('Save'));
    expect(onPress).not.toHaveBeenCalled();
  });
});

describe('Button loading', () => {
  it('is busy and does not fire while loading', async () => {
    const onPress = jest.fn();
    await render(<Button title="Send code" onPress={onPress} loading />);
    await fireEvent.press(screen.getByLabelText('Send code'));
    expect(onPress).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Send code' })).toBeBusy();
  });

  it('BUG-0021 exposes the busy state while loading and not when idle', async () => {
    await render(<Button title="Send code" onPress={() => {}} loading />);
    expect(screen.getByRole('button', { name: 'Send code' })).toBeBusy();
    await render(<Button title="Save" onPress={() => {}} />);
    expect(screen.getByRole('button', { name: 'Save' })).not.toBeBusy();
  });
});

describe('Text tone', () => {
  it('renders danger text as an alert', async () => {
    await render(<Text tone="danger" role="alert">Oops</Text>);
    expect(screen.getByRole('alert')).toBeTruthy();
  });
});

describe('Screen', () => {
  it('renders its children', async () => {
    await render(<Screen><Text>inside</Text></Screen>);
    expect(screen.getByText('inside')).toBeTruthy();
  });
});

describe('Card', () => {
  it('renders children and exposes an accessibility label', async () => {
    await render(<Card accessibilityLabel="Job card"><Text>x</Text></Card>);
    expect(screen.getByLabelText('Job card')).toBeTruthy();
  });
});

describe('TextField', () => {
  it('renders, handles input and has an accessibility label', async () => {
    const onChangeText = jest.fn();
    await render(<TextField label="Phone" onChangeText={onChangeText} error="Required" />);
    await fireEvent.changeText(screen.getByLabelText('Phone'), '123');
    expect(onChangeText).toHaveBeenCalledWith('123');
    expect(screen.getByText('Required')).toBeTruthy();
  });
  it('announces the error as an alert and marks the field invalid', async () => {
    await render(<TextField label="Phone" error="Required" />);
    expect(screen.getByRole('alert')).toHaveTextContent('Required');
    expect(screen.getByLabelText('Phone').props['aria-invalid']).toBe(true);
    expect(screen.getByLabelText('Phone').props['aria-describedby']).toBe(
      screen.getByRole('alert').props.nativeID,
    );
  });
  it('has no alert or invalid flag without an error', async () => {
    await render(<TextField label="Phone" />);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByLabelText('Phone').props['aria-invalid']).toBeUndefined();
  });
});

describe('Badge', () => {
  it('renders with an accessibility label', async () => {
    await render(<Badge label="Open" tone="success" />);
    expect(screen.getByLabelText('Open')).toBeTruthy();
  });
});

describe('Stars', () => {
  it('renders the value as an accessibility label', async () => {
    await render(<Stars value={3} />);
    expect(screen.getByLabelText('Rating 3 of 5')).toBeTruthy();
  });
  it('handles press', async () => {
    const onChange = jest.fn();
    await render(<Stars value={1} onChange={onChange} />);
    await fireEvent.press(screen.getByLabelText('4 stars'));
    expect(onChange).toHaveBeenCalledWith(4);
  });
  it('exposes the picked value as a radio group with checked radios', async () => {
    await render(<Stars value={4} onChange={jest.fn()} />);
    expect(screen.getByLabelText('Rating 4 of 5')).toBeTruthy();
    expect(screen.getByRole('radio', { name: '4 stars', checked: true })).toBeTruthy();
    expect(screen.getByRole('radio', { name: '5 stars', checked: false })).toBeTruthy();
  });
  it('moves the pick with the arrow keys on web', async () => {
    const onChange = jest.fn();
    await render(<Stars value={3} onChange={onChange} />);
    const group = screen.getByLabelText('Rating 3 of 5');
    await fireEvent(group, 'keyDown', { key: 'ArrowRight' });
    await fireEvent(group, 'keyDown', { key: 'ArrowLeft' });
    await fireEvent(group, 'keyDown', { key: 'Enter' });
    expect(onChange).toHaveBeenNthCalledWith(1, 4);
    expect(onChange).toHaveBeenNthCalledWith(2, 2);
    expect(onChange).toHaveBeenCalledTimes(2);
  });
  it('picks the focused star with Space (and Spacebar) and prevents page scroll', async () => {
    const onChange = jest.fn();
    const preventDefault = jest.fn();
    await render(<Stars value={1} onChange={onChange} />);
    await fireEvent(screen.getByRole('radio', { name: '4 stars' }), 'keyDown', { key: ' ', preventDefault });
    await fireEvent(screen.getByRole('radio', { name: '2 stars' }), 'keyDown', { key: 'Spacebar', preventDefault });
    expect(onChange).toHaveBeenNthCalledWith(1, 4);
    expect(onChange).toHaveBeenNthCalledWith(2, 2);
    expect(preventDefault).toHaveBeenCalledTimes(2);
  });
  it('does not go past 1 or 5 and ignores keys when disabled', async () => {
    const onChange = jest.fn();
    await render(<Stars value={5} onChange={onChange} disabled />);
    await fireEvent(screen.getByLabelText('Rating 5 of 5'), 'keyDown', { key: 'ArrowLeft' });
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe('ConfirmDialog', () => {
  it('shows the title and fires confirm and cancel', async () => {
    const onConfirm = jest.fn();
    const onCancel = jest.fn();
    await render(
      <ConfirmDialog visible title="Sign out?" confirmLabel="Sign out" cancelLabel="Cancel" onConfirm={onConfirm} onCancel={onCancel} />,
    );
    expect(screen.getByText('Sign out?')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    await fireEvent.press(screen.getByRole('button', { name: 'Sign out' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });
  it('shows an optional message under the title', async () => {
    await render(
      <ConfirmDialog visible title="Send again?" message="An admin must approve." confirmLabel="Send" cancelLabel="Cancel" onConfirm={jest.fn()} onCancel={jest.fn()} />,
    );
    expect(screen.getByText('An admin must approve.')).toBeTruthy();
  });
  it('renders nothing when not visible', async () => {
    await render(
      <ConfirmDialog visible={false} title="Sign out?" confirmLabel="Sign out" cancelLabel="Cancel" onConfirm={jest.fn()} onCancel={jest.fn()} />,
    );
    expect(screen.queryByText('Sign out?')).toBeNull();
  });
});

describe('LoadingScreen', () => {
  it('shows its label', async () => {
    await render(<LoadingScreen label="Loading" />);
    expect(screen.getByText('Loading')).toBeTruthy();
  });
});

describe('Banner', () => {
  it('shows its message as an alert', async () => {
    await render(<Banner message="Heads up" />);
    expect(screen.getByRole('alert')).toBeTruthy();
    expect(screen.getByText('Heads up')).toBeTruthy();
  });
});

describe('Checkbox', () => {
  it.each([[true], [false], ['mixed' as const]])('exposes checked=%s to assistive tech and handles press', async (checked) => {
    const onPress = jest.fn();
    await render(<Checkbox label="Vračar" accessibilityLabel="All of Vračar" checked={checked} onPress={onPress} />);
    const box = screen.getByRole('checkbox', { name: 'All of Vračar' });
    expect(box.props.accessibilityState.checked).toBe(checked);
    await fireEvent.press(box);
    expect(onPress).toHaveBeenCalledTimes(1);
  });
});

describe('Radio', () => {
  it('is a radio with its state, labelled, and handles press', async () => {
    const onPress = jest.fn();
    await render(<Radio label="Plumbing" selected onPress={onPress} />);
    const radio = screen.getByRole('radio', { name: 'Plumbing' });
    expect(radio).toBeSelected();
    await fireEvent.press(radio);
    expect(onPress).toHaveBeenCalledTimes(1);
  });
});

describe('Card with onPress', () => {
  it('is one labelled button', async () => {
    const onPress = jest.fn();
    await render(<Card accessibilityLabel="Open it" onPress={onPress}><Text>Inside</Text></Card>);
    await fireEvent.press(screen.getByRole('button', { name: 'Open it' }));
    expect(onPress).toHaveBeenCalledTimes(1);
  });
});

describe('Photo and PhotoViewer', () => {
  it('a thumbnail with onPress is a labelled button', async () => {
    const onPress = jest.fn();
    await render(<Photo uri="https://x/p.jpg" accessibilityLabel="Photo 1 of 2" onPress={onPress} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Photo 1 of 2' }));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('the viewer shows the photo with a Close button, and is gone when there is no photo', async () => {
    const onClose = jest.fn();
    const { rerender } = await render(<PhotoViewer uri="https://x/p.jpg" accessibilityLabel="Photo 1 of 1" closeLabel="Close" onClose={onClose} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    await rerender(<PhotoViewer uri={null} accessibilityLabel="Photo" closeLabel="Close" onClose={onClose} />);
    expect(screen.queryByRole('button', { name: 'Close' })).toBeNull();
  });
});

describe('TextField inputRef', () => {
  it('hands the input to the ref so a form can focus it', async () => {
    const ref = { current: null as unknown };
    await render(<TextField label="Street" value="" onChangeText={() => {}} inputRef={(r) => { ref.current = r; }} />);
    expect(ref.current).toBeTruthy();
  });
});
