<template>
  <div ref="root" class="flashcards-view space-y-5 relative z-10 w-full flex flex-col items-center min-h-[400px]">
    
    <slot v-if="currentView !== 'decks'" name="sharedStatus" />
    <div v-if="currentView === 'decks'" class="workspace-content space-y-6">
      <div v-if="canWrite" class="workspace-toolbar workspace-capture w-full relative z-[60]">
        <div class="relative min-w-0 flex-1 group">
          <Layers class="absolute z-10 pointer-events-none left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground/50" />
          <input
            v-model="newDeckTitle"
            @keyup.enter="handleAddDeck"
            type="text"
            :placeholder="$t('flashcards.deckPlaceholder')"
            class="w-full h-10 pl-10 pr-3 rounded-xl border border-border/50 bg-background/50 backdrop-blur-sm text-foreground placeholder:text-muted-foreground/60 shadow-sm focus:ring-1 focus:ring-primary/30 focus:border-primary/40 transition-all outline-none text-sm font-medium"
          />
        </div>
        
        <div class="flex shrink-0 items-center gap-2">
          <div class="relative w-10 h-10 rounded-xl border border-border/50 bg-background/50 backdrop-blur-sm shadow-sm overflow-hidden cursor-pointer hover:border-primary/40 transition-colors">
            <input v-model="newDeckColor" type="color" class="absolute -top-2 -left-2 w-14 h-14 cursor-pointer" />
          </div>
          <button v-if="canWrite"
            @click="handleAddDeck"
            class="workspace-add-button"
            :disabled="!newDeckTitle.trim()||addingDeck"
          > {{ $t('common.add') }}
          </button>
        </div>
      </div>
      <slot name="sharedStatus" />

      <div v-if="store.decks.length > 0" class="workspace-card-grid w-full">
        <div
          v-for="deck in store.decks"
          :key="deck.id"
          :data-search-record="deck.id"
          @click="!mobileCards && openDeck(deck)"
          class="workspace-card group flex flex-col p-5 cursor-pointer overflow-hidden relative bg-card/40 backdrop-blur-xl hover:bg-card transition-all duration-300 hover:-translate-y-1 motion-reduce:transition-none motion-reduce:hover:translate-y-0"
        >
          <div class="absolute top-0 right-0 w-24 h-24 blur-[40px] -mr-8 -mt-8 pointer-events-none opacity-0 transition-opacity duration-500" :style="{ backgroundColor: deck.color }"></div>

          <div class="flex items-start justify-between relative z-10 mb-2 gap-2">
            <div v-if="editingDeckId === deck.id" class="flex items-center gap-1.5 flex-1 min-w-0" @click.stop>
              <input
                v-model="editingDeckTitle"
                type="text"
                data-edit-deck-input
                class="flex-1 min-w-0 h-7 px-2 rounded-lg border border-primary/40 bg-background text-xs font-semibold text-foreground outline-none"
                @keyup.enter="saveEditDeck(deck.id)"
                @keyup.esc="cancelEditDeck"
              />
              <button type="button" data-save-deck-btn class="p-1 text-emerald-500 hover:bg-emerald-500/10 rounded-md" @click.stop="saveEditDeck(deck.id)">
                <Check class="w-3.5 h-3.5" />
              </button>
              <button type="button" class="p-1 text-muted-foreground hover:bg-muted rounded-md" @click.stop="cancelEditDeck">
                <X class="w-3.5 h-3.5" />
              </button>
            </div>
            <template v-else>
              <div class="flex items-center gap-2 min-w-0">
                <Layers class="w-4 h-4 shrink-0 opacity-70" :style="{ color: deck.color }" />
                <button v-if="mobileCards" type="button" class="mobile-deck-title font-bold text-sm text-foreground tracking-tight text-left" @click.stop="openDeck(deck)">{{ deck.title }}</button><h3 v-else class="font-bold text-sm text-foreground tracking-tight line-clamp-1 group-hover:text-primary transition-colors">{{ deck.title }}</h3>
              </div>
              <div v-if="canWrite" class="flex items-center gap-0.5 shrink-0">
                <button type="button" data-edit-deck-btn :aria-label="$t('common.edit')" @click.stop="startEditDeck(deck)" class="opacity-0 group-hover:opacity-100 p-1 text-muted-foreground hover:text-primary transition-all">
                  <Pencil class="w-3.5 h-3.5" />
                </button>
                <button type="button" @click.stop="handleDeleteDeck(deck.id)" :aria-label="$t('common.delete')" class="opacity-0 group-hover:opacity-100 p-1 text-muted-foreground hover:text-rose-500 transition-all">
                  <Trash2 class="w-3.5 h-3.5" />
                </button>
              </div>
            </template>
          </div>
          
          <div class="mt-auto relative z-10 pl-6">
            <p class="text-[10px] font-bold text-muted-foreground/70 uppercase tracking-widest">
              {{ $t('flashcards.cardsInDeck', { count: deck.cards.length }) }}
            </p>
          </div>
        </div>
      </div>

      <div v-else class="text-center py-12 flex flex-col items-center justify-center border border-dashed border-border/40 rounded-[2rem] bg-muted/5 workspace-content">
        <div class="w-10 h-10 rounded-full bg-muted flex items-center justify-center mb-3">
          <Layers class="w-4 h-4 text-muted-foreground/40" />
        </div>
        <p class="text-xs font-semibold text-muted-foreground/80">Henüz hiç deste eklemedin.</p>
      </div>
    </div>

    <div v-else-if="currentView === 'study' && activeDeck" class="workspace-content space-y-6 animate-in slide-in-from-bottom-4 duration-500">
      <div :data-search-record="activeDeck.id" class="workspace-toolbar flex flex-col sm:flex-row sm:items-center justify-between bg-card/40 backdrop-blur-2xl p-3 sm:p-4 rounded-2xl shadow-sm border border-white/10 dark:border-white/5 gap-4 relative z-20">
        <div class="flex items-center gap-3 min-w-0 flex-1">
          <button :aria-label="$t('workout.back')" @click="currentView = 'decks'" class="p-2 rounded-xl bg-muted/50 hover:bg-muted text-muted-foreground hover:text-foreground transition-colors border border-border/50">
            <ArrowLeft class="w-4 h-4" />
          </button>
          <div class="p-2 rounded-xl shadow-inner border" :style="{ backgroundColor: `${activeDeck.color}15`, color: activeDeck.color, borderColor: `${activeDeck.color}30` }">
            <Layers class="w-3.5 h-3.5" />
          </div>
          <div v-if="editingDeckId === activeDeck.id" class="flex items-center gap-1.5 flex-1 max-w-sm">
            <input
              v-model="editingDeckTitle"
              type="text"
              data-edit-active-deck-input
              class="flex-1 min-w-0 h-8 px-2.5 rounded-lg border border-primary/40 bg-background text-sm font-bold text-foreground outline-none"
              @keyup.enter="saveEditDeck(activeDeck.id)"
              @keyup.esc="cancelEditDeck"
            />
            <button type="button" class="p-1.5 text-emerald-500 hover:bg-emerald-500/10 rounded-lg" @click="saveEditDeck(activeDeck.id)">
              <Check class="w-3.5 h-3.5" />
            </button>
            <button type="button" class="p-1.5 text-muted-foreground hover:bg-muted rounded-lg" @click="cancelEditDeck">
              <X class="w-3.5 h-3.5" />
            </button>
          </div>
          <div v-else class="flex items-center gap-1.5 min-w-0">
            <h2 class="text-sm font-bold tracking-tight text-foreground truncate">{{ activeDeck.title }}</h2>
            <button v-if="canWrite" type="button" data-edit-active-deck-btn :aria-label="$t('common.edit')" class="p-1 text-muted-foreground hover:text-primary rounded-lg transition-colors" @click="startEditDeck(activeDeck)">
              <Pencil class="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div v-if="activeDeck.cards.length > 0" class="flex items-center gap-2 w-full sm:w-auto">
          <button 
            @click="startTest" 
            class="flex-1 sm:flex-none h-9 px-5 rounded-xl bg-muted hover:bg-muted/80 text-foreground font-bold text-xs shadow-sm flex items-center justify-center gap-1.5 transition-all border border-border/50"
          >
            <CheckSquare class="w-3.5 h-3.5" /> TEST
          </button>
          <button 
            @click="startMemoryGame" 
            class="flex-1 sm:flex-none h-9 px-5 rounded-xl bg-primary text-primary-foreground font-bold text-xs shadow-sm hover:shadow-md hover:bg-primary/90 flex items-center justify-center gap-1.5 transition-all"
          >
            <Play class="w-3.5 h-3.5 fill-current" /> OYNA
          </button>
        </div>
      </div>

      <div v-if="canWrite" class="flex flex-col sm:flex-row gap-2.5 workspace-content relative z-10">
        <input 
          v-model="newCardFront" 
          @keyup.enter="focusBackInput" 
          type="text" 
          :placeholder="$t('flashcards.frontPlaceholder')" 
          class="flex-1 h-10 px-4 rounded-xl border border-border/50 bg-background/50 backdrop-blur-sm text-foreground placeholder:text-muted-foreground/60 shadow-sm focus:ring-1 focus:ring-primary/30 focus:border-primary/40 transition-all outline-none text-sm font-medium" 
        />
        <input 
          id="backInput" 
          v-model="newCardBack" 
          @keyup.enter="handleAddCard" 
          type="text" 
          :placeholder="$t('flashcards.backPlaceholder')" 
          class="flex-1 h-10 px-4 rounded-xl border border-border/50 bg-background/50 backdrop-blur-sm text-foreground placeholder:text-muted-foreground/60 shadow-sm focus:ring-1 focus:ring-primary/30 focus:border-primary/40 transition-all outline-none text-sm font-medium" 
        />
        <button v-if="canWrite"
          @click="handleAddCard" 
          :disabled="!newCardFront.trim()||!newCardBack.trim()||addingCard"
          class="workspace-add-button"
        >
          {{ $t('common.add') }}
        </button>
      </div>

      <div class="workspace-card-grid perspective-1000 relative z-0" style="--workspace-card-min:14rem">
        <div
          v-for="card in activeDeck.cards"
          :key="card.id"
          :data-search-record="activeDeck.id"
          :data-search-child="card.id"
          class="relative w-full h-32 group flashcard-study-item"
          :class="editingCardId === card.id ? '' : 'cursor-pointer'"
          @click="!mobileCards && editingCardId !== card.id && toggleCard(card.id)"
        >
          <div
            v-if="editingCardId === card.id"
            class="workspace-card w-full h-full bg-card p-3 flex flex-col justify-between gap-1.5 shadow-sm rounded-xl border border-primary/40"
            @click.stop
          >
            <input
              v-model="editingCardFront"
              type="text"
              data-edit-card-front
              :placeholder="$t('flashcards.frontPlaceholder')"
              class="w-full h-7 px-2 rounded-lg border border-border/60 bg-background text-xs font-semibold text-foreground outline-none focus:border-primary/50"
              @keyup.esc="cancelEditCard"
            />
            <input
              v-model="editingCardBack"
              type="text"
              data-edit-card-back
              :placeholder="$t('flashcards.backPlaceholder')"
              class="w-full h-7 px-2 rounded-lg border border-border/60 bg-background text-xs text-primary font-medium outline-none focus:border-primary/50"
              @keyup.enter="saveEditCard(activeDeck.id, card.id)"
              @keyup.esc="cancelEditCard"
            />
            <div class="flex items-center justify-end gap-1.5">
              <button type="button" class="px-2 py-0.5 rounded-md text-[11px] text-muted-foreground hover:bg-muted" @click="cancelEditCard">
                Vazgeç
              </button>
              <button type="button" data-save-card-btn class="px-2.5 py-0.5 rounded-md text-[11px] font-semibold bg-primary text-primary-foreground hover:bg-primary/90" @click="saveEditCard(activeDeck.id, card.id)">
                Kaydet
              </button>
            </div>
          </div>
          <article v-else-if="mobileCards" class="mobile-flashcard-face workspace-card">
            <div class="mobile-flashcard-toolbar"><span class="text-xs text-muted-foreground">{{ flippedCards.includes(card.id) ? $t('flashcards.backPlaceholder') : $t('flashcards.frontPlaceholder') }}</span><div v-if="canWrite" class="flex items-center gap-1">
              <button type="button" data-edit-mobile-card :aria-label="$t('common.edit')" @click.stop="startEditCard(card)"><Pencil class="w-4 h-4" /></button>
              <button type="button" :aria-label="$t('common.delete')" @click.stop="handleDeleteCard(card.id)"><Trash2 class="w-4 h-4" /></button>
            </div></div>
            <button type="button" class="mobile-flashcard-content" :aria-pressed="flippedCards.includes(card.id)" @click.stop="toggleCard(card.id)">{{ flippedCards.includes(card.id) ? card.back : card.front }}<span aria-hidden="true" class="text-xs mt-2 text-muted-foreground">↻</span></button>
          </article>
          <div v-else class="absolute inset-0 w-full h-full transition-all duration-500 transform-style-3d shadow-sm rounded-xl" :class="{ 'rotate-y-180': flippedCards.includes(card.id) }">
            <div class="workspace-card absolute inset-0 w-full h-full bg-card/60 backdrop-blur-sm backface-hidden flex items-center justify-center p-4 text-center">
              <div v-if="canWrite" class="absolute top-2 right-2 flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-all z-10">
                <button type="button" data-edit-card-btn @click.stop="startEditCard(card)" class="p-1.5 text-muted-foreground hover:text-primary hover:bg-primary/10 rounded-lg transition-all">
                  <Pencil class="w-3.5 h-3.5" />
                </button>
                <button type="button" @click.stop="handleDeleteCard(card.id)" class="p-1.5 text-muted-foreground hover:text-rose-500 hover:bg-rose-500/10 rounded-lg transition-all">
                  <Trash2 class="w-3.5 h-3.5" />
                </button>
              </div>
              <span class="font-semibold text-sm text-foreground line-clamp-3">{{ card.front }}</span>
            </div>
            <div class="workspace-card absolute inset-0 w-full h-full bg-primary/5 backface-hidden rotate-y-180 flex items-center justify-center p-4 text-center shadow-inner">
              <div v-if="canWrite" class="absolute top-2 right-2 flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-all z-10">
                <button type="button" @click.stop="startEditCard(card)" class="p-1.5 text-muted-foreground hover:text-primary hover:bg-primary/10 rounded-lg transition-all">
                  <Pencil class="w-3.5 h-3.5" />
                </button>
                <button type="button" @click.stop="handleDeleteCard(card.id)" class="p-1.5 text-muted-foreground hover:text-rose-500 hover:bg-rose-500/10 rounded-lg transition-all">
                  <Trash2 class="w-3.5 h-3.5" />
                </button>
              </div>
              <span class="font-bold text-sm text-primary line-clamp-3">{{ card.back }}</span>
            </div>
          </div>
        </div>
      </div>
    </div>

    <FlashcardTest 
      v-else-if="currentView === 'test' && activeDeck" 
      :deck="activeDeck" 
      @back="currentView = 'study'" 
      @finish="handleTestFinish" 
    />
    
    <FlashcardMemoryGame 
      v-else-if="currentView === 'game' && activeDeck" 
      :deck="activeDeck" 
      @back="currentView = 'study'" 
      @finish="handleGameFinish" 
    />

    <div v-else-if="currentView === 'results'" style="--workspace-default-max:28rem" class="workspace-content mx-auto text-center space-y-6 py-12 animate-in slide-in-from-bottom-8 duration-700">
      <div class="relative inline-flex items-center justify-center w-20 h-20 rounded-full mb-2 bg-emerald-500/10 text-emerald-500 border border-emerald-500/20">
        <div class="absolute inset-0 rounded-full blur-xl opacity-40 bg-emerald-500"></div>
        <Award class="w-8 h-8 relative z-10" />
      </div>
      
      <div class="space-y-1">
        <template v-if="testResults.length > 0">
          <h2 class="text-3xl font-black tracking-tight text-foreground">{{ scorePercentage }} Puan</h2>
          <p class="text-muted-foreground font-medium text-xs">{{ $t('flashcards.scoreDesc', { correct: correctCount, total: testResults.length }) }}</p>
          <div class="w-full h-2 bg-muted/50 rounded-full overflow-hidden my-4 border border-border/50">
            <div class="h-full transition-all duration-1000" :class="scorePercentage >= 70 ? 'bg-emerald-500' : 'bg-amber-500'" :style="{ width: `${scorePercentage}%` }"></div>
          </div>
        </template>
        
        <template v-else>
          <h2 class="text-3xl font-black tracking-tight text-foreground">Tebrikler!</h2>
          <p class="text-muted-foreground font-medium text-sm mt-2">Hafıza oyununu <span class="font-bold text-primary">{{ gameScore }}</span> puan ile tamamladın.</p>
          <p v-if="gameErrors > 0" class="text-rose-500 font-bold text-[10px] uppercase tracking-widest mt-1">{{ gameErrors }} Hata</p>
          <p v-else class="text-emerald-500 font-bold text-[10px] uppercase tracking-widest mt-1">Kusursuz Performans</p>
        </template>
      </div>

      <button @click="currentView = 'study'" class="h-10 px-6 rounded-xl bg-primary text-primary-foreground font-bold text-xs hover:bg-primary/90 shadow-sm transition-all hover:-translate-y-0.5 mt-4">
        {{ $t('flashcards.backToStudyMode') }}
      </button>
    </div>

  </div>
</template>

<script setup lang="ts">
import { useSearchReveal } from '@/lib/searchNavigation'
import { useModuleAccess, useModuleLoad } from '@/lib/workspaceScope'
import { ref, computed, watch, onMounted, onBeforeUnmount, onDeactivated } from 'vue'
import { Layers, Trash2, ArrowLeft, Play, Award, CheckSquare, Pencil, Check, X } from 'lucide-vue-next'
import { useFlashcardStore, type Deck, type Flashcard } from '@/features/flashcards/stores/flashcards'
import { useUIStore } from '@/stores/ui'
import { useI18n } from 'vue-i18n'

import FlashcardTest from './FlashcardTest.vue'
import FlashcardMemoryGame from './FlashcardMemoryGame.vue'

const { canWrite } = useModuleAccess('flashcards')

const store = useFlashcardStore()
const uiStore = useUIStore()
const { t } = useI18n()

// Base State
const currentView = ref<'decks' | 'study' | 'test' | 'game' | 'results'>('decks')
const root = ref<HTMLElement|null>(null), mobileCards=ref(false)
function mobileBack(event:Event){
  if(!mobileCards.value||event.defaultPrevented||!root.value?.isConnected)return
  if(editingDeckId.value){event.preventDefault();cancelEditDeck();return}
  if(editingCardId.value){event.preventDefault();cancelEditCard();return}
  if(currentView.value==='decks')return
  event.preventDefault()
  currentView.value=currentView.value==='study'?'decks':'study'
}
onMounted(()=>{mobileCards.value=Boolean(root.value?.closest('[data-mobile-app]'));if(typeof window!=='undefined')window.addEventListener('pomodolist:mobile-back',mobileBack)})
onBeforeUnmount(()=>{if(typeof window!=='undefined')window.removeEventListener('pomodolist:mobile-back',mobileBack)})
const activeDeck = ref<Deck | null>(null)
watch(() => store.decks, decks => {
  if (!activeDeck.value || ['test', 'game', 'results'].includes(currentView.value)) return
  activeDeck.value = decks.find(deck => deck.id === activeDeck.value!.id) || null
  if (!activeDeck.value) currentView.value = 'decks'
})
watch(currentView, view => {
  if (view === 'study' && activeDeck.value) activeDeck.value = store.decks.find(deck => deck.id === activeDeck.value!.id) || null
})
const newDeckTitle = ref('')
const newDeckColor = ref('#f97316') 
const newCardFront = ref('')
const newCardBack = ref('')
const flippedCards = ref<string[]>([])
const editingDeckId = ref<string | null>(null)
const editingDeckTitle = ref('')
const editingCardId = ref<string | null>(null)
const editingCardFront = ref('')
const editingCardBack = ref('')

// Results State
const testResults = ref<{cardId: string, isCorrect: boolean}[]>([])
const gameScore = ref(0)
const gameErrors = ref(0)
onDeactivated(() => {
  newDeckTitle.value='';newCardFront.value='';newCardBack.value='';newDeckColor.value='#f97316'
  editingDeckId.value = null; editingDeckTitle.value = ''; editingCardId.value = null; editingCardFront.value = ''; editingCardBack.value = ''
  currentView.value = 'decks'; activeDeck.value = null; flippedCards.value = []
  testResults.value = []; gameScore.value = 0; gameErrors.value = 0
})

useModuleLoad(() => store.fetchDecks())

const addingDeck = ref(false)
const handleAddDeck = async () => {
  if (addingDeck.value || !newDeckTitle.value.trim()) return
  const title = newDeckTitle.value
  addingDeck.value = true
  try {
    if (!await store.addDeck(title.trim(), newDeckColor.value)) { uiStore.addToast(t('sharing.errors.SAVE_FAILED'), 'error'); return }
    uiStore.addToast('Deste eklendi', 'success')
    if (newDeckTitle.value === title) newDeckTitle.value = ''
  } catch (error) {
    uiStore.addToast('Hata', 'error')
  } finally { addingDeck.value = false }
}

const handleDeleteDeck = async (id: string) => {
  if (canWrite.value) {
    if (!await store.deleteDeck(id)) return
  }
}

const startEditDeck = (deck: Deck) => {
  if (!canWrite.value) return
  editingDeckId.value = deck.id
  editingDeckTitle.value = deck.title
}

const cancelEditDeck = () => {
  editingDeckId.value = null
  editingDeckTitle.value = ''
}

const saveEditDeck = async (id: string) => {
  if (!canWrite.value || !editingDeckTitle.value.trim()) return
  const ok = await store.updateDeck(id, { title: editingDeckTitle.value.trim() })
  if (!ok) {
    uiStore.addToast(t('sharing.errors.SAVE_FAILED'), 'error')
    return
  }
  uiStore.addToast('Deste güncellendi', 'success')
  cancelEditDeck()
}

const startEditCard = (card: Flashcard) => {
  if (!canWrite.value) return
  editingCardId.value = card.id
  editingCardFront.value = card.front
  editingCardBack.value = card.back
}

const cancelEditCard = () => {
  editingCardId.value = null
  editingCardFront.value = ''
  editingCardBack.value = ''
}

const saveEditCard = async (deckId: string, cardId: string) => {
  if (!canWrite.value || !editingCardFront.value.trim() || !editingCardBack.value.trim()) return
  const ok = await store.updateCard(deckId, cardId, {
    front: editingCardFront.value.trim(),
    back: editingCardBack.value.trim(),
  })
  if (!ok) {
    uiStore.addToast(t('sharing.errors.SAVE_FAILED'), 'error')
    return
  }
  uiStore.addToast('Kart güncellendi', 'success')
  cancelEditCard()
}

const openDeck = (deck: Deck) => {
  activeDeck.value = deck
  flippedCards.value = []
  currentView.value = 'study'
}

const focusBackInput = () => {
  const el = document.getElementById('backInput')
  if (el) el.focus()
}

const addingCard = ref(false)
const handleAddCard = async () => {
  if (addingCard.value || !activeDeck.value || !newCardFront.value.trim() || !newCardBack.value.trim()) return
  const front = newCardFront.value, back = newCardBack.value
  addingCard.value = true
  let saved = false
  try { saved = Boolean(await store.addCard(activeDeck.value.id, front.trim(), back.trim())) } finally { addingCard.value = false }
  if (!saved) return
  uiStore.addToast('Kart eklendi', 'success')
  if (newCardFront.value === front && newCardBack.value === back) {
    newCardFront.value = ''
    newCardBack.value = ''
  }
  const frontInput = document.querySelector('input[type="text"]:first-of-type') as HTMLInputElement
  if (frontInput) frontInput.focus()
}

const handleDeleteCard = async (cardId: string) => {
  if (canWrite.value && activeDeck.value) {
    if (!await store.deleteCard(activeDeck.value.id, cardId)) return
    uiStore.addToast('Kart silindi', 'deleted')
  }
}

const toggleCard = (cardId: string) => {
  const index = flippedCards.value.indexOf(cardId)
  if (index === -1) flippedCards.value.push(cardId)
  else flippedCards.value.splice(index, 1)
}

const startTest = () => {
  testResults.value = []
  gameScore.value = 0
  currentView.value = 'test'
}

const startMemoryGame = () => {
  if (!activeDeck.value || activeDeck.value.cards.length < 2) {
    uiStore.addToast('Oyun için destede en az 2 kart olmalı!', 'error')
    return
  }
  testResults.value = []
  gameScore.value = 0
  currentView.value = 'game'
}

const handleTestFinish = (results: {cardId: string, isCorrect: boolean}[]) => {
  testResults.value = results
  currentView.value = 'results'
}

const handleGameFinish = (payload: { score: number, errors: number }) => {
  gameScore.value = payload.score
  gameErrors.value = payload.errors
  currentView.value = 'results'
}

// Computed for Results
const correctCount = computed(() => testResults.value.filter(r => r.isCorrect).length)
const scorePercentage = computed(() => activeDeck.value && activeDeck.value.cards.length > 0 ? Math.round((correctCount.value / activeDeck.value.cards.length) * 100) : 0)

useSearchReveal('flashcards', async (hit, isCurrent) => { await store.fetchDecks(hit.record_id);if(!isCurrent())return;const deck=store.decks.find(d=>d.id===hit.record_id);if(deck){activeDeck.value=deck;currentView.value='study';flippedCards.value=[]} })
</script>

<style scoped>
.perspective-1000 { perspective: 1000px; }
.transform-style-3d { transform-style: preserve-3d; }
.backface-hidden { backface-visibility: hidden; }
.rotate-y-180 { transform: rotateY(180deg); }
</style>

<style src="./flashcards-mobile.css"></style>
