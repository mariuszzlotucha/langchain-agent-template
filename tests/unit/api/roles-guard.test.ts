import "reflect-metadata";
import { Controller, type ExecutionContext, Get } from "@nestjs/common";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  AnyIdentity,
  Public,
  RequireRole,
  routeAccess,
} from "../../../src/api/common/auth/access.decorator.js";
import { RolesGuard } from "../../../src/api/common/auth/roles.guard.js";
import { type Identity, ROLES } from "../../../src/domain/identity.js";
import { AppError } from "../../../src/errors/app-error.js";
import { authHeaders } from "../../support/auth-headers.js";
import { startTestApp, type TestApp } from "../../support/http-app.js";
import { TEST_IDENTITY } from "../../support/test-identity.js";

type ErrorBody = { error: { code: string; message: string; requestId: string } };

const ok = () => ({ ok: true });

// No constructor injection: Vitest (esbuild) emits no decorator metadata.
@Controller("roles-test/undeclared")
class UndeclaredController {
  @Get()
  read() {
    return ok();
  }
}

@Controller("roles-test/declared")
class DeclaredController {
  @Get("identity")
  @AnyIdentity()
  identity() {
    return ok();
  }

  @Get("lead")
  @RequireRole(ROLES.supportLead)
  lead() {
    return ok();
  }
}

@RequireRole(ROLES.supportLead)
@Controller("roles-test/class-role")
class ClassRoleController {
  @Get("inherited")
  inherited() {
    return ok();
  }

  @Get("identity")
  @AnyIdentity()
  identity() {
    return ok();
  }

  @Get("public")
  @Public()
  open() {
    return ok();
  }
}

@AnyIdentity()
@Controller("roles-test/class-identity")
class ClassIdentityController {
  @Get("inherited")
  inherited() {
    return ok();
  }

  @Get("lead")
  @RequireRole(ROLES.supportLead)
  lead() {
    return ok();
  }
}

@Public()
@Controller("roles-test/class-public")
class ClassPublicController {
  @Get("inherited")
  inherited() {
    return ok();
  }

  @Get("lead")
  @RequireRole(ROLES.supportLead)
  lead() {
    return ok();
  }
}

/** Every role the template knows except `support:lead`. */
const OTHER_ROLES = Object.values(ROLES).filter((role) => role !== ROLES.supportLead);

describe("RolesGuard and the access decorators on test routes", () => {
  let app: TestApp;

  const get = (path: string, headers: Record<string, string> = {}) =>
    fetch(`${app.url}/v1/roles-test/${path}`, { headers });

  const expectError = async (res: Response, status: number, code: string) => {
    expect(res.status).toBe(status);
    expect(((await res.json()) as ErrorBody).error.code).toBe(code);
  };

  const expectOk = async (res: Response) => {
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  };

  beforeAll(async () => {
    app = await startTestApp({
      controllers: [
        UndeclaredController,
        DeclaredController,
        ClassRoleController,
        ClassIdentityController,
        ClassPublicController,
      ],
    });
  });

  afterAll(async () => {
    await app?.close();
  });

  describe("a route without a declaration", () => {
    it("answers 401 UNAUTHENTICATED without an identity", async () => {
      await expectError(await get("undeclared"), 401, "UNAUTHENTICATED");
    });

    it.each([
      ["without roles", []],
      ["with every role", Object.values(ROLES)],
    ])("answers 500 INTERNAL to an identity %s, never 200", async (_case, roles) => {
      await expectError(await get("undeclared", authHeaders({ roles })), 500, "INTERNAL");
    });
  });

  describe("@AnyIdentity()", () => {
    it("lets an identity without roles through", async () => {
      await expectOk(await get("declared/identity", authHeaders({ roles: [] })));
    });

    it("answers 401 UNAUTHENTICATED without an identity", async () => {
      await expectError(await get("declared/identity"), 401, "UNAUTHENTICATED");
    });
  });

  describe("@RequireRole(support:lead)", () => {
    it.each([
      ["without roles", []],
      ["with every other role", OTHER_ROLES],
    ])("answers 403 FORBIDDEN to an identity %s", async (_case, roles) => {
      await expectError(await get("declared/lead", authHeaders({ roles })), 403, "FORBIDDEN");
    });

    it.each([
      ["only the required role", [ROLES.supportLead]],
      ["the required role among others", Object.values(ROLES)],
    ])("answers 200 to an identity with %s", async (_case, roles) => {
      await expectOk(await get("declared/lead", authHeaders({ roles })));
    });

    it.each([
      ["without headers", {}],
      ["with a wrong API key", authHeaders({ apiKey: "x".repeat(32), roles: [ROLES.supportLead] })],
    ])("answers 401, not 403 or 500, %s: the identity guard runs first", async (_case, headers) => {
      await expectError(await get("declared/lead", headers), 401, "UNAUTHENTICATED");
    });
  });

  describe("a declaration on the method wins over the one on the class", () => {
    it("the class declaration applies to a method without its own", async () => {
      await expectError(
        await get("class-role/inherited", authHeaders({ roles: [] })),
        403,
        "FORBIDDEN",
      );
      await expectOk(await get("class-identity/inherited", authHeaders({ roles: [] })));
      await expectOk(await get("class-public/inherited"));
    });

    it("@AnyIdentity() on the method opens a @RequireRole class to an identity without roles", async () => {
      await expectOk(await get("class-role/identity", authHeaders({ roles: [] })));
    });

    it("@RequireRole on the method closes an @AnyIdentity() class to an identity without the role", async () => {
      await expectError(
        await get("class-identity/lead", authHeaders({ roles: OTHER_ROLES })),
        403,
        "FORBIDDEN",
      );
      await expectOk(await get("class-identity/lead", authHeaders({ roles: [ROLES.supportLead] })));
    });

    it("@Public() on the method opens a @RequireRole class without an identity", async () => {
      await expectOk(await get("class-role/public"));
    });

    it("@RequireRole on the method of a @Public() class needs the identity and the role", async () => {
      await expectError(await get("class-public/lead"), 401, "UNAUTHENTICATED");
      await expectError(
        await get("class-public/lead", authHeaders({ roles: [] })),
        403,
        "FORBIDDEN",
      );
      await expectOk(await get("class-public/lead", authHeaders({ roles: [ROLES.supportLead] })));
    });
  });
});

describe("routeAccess", () => {
  it("reads the declaration of the method, then of the class, else undefined", () => {
    const { prototype } = ClassRoleController;
    expect(routeAccess(prototype.inherited, ClassRoleController)).toEqual({
      kind: "role",
      role: ROLES.supportLead,
    });
    expect(routeAccess(prototype.identity, ClassRoleController)).toEqual({ kind: "identity" });
    expect(routeAccess(prototype.open, ClassRoleController)).toEqual({ kind: "public" });
    expect(routeAccess(UndeclaredController.prototype.read, UndeclaredController)).toBeUndefined();
  });
});

describe("a second access declaration on the same target", () => {
  it("throws on a method, naming it, and keeps the first declaration", () => {
    class Twice {
      read() {
        return {};
      }
    }
    const descriptor = { value: Twice.prototype.read };
    RequireRole(ROLES.supportLead)(Twice.prototype, "read", descriptor);

    // `@Public()` above `@RequireRole(role)` would open the route without this.
    expect(() => Public()(Twice.prototype, "read", descriptor)).toThrow(
      "Twice.read has two access declarations",
    );
    expect(routeAccess(Twice.prototype.read, Twice)).toEqual({
      kind: "role",
      role: ROLES.supportLead,
    });
  });

  it("throws on a class, naming it", () => {
    class TwiceController {}
    RequireRole(ROLES.supportAgent)(TwiceController);

    expect(() => AnyIdentity()(TwiceController)).toThrow(
      "TwiceController has two access declarations",
    );
  });

  it("lets a subclass declare another access than its parent", () => {
    @RequireRole(ROLES.supportLead)
    class Parent {}
    @AnyIdentity()
    class Child extends Parent {}

    expect(routeAccess(() => undefined, Child)).toEqual({ kind: "identity" });
  });
});

describe("RolesGuard without the identity guard before it", () => {
  /** A context whose request has `identity`, for one handler of `ClassRoleController`. */
  const contextOf = (handler: () => unknown, identity: Identity | undefined): ExecutionContext =>
    ({
      getHandler: () => handler,
      getClass: () => ClassRoleController,
      switchToHttp: () => ({ getRequest: () => ({ identity }) }),
    }) as unknown as ExecutionContext;

  const { prototype } = ClassRoleController;

  it("throws a plain wiring Error, not an AppError, when a non-public route has no identity", () => {
    const guard = new RolesGuard();
    let caught: unknown;
    try {
      guard.canActivate(contextOf(prototype.identity, undefined));
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(Error);
    expect(caught).not.toBeInstanceOf(AppError);
  });

  it("passes a public route without an identity and an identity with the role", () => {
    const guard = new RolesGuard();
    expect(guard.canActivate(contextOf(prototype.open, undefined))).toBe(true);
    expect(
      guard.canActivate(
        contextOf(prototype.inherited, { ...TEST_IDENTITY, roles: [ROLES.supportLead] }),
      ),
    ).toBe(true);
  });
});
