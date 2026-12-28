<template>
  <modal-inner aria-label="Export to PDF">
    <div class="modal__content">
      <p>Please choose a template for your <b>PDF export</b>.</p>
      <form-entry label="Template">
        <select class="textfield" slot="field" v-model="selectedTemplate" @keydown.enter="resolve()">
          <option v-for="(template, id) in allTemplatesById" :key="id" :value="id">
            {{ template.name }}
          </option>
        </select>
        <div class="form-entry__actions">
          <a href="javascript:void(0)" @click="configureTemplates">Configure templates</a>
        </div>
      </form-entry>
    </div>
    <div class="modal__button-bar">
      <button class="button" @click="config.reject()">Cancel</button>
      <button class="button button--resolve" @click="resolve()">Ok</button>
    </div>
  </modal-inner>
</template>

<script>
import exportSvc from '../../services/exportSvc';
import modalTemplate from './common/modalTemplate';
import store from '../../store';

export default modalTemplate({
  computedLocalSettings: {
    selectedTemplate: 'pdfExportTemplate',
  },
  methods: {
    resolve() {
      this.config.resolve();
      const currentFile = store.getters['file/current'];
      const template = this.allTemplatesById[this.selectedTemplate];
      store.dispatch('queue/enqueue', async () => {
        const html = await exportSvc.applyTemplate(currentFile.id, template, true);
        const { pdf } = store.getters['data/computedSettings'];
        // Rendered locally by the desktop shell, see src/main/pdf.js
        const saved = await window.desktop.exportPdf({
          html,
          name: currentFile.name,
          options: { ...pdf },
        });
        if (saved) {
          store.dispatch('notification/info', `"${currentFile.name}" was exported to PDF.`);
        }
      });
    },
  },
});
</script>
