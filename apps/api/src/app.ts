import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { env } from './config/env';
import {
  errorHandler,
  notFoundHandler,
} from './shared/middleware/errorHandler';
import { enforceHttps } from './shared/middleware/https';
import { apiRateLimiter } from './shared/middleware/rateLimit';
import { requestId } from './shared/middleware/requestId';
import {
  configureAccountResolver,
} from './shared/security/guards';

import { aiRouter } from './modules/ai';
import { configureAiPorts } from './modules/ai/ai.ports';
import { auditRouter } from './modules/audit';
import { authRouter } from './modules/auth';
import { filesRouter } from './modules/files';
import {
  knowledgeRouter,
  findApprovedArticleById,
  snapshotArticle,
  snapshotDocument,
} from './modules/knowledge';
import { getArticle } from './modules/knowledge/knowledge.service';
import {
  notificationsRouter,
  configureAccessibleTicketIdsChecker,
} from './modules/notifications';
import { reportsRouter } from './modules/reports';
import {
  ticketsRouter,
  hasPendingTicketsForTechnician,
  configureArticleReferenceChecker,
  createTicket,
  getTicketForUser,
  listCategories,
  resolveTicket,
  addInvestigation,
} from './modules/tickets';
import {
  usersRouter,
  findUserById,
  configurePendingTicketsChecker,
} from './modules/users';
import { ticketCategoriesRouter } from './modules/tickets/tickets.categories.routes';
import { accessibleTicketIdsForUser } from './modules/tickets';
import { healthCheck } from './shared/middleware/health';
import { apiDocsRouter } from './shared/middleware/apiDocs';
import { inventoryRouter } from './modules/inventory/inventory.routes';
import { getInventoryProvider } from './modules/inventory';


export function createApp() {
  configureAccountResolver(findUserById);

  configurePendingTicketsChecker(
    hasPendingTicketsForTechnician,
  );

  // FR-009: el mÃ³dulo tickets valida referencias a artÃ­culos de conocimiento (FR-011)
  // mediante inyecciÃ³n de dependencia. AsÃ­ se rompe el ciclo
  // tickets â†’ knowledge â†’ files â†’ tickets, respetando architecture.test.ts.
  configureArticleReferenceChecker(
    findApprovedArticleById
  );

  // FR-020: el mÃ³dulo notifications revalida acceso a tickets al listar/contar
  // notificaciones (decisiÃ³n 3). Se inyecta el checker desde tickets para
  // romper el ciclo notifications â†’ tickets â†’ knowledge â†’ files â†’ tickets.
  configureAccessibleTicketIdsChecker(accessibleTicketIdsForUser);

  // Paso 8: raíz de composición de la IA. El módulo ai consume tickets,
  // conocimiento e inventario SOLO por estos puertos; para desplegarlo como
  // servicio aparte basta sustituir estos adaptadores por clientes HTTP.
  configureAiPorts({
    tickets: {
      getTicketForUser,
      listCategories,
      createTicket,
      resolveTicket,
      addInvestigation,
    },
    knowledge: {
      readSource: (type, id, user) =>
        type === 'article' ? snapshotArticle(id, user) : snapshotDocument(id, user),
    },
    inventory: {
      getVehicleByVin: (vin) => getInventoryProvider().getVehicleByVin(vin),
      getVehicleWarranty: (vehicleId) => getInventoryProvider().getVehicleWarranty(vehicleId),
      getCompatibleProducts: (vehicleId) => getInventoryProvider().getCompatibleProducts(vehicleId),
    },
  });

  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', env.trustProxy);
  app.use(enforceHttps);
  app.use(
    helmet({
      hsts: { maxAge: 63072000, includeSubDomains: true, preload: true },
    }),
  );
  app.use(cors({ origin: env.corsOrigin }));
  app.use(express.json({ limit: '1mb' }));
  app.use(requestId);
  // Contrato publicado: Swagger UI en /api/v1/docs y el YAML en /api/v1/openapi.yaml.
  app.use('/api/v1', apiDocsRouter());
  app.use('/api/v1', apiRateLimiter);

  const api = express.Router();

// NFR-004: Health check con verificaciÃ³n de base de datos
  api.get('/health', healthCheck);

  api.use(authRouter);
  api.use(usersRouter);
  api.use(ticketsRouter);
  api.use(ticketCategoriesRouter);
  api.use(filesRouter);
  api.use(knowledgeRouter);
  api.use(aiRouter);
  api.use(reportsRouter);
  api.use(notificationsRouter);
  api.use(auditRouter);
  api.use(inventoryRouter);

  app.use('/api/v1', api);
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}