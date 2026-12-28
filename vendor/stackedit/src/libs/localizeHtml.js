// Makes sure that a rendered document does not load anything from the network when the
// exported file is opened somewhere else.
const isRemote = (value) => {
  // Browsers ignore control characters and spaces there
  const uri = value.replace(/[\u0000-\u0020]/g, ''); // eslint-disable-line no-control-regex
  return !/^data:/i.test(uri) && /^([a-z][a-z0-9+.-]*:|[\\/]{2})/i.test(uri);
};

// Fails closed: escapes and every function that can load something are refused,
// besides `url()` with an embedded resource or a reference to the document.
const isUnsafeCss = css =>
  /\\|@import|\b(image-set|image|src)\(|url\((?!\s*["']?(#|data:))/i.test(css);
const localizeCss = css => css.replace(/[^;{}]+/g, chunk => (isUnsafeCss(chunk) ? '' : chunk));
const cssAttributes = [
  'fill', 'stroke', 'filter', 'mask', 'clip-path', 'cursor',
  'marker', 'marker-start', 'marker-mid', 'marker-end',
];

/** Replace remote pictures and frames with links, and drop other remote references. */
export default (containerElt) => {
  containerElt.querySelectorAll('img, iframe').forEach((elt) => {
    const src = elt.getAttribute('src') || '';
    if (!isRemote(src)) {
      return;
    }
    const isLink = /^\s*https?:/i.test(src) && !elt.closest('a');
    const linkElt = document.createElement(isLink ? 'a' : 'span');
    if (isLink) {
      linkElt.setAttribute('href', src);
    }
    linkElt.textContent = elt.getAttribute('alt') || src;
    elt.replaceWith(linkElt);
  });
  containerElt.querySelectorAll('style').forEach((elt) => {
    elt.textContent = localizeCss(elt.textContent);
  });
  containerElt.querySelectorAll('*').forEach((elt) => {
    const isLink = elt.tagName.toLowerCase() === 'a';
    Array.from(elt.attributes).forEach(({ name, value }) => {
      if (name === 'srcset' || name === 'imagesrcset') {
        elt.removeAttribute(name);
      } else if (name === 'style') {
        elt.setAttribute(name, localizeCss(value));
      } else if (cssAttributes.includes(name)) {
        if (isUnsafeCss(value)) {
          elt.removeAttribute(name);
        }
      } else if (['src', 'poster', 'data', 'background'].includes(name)
        || (!isLink && ['href', 'xlink:href'].includes(name))
      ) {
        if (isRemote(value)) {
          elt.removeAttribute(name);
        }
      }
    });
  });
};
