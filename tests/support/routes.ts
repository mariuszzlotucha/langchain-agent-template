// Before `Reflect.getMetadata` below: it comes from this module.
import "reflect-metadata";
import { RequestMethod, type Type } from "@nestjs/common";
import { METHOD_METADATA, PATH_METADATA } from "@nestjs/common/constants.js";
import { MetadataScanner, ModulesContainer } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { type RouteAccess, routeAccess } from "../../src/api/common/auth/access.decorator.js";

/** One route the app serves. */
export type DiscoveredRoute = {
  /** HTTP method in upper case, e.g. `POST`. */
  method: string;
  /** The served path with its prefix, e.g. `/v1/conversations/:conversationId`. */
  path: string;
  /** Names of the path parameters, in the order of the path. */
  params: string[];
  /** The access the route declares (`routeAccess`); `undefined` without a declaration. */
  access: RouteAccess | undefined;
};

/** The name of a route in tables and failure messages: `"METHOD /path"`. */
export const routeKey = (route: Pick<DiscoveredRoute, "method" | "path">): string =>
  `${route.method} ${route.path}`;

/** A path parameter of an Express 5 path: `:name`, or the wildcard `*name`. */
const PATH_PARAM = /[:*]([A-Za-z_$][\w$]*)/g;

/** `path` with every path parameter replaced by its value in `values`, URL-encoded. */
export function fillPath(path: string, values: Readonly<Record<string, string>>): string {
  return path.replace(PATH_PARAM, (_match, name: string) => {
    const value = values[name];
    if (value === undefined) throw new Error(`${path}: no value for the path parameter ${name}`);
    return encodeURIComponent(value);
  });
}

/**
 * Nest names the router handler of a controller route `<Controller>.<method>`
 * (`@nestjs/core/router/router-explorer.js`, `registerHandlerOnRouter`). Middleware layers have
 * another name, e.g. `handler` of the nestjs-pino layer that also answers `GET /metrics`.
 */
const CONTROLLER_HANDLER = /^[\w$]+\.[\w$]+$/;

/** A route handler as the controller metadata describes it. */
type DeclaredHandler = {
  name: string;
  method: string;
  /** Controller path joined with the handler path, without the global prefix. */
  paths: string[];
  access: RouteAccess | undefined;
};

/** A route layer of the Express router whose handler has a controller handler name. */
type ServedHandler = { name: string; path: string; methods: string[] };

/** What this module reads of a layer of the Express 5 router. */
type RouterLayer = {
  route?: {
    path?: unknown;
    methods?: Record<string, boolean>;
    stack?: Array<{ handle?: { name?: unknown } }>;
  };
};

const toArray = (path: unknown): string[] =>
  (Array.isArray(path) ? path : [path]).filter((item) => typeof item === "string");

/** `/conversations/:conversationId` from `conversations` and `:conversationId`; `/` adds nothing. */
const joinPath = (controllerPath: string, handlerPath: string): string =>
  `/${[controllerPath, handlerPath].flatMap((part) => part.split("/").filter(Boolean)).join("/")}`;

function declaredHandlers(app: NestExpressApplication): DeclaredHandler[] {
  const scanner = new MetadataScanner();
  const handlers: DeclaredHandler[] = [];
  for (const module of app.get(ModulesContainer).values()) {
    for (const wrapper of module.controllers.values()) {
      const controller = wrapper.metatype;
      if (typeof controller !== "function") continue;
      const controllerPaths = toArray(Reflect.getMetadata(PATH_METADATA, controller));
      const prototype = controller.prototype as Record<string, unknown>;
      for (const methodName of scanner.getAllMethodNames(prototype)) {
        const handler = prototype[methodName];
        if (typeof handler !== "function") continue;
        const handlerPath: unknown = Reflect.getMetadata(PATH_METADATA, handler);
        // A method without a route decorator is no handler.
        if (handlerPath === undefined) continue;
        const method = Reflect.getMetadata(METHOD_METADATA, handler) as RequestMethod;
        handlers.push({
          name: `${String(wrapper.name)}.${methodName}`,
          method: RequestMethod[method],
          paths: controllerPaths.flatMap((controllerPath) =>
            toArray(handlerPath).map((path) => joinPath(controllerPath, path)),
          ),
          access: routeAccess(handler, controller as Type),
        });
      }
    }
  }
  return handlers;
}

function servedHandlers(app: NestExpressApplication): ServedHandler[] {
  const express = app.getHttpAdapter().getInstance() as unknown as {
    router?: { stack?: RouterLayer[] };
  };
  // A private structure of Express 5: say so when an upgrade moves it, instead of a TypeError.
  if (!Array.isArray(express.router?.stack)) {
    throw new Error(
      "Route discovery: the Express app has no router.stack; discoverRoutes needs an update for this version of Express or Nest",
    );
  }
  const handlers: ServedHandler[] = [];
  for (const { route } of express.router.stack) {
    if (route === undefined || typeof route.path !== "string") continue;
    const names = new Set((route.stack ?? []).map((layer) => layer.handle?.name));
    for (const name of names) {
      if (typeof name !== "string" || !CONTROLLER_HANDLER.test(name)) continue;
      const methods = Object.entries(route.methods ?? {}).flatMap(([method, on]) =>
        on ? [method.toUpperCase()] : [],
      );
      handlers.push({ name, path: route.path, methods });
    }
  }
  return handlers;
}

/**
 * The routes `app` serves, from two sources that check each other. The controller metadata
 * (`ModulesContainer`, `PATH_METADATA`, `METHOD_METADATA`, `routeAccess`) gives the method and
 * the access declaration; the Express router gives the served path, from the layers whose
 * handler has the name `<Controller>.<method>`. They are paired by that name: every handler of
 * the metadata needs exactly one such layer and every such layer exactly one handler, with the
 * same method and a path that ends with the declared one (the global prefix comes first).
 * Anything else throws with the list of what did not pair, e.g. a handler under two paths. A
 * route added to the router with a handler of another name is a middleware layer here: it is
 * not listed. Call it after `app.listen`: the router has its routes then.
 */
export function discoverRoutes(app: NestExpressApplication): DiscoveredRoute[] {
  const declared = declaredHandlers(app);
  const served = servedHandlers(app);
  const routes: DiscoveredRoute[] = [];
  const unpaired: string[] = [];
  const names = new Set([...declared, ...served].map((handler) => handler.name));
  for (const name of names) {
    const handlers = declared.filter((handler) => handler.name === name);
    const layers = served.filter((layer) => layer.name === name);
    const [handler, layer] = [handlers[0], layers[0]];
    if (handlers.length !== 1 || layers.length !== 1 || !handler || !layer) {
      const paths = layers.map((item) => item.path).join(", ");
      unpaired.push(
        `${name}: ${handlers.length} in the controller metadata, ${layers.length} in the router${paths === "" ? "" : ` (${paths})`}`,
      );
      continue;
    }
    const sameMethod = handler.method === "ALL" || layer.methods.includes(handler.method);
    const samePath = handler.paths.some((path) => layer.path.endsWith(path));
    if (!sameMethod || !samePath) {
      unpaired.push(
        `${name}: the controller metadata says ${handler.method} ${handler.paths.join(", ")}, the router serves ${layer.methods.join(",")} ${layer.path}`,
      );
      continue;
    }
    routes.push({
      method: handler.method,
      path: layer.path,
      params: Array.from(layer.path.matchAll(PATH_PARAM), (match) => match[1] ?? ""),
      access: handler.access,
    });
  }
  if (unpaired.length > 0) {
    throw new Error(
      `Route discovery: the controller metadata and the Express router disagree:\n${unpaired.join("\n")}`,
    );
  }
  return routes;
}
