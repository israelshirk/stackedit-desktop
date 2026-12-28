import store from '../store';

// Comments are always authored by the local user.
export const localUserId = 'local';
store.commit('userInfo/setItem', { id: localUserId, name: 'Me' });

export default {
  getCurrentUserId: () => localUserId,
  // Comments imported from stackedit.io reference unknown remote accounts
  sanitizeUserId: userId => userId || '',
  addUserId() {},
};
