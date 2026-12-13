import { BatchLogRecordProcessor, LoggerProvider } from '@opentelemetry/sdk-logs'
import { OTLPLogExporter } from '@opentelemetry/exporter-logs-otlp-http'
import { SeverityNumber, type Logger } from '@opentelemetry/api-logs'
import { resourceFromAttributes } from '@opentelemetry/resources'
import { after } from 'next/server'

/**
 * Dedicated PostHog logger. Only lines emitted through `logToPostHog` are
 * exported — the app's existing console/other logging is NOT routed here.
 */

type Level = 'info' | 'warn' | 'error'

const SEVERITY: Record<Level, SeverityNumber> = {
  info: SeverityNumber.INFO,
  warn: SeverityNumber.WARN,
  error: SeverityNumber.ERROR,
}

let provider: LoggerProvider | null = null
let logger: Logger | null = null
let warnedMissingConfig = false

function getLogger(): Logger | null {
  if (logger) return logger

  const token = process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN
  const host = process.env.NEXT_PUBLIC_POSTHOG_HOST
  if (!token || !host) {
    if (!warnedMissingConfig && process.env.NODE_ENV !== 'production') {
      warnedMissingConfig = true
      const missing = !token ? 'NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN' : 'NEXT_PUBLIC_POSTHOG_HOST'
      console.warn(
        `${missing} variable required by PostHog is missing or un-configured, this causes events to be silently missed. This error stops appearing once ${missing} is configured`
      )
    }
    return null
  }

  // Logs are taken from the provider we construct (not the global `logs` API).
  provider = new LoggerProvider({
    resource: resourceFromAttributes({ 'service.name': 'pronto' }),
    processors: [
      new BatchLogRecordProcessor({
        exporter: new OTLPLogExporter({
          url: `${host.replace(/\/$/, '')}/i/v1/logs`,
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
        }),
      }),
    ],
  })
  logger = provider.getLogger('pronto')
  return logger
}

/**
 * Emit a log line to PostHog Logs. Never throws and never waits on delivery:
 * the batch is flushed after the response is sent (when running inside a
 * request), otherwise the batch processor sends it on its own schedule.
 * Attributes must not contain secrets, request bodies or user data.
 */
export function logToPostHog(
  level: Level,
  body: string,
  attributes?: Record<string, string | number | boolean>
): void {
  try {
    const l = getLogger()
    if (!l) return
    l.emit({ body, severityNumber: SEVERITY[level], severityText: level.toUpperCase(), attributes })
    const p = provider
    if (p) {
      try {
        after(async () => {
          await p.forceFlush().catch(() => {})
        })
      } catch {
        // not inside a request scope — the batch processor will send it
      }
    }
  } catch {
    // ignore — logging must never break the caller's work
  }
}
