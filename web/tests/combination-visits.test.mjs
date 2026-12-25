import test from 'node:test'
import assert from 'node:assert/strict'
import {
  combinationVisitsKey,
  readCombinationVisits,
  recentCombinations,
  rememberCombinationVisit,
} from '../shared/combination-visits.mjs'

function storage() {
  const values = new Map()
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  }
}

test('组合使用记录按资料库隔离并忽略损坏内容', () => {
  const store = storage()
  const a = combinationVisitsKey('library-a')
  const b = combinationVisitsKey('library-b')
  rememberCombinationVisit(a, [], 'one', 10, store)
  rememberCombinationVisit(b, [], 'two', 20, store)
  assert.deepEqual(readCombinationVisits(a, store), [{ id: 'one', time: 10 }])
  assert.deepEqual(readCombinationVisits(b, store), [{ id: 'two', time: 20 }])
  store.setItem(a, JSON.stringify([{ id: '', time: 1 }, { id: 'bad', time: 'x' }, null]))
  assert.deepEqual(readCombinationVisits(a, store), [])
  store.setItem(a, '{broken')
  assert.deepEqual(readCombinationVisits(a, store), [])
})

test('再次使用组合会移到最前并保留其他记录顺序', () => {
  const store = storage()
  const key = combinationVisitsKey('library')
  let visits = rememberCombinationVisit(key, [], 'one', 10, store)
  visits = rememberCombinationVisit(key, visits, 'two', 20, store)
  visits = rememberCombinationVisit(key, visits, 'one', 30, store)
  assert.deepEqual(visits, [
    { id: 'one', time: 30 },
    { id: 'two', time: 20 },
  ])
  assert.deepEqual(readCombinationVisits(key, store), visits)
})

test('最近组合只派生仍然有效的定义', () => {
  const one = { id: 'one', name: '组合一' }
  const two = { id: 'two', name: '组合二' }
  const visits = [
    { id: 'missing', time: 30 },
    { id: 'two', time: 20 },
    { id: 'one', time: 10 },
  ]
  assert.deepEqual(recentCombinations(visits, [one, two]), [two, one])
})

test('存储不可读写时仍返回当前会话的新顺序', () => {
  const unavailable = {
    getItem() {
      throw Error('disabled')
    },
    setItem() {
      throw Error('disabled')
    },
  }
  const key = combinationVisitsKey('library')
  assert.deepEqual(readCombinationVisits(key, unavailable), [])
  let visits = rememberCombinationVisit(key, [], 'one', 10, unavailable)
  visits = rememberCombinationVisit(key, visits, 'two', 20, unavailable)
  assert.deepEqual(visits, [
    { id: 'two', time: 20 },
    { id: 'one', time: 10 },
  ])
})
