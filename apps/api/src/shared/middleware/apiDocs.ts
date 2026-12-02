import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Router } from 'express';
import swaggerUi from 'swagger-ui-express';
import { parse } from 'yaml';

/**
 * Contrato publicado de la API (apps/api/openapi.yaml).
 *   GET /api/v1/docs          Swagger UI
 *   GET /api/v1/openapi.yaml  el contrato tal cual
 * Público a propósito: describe la API, no expone datos. Las rutas siguen exigiendo token.
 * La ruta se resuelve desde src/ (tsx) y desde dist/ (compilado): ambos están un nivel debajo de apps/api.
 */
const specPath = resolve(__dirname, '../../../openapi.yaml');

export function apiDocsRouter(): Router {
  const router = Router();
  const raw = readFileSync(specPath, 'utf8');
  const spec = parse(raw) as Record<string, unknown>;

  router.get('/openapi.yaml', (_req, res) => {
    res.type('application/yaml').send(raw);
  });
  router.use('/docs', swaggerUi.serve, swaggerUi.setup(spec, { customSiteTitle: 'OmniDesk API' }));

  return router;
}
