export class AppError extends Error {
  constructor(code, message) {
    super(message)
    this.code = code
  }
}

export function requireValue(condition, code, message) {
  if (!condition) throw new AppError(code, message)
}

export const codes = {
  BAD_INPUT: 400, UNAUTHENTICATED: 401, FORBIDDEN: 403, NOT_FOUND: 404,
  CONFLICT: 409, UNAVAILABLE: 503,
}
