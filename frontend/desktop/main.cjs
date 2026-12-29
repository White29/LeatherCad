const {app, BrowserWindow, dialog, ipcMain, protocol, net, shell} = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');
const {randomUUID} = require('node:crypto');
const {pathToFileURL} = require('node:url');

protocol.registerSchemesAsPrivileged([
  {scheme: 'leathercad', privileges: {standard: true, secure: true, supportFetchAPI: true}}
]);

let currentPath = null;
let pendingOpen = null;
let mainWindow;
let closeHandlerReady = false;
let closeApproved = false;
let recentProjects;
let recentWrites = Promise.resolve();

function recentFile() {
  const directory = app.isPackaged ? path.dirname(process.execPath) : app.getPath('userData');
  return path.join(directory, 'recent_projects.json');
}

async function loadRecent() {
  if (recentProjects) return recentProjects;
  try {
    const data = JSON.parse(await fs.readFile(recentFile(), 'utf8'));
    recentProjects = Array.isArray(data) ? [...new Set(data.filter(item => typeof item === 'string'))] : [];
  } catch (error) {
    console.warn('Не удалось прочитать список недавних проектов', error);
    recentProjects = [];
  }
  return recentProjects;
}

async function rememberProject(filePath) {
  const projects = await loadRecent();
  recentProjects = [filePath, ...projects.filter(item => item !== filePath)];
  const contents = JSON.stringify(recentProjects, null, 2);
  recentWrites = recentWrites.then(async () => {
    await fs.mkdir(path.dirname(recentFile()), {recursive: true});
    await fs.writeFile(recentFile(), contents, 'utf8');
  }).catch(error => console.error('Не удалось сохранить список недавних проектов', error));
  await recentWrites;
}

async function readProject(filePath) {
  const text = await fs.readFile(filePath, 'utf8');
  const token = randomUUID();
  pendingOpen = {token, filePath};
  return {token, name: path.basename(filePath), text};
}

function registerFileCommands() {
  ipcMain.on('window:close-handler-ready', () => { closeHandlerReady = true; });
  ipcMain.on('window:approve-close', () => {
    closeApproved = true;
    mainWindow?.close();
  });
  ipcMain.handle('document:open', async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
      properties: ['openFile'],
      filters: [{name: 'LeatherCad', extensions: ['lcad', 'leathercad']}, {name: 'Все файлы', extensions: ['*']}]
    });
    if (result.canceled) return null;
    return readProject(result.filePaths[0]);
  });
  ipcMain.handle('document:recent', async () => {
    return Promise.all((await loadRecent()).map(async filePath => {
      const file = {id: filePath, name: path.basename(filePath), path: filePath};
      try {
        const stat = await fs.stat(filePath);
        return {...file, modifiedAt: stat.mtimeMs, size: stat.size, available: stat.isFile()};
      } catch {
        return {...file, available: false};
      }
    }));
  });
  ipcMain.handle('document:reveal-recent', async (_event, id) => {
    const projects = await loadRecent();
    if (typeof id !== 'string' || !projects.includes(id) || !path.isAbsolute(id)) return false;
    try {
      if (!(await fs.stat(id)).isFile()) return false;
    } catch {
      return false;
    }
    shell.showItemInFolder(id);
    return true;
  });
  ipcMain.handle('document:open-recent', async (_event, id) => {
    const projects = await loadRecent();
    if (typeof id !== 'string' || !projects.includes(id)) throw new Error('Проект отсутствует в списке');
    return readProject(id);
  });
  ipcMain.handle('document:accept-open', async (_event, token) => {
    if (!pendingOpen || pendingOpen.token !== token) throw new Error('Файл открытия устарел');
    currentPath = pendingOpen.filePath;
    pendingOpen = null;
    await rememberProject(currentPath);
  });
  ipcMain.handle('document:create-project', async (_event, name, text) => {
    if (typeof name !== 'string' || typeof text !== 'string' ||
      !name.trim() || name.length > 80 || name !== name.trim() ||
      /[<>:"/\\|?*\x00-\x1f]/.test(name) || /[. ]$/.test(name) ||
      /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i.test(name)) {
      throw new Error('Недопустимое имя проекта');
    }
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Выберите папку для нового проекта', properties: ['openDirectory', 'createDirectory']
    });
    if (result.canceled || !result.filePaths.length) return null;
    const directory = path.join(result.filePaths[0],name);
    const destination = path.join(directory,name+'.lcad');
    await fs.mkdir(directory);
    try {
      await fs.writeFile(destination,text,{encoding:'utf8',flag:'wx'});
    } catch (error) {
      // Only remove the newly created empty directory. Never overwrite an existing project.
      await fs.rmdir(directory).catch(()=>{});
      throw error;
    }
    currentPath=destination; pendingOpen=null;
    await rememberProject(destination);
    return {name:path.basename(destination)};
  });
  ipcMain.handle('document:reset', () => {
    currentPath = null;
    pendingOpen = null;
  });
  ipcMain.handle('document:save', async (_event, text, saveAs) => {
    if (typeof text !== 'string' || typeof saveAs !== 'boolean') throw new Error('Некорректные данные сохранения');
    let destination = currentPath;
    if (!destination || saveAs) {
      const result = await dialog.showSaveDialog(mainWindow, {
        defaultPath: destination || 'Проект.lcad',
        filters: [{name: 'LeatherCad', extensions: ['lcad']}]
      });
      if (result.canceled || !result.filePath) return null;
      destination = result.filePath;
    }
    await fs.writeFile(destination, text, 'utf8');
    currentPath = destination;
    await rememberProject(destination);
    return {name: path.basename(destination)};
  });
}

function createWindow() {
  closeHandlerReady = false;
  closeApproved = false;
  mainWindow = new BrowserWindow({
    icon: app.isPackaged
      ? path.join(process.resourcesPath, 'LeatherCad.ico')
      : path.resolve(__dirname, '..', '..', 'LeatherCAD-app.ico'),
    width: 1400,
    height: 900,
    fullscreen: true,
    autoHideMenuBar: true,
    minWidth: 760,
    minHeight: 500,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  mainWindow.setMenu(null);
  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (input.key !== 'F11' || input.control || input.alt || input.shift || input.meta) return;
    event.preventDefault();
    if (input.type === 'keyDown' && !input.isAutoRepeat) {
      mainWindow.setFullScreen(!mainWindow.isFullScreen());
    }
  });
  mainWindow.webContents.setWindowOpenHandler(() => ({action: 'deny'}));
  mainWindow.webContents.on('render-process-gone', () => { closeHandlerReady = false; });
  mainWindow.webContents.on('will-navigate', event => event.preventDefault());
  mainWindow.on('close', event => {
    if (closeApproved || !closeHandlerReady) return;
    event.preventDefault();
    mainWindow.webContents.send('window:close-request');
  });
  mainWindow.loadURL('leathercad://app/')
    .catch(error => console.error('Не удалось открыть интерфейс', error));
}

app.whenReady().then(() => {
  if (process.platform === 'win32') app.setAppUserModelId('org.leathercad.editor');
  const root = path.resolve(__dirname, '..', 'dist', 'leathercad', 'browser');
  protocol.handle('leathercad', request => {
    const url = new URL(request.url);
    const relative = decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname);
    const file = path.resolve(root, '.' + relative);
    if (url.hostname !== 'app' || !file.startsWith(root + path.sep)) {
      return new Response('Forbidden', {status: 403});
    }
    return net.fetch(pathToFileURL(file).toString());
  });
  registerFileCommands();
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
}).catch(error => {
  console.error('Не удалось запустить приложение', error);
  app.quit();
});
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
