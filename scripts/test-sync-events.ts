import assert from 'node:assert/strict'
import { forwardSyncEvent } from '../apps/webview2/src/sync-events'
const events: Array<{ name: string; payload: unknown }> = []
const replies: any[] = []
const notify = (name: string, payload: unknown) => events.push({ name, payload })
forwardSyncEvent({ id: 'captcha-1', type: 'challenge', payload: { url: 'https://quizlet.com/' } }, notify, reply => replies.push(reply))
assert.deepEqual(events.map(e => e.name), ['onChallengeVisible', 'onSyncChallenge'])
assert.equal(replies.length, 1)
assert.equal(replies[0].id, 'captcha-1')
assert.deepEqual(replies[0].payload, { confirmed: true })
assert.equal(events.some(e => e.name === 'onChallengeSolved'), false)
forwardSyncEvent({ id: 'verified', type: 'challenge-solved', payload: { type: 'solved' } }, notify, reply => replies.push(reply))
assert.equal(events.at(-1)?.name, 'onChallengeSolved')
assert.equal(replies.length, 1)
console.log('PASS: manual challenge presented and ACKed; solved only on verified worker event')
