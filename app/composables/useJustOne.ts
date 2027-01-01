import { computed, effectScope, reactive, watch } from 'vue'
import {
  ALIAS_LEVELS,
  JUST_ONE_RESULTS,
  LANGS,
  type AliasLevel,
  type JustOneGame,
  type JustOneResult,
  type JustOneState,
} from '~/types'
import { drawWord, forgetExhausted } from '~/alias/draw'
import { levels, words } from '~/alias/levels'
import { loadPlayed, savePlayed } from '~/alias/played'
import { useSettings } from '~/composables/useSettings'

export const JUST_ONE_CARDS = [7, 13, 20] as const
/** Сыгранные слова Just One: свой ключ, формат как у Alias. */
export const JUST_ONE_PLAYED_KEY = 'koster.just-one-played'

const STORAGE_KEY = 'koster.just-one'

let state: JustOneState | undefined

/**
 * Just One: один реактивный объект, один ключ localStorage, читается один раз
 * при первом обращении, каждое изменение сразу пишется обратно — как экран начала Alias.
 */
export function useJustOne() {
  const settings = useSettings()
  if (!state) {
    const loaded = reactive(load())
    state = loaded
    // Своя область эффектов: наблюдатель за сохранением не должен умирать вместе с экраном, как в `useQuest`.
    effectScope(true).run(() => watch(loaded, save, { deep: true }))
  }
  const justOne = state

  const canStart = computed(() => justOne.setup.levels.length > 0)

  /** Отметка уровня; порядок в списке — порядок справочника, чтобы сохранённое не зависело от кликов. */
  function toggleLevel(id: AliasLevel) {
    const on = new Set(justOne.setup.levels)
    if (on.has(id)) on.delete(id)
    else on.add(id)
    justOne.setup.levels = levels.map((level) => level.id).filter((levelId) => on.has(levelId))
  }

  function startGame(cards: number, gameLevels: AliasLevel[]) {
    justOne.game = { lang: settings.lang, levels: [...gameLevels], cards, left: cards, guessed: 0, word: null, last: null }
  }

  /** Новое слово раунда. Сыгранным оно становится в момент показа — и заменённое, и сгоревшее. */
  function drawNext() {
    const game = justOne.game!
    const pool = words[game.lang]
    const played = loadPlayed(JUST_ONE_PLAYED_KEY, game.lang)
    forgetExhausted(pool, game.levels, played)
    const drawn = drawWord(pool, game.levels, played)
    played.add(drawn.word)
    savePlayed(JUST_ONE_PLAYED_KEY, game.lang, played)
    game.word = drawn.word
  }

  /** Тап по рубашке: слово выдаётся, только если его ещё нет, — после перезагрузки то же слово. */
  function reveal() {
    if (justOne.game!.word === null) drawNext()
  }

  /** Итог раунда: угадал и пропуск забирают из колоды 1 карту, ошибка — 2 (1, если карта последняя). */
  function finishRound(result: JustOneResult) {
    const game = justOne.game!
    const burned = result === 'wrong' ? Math.min(2, game.left) : 1
    game.last = { result, word: game.word!, burned }
    game.left -= burned
    if (result === 'guessed') game.guessed += 1
    game.word = null
  }

  /** «Отменить»: счёт — как до итога, слово — то же. */
  function undoRound() {
    const game = justOne.game!
    const last = game.last!
    game.left += last.burned
    if (last.result === 'guessed') game.guessed -= 1
    game.word = last.word
    game.last = null
  }

  function nextRound() {
    justOne.game!.last = null
  }

  function endGame() {
    justOne.game = null
  }

  return { justOne, canStart, toggleLevel, startGame, drawNext, reveal, finishRound, undoRound, nextRound, endGame }
}

function defaults(): JustOneState {
  return { setup: { cards: 13, levels: ['easy', 'normal'] }, game: null }
}

/** Читает сохранённое. Поля экрана начала независимы: битое заменяется своим дефолтом. */
function load(): JustOneState {
  let raw: unknown
  try {
    raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null')
  } catch {
    raw = null
  }
  const result = defaults()
  if (!isRecord(raw)) return result
  result.game = parseGame(raw.game)
  if (!isRecord(raw.setup)) return result
  const saved = raw.setup
  result.setup.cards = oneOf(saved.cards, JUST_ONE_CARDS) ?? result.setup.cards
  if (Array.isArray(saved.levels)) {
    const picked = new Set<unknown>(saved.levels)
    result.setup.levels = ALIAS_LEVELS.filter((id) => picked.has(id))
  }
  return result
}

/** Партия проходит, только если цела вся: продолжать половину нечем. */
function parseGame(raw: unknown): JustOneGame | null {
  if (!isRecord(raw)) return null
  const lang = oneOf(raw.lang, LANGS)
  if (lang === null || !Array.isArray(raw.levels) || raw.levels.length === 0) return null
  if (!raw.levels.every((level) => oneOf(level, ALIAS_LEVELS) !== null)) return null
  const gameLevels = ALIAS_LEVELS.filter((level) => (raw.levels as unknown[]).includes(level))
  const { cards, left, guessed, word, last } = raw
  if (!isCount(cards) || !isCount(left) || !isCount(guessed) || cards === 0) return null
  if (left > cards || guessed > cards - left) return null
  if (word !== null && typeof word !== 'string') return null
  if (last === null) return { lang, levels: gameLevels, cards, left, guessed, word, last: null }
  if (!isRecord(last) || typeof last.word !== 'string' || (last.burned !== 1 && last.burned !== 2)) return null
  const result = oneOf(last.result, JUST_ONE_RESULTS)
  if (result === null) return null
  return { lang, levels: gameLevels, cards, left, guessed, word, last: { result, word: last.word, burned: last.burned } }
}

function save(value: JustOneState) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(value))
  } catch {
    // Хранилище недоступно или переполнено — партия живёт до перезагрузки.
  }
}

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0
}

function oneOf<T>(value: unknown, allowed: readonly T[]): T | null {
  return (allowed as readonly unknown[]).includes(value) ? (value as T) : null
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
