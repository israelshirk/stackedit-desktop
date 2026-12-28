const origin = `${window.location.protocol}//${window.location.host}`;

export default {
  cleanTrashAfter: 7 * 24 * 60 * 60 * 1000, // 7 days
  origin,
  types: [
    'contentState',
    'syncedContent',
    'content',
    'file',
    'folder',
    'syncLocation',
    'publishLocation',
    'data',
  ],
  localStorageDataIds: [
    'workspaces',
    'settings',
    'layoutSettings',
  ],
  // Upstream truncates silently at 250000. Imports and pictures above this limit are refused
  // instead, and typing is not limited.
  textMaxLength: 5000000,
  defaultName: 'Untitled',
};
