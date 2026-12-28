import store from '../../store';
import Provider from './common/Provider';

/**
 * The only provider of the desktop build: a workspace that lives in the local
 * database and is never synchronized with anything.
 */
export default new Provider({
  id: 'local',
  name: 'This Mac',
  getToken: () => null,
  getWorkspaceParams: () => ({}),
  getWorkspaceLocationUrl: () => null,
  getSyncDataUrl: () => null,
  getSyncDataDescription: ({ id }) => id,
  async initWorkspace() {
    return store.getters['workspace/workspacesById'].main;
  },
});
