import type { SyncStorage } from 'jotai/vanilla/utils/atomWithStorage'

/** 每一章各自的学习位置：章节索引 -> 已学到的词序号。 */
export type ChapterProgressMap = Record<string, number>

export type DictProgressItem = {
  /** 最近学习的章节 */
  chapter: number
  /** 最近学习章节中的词序号 */
  index: number
  /** 章节之间互不影响，各自保存自己的学习位置 */
  chapters?: ChapterProgressMap
}

export type DictProgressMap = Record<string, DictProgressItem>

/** 更早版本把各章位置保存在这个键里，读取时迁移过来。 */
const LEGACY_DICT_PROGRESS_KEY = 'dictProgress'

const chapterKey = (chapter: number) => String(chapter)

const toProgressCount = (value: unknown): number | undefined => {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return undefined
  return Math.floor(value)
}

/** 把任意来源的进度整理成按章节保存的结构，兼容只保存单个位置的旧数据。 */
export function normalizeProgressItem(value: unknown): DictProgressItem | undefined {
  if (!value || typeof value !== 'object') return undefined

  const candidate = value as { chapter?: unknown; index?: unknown; chapters?: unknown }
  const chapters: ChapterProgressMap = {}
  if (candidate.chapters && typeof candidate.chapters === 'object') {
    for (const [key, item] of Object.entries(candidate.chapters as Record<string, unknown>)) {
      const chapter = Number(key)
      const progress = toProgressCount(item)
      if (Number.isInteger(chapter) && chapter >= 0 && progress !== undefined) chapters[chapterKey(chapter)] = progress
    }
  }

  const chapterValue = toProgressCount(candidate.chapter)
  const indexValue = toProgressCount(candidate.index)
  const chapter = chapterValue ?? 0
  const index = indexValue ?? chapters[chapterKey(chapter)] ?? 0

  // 一个有效字段都没有时按无效数据处理，避免写入空进度。
  if (Object.keys(chapters).length === 0 && chapterValue === undefined && indexValue === undefined) return undefined

  if (chapters[chapterKey(chapter)] === undefined) chapters[chapterKey(chapter)] = index

  return { chapter, index, chapters }
}

export function normalizeProgressMap(value: unknown): DictProgressMap {
  if (!value || typeof value !== 'object') return {}

  const map: DictProgressMap = {}
  for (const [dictId, item] of Object.entries(value as Record<string, unknown>)) {
    const normalized = normalizeProgressItem(item)
    if (normalized) map[dictId] = normalized
  }
  return map
}

/** 读取某一章已经学到的词序号，没有记录时从 0 开始。 */
export function getChapterProgress(progress: DictProgressItem | undefined, chapter: number): number {
  if (!progress || !Number.isInteger(chapter) || chapter < 0) return 0

  const stored = progress.chapters ? toProgressCount(progress.chapters[chapterKey(chapter)]) : undefined
  if (stored !== undefined) return stored

  // 兼容没有章节表的旧进度：只有最近那一章能恢复位置。
  return progress.chapter === chapter ? (toProgressCount(progress.index) ?? 0) : 0
}

/** 记录某一章的学习位置，同时把它记为最近学习的章节。 */
export function withChapterProgress(progress: DictProgressItem | undefined, chapter: number, index: number): DictProgressItem {
  const nextIndex = toProgressCount(index) ?? 0
  const chapters: ChapterProgressMap = { ...progress?.chapters }
  if (progress && chapters[chapterKey(progress.chapter)] === undefined) {
    chapters[chapterKey(progress.chapter)] = toProgressCount(progress.index) ?? 0
  }
  chapters[chapterKey(chapter)] = nextIndex

  return { chapter, index: nextIndex, chapters }
}

/** 是否有真实的学习位置，用于判断新设备要不要拉取云端进度。 */
export function hasProgressPosition(progress: DictProgressItem | undefined): boolean {
  if (!progress) return false
  if ((progress.chapter ?? 0) > 0 || (progress.index ?? 0) > 0) return true
  return Object.values(progress.chapters ?? {}).some((index) => index > 0)
}

function readLegacyProgress(): DictProgressMap {
  const stored = window.localStorage.getItem(LEGACY_DICT_PROGRESS_KEY)
  if (!stored) return {}

  const parsed: unknown = JSON.parse(stored)
  if (!parsed || typeof parsed !== 'object') return {}

  const migrated: DictProgressMap = {}
  for (const [dictId, item] of Object.entries(parsed as Record<string, unknown>)) {
    const legacy = item as { lastChapter?: unknown; chapters?: Record<string, unknown> } | undefined
    const lastChapter = toProgressCount(legacy?.lastChapter) ?? 0
    const chapters = legacy?.chapters ?? {}
    const normalized = normalizeProgressItem({ chapter: lastChapter, index: chapters[chapterKey(lastChapter)], chapters })
    if (normalized) migrated[dictId] = normalized
  }
  return migrated
}

/** 读出来就整理成章节表，写回去的也一定是新结构。 */
const createProgressStorage = (readFallback?: () => DictProgressMap): SyncStorage<DictProgressMap> => {
  const storage: SyncStorage<DictProgressMap> = {
    getItem(key, initialValue) {
      try {
        const stored = window.localStorage.getItem(key)
        if (stored) return normalizeProgressMap(JSON.parse(stored))
        return readFallback ? readFallback() : initialValue
      } catch (error) {
        console.error(error)
        return initialValue
      }
    },
    setItem(key, value) {
      window.localStorage.setItem(key, JSON.stringify(value))
    },
    removeItem(key) {
      window.localStorage.removeItem(key)
    },
    subscribe(key, callback, initialValue) {
      const listener = (event: StorageEvent) => {
        if (event.key !== null && event.key !== key) return
        callback(storage.getItem(key, initialValue))
      }
      window.addEventListener('storage', listener)
      return () => window.removeEventListener('storage', listener)
    },
  }

  return storage
}

export const progressStorage = createProgressStorage()
export const learnProgressStorage = createProgressStorage(readLegacyProgress)
