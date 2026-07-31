type Success<T> = readonly [error: null, data: T];
type Failure<E> = readonly [error: E, data: null];

export type Result<T, E = Error> = Success<T> | Failure<E>;
export type AsyncResult<T, E = Error> = Promise<Result<T, E>>;

export type StageResult<T, E = Error> = { ok: true; data: T } | { ok: false; error: E };
export type AsyncStageResult<T, E = Error> = Promise<StageResult<T, E>>;

const isPromise = <T = unknown>(value: unknown): value is Promise<T> =>
  typeof value === "object" &&
  value !== null &&
  "then" in value &&
  typeof (value as Promise<T>).then === "function";

const normalizeError = <E>(error: unknown): E => {
  if (error instanceof Error) {
    return error as E;
  }

  return new Error(String(error)) as E;
};

export function attempt<T, E = Error>(operation: () => Promise<T>): AsyncResult<T, E>;
export function attempt<T, E = Error>(operation: () => T): Result<T, E>;
export function attempt<T, E = Error>(
  operation: Promise<T> | (() => T | Promise<T>)
): Result<T, E> | AsyncResult<T, E> {
  if (isPromise<T>(operation)) {
    return operation
      .then<Result<T, E>>((data) => [null, data] as const)
      .catch<Result<T, E>>((error) => [normalizeError<E>(error), null] as const);
  }

  try {
    const result = operation();

    if (isPromise<T>(result)) {
      return result
        .then<Result<T, E>>((data) => [null, data] as const)
        .catch<Result<T, E>>((error) => [normalizeError<E>(error), null] as const);
    }

    return [null, result] as const;
  } catch (error) {
    return [normalizeError<E>(error), null] as const;
  }
}
