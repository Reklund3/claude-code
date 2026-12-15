import type { ClientModule } from 'claude-code'

const UsageMotion: ClientModule<string, boolean> = (label, surface) => {
  const mayAnimate = surface.isWindowFocused && !surface.isMotionReduced
  if (surface.state !== mayAnimate) {
    surface.setState(mayAnimate)
    surface.post({ mayAnimate })
  }

  const { Text } = surface.elements
  return <Text dimColor>{label}</Text>
}

export default UsageMotion
