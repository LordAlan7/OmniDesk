/**
 * Catálogo común de eventos auditables (NFR-009).
 *
 * Toda acción que se registre en `audit_log` debe estar aquí. La prueba de cobertura
 * (`audit.catalog.test.ts`) falla si el código registra una acción que no está en el catálogo.
 *
 * - `outcome: 'applied'`  → el cambio se confirmó.
 * - `outcome: 'rejected'` → intento fallido; NO es un cambio realizado.
 * - `implemented: false`  → evento reservado para un módulo pendiente (p. ej. IA, FR-013/FR-015).
 * - `valuesInAudit: false` → los valores anterior/nuevo viven solo en TicketHistory (texto libre).
 */
export type AuditOutcome = 'applied' | 'rejected';

export interface AuditEventDefinition {
  entity: string;
  module: string;
  description: string;
  outcome: AuditOutcome;
  implemented: boolean;
  /** Acción equivalente en `ticket_history`, si el evento también forma parte de la línea de tiempo del ticket. */
  historyAction?: string;
  valuesInAudit?: boolean;
}

const event = (
  entity: string,
  module: string,
  description: string,
  extra: Partial<AuditEventDefinition> = {},
): AuditEventDefinition => ({ entity, module, description, outcome: 'applied', implemented: true, ...extra });

export const AUDIT_EVENTS = {
  // Autenticación
  'auth.login': event('user', 'auth', 'Inicio de sesión correcto.'),
  'auth.login_failed': event('user', 'auth', 'Intento de inicio de sesión fallido.', { outcome: 'rejected' }),
  'auth.logout': event('user', 'auth', 'Cierre de sesión.'),

  // Usuarios
  'user.created': event('user', 'users', 'Cuenta creada.'),
  'user.updated': event('user', 'users', 'Cuenta, roles o estado actualizados.'),

  // Tickets (cada uno tiene su evento gemelo en ticket_history)
  'ticket.created': event('ticket', 'tickets', 'Ticket creado.', { historyAction: 'created' }),
  'ticket.updated': event('ticket', 'tickets', 'Título, descripción o categoría editados.', { historyAction: 'updated' }),
  'ticket.status_changed': event('ticket', 'tickets', 'Cambio de estado (incluye resolución y cierre).', { historyAction: 'status_changed' }),
  'ticket.assigned': event('ticket', 'tickets', 'Asignación o reasignación de técnico.', { historyAction: 'assigned' }),
  'ticket.priority_changed': event('ticket', 'tickets', 'Cambio de prioridad.', { historyAction: 'priority_changed' }),
  'ticket.category_changed': event('ticket', 'tickets', 'Cambio de categoría.', { historyAction: 'category_changed' }),
  'ticket.business_info_updated': event('ticket', 'tickets', 'Cambio de tienda o modelo de motocicleta.', { historyAction: 'business_info_updated' }),
  'ticket.vehicle_linked': event('ticket', 'tickets', 'Motocicleta del inventario vinculada, cambiada o desvinculada.', { historyAction: 'vehicle_linked' }),
  'ticket.deadline_changed': event('ticket', 'tickets', 'Plazo establecido, modificado o eliminado.', { historyAction: 'deadline_changed' }),
  'ticket.progress_update': event('ticket', 'tickets', 'Nota de avance registrada (el texto solo vive en TicketHistory).', {
    historyAction: 'progress_update',
    valuesInAudit: false,
  }),
  // FR-009: investigación documentada por el técnico. El contenido (actividad, resultado,
  // referencia a conocimiento) vive en ticket_investigations; la auditoría solo registra
  // que ocurrió, quién y cuándo (NFR-009: valuesInAudit=false, igual que progress_update).
  'ticket.investigation_logged': event('ticket', 'tickets', 'Actividad de investigación registrada (el contenido vive en ticket_investigations).', {
    historyAction: 'investigation_logged',
    valuesInAudit: false,
  }),
  // FR-009: reapertura de un ticket resuelto. El motivo (reason) es obligatorio y se
  // conserva tanto en ticket_history.reason como en metadata.reason de la auditoría.
  'ticket.reopened': event('ticket', 'tickets', 'Ticket reabierto desde Resolved a In Progress.', {
    historyAction: 'reopened',
  }),
  'ticket.attachment_uploaded': event('ticket', 'files', 'Archivo adjunto cargado.'),

  // NUEVAS: FR-019 (Problemas recurrentes)
  'ticket.recurring_problem_linked': event('ticket', 'tickets', 'Problema recurrente vinculado al ticket.'),
  'ticket.recurring_problem_unlinked': event('ticket', 'tickets', 'Problema recurrente desvinculado del ticket.'),

  // Conocimiento
  'knowledge.created': event('article', 'knowledge', 'Artículo creado.'),
  'knowledge.updated': event('article', 'knowledge', 'Artículo editado.'),
  'knowledge.draft': event('article', 'knowledge', 'Artículo devuelto a borrador.'),
  'knowledge.approved': event('article', 'knowledge', 'Artículo aprobado.'),
  'knowledge.retired': event('article', 'knowledge', 'Artículo retirado.'),
  'document.created': event('knowledge_document', 'knowledge', 'Documento (manual) creado.'),
  'document.metadata.updated': event('knowledge_document', 'knowledge', 'Metadatos del documento actualizados.'),
  'document.publication.updated': event('knowledge_document', 'knowledge', 'Publicación del documento actualizada.'),

  // IA: fuentes autorizadas (AIR-002)
  'ai.source_requested': event('ai_source', 'ai', 'Se propuso una fuente (y versión exacta) para el contexto de IA.'),
  'ai.source_approved': event('ai_source', 'ai', 'Una persona autorizada aprobó la fuente y versión para IA.'),
  'ai.source_rejected': event('ai_source', 'ai', 'La propuesta de fuente fue rechazada.'),
  'ai.source_revoked': event('ai_source', 'ai', 'La autorización de la fuente para IA fue retirada.'),
  'ai.source_invalidated': event('ai_source', 'ai', 'La autorización dejó de ser válida (cambió la versión o la fuente dejó de ser elegible).'),
  'ai.source_ingested': event('ai_source', 'ai', 'La versión autorizada se fragmentó para recuperación.'),
  'ai.source_ingestion_failed': event('ai_source', 'ai', 'Falló la extracción de la fuente autorizada; no se usa.', { outcome: 'rejected' }),

  // IA (AIR-001): propuesta generada por el asistente. El texto generado NO se
  // persiste en auditoría; solo se guarda usuario, ticketId opcional, status y
  // número de referencias (AIR-007).
  'ai.suggestion_generated': event('ai_interaction', 'ai', 'La IA generó una propuesta (AIR-001).', {
    valuesInAudit: false,
  }),

  // IA (AIR-004): revisión humana de la recomendación. Se registra en cada
  // decisión (incluida la actualización de una decisión previa: supersedesId en
  // metadata). Sin texto de la recomendación ni claves; el contenido vivirá en
  // FR-015 cuando se persista, no aquí (valuesInAudit=false).
  'ai.suggestion_reviewed': event('ai_validation', 'ai', 'Una persona revisó la propuesta (AIR-004).', {
    valuesInAudit: false,
  }),
  'ai.suggestion_approved': event('ai_validation', 'ai', 'Una persona aprobó la propuesta (AIR-004).', {
    valuesInAudit: false,
  }),
  'ai.suggestion_rejected': event('ai_validation', 'ai', 'Una persona rechazó la propuesta (AIR-004).', {
    outcome: 'rejected',
    valuesInAudit: false,
  }),
  'ai.validation_applied': event('ai_validation', 'ai', 'Se aplicó al destino una propuesta validada (AIR-006).', {
  /* campos requeridos: interactionId, validationId, destinationType, destinationId */
  }),
  // AIR-004 + FR-009: la recomendación aprobada se aplicó al ticket (a una
  // investigación o a la resolución). El guardado lo hace FR-009; aquí sólo
  // enlazamos la interacción con el ticket y el resultado (saved id).
  'ai.suggestion_applied': event('ai_interaction', 'ai', 'La propuesta aprobada se aplicó a un recurso (AIR-004 + FR-009).', {
    valuesInAudit: false,
  }),
  // AIR-009: fallo del proveedor de IA.
  'ai.request_failed': event('ai_interaction', 'ai', 'Error del proveedor de IA al generar respuesta.', {
    outcome: 'rejected',
    valuesInAudit: false,
  }),

  // AIR-005: sugerencia de campos para un ticket a partir de la descripción
  // libre. El texto sugerido NO se persiste en auditoría; solo se registra
  // usuario, número de campos faltantes y categoría inferida (si la hubo).
  // El contenido vive en el almacén de sugerencias y en el ticket que se cree.
  'ai.ticket_suggestion_generated': event('ai_ticket_suggestion', 'ai', 'La IA propuso campos para un ticket (AIR-005).', {
    valuesInAudit: false,
  }),
  // AIR-005: el usuario confirmó (posiblemente editada) la sugerencia. Esto es
  // la prueba de revisión humana antes de crear/actualizar el ticket. No se
  // persiste el texto, solo los ids y metadatos mínimos.
  'ai.ticket_suggestion_confirmed': event('ai_ticket_suggestion', 'ai', 'El usuario confirmó la sugerencia de ticket (AIR-005).', {
    valuesInAudit: false,
  }),
  // AIR-005: la sugerencia confirmada se materializó en un ticket (nuevo o
  // actualizado). `metadata.mode` indica 'create' | 'update'; el cambio real
  // del ticket genera además su propio evento 'ticket.created'/'ticket.updated'.
  'ai.ticket_suggestion_applied': event('ai_ticket_suggestion', 'ai', 'La sugerencia confirmada se aplicó a un ticket (AIR-005).', {
    valuesInAudit: false,
  }),
  'quotation.reviewed': event(
    'quotation',
    'ai',
    'Una persona revisó una versión de cotización.',
    { valuesInAudit: false },
  ),
  // Contrato de inventario v2.0: altas que Soporte hace en la API de Inventario.
  // El id de Inventario es un UUID: va en metadata.inventoryId (entity_id es numérico).
  'inventory.product_created': event('inventory_product', 'inventory', 'Se dio de alta una refacción en Inventario.'),
  'inventory.supplier_created': event('inventory_supplier', 'inventory', 'Se dio de alta un proveedor en Inventario.'),
} as const satisfies Record<string, AuditEventDefinition>;

export type AuditAction = keyof typeof AUDIT_EVENTS;

export const AUDIT_ACTIONS = Object.keys(AUDIT_EVENTS) as AuditAction[];

export function auditDefinition(action: string): AuditEventDefinition | undefined {
  return (AUDIT_EVENTS as Record<string, AuditEventDefinition>)[action];
}

/** Acción de auditoría equivalente a un evento de ticket_history (undefined = solo historial). */
export function auditActionForHistory(historyAction: string): AuditAction | undefined {
  return AUDIT_ACTIONS.find((action) => AUDIT_EVENTS[action].historyAction === historyAction);
}

/** Eventos de ticket_history que NO generan auditoría propia (los cubre otro evento). */
export const HISTORY_ONLY_ACTIONS: readonly string[] = ['closed_comment'];