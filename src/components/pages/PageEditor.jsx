import {
  useCallback, useEffect, useMemo, useRef, useState,
} from 'react';
import {
  useParams, useNavigate, useOutletContext, Link,
} from 'react-router-dom';
import * as pagesApi from '../../api/pages';
import { TrashIcon } from '../layout/icons';
import { socket } from '../../socket/socketClient';
import useDebouncedCallback from '../../hooks/useDebouncedCallback';
import { ancestorsOf } from '../../utils/pageTree';
import PageDocument from './PageDocument';
import MovePageMenu from './MovePageMenu';
import PageIconPicker from './PageIconPicker';
import ConfirmModal from '../common/ConfirmModal';

const SAVE_LABEL = {
  saving: 'Saving…', saved: 'Saved', error: "Couldn't save — changes are not stored", idle: '',
};

const NOTICE = {
  stale: 'This page changed elsewhere.',
  conflict: "This page was changed on another device — your last few seconds of typing here weren't saved.",
};

// The right pane: loads a page's full content, edits title + document, autosaves both.
function PageEditor() {
  const { pageId } = useParams();
  const navigate = useNavigate();
  const {
    pages, canManagePage, saveContent, updatePage, deletePage,
  } = useOutletContext();

  const [page, setPage] = useState(null);
  const [title, setTitle] = useState('');
  const [status, setStatus] = useState('loading'); // loading | ready | missing
  const [saveState, setSaveState] = useState('idle'); // idle | saving | saved | error
  const [notice, setNotice] = useState(null); // null | 'stale' | 'conflict'
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const editing = useRef(false); // the caret is in the title or the document
  const unsaved = useRef(false); // an edit of ours the server hasn't accepted yet
  const latestContent = useRef(null);
  // Per page: the server's contentVersion of the copy on screen, and a count of copies loaded.
  // A save typed on a copy that's since been replaced is dropped rather than sent over it.
  const versions = useRef({});
  const copies = useRef({});
  const saves = useRef(Promise.resolve()); // content saves run one at a time, never racing
  const openId = useRef(pageId);
  openId.current = pageId;

  useEffect(() => { setNotice(null); }, [pageId]);

  useEffect(() => {
    let active = true;
    setStatus('loading');
    pagesApi.get(pageId)
      .then((p) => {
        if (!active) return;
        versions.current[p.id] = p.contentVersion ?? 0;
        copies.current[p.id] = (copies.current[p.id] ?? 0) + 1;
        unsaved.current = false;
        setPage(p);
        setTitle(p.title || '');
        setStatus('ready');
      })
      .catch(() => { if (active) setStatus('missing'); });
    return () => { active = false; };
  }, [pageId, reloadKey]);

  // Another device's copy loads straight in — unless it would land under the caret or over an
  // edit of ours not yet accepted, which gets a nudge. Waiting out our own saves first means
  // their echo carries a version we already hold, so it never reads as someone else's edit.
  const checkRemote = useCallback(async (remote, { returning = false } = {}) => {
    await saves.current;
    if (remote?.id !== pageId) return;
    const busy = unsaved.current || (editing.current && !returning);
    if ((remote.contentVersion ?? 0) > (versions.current[pageId] ?? 0)) {
      if (busy) setNotice('stale');
      else setReloadKey((k) => k + 1);
    } else if (!busy) {
      setTitle(remote.title || '');
      setPage((prev) => (prev ? { ...prev, icon: remote.icon ?? null, parentId: remote.parentId } : prev));
    }
  }, [pageId]);

  // Anything sent while the socket was down (sleep, a dropped connection) is gone for good, so
  // a reconnect or a return to the tab re-reads the page instead of trusting the copy on screen.
  useEffect(() => {
    const reread = () => {
      if (document.visibilityState !== 'visible') return;
      pagesApi.get(pageId).then((p) => checkRemote(p, { returning: true })).catch(() => {});
    };
    socket.on('page:updated', checkRemote);
    socket.on('connect', reread);
    document.addEventListener('visibilitychange', reread);
    return () => {
      socket.off('page:updated', checkRemote);
      socket.off('connect', reread);
      document.removeEventListener('visibilitychange', reread);
    };
  }, [pageId, checkRemote]);

  const editable = page ? canManagePage(page) : false;

  // Same-scope pages (excluding this one) are the only ones the @-link picker offers.
  const scopePages = useMemo(
    () => pages.filter((p) => p.id !== pageId && (p.groupId || null) === ((page?.groupId) || null)),
    [pages, pageId, page],
  );
  const trail = useMemo(() => ancestorsOf(pageId, pages), [pageId, pages]);

  const [saveTitle, flushTitle] = useDebouncedCallback(async (id, value) => {
    try {
      await updatePage(id, { title: value.trim() || 'Untitled' });
      unsaved.current = false;
    } catch { /* still unsaved — a remote update must not overwrite it */ }
  }, 800);

  const [persist, flushPersist] = useDebouncedCallback((id, content, copy) => {
    setSaveState('saving');
    saves.current = saves.current.then(async () => {
      if (copy !== copies.current[id]) { setSaveState('idle'); return; }
      try {
        const saved = await saveContent(id, content, versions.current[id]);
        versions.current[id] = saved?.contentVersion;
        if (content === latestContent.current) unsaved.current = false;
        setSaveState('saved');
      } catch (err) {
        if (err?.status !== 409) {
          // 'idle' read as "nothing to save", which made a rejected save look like a good one.
          setSaveState('error');
          return;
        }
        // Someone else saved first: show their copy and drop what was typed on ours.
        copies.current[id] += 1;
        setSaveState('idle');
        if (id !== openId.current) return;
        setNotice('conflict');
        setReloadKey((k) => k + 1);
      }
    });
  }, 800);

  // Flush pending title + content saves before switching pages, so nothing lags mid-edit.
  useEffect(() => () => { flushPersist(); flushTitle(); }, [pageId, flushPersist, flushTitle]);

  function handleContent(content) {
    unsaved.current = true;
    latestContent.current = content;
    persist(pageId, content, copies.current[pageId]);
  }

  function handleTitle(e) {
    unsaved.current = true;
    setTitle(e.target.value);
    saveTitle(pageId, e.target.value);
  }

  async function handleMove(parentId) {
    await updatePage(pageId, { parentId });
    setPage((prev) => (prev ? { ...prev, parentId } : prev));
  }

  async function handleIcon(icon) {
    await updatePage(pageId, { icon });
    setPage((prev) => (prev ? { ...prev, icon } : prev));
  }

  async function confirmDelete() {
    await deletePage(pageId);
    navigate('/pages');
  }

  if (status === 'loading') return <div className="page-editor page-editor--state">Loading…</div>;
  if (status === 'missing') return <div className="page-editor page-editor--state">This page is unavailable.</div>;

  return (
    <div className="page-editor">
      <div className="page-editor__bar">
        {trail.length > 0 && (
          <nav className="page-editor__trail">
            {trail.map((p) => (
              <Link key={p.id} to={`/pages/${p.id}`} className="page-editor__crumb">
                {p.title || 'Untitled'}
              </Link>
            ))}
          </nav>
        )}
        <div className="page-editor__actions">
          <span className={`page-editor__save${saveState === 'error' ? ' page-editor__save--error' : ''}`}>
            {SAVE_LABEL[saveState]}
          </span>
          {editable && <MovePageMenu page={page} pages={pages} onMove={handleMove} />}
          {editable && (
            <button
              type="button"
              className="task-actions__button task-actions__button--danger"
              onClick={() => setConfirmingDelete(true)}
              aria-label="Delete page"
              data-tooltip="Delete page"
            >
              <TrashIcon width={15} height={15} />
            </button>
          )}
        </div>
      </div>

      {notice && (
        <div className="page-editor__stale">
          {NOTICE[notice]}
          {notice === 'stale' ? (
            <button type="button" className="button button--ghost button--sm" onClick={() => { setNotice(null); setReloadKey((k) => k + 1); }}>
              Reload
            </button>
          ) : (
            <button type="button" className="button button--ghost button--sm" onClick={() => setNotice(null)}>
              Dismiss
            </button>
          )}
        </div>
      )}

      <PageIconPicker icon={page.icon ?? null} onChange={handleIcon} disabled={!editable} />

      <input
        className="page-editor__title"
        value={title}
        onChange={handleTitle}
        onFocus={() => { editing.current = true; }}
        onBlur={() => { editing.current = false; flushTitle(); }}
        placeholder="Untitled"
        disabled={!editable}
      />

      <PageDocument
        key={`${pageId}:${reloadKey}`}
        pageId={pageId}
        content={page.content}
        editable={editable}
        onChange={handleContent}
        onFocusChange={(focused) => { editing.current = focused; }}
        pages={pages}
        scopePages={scopePages}
      />

      {confirmingDelete && (
        <ConfirmModal
          title="Delete page"
          message="Delete this page? Its subpages move up a level."
          onConfirm={confirmDelete}
          onCancel={() => setConfirmingDelete(false)}
        />
      )}
    </div>
  );
}

export default PageEditor;
