// Connects the native menus and Finder to StackEdit.
import store from '@stackedit/store';
import constants from '@stackedit/data/constants';
import editorSvc from '@stackedit/services/editorSvc';
import exportSvc from '@stackedit/services/exportSvc';
import localDbSvc from '@stackedit/services/localDbSvc';
import workspaceSvc from '@stackedit/services/workspaceSvc';
import Provider from '@stackedit/services/providers/common/Provider';

const { desktop } = window;
const showError = err => store.dispatch('notification/error', err);
const openModal = type => store.dispatch('modal/open', type).catch(() => { /* Cancel */ });
const currentFileId = () => store.getters['file/current'].id;

const createFile = async (props) => {
  const item = await workspaceSvc.createFile(props, true);
  store.commit('file/setCurrentId', item.id);
};

const importMarkdown = async ({ name, text }) => {
  if (text.length > constants.textMaxLength) throw new Error('File is too large to be imported.');
  await createFile({ ...Provider.parseContent(text), name });
};

// Undo and redo belong to the editor when it is focused, to the text field otherwise
const history = method => () => {
  const { clEditor } = editorSvc;
  if (clEditor && clEditor.selectionMgr.hasFocus()) {
    clEditor.undoMgr[method]();
  } else {
    document.execCommand(method);
  }
};

const commands = {
  newFile: () => {
    const { parentId } = store.getters['file/current'];
    // The content of these folders is purged
    return createFile({ parentId: ['trash', 'temp'].includes(parentId) ? null : parentId });
  },
  importMarkdown,
  exportMarkdown: () => exportSvc.exportToDisk(currentFileId(), 'md'),
  exportHtml: () => openModal('htmlExport'),
  exportPdf: () => openModal('pdfExport'),
  print: () => window.print(),
  settings: () => openModal('settings'),
  templates: () => openModal('templates'),
  backup: () => {
    store.dispatch('data/toggleSideBar', true);
    store.dispatch('data/setSideBarPanel', 'workspaceBackups');
  },
  toggleExplorer: () => store.dispatch('data/toggleExplorer'),
  toggleSideBar: () => store.dispatch('data/toggleSideBar'),
  toggleSidePreview: () => store.dispatch('data/toggleSidePreview'),
  toggleEditor: () => store.dispatch('data/toggleEditor'),
  undo: history('undo'),
  redo: history('redo'),
  error: message => showError(message),
};

// Commands that make sense while a dialog is open
const modalCommands = new Set(['undo', 'redo', 'error']);

const isReady = () => !!currentFileId() && !!editorSvc.clEditor;
const whenReady = new Promise((resolve) => {
  const intervalId = setInterval(() => {
    if (isReady()) {
      clearInterval(intervalId);
      resolve();
    }
  }, 50);
});

desktop.onCommand(async (name, payload) => {
  await whenReady;
  if (store.getters['modal/config'] && !modalCommands.has(name)) {
    if (name === 'importMarkdown') showError('Close the current dialog before opening a file.');
    return;
  }
  try {
    await commands[name](payload);
  } catch (err) {
    showError(err);
  }
});

// Persist pending edits before the window closes
desktop.onFlush(async () => {
  if (!localDbSvc.connection) return;
  // Titles are applied when leaving the field
  if (document.activeElement) document.activeElement.blur();
  // Let the editor propagate the last keystrokes to the store
  await new Promise(resolve => setTimeout(resolve, 100));
  await localDbSvc.sync();
  // Documents are saved at this point, but not what is only submitted explicitly
  const modal = store.getters['modal/config'];
  if (modal && !['about', 'htmlExport', 'pdfExport'].includes(modal.type)) {
    throw new Error('A dialog is still open.');
  }
  if (store.state.discussion.isCommenting && store.state.discussion.newCommentText.trim()) {
    throw new Error('You are still writing a comment.');
  }
});

// Links of documents and comments. Following anything but a heading would replace the editor.
document.addEventListener('click', (evt) => {
  const link = evt.target.closest && evt.target.closest('a');
  if (!link) return;
  const href = link.getAttribute('href') ?? link.getAttribute('xlink:href');
  if (href === null || href.startsWith('#')) return;
  const isHandled = evt.defaultPrevented;
  evt.preventDefault();
  // The main process asks for confirmation and opens the default browser
  if (!isHandled && /^\s*(https?|mailto):/i.test(href)) window.open(href, '_blank');
});

whenReady.then(() => desktop.ready());
