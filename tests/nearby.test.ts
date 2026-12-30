import { test } from 'node:test'
import assert from 'node:assert/strict'
import { useTempUserData } from './helpers'

useTempUserData()
const { store } = require('../src/main/store') as typeof import('../src/main/store')

test('por perto: fica Online, sai ao ir para Ausente, tem config padrão', () => {
  store.setNearby(false)
  assert.equal(store.get().general.nearby.repeatSec, 60)
  store.setNearby(true)
  assert.equal(store.get().status, 'on')
  assert.ok(store.get().nearbySince > 0)
  store.setStatus('off')
  assert.equal(store.get().nearbySince, 0)
  store.setNearby(true)
  assert.equal(store.get().status, 'on')
  store.setNearby(false)
  assert.equal(store.get().nearbySince, 0)
})
