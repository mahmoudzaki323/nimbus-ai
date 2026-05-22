const electron = require('electron')

console.log('electron:', typeof electron)
console.log('electron keys:', Object.keys(electron).slice(0, 20))
console.log('electron.app:', electron.app)

if (electron.app) {
  const gotTheLock = electron.app.requestSingleInstanceLock()

  if (!gotTheLock) {
    electron.app.quit()
  } else {
    electron.app.whenReady().then(() => {
      console.log('App is ready!')
      const win = new electron.BrowserWindow({ width: 800, height: 600 })
      win.loadURL('https://www.anthropic.com')

      setTimeout(() => {
        electron.app.quit()
      }, 2000)
    })
  }
}
