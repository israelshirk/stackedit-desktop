// Tightens Info.plist, runs before the app is signed.
const { execFileSync } = require('node:child_process');
const path = require('node:path');

module.exports = async ({ appOutDir, packager, electronPlatformName }) => {
  if (electronPlatformName !== 'darwin') return;
  const plist = path.join(appOutDir, `${packager.appInfo.productFilename}.app`, 'Contents/Info.plist');
  const plutil = (...args) => execFileSync('/usr/bin/plutil', [...args, plist]);
  const content = JSON.parse(execFileSync('/usr/bin/plutil', ['-convert', 'json', '-o', '-', plist]));
  // The app never uses these devices: without a description macOS refuses the access
  Object.keys(content).filter(key => /^NS.*UsageDescription$/.test(key)).forEach(key => plutil('-remove', key));
  plutil('-replace', 'NSAppTransportSecurity', '-json', '{"NSAllowsArbitraryLoads":false}');
};
