<template>
  <article
    class="exercise-card workspace-card flex h-full min-w-0 flex-col rounded-[14px] p-2.5"
    :class="exercise.isCompleted ? 'is-completed border-emerald-600/25 bg-emerald-500/[0.06] dark:border-emerald-400/25 dark:bg-emerald-500/[0.09]' : 'bg-card/85 hover:bg-card'"
  >
    <div class="exercise-card-top">
      <div class="exercise-card-leading">
        <slot name="leading" />
        <template v-if="exercise.isCompleted">
          <button
            v-if="canWrite && showCompletion"
            type="button"
            class="exercise-done-pill"
            :disabled="disabled"
            :aria-label="$t('workout.toggleExercise', { name: exercise.name })"
            :aria-pressed="true"
            @click="$emit('toggle', exercise.id)"
          >
            <Check class="h-3 w-3" :stroke-width="2.5" />
            <span>{{ $t('workout.completedBadge') }}</span>
          </button>
          <span v-else class="exercise-done-pill">
            <Check class="h-3 w-3" :stroke-width="2.5" />
            <span>{{ $t('workout.completedBadge') }}</span>
          </span>
        </template>
        <span v-else-if="stepNumber" class="truncate text-[11px] font-medium text-muted-foreground">
          {{ $t('workout.stepLabel', { number: stepNumber }) }}
        </span>
        <button
          v-else-if="canWrite && showCompletion"
          type="button"
          class="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-muted-foreground/30 transition-colors hover:border-primary disabled:opacity-40"
          :aria-label="$t('workout.toggleExercise', { name: exercise.name })"
          :aria-pressed="false"
          :disabled="disabled"
          @click="$emit('toggle', exercise.id)"
        />
      </div>
      <div class="exercise-card-actions">
        <button
          v-if="canWrite"
          type="button"
          class="row-action"
          :disabled="disabled"
          :aria-label="$t('workout.editExercise')"
          :title="$t('workout.editExercise')"
          @click="$emit('edit', exercise)"
        >
          <Pencil class="h-3.5 w-3.5" />
        </button>
        <button
          v-if="canWrite"
          type="button"
          class="row-action hover:!bg-destructive/5 hover:!text-destructive"
          :disabled="disabled"
          :aria-label="$t('common.delete')"
          :title="$t('common.delete')"
          @click="$emit('delete', exercise.id)"
        >
          <Trash2 class="h-3.5 w-3.5" />
        </button>
      </div>
    </div>

    <button
      type="button"
      class="exercise-preview group"
      :aria-label="$t('workout.enlargePreview', { name: exercise.name })"
      :title="$t('workout.enlargePreview', { name: exercise.name })"
      aria-haspopup="dialog"
      @click="$emit('preview', exercise)"
    >
      <span class="absolute inset-0">
        <ExerciseImage :exercise="exercise" class="h-full w-full rounded-[10px]" />
      </span>
      <span class="preview-zoom" aria-hidden="true"><Expand class="h-3.5 w-3.5" /></span>
    </button>

    <div class="exercise-card-body">
      <h3 class="mt-2 truncate text-[13px] font-semibold leading-snug text-foreground" :title="exercise.name">
        {{ exercise.name }}
      </h3>
      <p class="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11.5px] text-muted-foreground">
        <span class="font-semibold tabular-nums text-foreground">{{ exercise.sets }} × {{ exercise.reps }}</span>
        <span v-if="exercise.weightKg != null" class="tabular-nums">{{ exercise.weightKg }} kg</span>
        <span v-if="exercise.restSeconds != null" class="inline-flex items-center gap-1 tabular-nums">
          <Timer class="h-3 w-3 opacity-75" />
          {{ $t('workout.seconds', { count: exercise.restSeconds }) }}
        </span>
        <span v-if="exercise.tempo" class="tabular-nums">{{ $t('workout.tempo') }} {{ exercise.tempo }}</span>
      </p>
      <p
        v-if="exercise.notes"
        class="mt-1 line-clamp-2 whitespace-pre-wrap break-words text-[11px] leading-snug text-muted-foreground"
        :title="exercise.notes"
      >
        {{ exercise.notes }}
      </p>
      <p
        v-if="exercise.alternative"
        class="mt-0.5 truncate text-[10.5px] leading-snug text-muted-foreground/90"
        :title="exercise.alternative"
      >
        <span class="font-medium text-foreground/75">{{ $t('workout.alternative') }}:</span> {{ exercise.alternative }}
      </p>
    </div>
  </article>
</template>

<script setup lang="ts">
import { Check, Expand, Pencil, Timer, Trash2 } from 'lucide-vue-next'
import { useModuleAccess } from '@/lib/workspaceScope'
import type { Exercise } from '../stores/workout'
import ExerciseImage from './ExerciseImage.vue'

withDefaults(defineProps<{ exercise: Exercise; disabled?: boolean; showCompletion?: boolean; stepNumber?: number }>(), { showCompletion: true })
defineEmits<{ edit: [exercise: Exercise]; delete: [id: string]; toggle: [id: string]; preview: [exercise: Exercise] }>()
const { canWrite } = useModuleAccess('workout')
</script>

<style scoped>
.exercise-card {
  --exercise-image-fit: cover;
  overflow: hidden;
}
.exercise-card-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  min-height: 22px;
  margin-bottom: 6px;
}
.exercise-card-leading {
  display: flex;
  min-width: 0;
  flex: 1;
  align-items: center;
  gap: 5px;
}
.exercise-card-actions {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  gap: 2px;
}
.exercise-card-actions:empty { display: none; }
.exercise-done-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 20px;
  padding-inline: 8px;
  border-radius: 999px;
  background: hsl(152 40% 38% / .14);
  color: hsl(152 42% 28%);
  font-size: 10.5px;
  font-weight: 600;
  line-height: 1;
  white-space: nowrap;
}
:global(.dark) .exercise-done-pill {
  background: hsl(152 45% 48% / .2);
  color: hsl(152 55% 74%);
}
.exercise-preview {
  position: relative;
  display: block;
  width: 100%;
  height: clamp(118px, 18dvh, 168px);
  overflow: hidden;
  border-radius: 10px;
  cursor: zoom-in;
}
.preview-zoom {
  position: absolute;
  right: 6px;
  bottom: 6px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  border-radius: 7px;
  background: hsl(var(--card) / .9);
  color: hsl(var(--foreground));
  opacity: 0;
  box-shadow: 0 2px 8px rgb(0 0 0 / .16);
  transition: opacity 150ms ease;
}
.exercise-preview:hover .preview-zoom,
.exercise-preview:focus-visible .preview-zoom { opacity: 1; }
.exercise-card-body {
  display: flex;
  min-width: 0;
  flex: 1;
  flex-direction: column;
  padding-inline: 2px;
  padding-bottom: 1px;
  overflow-wrap: anywhere;
}
.row-action {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 24px;
  width: 24px;
  border-radius: 7px;
  color: hsl(var(--muted-foreground));
  transition: background-color 150ms ease, color 150ms ease;
}
.row-action:hover {
  background: hsl(var(--muted) / .7);
  color: hsl(var(--foreground));
}
.row-action:disabled { opacity: .4; }
button:focus-visible { outline: 2px solid hsl(var(--primary) / .45); outline-offset: 2px; }
@media (hover: none) { .preview-zoom { opacity: .9; } }
@media (prefers-reduced-motion: reduce) { .preview-zoom, .row-action { transition: none; } }
</style>
