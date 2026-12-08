// eslint:disable: no-require-imports no-var-requires
const { clipboard, ipcRenderer, webFrame } = require('electron/main');
const { Storage } = require('./ts/util/storage');

const url = require('url');

const config = url.parse(window.location.toString(), true).query;
const configAny = config;

let title = config.name;
if (config.environment !== 'production') {
  title += ` - ${config.environment}`;
}
if (config.appInstance) {
  title += ` - ${config.appInstance}`;
}


window.platform = process.platform;
window.getTitle = () => title;
window.getEnvironment = () => configAny.environment;
window.getAppInstance = () => configAny.appInstance;
window.getVersion = () => configAny.version;
window.isDev = () => config.environment === 'development';
window.getCommitHash = () => configAny.commitHash;
window.getNodeVersion = () => configAny.node_version;

window.bchatFeatureFlags = {
  useTestNet: Boolean(
    process.env.NODE_APP_INSTANCE && process.env.NODE_APP_INSTANCE.includes('mainnet')
  ),
};

window.versionInfo = {
  environment: window.getEnvironment(),
  version: window.getVersion(),
  commitHash: window.getCommitHash(),
  appInstance: window.getAppInstance(),
};

const ipc = ipcRenderer;
const localeMessages = ipc.sendSync('locale-data');

window.setAppLocale = locale => {
  ipc.sendSync('set-app-locale', locale);
};

window.getAppLocale = () => ipc.sendSync('get-app-locale');

window.updateZoomFactor = () => {
  // 80% is the default zoom until the user picks another one (keep in sync with ZoomingBchatSlider).
  // Intended (product decision, Dec 2026): the redesign is laid out for 80%, so existing users who
  // never picked a zoom get 80% too, and 15 less (65%) on screens 1440px wide or narrower.
  let zoomFactor = window.getSettingValue('zoom-factor-setting') || 80;
  
  if (window.screen.width <= 1440) {
    zoomFactor = zoomFactor - 15;
  }
  window.setZoomFactor(zoomFactor / 100);
};

window.setZoomFactor = number => {
  webFrame.setZoomFactor(number);
};

// Set the password for the database
window.setPassword = async (passPhrase, oldPhrase) =>
  new Promise((resolve, reject) => {
    ipc.once('set-password-response', (_event, error) => {
      if (error) {
        reject(error);
        return;
      }
      resolve(undefined);
      return;
    });
    ipc.send('set-password', passPhrase, oldPhrase);
  });

window.setStartInTray = async startInTray =>
  new Promise((resolve, reject) => {
    ipc.once('start-in-tray-on-start-response', (_event, error) => {
      if (error) {
        reject(error);
        return;
      }
      resolve();
      return;
    });
    ipc.send('start-in-tray-on-start', startInTray);
  });

window.getStartInTray = async () => {
  return new Promise(resolve => {
    ipc.once('get-start-in-tray-response', (_event, value) => {
      resolve(value);
    });
    ipc.send('get-start-in-tray');
  });
};

window.getOpengroupPruning = async () => {
  return new Promise(resolve => {
    ipc.once('get-opengroup-pruning-response', (_event, value) => {
      resolve(value);
    });
    ipc.send('get-opengroup-pruning');
  });
};

window.setOpengroupPruning = async opengroupPruning =>
  new Promise((resolve, reject) => {
    ipc.once('set-opengroup-pruning-response', (_event, error) => {
      if (error) {
        reject(error);
        return;
      }
      resolve();
      return;
    });
    ipc.send('set-opengroup-pruning', opengroupPruning);
  });

window._ = require('lodash');

// We never do these in our code, so we'll prevent it everywhere
window.open = () => null;
// eslint-disable-next-line no-eval, no-multi-assign
window.eval = global.eval = () => null;

window.setUnreadBadge = (count, overlayDataUrl) => {
  ipc.send('set-unread-badge', count, overlayDataUrl);
};

window.drawAttention = () => {
  // window.log.debug('draw attention');
  ipc.send('draw-attention');
};
window.showWindow = () => {
  window.log.info('show window');
  ipc.send('show-window');
};

window.setAutoHideMenuBar = autoHide => {
  ipc.send('set-auto-hide-menu-bar', autoHide);
};
window.setMenuBarVisibility = visibility => {
  ipc.send('set-menu-bar-visibility', visibility);
};

window.restart = () => {
  window.log.info('restart');
  ipc.send('restart');
};

window.closeAbout = () => {
  ipc.send('close-about');
};
window.readyForUpdates = () => {
  ipc.send('ready-for-updates');
};

ipc.on('get-theme-setting', () => {
  const theme = window.Events.getThemeSetting();
  ipc.send('get-success-theme-setting', theme);
});

window.getSettingValue = (settingID, comparisonValue = null) => {
  // Comparison value allows you to pull boolean values from any type.
  // Eg. window.getSettingValue('theme', 'light')
  // returns 'false' when the value is 'dark'.

  // We need to get specific settings from the main process
  if (settingID === 'media-permissions') {
    return window.getMediaPermissions();
  } else if (settingID === 'call-media-permissions') {
    return window.getCallMediaPermissions();
  } else if (settingID === 'auto-update') {
    return window.getAutoUpdateEnabled();
  }

  const settingVal = Storage.get(settingID);
  return comparisonValue ? !!settingVal === comparisonValue : settingVal;
};

window.setSettingValue = async (settingID, value) => {
  // For auto updating we need to pass the value to the main process
  if (settingID === 'auto-update') {
    window.setAutoUpdateEnabled(value);
    return;
  }

  await Storage.put(settingID, value);
};


window.getLocalValue = (localId) => {
  const bchatVal = Storage.get(localId);
  return bchatVal;
};
window.setLocalValue = async (localId, value) => {
  // For auto updating we need to pass the value to the main process
  await Storage.put(localId, value);
};

window.getMediaPermissions = () => ipc.sendSync('get-media-permissions');
window.setMediaPermissions = value => {
  ipc.send('set-media-permissions', !!value);
};

window.getCallMediaPermissions = () => ipc.sendSync('get-call-media-permissions');
window.setCallMediaPermissions = value => {
  ipc.send('set-call-media-permissions', !!value);
};

window.askForMediaAccess = () => {
  ipc.send('media-access');
};

// Auto update setting
window.getAutoUpdateEnabled = () => ipc.sendSync('get-auto-update-setting');
window.setAutoUpdateEnabled = value => {
  ipc.send('set-auto-update-setting', !!value);
};

ipc.on('get-ready-for-shutdown', async () => {
  const { shutdown } = window.Events || {};
  if (!shutdown) {
    window.log.error('preload shutdown handler: shutdown method not found');
    ipc.send('now-ready-for-shutdown');
    return;
  }

  try {
    await shutdown();
    ipc.send('now-ready-for-shutdown');
  } catch (error) {
    ipc.send('now-ready-for-shutdown', error && error.stack ? error.stack : error);
  }
});

// We pull these dependencies in now, from here, because they have Node.js dependencies

require('./ts/util/logging');

if (config.proxyUrl) {
  window.log.info('Using provided proxy url');
}
window.nodeSetImmediate = setImmediate;

const data = require('./ts/data/dataInit');
const { setupi18n } = require('./ts/util/i18n');
window.Signal = data.initData();

// Linux seems to periodically let the event loop stop, so this is a global workaround
setInterval(() => {
  window.nodeSetImmediate(() => { });
}, 1000);

window.React = require('react');
window.ReactDOM = require('react-dom');
window.clipboard = clipboard;

window.networkType = 'mainnet';
// window.networkType = 'testnet';
if (window.networkType == 'mainnet') {
  window.getSeedNodeList = () =>
    process.env.NODE_ENV == 'development'
      ? [
        'http://publicnode1.rpcnode.stream:29095',
        'http://publicnode2.rpcnode.stream:29095',
        'http://publicnode3.rpcnode.stream:29095',
        'http://publicnode4.rpcnode.stream:29095',
        // 'https://publicnode5.rpcnode.stream:443',
      ]
      : [
        'http://publicnode1.rpcnode.stream:29095',
        'http://publicnode2.rpcnode.stream:29095',
        'http://publicnode3.rpcnode.stream:29095',
        'http://publicnode4.rpcnode.stream:29095',
        // 'https://publicnode5.rpcnode.stream:443',
      ];

  const remotes = [

    {
      host: 'publicnode1.rpcnode.stream',
      port: '29095',
      active: 0,
      type: 'Remote',
    },
    {
      host: 'publicnode2.rpcnode.stream',
      port: '29095',
      active: 0,
      type: 'Remote',
    },
    {
      host: 'publicnode3.rpcnode.stream',
      port: '29095',
      active: 0,
      type: 'Remote',
    },
    {
      host: 'publicnode4.rpcnode.stream',
      port: '29095',
      active: 0,
      type: 'Remote',
    },
    {
      host: 'publicnode5.rpcnode.stream',
      port: '29095',
      active: 0,
      type: 'Remote',
    },
  ];
  window.currentDaemon = remotes[Math.floor(Math.random() * remotes.length)];
  window.deamon_list = remotes;
} else {
  window.getSeedNodeList = () =>
    process.env.NODE_ENV == 'development'
      ? ['http://149.102.156.174:19095']
      : ['http://149.102.156.174:19095'];

  const remotes = [
    {
      host: '149.102.156.174',
      port: '19095',
      active: 0,
      type: 'Remote',
    },
    {
      host: '149.102.156.174',
      port: '19095',
      active: 0,
      type: 'Remote',
    },
  ];
  window.currentDaemon = remotes[Math.floor(Math.random() * remotes.length)];
  window.deamon_list = remotes;
}

const { locale: localFromEnv } = config;
const localeFromApp = ipc.sendSync('get-app-locale');
const localeToUse = localeFromApp || localFromEnv || 'en';
window.i18n = setupi18n(localeToUse, localeMessages);

window.addEventListener('contextmenu', e => {
  const editable = e && e.target.closest('textarea, input, [contenteditable="true"]');
  const link = e && e.target.closest('a');
  const selection = Boolean(window && window.getSelection() && window.getSelection().toString());
  if (!editable && !selection && !link) {
    e.preventDefault();
  }
});


