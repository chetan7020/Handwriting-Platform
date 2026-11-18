import { createHash, timingSafeEqual } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import {
  createParamDecorator,
  UnauthorizedException,
  type ExecutionContext,
} from "@nestjs/common";

type Limits = { requests: number; perOwner: number; images: number };
type Usage = { hash: Buffer; window: number; requests: number; active: number };
type Admission =
  | { allowed: true; release(): void }
  | { allowed: false; retryAfter: number };
const windowMs = 60_000;
const ownerPattern = /^[A-Za-z0-9_-]{1,64}$/;
const tokenPattern = /^[A-Za-z0-9_-]{32,256}$/;
const digest = (value: string) => createHash("sha256").update(value).digest();
const ownerByRequest = new WeakMap<IncomingMessage, string>();

export const Owner = createParamDecorator(
  (_: unknown, context: ExecutionContext) => {
    const owner = ownerByRequest.get(
      context.switchToHttp().getRequest<IncomingMessage>(),
    );
    if (!owner) throw new UnauthorizedException({ code: "unauthorized" });
    return owner;
  },
);

export class LocalAccess {
  private readonly owners = new Map<string, Usage>();
  private activeImages = 0;

  constructor(
    config: string,
    private readonly limits: Limits = { requests: 300, perOwner: 8, images: 2 },
    private readonly now: () => number = Date.now,
  ) {
    try {
      const value: unknown = JSON.parse(config);
      if (!value || typeof value !== "object" || Array.isArray(value))
        throw new Error();
      const entries = Object.entries(value);
      const tokens = new Set<string>();
      if (!entries.length || entries.length > 64) throw new Error();
      for (const [owner, token] of entries) {
        if (
          !ownerPattern.test(owner) ||
          typeof token !== "string" ||
          !tokenPattern.test(token) ||
          tokens.has(token)
        ) {
          throw new Error();
        }
        tokens.add(token);
        this.owners.set(owner, {
          hash: digest(token),
          window: this.now(),
          requests: 0,
          active: 0,
        });
      }
    } catch {
      throw new Error(
        "Configure 1–64 local owners with distinct base64url access tokens",
      );
    }
  }

  authenticate(header: string | undefined) {
    const token = header?.match(/^Bearer ([A-Za-z0-9_-]{32,256})$/)?.[1];
    if (!token) return;
    const hash = digest(token);
    let owner: string | undefined;
    for (const [id, entry] of this.owners)
      if (timingSafeEqual(entry.hash, hash)) owner = id;
    return owner;
  }

  admit(owner: string, image: boolean): Admission {
    const usage = this.owners.get(owner);
    if (!usage) return { allowed: false, retryAfter: 1 };
    const now = this.now();
    if (now - usage.window >= windowMs) {
      usage.window = now;
      usage.requests = 0;
    }
    if (usage.requests >= this.limits.requests) {
      return {
        allowed: false,
        retryAfter: Math.max(
          1,
          Math.ceil((usage.window + windowMs - now) / 1000),
        ),
      };
    }
    if (
      usage.active >= this.limits.perOwner ||
      (image && this.activeImages >= this.limits.images)
    ) {
      return { allowed: false, retryAfter: 1 };
    }
    usage.requests++;
    usage.active++;
    if (image) this.activeImages++;
    let released = false;
    return {
      allowed: true,
      release: () => {
        if (released) return;
        released = true;
        usage.active--;
        if (image) this.activeImages--;
      },
    };
  }

  middleware = (
    request: IncomingMessage,
    response: ServerResponse,
    next: () => void,
  ) => {
    response.setHeader("Cache-Control", "no-store");
    response.setHeader("X-Content-Type-Options", "nosniff");
    const path = request.url?.split("?")[0];
    const hasBody =
      Number(request.headers["content-length"] ?? 0) > 0 ||
      Boolean(request.headers["transfer-encoding"]);
    if (
      path === "/health" &&
      ["GET", "HEAD"].includes(request.method ?? "") &&
      !hasBody
    )
      return next();
    if (!path || (path !== "/v1" && !path.startsWith("/v1/"))) {
      return reject(response, 404, "not_found");
    }
    const owner = this.authenticate(request.headers.authorization);
    if (!owner) return reject(response, 401, "unauthorized");
    const media = request.headers["content-type"]
      ?.split(";")[0]
      .trim()
      .toLowerCase();
    const admission = this.admit(
      owner,
      media === "image/png" || media === "image/jpeg",
    );
    if (!admission.allowed) {
      response.setHeader("Retry-After", admission.retryAfter);
      return reject(response, 429, "rate_limited");
    }
    response.once("finish", admission.release);
    response.once("close", admission.release);
    ownerByRequest.set(request, owner);
    next();
  };
}

function reject(response: ServerResponse, status: number, code: string) {
  response.statusCode = status;
  response.setHeader("Connection", "close");
  response.setHeader("Content-Type", "application/json");
  response.end(JSON.stringify({ code }));
}
