import store from '../store';

/**
 * Read a text file picked by the user. Unlike `FileReader.readAsText`, this makes a difference
 * between a badly encoded file and one that legitimately contains U+FFFD.
 * Resolves to `undefined` if the file is not readable, after notifying the user.
 */
export default async (file, maxLength = Infinity) => {
  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
  } catch (e) {
    store.dispatch('notification/error', 'File is not readable.');
    return undefined;
  }
  if (text.length > maxLength) {
    store.dispatch('notification/error', 'File is too large to be imported.');
    return undefined;
  }
  return text;
};
