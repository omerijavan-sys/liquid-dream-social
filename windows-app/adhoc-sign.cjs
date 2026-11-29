// Apple Silicon Macs refuse to open apps with no signature at all. We have no paid Apple certificate, so give the
// app a free "ad-hoc" signature; people then open it once with right-click > Open.
const { execFileSync } = require('child_process');
const path = require('path');
exports.default = async function (context) {
  if (context.electronPlatformName !== 'darwin') return;
  if (/-temp$/.test(context.appOutDir)) return; // the per-chip halves of a universal app are merged first; sign only the result
  const app = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`);
  execFileSync('codesign', ['--force', '--deep', '--sign', '-', app], { stdio: 'inherit' });
};
