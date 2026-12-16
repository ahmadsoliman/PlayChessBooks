// SPDX-License-Identifier: GPL-3.0-or-later
// node --experimental-strip-types supabase/functions/billing-webhook/signature.test.ts
import assert from 'node:assert/strict'
import { signForTest, verifyAny, verifyPaddleSignature } from './signature.ts'

const body = '{"event_id":"evt_1","event_type":"subscription.created"}'
const now = 1_765_800_000
const header = await signForTest(body, 'pdl_ntfset_secret', now)

assert.equal(await verifyPaddleSignature(body, header, 'pdl_ntfset_secret', now), true)
assert.equal(await verifyPaddleSignature(body + ' ', header, 'pdl_ntfset_secret', now), false)
assert.equal(await verifyPaddleSignature(body, header, 'another', now), false)
assert.equal(await verifyPaddleSignature(body, header, 'pdl_ntfset_secret', now + 301), false)
assert.equal(await verifyPaddleSignature(body, null, 'pdl_ntfset_secret', now), false)
assert.equal(await verifyPaddleSignature(body, header, '', now), false)
// Two h1 values during a secret rotation: either may match.
const rotated = `ts=${now};h1=00ff;${header.split(';')[1]}`
assert.equal(await verifyPaddleSignature(body, rotated, 'pdl_ntfset_secret', now), true)
// Sandbox and live destinations, each with its own key: either one is accepted.
assert.equal(await verifyAny(body, header, ['pdl_live', ' pdl_ntfset_secret'], now), true)
assert.equal(await verifyAny(body, header, ['pdl_live', ''], now), false)
assert.equal(await verifyAny(body, header, [''], now), false)
console.log('signature: all checks passed')
