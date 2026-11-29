const { app, BrowserWindow, shell, session, Menu } = require('electron');
const path = require('path');

const SITE = 'https://primegramx.co.ke';
// Sign-in (Google), the app itself and our backend stay inside the window; everything else opens in the browser.
const INSIDE = /^https:\/\/([a-z0-9-]+\.)*(primegramx\.co\.ke|supabase\.co|google\.com|gstatic\.com|googleapis\.com|googleusercontent\.com)(\/|$)/i;

if (!app.requestSingleInstanceLock()) app.quit();

let win;
function createWindow() {
  // present ourselves as plain Chrome: Google sign-in refuses windows that call themselves "Electron"
  const ua = session.defaultSession.getUserAgent().replace(/\s?Electron\/\S+/i, '').replace(/\s?primegram\/\S+/i, '');
  session.defaultSession.setUserAgent(ua);
  session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => cb(['media', 'notifications', 'clipboard-read', 'clipboard-sanitized-write', 'fullscreen', 'geolocation'].includes(permission)));

  win = new BrowserWindow({
    width: 1280, height: 860, minWidth: 420, minHeight: 600,
    backgroundColor: '#060914', autoHideMenuBar: true, title: 'Primegram',
    icon: path.join(__dirname, 'build', 'icon.png'),
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: true },
  });
  Menu.setApplicationMenu(null);

  win.loadURL(SITE);
  win.webContents.on('did-fail-load', (_e, code, _d, url, isMain) => {
    if (isMain && code !== -3 && url.startsWith('http')) win.loadFile(path.join(__dirname, 'offline.html'));
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (INSIDE.test(url)) return { action: 'allow' };
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (url.startsWith('file:') || INSIDE.test(url)) return;
    e.preventDefault();
    if (/^https?:/i.test(url)) shell.openExternal(url);
  });
}

app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.whenReady().then(createWindow);
app.on('window-all-closed', () => app.quit());
