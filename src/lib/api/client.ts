"use client";
type SessionEnvelope = {
    csrfToken?: string;
    principal: {
        csrfToken: string;
    };
};
export class ApiError extends Error {
    constructor(message: string, readonly status: number) { super(message); }
}
export class StaleApiRequest extends Error {
}
let csrfToken = "";
let generation = 0;
let projectId: string | null = null;
let onExpired: (() => void) | null = null;
export const apiGeneration = () => generation;
export const isApiGenerationCurrent = (value: number) => value === generation;
export const isStaleRequest = (cause: unknown) => cause instanceof StaleApiRequest;
export function advanceApiGeneration() { generation += 1; return generation; }
export function beginAuthenticatedMutation() { generation += 1; return generation; }
export function beginSessionTransition() { generation += 1; projectId = null; csrfToken = ""; return generation; }
export function setSession(envelope: SessionEnvelope) { csrfToken = envelope.csrfToken ?? envelope.principal.csrfToken; }
export function setActiveProject(id: string | null) { projectId = id; }
export function setAuthenticationExpiryHandler(handler: (() => void) | null) { onExpired = handler; }
export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
    const requestGeneration = generation;
    const pathProject = /^projects\/([^/]+)/.exec(path)?.[1];
    const ensureCurrent = () => {
        if (requestGeneration !== generation || (pathProject && pathProject !== projectId))
            throw new StaleApiRequest();
    };
    if (pathProject && pathProject !== projectId)
        throw new StaleApiRequest();
    const headers = new Headers(init.headers);
    if (init.body && !headers.has("Content-Type"))
        headers.set("Content-Type", "application/json");
    if (init.method && init.method !== "GET" && csrfToken && !headers.has("X-CSRF-Token"))
        headers.set("X-CSRF-Token", csrfToken);
    let response: Response;
    try {
        response = await fetch(`/api/v1/${path}`, { ...init, headers, cache: "no-store", credentials: "same-origin" });
    }
    catch (cause) {
        ensureCurrent();
        throw cause;
    }
    ensureCurrent();
    if (!response.ok) {
        let message = `Request failed (${response.status})`;
        try {
            const body = await response.json();
            ensureCurrent();
            const nested = body.error && typeof body.error === "object" ? body.error.message : undefined;
            message = typeof body.detail === "string" ? body.detail : typeof body.message === "string" ? body.message : typeof nested === "string" ? nested : typeof body.code === "string" ? body.code.replaceAll("_", " ") : message;
        }
        catch { /* no JSON error body */ }
        ensureCurrent();
        if (response.status === 401 && path !== "auth/login") {
            onExpired?.();
            throw new StaleApiRequest();
        }
        throw new ApiError(message, response.status);
    }
    if (response.status === 204)
        return undefined as T;
    const result = await response.json() as T;
    ensureCurrent();
    return result;
}
