import spec from '../api/openapi.json';
import { isPublicEndpoint } from '../src/api/publicEndpoints';

/**
 * The allowlist mirrors the backend's `permitAll` rules by hand. This keeps it in step with the
 * vendored contract, so an `npm run upstream:sync` that makes a route public or protected fails
 * here instead of silently sending (or withholding) the bearer token.
 */

const METHODS = ['get', 'post', 'put', 'patch', 'delete'] as const;

/**
 * Public in the contract but deliberately not allowlisted (see src/api/publicEndpoints.ts):
 * logout carries the captured token it revokes, and the web app's CSRF bootstrap is never called.
 */
const NOT_ALLOWLISTED = new Set(['post /api/v1/auth/logout', 'get /api/v1/auth/csrf']);

interface Operation {
  security?: unknown[];
}

const operations = Object.entries(spec.paths as Record<string, Record<string, Operation>>).flatMap(
  ([template, item]) =>
    METHODS.filter((method) => item[method] !== undefined).map((method) => ({
      method,
      template,
      // A sample value for each path parameter ({publicId}, {id}, ...).
      path: template.replace(/\{[^}]+\}/g, '42'),
      // An operation is public when it overrides the global requirement with `security: []`.
      isPublic: Array.isArray(item[method]?.security) && item[method].security!.length === 0,
    })),
);

describe('api/publicEndpoints against api/openapi.json', () => {
  it('reads operations from the contract', () => {
    expect(operations.length).toBeGreaterThan(20);
    expect(operations.some((op) => op.isPublic)).toBe(true);
  });

  it.each(operations.filter((op) => !NOT_ALLOWLISTED.has(`${op.method} ${op.template}`)))(
    '$method $template is public only when the contract says so',
    ({ method, path, isPublic }) => {
      expect(isPublicEndpoint(method, path)).toBe(isPublic);
    },
  );

  it.each([...NOT_ALLOWLISTED])('%s is a public operation the app keeps off the allowlist', (key) => {
    const [method, template] = key.split(' ') as [(typeof METHODS)[number], string];
    const op = operations.find((o) => o.method === method && o.template === template);
    // A stale exception (the operation went away or became protected) fails here.
    expect(op?.isPublic).toBe(true);
    expect(isPublicEndpoint(method, template)).toBe(false);
  });
});
