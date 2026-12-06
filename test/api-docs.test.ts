import { describe, it, expect } from 'vitest';
import { app } from '../src/app';
import { DOC_ROUTES } from '../src/docs/openapi';

const key = (method: string, path: string) => `${method.toUpperCase()} ${path}`;

describe('API docs', () => {
  it('describe every route the app has, and no route it does not have', () => {
    const real = new Set(
      app.routes
        .filter((r) => r.method !== 'ALL' && !r.path.startsWith('/api/docs'))
        .map((r) => key(r.method, r.path)),
    );
    const documented = new Set(DOC_ROUTES.map((r) => key(r.method, r.path)));
    expect(
      [...real].filter((k) => !documented.has(k)),
      'routes missing from src/docs/openapi.ts',
    ).toEqual([]);
    expect(
      [...documented].filter((k) => !real.has(k)),
      'documented routes that do not exist',
    ).toEqual([]);
    expect(documented.size, 'a route is listed twice').toBe(DOC_ROUTES.length);
  });

  it('serve the OpenAPI document and the Swagger page', async () => {
    const res = await app.request('/api/docs/openapi.json');
    expect(res.status).toBe(200);
    const spec = await res.json();
    expect(spec.openapi).toBe('3.0.3');
    const ops = Object.values(spec.paths as Record<string, object>).flatMap((p) => Object.keys(p));
    expect(ops.length).toBe(DOC_ROUTES.length);
    expect(spec.paths['/api/v1/admin/services/{id}'].get.parameters[0]).toMatchObject({
      name: 'id',
      in: 'path',
    });
    expect(spec.paths['/api/v1/public/service-categories/menu'].get.security).toEqual([{ siteKey: [] }]);

    const page = await app.request('/api/docs');
    expect(page.status).toBe(200);
    expect(await page.text()).toContain('swagger-ui');
  });
});
