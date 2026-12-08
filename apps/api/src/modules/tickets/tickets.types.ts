/**
 * Estados y prioridades provisionales.
 * Pendientes de validación con las reglas del proyecto.
 */
export const TICKET_STATUSES = [
  'Open',
  'Assigned',
  'In Progress',
  'Resolved',
  'Closed',
] as const;

export type TicketStatus =
  (typeof TICKET_STATUSES)[number];

export const PRIORITIES: Record<number, string> = {
  1: 'Low',
  2: 'Medium',
  3: 'High',
  4: 'Critical',
};

/**
 * Sistema afectado de la moto. Solo se captura cuando la categoría lo exige ("Otro").
 * Debe coincidir con el CHECK tickets_problem_area_valid (migración 020).
 */
export const PROBLEM_AREAS = [
  { name: 'Motor', hint: 'No enciende, ruidos, pierde potencia, sobrecalentamiento' },
  { name: 'Sistema eléctrico', hint: 'Batería, luces, arranque, tablero' },
  { name: 'Frenos', hint: 'Balatas, discos, líquido, ABS' },
  { name: 'Suspensión y dirección', hint: 'Amortiguadores, horquilla, manubrio' },
  { name: 'Transmisión', hint: 'Embrague, cadena, caja de velocidades' },
  { name: 'Combustible y escape', hint: 'Carburación, inyección, fugas, escape' },
  { name: 'Llantas y rines', hint: 'Ponchaduras, desgaste, rines dañados' },
  { name: 'Carrocería y accesorios', hint: 'Plásticos, espejos, asiento, accesorios' },
  { name: 'Otro', hint: 'Descríbelo en el campo de detalle' },
] as const;

export type ProblemArea = (typeof PROBLEM_AREAS)[number]['name'];

export const PROBLEM_AREA_NAMES = PROBLEM_AREAS.map((a) => a.name) as [ProblemArea, ...ProblemArea[]];

export const PROBLEM_AREA_DETAIL_MAX = 200;

export interface TicketCategory {
  id: number;
  name: string;
  /** Las inactivas ya no se ofrecen, pero se devuelven para mostrar el nombre en tickets viejos. */
  active: boolean;
  /** true en "Otro": el ticket debe indicar el sistema afectado. */
  requiresProblemArea: boolean;
}

export interface Ticket {
  id: number;
  title: string;
  description: string;
  categoryId: number;
  /** Sistema afectado; solo cuando la categoría lo exige. */
  problemArea?: ProblemArea | null;
  /** Descripción libre cuando problemArea es "Otro". */
  problemAreaDetail?: string | null;
  priorityId: number | null;
  status: TicketStatus;
  createdBy: number;
  assignedTechnicianId: number | null;
  assignedTechnicianName?: string | null;
  /** Calculado al consultar (FR-008); no se persiste. */
  isOverdue?: boolean;
  dueDate: string | null;
  resolution: string | null;
  /** FR-009: comprobación del resultado (obligatoria al resolver). */
  resolutionVerification: string | null;
  /** FR-009: causa identificada (opcional; no se obliga al técnico a inventarla). */
  rootCause: string | null;
  /** FR-009: observaciones complementarias de la resolución (opcional). */
  resolutionObservations: string | null;
  /** FR-009: referencia opcional al artículo de conocimiento (FR-011) utilizado. */
  knowledgeArticleId: number | null;
  createdAt: string;
  updatedAt: string;
  resolvedAt: string | null;
  closedAt: string | null;
  version: number;
  storeLocation: string | null;
  motorcycleModel: string | null;
  /** Paso 6: referencia a la moto del inventario + copia mínima (historia del ticket). */
  vehicleVin?: string | null;
  vehicleModelId?: string | null;
  vehicleBrand?: string | null;
  vehicleModel?: string | null;
  vehicleYear?: number | null;
}

export interface TicketVehicle {
  vehicleVin: string;
  vehicleModelId: string | null;
  vehicleBrand: string;
  vehicleModel: string;
  vehicleYear: number;
}

export interface TicketHistoryEntry {
  id: number;
  ticketId: number;
  actorId: number;
  action: string;
  from?: unknown;
  to?: unknown;
  reason?: string | null;
  /** Identificador de la petición que originó el evento (NFR-009). */
  correlationId?: string | null;
  createdAt: string;
}

export interface Priority {
  id: number;
  name: string;
  description: string;
  sortOrder: number;
}

export interface RecurringProblemLink {
  ticketId: number;
  articleId: number;
  linkedBy: number;
  linkedAt: string;
}

/** FR-009: actividad de investigación registrada por un técnico sobre un ticket. */
export interface TicketInvestigation {
  id: number;
  ticketId: number;
  authorId: number;
  /** Nombre del autor, resuelto por el servidor (solo en respuestas internas). */
  authorName?: string | null;
  /** Actividad o prueba realizada (1–5000 caracteres). */
  activity: string;
  /** Resultado observado (1–5000 caracteres). */
  result: string;
  /** Referencia opcional al artículo de conocimiento (FR-011) utilizado. */
  knowledgeArticleId: number | null;
  /** Título del artículo, resuelto por el servidor cuando hay referencia. */
  knowledgeArticleTitle?: string | null;
  createdAt: string;
}

/** FR-020: contexto para generar notificaciones dentro de saveWithHistory. */
export interface SaveContext {
  /** Usuario que ejecutó la acción (se excluye de notificaciones — decisión 1). */
  actorId: number;
  /** Asignado anterior (para excluirlo en reasignación — decisión 2). */
  previousAssigneeId: number | null;
}