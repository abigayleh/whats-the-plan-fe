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
  return { onRename, onRowClick };
}

// The title is plain text until clicked; clicking turns it into a focused field.
async function openField() {
  await userEvent.click(screen.getByText('Buy milk'));
  return screen.getByRole('textbox', { name: 'To-do name' });
}

describe('TaskTitleInput', () => {
  it('saves the new name on Enter without opening the row', async () => {
    const { onRename, onRowClick } = setup();
    const input = await openField();
    await userEvent.clear(input);
    await userEvent.type(input, 'Buy oat milk{Enter}');
    expect(onRename).toHaveBeenCalledWith('Buy oat milk');
    expect(onRowClick).not.toHaveBeenCalled();
  });

  it('reverts on Escape without saving', async () => {
    const { onRename } = setup();
    await userEvent.type(await openField(), ' now{Escape}');
    expect(onRename).not.toHaveBeenCalled();
    expect(screen.getByText('Buy milk')).toBeInTheDocument();
  });

  it('reverts an emptied name', async () => {
    const { onRename } = setup();
    await userEvent.clear(await openField());
    await userEvent.tab();
    expect(onRename).not.toHaveBeenCalled();
    expect(screen.getByText('Buy milk')).toBeInTheDocument();
  });
});
