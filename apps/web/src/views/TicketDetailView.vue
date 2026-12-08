<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { ApiError } from '../services/api'
import QuotationPanel from '../components/QuotationPanel.vue'
import {
  clearSession,
  hasPermission,
  sessionUser,
} from '../services/session'
import TicketTrackingPanel from '../components/TicketTrackingPanel.vue'
import PartsLookupPanel from '../components/PartsLookupPanel.vue'
import TicketVehiclePanel from '../components/TicketVehiclePanel.vue'
import { getVehicleByVin, type Product, type Vehicle } from '../services/inventory'
import AssistantPanel from '../components/AssistantPanel.vue'
import {
  addInvestigation,
  changeTicketStatus,
  reopenTicket,
  type ResolutionInput,
  runTransition,
  assignTechnician,
  getCategories,
  getProblemAreas,
  OTHER_PROBLEM_AREA,
  type ProblemArea,
  changeTicketCategory,
  updateBusinessInformation,
  listInvestigations,
  listApprovedKnowledgeArticles,
  type Category,
  type KnowledgeArticleOption,
  type TicketInvestigation,
  getEligibleTechnicians,
  getTicket,
  getTicketHistory,
  updatePriority,
  getPriorities,
  getAttachments,
  uploadAttachment,
  getAttachmentUrl,
  type TicketAttachment,
  type Priority,
  type TechnicianCandidate,
  type Ticket,
  type TicketHistoryEntry,
} from '../services/tickets'

const route = useRoute()
const router = useRouter()

const ticket = ref<Ticket | null>(null)
const candidates = ref<TechnicianCandidate[]>([])
const history = ref<TicketHistoryEntry[]>([])
const priorities = ref<Priority[]>([])
const investigations = ref<TicketInvestigation[]>([])
const knowledgeArticles = ref<KnowledgeArticleOption[]>([])

const loading = ref(false)
const saving = ref(false)
const editing = ref(false)
const loadingCandidates = ref(false)
const editingPriority = ref(false)
const priorityLoading = ref(false)

const selectedId = ref<number | ''>('')
const reason = ref('')
const error = ref('')
const actionError = ref('')
const historyError = ref('')
const success = ref('')
const priorityError = ref('')
const prioritySuccess = ref('')
const selectedPriorityId = ref<number | ''>('')
const priorityReason = ref('')

// Investigaciones
const investigationActivity = ref('')
const investigationResult = ref('')
const investigationArticleId = ref<number | ''>('')
const investigationError = ref('')
const investigationSuccess = ref('')
const investigationBusy = ref(false)

// NFR-006: acciones visibles y validaciones accesibles del técnico.
const resolutionText = ref('')
const resolutionVerification = ref('')
const rootCause = ref('')
const resolutionObservations = ref('')
const resolutionArticleId = ref<number | ''>('')
const resolutionError = ref('')
const resolutionSuccess = ref('')
const technicianBusy = ref(false)
const resolutionFieldError = ref('')
const resolutionInput = ref<HTMLTextAreaElement | null>(null)
const reopenReason = ref('')
const reopenError = ref('')
const reopenSuccess = ref('')

// Paso 11: refacciones compatibles dentro del ticket.
const panelVehicle = ref<Vehicle | null>(null)
const canUsePartsPanel = computed(() => hasPermission('inventory:read'))

async function resolvePanelVehicle(current: Ticket): Promise<void> {
  panelVehicle.value = null
  if (!current.vehicleVin || !canUsePartsPanel.value) return
  try {
    panelVehicle.value = await getVehicleByVin(current.vehicleVin)
  } catch {
    // Sin moto resuelta el panel cae al catálogo general.
  }
}

/** Paso 11: copia el SKU de la refacción elegida al texto de la resolución. */
function onPartSelected(product: Product): void {
  const tag = `Refacción sugerida (SKU ${product.sku}): ${product.name}`
  resolutionText.value = resolutionText.value.trim() ? `${resolutionText.value.trim()}\n${tag}` : tag
  onResolutionInput()
}

// Paso 12: acción rápida "Preguntar a la IA sobre esta moto".
const assistantPanel = ref<InstanceType<typeof AssistantPanel> | null>(null)
const canAskAboutVehicle = computed(() => hasPermission('ai:query'))

function askAiAboutVehicle(): void {
  void assistantPanel.value?.askAboutVehicle()
}


// Cierre formal
const closeComment = ref('')
const closeError = ref('')
const closeBusy = ref(false)

const attachments = ref<TicketAttachment[]>([])
const loadingAttachments = ref(false)
const uploading = ref(false)
const attachmentError = ref('')
const attachmentSuccess = ref('')
const selectedFile = ref<File | null>(null)

const categories = ref<Category[]>([])
const problemAreas = ref<ProblemArea[]>([])
const categoryId = ref(0)
const problemArea = ref('')
const problemAreaDetail = ref('')
// Al reclasificar solo se ofrecen las activas, más la actual aunque sea del catálogo anterior.
const selectableCategories = computed(() =>
  categories.value.filter(item => item.active || item.id === ticket.value?.categoryId),
)
const editRequiresProblemArea = computed(
  () => categories.value.find(item => item.id === categoryId.value)?.requiresProblemArea ?? false,
)
const editRequiresProblemAreaDetail = computed(
  () => editRequiresProblemArea.value && problemArea.value === OTHER_PROBLEM_AREA,
)
const classificationUnchanged = computed(() =>
  !!ticket.value &&
  categoryId.value === ticket.value.categoryId &&
  (editRequiresProblemArea.value ? problemArea.value : '') === (ticket.value.problemArea ?? '') &&
  (editRequiresProblemAreaDetail.value ? problemAreaDetail.value.trim() : '') === (ticket.value.problemAreaDetail ?? ''),
)
const storeLocation = ref('')
const motorcycleModel = ref('')
const editingInformation = ref(false)
const informationError = ref('')
const informationSuccess = ref('')
const loadingInformation = ref(false)
const canEditInformation = computed(() =>
  !!ticket.value && ticket.value.status !== 'Closed' &&
  (sessionUser.value?.roles.some(role => role === 'Service Advisor' || role === 'Manager') ?? false),
)

let loadSequence = 0

const canAssign = computed(() =>
  !!ticket.value &&
  ['Open', 'Assigned'].includes(ticket.value.status) &&
  (hasPermission('tickets:read:all') || hasPermission('tickets:update'))
)

const canPrioritize = computed(() =>
  hasPermission('tickets:priority:update') &&
  !!ticket.value &&
  ticket.value.status !== 'Closed',
)

const canReadHistory = computed(() =>
  hasPermission('tickets:history:read'),
)

// FR-009: ¿puede registrar investigaciones? Mismo permiso que editar ticket.
const canAddInvestigation = computed(() =>
  hasPermission('tickets:update') &&
  !!ticket.value &&
  ticket.value.status !== 'Closed',
)

// FR-009: ¿puede ver investigaciones? El solicitante (sin staff) no las ve.
const canViewInvestigations = computed(() => {
  if (!ticket.value) return false
  const assigned = ticket.value.assignedTechnicianId === sessionUser.value?.id
  const staff = hasPermission('tickets:read:all')
  return assigned || staff
})

// FR-009: ¿puede cerrar? Visible cuando el ticket está resuelto y el usuario
// tiene tickets:close. La verificación de "asignado actual o staff" la hace el backend.
const isAssignedTechnicianOrStaff = computed(() =>
  !!ticket.value && (
    ticket.value.assignedTechnicianId === sessionUser.value?.id ||
    hasPermission('tickets:read:all')
  ),
)
const canStartWork = computed(() =>
  !!ticket.value && ticket.value.status === 'Assigned' &&
  hasPermission('tickets:status:update') && isAssignedTechnicianOrStaff.value,
)
const canResolve = computed(() =>
  !!ticket.value && ticket.value.status === 'In Progress' &&
  hasPermission('tickets:resolve') && isAssignedTechnicianOrStaff.value,
)
const canReopenWork = computed(() =>
  !!ticket.value && ticket.value.status === 'Resolved' &&
  hasPermission('tickets:status:update') && isAssignedTechnicianOrStaff.value,
)
const isPreviousResolution = computed(() =>
  !!ticket.value?.resolution && !['Resolved', 'Closed'].includes(ticket.value.status),
)

const canCloseTicket = computed(() =>
  hasPermission('tickets:close') &&
  !!ticket.value &&
  ticket.value.status === 'Resolved',
)

const selectedTechnician = computed(() =>
  candidates.value.find((item) => item.id === selectedId.value),
)

const alternatives = computed(() =>
  candidates.value.filter((item) => item.id !== ticket.value?.assignedTechnicianId),
)

const currentPriority = computed(() => {
  if (!ticket.value?.priorityId) return null
  return priorities.value.find(p => p.id === ticket.value?.priorityId) ?? null
})

// FR-009: ¿la resolución actual tiene un artículo de conocimiento referenciado?
const resolutionKnowledgeArticle = computed(() => {
  if (!ticket.value?.knowledgeArticleId) return null
  return knowledgeArticles.value.find(a => a.id === ticket.value?.knowledgeArticleId) ?? null
})

function technicianLabel(id: number | null): string {
  if (id === null) return 'Sin asignar'
  if (
    id === ticket.value?.assignedTechnicianId &&
    ticket.value?.assignedTechnicianName
  ) {
    return ticket.value.assignedTechnicianName
  }
  if (id === sessionUser.value?.id) {
    return sessionUser.value.name
  }
  return candidates.value.find((item) => item.id === id)?.name ?? `Técnico #${id}`
}

function statusLabel(value: string): string {
  const labels: Record<string, string> = {
    Open: 'Abierto',
    Assigned: 'Asignado',
    'In Progress': 'En progreso',
    Resolved: 'Resuelto',
    Closed: 'Cerrado',
  }
  return labels[value] ?? value
}

function formatDate(value: string): string {
  return new Date(value).toLocaleString('es-MX', {
    dateStyle: 'short',
    timeStyle: 'medium',
  })
}

function historyDescription(entry: TicketHistoryEntry): string {
  if (entry.action === 'assigned') {
    const previous = typeof entry.from === 'number' ? technicianLabel(entry.from) : 'Sin asignar'
    const next = typeof entry.to === 'number' ? technicianLabel(entry.to) : 'Sin asignar'
    return `${previous} → ${next}`
  }
  if (entry.action === 'created') return 'Ticket creado'
  if (entry.action === 'status_changed')
    return `Estado: ${statusLabel(String(entry.from))} → ${statusLabel(String(entry.to))}`
  if (entry.action === 'reopened')
    return `Reapertura: ${statusLabel(String(entry.from))} → ${statusLabel(String(entry.to))}`
  if (entry.action === 'investigation_logged') return 'Actividad de investigación registrada'
  if (entry.action === 'priority_changed') {
    const fromPriority = typeof entry.from === 'number'
      ? priorities.value.find(p => p.id === entry.from)?.name ?? `Prioridad #${entry.from}`
      : 'Sin prioridad'
    const toPriority = typeof entry.to === 'number'
      ? priorities.value.find(p => p.id === entry.to)?.name ?? `Prioridad #${entry.to}`
      : 'Sin prioridad'
    return `Prioridad: ${fromPriority} → ${toPriority}`
  }
  if (entry.action === 'deadline_changed') {
    const previous = typeof entry.from === 'string' ? formatDate(entry.from) : 'Sin plazo'
    const next = typeof entry.to === 'string' ? formatDate(entry.to) : 'Sin plazo'
    return `Plazo: ${previous} → ${next}`
  }
  if (entry.action === 'progress_update') return `Avance: ${String(entry.to)}`
  const labels: Record<string, string> = {
    updated: 'Ticket actualizado',
    closed_comment: 'Comentario de cierre',
  }
  return labels[entry.action] ?? entry.action
}

async function handleAccessError(cause: unknown): Promise<boolean> {
  if (!(cause instanceof ApiError)) return false
  if (cause.status === 401) {
    ticket.value = null
    history.value = []
    candidates.value = []
    priorities.value = []
    investigations.value = []
    clearSession()
    await router.replace('/login')
    return true
  }
  if (cause.status === 403 || cause.status === 404) {
    ticket.value = null
    history.value = []
    candidates.value = []
    priorities.value = []
    investigations.value = []
    editing.value = false
    error.value = cause.message
    return true
  }
  return false
}

async function loadHistory(id: number, sequence: number) {
  historyError.value = ''
  if (!canReadHistory.value) {
    history.value = []
    return
  }
  try {
    const result = await getTicketHistory(id)
    if (sequence === loadSequence) history.value = result
  } catch (cause) {
    if (sequence !== loadSequence) return
    if (await handleAccessError(cause)) return
    historyError.value = cause instanceof Error ? cause.message : 'No se pudo cargar el historial.'
  }
}

async function loadInvestigations(id: number, sequence: number) {
  if (!canViewInvestigations.value) {
    investigations.value = []
    return
  }
  try {
    const result = await listInvestigations(id)
    if (sequence === loadSequence) investigations.value = result
  } catch (cause) {
    if (sequence !== loadSequence) return
    if (await handleAccessError(cause)) return
    // Las investigaciones son opcionales; si fallan, no bloqueamos la vista.
    investigations.value = []
  }
}

async function loadKnowledgeArticles() {
  if (!hasPermission('knowledge:read')) {
    knowledgeArticles.value = []
    return
  }
  try {
    knowledgeArticles.value = await listApprovedKnowledgeArticles()
  } catch {
    knowledgeArticles.value = []
  }
}

async function loadPriorities() {
  if (priorities.value.length > 0) return
  priorityLoading.value = true
  try {
    priorities.value = await getPriorities()
  } catch {
    // Si falla, el selector simplemente estará vacío
  } finally {
    priorityLoading.value = false
  }
}

async function loadTicket() {
  const sequence = ++loadSequence
  const id = Number(route.params.id)

  editingInformation.value = false
  informationError.value = ''
  informationSuccess.value = ''
  ticket.value = null
  history.value = []
  candidates.value = []
  priorities.value = []
  investigations.value = []
  selectedId.value = ''
  reason.value = ''
  editing.value = false
  error.value = ''
  actionError.value = ''
  success.value = ''
  historyError.value = ''
  priorityError.value = ''
  prioritySuccess.value = ''
  editingPriority.value = false
  selectedPriorityId.value = ''
  priorityReason.value = ''
  investigationActivity.value = ''
  investigationResult.value = ''
  investigationArticleId.value = ''
  investigationError.value = ''
  investigationSuccess.value = ''
  closeComment.value = ''
  closeError.value = ''
  resolutionText.value = ''
  resolutionVerification.value = ''
  rootCause.value = ''
  resolutionObservations.value = ''
  resolutionArticleId.value = ''
  resolutionError.value = ''
  resolutionSuccess.value = ''
  resolutionFieldError.value = ''
  reopenReason.value = ''
  reopenError.value = ''
  reopenSuccess.value = ''
  loading.value = true

  try {
    if (!Number.isSafeInteger(id) || id <= 0) {
      throw new Error('El identificador del ticket no es válido.')
    }
    const result = await getTicket(id)
    if (sequence !== loadSequence) return
    if (!('version' in result)) {
      await router.replace(`/my-tickets/${id}`)
      return
    }
    ticket.value = result
    await resolvePanelVehicle(result)
    if (canPrioritize.value) await loadPriorities()
    await loadKnowledgeArticles()
    await loadHistory(id, sequence)
    await loadInvestigations(id, sequence)
    await loadAttachments(id)
    await loadClassificationCatalog()
  } catch (cause) {
    if (sequence !== loadSequence) return
    if (await handleAccessError(cause)) return
    error.value = cause instanceof Error ? cause.message : 'No se pudo cargar el ticket.'
  } finally {
    if (sequence === loadSequence) loading.value = false
  }
}

async function openAssignment() {
  if (!ticket.value || !canAssign.value || loadingCandidates.value || saving.value) return
  const id = ticket.value.id
  const sequence = loadSequence
  loadingCandidates.value = true
  actionError.value = ''
  success.value = ''
  selectedId.value = ''
  reason.value = ''
  try {
    const result = await getEligibleTechnicians(id)
    if (sequence !== loadSequence) return
    candidates.value = result
    editing.value = true
  } catch (cause) {
    if (sequence !== loadSequence) return
    if (await handleAccessError(cause)) return
    actionError.value = cause instanceof Error ? cause.message : 'No se pudieron consultar los técnicos.'
  } finally {
    loadingCandidates.value = false
  }
}

function cancelAssignment() {
  if (saving.value) return
  editing.value = false
  selectedId.value = ''
  reason.value = ''
  actionError.value = ''
}

async function saveAssignment() {
  if (!ticket.value || !canAssign.value || saving.value || !selectedTechnician.value) return
  const confirmed = window.confirm(
    `¿Confirmas asignar el ticket #${ticket.value.id} a ${selectedTechnician.value.name}?`,
  )
  if (!confirmed) return
  const sequence = loadSequence
  saving.value = true
  actionError.value = ''
  success.value = ''
  try {
    const saved = await assignTechnician(ticket.value.id, {
      technicianId: selectedTechnician.value.id,
      expectedVersion: ticket.value.version,
      ...(reason.value.trim() ? { reason: reason.value.trim() } : {}),
    })
    if (sequence !== loadSequence) return
    ticket.value = saved
    editing.value = false
    selectedId.value = ''
    reason.value = ''
    success.value = 'Asignación guardada correctamente.'
    await loadHistory(saved.id, sequence)
  } catch (cause) {
    if (sequence !== loadSequence) return
    if (await handleAccessError(cause)) return
    if (cause instanceof ApiError && cause.status === 409) {
      await loadTicket()
      actionError.value = 'No se guardó el cambio. Revisa el responsable y estado actuales antes de volver a intentar.'
      return
    }
    actionError.value = cause instanceof Error ? cause.message : 'No se pudo guardar la asignación.'
  } finally {
    saving.value = false
  }
}

function openPriorityEditor() {
  if (!ticket.value || !canPrioritize.value) return
  selectedPriorityId.value = ticket.value.priorityId ?? ''
  priorityReason.value = ''
  editingPriority.value = true
  priorityError.value = ''
  prioritySuccess.value = ''
}

function cancelPriorityEdit() {
  editingPriority.value = false
  selectedPriorityId.value = ''
  priorityReason.value = ''
  priorityError.value = ''
}

async function savePriority() {
  if (!ticket.value || !canPrioritize.value || saving.value || !selectedPriorityId.value) return
  const sequence = loadSequence
  saving.value = true
  priorityError.value = ''
  prioritySuccess.value = ''
  try {
    const saved = await updatePriority(ticket.value.id, {
      priorityId: Number(selectedPriorityId.value),
      expectedVersion: ticket.value.version,
      ...(priorityReason.value.trim() ? { reason: priorityReason.value.trim() } : {}),
    })
    if (sequence !== loadSequence) return
    ticket.value = saved
    editingPriority.value = false
    selectedPriorityId.value = ''
    priorityReason.value = ''
    prioritySuccess.value = 'Prioridad actualizada correctamente.'
    await loadHistory(saved.id, sequence)
  } catch (cause) {
    if (sequence !== loadSequence) return
    if (await handleAccessError(cause)) return
    if (cause instanceof ApiError && cause.status === 409) {
      await loadTicket()
      priorityError.value = 'No se guardó el cambio. Revisa la prioridad actual antes de volver a intentar.'
      return
    }
    priorityError.value = cause instanceof Error ? cause.message : 'No se pudo guardar la prioridad.'
  } finally {
    saving.value = false
  }
}

// FR-009: registrar una actividad de investigación
async function submitInvestigation() {
  if (!ticket.value || investigationBusy.value) return
  if (!investigationActivity.value.trim() || !investigationResult.value.trim()) {
    investigationError.value = 'La actividad y el resultado son obligatorios.'
    return
  }
  investigationBusy.value = true
  investigationError.value = ''
  investigationSuccess.value = ''
  try {
    await addInvestigation(ticket.value.id, {
      activity: investigationActivity.value.trim(),
      result: investigationResult.value.trim(),
      ...(investigationArticleId.value !== '' ? { knowledgeArticleId: Number(investigationArticleId.value) } : {}),
    })
    investigationActivity.value = ''
    investigationResult.value = ''
    investigationArticleId.value = ''
    investigationSuccess.value = 'Investigación registrada.'
    await loadInvestigations(ticket.value.id, loadSequence)
    await loadHistory(ticket.value.id, loadSequence)
  } catch (cause) {
    if (await handleAccessError(cause)) return
    investigationError.value = cause instanceof Error ? cause.message : 'No se pudo registrar la investigación.'
  } finally {
    investigationBusy.value = false
  }
}

// FR-009: cierre formal con revisión previa de la resolución
async function submitClose() {
  if (!ticket.value || closeBusy.value || !canCloseTicket.value) return
  closeBusy.value = true
  closeError.value = ''
  try {
    // Reutilizamos runTransition via el endpoint /close del backend
    const base = (import.meta.env.VITE_API_URL || 'http://localhost:3000/api/v1').replace(/\/$/, '')
    const token = sessionStorage.getItem('omnidesk.token')
    const res = await fetch(`${base}/tickets/${ticket.value.id}/close`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(closeComment.value.trim() ? { comment: closeComment.value.trim() } : {}),
    })
    if (!res.ok) {
      const error = await res.json().catch(() => ({}))
      throw new ApiError(error.error?.message || 'No se pudo cerrar el ticket.', res.status)
    }
    closeComment.value = ''
    await loadTicket()
  } catch (cause) {
    if (await handleAccessError(cause)) return
    closeError.value = cause instanceof Error ? cause.message : 'No se pudo cerrar el ticket.'
  } finally {
    closeBusy.value = false
  }
}

/** Catálogos para mostrar el nombre de la categoría; si fallan, la vista sigue funcionando. */
async function loadClassificationCatalog() {
  try {
    const [categoriesResult, areasResult] = await Promise.all([getCategories(), getProblemAreas()])
    categories.value = categoriesResult.data
    problemAreas.value = areasResult.data
  } catch {
    // Se muestra "#id" como antes; al editar se vuelve a intentar.
  }
}

async function openInformation() {
  if (!ticket.value || saving.value || loadingInformation.value || !canEditInformation.value) return
  const sequence = loadSequence
  loadingInformation.value = true
  informationError.value = ''
  informationSuccess.value = ''
  try {
    const [result, areasResult] = await Promise.all([getCategories(), getProblemAreas()])
    if (sequence !== loadSequence || !ticket.value) return
    categories.value = result.data
    problemAreas.value = areasResult.data
    categoryId.value = ticket.value.categoryId
    problemArea.value = ticket.value.problemArea ?? ''
    problemAreaDetail.value = ticket.value.problemAreaDetail ?? ''
    storeLocation.value = ticket.value.storeLocation ?? ''
    motorcycleModel.value = ticket.value.motorcycleModel ?? ''
    editingInformation.value = true
  } catch (cause) {
    if (sequence !== loadSequence || await handleAccessError(cause)) return
    informationError.value = cause instanceof Error ? cause.message : 'No se pudieron cargar las categorías.'
  } finally {
    loadingInformation.value = false
  }
}

async function saveInformation(kind: 'category' | 'business') {
  if (!ticket.value || saving.value || !canEditInformation.value) return
  informationError.value = ''
  informationSuccess.value = ''
  if (kind === 'category' && !categories.value.some(item => item.id === categoryId.value && item.active)) {
    informationError.value = 'Selecciona una categoría válida.'
    return
  }
  if (kind === 'category' && editRequiresProblemArea.value && !problemArea.value) {
    informationError.value = 'Selecciona el sistema afectado de la motocicleta.'
    return
  }
  if (kind === 'category' && editRequiresProblemAreaDetail.value && !problemAreaDetail.value.trim()) {
    informationError.value = 'Describe brevemente el sistema afectado.'
    return
  }
  if (kind === 'business' && (!storeLocation.value.trim() || !motorcycleModel.value.trim())) {
    informationError.value = 'La tienda y el modelo son obligatorios.'
    return
  }
  const sequence = loadSequence
  const current = ticket.value
  saving.value = true
  let committed = false
  try {
    if (kind === 'category') {
      await changeTicketCategory(current.id, {
        categoryId: categoryId.value,
        problemArea: editRequiresProblemArea.value ? problemArea.value : undefined,
        problemAreaDetail: editRequiresProblemAreaDetail.value ? problemAreaDetail.value.trim() : undefined,
      })
    } else {
      await updateBusinessInformation(current.id, {
        storeLocation: storeLocation.value.trim(),
        motorcycleModel: motorcycleModel.value.trim(),
        version: current.version,
      })
    }
    committed = true
    const refreshed = await getTicket(current.id)
    if (sequence !== loadSequence) return
    ticket.value = refreshed
    editingInformation.value = false
    informationSuccess.value = 'Cambio guardado correctamente.'
    await loadHistory(current.id, sequence)
  } catch (cause) {
    if (sequence !== loadSequence || await handleAccessError(cause)) return
    if (cause instanceof ApiError && cause.status === 409) {
      await loadTicket()
      informationError.value = 'El ticket cambió. Revisa los datos actuales y vuelve a editar.'
    } else if (committed) {
      editingInformation.value = false
      ticket.value = null
      error.value = 'El cambio se guardó, pero no se pudo actualizar el detalle. Pulsa Reintentar.'
    } else {
      informationError.value = cause instanceof Error ? cause.message : 'No se pudo guardar el cambio.'
    }
  } finally {
    saving.value = false
  }
}

async function loadAttachments(id: number) {
  loadingAttachments.value = true
  attachmentError.value = ''
  try {
    attachments.value = await getAttachments(id)
  } catch (cause) {
    if (cause instanceof ApiError && cause.status === 403) {
      attachments.value = []
    } else if (cause instanceof ApiError && cause.status !== 404) {
      attachmentError.value = cause.message
    }
  } finally {
    loadingAttachments.value = false
  }
}

function handleFileSelect(event: Event) {
  const input = event.target as HTMLInputElement
  selectedFile.value = input.files?.[0] ?? null
}

async function handleUpload() {
  if (!ticket.value || !selectedFile.value || uploading.value) return
  uploading.value = true
  attachmentError.value = ''
  attachmentSuccess.value = ''
  try {
    await uploadAttachment(ticket.value.id, selectedFile.value)
    selectedFile.value = null
    const input = document.getElementById('file-input') as HTMLInputElement
    if (input) input.value = ''
    attachmentSuccess.value = 'Archivo subido correctamente.'
    await loadAttachments(ticket.value.id)
    await loadHistory(ticket.value.id, loadSequence)
  } catch (cause) {
    attachmentError.value = cause instanceof Error ? cause.message : 'Error al subir archivo.'
  } finally {
    uploading.value = false
  }
}

async function handleDownload(att: TicketAttachment) {
  try {
    const url = await getAttachmentUrl(ticket.value!.id, att.id)
    const link = document.createElement('a')
    link.href = url
    link.download = att.originalName
    document.body.append(link)
    link.click()
    link.remove()
    setTimeout(() => URL.revokeObjectURL(url), 10000)
  } catch (cause) {
    attachmentError.value = cause instanceof Error ? cause.message : 'Error al descargar.'
  }
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function isPreviewable(mimeType: string): boolean {
  return ['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'application/pdf'].includes(mimeType)
}

async function handlePreview(att: TicketAttachment) {
  try {
    const url = await getAttachmentUrl(ticket.value!.id, att.id)
    window.open(url, '_blank')
    setTimeout(() => URL.revokeObjectURL(url), 30000)
  } catch (cause) {
    attachmentError.value = cause instanceof Error ? cause.message : 'Error al previsualizar.'
  }
}

// NFR-006 / FR-009: iniciar trabajo, resolver y reabrir respetando los contratos nuevos.
async function startWork() {
  if (!ticket.value || !canStartWork.value || technicianBusy.value) return
  const sequence = loadSequence
  technicianBusy.value = true
  resolutionError.value = ''
  try {
    const updated = await changeTicketStatus(ticket.value.id, 'In Progress')
    if (sequence !== loadSequence) return
    ticket.value = updated
    resolutionSuccess.value = 'Trabajo iniciado correctamente.'
    await loadHistory(updated.id, sequence)
  } catch (cause) {
    if (sequence !== loadSequence || await handleAccessError(cause)) return
    resolutionError.value = cause instanceof Error ? cause.message : 'No se pudo iniciar el trabajo.'
  } finally {
    technicianBusy.value = false
  }
}

function onResolutionInput() {
  if (resolutionText.value.trim().length >= 5) resolutionFieldError.value = ''
}

async function submitResolution() {
  if (!ticket.value || !canResolve.value || technicianBusy.value) return
  const resolution = resolutionText.value.trim()
  const verification = resolutionVerification.value.trim()
  if (resolution.length < 5 || resolution.length > 5000) {
    resolutionFieldError.value = `La resolución debe tener entre 5 y 5000 caracteres. Actualmente tiene ${resolution.length}.`
    await nextTick()
    resolutionInput.value?.focus()
    return
  }
  if (!verification) {
    resolutionError.value = 'Describe cómo comprobaste que el problema quedó solucionado.'
    return
  }
  const current = ticket.value
  if (!window.confirm(`¿Confirmas registrar la resolución del ticket #${current.id}?`)) return
  const sequence = loadSequence
  technicianBusy.value = true
  resolutionError.value = ''
  resolutionSuccess.value = ''
  try {
    const input: ResolutionInput = {
      resolution,
      resolutionVerification: verification,
      ...(rootCause.value.trim() ? { rootCause: rootCause.value.trim() } : {}),
      ...(resolutionObservations.value.trim() ? { observations: resolutionObservations.value.trim() } : {}),
      ...(resolutionArticleId.value !== '' ? { knowledgeArticleId: Number(resolutionArticleId.value) } : {}),
    }
    const updated = await runTransition(
      current.id,
      { to: 'Resolved', via: 'resolution', requiresResolution: true },
      { expectedVersion: current.version, resolution: input },
      current.status,
    )
    if (sequence !== loadSequence) return
    ticket.value = updated
    resolutionText.value = ''
    resolutionVerification.value = ''
    rootCause.value = ''
    resolutionObservations.value = ''
    resolutionArticleId.value = ''
    resolutionSuccess.value = 'Resolución registrada correctamente.'
    await loadHistory(updated.id, sequence)
  } catch (cause) {
    if (sequence !== loadSequence || await handleAccessError(cause)) return
    resolutionError.value = cause instanceof Error ? cause.message : 'No se pudo registrar la resolución.'
  } finally {
    technicianBusy.value = false
  }
}

async function submitReopen() {
  if (!ticket.value || !canReopenWork.value || technicianBusy.value) return
  const reason = reopenReason.value.trim()
  if (!reason) {
    reopenError.value = 'Indica el motivo por el que necesitas reabrir el trabajo.'
    return
  }
  const current = ticket.value
  if (!window.confirm(`¿Confirmas reabrir el ticket #${current.id}?`)) return
  const sequence = loadSequence
  technicianBusy.value = true
  reopenError.value = ''
  reopenSuccess.value = ''
  try {
    const updated = await reopenTicket(current.id, { reason, expectedVersion: current.version })
    if (sequence !== loadSequence) return
    ticket.value = updated
    reopenReason.value = ''
    reopenSuccess.value = 'Trabajo reabierto correctamente.'
    await loadHistory(updated.id, sequence)
  } catch (cause) {
    if (sequence !== loadSequence || await handleAccessError(cause)) return
    reopenError.value = cause instanceof Error ? cause.message : 'No se pudo reabrir el trabajo.'
  } finally {
    technicianBusy.value = false
  }
}

watch(
  () => route.params.id,
  () => { void loadTicket() },
  { immediate: true },
)
</script>

<template>
  <main class="detail-page">
    <div class="container">
      <RouterLink to="/tickets">← Volver a tickets</RouterLink>

      <p v-if="loading" role="status">Cargando ticket…</p>
      <p v-if="error" class="error" role="alert">{{ error }}</p>

      <template v-if="ticket && !loading">
        <header>
          <span class="brand">OmniDesk · Ticket #{{ ticket.id }}</span>
          <h1>{{ ticket.title }}</h1>
          <p>
            Estado:
            <span class="badge">{{ statusLabel(ticket.status) }}</span>
            <span v-if="ticket.isOverdue" class="badge overdue" data-testid="overdue-badge">Vencido</span>
          </p>
        </header>

        <section class="card">
          <h2>Descripción</h2>
          <p class="description">{{ ticket.description }}</p>
          <p>Creado: {{ formatDate(ticket.createdAt) }}</p>
          <p>Plazo: {{ ticket.dueDate ? formatDate(ticket.dueDate) : 'Sin plazo definido' }}</p>
        </section>

        <!-- FR-009: sección de investigaciones (notas internas del equipo de soporte) -->
        <section v-if="canViewInvestigations" class="card investigations">
          <h2>Investigación</h2>
          <p class="hint">
            Registra las actividades y pruebas realizadas. El solicitante no ve estas notas (son internas).
          </p>

          <p v-if="investigationSuccess" class="success" role="status">{{ investigationSuccess }}</p>
          <p v-if="investigationError" class="error" role="alert">{{ investigationError }}</p>

          <ol v-if="investigations.length" class="investigations-list">
            <li v-for="inv in investigations" :key="inv.id">
              <p><strong>Actividad:</strong> {{ inv.activity }}</p>
              <p><strong>Resultado:</strong> {{ inv.result }}</p>
              <p v-if="inv.knowledgeArticleTitle" class="hint">
                Artículo de conocimiento: {{ inv.knowledgeArticleTitle }}
              </p>
              <small>{{ inv.authorName ?? `Usuario #${inv.authorId}` }} · {{ formatDate(inv.createdAt) }}</small>
            </li>
          </ol>
          <p v-else class="hint">Sin investigaciones registradas.</p>

          <form v-if="canAddInvestigation" @submit.prevent="submitInvestigation">
            <label for="inv-activity">Actividad o prueba realizada *</label>
            <textarea
              id="inv-activity"
              v-model="investigationActivity"
              rows="3"
              maxlength="5000"
              :disabled="investigationBusy"
              placeholder="Describe la actividad o prueba que realizaste."
            />

            <label for="inv-result">Resultado observado *</label>
            <textarea
              id="inv-result"
              v-model="investigationResult"
              rows="3"
              maxlength="5000"
              :disabled="investigationBusy"
              placeholder="Describe el resultado que observaste."
            />

            <label v-if="knowledgeArticles.length" for="inv-article">Artículo de conocimiento utilizado (opcional)</label>
            <select
              v-if="knowledgeArticles.length"
              id="inv-article"
              v-model="investigationArticleId"
              :disabled="investigationBusy"
            >
              <option value="">Sin artículo</option>
              <option v-for="article in knowledgeArticles" :key="article.id" :value="article.id">
                {{ article.title }}
              </option>
            </select>

            <button :disabled="investigationBusy">
              {{ investigationBusy ? 'Guardando…' : 'Registrar investigación' }}
            </button>
          </form>
        </section>

        <TicketTrackingPanel :ticket="ticket" @changed="loadTicket" />

        <!-- Paso 12: motocicleta vinculada (solo con inventory:read). -->
        <section
          v-if="canUsePartsPanel"
          class="card"
          data-testid="ticket-vehicle-section"
        >
          <TicketVehiclePanel
            :ticket="ticket"
            :vehicle="panelVehicle"
            :can-ask-ai="canAskAboutVehicle"
            @ask-ai="askAiAboutVehicle"
          />
        </section>

        <!-- Paso 11: refacciones compatibles para este ticket (inventario). -->
        <section
          v-if="canUsePartsPanel && ticket.status !== 'Closed'"
          class="card"
          data-testid="ticket-parts-panel"
        >
          <PartsLookupPanel :vehicle="panelVehicle" compact @select="onPartSelected" />
        </section>

        <!-- NFR-006 + FR-009: atención del ticket con requisitos de verificación. -->
        <section v-if="canStartWork || canResolve || canReopenWork" class="card technician-actions" :aria-busy="technicianBusy">
          <h2>Atención del ticket</h2>
          <p v-if="resolutionSuccess" class="success" role="status">{{ resolutionSuccess }}</p>
          <p v-if="resolutionError" class="error" role="alert">{{ resolutionError }}</p>
          <button v-if="canStartWork" type="button" :disabled="technicianBusy" @click="startWork">
            {{ technicianBusy ? 'Actualizando…' : 'Iniciar trabajo' }}
          </button>

          <form v-if="canResolve" novalidate @submit.prevent="submitResolution">
            <label for="resolution-text">Solución aplicada *</label>
            <p id="resolution-help" class="hint">Describe la solución en español, entre 5 y 5000 caracteres.</p>
            <textarea id="resolution-text" ref="resolutionInput" v-model="resolutionText" rows="5" minlength="5" maxlength="5000" :disabled="technicianBusy" :aria-invalid="!!resolutionFieldError" :aria-describedby="resolutionFieldError ? 'resolution-help resolution-error' : 'resolution-help'" @input="onResolutionInput" />
            <p v-if="resolutionFieldError" id="resolution-error" class="field-error" role="alert">{{ resolutionFieldError }}</p>
            <p class="hint">{{ resolutionText.length }} / 5000 caracteres</p>
            <label for="resolution-verification">Comprobación del resultado *</label>
            <textarea id="resolution-verification" v-model="resolutionVerification" rows="3" :disabled="technicianBusy" placeholder="¿Cómo verificaste que quedó solucionado?" />
            <label for="resolution-cause">Causa identificada (opcional)</label>
            <textarea id="resolution-cause" v-model="rootCause" rows="2" :disabled="technicianBusy" />
            <label for="resolution-observations">Observaciones (opcional)</label>
            <textarea id="resolution-observations" v-model="resolutionObservations" rows="2" :disabled="technicianBusy" />
            <template v-if="knowledgeArticles.length">
              <label for="resolution-article">Artículo de conocimiento (opcional)</label>
              <select id="resolution-article" v-model="resolutionArticleId" :disabled="technicianBusy">
                <option value="">Sin artículo</option>
                <option v-for="article in knowledgeArticles" :key="article.id" :value="article.id">{{ article.title }}</option>
              </select>
            </template>
            <button type="submit" :disabled="technicianBusy">{{ technicianBusy ? 'Guardando…' : 'Registrar resolución' }}</button>
          </form>

          <form v-if="canReopenWork" novalidate @submit.prevent="submitReopen">
            <label for="reopen-reason">Motivo de reapertura *</label>
            <textarea id="reopen-reason" v-model="reopenReason" rows="3" :disabled="technicianBusy" placeholder="Explica por qué es necesario continuar el trabajo" />
            <p v-if="reopenError" class="error" role="alert">{{ reopenError }}</p>
            <p v-if="reopenSuccess" class="success" role="status">{{ reopenSuccess }}</p>
            <button type="submit" :disabled="technicianBusy">{{ technicianBusy ? 'Reabriendo…' : 'Reabrir trabajo' }}</button>
          </form>
        </section>

        <section v-if="ticket.resolution" class="card">
          <h2>{{ isPreviousResolution ? 'Resolución anterior' : 'Resolución registrada' }}</h2>
          <p v-if="isPreviousResolution" class="previous-resolution-note">Esta solución corresponde a una atención anterior. El trabajo actual continúa en progreso.</p>
          <p class="description">{{ ticket.resolution }}</p>
          <p v-if="ticket.resolutionVerification"><strong>Comprobación:</strong> {{ ticket.resolutionVerification }}</p>
          <p v-if="ticket.resolvedAt">Fecha de resolución: {{ formatDate(ticket.resolvedAt) }}</p>
        </section>

        <!-- FR-009: cierre formal con revisión de la resolución -->
        <section v-if="canCloseTicket" class="card closure">
          <h2>Cierre formal</h2>
          <p class="hint">
            Revisa la resolución antes de cerrar. Una vez cerrado, el ticket no se puede modificar
            (no se puede reabrir después del cierre).
          </p>

          <div class="resolution-review">
            <h3>Solución aplicada</h3>
            <p class="description">{{ ticket.resolution }}</p>

            <h3>Comprobación del resultado</h3>
            <p class="description">{{ ticket.resolutionVerification }}</p>

            <h3 v-if="ticket.rootCause">Causa identificada</h3>
            <p v-if="ticket.rootCause" class="description">{{ ticket.rootCause }}</p>

            <h3 v-if="ticket.resolutionObservations">Observaciones</h3>
            <p v-if="ticket.resolutionObservations" class="description">{{ ticket.resolutionObservations }}</p>

            <h3 v-if="ticket.knowledgeArticleId">Artículo de conocimiento utilizado</h3>
            <p v-if="ticket.knowledgeArticleId" class="description">
              {{ resolutionKnowledgeArticle?.title ?? `Artículo #${ticket.knowledgeArticleId}` }}
            </p>

            <p><strong>Resuelto por:</strong> {{ technicianLabel(ticket.assignedTechnicianId) }}</p>
            <p v-if="ticket.resolvedAt"><strong>Fecha de resolución:</strong> {{ formatDate(ticket.resolvedAt) }}</p>
          </div>

          <form @submit.prevent="submitClose">
            <label for="close-comment">Comentario de cierre (opcional)</label>
            <textarea
              id="close-comment"
              v-model="closeComment"
              rows="2"
              maxlength="1000"
              :disabled="closeBusy"
              placeholder="Observación o motivo del cierre, si la política lo exige."
            />
            <p v-if="closeError" class="error" role="alert">{{ closeError }}</p>
            <button :disabled="closeBusy">
              {{ closeBusy ? 'Cerrando…' : 'Cerrar ticket' }}
            </button>
          </form>
        </section>

        <section class="card" :aria-busy="saving || loadingInformation">
          <h2>Clasificación e información comercial</h2>
          <p>Categoría: {{ categories.find(item => item.id === ticket?.categoryId)?.name ?? `#${ticket.categoryId}` }}</p>
          <p v-if="ticket.problemArea" data-testid="ticket-problem-area">
            Sistema afectado: {{ ticket.problemArea }}<template v-if="ticket.problemAreaDetail"> ({{ ticket.problemAreaDetail }})</template>
          </p>
          <p>Tienda o ubicación: {{ ticket.storeLocation || 'Sin registrar' }}</p>
          <p>Modelo de motocicleta: {{ ticket.motorcycleModel || 'Sin registrar' }}</p>
          <p v-if="informationError" class="error" role="alert">{{ informationError }}</p>
          <p v-if="informationSuccess" class="success" role="status">{{ informationSuccess }}</p>
          <button v-if="canEditInformation && !editingInformation" :disabled="saving || loadingInformation" @click="openInformation">
            {{ loadingInformation ? 'Cargando…' : 'Editar clasificación e información' }}
          </button>
          <template v-if="editingInformation && canEditInformation">
            <form @submit.prevent="saveInformation('category')">
              <label for="ticket-category">Categoría</label>
              <select id="ticket-category" v-model="categoryId" required :disabled="saving">
                <option
                  v-for="category in selectableCategories"
                  :key="category.id"
                  :value="category.id"
                  :disabled="!category.active"
                >{{ category.name }}{{ category.active ? '' : ' (ya no disponible)' }}</option>
              </select>
              <template v-if="editRequiresProblemArea">
                <label for="ticket-problem-area">Sistema afectado *</label>
                <select id="ticket-problem-area" v-model="problemArea" required :disabled="saving">
                  <option value="" disabled>Selecciona el sistema</option>
                  <option v-for="area in problemAreas" :key="area.name" :value="area.name">{{ area.name }}</option>
                </select>
              </template>
              <template v-if="editRequiresProblemAreaDetail">
                <label for="ticket-problem-area-detail">¿Qué sistema? *</label>
                <input id="ticket-problem-area-detail" v-model="problemAreaDetail" required maxlength="200" :disabled="saving" />
              </template>
              <button :disabled="saving || classificationUnchanged">Guardar categoría</button>
            </form>
            <form @submit.prevent="saveInformation('business')">
              <label for="ticket-store">Tienda o ubicación *</label>
              <input id="ticket-store" v-model="storeLocation" required maxlength="200" :disabled="saving" />
              <label for="ticket-model">Modelo de motocicleta *</label>
              <input id="ticket-model" v-model="motorcycleModel" required maxlength="200" :disabled="saving" />
              <button :disabled="saving">Guardar información comercial</button>
            </form>
            <button class="secondary" :disabled="saving" @click="editingInformation = false">Cancelar</button>
          </template>
        </section>

        <section class="card" :aria-busy="saving || priorityLoading">
          <h2>Prioridad</h2>
          <p class="responsible">
            {{ currentPriority ? `${currentPriority.name} - ${currentPriority.description}` : 'Pendiente de priorización' }}
          </p>
          <p v-if="prioritySuccess" class="success" role="status">{{ prioritySuccess }}</p>
          <p v-if="priorityError" class="error" role="alert">{{ priorityError }}</p>
          <button v-if="canPrioritize && !editingPriority" :disabled="saving || priorityLoading" @click="openPriorityEditor">
            {{ ticket.priorityId === null ? 'Asignar prioridad' : 'Cambiar prioridad' }}
          </button>
          <form v-if="editingPriority && canPrioritize" @submit.prevent="savePriority">
            <label for="priority">Nueva prioridad</label>
            <select id="priority" v-model="selectedPriorityId" required :disabled="saving">
              <option disabled value="">Selecciona una prioridad</option>
              <option v-for="p in priorities" :key="p.id" :value="p.id">{{ p.name }} - {{ p.description }}</option>
            </select>
            <label for="priority-reason">Motivo (opcional)</label>
            <textarea id="priority-reason" v-model="priorityReason" maxlength="500" rows="3" :disabled="saving" />
            <button type="submit" :disabled="saving || !selectedPriorityId">
              {{ saving ? 'Guardando…' : 'Confirmar prioridad' }}
            </button>
            <button type="button" class="secondary" :disabled="saving" @click="cancelPriorityEdit">Cancelar</button>
          </form>
        </section>

        <section class="card" :aria-busy="saving || loadingCandidates">
          <h2>Técnico asignado</h2>
          <p class="responsible">{{ technicianLabel(ticket.assignedTechnicianId) }}</p>
          <p v-if="success" class="success" role="status">{{ success }}</p>
          <p v-if="actionError" class="error" role="alert">{{ actionError }}</p>
          <p v-if="loadingCandidates" role="status">Consultando técnicos…</p>
          <button v-if="canAssign && !editing" :disabled="loadingCandidates || saving" @click="openAssignment">
            {{ ticket.assignedTechnicianId === null ? 'Asignar técnico' : 'Reasignar técnico' }}
          </button>
          <form v-if="editing && canAssign" @submit.prevent="saveAssignment">
            <p v-if="alternatives.length === 0" role="status">
              No hay otros técnicos elegibles para esta operación. La asignación actual se conserva.
            </p>
            <template v-else>
              <label for="technician">Nuevo responsable</label>
              <select id="technician" v-model="selectedId" required :disabled="saving">
                <option disabled value="">Selecciona un técnico</option>
                <option v-for="candidate in alternatives" :key="candidate.id" :value="candidate.id">
                  {{ candidate.name }}
                </option>
              </select>
              <label for="assignment-reason">Motivo (opcional)</label>
              <textarea id="assignment-reason" v-model="reason" maxlength="1000" rows="3" :disabled="saving" />
              <p v-if="selectedTechnician">Nuevo responsable: <strong>{{ selectedTechnician.name }}</strong></p>
              <button type="submit" :disabled="saving || !selectedTechnician">
                {{ saving ? 'Guardando…' : 'Confirmar asignación' }}
              </button>
            </template>
            <button type="button" class="secondary" :disabled="saving" @click="cancelAssignment">Cancelar</button>
          </form>
        </section>

        <section class="card">
          <h2>Evidencias y archivos adjuntos</h2>
          <p v-if="attachmentSuccess" class="success" role="status">{{ attachmentSuccess }}</p>
          <p v-if="attachmentError" class="error" role="alert">{{ attachmentError }}</p>
          <p v-if="loadingAttachments" role="status">Cargando adjuntos…</p>
          <div v-if="ticket.status !== 'Closed'" class="upload-area">
            <label for="file-input" class="file-label">Seleccionar archivo</label>
            <input id="file-input" type="file" accept="image/jpeg,image/png,image/gif,image/webp,application/pdf,text/plain" @change="handleFileSelect" :disabled="uploading" />
            <span v-if="selectedFile" class="file-name">{{ selectedFile.name }}</span>
            <button v-if="selectedFile" type="button" :disabled="uploading" @click="handleUpload">
              {{ uploading ? 'Subiendo…' : 'Subir archivo' }}
            </button>
            <small class="hint">Formatos: JPG, PNG, GIF, WebP, PDF, TXT. Máximo 10 MB.</small>
          </div>
          <p v-else class="hint">Los tickets cerrados no aceptan nuevos adjuntos.</p>
          <div v-if="attachments.length > 0" class="attachments-list">
            <div v-for="att in attachments" :key="att.id" class="attachment-item">
              <div class="attachment-info">
                <strong>{{ att.originalName }}</strong><br />
                <small>{{ formatBytes(att.sizeBytes) }} · {{ att.mimeType }} · Subido por {{ att.uploadedByName }} el {{ formatDate(att.createdAt) }}</small>
              </div>
              <div class="attachment-actions">
                <button v-if="isPreviewable(att.mimeType)" type="button" class="secondary" :disabled="uploading" @click="handlePreview(att)">Ver</button>
                <button type="button" class="secondary" :disabled="uploading" @click="handleDownload(att)">Descargar</button>
              </div>
            </div>
          </div>
          <p v-else-if="!loadingAttachments" class="hint">No hay archivos adjuntos.</p>
        </section>

        <section v-if="canReadHistory" class="card">
          <h2>Historial del ticket</h2>
          <p v-if="historyError" class="error" role="alert">{{ historyError }}</p>
          <p v-else-if="history.length === 0">Sin eventos registrados.</p>
          <ol v-else>
            <li v-for="entry in history" :key="entry.id">
              <strong>{{ historyDescription(entry) }}</strong>
              <p>{{ formatDate(entry.createdAt) }} · {{ entry.actorName ?? `Usuario #${entry.actorId}` }}</p>
              <p v-if="entry.reason">Motivo: {{ entry.reason }}</p>
            </li>
          </ol>
        </section>

        <!-- AIR-001: Asistente de IA dentro del detalle del ticket (decisión 2).
             El ticketId se pasa automáticamente (decisión 4). El permiso ai:query
             lo decide el backend; aquí solo ocultamos la UI a quien no lo tenga. -->
        <AssistantPanel
          v-if="ticket && hasPermission('ai:query')"
          ref="assistantPanel"
          :ticket-id="ticket.id"
        />
        <QuotationPanel
          v-if="ticket && hasPermission('ai:query')"
          :ticket-id="ticket.id"
        />
      </template>

      <button v-if="error && !loading" @click="loadTicket">Reintentar</button>
    </div>
  </main>
</template>

<style scoped>
.detail-page { min-height: 100vh; padding: 32px; background: var(--surface-2); color: var(--text); font-family: var(--font-family); }
.container { max-width: 1000px; margin: auto; }
header { margin: 28px 0; }
.brand, a { color: var(--brand-text); }
.brand { font-weight: 700; }
h1 { overflow-wrap: anywhere; }
.card { padding: 24px; margin-bottom: 20px; border: 1px solid var(--border); border-radius: 14px; background: var(--surface); }
h2 { margin-top: 0; }
h3 { margin-top: 16px; font-size: 15px; color: var(--text); }
.description { white-space: pre-wrap; overflow-wrap: anywhere; }
.responsible { font-size: 20px; font-weight: 600; overflow-wrap: anywhere; }
.badge { display: inline-block; padding: 5px 10px; border-radius: 20px; background: var(--brand-soft); color: var(--brand-text); }
.badge.overdue { background: var(--danger-bg); color: var(--danger-text); }
form { display: grid; gap: 12px; max-width: 600px; margin-top: 18px; }
label { font-weight: 600; }
input, select, textarea, button { padding: 11px 14px; border-radius: 8px; font: inherit; }
input, select, textarea { width: 100%; border: 1px solid var(--border-strong); background: var(--surface); color: var(--text); }
textarea { resize: vertical; }
button { border: 1px solid var(--brand); background: var(--brand); color: white; cursor: pointer; }
button.secondary { background: var(--surface); color: var(--brand-text); }
button:disabled { opacity: 0.5; cursor: default; }
.error, .success { padding: 14px; border-radius: 8px; overflow-wrap: anywhere; }
.error { background: var(--danger-bg); color: var(--danger-text); }
.success { background: var(--success-bg); color: var(--success-text); }
.hint { color: var(--text-muted); font-size: 13px; line-height: 1.5; }
ol { padding-left: 24px; }
li { padding: 12px 0; border-bottom: 1px solid var(--border); }
li p { color: var(--text-muted); overflow-wrap: anywhere; }
button:focus-visible, input:focus-visible, select:focus-visible, textarea:focus-visible, a:focus-visible { outline: 2px solid var(--brand); outline-offset: 3px; }
.investigations-list { list-style: none; padding-left: 0; }
.investigations-list li { padding: 12px; background: var(--surface-2); border-radius: 8px; margin-bottom: 8px; border: 1px solid var(--border); }
.closure { background: var(--brand-soft); border-color: var(--brand-border); }
.resolution-review { padding: 16px; background: var(--surface); border-radius: 8px; border: 1px solid var(--border); margin-bottom: 16px; }
@media (max-width: 600px) { .detail-page { padding: 16px; } .card { padding: 18px; } }
.upload-area { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; margin-bottom: 20px; padding: 16px; border: 1px dashed var(--border-strong); border-radius: 8px; }
.file-label { background: var(--brand); color: white; padding: 8px 14px; border-radius: 6px; cursor: pointer; font-weight: 600; }
.file-label:hover { background: var(--brand); }
#file-input { display: none; }
.file-name { color: var(--text); font-weight: 600; overflow-wrap: anywhere; }
.attachments-list { display: flex; flex-direction: column; gap: 12px; }
.attachment-item { display: flex; justify-content: space-between; align-items: center; padding: 12px; border: 1px solid var(--border); border-radius: 8px; gap: 12px; }
.attachment-info { flex: 1; min-width: 0; }
.attachment-info strong { overflow-wrap: anywhere; }
.attachment-actions { display: flex; gap: 8px; flex-shrink: 0; }
.attachment-actions button { padding: 6px 12px; font-size: 13px; }
.field-error { color: var(--danger-text); font-weight: 700; }
textarea[aria-invalid="true"] { border: 2px solid var(--danger-text); }
.previous-resolution-note { padding: 12px; border-left: 4px solid #d97706; background: var(--warning-bg); }
.technician-actions p { line-height: 1.5; }
@media (max-width: 600px) { .technician-actions button { min-height: 44px; width: 100%; } }
</style>
