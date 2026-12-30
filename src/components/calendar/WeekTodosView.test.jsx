import {
  describe, it, expect, vi, beforeEach,
} from 'vitest';
import {
  render, screen, fireEvent, waitFor,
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
});
