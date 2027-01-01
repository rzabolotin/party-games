<script setup lang="ts">
import { levels } from '~/alias/levels'
import { JUST_ONE_CARDS, useJustOne } from '~/composables/useJustOne'
import { useMessages } from '~/composables/useMessages'
import { useSettings } from '~/composables/useSettings'
import { useWakeLock } from '~/composables/useWakeLock'
import { JUST_ONE_RESULTS, type JustOneGame, type JustOneResult } from '~/types'

const t = useMessages()
const settings = useSettings()
const { justOne, canStart, toggleLevel, startGame, drawNext, reveal, finishRound, undoRound, nextRound, endGame } =
  useJustOne()

// --- Стейт-машина ---
// setup → handoff; resume → handoff | result | setup; handoff → word → check → result;
// result → check («Отменить») | handoff | over; over → handoff («Ещё партия») | setup («Настройки»)

type Stage = 'setup' | 'resume' | 'handoff' | 'word' | 'check' | 'result' | 'over'

const stage = ref<Stage>(justOne.game ? 'resume' : 'setup')
/** Экран не гаснет на всех этапах, кроме экрана начала. */
useWakeLock(computed(() => stage.value !== 'setup'))
/** Идёт партия: выход — только через подтверждение. На «Продолжить?» и финале уйти можно сразу. */
const inGame = computed(() => ['handoff', 'word', 'check', 'result'].includes(stage.value))

/** Сыгранная партия для финала: в хранилище её уже нет. */
const finished = ref<JustOneGame | null>(null)

function start() {
  if (!canStart.value) return
  startGame(justOne.setup.cards, justOne.setup.levels)
  stage.value = 'handoff'
}

/** «Продолжить»: закрытый раунд — к его итогу, иначе — к рубашке с тем же словом. */
function resume() {
  stage.value = justOne.game!.last ? 'result' : 'handoff'
}

function newGameFromScratch() {
  endGame()
  stage.value = 'setup'
}

function showWord() {
  reveal()
  stage.value = 'word'
}

function pickResult(result: JustOneResult) {
  finishRound(result)
  stage.value = 'result'
}

function undo() {
  undoRound()
  stage.value = 'check'
}

/** «Дальше»: колода пуста — финал, партия стирается из хранилища. */
function next() {
  nextRound()
  if (justOne.game!.left > 0) {
    stage.value = 'handoff'
    return
  }
  finished.value = { ...justOne.game! }
  endGame()
  stage.value = 'over'
}

function rematch() {
  startGame(finished.value!.cards, finished.value!.levels)
  stage.value = 'handoff'
}

/** Выход из партии — только через подтверждение; партия остаётся в хранилище. */
function exitGame() {
  if (!confirm(t.value.justOneExitConfirm)) return
  stage.value = 'setup'
}

// «Назад» браузера или системы посреди партии спрашивает то же, что «Выйти».
onBeforeRouteLeave(() => !inGame.value || confirm(t.value.justOneExitConfirm))

const counter = computed(() =>
  justOne.game
    ? t.value.justOneCounter.replace('{x}', String(justOne.game.guessed)).replace('{y}', String(justOne.game.left))
    : '',
)

/** Слово на экране: текущее или, на итоге, загаданное в закрытом раунде. */
const word = computed(() => justOne.game?.word ?? justOne.game?.last?.word ?? '')

/** Кегль по длине самой длинной части слова, как в Alias: без переноса посреди слова. */
const wordStyle = computed(() => ({
  '--longest': Math.max(1, ...word.value.split(/[\s-]+/).map((part) => [...part].length)),
}))

/** Порог доли угаданных для каждой оценки, по порядку строк `justOneRatings`. */
const RATING_THRESHOLDS = [1, 0.85, 0.7, 0.5, 0.3, 0]

const finalTitle = computed(() =>
  finished.value
    ? t.value.justOneFinal.replace('{x}', String(finished.value.guessed)).replace('{n}', String(finished.value.cards))
    : '',
)
const rating = computed(() => {
  if (!finished.value) return ''
  const share = finished.value.guessed / finished.value.cards
  return t.value.justOneRatings[RATING_THRESHOLDS.findIndex((min) => share >= min)]!
})
</script>

<template>
  <main class="screen">
    <!-- Экран начала: правила, колода, уровни -->
    <template v-if="stage === 'setup'">
      <header class="top">
        <NuxtLink to="/" class="back">← {{ t.decks }}</NuxtLink>
        <h1 class="title">{{ t.justOne }}</h1>
      </header>

      <div class="body">
        <section class="group">
          <h2 class="group-title">{{ t.justOneRulesTitle }}</h2>
          <ol class="rules" :lang="settings.lang">
            <li v-for="item in t.justOneRules" :key="item">{{ item }}</li>
          </ol>
        </section>

        <section class="group">
          <h2 class="group-title">{{ t.justOneCards }}</h2>
          <div class="segments" role="radiogroup" :aria-label="t.justOneCards">
            <button
              v-for="value in JUST_ONE_CARDS"
              :key="value"
              type="button"
              class="segment"
              :class="{ selected: justOne.setup.cards === value }"
              role="radio"
              :aria-checked="justOne.setup.cards === value"
              @click="justOne.setup.cards = value"
            >
              {{ value }}
            </button>
          </div>
        </section>

        <section class="group">
          <h2 class="group-title">{{ t.justOneLevels }}</h2>
          <ul class="rows">
            <li v-for="level in levels" :key="level.id">
              <label class="row level">
                <input
                  type="checkbox"
                  class="check"
                  :checked="justOne.setup.levels.includes(level.id)"
                  @change="toggleLevel(level.id)"
                />
                <span class="level-emoji" aria-hidden="true">{{ level.emoji }}</span>
                <span class="row-title">{{ level.title[settings.lang] }}</span>
              </label>
            </li>
          </ul>
        </section>
      </div>

      <footer class="bottom">
        <p v-if="!canStart" id="just-one-blocker" class="warn">{{ t.justOneNoLevels }}</p>
        <button
          type="button"
          class="action primary"
          :disabled="!canStart"
          :aria-describedby="canStart ? undefined : 'just-one-blocker'"
          @click="start"
        >
          {{ t.justOneStart }}
        </button>
      </footer>
    </template>

    <!-- Прерванная партия: продолжить с тем же счётом или начать с нуля -->
    <template v-else-if="stage === 'resume'">
      <header class="top">
        <NuxtLink to="/" class="back">← {{ t.decks }}</NuxtLink>
        <h1 class="title">{{ t.justOne }}</h1>
      </header>

      <div class="body center">
        <GameIcon name="just-one" class="stage-icon" />
        <p class="stage-title">{{ t.justOneResumeTitle }}</p>
        <p class="stage-note">{{ counter }}</p>
      </div>

      <footer class="bottom">
        <div class="buttons">
          <button type="button" class="action secondary" @click="newGameFromScratch">{{ t.justOneNewGame }}</button>
          <button type="button" class="action primary" @click="resume">{{ t.justOneResume }}</button>
        </div>
      </footer>
    </template>

    <!-- Финал: счёт и оценка -->
    <template v-else-if="stage === 'over' && finished">
      <header class="top">
        <NuxtLink to="/" class="back">← {{ t.decks }}</NuxtLink>
        <h1 class="title">{{ t.justOne }}</h1>
      </header>

      <div class="body center">
        <p class="final" role="status">{{ finalTitle }}</p>
        <p class="stage-note">{{ rating }}</p>
      </div>

      <footer class="bottom">
        <div class="buttons">
          <button type="button" class="action secondary" @click="stage = 'setup'">{{ t.justOneSetup }}</button>
          <button type="button" class="action primary" @click="rematch">{{ t.justOneRematch }}</button>
        </div>
      </footer>
    </template>

    <!-- Раунд: в шапке выход и счёт -->
    <template v-else-if="justOne.game">
      <header class="top">
        <button type="button" class="back" @click="exitGame">← {{ t.justOneExit }}</button>
        <span class="counter" role="status">{{ counter }}</span>
      </header>

      <!-- Перед раундом: угадывающий отворачивается, слово под рубашкой -->
      <template v-if="stage === 'handoff'">
        <div class="body center">
          <p class="stage-title">{{ t.justOneHandoff }}</p>
          <p class="stage-note">{{ t.justOneHandoffNote }}</p>
          <button type="button" class="card-back" @click="showWord">
            <GameIcon name="just-one" class="back-icon" />
            <span class="back-hint">{{ t.justOneReveal }}</span>
          </button>
        </div>
      </template>

      <!-- Слово: крупно, его видят все, кроме угадывающего -->
      <template v-else-if="stage === 'word'">
        <div class="word-box">
          <p class="word" :style="wordStyle" :lang="justOne.game.lang">{{ word }}</p>
        </div>
        <footer class="bottom">
          <button type="button" class="minor" @click="drawNext">{{ t.justOneOtherWord }}</button>
          <button type="button" class="action primary" @click="stage = 'check'">{{ t.justOneAllWritten }}</button>
        </footer>
      </template>

      <!-- Сверка: слово скрыто, правила вычёркивания и три итога -->
      <template v-else-if="stage === 'check'">
        <div class="body center">
          <p class="reminder">{{ t.justOneCheck }}</p>
        </div>
        <footer class="bottom">
          <button
            v-for="result in JUST_ONE_RESULTS"
            :key="result"
            type="button"
            class="action secondary"
            @click="pickResult(result)"
          >
            {{ t.justOneResults[result] }}
          </button>
        </footer>
      </template>

      <!-- Итог раунда: загаданное слово и что сгорело -->
      <template v-else-if="stage === 'result' && justOne.game.last">
        <div class="body center">
          <p class="stage-title">{{ t.justOneResults[justOne.game.last.result] }}</p>
          <p class="stage-note">{{ t.justOneWordWas }}</p>
          <div class="word-box">
            <p class="word" :style="wordStyle" :lang="justOne.game.lang">{{ word }}</p>
          </div>
          <p class="stage-note">
            {{
              justOne.game.last.result === 'guessed'
                ? t.justOneKept
                : t.justOneBurned[justOne.game.last.burned as 1 | 2]
            }}
          </p>
        </div>
        <footer class="bottom">
          <div class="buttons">
            <button type="button" class="action secondary" @click="undo">{{ t.justOneUndo }}</button>
            <button type="button" class="action primary" @click="next">{{ t.justOneNext }}</button>
          </div>
        </footer>
      </template>
    </template>
  </main>
</template>

<style scoped>
/* Шапка и нижняя панель приколоты, прокручивается только середина — как в Alias. */
.screen {
  display: flex;
  flex-direction: column;
  max-width: 560px;
  height: 100dvh;
  margin: 0 auto;
  padding: calc(env(safe-area-inset-top, 0px) + 12px) calc(env(safe-area-inset-right, 0px) + 16px)
    calc(env(safe-area-inset-bottom, 0px) + 16px) calc(env(safe-area-inset-left, 0px) + 16px);
  overflow: hidden;
  overscroll-behavior: none;
}

.top {
  position: relative;
  display: flex;
  flex: none;
  align-items: center;
  gap: 12px;
  min-height: 44px;
  font-size: 17px;
}

.back {
  flex: none;
  padding: 8px 4px;
  border: 0;
  background: transparent;
  color: var(--accent);
  font: inherit;
  font-size: 17px;
  text-decoration: none;
  cursor: pointer;
  touch-action: manipulation;
}

/* Заголовок — по центру шапки, а не по центру остатка справа от «Назад». */
.title {
  position: absolute;
  left: 50%;
  margin: 0;
  transform: translateX(-50%);
  font-size: inherit;
  font-weight: 600;
  white-space: nowrap;
}

.counter {
  margin-left: auto;
  color: var(--muted);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  text-align: right;
}

.body {
  flex: 1;
  min-height: 0;
  padding: 16px 0 8px;
  overflow-y: auto;
}

.center {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: safe center;
  text-align: center;
}

.bottom {
  display: flex;
  flex: none;
  flex-direction: column;
  gap: 8px;
  padding-top: 8px;
}

.buttons {
  display: flex;
  gap: 8px;
}

.group + .group {
  margin-top: 24px;
}

.group-title {
  margin: 0 0 10px 4px;
  font-size: 17px;
  font-weight: 600;
  color: var(--muted);
}

.rules {
  display: flex;
  flex-direction: column;
  gap: 12px;
  margin: 0;
  /* Отступ в em: номера пунктов растут вместе со шрифтом и не обрезаются. */
  padding: 0 4px 0 1.7em;
  font-size: calc(17px * var(--font-scale));
  line-height: 1.4;
}

.rules li::marker {
  color: var(--accent);
  font-weight: 700;
}

/* --- Сегменты: одна подложка, выбранный — акцентный --- */

.segments {
  display: flex;
  gap: 4px;
  padding: 4px;
  border-radius: 14px;
  background: var(--surface);
}

.segment {
  flex: 1;
  min-width: 0;
  min-height: 52px;
  padding: 8px 4px;
  border: 0;
  border-radius: 10px;
  background: transparent;
  color: var(--fg);
  font: inherit;
  font-size: 18px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  cursor: pointer;
  touch-action: manipulation;
}

.segment:active {
  background: var(--surface-active);
}

.segment.selected {
  background: var(--accent);
  color: var(--bg);
}

/* --- Уровни: строка целиком кликабельна --- */

.rows {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.row {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 60px;
  padding: 6px 12px;
  border-radius: 14px;
  background: var(--surface);
}

.row-title {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  font-size: 18px;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.level {
  cursor: pointer;
  touch-action: manipulation;
}

.level:active {
  background: var(--surface-active);
}

.check {
  flex: none;
  width: 24px;
  height: 24px;
  margin: 0 4px;
  accent-color: var(--accent);
  cursor: pointer;
}

.level-emoji {
  flex: none;
  font-size: 22px;
  line-height: 1;
}

.warn {
  margin: 0 4px;
  color: var(--accent);
  font-size: 15px;
  line-height: 1.35;
}

/* --- Этапы партии --- */

.stage-icon {
  flex: none;
  color: var(--accent);
  font-size: clamp(44px, 9vh, 72px);
}

.stage-title {
  margin: 12px 0 0;
  font-size: calc(22px * var(--font-scale));
  font-weight: 700;
}

.stage-note {
  margin: 8px 4px 0;
  color: var(--muted);
  font-size: calc(17px * var(--font-scale));
  font-weight: 600;
  line-height: 1.35;
}

/* Рубашка: узор в клетку, как у карт «Шпиона» и ответа «Данеток». */
.card-back {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  width: 100%;
  min-height: 180px;
  margin-top: 24px;
  padding: 18px;
  border: 2px solid var(--surface-active);
  border-radius: 20px;
  background:
    repeating-linear-gradient(45deg, transparent 0 10px, rgb(255 255 255 / 4%) 10px 20px),
    repeating-linear-gradient(-45deg, transparent 0 10px, rgb(255 255 255 / 4%) 10px 20px), var(--surface);
  color: var(--muted);
  font: inherit;
  cursor: pointer;
  touch-action: manipulation;
  -webkit-tap-highlight-color: transparent;
}

.back-icon {
  font-size: 56px;
}

.back-hint {
  font-size: calc(17px * var(--font-scale));
  font-weight: 600;
}

/* Поле слова — контейнер для кегля (cqi). */
.word-box {
  display: flex;
  flex: 1;
  align-items: center;
  justify-content: center;
  align-self: stretch;
  min-height: 120px;
  padding: 12px 4px;
  container-type: inline-size;
  text-align: center;
}

/*
 * Кегль: базовый, умноженный на масштаб из настроек, но не больше, чем позволяет самая длинная
 * часть слова (--longest букв), — как в Alias.
 */
.word {
  max-width: 100%;
  margin: 0;
  font-size: min(calc(56px * var(--font-scale)), calc(140cqi / var(--longest)), 14vh);
  font-weight: 700;
  line-height: 1.15;
  overflow-wrap: anywhere;
}

.reminder {
  margin: 0 4px;
  font-size: calc(19px * var(--font-scale));
  font-weight: 600;
  line-height: 1.4;
}

.final {
  margin: 0;
  font-size: calc(28px * var(--font-scale));
  font-weight: 700;
  line-height: 1.2;
}

/* Второстепенное действие над главной кнопкой: мелко, чтобы не нажать вместо неё. */
.minor {
  align-self: center;
  min-height: 44px;
  padding: 8px 16px;
  border: 0;
  background: transparent;
  color: var(--muted);
  font: inherit;
  font-size: 16px;
  cursor: pointer;
  touch-action: manipulation;
}

/* --- Кнопки --- */

.action {
  display: flex;
  flex: 1;
  align-items: center;
  justify-content: center;
  min-height: 60px;
  padding: 12px 20px;
  border: 0;
  border-radius: 16px;
  font: inherit;
  font-size: 22px;
  font-weight: 700;
  cursor: pointer;
  touch-action: manipulation;
}

.primary {
  background: var(--accent);
  color: var(--bg);
}

.secondary {
  background: var(--surface);
  color: var(--fg);
}

.primary:active {
  filter: brightness(0.85);
}

.secondary:active {
  background: var(--surface-active);
}

.action:disabled {
  background: var(--surface);
  color: var(--muted);
  cursor: default;
  filter: none;
}
</style>
