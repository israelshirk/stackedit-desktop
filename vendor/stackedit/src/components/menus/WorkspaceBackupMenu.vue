<template>
  <div class="side-bar__panel side-bar__panel--menu">
    <input class="hidden-file" id="import-backup-file-input" type="file" @change="onImportBackup">
    <label class="menu-entry button flex flex--row flex--align-center" for="import-backup-file-input">
      <div class="menu-entry__icon flex flex--column flex--center">
        <icon-content-save></icon-content-save>
      </div>
      <div class="flex flex--column">
        Import workspace backup
      </div>
    </label>
    <menu-entry @click.native="exportWorkspace">
      <icon-content-save slot="icon"></icon-content-save>
      Export workspace backup
    </menu-entry>
  </div>
</template>

<script>
import MenuEntry from './common/MenuEntry';
import store from '../../store';
import backupSvc from '../../services/backupSvc';
import localDbSvc from '../../services/localDbSvc';
import readTextFile from '../../services/readTextFile';

export default {
  components: {
    MenuEntry,
  },
  computed: {
    workspaceId: () => store.getters['workspace/currentWorkspace'].id,
  },
  methods: {
    async onImportBackup(evt) {
      const file = evt.target.files[0];
      evt.target.value = ''; // Allow the same file to be picked again
      const text = file && await readTextFile(file);
      if (text === undefined) {
        return;
      }
      try {
        await backupSvc.importBackup(text);
        store.dispatch('notification/info', 'Workspace backup was imported.');
      } catch (e) {
        store.dispatch('notification/error', 'File is not a valid workspace backup.');
      }
    },
    async exportWorkspace() {
      try {
        // The backup is made from the DB, write the last changes first
        await localDbSvc.sync();
      } catch (err) {
        store.dispatch('notification/error', err);
        return;
      }
      const allItemsById = {};
      localDbSvc.getWorkspaceItems(this.workspaceId, (item) => {
        // Items without a hash are the markers of deleted ones
        if (item.hash) {
          allItemsById[item.id] = item;
        }
      }, async () => {
        try {
          // Saved by the desktop shell, see src/main/save.js
          await window.desktop.saveFile({
            name: 'StackEdit workspace',
            extension: 'json',
            text: JSON.stringify(allItemsById),
          });
        } catch (err) {
          store.dispatch('notification/error', err);
        }
      });
    },
  },
};
</script>
