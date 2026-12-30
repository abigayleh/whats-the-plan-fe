import { describe, it, expect, vi } from 'vitest';
import { render, screen, userEvent } from '../../test/utils';
import TaskTitleInput from './TaskTitleInput';

function setup() {
  const onRename = vi.fn();
  const onRowClick = vi.fn();
  render(
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions
    <div onClick={onRowClick}><TaskTitleInput title="Buy milk" onRename={onRename} /></div>,
  );
  return { onRename, onRowClick, input: screen.getByRole('textbox', { name: 'To-do name' }) };
}

describe('TaskTitleInput', () => {
  it('saves the new name on Enter without opening the row', async () => {
    const { onRename, onRowClick, input } = setup();
    await userEvent.click(input);
    await userEvent.clear(input);
    await userEvent.type(input, 'Buy oat milk{Enter}');
    expect(onRename).toHaveBeenCalledWith('Buy oat milk');
    expect(onRowClick).not.toHaveBeenCalled();
  });

  it('reverts on Escape without saving', async () => {
    const { onRename, input } = setup();
    await userEvent.type(input, ' now{Escape}');
    expect(onRename).not.toHaveBeenCalled();
    expect(input).toHaveValue('Buy milk');
  });

  it('reverts an emptied name', async () => {
    const { onRename, input } = setup();
    await userEvent.clear(input);
    await userEvent.tab();
    expect(onRename).not.toHaveBeenCalled();
    expect(input).toHaveValue('Buy milk');
  });
});
