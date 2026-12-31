import {
  describe, it, expect, vi, beforeEach,
} from 'vitest';
import { useState } from 'react';
import {
  render, screen, fireEvent, waitFor, userEvent,
} from '../../test/utils';
import WeekTodosView from './WeekTodosView';
import { formatDayShort, formatTime } from '../../utils/date';
import useAppData from '../../hooks/useAppData';

vi.mock('../../hooks/useAppData', () => ({ default: vi.fn() }));

beforeEach(() => {
  useAppData.mockReturnValue({ updateTask: vi.fn(), deleteTask: vi.fn() });
});

const focusDate = new Date(2026, 6, 15);
const noop = () => {};

function renderView(props) {
  return render(
    <WeekTodosView
      focusDate={focusDate}
      weekCount={1}
      tasks={[]}
      unscheduledTasks={[]}
      lists={[]}
      onToggle={noop}
      onOpen={noop}
      onOpenUnscheduled={noop}
      onLoadMore={noop}
      onRename={noop}
      onArrange={vi.fn().mockResolvedValue()}
      {...props}
    />,
  );
}

describe('WeekTodosView', () => {
  it('lists a dated to-do under its day', () => {
    const tasks = [{
      id: 't1', title: 'Wednesday task', status: 'todo', colorKey: 'teal', origin: 'task',
      dueDate: new Date(2026, 6, 15),
    }];
    renderView({ tasks });
    const day = screen.getByText(formatDayShort(new Date(2026, 6, 15))).closest('section');
    expect(day).toContainElement(screen.getByText('Wednesday task'));
  });

  it('shows the time of a timed to-do', () => {
    const start = new Date(2026, 6, 15, 15, 0);
    const tasks = [{
      id: 't2', title: 'Haircut', status: 'todo', colorKey: 'teal', origin: 'task',
      scheduledStart: start, scheduledEnd: new Date(2026, 6, 15, 16, 0),
    }];
    renderView({ tasks });
    expect(screen.getByText('Haircut').closest('.task-row')).toHaveTextContent(formatTime(start));
  });

  it('stacks every day across weekCount weeks, starting at the focused day', () => {
    renderView({ weekCount: 2 });
    expect(document.querySelectorAll('.week-todos__day')).toHaveLength(14);
    expect(screen.queryByText(formatDayShort(new Date(2026, 6, 14)))).not.toBeInTheDocument();
    expect(screen.getByText(formatDayShort(new Date(2026, 6, 15)))).toBeInTheDocument();
    expect(screen.getByText(formatDayShort(new Date(2026, 6, 28)))).toBeInTheDocument();
  });

  it('always shows the unscheduled panel, even when empty', () => {
    renderView();
    expect(screen.getByText('Unscheduled to-dos')).toBeInTheDocument();
    expect(screen.getByText('Nothing unscheduled.')).toBeInTheDocument();
    expect(screen.queryByText('No date')).not.toBeInTheDocument();
  });

  it('lists unscheduled to-dos in the side panel', () => {
    const unscheduledTasks = [{ id: 'u1', title: 'Someday', status: 'todo', colorKey: 'teal', origin: 'task' }];
    renderView({ unscheduledTasks });
    expect(screen.getByText('Someday').closest('.unscheduled-panel')).not.toBeNull();
  });

  describe('dragging', () => {
    const day = new Date(2026, 6, 15);
    const task = (id, title, extra = {}) => ({
      id, sourceId: id, title, status: 'todo', colorKey: 'teal', origin: 'task', dueDate: day, ...extra,
    });
    const drop = (target, id) => fireEvent.drop(target.closest('section'), {
      clientY: 0, dataTransfer: { getData: () => id },
    });

    it('sorts untimed to-dos by saved position, unplaced last', () => {
      renderView({
        tasks: [task('a', 'Alpha'), task('b', 'Bravo', { position: 1 }), task('c', 'Charlie', { position: 0 })],
      });
      const titles = [...document.querySelectorAll('.week-todos__day .task-row__title-text')].map((el) => el.textContent);
      expect(titles).toEqual(['Charlie', 'Bravo', 'Alpha']);
    });

    it('lets a saved order put an untimed to-do above a timed one', () => {
      const timed = task('t', 'Timed', {
        dueDate: null, scheduledStart: new Date(2026, 6, 15, 9), scheduledEnd: new Date(2026, 6, 15, 10), position: 1,
      });
      renderView({ tasks: [timed, task('a', 'Alpha', { position: 0 })] });
      const titles = [...document.querySelectorAll('.week-todos__day .task-row__title-text')].map((el) => el.textContent);
      expect(titles).toEqual(['Alpha', 'Timed']);
    });

    it('reorders within a day without moving it', async () => {
      const onArrange = vi.fn().mockResolvedValue();
      renderView({ tasks: [task('a', 'Alpha', { position: 0 }), task('b', 'Bravo', { position: 1 })], onArrange });
      // jsdom rows have no size, so a drop always lands at the end of the day.
      drop(screen.getByText('Alpha'), 'a');
      await waitFor(() => expect(onArrange).toHaveBeenCalled());
      const [item, , ordered, moving] = onArrange.mock.calls[0];
      expect(item.id).toBe('a');
      expect(ordered.map((t) => t.id)).toEqual(['b', 'a']);
      expect(moving).toBe(false);
    });

    it('moves an unscheduled to-do onto a day', async () => {
      const onArrange = vi.fn().mockResolvedValue();
      const someday = { ...task('u', 'Someday'), dueDate: null };
      renderView({ tasks: [task('a', 'Alpha')], unscheduledTasks: [someday], onArrange });
      drop(screen.getByText('Alpha'), 'u');
      await waitFor(() => expect(onArrange).toHaveBeenCalled());
      expect(onArrange.mock.calls[0][3]).toBe(true);
    });

    it('refuses to move a repeating to-do to another day', () => {
      const onArrange = vi.fn().mockResolvedValue();
      const repeat = task('r', 'Repeats', { dueDate: new Date(2026, 6, 16), isRecurring: true });
      renderView({ tasks: [task('a', 'Alpha'), repeat], onArrange });
      drop(screen.getByText('Alpha'), 'r');
      expect(onArrange).not.toHaveBeenCalled();
    });
  });

  describe('adding', () => {
    const day = new Date(2026, 6, 15);
    const task = (id, title, position) => ({
      id, sourceId: id, title, status: 'todo', colorKey: 'teal', origin: 'task', dueDate: day, position,
    });
    const dayOf = (text) => screen.getByText(text).closest('section');
    const order = (onArrange, call = 0) => onArrange.mock.calls[call][2].map((t) => t.sourceId);

    it('shows no add box without onCreate', () => {
      renderView();
      expect(screen.queryByRole('textbox', { name: 'New to-do' })).not.toBeInTheDocument();
    });

    it("adds a to-do at the end of the day from the day's add box", async () => {
      const onCreate = vi.fn().mockResolvedValue('new');
      const onArrange = vi.fn().mockResolvedValue();
      renderView({ tasks: [task('a', 'Alpha', 0)], onCreate, onArrange });
      const box = dayOf('Alpha').querySelector('.quick-add-input');
      await userEvent.type(box, 'Buy milk{Enter}');
      expect(onCreate).toHaveBeenCalledWith(day, 'Buy milk');
      await waitFor(() => expect(onArrange).toHaveBeenCalled());
      expect(order(onArrange)).toEqual(['a', 'new']);
      expect(box).toHaveValue('');
    });

    it('puts the title back when the save fails', async () => {
      const onCreate = vi.fn().mockRejectedValue(new Error('offline'));
      renderView({ tasks: [task('a', 'Alpha', 0)], onCreate });
      const box = dayOf('Alpha').querySelector('.quick-add-input');
      await userEvent.type(box, 'Buy milk{Enter}');
      await waitFor(() => expect(box).toHaveValue('Buy milk'));
    });

    it('opens an add box below a to-do after Enter on its rename, and adds there', async () => {
      const onCreate = vi.fn().mockResolvedValue('new');
      const onArrange = vi.fn().mockResolvedValue();
      renderView({ tasks: [task('a', 'Alpha', 0), task('b', 'Bravo', 1)], onCreate, onArrange });
      await userEvent.click(screen.getByText('Alpha'));
      await userEvent.keyboard('{Enter}');
      const row = screen.getByText('Alpha').closest('.task-row').nextElementSibling;
      expect(row).toHaveClass('task-row--draft');
      expect(row.querySelector('.task-row__check')).not.toBeNull();
      const draft = row.querySelector('.quick-add-input');
      expect(draft).toHaveFocus();
      await userEvent.type(draft, 'Between{Enter}');
      await waitFor(() => expect(onArrange).toHaveBeenCalled());
      expect(order(onArrange)).toEqual(['a', 'new', 'b']);
    });

    it('closes the box below a to-do on Escape', async () => {
      renderView({ tasks: [task('a', 'Alpha', 0)], onCreate: vi.fn() });
      await userEvent.click(screen.getByText('Alpha'));
      await userEvent.keyboard('{Enter}');
      await userEvent.keyboard('{Escape}');
      expect(dayOf('Alpha').querySelectorAll('.quick-add-input')).toHaveLength(1);
    });

    it('keeps quick successive adds in typed order, the box following each new row', async () => {
      let n = 0;
      const onCreate = vi.fn(async () => { n += 1; return `new${n}`; });
      const onArrange = vi.fn();
      // Stands in for CalendarPage: saving an order refetches, so the new rows show up.
      function Harness() {
        const [tasks, setTasks] = useState([task('a', 'Alpha', 0), task('b', 'Bravo', 1)]);
        async function arrange(item, d, ordered) {
          onArrange(item, d, ordered);
          setTasks(ordered.map(({ sourceId }, i) => task(sourceId, sourceId, i)));
        }
        return (
          <WeekTodosView
            focusDate={focusDate}
            weekCount={1}
            tasks={tasks}
            unscheduledTasks={[]}
            lists={[]}
            onToggle={noop}
            onOpen={noop}
            onOpenUnscheduled={noop}
            onLoadMore={noop}
            onRename={noop}
            onArrange={arrange}
            onCreate={onCreate}
          />
        );
      }
      render(<Harness />);
      await userEvent.click(screen.getByText('Alpha'));
      await userEvent.keyboard('{Enter}');
      await userEvent.keyboard('One{Enter}Two{Enter}');
      await waitFor(() => expect(onArrange).toHaveBeenCalledTimes(2));
      expect(order(onArrange, 1)).toEqual(['a', 'new1', 'new2', 'b']);
      expect(screen.getByText('new2').closest('.task-row').nextElementSibling.querySelector('input')).toHaveFocus();
    });
  });
});

describe('WeekTodosView past days', () => {
  const overdue = (id, title, d) => ({
    id, sourceId: id, title, status: 'todo', colorKey: 'teal', origin: 'task',
    dueDate: new Date(2026, 6, d), shownDay: new Date(2026, 6, d), missedDay: new Date(2026, 6, d),
  });

  it('shows past days that still have undone to-dos, oldest first, with no add box', () => {
    renderView({
      overdueTasks: [overdue('y', 'Yesterday', 14), overdue('o', 'Older', 12)],
      onCreate: vi.fn(),
    });
    const past = [...document.querySelectorAll('.week-todos__day--past')];
    expect(past.map((s) => s.querySelector('h3').textContent)).toEqual([
      formatDayShort(new Date(2026, 6, 12)), formatDayShort(new Date(2026, 6, 14)),
    ]);
    expect(past[1]).toContainElement(screen.getByText('Yesterday'));
    expect(past[1].querySelector('.quick-add-input')).toBeNull();
    expect(screen.queryByText(formatDayShort(new Date(2026, 6, 13)))).not.toBeInTheDocument();
  });

  it('ignores drops onto a past day', () => {
    const onArrange = vi.fn().mockResolvedValue();
    renderView({ overdueTasks: [overdue('y', 'Yesterday', 14)], onArrange });
    fireEvent.drop(screen.getByText('Yesterday').closest('section'), {
      clientY: 0, dataTransfer: { getData: () => 'y' },
    });
    expect(onArrange).not.toHaveBeenCalled();
  });

  it('lets a past to-do be dragged onto a current day', async () => {
    const onArrange = vi.fn().mockResolvedValue();
    renderView({ overdueTasks: [overdue('y', 'Yesterday', 14)], onArrange });
    const today = screen.getByText(formatDayShort(focusDate)).closest('section');
    fireEvent.drop(today, { clientY: 0, dataTransfer: { getData: () => 'y' } });
    await waitFor(() => expect(onArrange).toHaveBeenCalled());
    expect(onArrange.mock.calls[0][3]).toBe(true);
  });
});

describe('WeekTodosView unscheduled adds', () => {
  const loose = (id, title, position) => ({
    id, sourceId: id, title, status: 'todo', colorKey: 'teal', origin: 'task', listId: 'l2', position,
  });
  const panel = () => document.querySelector('.unscheduled-panel');
  const order = (onArrange) => onArrange.mock.calls[0][2].map((t) => t.sourceId);

  it('adds an unscheduled to-do from the panel add box', async () => {
    const onCreate = vi.fn().mockResolvedValue('new');
    const onArrange = vi.fn().mockResolvedValue();
    renderView({
      unscheduledTasks: [loose('a', 'Alpha', 0)], onCreate, onArrange, canAddUnscheduled: true,
    });
    await userEvent.type(panel().querySelector('.quick-add-input'), 'Someday{Enter}');
    expect(onCreate).toHaveBeenCalledWith(null, 'Someday', undefined);
    await waitFor(() => expect(onArrange).toHaveBeenCalled());
    expect(onArrange.mock.calls[0][1]).toBeNull();
    expect(order(onArrange)).toEqual(['a', 'new']);
  });

  it("opens a box below an unscheduled to-do after Enter on its rename, in that row's list", async () => {
    const onCreate = vi.fn().mockResolvedValue('new');
    const onArrange = vi.fn().mockResolvedValue();
    renderView({
      unscheduledTasks: [loose('b', 'Bravo', 1), loose('a', 'Alpha', 0)],
      onCreate,
      onArrange,
      canAddUnscheduled: true,
    });
    await userEvent.click(screen.getByText('Alpha'));
    await userEvent.keyboard('{Enter}');
    const draft = screen.getByText('Alpha').closest('.task-row').nextElementSibling.querySelector('.quick-add-input');
    expect(draft).toHaveFocus();
    await userEvent.type(draft, 'Between{Enter}');
    expect(onCreate).toHaveBeenCalledWith(null, 'Between', 'l2');
    await waitFor(() => expect(onArrange).toHaveBeenCalled());
    expect(order(onArrange)).toEqual(['a', 'new', 'b']);
  });

  it('offers no unscheduled add box when no list can take one', () => {
    renderView({ onCreate: vi.fn() });
    expect(panel().querySelector('.quick-add-input')).toBeNull();
  });
});
