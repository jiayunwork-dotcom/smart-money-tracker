/**
 * Sentry reporting pipeline for ErrorBoundary instances.
 *
 * Why not `Sentry.captureException` directly?
 * - @sentry/react v10 removed `Sentry.getCurrentHub()`, which the previous
 *   ErrorBoundary implementation relied on, so reporting silently never
 *   happened.
 * - The SDK marks every error object it captures (`__sentry_captured__`) and
 *   refuses to report the same object again. Nested error boundaries
 *   legitimately catch the *same* error object as it propagates up the tree,
 *   and each boundary instance must still emit its own event.
 * - The SDK's Dedupe integration drops back-to-back events that look
 *   identical, so each boundary's event carries a fingerprint derived from
 *   its own component stack.
 *
 * The event is built from the error first and then captured via
 * `captureEvent` without `originalException` in the hint, so the caught
 * error object and its stack are never modified.
 *
 * This module is intentionally free of imports so it can be unit tested in
 * plain Node; the `@sentry/react` module is passed in by the caller.
 */

const COMPONENT_STACK_CONTEXT_KEY = 'react';

/**
 * Stable, deterministic hash (djb2) of a component stack. Two boundary
 * instances never share a component stack, so this keeps their events
 * distinct for Sentry's Dedupe integration, while identical re-captures from
 * the same boundary still group together.
 */
export const hashComponentStack = (componentStack) => {
  let hash = 5381;
  for (let i = 0; i < componentStack.length; i += 1) {
    hash = ((hash << 5) + hash + componentStack.charCodeAt(i)) | 0; // hash * 33 + char
  }
  return (hash >>> 0).toString(36);
};

const getSentryClient = (sentry) => {
  try {
    if (sentry && typeof sentry.getClient === 'function') {
      return sentry.getClient() || null;
    }
  } catch {
    // Sentry unavailable
  }
  return null;
};

const clientHasDsn = (client) => {
  try {
    return Boolean(client && typeof client.getDsn === 'function' && client.getDsn());
  } catch {
    return false;
  }
};

/**
 * Error reporting is considered enabled only when a Sentry client with a
 * configured DSN exists. Otherwise no events are built or sent.
 */
export const isErrorReportingEnabled = (sentry) => clientHasDsn(getSentryClient(sentry));

/**
 * Reports an error caught by an ErrorBoundary to Sentry.
 *
 * @param {object} sentry The `@sentry/react` module (injected for testability).
 * @param {unknown} error The error object caught by the boundary. Never modified.
 * @param {object} errorInfo React error info holding this boundary instance's
 *   component stack.
 * @returns The captured event id (via a promise), or `null` when reporting is
 *   disabled or unavailable. Never throws.
 */
export const captureBoundaryException = (sentry, error, errorInfo) => {
  const client = getSentryClient(sentry);
  if (!clientHasDsn(client)) {
    return null;
  }

  const componentStack =
    errorInfo && typeof errorInfo.componentStack === 'string' ? errorInfo.componentStack : '';

  const decorateAndCapture = (event) => {
    // Attach this boundary instance's component stack to its own event.
    event.extra = { ...(event.extra || {}), componentStack };
    event.contexts = {
      ...(event.contexts || {}),
      [COMPONENT_STACK_CONTEXT_KEY]: { componentStack },
    };
    // Keep the SDK's Dedupe integration from collapsing events emitted by
    // different boundary instances that caught the same error object.
    event.fingerprint = ['{{ default }}', `error-boundary:${hashComponentStack(componentStack)}`];
    return sentry.captureEvent(event);
  };

  try {
    if (
      typeof client.eventFromException === 'function' &&
      typeof sentry.captureEvent === 'function'
    ) {
      // Building the event first and capturing it without `originalException`
      // keeps the error object untouched and lets every boundary instance
      // report the same error object exactly once.
      return Promise.resolve(client.eventFromException(error))
        .then(decorateAndCapture)
        .catch(() => null);
    }
    // Fallback for SDK versions without client.eventFromException.
    return sentry.captureException(error, { extra: { componentStack } });
  } catch {
    // Reporting must never break the boundary's error UI.
    return null;
  }
};
