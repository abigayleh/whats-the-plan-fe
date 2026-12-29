import {
  describe, it, expect, vi, beforeEach,
} from 'vitest';
import { Routes, Route, Outlet } from 'react-router-dom';
import { act } from 'react';
import {
  renderWithRouter, screen, userEvent, waitFor,
} from '../../test/utils';
import PageEditor from './PageEditor';
import * as pagesApi from '../../api/pages';
import { socket } from '../../socket/socketClient';

// The document is TipTap-heavy; stub it so we can test the surrounding editor chrome.
vi.mock('./PageDocument', () => ({
  default: ({ editable, onChange }) => (
    <div data-testid="page-document" data-editable={String(editable)}>
      <button type="button" onClick={() => onChange({ type: 'doc' })}>type in doc</button>
    </div>
  ),
}));
vi.mock('../../api/pages', () => ({
  get: vi.fn(), update: vi.fn(), remove: vi.fn(), reorder: vi.fn(), list: vi.fn(), create: vi.fn(),
}));
vi.mock('../../socket/socketClient', () => ({
  socket: { on: vi.fn(), off: vi.fn(), emit: vi.fn() },
}));

const contextPages = [
  {
    id: 'p0', title: 'Parent', parentId: null, groupId: null, position: 0,
  },
  {
    id: 'p1', title: 'Child', parentId: 'p0', groupId: null, position: 0,
  },
];

function renderEditor({
  canManagePage = () => true,
  deletePage = vi.fn().mockResolvedValue(undefined),
  saveContent = vi.fn().mockResolvedValue({ contentVersion: 1 }),
} = {}) {
  const ctx = {
    pages: contextPages,
    canManagePage,
    saveContent,
    updatePage: vi.fn().mockResolvedValue(undefined),
    deletePage,
  };
  renderWithRouter(
    <Routes>
      <Route element={<Outlet context={ctx} />}>
        <Route path="/pages/:pageId" element={<PageEditor />} />
      </Route>
    </Routes>,
    { route: '/pages/p1' },
  );
  return ctx;
}

describe('PageEditor', () => {
  beforeEach(() => {
    pagesApi.get.mockReset();
    socket.on.mockClear();
    pagesApi.get.mockResolvedValue({
      id: 'p1', title: 'Child', content: null, icon: null, groupId: null, parentId: 'p0', contentVersion: 0,
    });
  });

  const handlerFor = (name) => socket.on.mock.calls.filter(([evt]) => evt === name).at(-1)[1];

  it('shows a loading state, then the loaded page title and breadcrumb', async () => {
    renderEditor();
    expect(screen.getByText('Loading…')).toBeInTheDocument();
    expect(await screen.findByDisplayValue('Child')).toBeInTheDocument();
    // ancestor "Parent" appears as a breadcrumb link
    expect(screen.getByRole('link', { name: 'Parent' })).toHaveAttribute('href', '/pages/p0');
    expect(screen.getByTestId('page-document')).toHaveAttribute('data-editable', 'true');
  });

  it('shows an unavailable message when the fetch fails', async () => {
    pagesApi.get.mockRejectedValueOnce(new Error('gone'));
    renderEditor();
    expect(await screen.findByText('This page is unavailable.')).toBeInTheDocument();
  });

  it('opens the delete confirmation dialog', async () => {
    const user = userEvent.setup();
    renderEditor();
    await screen.findByDisplayValue('Child');
    await user.click(screen.getByRole('button', { name: 'Delete page' }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByText('Delete this page? Its subpages move up a level.')).toBeInTheDocument();
  });

  it('loads an edit made elsewhere straight in when nothing is being typed', async () => {
    renderEditor();
    await screen.findByDisplayValue('Child');
    pagesApi.get.mockResolvedValue({
      id: 'p1', title: 'Renamed elsewhere', content: null, icon: null, groupId: null, parentId: 'p0', contentVersion: 1,
    });
    await act(() => handlerFor('page:updated')({ id: 'p1', contentVersion: 1 }));
    expect(await screen.findByDisplayValue('Renamed elsewhere')).toBeInTheDocument();
    expect(screen.queryByText(/changed elsewhere/)).not.toBeInTheDocument();
  });

  it('applies a rename elsewhere in place without reloading the document', async () => {
    renderEditor();
    await screen.findByDisplayValue('Child');
    await act(() => handlerFor('page:updated')({ id: 'p1', contentVersion: 0, title: 'Renamed' }));
    expect(await screen.findByDisplayValue('Renamed')).toBeInTheDocument();
    expect(pagesApi.get).toHaveBeenCalledTimes(1);
  });

  it('saves against the version on screen and ignores its own echo', async () => {
    const user = userEvent.setup();
    const ctx = renderEditor();
    await screen.findByDisplayValue('Child');
    await user.click(screen.getByRole('button', { name: 'type in doc' }));
    await waitFor(() => expect(ctx.saveContent).toHaveBeenCalledWith('p1', { type: 'doc' }, 0));
    await act(() => handlerFor('page:updated')({ id: 'p1', contentVersion: 1, title: 'Child' }));
    expect(pagesApi.get).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/changed elsewhere/)).not.toBeInTheDocument();
  });

  it('loads the newer copy with a notice when a save is refused as stale', async () => {
    const user = userEvent.setup();
    const saveContent = vi.fn().mockRejectedValue(Object.assign(new Error('PAGE_CONFLICT'), { status: 409 }));
    renderEditor({ saveContent });
    await screen.findByDisplayValue('Child');
    pagesApi.get.mockResolvedValue({
      id: 'p1', title: 'From phone', content: null, icon: null, groupId: null, parentId: 'p0', contentVersion: 3,
    });
    await user.click(screen.getByRole('button', { name: 'type in doc' }));
    expect(await screen.findByText(/changed on another device/)).toBeInTheDocument();
    expect(await screen.findByDisplayValue('From phone')).toBeInTheDocument();
  });

  it('re-reads the page after a reconnect and loads a newer copy', async () => {
    renderEditor();
    await screen.findByDisplayValue('Child');
    pagesApi.get.mockResolvedValue({
      id: 'p1', title: 'Edited while away', content: null, icon: null, groupId: null, parentId: 'p0', contentVersion: 2,
    });
    await act(() => handlerFor('connect')());
    expect(await screen.findByDisplayValue('Edited while away')).toBeInTheDocument();
  });

  it('nudges instead of reloading when the edit would land under the caret', async () => {
    const user = userEvent.setup();
    renderEditor();
    await user.type(await screen.findByDisplayValue('Child'), '!');
    await act(() => handlerFor('page:updated')({ id: 'p1', contentVersion: 1 }));
    expect(await screen.findByText(/changed elsewhere/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reload' })).toBeInTheDocument();
  });

  it('hides management controls and disables the title when read-only', async () => {
    renderEditor({ canManagePage: () => false });
    expect(await screen.findByDisplayValue('Child')).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Delete page' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Move to…' })).not.toBeInTheDocument();
    expect(screen.getByTestId('page-document')).toHaveAttribute('data-editable', 'false');
  });

  it('deletes the page and navigates away on confirm', async () => {
    const deletePage = vi.fn().mockResolvedValue(undefined);
    const user = userEvent.setup();
    renderEditor({ deletePage });
    await screen.findByDisplayValue('Child');
    await user.click(screen.getByRole('button', { name: 'Delete page' }));
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(deletePage).toHaveBeenCalledWith('p1'));
  });
});