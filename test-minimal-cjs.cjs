const { app, BrowserWindow } = require('electron')

console.log('app:', app)
console.log('app.requestSingleInstanceLock:', typeof app.requestSingleInstanceLock)

const gotTheLock = app.requestSingleInstanceLock()

if (!gotTheLock) {
  app.quit()
} else {
  app.whenReady().then(() => {
    console.log('App is ready!')
    const win = new BrowserWindow({ width: 800, height: 600 })
    win.loadURL('https://www.anthropic.com')
  })
}

setTimeout(() => {
  console.log('Quitting...')
  app.quit()
}, 3000)
