import type { PracticeAction } from '../store'
import { PracticeActionType as ActionType } from '../store'
import type { PracticeSessionState } from '../store/type'
import {
  chapterLengthAtom,
  currentChapterAtom,
  currentDictIdAtom,
  currentDictInfoAtom,
  dictationProgressAtom,
  learnProgressAtom,
  reviewModeInfoAtom,
  wordDictationConfigAtom,
} from '@/store'
import type { WordWithIndex } from '@/typings'
import { markProgressUpdated } from '@/utils/db/progress-sync'
import { getChapterProgress, withChapterProgress } from '@/utils/learnProgress'
import { useAtom, useAtomValue, useSetAtom } from 'jotai'
import { useEffect, useRef } from 'react'

const clampIndex = (index: number, wordsLength: number) => Math.max(0, Math.min(index, Math.max(wordsLength - 1, 0)))

const getWordKey = (word: WordWithIndex) => `${word.index}:${word.name}`
const getWordListSignature = (wordList: WordWithIndex[]) => wordList.map(getWordKey).join('|')

export function useRestorePracticeProgress({
  words,
  dispatch,
  shouldShuffle,
  restartCount,
}: {
  words: WordWithIndex[]
  dispatch: (action: PracticeAction) => void
  shouldShuffle: boolean
  restartCount: number
}) {
  const currentDictId = useAtomValue(currentDictIdAtom)
  const currentDictionary = useAtomValue(currentDictInfoAtom)
  const chapterLength = useAtomValue(chapterLengthAtom)
  const [currentChapter, setCurrentChapter] = useAtom(currentChapterAtom)
  const reviewModeInfo = useAtomValue(reviewModeInfoAtom)
  const { isReviewMode, reviewRecord } = reviewModeInfo
  const wordDictationConfig = useAtomValue(wordDictationConfigAtom)
  const isDictationMode = currentDictionary.contentType !== 'book' && wordDictationConfig.isOpen

  const learnProgress = useAtomValue(learnProgressAtom)
  const dictationProgress = useAtomValue(dictationProgressAtom)

  const activeProgressMap = isDictationMode ? dictationProgress : learnProgress
  const currentProgress = activeProgressMap[currentDictId]

  const initializedRef = useRef<{ sessionKey: string; wordSignature: string; restartCount: number } | undefined>(undefined)

  useEffect(() => {
    if (words.length === 0) return

    const wordSignature = getWordListSignature(words)

    if (isReviewMode) {
      const recordKey = reviewRecord?.id ?? reviewRecord?.createTime ?? 'unsaved'
      const sessionKey = `${currentDictId}:review:${recordKey}`
      const initialized = initializedRef.current
      const hasRestarted = initialized !== undefined && initialized.restartCount !== restartCount
      if (initialized?.sessionKey === sessionKey && initialized.wordSignature === wordSignature) {
        initializedRef.current = { sessionKey, wordSignature, restartCount }
        return
      }

      dispatch({
        type: ActionType.SETUP_CHAPTER,
        payload: {
          words,
          masteryScope: sessionKey,
          shouldShuffle: false,
          initialIndex: hasRestarted ? 0 : clampIndex(reviewRecord?.index ?? 0, words.length),
        },
      })
      initializedRef.current = { sessionKey, wordSignature, restartCount }
      return
    }

    const savedChapter = (currentProgress?.chapter ?? 0) % Math.max(currentDictionary.chapterCount, 1)
    const chapterSavedIndex = getChapterProgress(currentProgress, currentChapter)

    // 首次加载时，如果当前章节没有任何记录，就回到最近学习的章节恢复进度。
    if (currentChapter !== savedChapter && chapterSavedIndex === 0 && !initializedRef.current) {
      setCurrentChapter(savedChapter)
      return
    }

    const sessionKey = `${currentDictId}:${currentChapter}:${isDictationMode ? 'dictation' : 'learn'}`
    const initialized = initializedRef.current
    const hasRestarted = initialized !== undefined && initialized.restartCount !== restartCount
    if (initialized?.sessionKey === sessionKey && initialized.wordSignature === wordSignature) {
      initializedRef.current = { sessionKey, wordSignature, restartCount }
      return
    }

    const initialIndex = hasRestarted ? 0 : chapterSavedIndex

    dispatch({
      type: ActionType.SETUP_CHAPTER,
      payload: {
        words,
        masteryScope: `${currentDictId}:chapter:${currentChapter}:size:${chapterLength}`,
        shouldShuffle,
        initialIndex: clampIndex(initialIndex, words.length),
      },
    })
    initializedRef.current = { sessionKey, wordSignature, restartCount }
  }, [
    chapterLength,
    currentChapter,
    currentDictionary.chapterCount,
    currentDictId,
    currentProgress,
    dispatch,
    isDictationMode,
    isReviewMode,
    restartCount,
    reviewRecord?.createTime,
    reviewRecord?.id,
    reviewRecord?.index,
    setCurrentChapter,
    shouldShuffle,
    words,
  ])
}

export function usePersistPracticeProgress(state: PracticeSessionState, words: WordWithIndex[]) {
  const currentDictId = useAtomValue(currentDictIdAtom)
  const currentDictionary = useAtomValue(currentDictInfoAtom)
  const currentChapter = useAtomValue(currentChapterAtom)
  const isReviewMode = useAtomValue(reviewModeInfoAtom).isReviewMode

  const wordDictationConfig = useAtomValue(wordDictationConfigAtom)
  const isDictationMode = currentDictionary.contentType !== 'book' && wordDictationConfig.isOpen

  const setLearnProgress = useSetAtom(learnProgressAtom)
  const setDictationProgress = useSetAtom(dictationProgressAtom)

  const lastSavedRef = useRef<{ key: string; index: number; chapter: number } | undefined>(undefined)

  useEffect(() => {
    const currentWordKeys = new Set(words.map(getWordKey))
    const isCurrentWordList =
      state.chapterData.words.length === words.length && state.chapterData.words.every((word) => currentWordKeys.has(getWordKey(word)))
    if (isReviewMode || words.length === 0 || !isCurrentWordList) return

    const targetChapter = currentChapter
    // 章节已完成时记录整章词数，章节列表才会显示为已完成。
    const targetIndex = state.isFinished ? words.length : state.chapterData.index

    const saveKey = `${currentDictId}:${isDictationMode ? 'dictation' : 'learn'}`
    const lastSaved = lastSavedRef.current
    if (lastSaved?.key === saveKey && lastSaved.chapter === targetChapter && lastSaved.index === targetIndex) return

    const setter = isDictationMode ? setDictationProgress : setLearnProgress
    setter((previous) => {
      const prevItem = previous[currentDictId]
      if (prevItem?.chapters && prevItem.chapter === targetChapter && getChapterProgress(prevItem, targetChapter) === targetIndex) {
        return previous
      }

      return {
        ...previous,
        [currentDictId]: withChapterProgress(prevItem, targetChapter, targetIndex),
      }
    })

    markProgressUpdated()
    lastSavedRef.current = { key: saveKey, chapter: targetChapter, index: targetIndex }
  }, [
    currentChapter,
    currentDictionary.chapterCount,
    currentDictId,
    isDictationMode,
    isReviewMode,
    setDictationProgress,
    setLearnProgress,
    state.chapterData.index,
    state.chapterData.words,
    state.isFinished,
    words,
  ])
}
