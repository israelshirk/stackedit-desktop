<template>
  <modal-inner aria-label="Insert image">
    <div class="modal__content">
      <p>Please provide a <b>URL</b> for your image.</p>
      <form-entry label="URL" error="url">
        <input slot="field" class="textfield" type="text" v-model.trim="url" @keydown.enter="resolve">
      </form-entry>
      <input class="hidden-file" id="embed-image-file-input" type="file" accept="image/png,image/jpeg,image/gif,image/webp" @change="onEmbed">
      <label class="menu-entry button flex flex--row flex--align-center" for="embed-image-file-input">
        <div class="menu-entry__icon flex flex--column flex--center">
          <icon-file-image></icon-file-image>
        </div>
        <div class="flex flex--column">
          <div>Embed a picture from this Mac</div>
          <span>The picture is stored inside the document (max 1 MB).</span>
        </div>
      </label>
      <div class="modal__info">
        <b>Note:</b> Pictures hosted on the web are never loaded, as fetching them would reveal your activity.
      </div>
    </div>
    <div class="modal__button-bar">
      <button class="button" @click="reject()">Cancel</button>
      <button class="button button--resolve" @click="resolve">Ok</button>
    </div>
  </modal-inner>
</template>

<script>
import modalTemplate from './common/modalTemplate';
import store from '../../store';
import constants from '../../data/constants';

const maxEmbeddedImageSize = 1024 * 1024;

export default modalTemplate({
  data: () => ({
    url: '',
  }),
  methods: {
    resolve(evt) {
      evt.preventDefault(); // Fixes https://github.com/benweet/stackedit/issues/1503
      if (!this.url) {
        this.setError('url');
      } else {
        const { callback } = this.config;
        this.config.resolve();
        callback(this.url);
      }
    },
    reject() {
      const { callback } = this.config;
      this.config.reject();
      callback(null);
    },
    onEmbed(evt) {
      const file = evt.target.files[0];
      evt.target.value = '';
      if (!file) {
        return;
      }
      if (!/^image\/(png|jpeg|gif|webp)$/.test(file.type)) {
        store.dispatch('notification/error', 'Only PNG, JPEG, GIF and WebP pictures can be embedded.');
        return;
      }
      if (file.size > maxEmbeddedImageSize) {
        store.dispatch('notification/error', 'Picture is too large to be embedded (max 1 MB).');
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        const { text } = store.getters['content/current'];
        if (text.length + reader.result.length > constants.textMaxLength) {
          store.dispatch('notification/error', 'This document is too large for another picture.');
          return;
        }
        const { callback } = this.config;
        this.config.resolve();
        callback(reader.result);
      };
      reader.onerror = () => store.dispatch('notification/error', 'Picture is not readable.');
      reader.readAsDataURL(file);
    },
  },
});
</script>
