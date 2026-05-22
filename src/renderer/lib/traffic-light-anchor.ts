export interface TrafficLightPosition {
  x: number
  y: number
}

const SIDEBAR_TOGGLE_X_OFFSET = 72
const SIDEBAR_TOGGLE_Y_OFFSET = -6
const FULLSCREEN_SIDEBAR_TOGGLE_LEFT = 12
const FULLSCREEN_SIDEBAR_TOGGLE_TOP = 8

export const DEFAULT_TRAFFIC_LIGHT_POSITION: TrafficLightPosition = { x: 16, y: 18 }

export function getSidebarToggleAnchor(
  isFullscreen: boolean,
  trafficLights: TrafficLightPosition
): { left: number; top: number } {
  if (isFullscreen) {
    return {
      left: FULLSCREEN_SIDEBAR_TOGGLE_LEFT,
      top: FULLSCREEN_SIDEBAR_TOGGLE_TOP,
    }
  }

  return {
    left: trafficLights.x + SIDEBAR_TOGGLE_X_OFFSET,
    top: trafficLights.y + SIDEBAR_TOGGLE_Y_OFFSET,
  }
}
