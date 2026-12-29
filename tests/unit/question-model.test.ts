import test from 'node:test'
import assert from 'node:assert/strict'
import { load } from '../helpers/loader.ts'

test('Question search preserves original indices and looks beyond the excerpt', () => {
  const { matchingQuestions } = load('./navigation/question-rows')
  const rows = [{ question: '2' }, { question: 'x'.repeat(230) + 'Keyword' }]
  assert.deepEqual(matchingQuestions(rows, 'keyword'), [1])
  assert.deepEqual(matchingQuestions(rows, '02'), [1])
  for (const query of ['0', '3', '9'.repeat(500)]) assert.deepEqual(matchingQuestions(rows, query), [])
})

test('A partial live turn retains the previous answer and all known scroll anchors', () => {
  const { mergeQuestions } = load('./navigation/question-model')
  const old = { id: 'q', question: 'Q', answer: 'A', ids: ['q', 'a'] }
  const [merged] = mergeQuestions([old], [{ ...old, ids: ['q'], answer: '' }])
  assert.deepEqual(merged, old)
  assert.notEqual(merged, old)
})

test('Northwest resizing preserves the opposite corner at minimum dimensions', () => {
  const { adjust, PANEL } = load('./navigation/question-panel-layout')
  const rect = { left: 40, top: 50, width: 400, height: 280 }
  const result = adjust(rect, 'nw', 800, 800, 1200, 800)
  assert.deepEqual([result.width, result.height], [PANEL.minWidth, PANEL.minHeight])
  assert.deepEqual([result.left + result.width, result.top + result.height], [440, 330])
})
