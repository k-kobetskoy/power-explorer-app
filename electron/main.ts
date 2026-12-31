import { app, BrowserWindow, dialog, Menu, session } from 'electron';
import { autoUpdater, AppUpdater } from 'electron-updater';
import * as path from 'path';
import * as url from 'url';
import * as fs from 'fs';
import { APP_ENTRY_URL, APP_PROTOCOL, registerAppScheme, serveAppScheme } from './app-protocol';
import IpcChannels from '../shared/ipc-channels';
import { applicationMenuRolesFor, updateModeFor } from '../shared/desktop-platform';
import type { RendererEvent } from '../shared/bridge';
import AuthHandler from './auth-handler';
import { openExternalLink } from './external-links';
import { handleTrusted, isAppPage, trustAppPage } from './trusted-ipc';
import { registerWindowShortcuts } from './window-shortcuts';
import { log, describeError } from './log';
import { installE2eRequestGuard, isE2eMode, prepareE2eMode } from './e2e-mode';
import { SharedLink, parseSharedDeepLink } from '../shared/share-link';

// Log only. A plain 'uncaughtException' listener would replace Electron's error box, so the monitor is used.
// Electron 45 does not call the monitor for a rejection, and a rejection listener keeps the default of staying alive.
process.on('uncaughtExceptionMonitor', (error, origin) => log.error('MAIN', `Uncaught exception (${origin})`, describeError(error)));
process.on('unhandledRejection', reason => log.error('MAIN', 'Unhandled promise rejection', describeError(reason)));

// Test mode: its own profile and a request guard. Must run before anything reads a path of the app
prepareE2eMode();

// Get application info from package.json
const APP_NAME = "Power Explorer";

// The dev server URL is honoured only when running unpackaged
const devServerUrl = app.isPackaged ? undefined : process.env.ELECTRON_START_URL;

// On macOS the app is ad-hoc signed and cannot install an update: it only reports that a new version exists
const manualUpdates = updateModeFor(process.platform) === 'manual';
autoUpdater.autoInstallOnAppQuit = !manualUpdates;
autoUpdater.autoDownload = !manualUpdates;

// Set application name
app.name = APP_NAME;

let mainWindow: BrowserWindow | null = null;

function sendUpdateEvent(channel: RendererEvent, ...args: unknown[]): void {
  mainWindow?.webContents.send(channel, ...args);
}
let authHandler: AuthHandler | null = null;
let updateDownloaded = false;
// Share links the window has not taken yet: it may still be loading, or not exist
const sharedLinks: SharedLink[] = [];
const MAX_WAITING_LINKS = 10;

// With autoDownload the check starts a download that can fail on its own, for example when the
// network drops. The 'error' listener reports it to the renderer; the promise still needs a handler
async function checkForUpdates(): Promise<{ version: string } | null> {
  const result = await autoUpdater.checkForUpdates();
  result?.downloadPromise?.catch(err => log.error('MAIN', 'Error downloading update', describeError(err)));
  return result?.isUpdateAvailable ? { version: result.updateInfo.version } : null;
}

trustAppPage(devServerUrl);
registerAppScheme();

// Request single instance lock for Windows/Linux
const gotTheLock = app.requestSingleInstanceLock();

if (!gotTheLock) {
  // If we couldn't get the lock, quit the app (prevents multiple instances)
  app.quit();
} else {
  // This event will be emitted when a second instance is launched with arguments
  app.on('second-instance', (event, commandLine, workingDirectory) => {
    
    // Someone tried to run a second instance, we should focus our window
    if (mainWindow) {
      if (mainWindow.isMinimized()) {
        mainWindow.restore();
      }
      mainWindow.focus();
    }

    // Check for deep link URLs in command line arguments
    const deepLinkUrl = commandLine.find(arg => arg.startsWith(`${APP_PROTOCOL}://`));
    if (deepLinkUrl) {
      handleDeepLink(deepLinkUrl);
    }
  });
  
  function createWindow(): void {
    
    // Get full path to preload script
    const preloadPath = path.join(__dirname, 'preload.js');
    
    // Create the browser window
    mainWindow = new BrowserWindow({
      width: 1600,
      height: 1000,
      title: APP_NAME,
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
        preload: preloadPath,
        sandbox: true,
        webSecurity: true
      }
    });

    // In development, use the dev server URL
    // In production, load the build through the app scheme
    if (devServerUrl) {
      mainWindow.loadURL(devServerUrl);
    } else {
      // The failed load of a closing window is reported before the window counts as destroyed
      let isClosing = false;
      mainWindow.once('close', () => isClosing = true);

      mainWindow.loadURL(APP_ENTRY_URL).catch(err => {
        // A reload during the first load, or closing the window, is not a failure
        if (err.code === 'ERR_ABORTED' || isClosing) return;
        log.error('MAIN', 'Error loading the application', describeError(err));
        dialog.showErrorBox(
          'Error Loading App',
          `Failed to load the application. Please check the logs for details.`
        );
      });
    }

    // The application menu has no zoom or reload, so the window handles those shortcuts itself
    registerWindowShortcuts(mainWindow);

    // Open DevTools in development
    if (!app.isPackaged && !isE2eMode()) {
      mainWindow.webContents.openDevTools();
    }

    // Handle external links - open in default browser
    mainWindow.webContents.setWindowOpenHandler(({ url }) => {
      // Open URLs in the user's browser
      openExternalLink(url);
      return { action: 'deny' };
    });

    // Initialize authentication handler once; a re-created window reuses it
    if (authHandler) {
      authHandler.setMainWindow(mainWindow);
    } else {
      authHandler = new AuthHandler(mainWindow);
    }

    mainWindow.on('closed', function () {
      mainWindow = null;
    });
  }

  // Handle deeplink activation - platform specific
  function handleDeepLink(deepLink: string) {
    
    if (!deepLink || !deepLink.startsWith(`${APP_PROTOCOL}://`)) {
      return;
    }
    
    try {
      // Parse the deep link URL
      const parsedUrl = new URL(deepLink);
      const origin = parsedUrl.hostname;
      
      if (origin === 'auth') {
        // Bring the window to the front after the browser sign-in page returns here
        bringToFront();
      } else if (origin === 'q') {
        openSharedLink(deepLink);
      }
    } catch (error) {
      log.error('MAIN', 'Error handling deep link', describeError(error));
    }
  }

  function bringToFront(): void {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) {
        mainWindow.restore();
      }
      mainWindow.focus();
      mainWindow.moveTop();
    }
  }

  // The link is never logged: it holds the key. The window loads and opens the query itself
  function openSharedLink(deepLink: string): void {
    const link = parseSharedDeepLink(deepLink, APP_PROTOCOL);
    if (!link) {
      log.warn('MAIN', 'Ignored a share link that is not complete');
      return;
    }
    sharedLinks.push(link);
    sharedLinks.splice(0, sharedLinks.length - MAX_WAITING_LINKS);

    if (mainWindow && !mainWindow.isDestroyed()) {
      bringToFront();
      // A window that is still loading does not hear this. It takes the links once it can open one
      sendUpdateEvent('shared-link');
    } else if (app.isReady()) {
      // macOS: the app runs on without a window
      createWindow();
    }
  }

  // Set up protocol handler for Windows - for when app is not running.
  // The test mode leaves the registration of the installed app alone
  if (!isE2eMode()) {
    if (process.defaultApp) {
      // Development mode in Electron - use command line arguments
      if (process.argv.length >= 2) {
        app.setAsDefaultProtocolClient(APP_PROTOCOL, process.execPath, [path.resolve(process.argv[1])]);
      }
    } else {
      // Production mode - standard registration
      app.setAsDefaultProtocolClient(APP_PROTOCOL);
    }
  }

  // Set the app user model ID to make protocol links work with the right app name
  app.setAppUserModelId(APP_NAME);

  // macOS specific - handle 'open-url' event
  app.on('open-url', (event, url) => {
    event.preventDefault();
    handleDeepLink(url);
  });

  app.on('ready', () => {
    installE2eRequestGuard(session.defaultSession);

    // Earlier versions left Dataverse answers in the HTTP cache on disk. The window does not wait for this
    session.defaultSession.clearCache()
      .catch(error => log.error('MAIN', 'Error clearing the HTTP cache', describeError(error)));

    // The app has its own menu in the toolbar. Only macOS keeps a minimal one: without an Edit menu Cmd+C and Cmd+V do nothing
    const menuRoles = applicationMenuRolesFor(process.platform);
    Menu.setApplicationMenu(menuRoles ? Menu.buildFromTemplate(menuRoles.map(role => ({ role }))) : null);
    
    // Set up custom protocol before creating window
    if (!devServerUrl) {
      const distPath = path.join(__dirname, '..', '..', 'dist', 'power-explorer');
      if (!fs.existsSync(path.join(distPath, 'index.html'))) {
        dialog.showErrorBox(
          'Build Folder Not Found',
          `Could not find the Angular build. Please ensure the application is properly built.`
        );
        app.quit();
        return;
      }
      serveAppScheme(distPath);
    }

    // Stops the dictionary download from Google. `spellcheck: false` and `setSpellCheckerEnabled(false)` do not
    session.defaultSession.setSpellCheckerLanguages([]);

    createWindow();
    
    // Check if we launched with a deep link from Windows/Linux
    if (process.platform !== 'darwin') {
      const deepLinkUrl = process.argv.find(arg => arg.startsWith(`${APP_PROTOCOL}://`));
      if (deepLinkUrl) {
        handleDeepLink(deepLinkUrl);
      }
    }
    
    // Setup auto-update event listeners. The renderer starts the first check once it listens
    autoUpdater.on('update-available', (info) => {
      if (mainWindow) {
        sendUpdateEvent('update-available', info);
      }
    });

    autoUpdater.on('update-not-available', (info) => {
      if (mainWindow) {
        sendUpdateEvent('update-not-available', info);
      }
    });

    autoUpdater.on('error', (err) => {
      if (mainWindow) {
        sendUpdateEvent('update-error', err.message);
      }
    });

    // Since we're using silent updates, we can remove these event listeners if not needed
    // But keeping them in case you want to add progress indicators later
    autoUpdater.on('download-progress', (progressObj) => {
      if (mainWindow) {
        sendUpdateEvent('update-progress', progressObj);
      }
    });

    autoUpdater.on('update-downloaded', (info) => {
      updateDownloaded = true;
      if (mainWindow) {
        sendUpdateEvent('update-downloaded', info);
      }
    });
  });

  app.on('window-all-closed', function () {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });

  app.on('activate', function () {
    if (mainWindow === null) {
      createWindow();
    }
  });

  handleTrusted(IpcChannels.SHARED_LINKS_TAKE, () => sharedLinks.splice(0));

  // Add IPC handler for opening external links
  handleTrusted(IpcChannels.OPEN_EXTERNAL, async (_, url: string) => {
    return openExternalLink(url);
  });

  // Prevent default browser behavior
  app.on('web-contents-created', (event, contents) => {
    contents.on('will-navigate', (event) => {
      const navigationUrl = event.url;
      // The window stays on the app's own pages; anything else goes to the browser
      if (!isAppPage(navigationUrl)) {
        event.preventDefault();
        openExternalLink(navigationUrl);
      }
    });
  });

  // Add IPC handlers for autoupdater
  handleTrusted(IpcChannels.UPDATE_CHECK, async () => {
    try {
      return await checkForUpdates();
    } catch (error) {
      log.error('MAIN', 'Error checking for updates', describeError(error));
      return { error: error instanceof Error ? error.message : String(error) };
    }
  });

  handleTrusted(IpcChannels.UPDATE_DOWNLOAD, async () => {
    if (manualUpdates) {
      return { error: 'Updates are not installed automatically on this system' };
    }
    try {
      return await autoUpdater.downloadUpdate();
    } catch (error) {
      log.error('MAIN', 'Error downloading update', describeError(error));
      return { error: error instanceof Error ? error.message : String(error) };
    }
  });

  handleTrusted(IpcChannels.UPDATE_QUIT_INSTALL, () => {
    if (!updateDownloaded) {
      log.warn('MAIN', 'No downloaded update to install');
      return;
    }
    autoUpdater.quitAndInstall(true, true);
  });

  // Setup periodic update checks (every 6 hours)
  const SIX_HOURS = 6 * 60 * 60 * 1000;
  setInterval(() => {
    checkForUpdates().catch(err => {
      log.error('MAIN', 'Error during scheduled update check', describeError(err));
    });
  }, SIX_HOURS);
} 