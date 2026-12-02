const { app, BrowserWindow } = require('electron');
const path = require('node:path');
const { spawn } = require('node:child_process');

let mainWindow = null;
let serverProc = null;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1024,
    minHeight: 700,
    title: 'PolyCore Browser',
    backgroundColor: '#F4F6FA',
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
    },
  });

  mainWindow.loadURL('http://127.0.0.1:3000');
  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(() => {
  const appRoot = path.resolve(__dirname, '..');
  const env = { ...process.env, NODE_ENV: 'production' };
  serverProc = spawn(process.execPath, [path.join(appRoot, 'server.ts')], {
    cwd: appRoot,
    env,
    stdio: 'ignore',
  });

  setTimeout(createWindow, 1200);
});

app.on('window-all-closed', () => {
  if (serverProc) {
    serverProc.kill();
    serverProc = null;
  }
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
