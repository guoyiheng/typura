import {
  getChapterProgress,
  hasProgressPosition,
  normalizeProgressItem,
  normalizeProgressMap,
  withChapterProgress,
} from '../src/utils/learnProgress.ts'
import assert from 'node:assert/strict'
import test from 'node:test'

test('各章节的进度独立保存，跳着学不会把中间章节算成完成', () => {
  const progress = withChapterProgress(undefined, 4, 10)
  assert.equal(getChapterProgress(progress, 4), 10)
  assert.equal(getChapterProgress(progress, 0), 0)
  assert.equal(getChapterProgress(progress, 7), 0)
})

test('每章记录自己的位置，最近章节指向最后一次学习的位置', () => {
  let progress = withChapterProgress(undefined, 4, 100)
  progress = withChapterProgress(progress, 7, 8)

  assert.deepEqual(progress.chapters, { '4': 100, '7': 8 })
  assert.equal(progress.chapter, 7)
  assert.equal(progress.index, 8)
  assert.equal(getChapterProgress(progress, 4), 100)
  assert.equal(getChapterProgress(progress, 7), 8)
})

test('旧版只保存单个位置的进度可以继续恢复，但不会补齐其他章节', () => {
  const legacy = { chapter: 5, index: 42 }
  assert.equal(getChapterProgress(legacy, 5), 42)
  assert.equal(getChapterProgress(legacy, 4), 0)
  assert.equal(getChapterProgress(legacy, 6), 0)

  const normalized = normalizeProgressItem(legacy)
  assert.deepEqual(normalized, { chapter: 5, index: 42, chapters: { '5': 42 } })

  const upgraded = withChapterProgress(normalized, 7, 3)
  assert.deepEqual(upgraded.chapters, { '5': 42, '7': 3 })
  assert.equal(getChapterProgress(upgraded, 5), 42)
})

test('整理进度时会过滤无效数据并把章节键规范化', () => {
  assert.equal(normalizeProgressItem(undefined), undefined)
  assert.equal(normalizeProgressItem({ chapter: 'a', index: -1 }), undefined)

  const normalized = normalizeProgressItem({ chapter: 2, index: 5, chapters: { '01': 6, x: 1, '3': Number.NaN } })
  assert.deepEqual(normalized, { chapter: 2, index: 5, chapters: { '1': 6, '2': 5 } })

  const map = normalizeProgressMap({ dictA: { chapter: 1, index: 2 }, dictB: null })
  assert.deepEqual(Object.keys(map), ['dictA'])
})

test('判断是否存在真实进度时也会检查章节表', () => {
  assert.equal(hasProgressPosition(undefined), false)
  assert.equal(hasProgressPosition({ chapter: 0, index: 0 }), false)
  assert.equal(hasProgressPosition({ chapter: 0, index: 0, chapters: { '0': 0 } }), false)
  assert.equal(hasProgressPosition({ chapter: 0, index: 0, chapters: { '6': 12 } }), true)
  assert.equal(hasProgressPosition({ chapter: 3, index: 0 }), true)
})
