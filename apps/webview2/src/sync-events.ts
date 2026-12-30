/** Presentation ACK is separate from the worker's verified challenge-solved event. */
export function forwardSyncEvent(
  message: { id: string; type: string; payload?: unknown },
  notify: (name: string, payload: unknown) => void,
  acknowledge: (message: unknown) => void,
): void {
  if (message.type === 'progress') notify('onSyncProgress', message.payload)
  if (message.type === 'challenge') {
    notify('onChallengeVisible', message.payload)
    notify('onSyncChallenge', message.payload)
    acknowledge({ id: message.id, type: 'result', payload: { confirmed: true }, timestamp: Date.now() })
  }
  if (message.type === 'challenge-solved') notify('onChallengeSolved', message.payload)
}
