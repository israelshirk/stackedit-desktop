import localDbSvc from './localDbSvc';
import store from '../store';
import utils from './utils';
import localWorkspaceProvider from './providers/localWorkspaceProvider';

// The desktop build has no remote synchronization. This service only opens the
// local workspace and keeps it persisted.
export default {
  async init() {
    // Load workspaces and settings from localStorage
    localDbSvc.syncLocalStorage();

    const workspace = await localWorkspaceProvider.initWorkspace();
    store.dispatch('workspace/setCurrentWorkspaceId', workspace.id);
    await localDbSvc.init();

    // Remember when the app was last focused, trash cleaning depends on it
    const setLastFocus = () =>
      localStorage.setItem(store.getters['workspace/lastFocusKey'], Date.now());
    if (document.hasFocus()) {
      setLastFocus();
    }
    window.addEventListener('focus', setLastFocus);

    // Unload contents from memory periodically
    utils.setInterval(() => {
      // Wait for exports to finish
      if (store.state.queue.isEmpty) {
        localDbSvc.unloadContents()
          .catch(() => { /* Reported by the periodic sync */ });
      }
    }, 5000);
  },
};
