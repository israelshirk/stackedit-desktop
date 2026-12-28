const setter = propertyName => (state, value) => {
  state[propertyName] = value;
};

let queue = Promise.resolve();

export default {
  namespaced: true,
  state: {
    isEmpty: true,
  },
  mutations: {
    setIsEmpty: setter('isEmpty'),
  },
  actions: {
    enqueue({ state, commit, dispatch }, cb) {
      if (state.isEmpty) {
        commit('setIsEmpty', false);
      }
      const newQueue = queue
        .then(() => Promise.resolve()
          .then(() => cb())
          .catch((err) => {
            console.error(err); // eslint-disable-line no-console
            dispatch('notification/error', err, { root: true });
          })
          .then(() => {
            if (newQueue === queue) {
              commit('setIsEmpty', true);
            }
          }));
      queue = newQueue;
    },
  },
};
