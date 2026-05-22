import { useCallback, useEffect, useState } from 'react'
import {
  DEFAULT_TRAFFIC_LIGHT_POSITION,
  type TrafficLightPosition,
} from '@/renderer/lib/traffic-light-anchor'

const MIN_TRAFFIC_LIGHT_X = 8
const MAX_TRAFFIC_LIGHT_X = 40
const MIN_TRAFFIC_LIGHT_Y = 8
const MAX_TRAFFIC_LIGHT_Y = 34

function isLikelyTrafficLightPosition(position: TrafficLightPosition): boolean {
  return (
    position.x >= MIN_TRAFFIC_LIGHT_X &&
    position.x <= MAX_TRAFFIC_LIGHT_X &&
    position.y >= MIN_TRAFFIC_LIGHT_Y &&
    position.y <= MAX_TRAFFIC_LIGHT_Y
  )
}

export function useTrafficLightPosition(): TrafficLightPosition {
  const [trafficLightPosition, setTrafficLightPosition] = useState<TrafficLightPosition>(
    DEFAULT_TRAFFIC_LIGHT_POSITION
  )

  const refreshTrafficLightPosition = useCallback(async () => {
    if (!window.api?.window?.getTrafficLightPosition) {
      return
    }

    try {
      const position = await window.api.window.getTrafficLightPosition()
      if (
        position &&
        typeof position.x === 'number' &&
        typeof position.y === 'number' &&
        isLikelyTrafficLightPosition(position)
      ) {
        setTrafficLightPosition(position)
      }
    } catch {
      // Keep the last known position if IPC fails.
    }
  }, [])

  useEffect(() => {
    void refreshTrafficLightPosition()
    let colorSchemeRefreshTimer: number | undefined

    const handleResize = () => {
      void refreshTrafficLightPosition()
    }

    window.addEventListener('resize', handleResize)

    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)')
    const handleColorSchemeChange = () => {
      void refreshTrafficLightPosition()
      window.clearTimeout(colorSchemeRefreshTimer)
      colorSchemeRefreshTimer = window.setTimeout(() => {
        void refreshTrafficLightPosition()
      }, 120)
    }

    if (typeof mediaQuery.addEventListener === 'function') {
      mediaQuery.addEventListener('change', handleColorSchemeChange)
    } else if (typeof mediaQuery.addListener === 'function') {
      mediaQuery.addListener(handleColorSchemeChange)
    }

    return () => {
      window.removeEventListener('resize', handleResize)
      window.clearTimeout(colorSchemeRefreshTimer)
      if (typeof mediaQuery.removeEventListener === 'function') {
        mediaQuery.removeEventListener('change', handleColorSchemeChange)
      } else if (typeof mediaQuery.removeListener === 'function') {
        mediaQuery.removeListener(handleColorSchemeChange)
      }
    }
  }, [refreshTrafficLightPosition])

  return trafficLightPosition
}
