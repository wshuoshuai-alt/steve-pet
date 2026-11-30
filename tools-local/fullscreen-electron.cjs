const { app, BrowserWindow } = require('electron');

app.whenReady().then(() => {
  const win = new BrowserWindow({ fullscreen: true, frame: false, title: 'FULLSCREEN GAME TEST', backgroundColor: '#121820', alwaysOnTop: false, webPreferences: { sandbox: true } });
  win.loadURL('data:text/html,<body style="margin:0;background:%23121820;color:%23fff;font:32px Segoe UI"><p style="padding:60px">FULLSCREEN GAME TEST</p></body>');
  win.setTitle('FULLSCREEN GAME TEST');
  win.show();
  win.focus();
  setTimeout(() => app.quit(), 24000);
});
