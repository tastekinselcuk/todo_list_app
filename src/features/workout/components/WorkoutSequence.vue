<template>
  <section ref="root" :aria-label="t('workout.sequence')">
    <p :id="hintId" class="sr-only">{{ t('workout.reorderHint') }}</p>
    <draggable
      v-model="ordered"
      tag="ol"
      item-key="id"
      class="exercise-path"
      :data-cols="cols"
      handle=".exercise-drag-handle"
      :disabled="locked || !canWrite"
      :animation="reducedMotion ? 0 : 180"
      :delay="150"
      :delay-on-touch-only="true"
      :touch-start-threshold="5"
      :force-fallback="true"
      :fallback-on-body="true"
      :fallback-tolerance="5"
      ghost-class="exercise-ghost"
      fallback-class="exercise-dragging"
      :aria-busy="saving"
      @start="startDrag"
      @end="finishDrag"
    >
      <template #item="{ element, index }">
        <li
          class="exercise-step"
          :class="{
            'step-complete': element.isCompleted,
            'step-current': element.id === nextId,
            'is-single-next': cols === 1 && hasNext(index),
          }"
          :aria-current="element.id === nextId ? 'step' : undefined"
        >
          <div class="step-rail">
            <template v-if="!dragging && cols > 1">
              <span
                v-if="showLeftLine(index)"
                class="step-line is-left"
                :class="{ 'is-done': isLeftLineDone(index), 'is-edge': isLeftEdge(index) }"
                aria-hidden="true"
              />
              <span
                v-else-if="element.isCompleted && showTurnReceiveLeft(index)"
                class="step-line is-left is-done is-turn-receive"
                aria-hidden="true"
              />
              <span
                v-if="showRightLine(index)"
                class="step-line is-right"
                :class="{ 'is-done': isRightLineDone(index), 'is-edge': isRightEdge(index) }"
                aria-hidden="true"
              />
              <span
                v-else-if="element.isCompleted && showTurnReceiveRight(index)"
                class="step-line is-right is-done is-turn-receive"
                aria-hidden="true"
              />
              <ChevronRight
                v-if="hasRowNext(index) && !isReversedRow(index)"
                class="step-arrow is-right"
                :class="{ 'is-done': element.isCompleted }"
                :size="13"
                aria-hidden="true"
              />
              <ChevronLeft
                v-else-if="hasRowNext(index) && isReversedRow(index)"
                class="step-arrow is-left"
                :class="{ 'is-done': element.isCompleted }"
                :size="13"
                aria-hidden="true"
              />
            </template>

            <button
              v-if="canWrite"
              type="button"
              class="step-marker"
              :disabled="locked"
              :aria-label="t('workout.toggleExercise', { name: element.name })"
              :aria-pressed="element.isCompleted"
              @click="emit('toggle', element.id)"
            >
              <span>{{ index + 1 }}</span>
              <span v-if="element.isCompleted" class="step-check-dot" aria-hidden="true">
                <Check class="h-2.5 w-2.5" :stroke-width="3" />
              </span>
            </button>
            <span v-else class="step-marker">
              <span>{{ index + 1 }}</span>
              <span v-if="element.isCompleted" class="step-check-dot" aria-hidden="true">
                <Check class="h-2.5 w-2.5" :stroke-width="3" />
              </span>
            </span>
          </div>

          <WorkoutExerciseRow
            :exercise="element"
            :step-number="index + 1"
            :show-completion="false"
            :disabled="locked"
            class="min-w-0 flex-1"
            :data-search-record="routine.id"
            :data-search-child="element.id"
            @edit="emit('edit', $event)"
            @delete="emit('delete', $event)"
            @preview="emit('preview', $event)"
          >
            <template v-if="canWrite && ordered.length > 1" #leading>
              <button
                type="button"
                class="exercise-drag-handle"
                :disabled="locked"
                :data-workout-handle="element.id"
                :title="t('workout.reorderHint')"
                :aria-label="t('workout.reorderExercise', { name: element.name, position: index + 1, total: ordered.length })"
                :aria-describedby="hintId"
                aria-keyshortcuts="ArrowUp ArrowDown"
                @keydown.up.prevent="move(element.id, -1)"
                @keydown.down.prevent="move(element.id, 1)"
              >
                <GripVertical class="h-3.5 w-3.5" />
              </button>
              <span class="mobile-workout-reorder"><button type="button" :disabled="locked||index===0" :aria-label="t('study.moveUp')" @click="move(element.id,-1)"><ChevronUp :size="18" /></button><button type="button" :disabled="locked||index===ordered.length-1" :aria-label="t('study.moveDown')" @click="move(element.id,1)"><ChevronDown :size="18" /></button></span>
            </template>
          </WorkoutExerciseRow>

          <span
            v-if="!dragging && turnDirection(index)"
            class="step-turn"
            :class="[`is-${turnDirection(index)}`, { 'is-done': element.isCompleted }]"
            aria-hidden="true"
          >
            <ChevronDown class="step-turn-arrow" :size="13" />
          </span>
        </li>
      </template>
    </draggable>
    <p class="sr-only" role="status" aria-live="polite">{{ announcement }}</p>
  </section>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Check, ChevronDown, ChevronLeft, ChevronRight, GripVertical, ChevronUp } from 'lucide-vue-next'
import draggable from 'vuedraggable'
import { useI18n } from 'vue-i18n'
import { useModuleAccess } from '@/lib/workspaceScope'
import type { Exercise, Routine } from '../stores/workout'
import WorkoutExerciseRow from './WorkoutExerciseRow.vue'

const props = defineProps<{ routine: Routine; disabled?: boolean; saveOrder: (routineId: string, ids: string[], version?: number) => Promise<boolean> }>()
const emit = defineEmits<{ edit: [exercise: Exercise]; delete: [id: string]; toggle: [id: string]; preview: [exercise: Exercise] }>()
const { t } = useI18n(), { canWrite } = useModuleAccess('workout')
const root = ref<HTMLElement>(), ordered = ref<Exercise[]>([...props.routine.exercises])
const dragging = ref(false), saving = ref(false), reducedMotion = ref(false), announcement = ref('')
const cols = ref<1 | 2 | 3 | 4>(4)
const hintId = `workout-sequence-${props.routine.id}`
const locked = computed(() => Boolean(props.disabled || saving.value))
const nextId = computed(() => ordered.value.find(exercise => !exercise.isCompleted)?.id)
let dragContext: { id: string; version?: number; ids: string[] } | undefined
const sync = () => { ordered.value = [...props.routine.exercises] }
watch(() => [props.routine.id, props.routine.exercises, props.routine.version], () => { if (!dragging.value && !saving.value) sync() })

const isReversedRow = (index: number) => cols.value > 1 && Math.floor(index / cols.value) % 2 === 1
const posInRow = (index: number) => index % cols.value
const hasNext = (index: number) => index < ordered.value.length - 1
const hasRowNext = (index: number) => cols.value > 1 && hasNext(index) && posInRow(index) < cols.value - 1
const turnDirection = (index: number): 'left' | 'right' | null =>
  cols.value > 1 && hasNext(index) && posInRow(index) === cols.value - 1
    ? (isReversedRow(index) ? 'left' : 'right')
    : null

function showTurnReceiveLeft(index: number) {
  return cols.value > 1 && !isReversedRow(index) && index > 0 && posInRow(index) === 0
}
function showTurnReceiveRight(index: number) {
  return cols.value > 1 && isReversedRow(index) && posInRow(index) === 0
}
function showLeftLine(index: number) {
  if (cols.value <= 1) return false
  if (isReversedRow(index)) return turnDirection(index) !== 'left'
  if (showTurnReceiveLeft(index)) return false
  return true
}
function showRightLine(index: number) {
  if (cols.value <= 1) return false
  if (!isReversedRow(index)) return turnDirection(index) !== 'right'
  if (showTurnReceiveRight(index)) return false
  return true
}
const isLeftEdge = (index: number) => index === 0 || (!hasRowNext(index) && isReversedRow(index) && !hasNext(index))
const isRightEdge = (index: number) => !isReversedRow(index) && !hasRowNext(index) && !hasNext(index)
const isLeftLineDone = (index: number) => Boolean(ordered.value[index]?.isCompleted)
const isRightLineDone = (index: number) => Boolean(ordered.value[index]?.isCompleted)

function updateCols() {
  const width = root.value?.clientWidth || (typeof window !== 'undefined' ? window.innerWidth : 1200)
  cols.value = width >= 1020 ? 4 : width >= 760 ? 3 : width >= 520 ? 2 : 1
}

function startDrag() {
  dragging.value = true
  dragContext = { id: props.routine.id, version: props.routine.version, ids: ordered.value.map(exercise => exercise.id) }
}
async function persist(id: string, ids: string[], version?: number) {
  if (locked.value || !canWrite.value) { sync(); return }
  saving.value = true
  try {
    const saved = await props.saveOrder(id, ids, version)
    announcement.value = t(saved ? 'workout.orderSaved' : 'workout.orderFailed')
  } finally { saving.value = false; sync() }
}
async function finishDrag() {
  const context = dragContext
  dragContext = undefined
  await nextTick()
  dragging.value = false
  const ids = ordered.value.map(exercise => exercise.id)
  if (!context || context.id !== props.routine.id || ids.every((id, index) => context.ids[index] === id)) { sync(); return }
  await persist(context.id, ids, context.version)
}
async function move(id: string, direction: number) {
  if (locked.value || dragging.value || !canWrite.value) return
  const index = ordered.value.findIndex(exercise => exercise.id === id), destination = index + direction
  if (index < 0 || destination < 0 || destination >= ordered.value.length) return
  const ids = ordered.value.map(exercise => exercise.id)
  ids.splice(destination, 0, ids.splice(index, 1)[0])
  await persist(props.routine.id, ids, props.routine.version)
  await nextTick()
  const handle = Array.from(root.value?.querySelectorAll<HTMLButtonElement>('[data-workout-handle]') || []).find(button => button.dataset.workoutHandle === id)
  if (handle && root.value?.closest?.('[data-mobile-app]')) {
    handle.parentElement?.querySelector<HTMLButtonElement>('.mobile-workout-reorder button:not(:disabled)')?.focus()
  } else handle?.focus()
}

let motion: MediaQueryList | undefined, observer: ResizeObserver | undefined
function updateMotion() { reducedMotion.value = Boolean(motion?.matches) }
onMounted(() => {
  motion = window.matchMedia('(prefers-reduced-motion: reduce)')
  updateMotion()
  motion.addEventListener('change', updateMotion)
  updateCols()
  if (typeof ResizeObserver !== 'undefined' && root.value) {
    observer = new ResizeObserver(updateCols)
    observer.observe(root.value)
  }
})
onBeforeUnmount(() => {
  motion?.removeEventListener('change', updateMotion)
  observer?.disconnect()
})
</script>

<style scoped>
.exercise-path {
  display: grid;
  align-items: stretch;
  grid-auto-flow: row dense;
  list-style: none;
  padding: 0;
  margin: 0;
  --workout-col-gap: 16px;
  --workout-row-gap: 16px;
}
.exercise-path[data-cols="4"] {
  grid-template-columns: repeat(4, minmax(0, 1fr));
  column-gap: var(--workout-col-gap);
  row-gap: var(--workout-row-gap);
  padding-inline: 20px;
}
.exercise-path[data-cols="4"] > .exercise-step:nth-child(8n + 1) { grid-column: 1; }
.exercise-path[data-cols="4"] > .exercise-step:nth-child(8n + 2) { grid-column: 2; }
.exercise-path[data-cols="4"] > .exercise-step:nth-child(8n + 3) { grid-column: 3; }
.exercise-path[data-cols="4"] > .exercise-step:nth-child(8n + 4) { grid-column: 4; }
.exercise-path[data-cols="4"] > .exercise-step:nth-child(8n + 5) { grid-column: 4; }
.exercise-path[data-cols="4"] > .exercise-step:nth-child(8n + 6) { grid-column: 3; }
.exercise-path[data-cols="4"] > .exercise-step:nth-child(8n + 7) { grid-column: 2; }
.exercise-path[data-cols="4"] > .exercise-step:nth-child(8n + 8) { grid-column: 1; }

.exercise-path[data-cols="3"] {
  grid-template-columns: repeat(3, minmax(0, 1fr));
  column-gap: var(--workout-col-gap);
  row-gap: var(--workout-row-gap);
  padding-inline: 20px;
}
.exercise-path[data-cols="3"] > .exercise-step:nth-child(6n + 1) { grid-column: 1; }
.exercise-path[data-cols="3"] > .exercise-step:nth-child(6n + 2) { grid-column: 2; }
.exercise-path[data-cols="3"] > .exercise-step:nth-child(6n + 3) { grid-column: 3; }
.exercise-path[data-cols="3"] > .exercise-step:nth-child(6n + 4) { grid-column: 3; }
.exercise-path[data-cols="3"] > .exercise-step:nth-child(6n + 5) { grid-column: 2; }
.exercise-path[data-cols="3"] > .exercise-step:nth-child(6n + 6) { grid-column: 1; }

.exercise-path[data-cols="2"] {
  grid-template-columns: repeat(2, minmax(0, 1fr));
  column-gap: var(--workout-col-gap);
  row-gap: var(--workout-row-gap);
  padding-inline: 20px;
}
.exercise-path[data-cols="2"] > .exercise-step:nth-child(4n + 1) { grid-column: 1; }
.exercise-path[data-cols="2"] > .exercise-step:nth-child(4n + 2) { grid-column: 2; }
.exercise-path[data-cols="2"] > .exercise-step:nth-child(4n + 3) { grid-column: 2; }
.exercise-path[data-cols="2"] > .exercise-step:nth-child(4n + 4) { grid-column: 1; }

.exercise-path[data-cols="1"] {
  grid-template-columns: minmax(0, 1fr);
  gap: 14px;
  padding-inline: 0;
}

.exercise-step {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
}
.exercise-step.is-single-next::after {
  content: '';
  position: absolute;
  left: 50%;
  bottom: -14px;
  height: 14px;
  width: 1.5px;
  background: hsl(var(--border) / .85);
  transform: translateX(-50%);
}
.step-rail {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  height: 26px;
  flex-shrink: 0;
}
.step-line {
  position: absolute;
  top: 50%;
  height: 1.5px;
  background: hsl(var(--border) / .9);
  transform: translateY(-50%);
  pointer-events: none;
}
.step-line.is-left {
  left: -8px;
  right: calc(50% + 16px);
}
.step-line.is-left.is-edge {
  left: 0;
}
.step-line.is-left.is-turn-receive {
  left: -4px;
  z-index: 1;
}
.step-line.is-right {
  left: calc(50% + 16px);
  right: -8px;
}
.step-line.is-right.is-edge {
  right: 0;
}
.step-line.is-right.is-turn-receive {
  right: -4px;
  z-index: 1;
}
.step-line.is-done {
  background: hsl(152 44% 40% / .75);
}
:global(.dark) .step-line.is-done {
  background: hsl(152 55% 55% / .75);
}
.step-arrow {
  position: absolute;
  top: 50%;
  z-index: 1;
  color: hsl(var(--muted-foreground) / .65);
  transform: translateY(-50%);
  pointer-events: none;
}
.step-arrow.is-done {
  color: hsl(152 44% 38%);
}
:global(.dark) .step-arrow.is-done {
  color: hsl(152 55% 65%);
}
.step-arrow.is-right { right: -14.5px; }
.step-arrow.is-left { left: -14.5px; }

.step-turn {
  position: absolute;
  top: 12.25px;
  bottom: -29.75px;
  z-index: 0;
  pointer-events: none;
  border-color: hsl(var(--border) / .9);
  border-style: solid;
}
.step-turn.is-done {
  border-color: hsl(152 44% 40% / .75);
}
:global(.dark) .step-turn.is-done {
  border-color: hsl(152 55% 55% / .75);
}
.step-turn.is-right {
  left: calc(50% + 16px);
  right: -16px;
  border-width: 1.5px 1.5px 1.5px 0;
  border-radius: 0 14px 14px 0;
}
.step-turn.is-left {
  right: calc(50% + 16px);
  left: -16px;
  border-width: 1.5px 0 1.5px 1.5px;
  border-radius: 14px 0 0 14px;
}
.step-turn-arrow {
  position: absolute;
  top: 50%;
  color: hsl(var(--muted-foreground) / .65);
  transform: translateY(-50%);
}
.step-turn.is-done .step-turn-arrow {
  color: hsl(152 44% 38%);
}
:global(.dark) .step-turn.is-done .step-turn-arrow {
  color: hsl(152 55% 65%);
}
.step-turn.is-right .step-turn-arrow { right: -7.25px; }
.step-turn.is-left .step-turn-arrow { left: -7.25px; }

.step-marker {
  position: relative;
  z-index: 2;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  border: 1px solid hsl(var(--border) / .9);
  border-radius: 999px;
  background: hsl(var(--card));
  color: hsl(var(--muted-foreground));
  font-size: 11px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  box-shadow: 0 1px 2px rgb(0 0 0 / .06);
  transition: color 180ms ease, background-color 180ms ease, border-color 180ms ease, transform 150ms ease;
}
.step-current .step-marker {
  border-color: hsl(var(--primary));
  background: hsl(var(--primary));
  color: hsl(var(--primary-foreground));
}
.step-complete .step-marker {
  border-color: hsl(152 38% 36%);
  background: hsl(152 38% 38%);
  color: #fff;
}
.step-check-dot {
  position: absolute;
  top: -3px;
  right: -4px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 13px;
  height: 13px;
  border-radius: 999px;
  border: 1.5px solid hsl(var(--background));
  background: hsl(var(--card));
  color: hsl(152 38% 36%);
}
:global(.dark) .step-check-dot {
  background: hsl(var(--card));
  color: hsl(152 55% 65%);
}
.exercise-drag-handle {
  display: inline-flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 22px;
  margin-left: -4px;
  border-radius: 6px;
  color: hsl(var(--muted-foreground) / .5);
  cursor: grab;
  touch-action: none;
}
.exercise-drag-handle:hover {
  color: hsl(var(--foreground));
  background: hsl(var(--muted) / .7);
}
.exercise-drag-handle:active { cursor: grabbing; }
.exercise-ghost { opacity: .3; }
.exercise-dragging {
  opacity: .95;
  filter: drop-shadow(0 12px 24px rgb(0 0 0 / .18));
}
.exercise-dragging .step-turn,
.exercise-dragging .step-line,
.exercise-dragging .step-arrow,
.exercise-dragging::after { display: none; }
button:focus-visible { outline: 2px solid hsl(var(--primary) / .5); outline-offset: 3px; }
@media (prefers-reduced-motion: reduce) { .step-marker { transition: none; } }
</style>
