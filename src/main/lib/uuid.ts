/**
 * UUID helper with lazy loading to support ESM
 */

let uuidModule: any = null

async function loadUUID() {
  if (!uuidModule) {
    uuidModule = await import('uuid')
  }
  return uuidModule
}

export async function generateUUID(): Promise<string> {
  const { v4 } = await loadUUID()
  return v4()
}
