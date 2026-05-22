import { contextBridge } from 'electron'

contextBridge.exposeInMainWorld('api', {
  test: () => 'hello world'
})
