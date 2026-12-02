const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const [url, out] = process.argv.slice(-2);
app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const w = new BrowserWindow({ width: 1280, height: 800, show: false, webPreferences: { backgroundThrottling: false } });
  const run = (fn) => w.webContents.executeJavaScript(`document.fonts.ready.then(() => ${fn}())`);
  try {
    await w.loadURL(url);
    await run('benchOld'); await run('bench');                 // warm-up
    const old = await run('benchOld');
    const r = await run('bench');
    const functional = await run('functional');
    fs.writeFileSync(out, JSON.stringify({ ...r, old, functional }));
  } catch (e) { fs.writeFileSync(out, JSON.stringify({ error: e.message })); }
  app.quit();
});
