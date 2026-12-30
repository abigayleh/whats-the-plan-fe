import {
  describe, it, expect, vi, beforeEach,
} from 'vitest';
import { render, screen } from '../../test/utils';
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
    expect(day).toHaveTextContent('Wednesday task');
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

  it('stacks every day across weekCount weeks, starting at the focused week', () => {
    renderView({ weekCount: 2 });
    expect(document.querySelectorAll('.week-todos__day')).toHaveLength(14);
    expect(screen.getByText(formatDayShort(new Date(2026, 6, 12)))).toBeInTheDocument();
    expect(screen.getByText(formatDayShort(new Date(2026, 6, 25)))).toBeInTheDocument();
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
});
