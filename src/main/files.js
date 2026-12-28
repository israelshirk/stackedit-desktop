const { open } = require('node:fs/promises');
const path = require('node:path');

const MARKDOWN_EXTENSIONS = ['md', 'markdown', 'mdown', 'mkd', 'txt'];
// Same order of magnitude as the document limit of the editor
const MAX_FILE_SIZE = 20 * 1024 * 1024;

/** Read a text file to import. The original file is never modified. */
async function readMarkdown(filePath) {
  const name = path.basename(filePath);
  const handle = await open(filePath, 'r');
  try {
    const stats = await handle.stat();
    if (!stats.isFile()) throw new Error(`"${name}" is not a file.`);
    if (stats.size > MAX_FILE_SIZE) throw new Error(`"${name}" is too large to be imported.`);
    let text;
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(await handle.readFile());
    } catch {
      throw new Error(`"${name}" is not a UTF-8 text file.`);
    }
    return { name: name.replace(/\.(md|markdown|mdown|mkd|txt)$/i, '') || name, text: text.replace(/\r\n?/g, '\n') };
  } finally {
    await handle.close();
  }
}

module.exports = { readMarkdown, MARKDOWN_EXTENSIONS };
