const { app, BrowserWindow } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const http = require('node:http');
const { spawn } = require('node:child_process');

let mainWindow = null;
let serverProc = null;

function waitForServer(timeoutMs = 15000) {
  const started = Date.now();
  return new Promise((resolve) => {
    const ping = () => {
      const req = http.get('http://127.0.0.1:3000/api/health', (res) => {
        res.resume();
        if (res.statusCode === 200) {
          resolve(true);
        } else if (Date.now() - started < timeoutMs) {
          setTimeout(ping, 250);
        } else {
          resolve(false);
        }
      });
      req.on('error', () => {
        if (Date.now() - started < timeoutMs) {
          setTimeout(ping, 250);
        } else {
          resolve(false);
        }
      });
    };
    ping();
  });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1024,
    minHeight: 700,
    title: 'PolyCore Browser',
    backgroundColor: '#F4F6FA',
    autoHideMenuBar: true,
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

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    const appRoot = path.resolve(__dirname, '..');
    const compiledServer = path.join(appRoot, 'dist-server', 'server.mjs');
    const dataDir = path.join(app.getPath('userData'), 'data');
    fs.mkdirSync(dataDir, { recursive: true });

    const env = {
      ...process.env,
      ELECTRON_RUN_AS_NODE: '1',
      NODE_ENV: 'production',
      POLYCORE_DATA_DIR: dataDir,
    };

    const serverEntry = fs.existsSync(compiledServer)
      ? compiledServer
      : path.join(appRoot, 'server.ts');

    serverProc = spawn(process.execPath, [serverEntry], {
      cwd: appRoot,
      env,
      stdio: 'ignore',
    });

    await waitForServer();
    createWindow();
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
}
