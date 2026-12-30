import { describe, it, expect, vi } from 'vitest';
import { render, screen, userEvent } from '../../test/utils';
import TodoQuickAdd from './TodoQuickAdd';

function setup() {
  const onSubmit = vi.fn().mockResolvedValue();
  const onCancel = vi.fn();
  render(<TodoQuickAdd onSubmit={onSubmit} onCancel={onCancel} />);
  return { onSubmit, onCancel, input: screen.getByRole('textbox', { name: 'New to-do' }) };
}

describe('TodoQuickAdd', () => {
  it('submits on Enter and clears for the next one', async () => {
    const { onSubmit, input } = setup();
    await userEvent.type(input, '  Buy milk {Enter}');
    expect(onSubmit).toHaveBeenCalledWith('Buy milk');
    expect(input).toHaveValue('');
    expect(input).toHaveFocus();
  });

  it('submits typed text when left, and only cancels when left empty', async () => {
    const { onSubmit, onCancel, input } = setup();
    await userEvent.click(input);
    await userEvent.tab();
    expect(onSubmit).not.toHaveBeenCalled();
    expect(onCancel).toHaveBeenCalledTimes(1);
    await userEvent.type(input, 'Call mum');
    await userEvent.tab();
    expect(onSubmit).toHaveBeenCalledWith('Call mum');
  });

  it('cancels on Escape without submitting', async () => {
    const { onSubmit, onCancel, input } = setup();
    await userEvent.type(input, 'Nope{Escape}');
    expect(onSubmit).not.toHaveBeenCalled();
    expect(onCancel).toHaveBeenCalled();
    expect(input).toHaveValue('');
  });
});
