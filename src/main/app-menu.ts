import { app, Menu, type MenuItemConstructorOptions } from 'electron'
import { getMainWindow, showMainWindow } from './window-manager'

function toggleSidebarFromMenu(): void {
  const existing = getMainWindow()
  if (!existing || existing.isDestroyed()) {
    showMainWindow()
  }

  const target = getMainWindow()
  if (target && !target.isDestroyed()) {
    target.webContents.send('sidebar:toggle')
  }
}

export function setupAppMenu(): void {
  const viewSubmenu: MenuItemConstructorOptions[] = [
    {
      label: 'Toggle Sidebar',
      accelerator: 'CommandOrControl+B',
      click: () => toggleSidebarFromMenu()
    },
    ...(!app.isPackaged
      ? ([
          { type: 'separator' },
          { role: 'reload' },
          { role: 'forceReload' },
          { role: 'toggleDevTools' },
          { type: 'separator' }
        ] as MenuItemConstructorOptions[])
      : [{ type: 'separator' } as MenuItemConstructorOptions]),
    { role: 'resetZoom' },
    { role: 'zoomIn' },
    { role: 'zoomOut' },
    { type: 'separator' },
    { role: 'togglefullscreen' }
  ]

  const template: MenuItemConstructorOptions[] =
    process.platform === 'darwin'
      ? [
          {
            label: app.name,
            submenu: [
              { role: 'about' },
              { type: 'separator' },
              { role: 'services' },
              { type: 'separator' },
              { role: 'hide' },
              { role: 'hideOthers' },
              { role: 'unhide' },
              { type: 'separator' },
              { role: 'quit' }
            ]
          },
          {
            label: 'File',
            submenu: [{ role: 'close' }]
          },
          {
            label: 'Edit',
            submenu: [
              { role: 'undo' },
              { role: 'redo' },
              { type: 'separator' },
              { role: 'cut' },
              { role: 'copy' },
              { role: 'paste' },
              { role: 'selectAll' }
            ]
          },
          {
            label: 'View',
            submenu: viewSubmenu
          },
          {
            label: 'Window',
            submenu: [{ role: 'minimize' }, { role: 'zoom' }, { type: 'separator' }, { role: 'front' }]
          },
          {
            label: 'Help',
            submenu: []
          }
        ]
      : [
          {
            label: 'File',
            submenu: [{ role: 'quit' }]
          },
          {
            label: 'Edit',
            submenu: [
              { role: 'undo' },
              { role: 'redo' },
              { type: 'separator' },
              { role: 'cut' },
              { role: 'copy' },
              { role: 'paste' },
              { role: 'selectAll' }
            ]
          },
          {
            label: 'View',
            submenu: viewSubmenu
          },
          {
            label: 'Window',
            submenu: [{ role: 'minimize' }, { role: 'close' }]
          },
          {
            label: 'Help',
            submenu: []
          }
        ]

  const menu = Menu.buildFromTemplate(template)
  Menu.setApplicationMenu(menu)
}
