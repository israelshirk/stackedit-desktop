import TemplateWorker from './templateWorker?worker';
import localDbSvc from './localDbSvc';
import markdownConversionSvc from './markdownConversionSvc';
import extensionSvc from './extensionSvc';
import utils from './utils';
import store from '../store';
import htmlSanitizer from '../libs/htmlSanitizer';
import localizeHtml from '../libs/localizeHtml';

// The styled templates reference this stylesheet. It is always inlined so that neither
// the PDF renderer nor the recipient of an HTML export has to fetch it.
const styleLinkRegexp = /<link\b[^>]*\bhref=["']https:\/\/stackedit\.io\/style\.css["'][^>]*>/g;
const inlineStyles = async (html) => {
  if (!html.match(styleLinkRegexp)) {
    return html;
  }
  const { default: css } = await import('virtual:export-css');
  return html.replace(styleLinkRegexp, () => `<style>\n${css}\n</style>`);
};

function groupHeadings(headings, level = 1) {
  const result = [];
  let currentItem;

  function pushCurrentItem() {
    if (currentItem) {
      if (currentItem.children.length > 0) {
        currentItem.children = groupHeadings(currentItem.children, level + 1);
      }
      result.push(currentItem);
    }
  }
  headings.forEach((heading) => {
    if (heading.level !== level) {
      currentItem = currentItem || {
        children: [],
      };
      currentItem.children.push(heading);
    } else {
      pushCurrentItem();
      currentItem = heading;
    }
  });
  pushCurrentItem();
  return result;
}

export default {
  /**
   * Apply the template to the file content
   */
  async applyTemplate(fileId, template = {
    value: '{{{files.0.content.text}}}',
    helpers: '',
  }, pdf = false) {
    const file = store.state.file.itemsById[fileId];
    const content = await localDbSvc.loadItem(`${fileId}/content`);
    const properties = utils.computeProperties(content.properties);
    const options = extensionSvc.getOptions(properties);
    const converter = markdownConversionSvc.createConverter(options, true);
    const parsingCtx = markdownConversionSvc.parseSections(converter, content.text);
    const conversionCtx = markdownConversionSvc.convert(parsingCtx);
    const html = conversionCtx.htmlSectionList.map(htmlSanitizer.sanitizeHtml).join('');
    // Rendering is asynchronous, a dedicated container prevents exports from overlapping
    const containerElt = document.createElement('div');
    containerElt.className = 'hidden-rendering-container';
    document.body.appendChild(containerElt);
    containerElt.innerHTML = html;
    await extensionSvc.sectionPreview(containerElt, options);
    localizeHtml(containerElt);

    // Unwrap tables
    containerElt.querySelectorAll('.table-wrapper').cl_each((wrapperElt) => {
      while (wrapperElt.firstChild) {
        wrapperElt.parentNode.insertBefore(wrapperElt.firstChild, wrapperElt.nextSibling);
      }
      wrapperElt.parentNode.removeChild(wrapperElt);
    });

    // Make TOC
    const headings = containerElt.querySelectorAll('h1,h2,h3,h4,h5,h6').cl_map(headingElt => ({
      title: headingElt.textContent,
      anchor: headingElt.id,
      level: parseInt(headingElt.tagName.slice(1), 10),
      children: [],
    }));
    const toc = groupHeadings(headings);
    const view = {
      pdf,
      files: [{
        name: file.name,
        content: {
          text: content.text,
          properties,
          yamlProperties: content.properties,
          html: containerElt.innerHTML,
          toc,
        },
      }],
    };
    document.body.removeChild(containerElt);

    // Run template conversion in a Worker to prevent attacks from helpers
    const worker = new TemplateWorker();
    const result = await new Promise((resolve, reject) => {
      const timeoutId = setTimeout(() => {
        worker.terminate();
        reject(new Error('Template generation timeout.'));
      }, 10000);
      worker.addEventListener('message', (e) => {
        clearTimeout(timeoutId);
        worker.terminate();
        // e.data can contain unsafe data if helpers attempts to call postMessage
        const [err, output] = e.data;
        if (err) {
          reject(new Error(`${err}`));
        } else {
          resolve(`${output}`);
        }
      });
      worker.onerror = (e) => {
        clearTimeout(timeoutId);
        reject(new Error(e.message || 'Template generation failed.'));
      };
      worker.postMessage([template.value, view, template.helpers]);
    });
    return inlineStyles(result);
  },

  /**
   * Export a file to disk.
   */
  async exportToDisk(fileId, type, template) {
    const file = store.state.file.itemsById[fileId];
    const text = await this.applyTemplate(fileId, template);
    try {
      // Saved by the desktop shell, see src/main/save.js
      await window.desktop.saveFile({ name: file.name, extension: type, text });
    } catch (err) {
      store.dispatch('notification/error', err);
    }
  },
};
