import { RequestMethod, Type } from '@nestjs/common';
import {
  GUARDS_METADATA,
  METHOD_METADATA,
  MODULE_METADATA,
  PATH_METADATA,
} from '@nestjs/common/constants';
import { AppModule } from '@/app.module';
import { ALLOW_USER_TYPES_KEY, CombinedAuthGuard } from './combined-auth.guard';

/** Routes that are meant to work without a token. Adding one is a decision. */
const PUBLIC_ROUTES = [
  'POST auth/login',
  'GET health',
  'GET service-orders/:id/status',
];

interface Route {
  controller: Type;
  handler: (...args: unknown[]) => unknown;
  name: string;
  guards: unknown[];
}

function controllersOf(moduleRef: any, seen = new Set<unknown>()): Type[] {
  const moduleClass = moduleRef?.module ?? moduleRef;
  if (typeof moduleClass !== 'function' || seen.has(moduleClass)) return [];
  seen.add(moduleClass);

  const own: Type[] =
    Reflect.getMetadata(MODULE_METADATA.CONTROLLERS, moduleClass) ?? [];
  const imports: unknown[] =
    Reflect.getMetadata(MODULE_METADATA.IMPORTS, moduleClass) ?? [];

  return [...own, ...imports.flatMap((item) => controllersOf(item, seen))];
}

function routesOf(controller: Type): Route[] {
  const base: string = Reflect.getMetadata(PATH_METADATA, controller) ?? '';
  const classGuards: unknown[] =
    Reflect.getMetadata(GUARDS_METADATA, controller) ?? [];

  return Object.getOwnPropertyNames(controller.prototype)
    .map((key) => controller.prototype[key])
    .filter(
      (member) =>
        typeof member === 'function' &&
        Reflect.getMetadata(METHOD_METADATA, member) !== undefined,
    )
    .map((handler) => {
      const method =
        RequestMethod[Reflect.getMetadata(METHOD_METADATA, handler)];
      const path = [base, Reflect.getMetadata(PATH_METADATA, handler)]
        .join('/')
        .replace(/\/+/g, '/')
        .replace(/^\/|\/$/g, '');
      return {
        controller,
        handler,
        name: `${method} ${path}`,
        guards: [
          ...classGuards,
          ...(Reflect.getMetadata(GUARDS_METADATA, handler) ?? []),
        ],
      };
    });
}

function allowedTypes(route: Route): string[] {
  return (
    Reflect.getMetadata(ALLOW_USER_TYPES_KEY, route.handler) ??
    Reflect.getMetadata(ALLOW_USER_TYPES_KEY, route.controller) ?? ['admin']
  );
}

describe('Route protection (every controller reachable from AppModule)', () => {
  const routes = controllersOf(AppModule).flatMap(routesOf);
  const adminRoutes = routes.filter((route) => route.name.includes(' admin/'));

  it('finds the routes of the application', () => {
    const adminAreas = new Set(
      adminRoutes.map((route) => route.name.split(' ')[1].split('/')[1]),
    );

    expect([...adminAreas].sort()).toEqual([
      'customers',
      'metrics',
      'parts',
      'service-orders',
      'services',
      'vehicles',
    ]);
    for (const name of PUBLIC_ROUTES) {
      expect(routes.map((route) => route.name)).toContain(name);
    }
  });

  it('guards every /admin route with CombinedAuthGuard, for admin tokens only', () => {
    for (const route of adminRoutes) {
      expect({
        route: route.name,
        guarded: route.guards.includes(CombinedAuthGuard),
      }).toEqual({ route: route.name, guarded: true });
      expect({ route: route.name, types: allowedTypes(route) }).toEqual({
        route: route.name,
        types: ['admin'],
      });
    }
  });

  it('leaves no route without a guard, except the public ones listed here', () => {
    const unguarded = routes
      .filter((route) => route.guards.length === 0)
      .map((route) => route.name);

    expect(unguarded.sort()).toEqual([...PUBLIC_ROUTES].sort());
  });

  it('accepts customer tokens only where it is intended', () => {
    const customerRoutes = routes
      .filter(
        (route) =>
          route.guards.includes(CombinedAuthGuard) &&
          allowedTypes(route).includes('customer'),
      )
      .map((route) => route.name);

    expect(customerRoutes).toEqual(['POST service-orders/:id/external-update']);
  });
});
